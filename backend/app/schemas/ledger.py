"""Shared reconciliation records. Monetary fields are integer paise."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from .models import BankTransaction, Invoice  # Shared source models, also used by the parsers.

Paise = Annotated[int, Field(strict=True, ge=0)]
PositivePaise = Annotated[int, Field(strict=True, gt=0)]


class LedgerModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EvidenceReference(LedgerModel):
    record_type: Literal["invoice", "bank_transaction"]
    record_id: str
    document_id: str | None = None
    page: Annotated[int, Field(ge=1)] | None = None


class PaymentAllocation(LedgerModel):
    txn_id: str
    invoice_id: str
    amount_paise: PositivePaise


class SettlementAdjustment(LedgerModel):
    invoice_id: str
    txn_id: str
    kind: Literal["CREDIT_NOTE", "POSSIBLE_TDS"]
    amount_paise: PositivePaise


class CandidateState(StrEnum):
    AUTO_APPROVED = "AUTO_APPROVED"
    PENDING_REVIEW = "PENDING_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class MatchCandidate(LedgerModel):
    candidate_id: str
    invoice_ids: list[str]
    transaction_ids: list[str]
    eligible_pairs: list[tuple[str, str]] = Field(description="Ordered pairs of transaction ID and invoice ID.")
    cardinality: Literal["ONE_TO_ONE", "ONE_TO_MANY", "MANY_TO_ONE", "MANY_TO_MANY"]
    method: Literal["REFERENCE", "BUYER", "SUBSET_SUM", "AMOUNT_ONLY"]
    state: CandidateState
    reason: Literal["UNIQUE", "AMBIGUOUS", "LIMIT", "AMOUNT_ONLY", "POSSIBLE_TDS", "CREDIT_NOTE"]
    proposed_allocations: list[PaymentAllocation]
    adjustments: list[SettlementAdjustment]
    evidence: list[EvidenceReference]


class Discrepancy(LedgerModel):
    code: Literal[
        "PARTIAL_PAYMENT", "EXCESS_PAYMENT", "DUPLICATE_TRANSACTION", "UNALLOCATED_TRANSACTION",
        "MISSING_INVOICE", "OPEN_INVOICE", "OVERDUE_INVOICE", "AMBIGUOUS_MATCH",
        "UNVERIFIED_TDS", "UNVERIFIED_CREDIT_NOTE", "REVIEW_REQUIRED",
    ]
    record_id: str
    amount_paise: Paise
    evidence: list[EvidenceReference]


class Balance(LedgerModel):
    record_id: str
    original_paise: Paise
    cash_allocated_paise: Paise
    adjustment_paise: Paise = 0
    remaining_paise: Paise


class ReconciliationResult(LedgerModel):
    revision: Paise = 0
    invoices: list[Balance]
    transactions: list[Balance]
    matches: list[MatchCandidate]
    allocations: list[PaymentAllocation]
    discrepancies: list[Discrepancy]


class InvestigationResult(LedgerModel):
    revision: Paise
    recorded_discrepancies: list[Discrepancy]
    items_requiring_review: list[Discrepancy]


class MatchReview(LedgerModel):
    revision: Paise
    action: Literal["APPROVE", "REJECT", "OVERRIDE"]
    note: Annotated[str, Field(max_length=1000)] = ""
    actor: Annotated[str, Field(min_length=1, max_length=120)] = "reviewer:local"
    allocations: Annotated[list[PaymentAllocation], Field(max_length=62500)] | None = None
    credit_notes: Annotated[list[SettlementAdjustment], Field(max_length=62500)] | None = None
