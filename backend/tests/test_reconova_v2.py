"""Comprehensive tests for Reconova AI v2 modules: security, validators, fuzzy, OR-Tools, Pandas, PyMuPDF, DB & v2 API."""

from __future__ import annotations

import os
import tempfile
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import fitz
import pytest
from fastapi.testclient import TestClient

from backend.db import init_db
from backend.document_pipeline import inspect_pdf_with_pymupdf, parse_tabular_with_pandas
from backend.fuzzy import name_similarity, normalize_name
from backend.main import app
from backend.models import BankCredit, Invoice
from backend.providers import MockProvider
from backend.security import sanitize_filename, store_document_blob, verify_upload_bytes
from backend.solver import solve_lump_sum_cpsat
from backend.validators import detect_duplicate_utrs, is_valid_gstin


def _make_valid_gstin(prefix14: str) -> str:
    chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    factor = 1
    total = 0
    for ch in prefix14:
        val = chars.index(ch)
        digit = factor * val
        factor = 2 if factor == 1 else 1
        total += (digit // 36) + (digit % 36)
    check = (36 - (total % 36)) % 36
    return prefix14 + chars[check]


class TestSecurity:
    def test_sanitize_filename_blocks_traversal(self):
        assert sanitize_filename("../../etc/passwd") == "passwd"
        assert sanitize_filename("My Invoice (Final)!.pdf") == "My_Invoice_Final_.pdf"

    def test_rejects_spoofed_pdf_magic_bytes(self):
        with pytest.raises(ValueError, match="does not match expected .pdf format"):
            verify_upload_bytes("fake.pdf", b"not a real pdf file")

    def test_rejects_null_bytes_in_csv(self):
        with pytest.raises(ValueError, match="null bytes"):
            verify_upload_bytes("bad.csv", b"txn_id,amount\n1,\x00100\n")

    def test_rejects_oversize_upload(self):
        with pytest.raises(ValueError, match="5 MiB"):
            verify_upload_bytes("huge.csv", b"a" * (5 * 1024 * 1024 + 1))

    def test_deduplicated_blob_storage(self, tmp_path: Path):
        verified = verify_upload_bytes("inv.json", b'[{"invoice_id":"INV-1"}]')
        key1 = store_document_blob(verified, storage_root=tmp_path)
        key2 = store_document_blob(verified, storage_root=tmp_path)
        assert key1 == key2
        assert (tmp_path / key1).exists()


class TestValidators:
    def test_gstin_checksum_validation(self):
        valid = _make_valid_gstin("27AAPFU0939F1Z")
        assert is_valid_gstin(valid) is True
        bad_check = valid[:-1] + ("0" if valid[-1] != "0" else "1")
        assert is_valid_gstin(bad_check) is False
        assert is_valid_gstin("INVALID") is False
        assert is_valid_gstin(None) is None

    def test_detect_duplicate_utrs(self):
        c1 = BankCredit(txn_id="T1", utr="UTR123", txn_date=date(2026, 12, 1), amount=Decimal("100"))
        c2 = BankCredit(txn_id="T2", utr="utr123", txn_date=date(2026, 12, 2), amount=Decimal("100"))
        c3 = BankCredit(txn_id="T3", utr="UTR999", txn_date=date(2026, 12, 3), amount=Decimal("200"))
        assert detect_duplicate_utrs([c1, c2, c3]) == {"UTR123"}


class TestFuzzyAndSolver:
    def test_rapidfuzz_normalizes_and_scores(self):
        assert normalize_name("Apex Solutions Pvt. Ltd.") == "apex solutions"
        high = name_similarity("Apex Solutions Pvt Ltd", "APEX SOLUTIONS", has_explicit_payer=True)
        low = name_similarity("Apex Solutions Pvt Ltd", "Bharat Heavy Electricals", has_explicit_payer=True)
        assert high >= 0.90
        assert low < 0.60

    def test_ortools_cpsat_solves_pool_over_20_invoices(self):
        # 24 invoices with unique binary-scaled amounts so subset sum has exactly one solution
        base = date(2026, 11, 1)
        invoices = [
            Invoice(
                invoice_id=f"OR-{i:02d}",
                buyer_name="Kaveri Logistics Pvt Ltd",
                gstin="27AABCK1234D1Z5",
                invoice_date=base,
                due_date=base + timedelta(days=30),
                taxable_amount=Decimal(1000 + (1 << i)),
                gst_amount=Decimal("0"),
            )
            for i in range(24)
        ]
        # Powers-of-two offset guarantees a unique subset representation for this 3-invoice sum
        chosen_ids = {"OR-02", "OR-11", "OR-22"}
        target = sum((inv.taxable_amount for inv in invoices if inv.invoice_id in chosen_ids), Decimal("0"))
        solution = solve_lump_sum_cpsat(invoices, set(), target)
        assert solution is not None
        assert solution.solver == "ortools_cpsat"
        assert {inv.invoice_id for inv in solution.invoices} == chosen_ids

    def test_ortools_refuses_ambiguous_subsets(self):
        base = date(2026, 11, 1)
        invoices = [
            Invoice(
                invoice_id=f"DUP-{i}",
                buyer_name="Same Corp",
                invoice_date=base,
                due_date=base + timedelta(days=15),
                taxable_amount=Decimal("1000"),
                gst_amount=Decimal("0"),
            )
            for i in range(4)
        ]
        # Target 2000 can be formed in 6 distinct pairs -> must refuse to auto-match
        assert solve_lump_sum_cpsat(invoices, set(), Decimal("2000")) is None


class TestDocumentPipelineAndProvider:
    def test_pandas_normalizes_indian_bank_csv_aliases(self):
        messy_csv = (
            "Date,Ref No,UTR Number,Particulars,Deposit Amt\n"
            "2026-12-10,T-01,HDFC001,NEFT/INV-101,\"₹1,18,000.00\"\n"
            "2026-12-11,T-02,,BANK CHARGE DEBIT,\n"
        ).encode("utf-8")
        rows, diag = parse_tabular_with_pandas(messy_csv, ".csv", BankCredit)
        assert len(rows) == 1
        assert rows[0].amount == Decimal("118000.00")
        assert rows[0].utr == "HDFC001"
        assert diag["dropped_non_credit_rows"] == 1

    def test_pymupdf_extracts_digital_pdf_text(self):
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((72, 72), "TAX INVOICE INV-2026-99 Total INR 59,000")
        pdf_bytes = doc.tobytes()
        doc.close()
        pages, text = inspect_pdf_with_pymupdf(pdf_bytes)
        assert pages == 1
        assert "INV-2026-99" in text

    def test_mock_provider_structured_json(self):
        provider = MockProvider(canned_rows=[{"invoice_id": "INV-1"}])
        assert provider.is_configured() is True
        assert '"INV-1"' in provider.complete("extract", json_output=True)


class TestV2PersistenceAndAuditAPI:
    def test_demo_run_review_followup_audit_and_csv_export(self, tmp_path: Path):
        db_file = tmp_path / "test_reconova.db"
        storage_dir = tmp_path / "storage"
        os.environ["RECONOVA_STORAGE_DIR"] = str(storage_dir)
        init_db(f"sqlite:///{db_file}")

        client = TestClient(app)

        # 1. Create persisted demo run
        created = client.post("/api/v2/runs/demo")
        assert created.status_code == 200
        body = created.json()
        run_id = body["run"]["run_id"]
        assert body["summary"]["total_invoiced"] == 602390.0
        assert len(body["documents"]) == 2
        assert len(body["results"]) == 11

        # 2. List runs includes the newly persisted run
        runs_resp = client.get("/api/v2/runs")
        assert runs_resp.status_code == 200
        assert any(r["run_id"] == run_id for r in runs_resp.json()["runs"])

        # 3. Document metadata contains SHA-256 and parse_method
        docs_resp = client.get(f"/api/v2/runs/{run_id}/documents")
        assert docs_resp.status_code == 200
        assert all(len(d["sha256"]) == 64 for d in docs_resp.json()["documents"])

        # 4. Human review action updates review_state and logs immutable audit event
        target = next(r for r in body["results"] if r["review_state"] == "PENDING_REVIEW")
        review_resp = client.post(
            f"/api/v2/results/{target['db_id']}/review",
            json={"action": "APPROVE", "note": "Verified with buyer CFO", "actor": "reviewer:test"},
        )
        assert review_resp.status_code == 200
        assert review_resp.json()["result"]["review_state"] == "APPROVED"

        # 5. Persisted follow-up draft returns draft_id + wa_link (never auto-sends)
        fu_resp = client.post(
            f"/api/v2/results/{target['db_id']}/followup",
            json={"tone": "msme_45day", "language": "hinglish", "actor": "reviewer:test"},
        )
        assert fu_resp.status_code == 200
        assert fu_resp.json()["draft_id"]
        assert fu_resp.json()["wa_link"].startswith("https://wa.me/")

        # 6. Export CSV works and logs EXPORTED audit event
        csv_resp = client.get(f"/api/v2/runs/{run_id}/export.csv")
        assert csv_resp.status_code == 200
        assert "Result ID,Status,Review State,Solver" in csv_resp.text

        # 7. Audit trail records UPLOADED, MATCHED, APPROVED, DRAFT_CREATED, EXPORTED
        audit_resp = client.get(f"/api/v2/runs/{run_id}/audit")
        assert audit_resp.status_code == 200
        actions = {ev["action"] for ev in audit_resp.json()["events"]}
        assert {"UPLOADED", "MATCHED", "APPROVED", "DRAFT_CREATED", "EXPORTED"}.issubset(actions)


class TestAllocationLedgerAPI:
    def test_demo_records_review_conflicts_and_csv(self, tmp_path, monkeypatch):
        import backend.security as security

        monkeypatch.setattr(security, "STORAGE_ROOT", tmp_path / "storage")
        init_db(f"sqlite:///{tmp_path / 'ledger.db'}")
        with TestClient(app) as client:
            created = client.post("/api/v2/runs", json={"mode": "demo"})
            assert created.status_code == 200, created.text
            assert created.headers["X-Request-ID"]
            run = created.json()
            run_id = run["run"]["run_id"]
            url = f"/api/v2/runs/{run_id}"
            parsed = client.get(f"{url}/records").json()
            assert len(parsed["invoices"]) == 12
            assert len(parsed["bank_transactions"]) == 10
            assert parsed["invoices"][0]["taxable_amount"] == "50000"
            assert parsed["invoices"][0]["document_id"]
            ledger = client.get(f"{url}/ledger").json()
            assert ledger["revision"] == 0
            assert set(ledger) == {"revision", "invoices", "transactions", "matches", "allocations", "discrepancies"}
            tds = next(match for match in ledger["matches"] if match["reason"] == "POSSIBLE_TDS")
            assert tds["state"] == "PENDING_REVIEW"
            legacy_tds = next(row for row in run["results"] if row["txn_id"] == "TXN-002")
            assert legacy_tds["review_state"] == "PENDING_REVIEW"
            legacy_approval = client.post(f"/api/v2/results/{legacy_tds['db_id']}/review",
                                          json={"action": "APPROVE", "note": "Attempted legacy approval"})
            assert legacy_approval.status_code == 422
            assert "versioned run ledger" in legacy_approval.json()["detail"]
            investigation = client.get(f"{url}/investigation", params={"record_id": "TXN-002"}).json()
            assert investigation["items_requiring_review"][0]["amount_paise"] == 200000
            assert investigation["items_requiring_review"][0]["code"] == "UNVERIFIED_TDS"
            review_url = f"{url}/matches/{tds['candidate_id']}/review"
            invalid = client.post(review_url, json={
                "revision": 0, "action": "OVERRIDE",
                "allocations": [{"txn_id": "TXN-002", "invoice_id": "FV-26-102", "amount_paise": 11600001}],
            })
            assert invalid.status_code == 422, invalid.text
            assert client.get(f"{url}/ledger").json()["revision"] == 0
            approved = client.post(review_url, json={"revision": 0, "action": "APPROVE", "note": "Confirmed certificate"})
            assert approved.status_code == 200, approved.text
            bill = next(row for row in approved.json()["invoices"] if row["record_id"] == "FV-26-102")
            assert (bill["adjustment_paise"], bill["remaining_paise"]) == (200000, 0)
            assert client.post(review_url, json={"revision": 0, "action": "REJECT"}).status_code == 409
            csv_response = client.get(f"{url}/export.csv", params={"view": "ledger"})
            assert "Cash Paise" in csv_response.text
            assert "ALLOCATION,TXN-002,FV-26-102" in csv_response.text
            events = client.get(f"{url}/audit").json()["events"]
            assert {event["action"] for event in events} >= {"LEDGER_APPROVE", "EXPORTED"}

    def test_ambiguous_allocation_requires_explicit_override(self, tmp_path, monkeypatch):
        from backend.app.reconciliation.benchmark import AS_OF, add_scenario
        from backend.app.database.db import get_session
        from backend.services import persist_reconciliation_run

        invoices, txns = [], []
        add_scenario(8, "CASE", 10000, invoices, txns, set(), set())
        init_db(f"sqlite:///{tmp_path / 'ambiguous.db'}")
        dependency = get_session()
        try:
            run = persist_reconciliation_run(next(dependency), label="Ambiguous", as_of_date=AS_OF,
                                             invoices=invoices, credits=txns)
        finally:
            dependency.close()
        url = f"/api/v2/runs/{run.id}"
        with TestClient(app) as client:
            ledger = client.get(f"{url}/ledger").json()
            assert not ledger["allocations"]
            match = ledger["matches"][0]
            assert match["reason"] == "AMBIGUOUS"
            review_url = f"{url}/matches/{match['candidate_id']}/review"
            assert client.post(review_url, json={"revision": 0, "action": "APPROVE"}).status_code == 422
            accepted = client.post(review_url, json={
                "revision": 0, "action": "OVERRIDE", "allocations": [
                    {"txn_id": "CASE-T1", "invoice_id": "CASE-I1", "amount_paise": 10000},
                    {"txn_id": "CASE-T2", "invoice_id": "CASE-I2", "amount_paise": 10000},
                ],
            })
            assert accepted.status_code == 200, accepted.text
            assert accepted.json()["revision"] == 1
            assert not accepted.json()["discrepancies"]


class TestWorkspaceAdditions:
    def test_preflight_source_correction_and_retention(self, tmp_path, monkeypatch):
        from backend import security

        init_db(f"sqlite:///{tmp_path / 'features.db'}")
        monkeypatch.setattr(security, "STORAGE_ROOT", tmp_path / "storage")
        with TestClient(app) as client:
            preset = client.post("/api/v2/imports/presets/custom-bank", json={
                "kind": "bank_transaction", "mapping": {"txn_id": "No", "txn_date": "Posting", "amount": "Value"},
            })
            assert preset.status_code == 200, preset.text
            preview = client.post("/api/v2/imports/preview", data={"kind": "bank_transaction", "preset": "custom-bank"},
                                  files={"source": ("bank.csv", b"No,Posting,Value\nA,2026-12-20,100.01\nB,2026-12-20,invalid\n")})
            assert preview.status_code == 200, preview.text
            assert preview.json()["records"][0]["amount"] == "100.01"
            assert preview.json()["errors"][0]["line"] == 3
            assert preview.json()["normalized_file"] is None
            demo = client.post("/api/v2/runs", json={"mode": "demo"}).json()
            base = f"/api/v2/runs/{demo['run']['run_id']}"
            evidence = client.get(f"{base}/evidence/bank_transaction/TXN-001").json()
            assert evidence["source"]["row"] == 2
            assert evidence["source"]["raw"]["txn_id"] == "TXN-001"
            source = evidence["source"]["download_url"]
            assert client.get(source).headers["content-disposition"].startswith("attachment")
            records = client.get(f"{base}/records").json()
            records["invoices"][0]["taxable_amount"] = "50000.01"
            corrected = client.post(f"{base}/corrections", json=records)
            assert corrected.status_code == 200, corrected.text
            fork = corrected.json()["run_id"]
            corrected_source = client.get(f"/api/v2/runs/{fork}/evidence/invoice/FV-26-101").json()
            assert corrected_source["record"]["taxable_amount"] == "50000.01"
            assert corrected_source["source"]["raw"]["taxable_amount"] == 50000
            assert client.delete(source).status_code == 200
            assert client.get(source).status_code == 410
            assert client.get(f"{base}/evidence/bank_transaction/TXN-001").json()["source"]["raw"] is None

    def test_next_period_preserves_paise_filters_duplicates_and_seals_parent(self, tmp_path, monkeypatch):
        import json
        from backend import security
        from backend.app.database.db import get_session
        from backend.services import persist_reconciliation_run

        monkeypatch.setattr(security, "STORAGE_ROOT", tmp_path / "storage")
        init_db(f"sqlite:///{tmp_path / 'period.db'}")
        bill = Invoice(invoice_id="INV-1", buyer_name="Vendor Alpha", invoice_date=date(2026, 10, 1),
                       due_date=date(2026, 11, 1), taxable_amount="100.03", gst_amount="18.00")
        old = BankCredit(txn_id="T1", utr="UTR-1", txn_date=date(2026, 12, 18),
                         amount="20.01", narration="INV-1")
        dependency = get_session()
        try:
            run = persist_reconciliation_run(next(dependency), label="Opening", as_of_date=date(2026, 12, 20),
                                             invoices=[bill], credits=[old])
        finally:
            dependency.close()
        base = f"/api/v2/runs/{run.id}"
        bank = [old.model_dump(mode="json"),
                {"txn_id": "T2", "utr": "UTR-2", "txn_date": "2026-12-22", "narration": "INV-1", "amount": "98.02"}]
        files = {"bank_file": ("next.json", json.dumps(bank), "application/json")}
        with TestClient(app) as client:
            before = client.get(f"{base}/ledger").json()
            created = client.post(f"{base}/next-period", files=files, data={"as_of": "2026-12-31"})
            assert created.status_code == 200, created.text
            body = created.json()
            assert body["skipped_transactions"] == ["T1"]
            assert body["opening_balances_paise"] == {"INV-1": 9802}
            assert body["ledger"]["invoices"][0]["remaining_paise"] == 0
            assert client.post(f"{base}/next-period", files=files, data={"as_of": "2026-12-31"}).status_code == 409
            review = f"{base}/matches/{before['matches'][0]['candidate_id']}/review"
            assert client.post(review, json={"revision": 1, "action": "REJECT"}).status_code == 409
            next_url = f"/api/v2/runs/{body['run_id']}"
            report = client.get(f"{next_url}/period-report").json()
            assert len(report["periods"]) == 2
            assert report["periods"][0]["short_payment_paise_by_buyer"] == {"Vendor Alpha": 9802}
            assert "PERIOD_CLOSED" in client.get(f"{next_url}/period-report.csv").text

    def test_pilot_workspace_isolation_and_dual_approval(self, tmp_path, monkeypatch):
        import json
        from hashlib import sha256
        from fastapi import FastAPI
        from backend.app.api.access import configure_access
        from backend.app.api.ledger_routes import router as ledger_router
        from backend.app.api.v2_routes import router as v2_router
        from backend.app.api.workspace_routes import router as workspace_router

        tokens = {name: f"{name}-{'x' * 32}" for name in ("alpha", "beta", "gamma")}
        roles = {"alpha": ("one", "admin"), "beta": ("one", "reviewer"), "gamma": ("two", "viewer")}
        config = {sha256(token.encode()).hexdigest(): {"workspace": roles[name][0], "actor": name,
                                                       "role": roles[name][1]} for name, token in tokens.items()}
        monkeypatch.setenv("FINVERITY_ACCESS_JSON", json.dumps(config))
        monkeypatch.setenv("FINVERITY_WORKSPACE_ROOT", str(tmp_path))
        monkeypatch.setenv("FINVERITY_DUAL_APPROVAL_PAISE", "1")
        pilot = FastAPI()
        configure_access(pilot)
        for router in (ledger_router, v2_router, workspace_router):
            pilot.include_router(router)

        def auth(name):
            return {"Authorization": f"Bearer {tokens[name]}"}

        with TestClient(pilot) as client:
            assert client.get("/api/v2/runs").status_code == 401
            created = client.post("/api/v2/runs", json={"mode": "demo"}, headers=auth("alpha"))
            assert created.status_code == 200, created.text
            base = f"/api/v2/runs/{created.json()['run']['run_id']}"
            assert client.get(f"{base}/ledger", headers=auth("gamma")).status_code == 404
            assert client.post("/api/v2/runs", json={"mode": "demo"}, headers=auth("gamma")).status_code == 403
            ledger = client.get(f"{base}/ledger", headers=auth("beta")).json()
            tds = next(item for item in ledger["matches"] if item["reason"] == "POSSIBLE_TDS")
            url = f"{base}/matches/{tds['candidate_id']}/review"
            decision = {"revision": 0, "action": "OVERRIDE", "allocations": tds["proposed_allocations"]}
            preview = client.post(url, params={"preview": True}, json=decision, headers=auth("alpha"))
            assert preview.status_code == 200, preview.text
            assert len(preview.json()["allocations"]) == len(ledger["allocations"]) + 1
            first = client.post(url, json=decision, headers=auth("alpha"))
            assert first.status_code == 200, first.text
            assert first.json()["allocations"] == ledger["allocations"]
            decision["revision"] = 1
            assert client.post(url, json=decision, headers=auth("alpha")).status_code == 409
            second = client.post(url, json=decision, headers=auth("beta"))
            assert second.status_code == 200, second.text
            assert len(second.json()["allocations"]) == len(ledger["allocations"]) + 1


def test_password_protected_pdf_upload_reconciles_without_a_provider(tmp_path, monkeypatch):
    import pymupdf
    import backend.llm_service as llm
    import backend.security as security

    def fail_provider(*args, **kwargs):
        raise AssertionError("PDF import must stay local")

    monkeypatch.setattr(llm, "extract_document", fail_provider)
    monkeypatch.setattr(security, "STORAGE_ROOT", tmp_path / "source")
    init_db(f"sqlite:///{tmp_path / 'offline-pdf.db'}")

    with pymupdf.open() as doc:
        page = doc.new_page()
        page.insert_text((30, 40), "\n".join((
            "Invoice No: OFFLINE-1", "Invoice Date: 01 Dec 2026", "Due Date: 15 Dec 2026",
            "Bill To: Example Buyer", "Subtotal: 100.00", "GST: 18.00", "Total Due: 118.00",
        )), fontname="cour", fontsize=10)
        invoices = doc.tobytes()
    with pymupdf.open() as doc:
        page = doc.new_page()
        def statement_row(*values):
            return "".join(f"{value:<{column}}" for value, column in zip(values, (16, 29, 13, 13, 15)))

        page.insert_text((30, 40), "\n".join((
            statement_row("Date", "Description", "Debit", "Credit", "Balance"),
            statement_row("02/12/2026", "NEFT OFFLINE-1", "-", "118.00", "4000.00"),
            statement_row("02/12/2026", "Outgoing charge", "25.00", "-", "3975.00"),
        )), fontname="cour", fontsize=8)
        locked = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256,
                             user_pw="demo-password", owner_pw="demo-owner")

    files = {"invoices_file": ("invoices.pdf", invoices), "bank_file": ("statement.pdf", locked)}
    with TestClient(app) as client:
        missing = client.post("/api/v2/runs", files=files)
        assert missing.status_code == 422
        assert "password-protected" in missing.json()["detail"]
        wrong = client.post("/api/v2/runs", files=files, data={"bank_pdf_password": "wrong-password"})
        assert wrong.status_code == 422
        assert "incorrect" in wrong.json()["detail"] and "wrong-password" not in wrong.text
        response = client.post("/api/v2/runs", files=files, data={"bank_pdf_password": "demo-password"})
        assert response.status_code == 200, response.text
        body = response.json()
        assert "demo-password" not in response.text
        assert [doc["parse_method"] for doc in body["documents"]] == ["local_pdf", "local_pdf"]
        ledger = client.get(f"/api/v2/runs/{body['run']['run_id']}/ledger").json()
        assert len(ledger["transactions"]) == 1
        assert ledger["allocations"][0]["amount_paise"] == 11800
        assert ledger["invoices"][0]["remaining_paise"] == 0


def test_invoice_pdf_bill_to_block_and_document_pipeline_stay_local(monkeypatch):
    import pymupdf
    import backend.llm_service as llm
    from backend.document_pipeline import parse_verified_document
    from backend.security import verify_upload_bytes

    def fail_provider(*args, **kwargs):
        raise AssertionError("PDF import must not require an API key")

    monkeypatch.setattr(llm, "extract_document", fail_provider)
    with pymupdf.open() as doc:
        page = doc.new_page()
        page.insert_text((30, 40), "\n".join((
            "BILL TO                       FV-001",
            "Aarav Mehta                   Invoice date: 2026-11-01",
            "Demo North Retail             Due date: 2026-12-01",
            "Bengaluru, India (demo)",
            "Subtotal                      50,000.00",
            "Illustrative tax (18%)        9,000.00",
            "TOTAL INVOICE AMOUNT",
            "INR 59,000.00",
            "Invoice reference: FV-001 | No real account or tax ID.",
        )), fontname="cour", fontsize=9)
        pdf_bytes = doc.tobytes()

    parsed = parse_verified_document(verify_upload_bytes("sample.pdf", pdf_bytes), Invoice)
    assert parsed.parse_method == "local_pdf"
    assert len(parsed.rows) == 1
    invoice = parsed.rows[0]
    assert invoice.invoice_id == "FV-001"
    assert invoice.buyer_name == "Demo North Retail"
    assert str(invoice.taxable_amount) == "50000.00"
    assert str(invoice.gst_amount) == "9000.00"


def test_bordered_multipage_bank_pdf_with_right_aligned_columns_parses_locally():
    import pymupdf
    from backend.app.api.local_documents import parse_local_document
    from backend.security import verify_upload_bytes

    def insert_right(page, right_x, y, text, size=8):
        width = pymupdf.get_text_length(text, fontname="helv", fontsize=size)
        page.insert_text((right_x - width, y), text, fontname="helv", fontsize=size)

    def draw_frame(page, y_top, y_bottom):
        xs = (30, 82, 265, 345, 395, 470, 545, 625)
        page.draw_rect(pymupdf.Rect(xs[0], y_top, xs[-1], y_bottom))
        for x in xs[1:-1]:
            page.draw_line((x, y_top), (x, y_bottom))
        page.draw_line((xs[0], y_top + 18), (xs[-1], y_top + 18))

    with pymupdf.open() as doc:
        p1 = doc.new_page(width=650, height=400)
        draw_frame(p1, 80, 260)
        headers = [(38, "Date"), (140, "Narration"), (280, "Chq./Ref.No."), (355, "Value Dt"),
                   (402, "Withdrawal Amt."), (482, "Deposit Amt."), (555, "Closing Balance")]
        for x, label in headers:
            p1.insert_text((x, 93), label, fontname="helv", fontsize=7.5)
        p1.insert_text((38, 120), "01/11/26", fontname="helv", fontsize=8)
        p1.insert_text((90, 120), "NEFT DEMO NORTH RETAIL", fontname="helv", fontsize=8)
        p1.insert_text((90, 130), "INV FV-001", fontname="helv", fontsize=8)
        p1.insert_text((275, 120), "000012345678", fontname="helv", fontsize=8)
        p1.insert_text((355, 120), "01/11/26", fontname="helv", fontsize=8)
        insert_right(p1, 540, 120, "59,000.00")
        insert_right(p1, 618, 120, "59,000.00")
        p1.insert_text((38, 155), "02/11/26", fontname="helv", fontsize=8)
        p1.insert_text((90, 155), "ATM WITHDRAWAL", fontname="helv", fontsize=8)
        p1.insert_text((275, 155), "000012345679", fontname="helv", fontsize=8)
        p1.insert_text((355, 155), "02/11/26", fontname="helv", fontsize=8)
        insert_right(p1, 466, 155, "5,000.00")
        insert_right(p1, 618, 155, "54,000.00")

        p2 = doc.new_page(width=650, height=400)
        p2.insert_text((520, 20), "Page No .: 2", fontname="helv", fontsize=8)
        p2.insert_text((38, 60), "03/11/26", fontname="helv", fontsize=8)
        p2.insert_text((90, 60), "UPI RECEIVED DEMO BLUE", fontname="helv", fontsize=8)
        p2.insert_text((275, 60), "000012345680", fontname="helv", fontsize=8)
        p2.insert_text((355, 60), "03/11/26", fontname="helv", fontsize=8)
        insert_right(p2, 540, 60, "35,400.00")
        insert_right(p2, 618, 60, "89,400.00")
        p2.insert_text((38, 100), "STATEMENT SUMMARY :", fontname="helv", fontsize=8)
        pdf_bytes = doc.tobytes()

    parsed = parse_local_document(verify_upload_bytes("statement.pdf", pdf_bytes), BankCredit)
    assert parsed.parse_method == "local_pdf"
    assert [str(row.amount) for row in parsed.rows] == ["59000.00", "35400.00"]
    assert "FV-001" in parsed.rows[0].narration


@pytest.mark.parametrize("printed_amount", ["-118.00", "−118.00", "(118.00)", "118.00 119.00"])
def test_pdf_money_rejects_negative_or_ambiguous_values(printed_amount):
    from backend.app.api.local_documents import _money

    with pytest.raises(ValueError):
        _money(printed_amount)


def test_import_preview_reports_duplicate_ids_before_upload(tmp_path):
    init_db(f"sqlite:///{tmp_path / 'qa-preview.db'}")
    with TestClient(app) as client:
        duplicate = client.post("/api/v2/imports/preview", data={"kind": "bank_transaction"},
                                files={"source": ("preview.csv", b"txn_id,txn_date,amount\nA,2026-12-20,100\na,2026-12-20,100\n")})
        assert duplicate.status_code == 200, duplicate.text
        assert duplicate.json()["errors"] == [{"line": 3, "fields": [
            {"field": "txn_id", "message": "Duplicate ID first seen on line 2."},
        ]}]
        assert duplicate.json()["normalized_file"] is None
        empty = client.post("/api/v2/imports/preview", data={"kind": "bank_transaction"},
                            files={"source": ("preview.csv", b"txn_id,txn_date,amount\n")})
        assert empty.status_code == 422
        assert "no records" in empty.json()["detail"]


def test_synthetic_website_workflow_from_upload_to_review_and_export(tmp_path, monkeypatch):
    from backend import llm_service, security

    monkeypatch.setattr(security, "STORAGE_ROOT", tmp_path / "qa-docs")
    monkeypatch.setattr(llm_service, "_providers", lambda: iter(()))
    init_db(f"sqlite:///{tmp_path / 'qa-workflow.db'}")
    fixture = Path(__file__).resolve().parents[2] / "shared/demo_data/qa"
    files = {
        field: (filename, (fixture / filename).read_bytes(), mime)
        for field, filename, mime in (("invoices_file", "invoices.json", "application/json"),
                                      ("bank_file", "bank.csv", "text/csv"))
    }
    with TestClient(app) as client:
        created = client.post("/api/v2/runs", files=files, data={"label": "QA upload"})
        assert created.status_code == 200, created.text
        run = created.json()
        run_id = run["run"]["run_id"]
        root = f"/api/v2/runs/{run_id}"
        assert client.get("/api/v2/runs").json()["runs"][0]["run_id"] == run_id
        parsed = client.get(f"{root}/records").json()
        assert (len(parsed["invoices"]), len(parsed["bank_transactions"])) == (5, 8)
        original = client.get(f"{root}/ledger").json()
        invoices = {row["record_id"]: row for row in original["invoices"]}
        assert invoices["QA-001"]["cash_allocated_paise"] == 118001
        assert invoices["QA-002"]["cash_allocated_paise"] == 236000
        assert invoices["QA-003"]["remaining_paise"] == 78000
        assert invoices["QA-004"]["cash_allocated_paise"] == 0
        assert invoices["QA-005"]["remaining_paise"] == 354000
        assert len([d for d in original["discrepancies"] if d["code"] == "DUPLICATE_TRANSACTION"]) == 2
        evidence = client.get(f"{root}/evidence/bank_transaction/QA-T04").json()
        assert evidence["source"]["raw"]["amount"] == "400.00"
        investigation = client.get(f"{root}/investigation", params={"record_id": "QA-004"}).json()
        assert investigation["items_requiring_review"][0]["amount_paise"] == 1000

        tds = next(m for m in original["matches"] if m["reason"] == "POSSIBLE_TDS")
        review = f"{root}/matches/{tds['candidate_id']}/review"
        decision = {"revision": original["revision"], "action": "APPROVE", "note": "Verified synthetic certificate"}
        previewed = client.post(review, json=decision, params={"preview": "true"})
        assert previewed.status_code == 200, previewed.text
        assert client.get(f"{root}/ledger").json() == original
        approved = client.post(review, json=decision)
        assert approved.status_code == 200, approved.text
        assert approved.json() == previewed.json()
        assert client.post(review, json=decision).status_code == 409
        final = approved.json()
        for entry in final["invoices"] + final["transactions"]:
            assert entry["original_paise"] == sum(entry[field] for field in (
                "cash_allocated_paise", "adjustment_paise", "remaining_paise",
            ))
        assert sum(i["cash_allocated_paise"] for i in final["invoices"]) == sum(
            t["cash_allocated_paise"] for t in final["transactions"]
        )
        partial = next(row for row in run["results"] if row["txn_id"] == "QA-T04")
        drafted = client.post(f"/api/v2/results/{partial['db_id']}/followup",
                              json={"tone": "polite", "language": "en"})
        assert drafted.status_code == 200, drafted.text
        assert "₹780.00" in drafted.json()["email_text"]
        exported = client.get(f"{root}/export.csv", params={"view": "ledger"})
        assert exported.status_code == 200
        assert "ALLOCATION,QA-T05,QA-004,,58000" in exported.text
        audits = client.get(f"{root}/audit").json()["events"]
        assert {event["action"] for event in audits} >= {"LEDGER_APPROVE", "DRAFT_CREATED", "EXPORTED"}


def test_negative_credit_in_pdf_is_never_allocated_as_cash():
    import pymupdf
    from backend.app.api.local_documents import parse_local_document

    with pymupdf.open() as source:
        page = source.new_page()
        page.insert_text((30, 40), (
            "Date            Description                  Debit        Credit       Balance\n"
            "02/12/2026      Reversal QA-001              -            -118.00      3882.00\n"
            "02/12/2026      NEFT QA-001                  -            118.00       4000.00"
        ), fontname="cour", fontsize=8)
        verified = verify_upload_bytes("signed-synthetic.pdf", source.tobytes())

    with pytest.raises(ValueError, match="bank statement fields"):
        parse_local_document(verified, BankCredit)


def test_api_responses_disable_caching_and_pure_max_flow_matches_ortools(monkeypatch):
    from backend.app.reconciliation import graph_matching as gm

    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert response.headers.get("cache-control") == "no-store"

    pairs = [("T1", "I1"), ("T1", "I2"), ("T2", "I2"), ("T2", "I3")]
    bank = {"T1": 120, "T2": 80}
    invoices = {"I1": 50, "I2": 100, "I3": 50}
    expected = gm.unique_maximum_flow(pairs, bank, invoices)
    monkeypatch.setattr(gm, "max_flow", None)
    assert gm.unique_maximum_flow(pairs, bank, invoices) == expected
