"""Match a bank credit against a group of invoices for one buyer."""

from collections import defaultdict
from itertools import combinations

from ..schemas.models import BankCredit, Invoice, Status
from .allocation import ZERO, Allocation, Deduction, matching_deduction, referenced_invoices, total
from .fuzzy_matching import similar_name
from .name_similarity import normalize_name
from .optimizer import solve_lump_sum_cpsat

SUBSET_LIMIT = 20


def lump_sum_match(credit: BankCredit, invoices: list[Invoice]) -> Allocation | None:
    references = referenced_invoices(credit, invoices)
    referenced_ids = {invoice.invoice_id for invoice in references}
    groups = defaultdict(list)
    for invoice in invoices:
        if invoice.invoice_id in referenced_ids or similar_name(invoice.buyer_name, credit):
            groups[invoice.gstin or normalize_name(invoice.buyer_name)].append(invoice)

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
