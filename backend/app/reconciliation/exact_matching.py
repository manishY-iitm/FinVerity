"""Exact invoice reference and amount matching."""

from ..schemas.models import BankCredit, Invoice, Status
from .allocation import Allocation, referenced_invoices, total
from .fuzzy_matching import similar_name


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
