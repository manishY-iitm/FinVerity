from datetime import date
from decimal import Decimal
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx

from backend.app.api.routes import DEMO_DATE, DEMO_DIR, parse_rows
from backend.app.main import app
from backend.app.reconciliation.matcher import reconcile
from backend.app.schemas.models import BankCredit, Invoice, Status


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

    async def test_damaged_pdf_returns_a_local_validation_error(self):
        with patch("backend.llm_service._providers", return_value=iter(())):
            response = await self.client.post("/api/reconcile", files={
                "invoices_file": ("invoices.pdf", b"%PDF-1.4\ninvalid"),
                "bank_file": ("bank_statement.csv", (DEMO_DIR / "bank_statement.csv").read_bytes()),
            })
        self.assertEqual(response.status_code, 422)
        self.assertIn("damaged or could not be opened", response.json()["detail"])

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


class AllocationLedgerTests(TestCase):
    def test_seeded_ground_truth_and_conservation(self):
        from backend.app.reconciliation.benchmark import AS_OF, synthetic_batch
        from backend.app.reconciliation.ledger import reconcile_ledger

        for seed in range(12):
            with self.subTest(seed=seed):
                invoices, credits, truth, discrepancies = synthetic_batch(seed)
                result = reconcile_ledger(invoices, credits, as_of=AS_OF)
                self.assertEqual(result, reconcile_ledger(invoices[::-1], credits[::-1], as_of=AS_OF))
                self.assertEqual({(a.txn_id, a.invoice_id, a.amount_paise) for a in result.allocations}, truth)
                self.assertEqual({(d.code, d.record_id, d.amount_paise) for d in result.discrepancies}, discrepancies)
                for row in result.invoices + result.transactions:
                    self.assertEqual(row.original_paise, row.cash_allocated_paise + row.adjustment_paise + row.remaining_paise)
                self.assertEqual(sum(row.cash_allocated_paise for row in result.invoices),
                                 sum(row.cash_allocated_paise for row in result.transactions))
                self.assertEqual({match.cardinality for match in result.matches},
                                 {"ONE_TO_ONE", "ONE_TO_MANY", "MANY_TO_ONE", "MANY_TO_MANY"})

    def test_graph_uniqueness_against_exhaustive_integer_allocations(self):
        from itertools import product
        from backend.app.reconciliation.graph_matching import unique_maximum_flow

        edges = list(product(("t1", "t2"), ("i1", "i2")))
        for mask in range(1, 16):
            pairs = [edge for index, edge in enumerate(edges) if mask & (1 << index)]
            for caps in product(range(1, 4), repeat=4):
                bank, bills = dict(zip(("t1", "t2"), caps[:2])), dict(zip(("i1", "i2"), caps[2:]))
                feasible = []
                for amounts in product(range(4), repeat=len(pairs)):
                    candidate = dict(zip(pairs, amounts))
                    if all(sum(a for (t, _), a in candidate.items() if t == txn) <= cap for txn, cap in bank.items()) and all(
                        sum(a for (_, i), a in candidate.items() if i == inv) <= cap for inv, cap in bills.items()
                    ):
                        feasible.append((sum(amounts), {edge: a for edge, a in candidate.items() if a}))
                best = max(amount for amount, _ in feasible)
                optima = [allocations for volume, allocations in feasible if volume == best]
                self.assertEqual(unique_maximum_flow(pairs, bank, bills), optima[0] if len(optima) == 1 else None)

    def test_fuzzy_subset_stays_exact_and_tds_requires_review(self):
        from backend.app.reconciliation.ledger import reconcile_ledger

        a = invoice("A", taxable="100.03", gst="18.01")
        b = invoice("B", taxable="200.04", gst="36.01")
        payment = credit("t", "354.09", payer="Test Industral Works")
        result = reconcile_ledger([a, b], [payment], as_of=DEMO_DATE)
        self.assertEqual({(row.invoice_id, row.amount_paise) for row in result.allocations},
                         {("A", 11804), ("B", 23605)})
        tds = reconcile_ledger([a], [credit("t", "116.04", narration="NEFT A")], as_of=DEMO_DATE)
        self.assertEqual(tds.allocations, [])
        self.assertEqual(tds.matches[0].reason, "POSSIBLE_TDS")
        self.assertEqual(tds.matches[0].adjustments[0].amount_paise, 200)

    def test_duplicate_identifiers_are_invalid_and_duplicate_utrs_are_held(self):
        from backend.app.reconciliation.ledger import reconcile_ledger

        with self.assertRaisesRegex(ValueError, "Duplicate invoice_id"):
            reconcile_ledger([invoice("A"), invoice("a")], [], as_of=DEMO_DATE)
        first = credit("T1", 118, narration="NEFT A").model_copy(update={"utr": "U123"})
        second = credit("T2", 118, narration="NEFT A").model_copy(update={"utr": "u123"})
        result = reconcile_ledger([invoice("A")], [first, second], as_of=DEMO_DATE)
        self.assertEqual(result.allocations, [])
        self.assertEqual({item.record_id for item in result.discrepancies if item.code == "DUPLICATE_TRANSACTION"},
                         {"T1", "T2"})
