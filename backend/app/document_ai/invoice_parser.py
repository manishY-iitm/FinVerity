"""Invoice parser wrapping security verification, Pandas normalization, OCR, and GSTIN checks."""

from __future__ import annotations

from dataclasses import dataclass

from ...document_pipeline import ParsedDocumentResult, parse_verified_document
from ...models import Invoice
from ...security import VerifiedUpload, verify_upload_bytes
from ...validators import detect_invoice_flags, is_valid_gstin
from .classification import ClassificationResult, DocumentType, classify_document
from .ocr import OcrExtraction, extract_text_and_pages


@dataclass(frozen=True)
class InvoiceParseOutput:
    invoices: list[Invoice]
    verified: VerifiedUpload
    parse_method: str
    classification: ClassificationResult
    ocr: OcrExtraction | None
    flags_by_invoice_id: dict[str, list[str]]
    gstin_validity_by_invoice_id: dict[str, bool | None]
    diagnostics: dict


def parse_invoices(filename: str | None, data: bytes) -> InvoiceParseOutput:
    """Securely verify and parse invoice files into validated domain Invoice models."""
    verified = verify_upload_bytes(filename, data)
    ocr: OcrExtraction | None = None
    sample_text = ""

    if verified.suffix in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}:
        ocr = extract_text_and_pages(verified.data, verified.suffix)
        sample_text = ocr.text[:1500]
    elif verified.suffix in {".json", ".csv"}:
        sample_text = verified.data[:1500].decode("utf-8-sig", errors="ignore")

    classification = classify_document(sample_text, verified.original_name)
    parsed: ParsedDocumentResult = parse_verified_document(verified, Invoice)
    invoices: list[Invoice] = parsed.rows  # type: ignore[assignment]

    flags = {inv.invoice_id: detect_invoice_flags(inv) for inv in invoices}
    gstin_map = {inv.invoice_id: is_valid_gstin(inv.gstin) for inv in invoices}

    return InvoiceParseOutput(
        invoices=invoices,
        verified=verified,
        parse_method=parsed.parse_method,
        classification=classification,
        ocr=ocr,
        flags_by_invoice_id=flags,
        gstin_validity_by_invoice_id=gstin_map,
        diagnostics={
            **(parsed.diagnostics or {}),
            "detected_doc_type": classification.doc_type.value,
            "invalid_gstin_count": sum(1 for valid in gstin_map.values() if valid is False),
        },
    )


__all__ = ["DocumentType", "InvoiceParseOutput", "parse_invoices"]
