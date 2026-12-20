"""Document parsing pipeline: Pandas/NumPy tabular normalization + PyMuPDF + OCR detection + AI fallback."""

from __future__ import annotations

import io
import re
import shutil
from dataclasses import dataclass
from typing import TypeVar

from pydantic import BaseModel, TypeAdapter

from .app.api.local_documents import parse_local_document
from .models import BankCredit, Invoice
from .security import MAX_PDF_PAGES, VerifiedUpload

try:
    import numpy as np
    import pandas as pd
except ImportError:  # pragma: no cover
    np = None
    pd = None

try:
    import fitz  # PyMuPDF
except ImportError:  # pragma: no cover
    fitz = None

T = TypeVar("T", bound=BaseModel)

MAX_ROWS = 250

# Column alias normalization for common Indian bank CSV/Excel exports (HDFC, ICICI, SBI, Axis)
BANK_COLUMN_ALIASES = {
    "txn_id": ["txn_id", "transaction_id", "ref_no", "chq_ref_no", "reference", "sr_no"],
    "utr": ["utr", "utr_no", "utr_number", "rrn", "ref_number"],
    "txn_date": ["txn_date", "date", "value_date", "transaction_date", "txn_dt"],
    "narration": ["narration", "description", "particulars", "remarks", "details"],
    "payer_name": ["payer_name", "party", "counterparty", "sender", "remitter"],
    "amount": ["amount", "credit", "deposit", "deposit_amt", "cr_amount", "credit_amount"],
    "credit_note_amount": ["credit_note_amount", "credit_note", "cn_amount"],
}

INVOICE_COLUMN_ALIASES = {
    "invoice_id": ["invoice_id", "inv_no", "invoice_no", "invoice_number", "bill_no"],
    "buyer_name": ["buyer_name", "customer", "customer_name", "client", "party_name"],
    "gstin": ["gstin", "gst_no", "gst_number", "buyer_gstin"],
    "invoice_date": ["invoice_date", "inv_date", "date", "bill_date"],
    "due_date": ["due_date", "payment_due", "due_on"],
    "taxable_amount": ["taxable_amount", "taxable", "subtotal", "base_amount"],
    "gst_amount": ["gst_amount", "gst", "tax", "tax_amount"],
}


@dataclass(frozen=True)
class ParsedDocumentResult:
    rows: list[BaseModel]
    parse_method: str
    page_count: int | None
    ocr_available: bool
    extracted_text_preview: str | None = None
    diagnostics: dict | None = None


def _normalize_header(col: object) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(col).strip().lower()).strip("_")


def _clean_currency_series(series):
    if pd is None:
        return series
    return (
        series.astype(str)
        .str.replace("₹", "", regex=False)
        .str.replace(",", "", regex=False)
        .str.strip()
        .replace({"": None, "nan": None, "None": None})
    )


def _rename_with_aliases(df, alias_map: dict[str, list[str]]):
    normalized = {_normalize_header(col): col for col in df.columns}
    rename_dict: dict[object, str] = {}
    for canonical, aliases in alias_map.items():
        if canonical in normalized:
            rename_dict[normalized[canonical]] = canonical
            continue
        for alias in aliases:
            if alias in normalized:
                rename_dict[normalized[alias]] = canonical
                break
    return df.rename(columns=rename_dict)


def _clean_currency_value(value: str) -> str:
    return re.sub(r"[,₹$€£\s]|(?i:inr|rs\.?)", "", value).strip()


def _parse_tabular_stdlib(data: bytes, suffix: str, model: type[T]) -> tuple[list[T], dict]:
    import csv

    aliases = BANK_COLUMN_ALIASES if model is BankCredit else INVOICE_COLUMN_ALIASES
    alias_lookup = {
        alias: canonical
        for canonical, names in aliases.items()
        for alias in names
    }
    if suffix == ".csv":
        reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))
        headers = [h or "" for h in (reader.fieldnames or [])]
        raw_rows = list(reader)
    elif suffix == ".xlsx":
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            ws = wb.active
            iterator = ws.iter_rows(values_only=True)
            header_row = next(iterator, ())
            headers = ["" if c is None else str(c) for c in header_row]
            raw_rows = [
                {h: ("" if v is None else str(v)) for h, v in zip(headers, row)}
                for row in iterator
            ]
        finally:
            wb.close()
    else:
        raise ValueError(f"Unsupported tabular format: {suffix}")

    rename = {}
    for col in headers:
        norm = re.sub(r"[^a-z0-9]+", "_", col.strip().lower()).strip("_")
        if norm in alias_lookup:
            rename[col] = alias_lookup[norm]

    records: list[dict] = []
    dropped_non_credit = 0
    for row in raw_rows:
        mapped: dict[str, str] = {}
        for col, val in row.items():
            text = ("" if val is None else str(val)).strip()
            if not text:
                continue
            key = rename.get(col, col)
            if key in ("amount", "credit_note_amount", "taxable_amount", "gst_amount"):
                text = _clean_currency_value(text)
            mapped[key] = text
        if not mapped:
            continue
        if model is BankCredit and "amount" in mapped:
            try:
                if float(mapped["amount"]) <= 0:
                    dropped_non_credit += 1
                    continue
            except ValueError:
                dropped_non_credit += 1
                continue
        records.append(mapped)

    if len(records) > MAX_ROWS:
        raise ValueError(f"Each upload supports at most {MAX_ROWS} rows.")
    if model is BankCredit:
        for idx, rec in enumerate(records, start=1):
            rec.setdefault("txn_id", f"TXN-{idx:04d}")

    validated = TypeAdapter(list[model]).validate_python(records)
    return validated, {
        "engine": "stdlib",
        "row_count": len(validated),
        "dropped_non_credit_rows": dropped_non_credit,
        "columns_detected": [rename.get(c, c) for c in headers],
    }


def parse_tabular_with_pandas(
    data: bytes,
    suffix: str,
    model: type[T],
) -> tuple[list[T], dict]:
    """Normalize CSV or Excel statements via Pandas & NumPy before strict Pydantic validation."""
    if pd is None:
        return _parse_tabular_stdlib(data, suffix, model)

    buffer = io.BytesIO(data)
    if suffix == ".csv":
        df = pd.read_csv(buffer, dtype=str, keep_default_na=False)
    elif suffix == ".xlsx":
        df = pd.read_excel(buffer, dtype=str, engine="openpyxl").fillna("")
    else:
        raise ValueError(f"Unsupported tabular format: {suffix}")

    aliases = BANK_COLUMN_ALIASES if model is BankCredit else INVOICE_COLUMN_ALIASES
    df = _rename_with_aliases(df, aliases)

    # Drop completely blank rows
    df = df.replace(r"^\s*$", np.nan if np is not None else None, regex=True).dropna(how="all")

    # Auto-clean Indian rupee symbols/commas in money columns
    for money_col in ("amount", "credit_note_amount", "taxable_amount", "gst_amount"):
        if money_col in df.columns:
            df[money_col] = _clean_currency_series(df[money_col])

    # Omit debit-only or zero-credit bank rows when statement includes separate deposit column
    dropped_non_credit = 0
    if model is BankCredit and "amount" in df.columns:
        numeric_amt = pd.to_numeric(df["amount"], errors="coerce")
        keep_mask = numeric_amt.notna() & (numeric_amt > 0)
        dropped_non_credit = int((~keep_mask).sum())
        df = df.loc[keep_mask].copy()

    if len(df) > MAX_ROWS:
        raise ValueError(f"Each upload supports at most {MAX_ROWS} rows.")

    if model is BankCredit and "txn_id" not in df.columns:
        df["txn_id"] = [f"TXN-{i + 1:04d}" for i in range(len(df))]

    records: list[dict] = []
    for raw in df.to_dict(orient="records"):
        cleaned = {
            str(k): str(v).strip()
            for k, v in raw.items()
            if v is not None and not (isinstance(v, float) and np is not None and np.isnan(v)) and str(v).strip() != ""
        }
        if cleaned:
            records.append(cleaned)

    adapter = TypeAdapter(list[model])
    validated = adapter.validate_python(records)
    diagnostics = {
        "engine": "pandas",
        "row_count": len(validated),
        "dropped_non_credit_rows": dropped_non_credit,
        "columns_detected": [str(c) for c in df.columns],
    }
    return validated, diagnostics


def inspect_pdf_with_pymupdf(data: bytes) -> tuple[int, str]:
    """Extract embedded text from digital PDFs using PyMuPDF while enforcing page limits."""
    if fitz is None:
        return 0, ""
    doc = fitz.open(stream=data, filetype="pdf")
    try:
        page_count = doc.page_count
        if page_count > MAX_PDF_PAGES:
            raise ValueError(f"PDF exceeds maximum supported limit of {MAX_PDF_PAGES} pages.")
        chunks = [page.get_text("text") for page in doc]
        return page_count, "\n".join(chunks).strip()
    finally:
        doc.close()


def is_tesseract_available() -> bool:
    return shutil.which("tesseract") is not None


def parse_verified_document(verified: VerifiedUpload, model: type[T]) -> ParsedDocumentResult:
    """Unified secure parsing pipeline returning rows + extraction provenance."""
    ocr_ready = is_tesseract_available()
    adapter = TypeAdapter(list[model])

    if verified.suffix == ".json":
        rows = adapter.validate_json(verified.data.removeprefix(b"\xef\xbb\xbf"))
        if len(rows) > MAX_ROWS:
            raise ValueError(f"Each upload supports at most {MAX_ROWS} rows.")
        return ParsedDocumentResult(
            rows=rows,
            parse_method="json",
            page_count=None,
            ocr_available=ocr_ready,
            diagnostics={"row_count": len(rows)},
        )

    if verified.suffix in {".csv", ".xlsx"}:
        rows, diag = parse_tabular_with_pandas(verified.data, verified.suffix, model)
        return ParsedDocumentResult(
            rows=rows,
            parse_method="csv" if verified.suffix == ".csv" else "excel",
            page_count=None,
            ocr_available=ocr_ready,
            diagnostics=diag,
        )

    # PDF / image path: always extract locally without requiring external API keys
    text_preview: str | None = None
    if verified.suffix == ".pdf":
        _, text = inspect_pdf_with_pymupdf(verified.data)
        text_preview = text[:800] if text else None

    local = parse_local_document(verified, model)
    return ParsedDocumentResult(
        rows=local.rows,
        parse_method=local.parse_method,
        page_count=local.page_count,
        ocr_available=ocr_ready,
        extracted_text_preview=text_preview,
        diagnostics={
            **local.diagnostics,
            "pymupdf_text_chars": len(text_preview or ""),
            "ocr_binary_available": ocr_ready,
        },
    )
