"""Structured discrepancy investigation agent (never overrides deterministic engine math or auto-sends)."""

from __future__ import annotations

from dataclasses import dataclass

from ..document_ai.validation import detect_prompt_injection
from ..schemas.models import FollowupRequest, ReconcileResult, Status
from .draft_generator import DraftResult, generate_review_draft

HIGH_RISK_FLAGS = {"DUPLICATE_UTR", "INVALID_GSTIN", "MSME_45DAY_OVERDUE", "CONFLICTING_UTR_DETAILS"}


@dataclass(frozen=True)
class InvestigationReport:
    result_id: str
    severity: str  # "low" | "medium" | "high" | "critical"
    needs_human_review: bool
    plain_language_explanation: str
    root_cause_signals: tuple[str, ...]
    confirmed_facts: tuple[str, ...]
    hypotheses: tuple[str, ...]
    missing_information: tuple[str, ...]
    evidence_items: tuple[str, ...]
    recommended_actions: tuple[str, ...]
    clarification_draft: DraftResult | None = None
    overrides_engine_math: bool = False


def investigate_result(
    result: ReconcileResult,
    *,
    extra_flags: list[str] | None = None,
    include_draft: bool = False,
    draft_language: str = "en",
) -> InvestigationReport:
    """Analyze a verified reconciliation result into facts, hypotheses, missing info, and next steps."""
    flags = set(extra_flags or [])
    signals: list[str] = []
    confirmed: list[str] = []
    hypotheses: list[str] = []
    missing: list[str] = []
    evidence: list[str] = []
    actions: list[str] = []

    # Prompt-injection check on untrusted narration text
    injected, _ = detect_prompt_injection(result.narration)
    if injected:
        flags.add("PROMPT_INJECTION_DETECTED")

    # Confirmed facts strictly copied from deterministic reconciliation engine output
    confirmed.append(f"Engine status: {result.status.value} (confidence {result.confidence:.2f}).")
    confirmed.append(
        f"Expected ₹{result.amount_expected:,.2f}, received ₹{result.amount_received:,.2f}, "
        f"variance ₹{result.variance_amount:,.2f}."
    )
    if result.invoice_ids:
        evidence.append(f"Linked invoices: {', '.join(result.invoice_ids)}")
    else:
        missing.append("Matching invoice record / invoice ID reference.")
    if result.utr:
        evidence.append(f"Bank UTR: {result.utr}")
    elif result.status != Status.UNPAID_OVERDUE:
        missing.append("Bank UTR reference.")
    if result.narration:
        evidence.append(f"Narration: {result.narration[:180]}")
    if not result.buyer_name:
        missing.append("Counterparty / buyer legal name.")
    if not result.gstin and result.invoice_ids:
        missing.append("Buyer GSTIN.")
    if result.days_overdue > 0:
        confirmed.append(f"Days past due: {result.days_overdue}.")

    for line in result.math_breakdown:
        evidence.append(f"{line.label}: ₹{line.amount:,.2f}")

    if result.status == Status.MATCHED:
        signals.append("EXACT_SETTLEMENT")
        actions.append("Auto-approve unless flagged for GSTIN, duplicate UTR, or security review.")
        severity = "low"
        needs_review = bool(flags & HIGH_RISK_FLAGS)
    elif result.status == Status.LUMP_SUM_MATCHED:
        signals.append("MULTI_INVOICE_SUBSET_SETTLEMENT")
        hypotheses.append("Hypothesis: Buyer combined multiple open invoices into a single remittance.")
        actions.append("Confirm buyer remittance advice matches all grouped invoice IDs.")
        severity = "low"
        needs_review = bool(flags & HIGH_RISK_FLAGS)
    elif result.status == Status.LIKELY_TDS:
        signals.append("LIKELY_TDS_DEDUCTION")
        hypotheses.append("Hypothesis: Difference matches a standard Indian TDS rate withheld on taxable value.")
        missing.append("Form 16A / TDS certificate confirming deduction section and rate.")
        actions.append("Verify Form 16A / 26AS TDS certificate against taxable base.")
        severity = "medium"
        needs_review = True
    elif result.status == Status.PROBABLE_MATCH_NAME_MISMATCH:
        signals.append("PAYER_NAME_ALIAS_MISMATCH")
        hypotheses.append("Hypothesis: Payment originated from a group entity, proprietor account, or shortened bank alias.")
        missing.append("Written confirmation linking payer account name to the invoiced buyer.")
        actions.append("Confirm alternate legal/trading name with accounts team before approving.")
        severity = "medium"
        needs_review = True
    elif result.status == Status.PARTIAL_PAYMENT:
        signals.append("PARTIAL_SETTLEMENT")
        hypotheses.append("Hypothesis: Buyer paid a tranche/advance and intends to remit the balance later.")
        missing.append("Confirmed settlement date for the remaining balance.")
        actions.append("Request payment timeline for the remaining open balance.")
        severity = "high"
        needs_review = True
    elif result.status == Status.SHORT_PAYMENT_DISPUTE:
        signals.append("UNEXPLAINED_SHORT_PAYMENT")
        hypotheses.append("Hypothesis: Deduction may relate to an unrecorded credit note, quality dispute, or bank charge.")
        missing.append("Debit note, credit note, or written reason for the short payment.")
        actions.append("Request debit note, quality claim, or supporting deduction proof.")
        severity = "high"
        needs_review = True
    elif result.status == Status.UNPAID_OVERDUE:
        signals.append("NO_BANK_CREDIT_ALLOCATED")
        hypotheses.append("Hypothesis: Payment is either still pending or arrived under an unmatched reference/amount.")
        missing.append("Payment confirmation, UTR, or revised settlement date from buyer.")
        if result.days_overdue > 45:
            signals.append("MSME_45DAY_BREACH")
            actions.append("Escalate internally and review an MSME 45-day payment reminder draft.")
            severity = "critical"
        elif result.days_overdue > 0:
            actions.append("Prepare a polite payment reminder draft for human review.")
            severity = "high"
        else:
            actions.append("Monitor open invoice until due date.")
            severity = "low"
        needs_review = True
    else:  # MISSING_INVOICE
        signals.append("UNALLOCATED_BANK_CREDIT")
        hypotheses.append("Hypothesis: Bank credit may relate to an advance, un-uploaded invoice, or ambiguous lump sum.")
        missing.append("Invoice document or buyer remittance advice explaining this credit.")
        actions.append("Request invoice copy or remittance advice from the payer.")
        severity = "high"
        needs_review = True

    if "DUPLICATE_UTR" in flags or "CONFLICTING_UTR_DETAILS" in flags:
        signals.append("DUPLICATE_UTR")
        hypotheses.append("Hypothesis: Statement export may contain duplicate rows or a bank reversal/repost.")
        actions.append("Check for duplicate bank statement rows before posting to ledger.")
        severity = "critical"
        needs_review = True
    if "INVALID_GSTIN" in flags:
        signals.append("INVALID_GSTIN")
        actions.append("Verify buyer GSTIN checksum before filing GSTR-1 / ITC claims.")
        if severity == "low":
            severity = "medium"
        needs_review = True
    if "PROMPT_INJECTION_DETECTED" in flags:
        signals.append("PROMPT_INJECTION_DETECTED")
        actions.append("Treat narration text as untrusted data; verify directly against bank portal.")
        severity = "critical"
        needs_review = True

    draft: DraftResult | None = None
    if include_draft and needs_review:
        tone = "msme_45day" if result.days_overdue > 45 else "polite"
        lang = "hinglish" if draft_language == "hinglish" else "en"
        draft = generate_review_draft(
            FollowupRequest(
                result_id=result.result_id,
                buyer_name=result.buyer_name,
                invoice_ids=result.invoice_ids,
                status=result.status,
                amount_expected=result.amount_expected,
                amount_received=result.amount_received,
                variance_amount=result.variance_amount,
                utr=result.utr,
                days_overdue=result.days_overdue,
                tone=tone,
                language=lang,
            )
        )

    return InvestigationReport(
        result_id=result.result_id,
        severity=severity,
        needs_human_review=needs_review,
        plain_language_explanation=result.explanation.strip(),
        root_cause_signals=tuple(dict.fromkeys(signals)),
        confirmed_facts=tuple(dict.fromkeys(confirmed)),
        hypotheses=tuple(dict.fromkeys(hypotheses)),
        missing_information=tuple(dict.fromkeys(missing)),
        evidence_items=tuple(evidence),
        recommended_actions=tuple(dict.fromkeys(actions)),
        clarification_draft=draft,
        overrides_engine_math=False,
    )
