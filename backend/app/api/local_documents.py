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
NEGATIVE_MONEY = re.compile(r"[-−–]\s*(?:₹\s*)?\d|\(\s*(?:₹\s*)?\d[\d,.]*\s*\)")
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
    if NEGATIVE_MONEY.search(value):
        raise ValueError("Negative amounts cannot be imported as positive money.")
    normalized = value.strip().replace(",", "").replace("₹", "").strip()
    if re.fullmatch(r"\d+(?:\.\d{1,2})?", normalized):
        return Decimal(normalized)
    matches = MONEY.findall(value)
    if len(matches) != 1:
        raise ValueError("Expected one unambiguous amount.")
    return Decimal(matches[0].replace(",", ""))


def _left_column(line: str) -> str:
    return re.split(r"\s{2,}", line.strip(), maxsplit=1)[0].strip()


def _bill_to_block(lines: list[str], position: int, line: str) -> dict:
    found = {}
    columns = re.split(r"\s{2,}", line)
    if len(columns) == 2 and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9/_-]{1,63}", columns[1]):
        found["invoice_id"] = columns[1]
    if position + 1 < len(lines):
        first = _left_column(lines[position + 1])
        second = _left_column(lines[position + 2]) if position + 2 < len(lines) else ""
        if first and not re.search(r"\b(?:date|gst|subtotal|total)\b", first, re.I):
            use_second = (
                bool(second)
                and "," not in second
                and not DATE.search(second)
                and not re.search(r"\b(?:description|subtotal|gst|tax|total|invoice|reference)\b", second, re.I)
            )
            found["buyer_name"] = second if use_second else first
    return found


def _invoice_field_value(name: str, raw: str):
    cleaned = raw.split("|", 1)[0].strip()
    return _date(cleaned) if name.endswith("_date") else cleaned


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
        elif re.match(r"^BILL(?:ED)?\s+TO\b(?!\s*[:#])", line, re.I) and "buyer_name" not in fields:
            for key, value in _bill_to_block(lines, position, line).items():
                fields.setdefault(key, value)
        for name, label in (
            ("invoice_id", r"Invoice\s+(?:No\.?|Number|ID|Ref(?:erence)?)"),
            ("invoice_date", "Invoice Date"), ("due_date", "Due Date"),
            ("buyer_name", r"(?:Bill(?:ed)? To|Buyer(?: Name)?|Customer(?: Name)?)"),
        ):
            match = re.search(rf"\b{label}\s*[:#]\s*(.+)$", line, re.I)
            if match and name not in fields:
                fields[name] = _invoice_field_value(name, match[1])
        for name, label in (
            ("taxable_amount", r"(?:Subtotal|Taxable(?: Amount| Value))"),
            ("gst_amount", r"(?:Illustrative\s+tax|Total\s+GST|Tax\s+Amount|GST|Tax)(?:\s*\([^)]*\))?"),
            ("printed_total", r"(?:Total\s+Invoice\s+Amount|Total\s+Due|Grand\s+Total|Invoice\s+Total)"),
        ):
            match = re.match(rf"{label}\b\s*[:]?\s*(.*)$", line, re.I)
            if not match or (name == "gst_amount" and match[1].lstrip().upper().startswith("IN:")):
                continue
            tail = match[1]
            if name == "gst_amount" and re.search(r"not charged|exempt|nil", tail, re.I):
                fields[name] = Decimal(0)
                continue
            try:
                fields[name] = _money(tail)
            except ValueError:
                if name == "printed_total" and position + 1 < len(lines):
                    try:
                        fields[name] = _money(lines[position + 1])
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
        "value_date": r"value\s+(?:date|dt)",
        "date": r"(?:txn |tran |trans |transaction |posting |book )?(?:date|dt)",
        "credit": r"(?:credit(?: amount| amt)?|deposit(?: amount| amt)?|cr(?: amount| amt)?|paid in|money in)",
        "debit": r"(?:debit(?: amount| amt)?|withdrawals?(?: amount| amt)?|dr(?: amount| amt)?|paid out|money out)",
        "narration": r"(?:particulars|description|narration|details|transaction details|transaction particulars|remarks)",
        "reference": r"(?:utr(?: no| number)?|rrn|ref(?: no| number)?|cheque(?: no| number)?|chq(?: ref)?(?: no| number)?)",
        "balance": r"(?:closing |running |available )?balance(?: amount)?",
    }
    return next((field for field, pattern in groups.items() if re.fullmatch(pattern, key)), None)


def _group_word_lines(words):
    lines = []
    for word in sorted(words, key=lambda item: (round(item[1], 1), item[0])):
        if not lines or abs(word[1] - lines[-1][0][1]) > 2.5:
            lines.append([word])
        else:
            lines[-1].append(word)
    return [sorted(line, key=lambda item: item[0]) for line in lines]


def _header_phrases(line):
    phrases = []
    for word in line:
        x0, y0, x1, y1, text = word[:5]
        if not phrases or x0 - phrases[-1][2] > 10:
            phrases.append([x0, y0, x1, y1, text])
        else:
            phrases[-1][2] = x1
            phrases[-1][3] = max(phrases[-1][3], y1)
            phrases[-1][4] = f"{phrases[-1][4]} {text}"
    return phrases


def _column_bounds(columns):
    bounds = {}
    for index, (field, x0, x1) in enumerate(columns):
        left = (columns[index - 1][2] + x0) / 2 if index > 0 else float("-inf")
        right = (x1 + columns[index + 1][1]) / 2 if index + 1 < len(columns) else float("inf")
        bounds[field] = (left, right, x0, x1)
    return bounds


SUMMARY_FOOTER = re.compile(
    r"^(?:statement\s+summary|contents\s+of\s+this\s+statement|end\s+of\s+statement|\*{3,})",
    re.I,
)
PAGE_CHROME = re.compile(
    r"^(?:generated\s+on|page\s+no\b|registered\s+office|hdfc\s+bank\s+limited)",
    re.I,
)


def _assign_bank_word(row, field, text):
    if field in {"debit", "credit", "balance"}:
        if MONEY.fullmatch(text) or NEGATIVE_MONEY.search(text) or re.fullmatch(r"[-–—]+", text):
            row[field] = f"{row.get(field, '')} {text}".strip()
        return
    row[field] = f"{row.get(field, '')} {text}".strip()


def _bank_words(page, previous_columns):
    lines = _group_word_lines(page.get_text("words"))
    columns = previous_columns
    header_y = float("-inf")
    rows = []
    current = None
    for line in lines:
        detected = []
        for x0, y0, x1, _y1, text in _header_phrases(line):
            field = _header(text)
            if field:
                detected.append((field, x0, x1, y0))
        labels = {item[0] for item in detected}
        if {"date", "credit", "debit"} <= labels:
            seen = set()
            unique = []
            for field, x0, x1, _y0 in sorted(detected, key=lambda item: item[1]):
                if field not in seen:
                    seen.add(field)
                    unique.append((field, x0, x1))
            columns = unique
            header_y = max(item[3] for item in detected)
            current = None
            continue
        if not columns or line[0][1] <= header_y:
            continue
        joined = " ".join(word[4] for word in line).strip()
        if SUMMARY_FOOTER.match(joined):
            current = None
            break
        if PAGE_CHROME.match(joined):
            current = None
            continue
        bounds = _column_bounds(columns)
        date_left, date_right, _dx0, dx1 = bounds["date"]
        first = line[0]
        is_new_row = first[0] < max(date_right, dx1 + 20) and DATE.match(first[4])
        if is_new_row:
            current = {"date": first[4]}
            rows.append(current)
            for x0, _y0, x1, _y1, text, *_ in line[1:]:
                numeric_cols = [col for col in ("debit", "credit", "balance") if col in bounds]
                if (MONEY.fullmatch(text) or NEGATIVE_MONEY.search(text)) and numeric_cols:
                    first_num_left = bounds[numeric_cols[0]][0]
                    if x1 > first_num_left:
                        target = min(numeric_cols, key=lambda col: abs(x1 - bounds[col][3]))
                        _assign_bank_word(current, target, text)
                        continue
                center = (x0 + x1) / 2
                target = next(
                    (field for field, (left, right, _cx0, _cx1) in bounds.items() if left <= center < right),
                    None,
                )
                if target and target not in {"date", "value_date", "debit", "credit", "balance"}:
                    _assign_bank_word(current, target, text)
        elif current is not None and "narration" in bounds:
            left, right, _nx0, _nx1 = bounds["narration"]
            extra = " ".join(
                word[4] for word in line if left <= (word[0] + word[2]) / 2 < right
            ).strip()
            if extra:
                current["narration"] = f"{current.get('narration', '')} {extra}".strip()
    return [row for row in rows if "debit" in row or "credit" in row], columns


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
        table_rows = []
        valid = True
        for cells in table.extract():
            row = {field: (cell or "").strip() for field, cell in zip(fields, cells) if field and field != "value_date"}
            date_cell = row.get("date", "")
            if len(DATE.findall(date_cell)) > 1:
                valid = False
                break
            if DATE.search(date_cell):
                table_rows.append(row)
        if valid:
            rows.extend(table_rows)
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
                has_text = len(page.get_text().strip()) >= 20
                candidates = _bank_table(page) if has_text else []
                word_rows, word_columns = _bank_words(page, columns) if not candidates and has_text else ([], columns)
                if word_rows:
                    columns = word_columns
                    observed = word_rows
                else:
                    fallback = list(_bank_lines(text, None if isinstance(columns, list) and columns and isinstance(columns[0][0], str) else columns))
                    if fallback[-1][1]:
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
