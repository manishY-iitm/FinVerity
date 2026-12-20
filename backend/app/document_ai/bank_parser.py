"""Bank statement parser wrapping security verification, Pandas normalization, OCR, and duplicate UTR checks."""

from __future__ import annotations

from dataclasses import dataclass

from ...document_pipeline import ParsedDocumentResult, parse_verified_document
from ...models import BankCredit
from ...security import VerifiedUpload, verify_upload_bytes
from ...validators import detect_credit_flags, detect_duplicate_utrs
from .classification import ClassificationResult, classify_document
from .ocr import OcrExtraction, extract_text_and_pages


@dataclass(frozen=True)
class BankParseOutput:
    credits: list[BankCredit]
    verified: VerifiedUpload
    parse_method: str
    classification: ClassificationResult
    ocr: OcrExtraction | None
    duplicate_utrs: set[str]
    flags_by_txn_id: dict[str, list[str]]
    diagnostics: dict


def parse_bank_statement(filename: str | None, data: bytes) -> BankParseOutput:
    """Securely verify and parse bank statement files into validated BankCredit models."""
    verified = verify_upload_bytes(filename, data)
    ocr: OcrExtraction | None = None
    sample_text = ""

    if verified.suffix in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}:
        ocr = extract_text_and_pages(verified.data, verified.suffix)
        sample_text = ocr.text[:1500]
    elif verified.suffix in {".json", ".csv"}:
        sample_text = verified.data[:1500].decode("utf-8-sig", errors="ignore")

    classification = classify_document(sample_text, verified.original_name)
    parsed: ParsedDocumentResult = parse_verified_document(verified, BankCredit)
    credits: list[BankCredit] = parsed.rows  # type: ignore[assignment]

    dup_utrs = detect_duplicate_utrs(credits)
    flags = {txn.txn_id: detect_credit_flags(txn, dup_utrs) for txn in credits}

    return BankParseOutput(
        credits=credits,
        verified=verified,
        parse_method=parsed.parse_method,
        classification=classification,
        ocr=ocr,
        duplicate_utrs=dup_utrs,
        flags_by_txn_id=flags,
        diagnostics={
            **(parsed.diagnostics or {}),
            "detected_doc_type": classification.doc_type.value,
            "duplicate_utr_count": len(dup_utrs),
        },
    )


__all__ = ["BankParseOutput", "parse_bank_statement"]
