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
