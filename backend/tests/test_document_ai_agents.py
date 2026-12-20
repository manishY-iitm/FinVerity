"""Unit tests for backend/app/document_ai/* and backend/app/agents/*."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pymupdf

from backend.app.agents import build_explanation, generate_review_draft, investigate_result
from backend.app.document_ai import (
    DocumentType,
    classify_document,
    extract_text_and_pages,
    parse_bank_statement,
    parse_invoices,
)
from backend.models import FollowupRequest, MathLine, ReconcileResult, Status

DEMO_DIR = Path(__file__).resolve().parents[2] / "shared" / "demo_data"


class TestDocumentAI:
    def test_ocr_extracts_digital_pdf_without_deprecation(self):
        doc = pymupdf.open()
        page = doc.new_page()
        page.insert_text(
            (72, 72),
            "TAX INVOICE INV-2026-42 Buyer: Acme Foods Pvt Ltd GSTIN 27AAPFU0939F1Z5 Taxable 50000 GST 9000",
        )
        pdf_bytes = doc.tobytes()
        doc.close()

        result = extract_text_and_pages(pdf_bytes, ".pdf")
        assert result.page_count == 1
        assert result.method == "pymupdf_text"
        assert result.is_scanned is False
        assert "INV-2026-42" in result.text

    def test_ocr_flags_blank_pdf_as_scanned(self):
        doc = pymupdf.open()
        doc.new_page()
        pdf_bytes = doc.tobytes()
        doc.close()

        result = extract_text_and_pages(pdf_bytes, ".pdf")
        assert result.page_count == 1
        assert result.is_scanned is True
        assert result.method in {"needs_ai_vision", "tesseract_ocr"}

    def test_classify_document_types(self):
        inv = classify_document("Tax Invoice INV-01 GSTIN Taxable Amount Due Date CGST SGST")
        assert inv.doc_type == DocumentType.INVOICE
        assert inv.confidence >= 0.70

        bank = classify_document("Bank Statement NEFT UTR Opening Balance Closing Balance Narration")
        assert bank.doc_type == DocumentType.BANK_STATEMENT
        assert bank.confidence >= 0.70

        cn = classify_document("Credit Note CN-09 Credit Note Amount")
        assert cn.doc_type == DocumentType.CREDIT_NOTE

        unknown = classify_document("hello world")
        assert unknown.doc_type == DocumentType.UNKNOWN

    def test_invoice_and_bank_parsers_on_demo_fixtures(self):
        inv_bytes = (DEMO_DIR / "invoices.json").read_bytes()
        bank_bytes = (DEMO_DIR / "bank_statement.csv").read_bytes()

        inv_out = parse_invoices("invoices.json", inv_bytes)
        bank_out = parse_bank_statement("bank_statement.csv", bank_bytes)

        assert len(inv_out.invoices) == 12
        assert inv_out.parse_method == "json"
        assert len(bank_out.credits) == 10
        assert bank_out.parse_method == "csv"
        assert bank_out.classification.doc_type == DocumentType.BANK_STATEMENT


class TestAgents:
    def _sample_result(self, status: Status, *, days_overdue: int = 0) -> ReconcileResult:
        return ReconcileResult(
            result_id="invoice:INV-99",
            status=status,
            confidence=0.92,
            buyer_name="Kaveri Logistics Pvt Ltd",
            gstin="27AABCK1234D1Z5",
            invoice_ids=["INV-99"],
            txn_id="TXN-1",
            utr="UTR0099",
            txn_date=date(2026, 12, 1),
            narration="NEFT INV-99",
            taxable_amount=50000.0,
            gst_amount=9000.0,
            amount_expected=59000.0,
            amount_received=0.0 if status == Status.UNPAID_OVERDUE else 54000.0,
            variance_amount=59000.0 if status == Status.UNPAID_OVERDUE else 5000.0,
            days_overdue=days_overdue,
            reason_short="Test reason",
            explanation="Deterministic check ran on the invoice.",
            math_breakdown=[
                MathLine(label="Invoice total", amount=59000.0),
                MathLine(label="Bank credit received", amount=0.0 if status == Status.UNPAID_OVERDUE else 54000.0),
            ],
        )

    def test_investigation_flags_msme_breach_and_duplicate_utr(self):
        unpaid = self._sample_result(Status.UNPAID_OVERDUE, days_overdue=52)
        report = investigate_result(unpaid, extra_flags=["MSME_45DAY_OVERDUE"])
        assert report.severity == "critical"
        assert report.needs_human_review is True
        assert "MSME_45DAY_BREACH" in report.root_cause_signals

        matched = self._sample_result(Status.MATCHED)
        dup_report = investigate_result(matched, extra_flags=["DUPLICATE_UTR"])
        assert dup_report.severity == "critical"
        assert dup_report.needs_human_review is True
        assert "DUPLICATE_UTR" in dup_report.root_cause_signals

    def test_explanation_includes_verified_signals_without_ai(self):
        res = self._sample_result(Status.LIKELY_TDS)
        report = investigate_result(res)
        explanation = build_explanation(res, report, use_ai_polish=False)
        assert "Deterministic check ran on the invoice." in explanation
        assert "likely tds deduction" in explanation.lower()
        assert "Form 16A" in explanation

    def test_draft_generator_never_auto_sends(self):
        req = FollowupRequest(
            result_id="invoice:INV-99",
            buyer_name="Kaveri Logistics Pvt Ltd",
            invoice_ids=["INV-99"],
            status=Status.UNPAID_OVERDUE,
            amount_expected=59000.0,
            amount_received=0.0,
            variance_amount=59000.0,
            utr=None,
            days_overdue=52,
            tone="msme_45day",
            language="hinglish",
        )
        draft = generate_review_draft(req)
        assert draft.requires_human_approval is True
        assert draft.auto_sent is False
        assert draft.wa_link.startswith("https://wa.me/?text=")
        assert "INV-99" in draft.subject
