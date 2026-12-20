"""Audit-ready plain-English explanation builder anchored strictly to verified math proofs."""

from __future__ import annotations

import re

from ...models import ReconcileResult
from ...providers import get_configured_providers
from .investigation import InvestigationReport

_NUMBER_OR_CURRENCY_RE = re.compile(r"[\d₹$€%]")


def build_explanation(
    result: ReconcileResult,
    investigation: InvestigationReport,
    *,
    use_ai_polish: bool = False,
) -> str:
    """Build a verifiable explanation anchored to deterministic math_breakdown.

    When use_ai_polish=True and a provider is configured, only accepts polished text
    if it introduces zero digits, currency symbols, or percentages (preventing hallucinations).
    """
    base_parts = [result.explanation.strip()]
    if investigation.root_cause_signals:
        base_parts.append(
            f"Signals: {', '.join(sig.replace('_', ' ').lower() for sig in investigation.root_cause_signals)}."
        )
    if investigation.recommended_actions:
        base_parts.append(f"Recommended next step: {investigation.recommended_actions[0]}")
    deterministic = " ".join(part for part in base_parts if part)

    if not use_ai_polish:
        return deterministic

    prompt = (
        "Rewrite this audit guidance in one calm, concise sentence for an Indian MSME accountant. "
        "Do NOT include any numbers, rupee symbols, percentages, dates, or legal threats. "
        f"Guidance: {investigation.recommended_actions[0] if investigation.recommended_actions else result.reason_short}"
    )
    for provider in get_configured_providers():
        try:
            polished = provider.complete(prompt, None, json_output=False).strip()
            if 10 <= len(polished) <= 220 and not _NUMBER_OR_CURRENCY_RE.search(polished):
                return f"{result.explanation.strip()} {polished}"
        except Exception:
            continue

    return deterministic
