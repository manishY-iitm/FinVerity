"""Deterministic financial document classifier (Invoice vs Bank Statement vs Credit Note)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import StrEnum


class DocumentType(StrEnum):
    INVOICE = "INVOICE"
    BANK_STATEMENT = "BANK_STATEMENT"
    CREDIT_NOTE = "CREDIT_NOTE"
    UNKNOWN = "UNKNOWN"


@dataclass(frozen=True)
class ClassificationResult:
    doc_type: DocumentType
    confidence: float
    matched_signals: tuple[str, ...]


_SIGNALS: dict[DocumentType, tuple[tuple[str, float], ...]] = {
    DocumentType.INVOICE: (
        (r"\btax\s+invoice\b", 0.45),
        (r"\binvoice[\s_]*(?:id|no|number)\b", 0.30),
        (r"\bgstin\b", 0.15),
        (r"\btaxable[\s_]*(?:amount|value)\b", 0.25),
        (r"\bdue[\s_]*date\b", 0.15),
        (r"\bcgst|sgst|igst|hsn\b", 0.20),
    ),
    DocumentType.BANK_STATEMENT: (
        (r"\bbank\s+statement\b", 0.45),
        (r"\baccount\s+statement\b", 0.40),
        (r"\butr\b|\brrn\b", 0.25),
        (r"\btxn[\s_]*(?:id|date)\b", 0.25),
        (r"\bnarration|particulars\b", 0.20),
        (r"\bneft|rtgs|imps|upi\b", 0.20),
        (r"\bclosing\s+balance|opening\s+balance\b", 0.25),
    ),
    DocumentType.CREDIT_NOTE: (
        (r"\bcredit\s+note\b", 0.65),
        (r"\bcn[\s_]*(?:no|number|date)\b", 0.25),
        (r"\bcredit[\s_]*note[\s_]*amount\b", 0.35),
    ),
}


def classify_document(text: str, filename: str | None = None) -> ClassificationResult:
    """Classify a document using deterministic keyword signals (never fabricates certainty)."""
    haystack = f"{filename or ''}\n{text or ''}".lower()
    if not haystack.strip():
        return ClassificationResult(DocumentType.UNKNOWN, 0.0, ())

    best_type = DocumentType.UNKNOWN
    best_score = 0.0
    best_signals: list[str] = []

    for doc_type, patterns in _SIGNALS.items():
        score = 0.0
        hits: list[str] = []
        for pattern, weight in patterns:
            if re.search(pattern, haystack):
                score += weight
                hits.append(pattern.replace(r"\b", "").replace(r"\s+", " "))
        if score > best_score:
            best_score = score
            best_type = doc_type
            best_signals = hits

    if best_score < 0.25:
        return ClassificationResult(DocumentType.UNKNOWN, round(min(best_score, 0.24), 2), tuple(best_signals))

    return ClassificationResult(
        doc_type=best_type,
        confidence=round(min(0.99, best_score), 2),
        matched_signals=tuple(best_signals),
    )
