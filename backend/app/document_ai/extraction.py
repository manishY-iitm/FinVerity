"""Layout-aware, source-attributed structured extraction (returns null for missing fields, never fabricates)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from .ocr import OcrExtraction, TextBlock
from .validation import DocumentValidationReport, validate_invoice_extraction


@dataclass(frozen=True)
class ExtractedField:
    value: str | None
    confidence: float
    source_text: str | None
    page: int | None
    bbox: tuple[float, float, float, float] | None
    method: str


@dataclass(frozen=True)
class StructuredInvoiceExtraction:
    invoice_number: ExtractedField
    buyer_name: ExtractedField
    supplier_name: ExtractedField
    invoice_date: ExtractedField
    due_date: ExtractedField
    gstin: ExtractedField
    subtotal: ExtractedField
    tax_amount: ExtractedField
    invoice_total: ExtractedField
    validation: DocumentValidationReport


_MISSING = ExtractedField(value=None, confidence=0.0, source_text=None, page=None, bbox=None, method="not_found")

_PATTERNS: dict[str, tuple[re.Pattern[str], float]] = {
    "invoice_number": (re.compile(r"(?:tax\s+)?invoice\s*(?:id|no\.?|number|#)?\s*[:\-]?\s*([A-Z]{2,6}[-/][A-Z0-9\-/]{2,30})", re.IGNORECASE), 0.94),
    "buyer_name": (re.compile(r"(?:buyer|bill\s+to|customer)\s*[:\-]\s*([^\n,;]{2,80})", re.IGNORECASE), 0.88),
    "supplier_name": (re.compile(r"(?:supplier|seller|from)\s*[:\-]\s*([^\n,;]{2,80})", re.IGNORECASE), 0.88),
    "invoice_date": (re.compile(r"(?:invoice|bill)\s*date\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})", re.IGNORECASE), 0.92),
    "due_date": (re.compile(r"due\s*date\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})", re.IGNORECASE), 0.92),
    "gstin": (re.compile(r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b", re.IGNORECASE), 0.95),
    "subtotal": (re.compile(r"(?:taxable(?:\s+amount|\s+value)?|sub[\s\-]?total)\s*[:\-]?\s*(?:INR|Rs\.?|₹)?\s*([0-9,]+(?:\.[0-9]{1,2})?)", re.IGNORECASE), 0.91),
    "tax_amount": (re.compile(r"(?:total\s+)?(?:gst|tax)(?:\s+amount)?\s*[:\-]?\s*(?:INR|Rs\.?|₹)?\s*([0-9,]+(?:\.[0-9]{1,2})?)", re.IGNORECASE), 0.90),
    "invoice_total": (re.compile(r"(?<!sub)(?<!sub-)(?<!sub\s)\b(?:grand\s+|invoice\s+)?total\s*(?:amount)?\s*[:\-]?\s*(?:INR|Rs\.?|₹)?\s*([0-9,]+(?:\.[0-9]{1,2})?)", re.IGNORECASE), 0.92),
}


def _to_decimal(field: ExtractedField) -> Decimal | None:
    if field.value is None:
        return None
    try:
        return Decimal(field.value.replace(",", "").strip())
    except InvalidOperation:
        return None


def _normalize_money_str(raw: str) -> str:
    return raw.replace(",", "").strip()


def _find_field_with_bbox(
    field_name: str,
    blocks: tuple[TextBlock, ...],
    fallback_text: str,
    method: str,
) -> ExtractedField:
    pattern, base_conf = _PATTERNS[field_name]
    is_money = field_name in {"subtotal", "tax_amount", "invoice_total"}

    # Search block-by-block first to preserve exact page & bounding-box provenance
    for blk in blocks:
        match = pattern.search(blk.text)
        if match:
            val = match.group(1).strip()
            if is_money:
                val = _normalize_money_str(val)
            elif field_name == "gstin":
                val = val.upper()
            return ExtractedField(
                value=val,
                confidence=base_conf,
                source_text=match.group(0).strip()[:160],
                page=blk.page,
                bbox=blk.bbox,
                method=method,
            )

    match = pattern.search(fallback_text)
    if match:
        val = match.group(1).strip()
        if is_money:
            val = _normalize_money_str(val)
        elif field_name == "gstin":
            val = val.upper()
        return ExtractedField(
            value=val,
            confidence=round(base_conf - 0.05, 2),
            source_text=match.group(0).strip()[:160],
            page=1 if fallback_text else None,
            bbox=None,
            method=method,
        )

    return _MISSING


def extract_invoice_fields_with_provenance(
    ocr: OcrExtraction,
    *,
    is_duplicate_doc: bool = False,
) -> StructuredInvoiceExtraction:
    """Extract invoice fields with source text, page, bbox, and validation report.

    Missing values remain None — nothing is inferred or fabricated.
    """
    method = ocr.method if ocr.text else "not_found"
    fields = {
        name: _find_field_with_bbox(name, ocr.blocks, ocr.text, method)
        for name in _PATTERNS
    }

    report = validate_invoice_extraction(
        subtotal=_to_decimal(fields["subtotal"]),
        tax_amount=_to_decimal(fields["tax_amount"]),
        invoice_total=_to_decimal(fields["invoice_total"]),
        invoice_number=fields["invoice_number"].value,
        buyer_name=fields["buyer_name"].value,
        supplier_name=fields["supplier_name"].value,
        invoice_date=fields["invoice_date"].value,
        due_date=fields["due_date"].value,
        gstin=fields["gstin"].value,
        raw_text=ocr.text,
        is_duplicate_doc=is_duplicate_doc,
    )

    return StructuredInvoiceExtraction(
        invoice_number=fields["invoice_number"],
        buyer_name=fields["buyer_name"],
        supplier_name=fields["supplier_name"],
        invoice_date=fields["invoice_date"],
        due_date=fields["due_date"],
        gstin=fields["gstin"],
        subtotal=fields["subtotal"],
        tax_amount=fields["tax_amount"],
        invoice_total=fields["invoice_total"],
        validation=report,
    )
