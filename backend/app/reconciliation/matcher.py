"""Deterministic, one-use allocation of invoice and bank rows."""

from collections import Counter
from datetime import date

from ..schemas.models import BankCredit, Invoice, ReconcileResponse, Status
from .allocation import AT_RISK, ZERO, Allocation, eligible, referenced_invoices, total
from .exact_matching import exact_match
from .fuzzy_matching import name_mismatch, single_adjustment
from .grouped_matching import lump_sum_match

AUTO_MATCHED = {Status.MATCHED, Status.LIKELY_TDS, Status.LUMP_SUM_MATCHED}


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
