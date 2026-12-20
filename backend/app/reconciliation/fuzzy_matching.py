"""Buyer name checks, single payment adjustments, and payer alias fallback."""

from decimal import Decimal

from ..schemas.models import BankCredit, Invoice, Status
from .allocation import Allocation, matching_deduction, referenced_invoices, total
from .name_similarity import NAME_THRESHOLD as FUZZY_THRESHOLD, name_similarity

PARTIAL_MAX = Decimal("0.75")


def similar_name(buyer: str, credit: BankCredit) -> bool:
    payer_text = credit.payer_name or credit.narration
    score = name_similarity(
        buyer,
        payer_text,
        has_explicit_payer=bool(credit.payer_name),
    )
    return score >= FUZZY_THRESHOLD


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


def name_mismatch(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    if credit.credit_note_amount or referenced_invoices(credit, invoices):
        return None
    matches = [invoice for invoice in invoices if total(invoice) == credit.amount]
    if len(matches) == 1 and not similar_name(matches[0].buyer_name, credit):
        return Allocation(Status.PROBABLE_MATCH_NAME_MISMATCH, tuple(matches), credit, .65,
                          "Exact amount with a different payer name",
                          "Exactly one open invoice has this amount. Confirm the payer alias before closing it.")
    return None
