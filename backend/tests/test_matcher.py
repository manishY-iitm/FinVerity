from datetime import date
from decimal import Decimal
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx

from backend.main import DEMO_DATE, DEMO_DIR, app, parse_rows
from backend.matcher import reconcile
from backend.models import BankCredit, Invoice, Status


def invoice(identifier, *, taxable=100, gst=18, due=date(2026, 11, 5)):
    return Invoice(invoice_id=identifier, buyer_name="Test Industrial Works Pvt Ltd",
                   invoice_date=date(2026, 10, 1), due_date=due,
                   taxable_amount=taxable, gst_amount=gst)


def credit(identifier, amount, *, payer="Test Industrial Works", narration="", note=0):
    return BankCredit(txn_id=identifier, txn_date=date(2026, 12, 1), amount=amount,
                      payer_name=payer, narration=narration, credit_note_amount=note)


class MatcherTests(TestCase):
    def test_demo_covers_all_statuses_and_allocates_each_row_once(self):
        invoices = parse_rows((DEMO_DIR / "invoices.json").read_bytes(), ".json", Invoice)
        credits = parse_rows((DEMO_DIR / "bank_statement.csv").read_bytes(), ".csv", BankCredit)
        response = reconcile(invoices, credits, as_of=DEMO_DATE)
        self.assertEqual(response, reconcile(invoices[::-1], credits[::-1], as_of=DEMO_DATE))
        by_status = {row.status: row for row in response.results}
        self.assertEqual(set(by_status), set(Status))
        self.assertEqual(response.summary.status_breakdown.MATCHED, 4)
        self.assertEqual(response.summary.auto_matched_count, 6)
        self.assertEqual(response.summary.exception_count, 5)
        allocated_ids = [iid for row in response.results for iid in row.invoice_ids]
        self.assertEqual(len(allocated_ids), 12)
        self.assertCountEqual(allocated_ids, [inv.invoice_id for inv in invoices])
        self.assertCountEqual([r.txn_id for r in response.results if r.txn_id], [c.txn_id for c in credits])
        self.assertEqual(response.summary.total_invoiced, 602390)
        self.assertEqual(response.summary.total_received, 497160)
        self.assertEqual(response.summary.amount_at_risk, 126530)
        tds = by_status[Status.LIKELY_TDS]
        self.assertEqual((tds.taxable_amount, tds.gst_amount, tds.variance_amount), (100000, 18000, 2000))
        self.assertEqual({line.label: line.amount for line in tds.math_breakdown}["TDS (2.00% of taxable amount)"], -2000)
        lump = by_status[Status.LUMP_SUM_MATCHED]
        self.assertEqual(lump.invoice_ids, ["FV-26-103", "FV-26-104", "FV-26-105"])
        self.assertEqual(lump.variance_amount, 3500)
        self.assertEqual(by_status[Status.PROBABLE_MATCH_NAME_MISMATCH].invoice_ids, ["FV-26-106"])
        self.assertEqual(by_status[Status.PARTIAL_PAYMENT].amount_received, 36580)
        self.assertEqual(by_status[Status.SHORT_PAYMENT_DISPUTE].variance_amount, 4400)
        self.assertEqual(by_status[Status.UNPAID_OVERDUE].days_overdue, 50)
        self.assertEqual(by_status[Status.MISSING_INVOICE].invoice_ids, [])
        self.assertTrue(all(r.reason_short and r.explanation and r.math_breakdown for r in response.results))

    def test_all_tds_rates_use_taxable_base_and_paise(self):
        inv = invoice("INV-1", taxable="10000.50", gst="1800.09")
        for withheld in ("10.00", "100.01", "200.01", "500.03", "1000.05"):
            with self.subTest(withheld=withheld):
                payment = Decimal("11800.59") - Decimal(withheld)
                result = reconcile([inv], [credit("A", payment)], as_of=DEMO_DATE).results[0]
                self.assertEqual(result.status, Status.LIKELY_TDS)
                self.assertEqual(result.variance_amount, float(withheld))

    def test_lump_sum_can_include_both_credit_note_and_tds(self):
        invoices = [invoice("INV-1", taxable=10000, gst=1800), invoice("INV-2", taxable=20000, gst=3600)]
        rows = reconcile(invoices, [credit("A", 33800, note=1000)], as_of=DEMO_DATE).results
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].status, Status.LUMP_SUM_MATCHED)
        self.assertEqual(rows[0].variance_amount, 1600)

    def test_ambiguous_bank_credit_falls_through(self):
        invoices = [invoice("INV-1"), invoice("INV-2")]
        for payer in ("Test Industrial Works", "Personal UPI"):
            with self.subTest(payer=payer):
                results = reconcile(invoices, [credit("A", 118, payer=payer)], as_of=DEMO_DATE).results
                self.assertCountEqual([r.status for r in results],
                                      [Status.UNPAID_OVERDUE, Status.UNPAID_OVERDUE, Status.MISSING_INVOICE])

    def test_reference_boundaries_and_no_reuse(self):
        inv = invoice("INV-1")
        credits = [credit("A", 118, payer="Unexpected Buyer", narration="NEFT INV-10"),
                   credit("B", 118, payer="Unexpected Buyer", narration="NEFT INV-1"),
                   credit("C", 118, narration="NEFT INV-1")]
        results = reconcile([inv], credits, as_of=DEMO_DATE).results
        self.assertEqual([(r.txn_id, r.status) for r in results],
                         [("B", Status.MATCHED), ("A", Status.MISSING_INVOICE), ("C", Status.MISSING_INVOICE)])

    def test_duplicate_ids_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate invoice_id"):
            reconcile([invoice("Inv-1"), invoice("INV-1")], [], as_of=DEMO_DATE)
        with self.assertRaisesRegex(ValueError, "Duplicate txn_id"):
            reconcile([], [credit("A", 100), credit("A", 200)], as_of=DEMO_DATE)


class APITests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

    async def test_demo_and_file_upload(self):
        self.assertEqual((await self.client.get("/health")).json(), {"status": "ok"})
        demo = await self.client.post("/api/reconcile/demo")
        self.assertEqual(demo.status_code, 200, demo.text)
        self.assertEqual(set(demo.json()), {"summary", "results"})
        result = demo.json()["results"][0]
        self.assertEqual(set(result), {
            "result_id", "status", "confidence", "buyer_name", "gstin", "invoice_ids", "txn_id", "utr",
            "txn_date", "narration", "taxable_amount", "gst_amount", "amount_expected", "amount_received",
            "variance_amount", "days_overdue", "reason_short", "explanation", "math_breakdown",
        })
        upload = await self.client.post("/api/reconcile", files={
            "invoices_file": ("invoices.json", (DEMO_DIR / "invoices.json").read_bytes()),
            "bank_file": ("bank_statement.csv", (DEMO_DIR / "bank_statement.csv").read_bytes()),
        })
        self.assertEqual(upload.status_code, 200, upload.text)
        self.assertEqual(upload.json()["summary"], demo.json()["summary"])
        preflight = await self.client.options("/api/reconcile/demo", headers={
            "Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
        })
        self.assertEqual(preflight.headers["access-control-allow-origin"], "http://localhost:5173")

    async def test_document_upload_requires_provider(self):
        with patch("backend.llm_service._providers", return_value=iter(())):
            response = await self.client.post("/api/reconcile", files={
                "invoices_file": ("invoices.pdf", b"%PDF test"),
                "bank_file": ("bank_statement.csv", (DEMO_DIR / "bank_statement.csv").read_bytes()),
            })
        self.assertEqual(response.status_code, 422)
        self.assertIn("requires GEMINI_API_KEY or OPENAI_API_KEY", response.json()["detail"])

    async def test_followup_template_for_all_tones_and_languages(self):
        payload = {
            "result_id": "invoice:FV-26-109", "buyer_name": "Aravali Textile Machinery Pvt Ltd",
            "invoice_ids": ["FV-26-109"], "status": "UNPAID_OVERDUE", "amount_expected": 85550,
            "amount_received": 0, "variance_amount": 85550, "utr": None, "days_overdue": 50,
        }
        for language in ("en", "hinglish"):
            messages = set()
            for tone in ("polite", "firm", "msme_45day"):
                with self.subTest(language=language, tone=tone):
                    with patch("backend.llm_service._providers", return_value=iter(())):
                        response = await self.client.post("/api/followup", json={**payload, "language": language, "tone": tone})
                    self.assertEqual(response.status_code, 200, response.text)
                    draft = response.json()
                    self.assertEqual(set(draft), {"subject", "whatsapp_text", "email_text", "wa_link"})
                    self.assertIn("₹85,550.00", draft["email_text"])
                    self.assertIn("Namaste" if language == "hinglish" else "Hello", draft["whatsapp_text"])
                    self.assertEqual(parse_qs(urlsplit(draft["wa_link"]).query)["text"], [draft["whatsapp_text"]])
                    messages.add(draft["whatsapp_text"])
            self.assertEqual(len(messages), 3)
