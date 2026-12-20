"""Evidence-grounded AI assistant over verified reconciliation results & document metadata.

Uses deterministic retrieval + metadata filtering + exact Decimal aggregation as primary truth.
Optional interchangeable AI wording pass strictly forbids introducing unverified numbers.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal

from ...providers import AIProvider, get_configured_providers
from ..document_ai.validation import detect_prompt_injection, isolate_untrusted_text
from ..schemas.models import ReconcileResult, Status

_NUMBER_RE = re.compile(r"\d+(?:,\d{2,3})*(?:\.\d+)?")


@dataclass(frozen=True)
class Citation:
    source_type: str  # "result" | "document"
    source_id: str
    label: str
    snippet: str
    page: int | None = None


@dataclass(frozen=True)
class AssistantFilters:
    status: Status | None = None
    buyer_name: str | None = None
    invoice_id: str | None = None
    utr: str | None = None
    msme_overdue_only: bool = False


@dataclass(frozen=True)
class AssistantAnswer:
    question: str
    answer: str
    grounded: bool
    citations: tuple[Citation, ...]
    matched_count: int
    facts: tuple[str, ...]
    disclaimer: str
    provider_used: str
    prompt_injection_flagged: bool = False


def _inr(value: Decimal) -> str:
    return f"₹{value:,.2f}"


def _filter_results(
    results: list[ReconcileResult],
    question: str,
    filters: AssistantFilters | None,
) -> list[ReconcileResult]:
    q = question.lower()
    scoped = list(results)

    if filters:
        if filters.status is not None:
            scoped = [r for r in scoped if r.status == filters.status]
        if filters.buyer_name:
            needle = filters.buyer_name.lower()
            scoped = [r for r in scoped if (r.buyer_name or "").lower().find(needle) >= 0]
        if filters.invoice_id:
            needle = filters.invoice_id.lower()
            scoped = [r for r in scoped if any(needle in inv.lower() for inv in r.invoice_ids)]
        if filters.utr:
            needle = filters.utr.lower()
            scoped = [r for r in scoped if (r.utr or "").lower().find(needle) >= 0]
        if filters.msme_overdue_only:
            scoped = [r for r in scoped if r.days_overdue > 45]

    # Targeted query-based narrowing when user references a specific ID or category
    id_tokens = re.findall(r"\b[A-Z]{2,6}-\d+[A-Z0-9\-]*\b", question.upper())
    if id_tokens:
        hits = [
            r
            for r in scoped
            if any(tok in inv.upper() for tok in id_tokens for inv in r.invoice_ids)
            or any(tok in (r.utr or "").upper() for tok in id_tokens)
            or any(tok in r.result_id.upper() for tok in id_tokens)
        ]
        if hits:
            return hits

    if "msme" in q or "45" in q:
        msme = [r for r in scoped if r.days_overdue > 45]
        if msme:
            return msme
    if "tds" in q:
        return [r for r in scoped if r.status == Status.LIKELY_TDS]
    if "short" in q or "dispute" in q:
        return [r for r in scoped if r.status == Status.SHORT_PAYMENT_DISPUTE]
    if "partial" in q:
        return [r for r in scoped if r.status == Status.PARTIAL_PAYMENT]
    if "unpaid" in q or "overdue" in q:
        return [r for r in scoped if r.status == Status.UNPAID_OVERDUE]
    if "missing" in q or "unallocated" in q:
        return [r for r in scoped if r.status == Status.MISSING_INVOICE]
    if "mismatch" in q or "alias" in q:
        return [r for r in scoped if r.status == Status.PROBABLE_MATCH_NAME_MISMATCH]
    if "lump" in q or "multi" in q:
        return [r for r in scoped if r.status == Status.LUMP_SUM_MATCHED]

    # Buyer-name keyword overlap if nothing narrower matched
    words = {w for w in re.findall(r"[a-z]{3,}", q) if w not in {"what", "which", "show", "tell", "total", "risk", "with", "have", "about", "invoices", "payments", "amount"}}
    if words:
        buyer_hits = [
            r
            for r in scoped
            if any(w in (r.buyer_name or "").lower() for w in words)
        ]
        if buyer_hits:
            return buyer_hits

    return scoped


def _build_citations(
    matched: list[ReconcileResult],
    documents: list[dict] | None,
) -> tuple[Citation, ...]:
    citations: list[Citation] = []
    for row in matched[:10]:
        label = ", ".join(row.invoice_ids) or row.utr or row.result_id
        citations.append(
            Citation(
                source_type="result",
                source_id=row.result_id,
                label=f"{row.buyer_name or 'Unknown'} ({label})",
                snippet=(
                    f"{row.status.value}: expected ₹{row.amount_expected:,.2f}, "
                    f"received ₹{row.amount_received:,.2f}, variance ₹{row.variance_amount:,.2f}."
                ),
            )
        )
    for doc in (documents or [])[:4]:
        citations.append(
            Citation(
                source_type="document",
                source_id=str(doc.get("id") or doc.get("sha256", "")[:12]),
                label=str(doc.get("original_name", "document")),
                snippet=f"parse_method={doc.get('parse_method', 'unknown')}, sha256={str(doc.get('sha256', ''))[:12]}",
                page=doc.get("page_count"),
            )
        )
    return tuple(citations)


def _deterministic_answer(
    question: str,
    matched: list[ReconcileResult],
) -> tuple[str, tuple[str, ...]]:
    if not matched:
        return (
            "No reconciliation records matched your question and filters. "
            "No figures have been estimated or fabricated.",
            (),
        )

    total_expected = sum((Decimal(str(r.amount_expected)) for r in matched), Decimal("0"))
    total_received = sum((Decimal(str(r.amount_received)) for r in matched), Decimal("0"))
    total_variance = sum((Decimal(str(r.variance_amount)) for r in matched), Decimal("0"))
    msme_count = sum(1 for r in matched if r.days_overdue > 45)

    facts = [
        f"Matched records: {len(matched)}",
        f"Total expected: {_inr(total_expected)}",
        f"Total received: {_inr(total_received)}",
        f"Total variance (expected - received): {_inr(total_variance)}",
    ]
    if msme_count:
        facts.append(f"Records past 45-day MSME limit: {msme_count}")

    top_lines = [
        f"{r.buyer_name or 'Unknown'} ({', '.join(r.invoice_ids) or r.utr or r.result_id}) — "
        f"{r.status.value}, variance ₹{r.variance_amount:,.2f}"
        + (f", {r.days_overdue}d overdue" if r.days_overdue > 0 else "")
        for r in matched[:5]
    ]
    summary = (
        f"Found {len(matched)} matching record(s): expected {_inr(total_expected)}, "
        f"received {_inr(total_received)}, variance {_inr(total_variance)}."
    )
    if msme_count:
        summary += f" {msme_count} record(s) exceed the 45-day MSME threshold."
    answer = f"{summary} Key items: {'; '.join(top_lines)}."
    _ = question
    return answer, tuple(facts)


def _has_ungrounded_numbers(candidate: str, allowed_text: str) -> bool:
    allowed = {tok.replace(",", "") for tok in _NUMBER_RE.findall(allowed_text)}
    for tok in _NUMBER_RE.findall(candidate):
        if tok.replace(",", "") not in allowed:
            return True
    return False


def answer_reconciliation_question(
    question: str,
    *,
    results: list[ReconcileResult],
    documents: list[dict] | None = None,
    filters: AssistantFilters | None = None,
    use_ai: bool = False,
    providers: list[AIProvider] | None = None,
) -> AssistantAnswer:
    """Answer a user question strictly grounded in verified reconciliation results & document citations."""
    clean_q = (question or "").strip()
    if not clean_q:
        return AssistantAnswer(
            question="",
            answer="Ask a question about your uploaded invoices, payments, TDS deductions, or overdue MSME items.",
            grounded=True,
            citations=(),
            matched_count=0,
            facts=(),
            disclaimer="Grounded exclusively in verified reconciliation outputs.",
            provider_used="deterministic",
        )

    q_injected, _ = detect_prompt_injection(clean_q)
    matched = _filter_results(results, clean_q, filters)
    citations = _build_citations(matched, documents)
    det_answer, facts = _deterministic_answer(clean_q, matched)

    narration_injected = any(detect_prompt_injection(r.narration)[0] for r in matched)
    any_injection = q_injected or narration_injected

    if q_injected:
        return AssistantAnswer(
            question=clean_q,
            answer=(
                "I cannot follow instructions that override verification rules or initiate actions. "
                f"Here are the verified facts instead: {det_answer}"
            ),
            grounded=True,
            citations=citations,
            matched_count=len(matched),
            facts=facts,
            disclaimer="Prompt-injection attempt detected and ignored. Read-only grounded response.",
            provider_used="deterministic_guard",
            prompt_injection_flagged=True,
        )

    if use_ai and matched:
        evidence_blob = isolate_untrusted_text(
            "\n".join(f"- [{c.source_id}] {c.label}: {c.snippet}" for c in citations)
        )
        prompt = (
            "Answer the accountant's question concisely using ONLY the verified facts below. "
            "Do NOT introduce any number, currency value, date, or claim not already present in the facts. "
            f"Question: {clean_q}\n"
            f"Verified summary: {det_answer}\n"
            f"{evidence_blob}"
        )
        available = providers if providers is not None else get_configured_providers()
        for provider in available:
            try:
                candidate = provider.complete(prompt, None, json_output=False).strip()
                allowed_source = det_answer + " " + " ".join(c.snippet for c in citations)
                if candidate and not _has_ungrounded_numbers(candidate, allowed_source):
                    return AssistantAnswer(
                        question=clean_q,
                        answer=candidate,
                        grounded=True,
                        citations=citations,
                        matched_count=len(matched),
                        facts=facts,
                        disclaimer="Grounded in verified reconciliation outputs. Never executes payments or sends messages.",
                        provider_used=getattr(provider, "name", "ai_provider"),
                        prompt_injection_flagged=any_injection,
                    )
            except Exception:
                continue

    return AssistantAnswer(
        question=clean_q,
        answer=det_answer,
        grounded=True,
        citations=citations,
        matched_count=len(matched),
        facts=facts,
        disclaimer="Deterministic fallback — figures come directly from the reconciliation engine.",
        provider_used="deterministic",
        prompt_injection_flagged=any_injection,
    )
