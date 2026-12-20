"""Shared arithmetic, reference parsing, and reconciliation results."""

import re
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from ..schemas.models import BankCredit, Invoice, MathLine, ReconcileResult, Status

ZERO = Decimal("0")
TDS_RATES = tuple(map(Decimal, ("0.001", "0.01", "0.02", "0.05", "0.10")))
AT_RISK = {Status.PARTIAL_PAYMENT, Status.SHORT_PAYMENT_DISPUTE, Status.UNPAID_OVERDUE}


def total(invoice: Invoice) -> Decimal:
    return invoice.taxable_amount + invoice.gst_amount


def referenced_invoices(credit: BankCredit, invoices: list[Invoice]) -> list[Invoice]:
    return [
        invoice for invoice in invoices
        if re.search(rf"(?<![\w-]){re.escape(invoice.invoice_id)}(?![\w-])",
                     credit.narration, re.IGNORECASE)
    ]


@dataclass(frozen=True)
class Deduction:
    amount: Decimal = ZERO
    rate: Decimal = ZERO


def matching_deduction(taxable: Decimal, difference: Decimal) -> Deduction | None:
    if difference == 0:
        return Deduction()
    for rate in TDS_RATES:
        withheld = (taxable * rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if withheld == difference:
            return Deduction(withheld, rate)
    return None


@dataclass(frozen=True)
class Allocation:
    status: Status
    invoices: tuple[Invoice, ...]
    credit: BankCredit | None
    confidence: float
    reason: str
    explanation: str
    tds: Deduction = Deduction()

    @property
    def variance(self) -> Decimal:
        return sum((total(invoice) for invoice in self.invoices), ZERO) - (
            self.credit.amount if self.credit else ZERO
        )

    def result(self, as_of: date) -> ReconcileResult:
        invoices, credit = self.invoices, self.credit
        taxable = sum((invoice.taxable_amount for invoice in invoices), ZERO)
        gst = sum((invoice.gst_amount for invoice in invoices), ZERO)
        received = credit.amount if credit else ZERO
        credit_note = credit.credit_note_amount if credit and invoices else ZERO
        unexplained = self.variance - self.tds.amount - credit_note
        overdue = max((max(0, (as_of - inv.due_date).days) for inv in invoices), default=0)
        breakdown = [("Taxable amount", taxable), ("GST", gst), ("Invoice total", taxable + gst)]
        if credit_note:
            breakdown.append(("Credit note", -credit_note))
        if self.tds.amount:
            breakdown.append((f"TDS ({self.tds.rate * 100:g}% of taxable amount)", -self.tds.amount))
        breakdown.append(("Bank credit received", received))
        if invoices:
            breakdown.append(("Unexplained balance", unexplained))
        return ReconcileResult(
            result_id=f"txn:{credit.txn_id}" if credit else f"invoice:{invoices[0].invoice_id}",
            status=self.status, confidence=self.confidence,
            buyer_name=invoices[0].buyer_name if invoices else credit.payer_name,
            gstin=invoices[0].gstin if invoices else None,
            invoice_ids=[invoice.invoice_id for invoice in invoices],
            txn_id=credit.txn_id if credit else None, utr=credit.utr if credit else None,
            txn_date=credit.txn_date if credit else None,
            narration=credit.narration if credit else None,
            taxable_amount=float(taxable), gst_amount=float(gst),
            amount_expected=float(taxable + gst), amount_received=float(received),
            variance_amount=float(self.variance), days_overdue=overdue if self.status in AT_RISK else 0,
            reason_short=self.reason, explanation=self.explanation,
            math_breakdown=[MathLine(label=label, amount=float(value)) for label, value in breakdown],
        )


def eligible(credit: BankCredit, invoices: list[Invoice]) -> list[Invoice]:
    return [invoice for invoice in invoices if invoice.invoice_date <= credit.txn_date]
