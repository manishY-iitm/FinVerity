"""Agents package: discrepancy investigation, audit-ready explanations, drafts, and grounded Q&A assistant."""

from .assistant import AssistantAnswer, AssistantFilters, Citation, answer_reconciliation_question
from .draft_generator import DraftResult, generate_review_draft
from .explanation import build_explanation
from .investigation import InvestigationReport, investigate_result

__all__ = [
    "AssistantAnswer",
    "AssistantFilters",
    "Citation",
    "DraftResult",
    "InvestigationReport",
    "answer_reconciliation_question",
    "build_explanation",
    "generate_review_draft",
    "investigate_result",
]
