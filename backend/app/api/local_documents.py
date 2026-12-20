"""Local PDF and image import for the reconciliation upload API."""

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from hashlib import sha256
import re
import shutil

import pymupdf

from ..schemas.models import BankTransaction, Invoice

MAX_BANK_PAGES = 100
MAX_INVOICE_PAGES = 25
MAX_ROWS = 250
MONEY = re.compile(r"(?<![\d.,])\d[\d,]*\.\d{2}(?!\d)")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[ /-][A-Za-z]{3,9}[ /-]\d{2,4}")


@dataclass
class LocalDocument:
    rows: list
    parse_method: str
    page_count: int
    diagnostics: dict


def _date(value):
    match = DATE.search(value)
    if not match:
        raise ValueError("Missing transaction or invoice date.")
    raw = match.group()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d/%m/%y", "%d-%m-%Y", "%d-%m-%y", "%d.%m.%Y",
                "%d %b %Y", "%d %B %Y", "%d %b %y", "%d-%b-%Y", "%d-%b-%y", "%d/%b/%Y"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    raise ValueError("Unsupported document date format.")


def _money(value):
    normalized = value.strip().replace(",", "").replace("₹", "").strip()
    if re.fullmatch(r"\d+(?:\.\d{1,2})?", normalized):
        return Decimal(normalized)
    match = MONEY.search(value)
    if not match:
        raise ValueError("Missing amount.")
    return Decimal(match.group().replace(",", ""))


def _invoice(text):
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    fields = {}
    for position, line in enumerate(lines):
        if re.match(r"Invoice\s+(?:No\.?|Number|ID)", line, re.IGNORECASE) and "Due Date" in line:
            columns = re.split(r"\s{2,}", lines[position + 1]) if position + 1 < len(lines) else []
            if len(columns) == 3:
                fields.update(invoice_id=columns[0], invoice_date=_date(columns[1]), due_date=_date(columns[2]))
        if re.search(r"\bBILL FROM\b", line, re.I) and re.search(r"\bBILL TO\b", line, re.I):
            names = re.split(r"\s{2,}", lines[position + 1]) if position + 1 < len(lines) else []
            if len(names) == 2:
                fields["buyer_name"] = names[1]
        for name, label in (
            ("invoice_id", r"Invoice\s+(?:No\.?|Number|ID)"),
            ("invoice_date", "Invoice Date"), ("due_date", "Due Date"),
            ("buyer_name", r"(?:Bill(?:ed)? To|Buyer(?: Name)?|Customer(?: Name)?)"),
        ):
            match = re.match(rf"{label}\s*[:#]\s*(.+)$", line, re.I)
            if match and name not in fields:
                fields[name] = _date(match[1]) if name.endswith("_date") else match[1].strip()
        for name, label in (
            ("taxable_amount", r"(?:Subtotal|Taxable(?: Amount| Value))"),
            ("gst_amount", r"(?:GST|Total GST|Tax Amount)"),
            ("printed_total", r"(?:Total Due|Grand Total|Invoice Total)"),
        ):
            match = re.match(rf"{label}\b\s*[:]?\s*(.*)$", line, re.I)
            if not match or (name == "gst_amount" and match[1].lstrip().upper().startswith("IN:")):
                continue
            tail = match[1]
            if name == "gst_amount" and re.search(r"not charged|exempt|nil", tail, re.I):
                fields[name] = Decimal(0)
            else:
                try:
                    fields[name] = _money(tail)
                except ValueError:
                    continue
    billed = fields.pop("printed_total", None)
    if billed is not None and "taxable_amount" in fields and "gst_amount" in fields:
        if billed != fields["taxable_amount"] + fields["gst_amount"]:
            raise ValueError("The printed total does not agree with subtotal and GST.")
    return Invoice.model_validate(fields)


def _header(value):
    key = re.sub(r"[^a-z0-9]+", " ", value.casefold()).strip()
    key = re.sub(r"\s+(?:inr|rs)$", "", key)
    groups = {
        "date": r"(?:txn |tran |trans |transaction |posting |value |book )?(?:date|dt)",
        "credit": r"(?:credit(?: amount| amt)?|deposit(?: amount| amt)?|cr(?: amount| amt)?|paid in|money in)",
        "debit": r"(?:debit(?: amount| amt)?|withdrawals?(?: amount| amt)?|dr(?: amount| amt)?|paid out|money out)",
        "narration": r"(?:particulars|description|narration|details|transaction details|transaction particulars|remarks)",
        "reference": r"(?:utr(?: no| number)?|rrn|ref(?: no| number)?|cheque(?: no| number)?|chq(?: ref)?(?: no| number)?)",
        "balance": r"(?:closing |running |available )?balance(?: amount)?",
    }
    return next((field for field, pattern in groups.items() if re.fullmatch(pattern, key)), None)


def _bank_lines(text, previous_columns):
    columns = previous_columns
    for line in text.splitlines():
        tokens = [(match.start(), match.group()) for match in re.finditer(r"\S+(?: \S+)*", line)]
        labels = {field: position for position, value in tokens if (field := _header(value))}
        if {"date", "credit", "debit"} <= labels.keys():
            columns = sorted((position, field) for field, position in labels.items())
            continue
        if not columns or not DATE.match(line.strip()):
            continue
        cells = {}
        for position, value in tokens:
            # Numeric columns may contain right-aligned values. Use the last preceding header.
            field = next((field for start, field in reversed(columns) if position >= start - 2), None)
            if field:
                cells[field] = f"{cells.get(field, '')} {value}".strip()
        if "date" in cells and ("credit" in cells or "debit" in cells):
            yield cells, columns
    yield None, columns


def _bank_table(page):
    try:
        tables = page.find_tables().tables
    except (RuntimeError, ValueError):
        return []
    rows = []
    for table in tables:
        fields = [_header(cell or "") for cell in table.header.names]
        if not {"date", "credit", "debit"} <= set(fields):
            continue
        for cells in table.extract():
            row = {field: (cell or "").strip() for field, cell in zip(fields, cells) if field}
            if DATE.search(row.get("date", "")):
                rows.append(row)
    return rows


def _credit(row, counts, start, end):
    raw = row.get("credit", "").strip()
    if not raw or re.fullmatch(r"[-–—]+", raw):
        return None
    amount = _money(raw)
    if not amount:
        return None
    debit = row.get("debit", "").strip()
    if debit and not re.fullmatch(r"[-–—]+", debit) and _money(debit):
        raise ValueError("A transaction row contains both a positive debit and credit.")
    when = _date(row["date"])
    if start and when < start or end and when > end:
        return None
    narration = row.get("narration", "")
    reference = row.get("reference", "").strip()
    utr = reference if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9/-]{5,119}", reference) and reference.strip("0") else None
    signature = sha256(repr((when, amount, reference, narration)).encode()).hexdigest()[:20]
    counts[signature] += 1
    return BankTransaction(txn_id=f"PDF-{signature}-{counts[signature]}", utr=utr,
                           txn_date=when, amount=amount, narration=narration)


def parse_local_document(verified, model, *, password=None, start: date | None = None, end: date | None = None):
    if start and end and start > end:
        raise ValueError("The statement start date must come before its end date.")
    if password and len(password) > 512:
        raise ValueError("The PDF password is too long.")
    is_pdf = verified.suffix == ".pdf"
    bank = model is BankTransaction
    try:
        original = pymupdf.open(stream=verified.data, filetype=verified.suffix.lstrip("."))
    except (RuntimeError, ValueError) as exc:
        raise ValueError("The uploaded document is damaged or could not be opened.") from exc
    with original:
        if original.needs_pass:
            if not password:
                raise ValueError("This PDF is password-protected. Enter its PDF password or upload an unlocked copy.")
            if not original.authenticate(password):
                raise ValueError("The PDF password is incorrect.")
        document = original
        if not is_pdf:
            try:
                document = pymupdf.open("pdf", original.convert_to_pdf())
            except (RuntimeError, ValueError) as exc:
                raise ValueError("The image could not be opened for local OCR.") from exc
        try:
            return _parse_pages(document, bank, start, end)
        finally:
            if document is not original:
                document.close()


def _parse_pages(document, bank, start, end):
    maximum = MAX_BANK_PAGES if bank else MAX_INVOICE_PAGES
    if not 1 <= document.page_count <= maximum:
        raise ValueError(f"This upload supports up to {maximum} pages.")
    rows, counts, columns, ocr_pages = [], Counter(), None, 0
    for page in document:
        text = page.get_text(sort=True)
        if len(text.strip()) < 20:
            if not shutil.which("tesseract"):
                raise ValueError(f"Page {page.number + 1} is scanned. Install local Tesseract OCR or upload a searchable PDF.")
            try:
                text = page.get_text(sort=True, textpage=page.get_textpage_ocr(language="eng", dpi=180, full=True))
            except (RuntimeError, ValueError) as exc:
                raise ValueError("Local OCR failed. Check that Tesseract English language data is installed.") from exc
            ocr_pages += 1
        try:
            if not bank:
                rows.append(_invoice(text))
            else:
                candidates = _bank_table(page) if len(page.get_text().strip()) >= 20 else []
                fallback = list(_bank_lines(text, columns))
                columns = fallback[-1][1]
                observed = candidates or [row for row, _ in fallback[:-1]]
                has_transaction_lines = any(DATE.match(line.strip()) and MONEY.search(line) for line in text.splitlines())
                if not observed and has_transaction_lines:
                    raise ValueError("Could not separate the debit and credit columns.")
                for item in observed:
                    credit = _credit(item, counts, start, end)
                    if credit is not None:
                        rows.append(credit)
        except ValueError as exc:
            kind = "bank statement" if bank else "invoice"
            raise ValueError(f"Could not read all required {kind} fields on page {page.number + 1}. "
                             "Check the source layout or export this file as CSV.") from exc
        if len(rows) > MAX_ROWS:
            raise ValueError(f"This upload contains more than {MAX_ROWS} incoming records. "
                             "Choose a narrower statement date range or split the file.")
    if not rows:
        raise ValueError("No incoming bank credits were found in this layout or date range." if bank else
                         "No invoices could be read from this PDF.")
    return LocalDocument(rows=rows, parse_method="local_ocr" if ocr_pages else "local_pdf",
                         page_count=document.page_count, diagnostics={"row_count": len(rows), "ocr_pages": ocr_pages})
