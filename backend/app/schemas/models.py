from datetime import date
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class Status(StrEnum):
    MATCHED = "MATCHED"
    LUMP_SUM_MATCHED = "LUMP_SUM_MATCHED"
    LIKELY_TDS = "LIKELY_TDS"
    PROBABLE_MATCH_NAME_MISMATCH = "PROBABLE_MATCH_NAME_MISMATCH"
    PARTIAL_PAYMENT = "PARTIAL_PAYMENT"
    SHORT_PAYMENT_DISPUTE = "SHORT_PAYMENT_DISPUTE"
    UNPAID_OVERDUE = "UNPAID_OVERDUE"
    MISSING_INVOICE = "MISSING_INVOICE"


Money = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Invoice(BaseModel):
    invoice_id: Identifier
    buyer_name: Identifier
    gstin: Identifier | None = None
    invoice_date: date
    due_date: date
    taxable_amount: Money
    gst_amount: Money

    @model_validator(mode="after")
    def validate_invoice(self):
        if self.due_date < self.invoice_date:
            raise ValueError("due_date must be on or after invoice_date")
        if self.taxable_amount + self.gst_amount <= 0:
            raise ValueError("Invoice total must be positive")
        return self


class BankCredit(BaseModel):
    txn_id: Identifier
    utr: Identifier | None = None
    txn_date: date
    narration: Annotated[str, StringConstraints(max_length=1500)] = ""
    payer_name: Identifier | None = None
    amount: Money = Field(gt=0)
    credit_note_amount: Money = Decimal("0")


class MathLine(BaseModel):
    label: str
    amount: float


class ReconcileResult(BaseModel):
    result_id: str
    status: Status
    confidence: float
    buyer_name: str | None
    gstin: str | None
    invoice_ids: list[str]
    txn_id: str | None
    utr: str | None
    txn_date: date | None
    narration: str | None
    taxable_amount: float
    gst_amount: float
    amount_expected: float
    amount_received: float
    variance_amount: float
    days_overdue: int
    reason_short: str
    explanation: str
    math_breakdown: list[MathLine]


class StatusBreakdown(BaseModel):
    MATCHED: int
    LUMP_SUM_MATCHED: int
    LIKELY_TDS: int
    PROBABLE_MATCH_NAME_MISMATCH: int
    PARTIAL_PAYMENT: int
    SHORT_PAYMENT_DISPUTE: int
    UNPAID_OVERDUE: int
    MISSING_INVOICE: int


class ReconcileSummary(BaseModel):
    total_invoiced: float
    total_received: float
    auto_matched_count: int
    exception_count: int
    unpaid_count: int
    missing_invoice_count: int
    amount_at_risk: float
    status_breakdown: StatusBreakdown


class ReconcileResponse(BaseModel):
    summary: ReconcileSummary
    results: list[ReconcileResult]


class FollowupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    result_id: Identifier
    buyer_name: Identifier | None
    invoice_ids: list[Identifier] = Field(max_length=100)
    status: Status
    amount_expected: Annotated[float, Field(ge=0)]
    amount_received: Annotated[float, Field(ge=0)]
    variance_amount: float
    utr: Identifier | None
    days_overdue: Annotated[int, Field(ge=0)]
    tone: Literal["polite", "firm", "msme_45day"]
    language: Literal["en", "hinglish"]


class FollowupDraft(BaseModel):
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
    whatsapp_text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    email_text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class FollowupResponse(FollowupDraft):
    wa_link: str


class HealthResponse(BaseModel):
    status: Literal["ok"]


# One canonical input shape keeps the existing CSV, JSON, and document parsers interoperable.
BankTransaction = BankCredit
