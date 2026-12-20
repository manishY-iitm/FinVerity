"""Deterministic, one-use allocation of invoice and bank rows."""

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from itertools import combinations

from .fuzzy import NAME_THRESHOLD as FUZZY_THRESHOLD, name_similarity, normalize_name
from .models import BankCredit, Invoice, MathLine, ReconcileResponse, ReconcileResult, Status
from .solver import solve_lump_sum_cpsat

ZERO = Decimal("0")
TDS_RATES = tuple(map(Decimal, ("0.001", "0.01", "0.02", "0.05", "0.10")))
PARTIAL_MAX = Decimal("0.75")
NAME_THRESHOLD = 0.84
SUBSET_LIMIT = 20
LEGAL_SUFFIXES = {"pvt", "private", "ltd", "limited", "llp", "llc", "inc"}
AUTO_MATCHED = {Status.MATCHED, Status.LIKELY_TDS, Status.LUMP_SUM_MATCHED}
AT_RISK = {Status.PARTIAL_PAYMENT, Status.SHORT_PAYMENT_DISPUTE, Status.UNPAID_OVERDUE}


def total(invoice: Invoice) -> Decimal:
    return invoice.taxable_amount + invoice.gst_amount


def name_key(name: str) -> str:
    return normalize_name(name)


def similar_name(buyer: str, credit: BankCredit) -> bool:
    payer_text = credit.payer_name or credit.narration
    score = name_similarity(
        buyer,
        payer_text,
        has_explicit_payer=bool(credit.payer_name),
    )
    return score >= FUZZY_THRESHOLD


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


def exact_match(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    if credit.credit_note_amount:
        return None
    references = referenced_invoices(credit, invoices)
    if len(references) == 1 and total(references[0]) == credit.amount:
        return Allocation(Status.MATCHED, tuple(references), credit, 1,
                          "Invoice reference and amount match",
                          "The bank narration contains the invoice ID and the credit equals the invoice total.")
    if not references:
        matches = [inv for inv in invoices if total(inv) == credit.amount
                   and similar_name(inv.buyer_name, credit)]
        if len(matches) == 1:
            return Allocation(Status.MATCHED, tuple(matches), credit, .98,
                              "Buyer and exact amount match",
                              "The payer name agrees with the buyer and the credit equals the invoice total.")
    return None


def single_adjustment(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    if credit.credit_note_amount:
        return None
    references = referenced_invoices(credit, invoices)
    candidates = references or [inv for inv in invoices if similar_name(inv.buyer_name, credit)]
    if len(references) > 1:
        return None
    tds_matches = []
    for invoice in candidates:
        deduction = matching_deduction(invoice.taxable_amount, total(invoice) - credit.amount)
        if deduction and deduction.amount:
            tds_matches.append((invoice, deduction))
    if len(tds_matches) == 1:
        invoice, deduction = tds_matches[0]
        return Allocation(
            Status.LIKELY_TDS, (invoice,), credit, .94, "Likely TDS on taxable value",
            f"The difference equals {deduction.rate * 100:g}% of the taxable amount. "
            "GST is excluded from the deduction. Confirm the TDS with the payer.", deduction,
        )
    if tds_matches or len(candidates) != 1:
        return None
    invoice = candidates[0]
    if credit.amount >= total(invoice):
        return None
    if credit.amount <= PARTIAL_MAX * total(invoice):
        return Allocation(Status.PARTIAL_PAYMENT, (invoice,), credit, .88, "Partial payment",
                          "The credit covers part of the invoice. The balance remains open.")
    return Allocation(Status.SHORT_PAYMENT_DISPUTE, (invoice,), credit, .85,
                      "Unexplained short payment",
                      "The credit is below the invoice total and no configured TDS rate explains the difference.")


def lump_sum_match(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    references = referenced_invoices(credit, invoices)
    referenced_ids = {invoice.invoice_id for invoice in references}
    groups = defaultdict(list)
    for invoice in invoices:
        if invoice.invoice_id in referenced_ids or similar_name(invoice.buyer_name, credit):
            groups[invoice.gstin or name_key(invoice.buyer_name)].append(invoice)

    target = credit.amount + credit.credit_note_amount
    # Use Google OR-Tools CP-SAT when a buyer pool exceeds the exhaustive search budget.
    if any(len(group) > SUBSET_LIMIT for group in groups.values()):
        cpsat_matches = []
        for group in groups.values():
            solution = solve_lump_sum_cpsat(group, referenced_ids, target)
            if solution is not None:
                cpsat_matches.append(solution)
                if len(cpsat_matches) > 1:
                    return None
        if cpsat_matches:
            sol = cpsat_matches[0]
            deduction = Deduction(sol.tds_amount, sol.tds_rate)
            adjustments = []
            if credit.credit_note_amount:
                adjustments.append("the recorded credit note")
            if deduction.amount:
                adjustments.append(f"likely TDS at {deduction.rate * 100:g}% of the combined taxable amount")
            adjustment_text = f" after subtracting {' and '.join(adjustments)}" if adjustments else ""
            return Allocation(
                Status.LUMP_SUM_MATCHED,
                sol.invoices,
                credit,
                .96,
                "One payment covers multiple invoices (OR-Tools)",
                f"OR-Tools CP-SAT uniquely matched {len(sol.invoices)} invoices for one buyer{adjustment_text}.",
                deduction,
            )
        return None
    matches = []
    for group in groups.values():
        for size in range(max(2, len(references)), min(5, len(group)) + 1):
            for batch in combinations(group, size):
                if not referenced_ids.issubset(invoice.invoice_id for invoice in batch):
                    continue
                difference = sum(map(total, batch), ZERO) - target
                if difference < 0:
                    continue
                taxable = sum((invoice.taxable_amount for invoice in batch), ZERO)
                deduction = matching_deduction(taxable, difference)
                if deduction is not None:
                    matches.append((batch, deduction))
                    if len(matches) > 1:
                        return None
    if matches:
        batch, deduction = matches[0]
        adjustments = []
        if credit.credit_note_amount:
            adjustments.append("the recorded credit note")
        if deduction.amount:
            adjustments.append(f"likely TDS at {deduction.rate * 100:g}% of the combined taxable amount")
        adjustment_text = f" after subtracting {' and '.join(adjustments)}" if adjustments else ""
        return Allocation(Status.LUMP_SUM_MATCHED, batch, credit, .96, "One payment covers multiple invoices",
                          f"The credit matches {len(batch)} invoices for one buyer{adjustment_text}.", deduction)
    return None


def name_mismatch(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    if credit.credit_note_amount or referenced_invoices(credit, invoices):
        return None
    matches = [invoice for invoice in invoices if total(invoice) == credit.amount]
    if len(matches) == 1 and not similar_name(matches[0].buyer_name, credit):
        return Allocation(Status.PROBABLE_MATCH_NAME_MISMATCH, tuple(matches), credit, .65,
                          "Exact amount with a different payer name",
                          "Exactly one open invoice has this amount. Confirm the payer alias before closing it.")
    return None


def reconcile(invoices: list[Invoice], credits: list[BankCredit], *, as_of: date) -> ReconcileResponse:
    invoice_ids = [invoice.invoice_id.casefold() for invoice in invoices]
    if len(set(invoice_ids)) != len(invoices):
        raise ValueError("Duplicate invoice_id")
    if len({credit.txn_id for credit in credits}) != len(credits):
        raise ValueError("Duplicate txn_id")

    open_invoices = {invoice.invoice_id: invoice for invoice in sorted(invoices, key=lambda inv: inv.invoice_id)}
    open_credits = {credit.txn_id: credit for credit in sorted(credits, key=lambda txn: (txn.txn_date, txn.txn_id))}
    allocations = []
    for match in (exact_match, single_adjustment, lump_sum_match, name_mismatch):
        pending = list(open_credits.values())
        # Reserve explicit references before same-amount guesses in each pass.
        pending.sort(key=lambda credit: not referenced_invoices(credit, invoices))
        for credit in pending:
            candidates = eligible(credit, list(open_invoices.values()))
            all_refs = referenced_invoices(credit, invoices)
            if any(invoice not in candidates for invoice in all_refs):
                continue
            allocation = match(credit, candidates)
            if allocation is not None:
                allocations.append(allocation)
                del open_credits[credit.txn_id]
                for invoice in allocation.invoices:
                    del open_invoices[invoice.invoice_id]

    for invoice in open_invoices.values():
        overdue = max(0, (as_of - invoice.due_date).days)
        reason = "Invoice overdue" if overdue else "Open invoice with no bank credit"
        if overdue > 45:
            reason = "Invoice more than 45 days overdue"
        explanation = f"No bank credit was allocated. The invoice is {overdue} days past its due date." if overdue else (
            "No bank credit was allocated. The invoice is still open."
        )
        if overdue > 45:
            explanation += " Review the payment timeline with the buyer for MSME follow-up."
        allocations.append(Allocation(Status.UNPAID_OVERDUE, (invoice,), None, 1, reason, explanation))
    for credit in open_credits.values():
        allocations.append(Allocation(Status.MISSING_INVOICE, (), credit, 1, "Unallocated bank credit",
                                      "No unique invoice or invoice group could be assigned to this credit."))

    counts = Counter(allocation.status for allocation in allocations)
    auto_count = sum(counts[status] for status in AUTO_MATCHED)
    return ReconcileResponse(
        summary={
            "total_invoiced": float(sum(map(total, invoices), ZERO)),
            "total_received": float(sum((credit.amount for credit in credits), ZERO)),
            "auto_matched_count": auto_count,
            "exception_count": len(allocations) - auto_count,
            "unpaid_count": counts[Status.UNPAID_OVERDUE],
            "missing_invoice_count": counts[Status.MISSING_INVOICE],
            "amount_at_risk": float(sum((row.variance for row in allocations if row.status in AT_RISK), ZERO)),
            "status_breakdown": {status.value: counts[status] for status in Status},
        },
        results=[allocation.result(as_of) for allocation in allocations],
    )
