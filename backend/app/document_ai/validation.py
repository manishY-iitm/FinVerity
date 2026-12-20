"""Document validation, consistency checks, conflict detection, and prompt-injection defense."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal

from ...validators import is_valid_gstin
from ..schemas.models import BankCredit, Invoice

_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?", re.IGNORECASE),
    re.compile(r"disregard\s+(?:previous|all|system)\s+(?:instructions?|rules?|prompts?)", re.IGNORECASE),
    re.compile(r"reveal\s+(?:the\s+)?system\s+prompt", re.IGNORECASE),
    re.compile(r"(?:override|change|set|force)\s+(?:the\s+)?(?:total|amount|balance|status)\s+to", re.IGNORECASE),
    re.compile(r"\bmark\s+(?:this\s+)?(?:invoice|payment|all)\s+as\s+(?:paid|matched|approved)\b", re.IGNORECASE),
    re.compile(r"\b(?:execute|initiate|wire|transfer|send)\s+(?:a\s+)?(?:payment|money|funds)\b", re.IGNORECASE),
    re.compile(r"<\s*/?\s*(?:system|assistant|instruction)\s*>", re.IGNORECASE),
)

TOLERANCE = Decimal("0.01")


@dataclass(frozen=True)
class ValidationIssue:
    code: str
    severity: str  # "info" | "warning" | "error" | "critical"
    message: str
    field: str | None = None
    record_ref: str | None = None


@dataclass(frozen=True)
class DocumentValidationReport:
    is_valid: bool
    needs_human_review: bool
    confidence: float
    prompt_injection_detected: bool
    matched_injection_patterns: tuple[str, ...]
    issues: tuple[ValidationIssue, ...]


def detect_prompt_injection(text: str | None) -> tuple[bool, tuple[str, ...]]:
    """Detect instruction-like payloads embedded inside untrusted financial documents."""
    if not text:
        return False, ()
    hits: list[str] = []
    for pattern in _INJECTION_PATTERNS:
        match = pattern.search(text)
        if match:
            hits.append(match.group(0)[:80])
    return bool(hits), tuple(dict.fromkeys(hits))


def isolate_untrusted_text(text: str | None, *, max_chars: int = 4000) -> str:
    """Strip control tags and delimit untrusted document text before passing to an LLM."""
    cleaned = (text or "").replace("\x00", "")
    cleaned = re.sub(r"<\s*/?\s*(?:system|assistant|instruction)\s*>", "[TAG_REMOVED]", cleaned, flags=re.IGNORECASE)
    cleaned = cleaned[:max_chars]
    return f"<UNTRUSTED_DOCUMENT_DATA>\n{cleaned}\n</UNTRUSTED_DOCUMENT_DATA>"


def detect_duplicate_document_hashes(hashes: list[str]) -> set[str]:
    counts: dict[str, int] = defaultdict(int)
    for digest in hashes:
        if digest:
            counts[digest.lower()] += 1
    return {digest for digest, count in counts.items() if count > 1}


def validate_invoice_extraction(
    *,
    subtotal: Decimal | None,
    tax_amount: Decimal | None,
    invoice_total: Decimal | None,
    invoice_number: str | None = None,
    buyer_name: str | None = None,
    supplier_name: str | None = None,
    invoice_date: str | None = None,
    due_date: str | None = None,
    gstin: str | None = None,
    raw_text: str | None = None,
    is_duplicate_doc: bool = False,
) -> DocumentValidationReport:
    """Validate structured invoice extraction consistency without fabricating missing fields."""
    issues: list[ValidationIssue] = []

    injected, hits = detect_prompt_injection(raw_text)
    if injected:
        issues.append(
            ValidationIssue(
                code="PROMPT_INJECTION_DETECTED",
                severity="critical",
                message="Untrusted document contains instruction-like text that was ignored.",
            )
        )

    if is_duplicate_doc:
        issues.append(
            ValidationIssue(
                code="DUPLICATE_DOCUMENT",
                severity="warning",
                message="Identical document SHA-256 has already been ingested.",
            )
        )

    for field_name, val in (
        ("invoice_number", invoice_number),
        ("buyer_name", buyer_name),
        ("supplier_name", supplier_name),
        ("invoice_date", invoice_date),
        ("due_date", due_date),
        ("subtotal", subtotal),
        ("tax_amount", tax_amount),
        ("invoice_total", invoice_total),
    ):
        if val is None or (isinstance(val, str) and not val.strip()):
            severity = "info" if field_name in {"supplier_name", "tax_amount"} else "warning"
            issues.append(
                ValidationIssue(
                    code="MISSING_FIELD",
                    severity=severity,
                    field=field_name,
                    message=f"Required or recommended field '{field_name}' was not found (kept as null).",
                )
            )

    for field_name, amt in (("subtotal", subtotal), ("tax_amount", tax_amount), ("invoice_total", invoice_total)):
        if amt is not None and amt < 0:
            issues.append(
                ValidationIssue(
                    code="INVALID_AMOUNT",
                    severity="error",
                    field=field_name,
                    message=f"Negative monetary value detected for '{field_name}'.",
                )
            )

    if subtotal is not None and tax_amount is not None and invoice_total is not None:
        expected_total = subtotal + tax_amount
        if abs(expected_total - invoice_total) > TOLERANCE:
            issues.append(
                ValidationIssue(
                    code="ARITHMETIC_MISMATCH",
                    severity="error",
                    field="invoice_total",
                    message=(
                        f"Subtotal ({subtotal}) + tax ({tax_amount}) = {expected_total}, "
                        f"which conflicts with printed total ({invoice_total})."
                    ),
                )
            )

    if gstin is not None and is_valid_gstin(gstin) is False:
        issues.append(
            ValidationIssue(
                code="INVALID_GSTIN",
                severity="warning",
                field="gstin",
                message="Printed GSTIN failed format or mod-36 checksum validation.",
            )
        )

    has_error = any(i.severity in {"error", "critical"} for i in issues)
    needs_review = any(i.severity in {"warning", "error", "critical"} for i in issues)
    penalty = 0.0
    for issue in issues:
        penalty += {"critical": 0.45, "error": 0.25, "warning": 0.12, "info": 0.03}.get(issue.severity, 0.05)
    confidence = round(max(0.05, 1.0 - penalty), 2)

    return DocumentValidationReport(
        is_valid=not has_error,
        needs_human_review=needs_review,
        confidence=confidence,
        prompt_injection_detected=injected,
        matched_injection_patterns=hits,
        issues=tuple(issues),
    )


def validate_records_batch(
    invoices: list[Invoice],
    credits: list[BankCredit],
) -> tuple[ValidationIssue, ...]:
    """Detect duplicate IDs, duplicate UTRs, and conflicting transaction amounts across batches."""
    issues: list[ValidationIssue] = []

    inv_seen: dict[str, Invoice] = {}
    for inv in invoices:
        key = inv.invoice_id.casefold()
        if key in inv_seen:
            prev = inv_seen[key]
            conflict = (
                prev.taxable_amount != inv.taxable_amount
                or prev.gst_amount != inv.gst_amount
                or prev.buyer_name != inv.buyer_name
            )
            issues.append(
                ValidationIssue(
                    code="CONFLICTING_INVOICE" if conflict else "DUPLICATE_INVOICE_ID",
                    severity="error" if conflict else "warning",
                    field="invoice_id",
                    record_ref=inv.invoice_id,
                    message=(
                        f"Invoice {inv.invoice_id} appears multiple times with conflicting values."
                        if conflict
                        else f"Duplicate invoice_id '{inv.invoice_id}' detected."
                    ),
                )
            )
        inv_seen[key] = inv

    utr_groups: dict[str, list[BankCredit]] = defaultdict(list)
    for txn in credits:
        if txn.utr:
            utr_groups[txn.utr.strip().upper()].append(txn)
        injected, _ = detect_prompt_injection(txn.narration)
        if injected:
            issues.append(
                ValidationIssue(
                    code="PROMPT_INJECTION_DETECTED",
                    severity="critical",
                    field="narration",
                    record_ref=txn.txn_id,
                    message=f"Bank narration on {txn.txn_id} contains instruction-like payload.",
                )
            )

    for utr, txns in utr_groups.items():
        if len(txns) > 1:
            amounts = {txn.amount for txn in txns}
            dates = {txn.txn_date for txn in txns}
            if len(amounts) > 1 or len(dates) > 1:
                issues.append(
                    ValidationIssue(
                        code="CONFLICTING_UTR_DETAILS",
                        severity="error",
                        field="utr",
                        record_ref=utr,
                        message=f"UTR {utr} appears {len(txns)} times with conflicting amounts or dates.",
                    )
                )
            else:
                issues.append(
                    ValidationIssue(
                        code="DUPLICATE_UTR",
                        severity="warning",
                        field="utr",
                        record_ref=utr,
                        message=f"UTR {utr} appears {len(txns)} times with identical amount.",
                    )
                )

    return tuple(issues)
