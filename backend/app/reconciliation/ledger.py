"""Deterministic settlement proposals and evidence-backed paise balances."""

from collections import Counter, defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
import json
import re

from ..schemas.ledger import (
    Balance, CandidateState, Discrepancy, EvidenceReference, MatchCandidate, PaymentAllocation,
    ReconciliationResult, SettlementAdjustment,
)
from ..schemas.models import BankTransaction, Invoice
from .allocation import TDS_RATES
from .graph_matching import components, unique_maximum_flow
from .name_similarity import name_similarity, normalize_name

MAX_ROWS = 250
MAX_GRAPH_EDGES = 1000
MAX_SUBSET_STATES = 12000
FINAL_STATES = {CandidateState.APPROVED, CandidateState.AUTO_APPROVED}


def paise(amount: Decimal) -> int:
    scaled = amount * 100
    if scaled != scaled.to_integral_value():
        raise ValueError("Money must have at most two decimal places.")
    return int(scaled)


def index_records(invoices, credits):
    if len(invoices) > MAX_ROWS or len(credits) > MAX_ROWS:
        raise ValueError(f"A run supports up to {MAX_ROWS} records per input.")
    for items, attr in ((invoices, "invoice_id"), (credits, "txn_id")):
        keys = [getattr(item, attr).casefold() for item in items]
        if len(keys) != len(set(keys)):
            raise ValueError(f"Duplicate {attr}")
    return {inv.invoice_id: inv for inv in invoices}, {txn.txn_id: txn for txn in credits}


def duplicate_transactions(credits: dict[str, BankTransaction]) -> set[str]:
    counts = Counter(txn.utr.casefold() for txn in credits.values() if txn.utr)
    return {key for key, txn in credits.items() if txn.utr and counts[txn.utr.casefold()] > 1}


def _identity(invoice: Invoice) -> str:
    return invoice.gstin.casefold() if invoice.gstin else normalize_name(invoice.buyer_name)


def _references(narration, index, unusual):
    tokens = re.findall(r"[\w-]+", narration.casefold())
    ids = {index[token] for token in tokens if token in index}
    ids.update(identifier for identifier in unusual if re.search(
        rf"(?<![\w-]){re.escape(identifier)}(?![\w-])", narration, re.IGNORECASE
    ))
    return ids


def _subset_options(ids, gross, taxable, target, *, allow_tds):
    """DP records up to two witnesses per state, enough to detect competing subsets."""
    states = {(0, 0, 0): [()]}
    ceiling = target * 10 // 9 + 1 if allow_tds else target
    for invoice_id in ids:
        additions = defaultdict(list)
        for (amount, base, count), witnesses in states.items():
            new_amount = amount + gross[invoice_id]
            if count == 5 or new_amount > ceiling:
                continue
            key = (new_amount, base + taxable[invoice_id] if allow_tds else 0, count + 1)
            additions[key].extend(witness + (invoice_id,) for witness in witnesses)
        for key, witnesses in additions.items():
            states[key] = (states.get(key, []) + witnesses)[:2]
        if len(states) > MAX_SUBSET_STATES:
            return None
    options = []
    for (amount, base, count), witnesses in states.items():
        if not count:
            continue
        difference = amount - target
        if difference == 0 or (allow_tds and difference > 0 and any(
            int((base * rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP)) == difference
            for rate in TDS_RATES
        )):
            options.extend((witness, difference) for witness in witnesses)
            if len(options) > 1:
                break
    return options


def _evidence(invoices, transactions, documents):
    return [
        EvidenceReference(record_type=kind, record_id=key, document_id=documents.get((kind, key), documents.get(kind)))
        for kind, keys in (("invoice", invoices), ("bank_transaction", transactions)) for key in keys
    ]


def build_candidates(invoices, credits, documents, opening=None):
    opening = opening or {}
    invoice_map, bank_map = index_records(invoices, credits)
    gross = {key: opening.get(key, paise(inv.taxable_amount + inv.gst_amount)) for key, inv in invoice_map.items()}
    taxable = {key: 0 if key in opening else paise(inv.taxable_amount) for key, inv in invoice_map.items()}
    funds = {key: paise(txn.amount) for key, txn in bank_map.items()}
    duplicates = duplicate_transactions(bank_map)
    by_id = {key.casefold(): key for key in invoice_map if re.fullmatch(r"[\w-]+", key)}
    unusual = sorted(set(invoice_map) - set(by_id.values()))
    proposals = []
    used_invoices = set()
    used_txns = set(duplicates)

    def propose(pairs, method, *, reason="UNIQUE", amounts=None, adjustments=()):
        txns = sorted({txn for txn, _ in pairs})
        ids = sorted({inv for _, inv in pairs})
        pairs = sorted(pairs)
        if amounts is None:
            if len(pairs) > MAX_GRAPH_EDGES:
                reason = "LIMIT"
            if reason == "UNIQUE":
                amounts = unique_maximum_flow(pairs, funds, gross)
                if amounts is None:
                    reason = "AMBIGUOUS"
        candidate_id = sha256(json.dumps([txns, ids]).encode()).hexdigest()[:24]
        proposals.append(MatchCandidate(
            candidate_id=candidate_id, invoice_ids=ids, transaction_ids=txns, eligible_pairs=pairs,
            cardinality=f"{'ONE' if len(txns) == 1 else 'MANY'}_TO_{'ONE' if len(ids) == 1 else 'MANY'}",
            method=method, reason=reason,
            state=CandidateState.AUTO_APPROVED if reason == "UNIQUE" else CandidateState.PENDING_REVIEW,
            proposed_allocations=[PaymentAllocation(txn_id=t, invoice_id=i, amount_paise=amount)
                                  for (t, i), amount in sorted((amounts or {}).items()) if amount],
            adjustments=list(adjustments), evidence=_evidence(ids, txns, documents),
        ))
        used_txns.update(txns)
        used_invoices.update(ids)

    references = set()
    invalid_reference = set()
    for txn_id, txn in bank_map.items():
        if txn_id in duplicates:
            continue
        cited = _references(txn.narration, by_id, unusual)
        eligible = {iid for iid in cited if invoice_map[iid].invoice_date <= txn.txn_date}
        if cited and eligible != cited:
            invalid_reference.add(txn_id)
        references.update((txn_id, iid) for iid in eligible)

    def adjusted_group(txn_id, ids, method, *, required):
        txn = bank_map[txn_id]
        note = paise(txn.credit_note_amount)
        target = funds[txn_id] + note
        pairs = [(txn_id, iid) for iid in ids]
        if required:
            difference = sum(gross[iid] for iid in ids) - target
            base = sum(taxable[iid] for iid in ids)
            tds = difference > 0 and not any(iid in opening for iid in ids) and any(
                int((base * rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP)) == difference
                for rate in TDS_RATES
            )
            options = [(tuple(ids), difference)] if (difference == 0 or tds) else []
        else:
            options = _subset_options(ids, gross, taxable, target, allow_tds=not any(iid in opening for iid in ids))
        if options is None or len(options) > 1:
            propose(pairs, method, reason="LIMIT" if options is None else "AMBIGUOUS")
            return True
        if not options:
            if note:
                propose(pairs, method, reason="CREDIT_NOTE")
                return True
            return False
        chosen, withheld = options[0]
        pairs = [(txn_id, iid) for iid in chosen]
        if note or withheld:
            # A group-level deduction cannot be divided among invoices from the bank amount alone.
            if len(chosen) != 1:
                propose(pairs, method, reason="POSSIBLE_TDS" if withheld else "CREDIT_NOTE")
                return True
            iid = chosen[0]
            adjustments = [SettlementAdjustment(invoice_id=iid, txn_id=txn_id, kind=kind, amount_paise=amount)
                           for kind, amount in (("CREDIT_NOTE", note), ("POSSIBLE_TDS", withheld)) if amount]
            propose(pairs, method, reason="POSSIBLE_TDS" if withheld else "CREDIT_NOTE",
                    amounts={(txn_id, iid): funds[txn_id]}, adjustments=adjustments)
        else:
            propose(pairs, method)
        return True

    for pairs in components(references):
        txns = {txn for txn, _ in pairs}
        ids = sorted({iid for _, iid in pairs})
        if txns & invalid_reference or len({_identity(invoice_map[iid]) for iid in ids}) != 1:
            propose(pairs, "REFERENCE", reason="AMBIGUOUS")
        elif len(txns) == 1 and adjusted_group(next(iter(txns)), ids, "REFERENCE", required=True):
            continue
        elif any(bank_map[txn].credit_note_amount for txn in txns):
            propose(pairs, "REFERENCE", reason="CREDIT_NOTE")
        else:
            propose(pairs, "REFERENCE")
    used_txns.update(invalid_reference)

    buyers = defaultdict(list)
    buyer_names = defaultdict(set)
    for iid, inv in sorted(invoice_map.items()):
        if iid not in used_invoices:
            buyers[_identity(inv)].append(iid)
            buyer_names[_identity(inv)].add(inv.buyer_name)

    buyer_edges = set()
    weak_edges = set()
    for txn_id, txn in sorted(bank_map.items()):
        if txn_id in used_txns:
            continue
        scores = []
        for buyer, names in buyer_names.items():
            score = max(name_similarity(name, txn.payer_name or txn.narration,
                                        has_explicit_payer=bool(txn.payer_name)) for name in names)
            if score >= .84:
                scores.append((score, buyer))
        scores.sort(reverse=True)
        if not scores:
            continue
        credible = [buyer for score, buyer in scores if scores[0][0] - score < .08]
        edges = {(txn_id, iid) for buyer in credible for iid in buyers[buyer]
                 if invoice_map[iid].invoice_date <= txn.txn_date}
        buyer_edges.update(edges)
        if len(credible) != 1 or scores[0][0] < .9:
            weak_edges.update(edges)

    for pairs in components(buyer_edges):
        txns = {txn for txn, _ in pairs}
        ids = sorted({iid for _, iid in pairs})
        if any(pair in weak_edges for pair in pairs):
            propose(pairs, "BUYER", reason="AMBIGUOUS")
        elif len(txns) == 1 and adjusted_group(next(iter(txns)), ids, "SUBSET_SUM", required=False):
            continue
        elif any(bank_map[txn].credit_note_amount for txn in txns):
            propose(pairs, "BUYER", reason="CREDIT_NOTE")
        else:
            # An exact amount can constrain a transaction, while peers without one retain their edges.
            exact_txns = {txn for txn, iid in pairs if funds[txn] == gross[iid]}
            narrowed = [(txn, iid) for txn, iid in pairs if txn not in exact_txns or funds[txn] == gross[iid]]
            for group in components(set(narrowed)):
                propose(group, "BUYER")

    by_amount = defaultdict(list)
    for iid, amount in gross.items():
        if iid not in used_invoices:
            by_amount[amount].append(iid)
    fallback = {(txn, iid) for txn in sorted(bank_map.keys() - used_txns)
                for iid in by_amount[funds[txn]]
                if not bank_map[txn].credit_note_amount and invoice_map[iid].invoice_date <= bank_map[txn].txn_date}
    for pairs in components(fallback):
        if len(pairs) == 1:
            txn, iid = pairs[0]
            propose(pairs, "AMOUNT_ONLY", reason="AMOUNT_ONLY", amounts={(txn, iid): funds[txn]})
        else:
            propose(pairs, "AMOUNT_ONLY", reason="AMBIGUOUS")
    return proposals


def summarize(invoices, credits, matches, *, as_of: date, documents: dict, revision: int = 0, opening=None):
    opening = opening or {}
    invoice_map, bank_map = index_records(invoices, credits)
    invoice_cash = Counter()
    bank_cash = Counter()
    invoices_by_txn = defaultdict(set)
    txns_by_invoice = defaultdict(set)
    offsets = Counter()
    note_offsets = Counter()
    seen_adjustments = set()
    allocations = []
    discrepancies = []
    duplicates = duplicate_transactions(bank_map)
    held_invoices, held_txns = set(), set()
    seen_pairs = set()

    def flag(code, key, amount, evidence):
        discrepancies.append(Discrepancy(code=code, record_id=key, amount_paise=amount, evidence=evidence))

    for match in matches:
        if match.state == CandidateState.PENDING_REVIEW:
            held_invoices.update(match.invoice_ids)
            held_txns.update(match.transaction_ids)
            code = {"AMBIGUOUS": "AMBIGUOUS_MATCH", "POSSIBLE_TDS": "UNVERIFIED_TDS",
                    "CREDIT_NOTE": "UNVERIFIED_CREDIT_NOTE"}.get(match.reason, "REVIEW_REQUIRED")
            cash = sum(paise(bank_map[t].amount) for t in match.transaction_ids)
            notes = sum(paise(bank_map[t].credit_note_amount) for t in match.transaction_ids)
            amount = cash
            if code == "UNVERIFIED_CREDIT_NOTE":
                amount = notes
            elif code == "UNVERIFIED_TDS":
                gross = sum(paise(invoice_map[i].taxable_amount + invoice_map[i].gst_amount)
                            for i in match.invoice_ids)
                amount = gross - cash - notes
            flag(code, match.candidate_id, amount, match.evidence)
            if code == "UNVERIFIED_TDS" and notes:
                flag("UNVERIFIED_CREDIT_NOTE", match.candidate_id, notes, match.evidence)
            continue
        if match.state not in FINAL_STATES:
            continue
        eligible_pairs = set(match.eligible_pairs)
        match_payments = set()
        for allocation in match.proposed_allocations:
            pair = allocation.txn_id, allocation.invoice_id
            if pair not in eligible_pairs or pair in seen_pairs or allocation.txn_id in duplicates:
                raise ValueError("Allocation uses an ineligible, repeated, or duplicate transaction edge.")
            seen_pairs.add(pair)
            match_payments.add(pair)
            allocations.append(allocation)
            invoices_by_txn[allocation.txn_id].add(allocation.invoice_id)
            txns_by_invoice[allocation.invoice_id].add(allocation.txn_id)
            invoice_cash[allocation.invoice_id] += allocation.amount_paise
            bank_cash[allocation.txn_id] += allocation.amount_paise
        for adjustment in match.adjustments:
            if (adjustment.txn_id, adjustment.invoice_id) not in match_payments:
                raise ValueError("A settlement adjustment requires a cash allocation.")
            key = adjustment.txn_id, adjustment.invoice_id, adjustment.kind
            if key in seen_adjustments:
                raise ValueError("A settlement adjustment may appear only once per kind and payment edge.")
            seen_adjustments.add(key)
            if adjustment.kind == "CREDIT_NOTE":
                note_offsets[adjustment.txn_id] += adjustment.amount_paise
                if note_offsets[adjustment.txn_id] > paise(bank_map[adjustment.txn_id].credit_note_amount):
                    raise ValueError("Credit note allocations exceed the recorded bank row adjustment.")
            offsets[adjustment.invoice_id] += adjustment.amount_paise

    invoice_balances = []
    for iid, inv in sorted(invoice_map.items()):
        total = opening.get(iid, paise(inv.taxable_amount + inv.gst_amount))
        remaining = total - invoice_cash[iid] - offsets[iid]
        if remaining < 0:
            raise ValueError(f"Allocation exceeds invoice capacity for {iid}.")
        invoice_balances.append(Balance(record_id=iid, original_paise=total,
                                       cash_allocated_paise=invoice_cash[iid], adjustment_paise=offsets[iid],
                                       remaining_paise=remaining))
        if remaining and iid not in held_invoices:
            code = "PARTIAL_PAYMENT" if invoice_cash[iid] else ("OVERDUE_INVOICE" if inv.due_date < as_of else "OPEN_INVOICE")
            flag(code, iid, remaining, _evidence([iid], sorted(txns_by_invoice[iid]), documents))

    bank_balances = []
    for txn, row in sorted(bank_map.items()):
        total = paise(row.amount)
        remaining = total - bank_cash[txn]
        if remaining < 0:
            raise ValueError(f"Allocation exceeds transaction capacity for {txn}.")
        bank_balances.append(Balance(record_id=txn, original_paise=total,
                                    cash_allocated_paise=bank_cash[txn], remaining_paise=remaining))
        if txn in duplicates:
            duplicate_refs = sorted(other for other in duplicates
                                    if bank_map[other].utr.casefold() == row.utr.casefold())
            flag("DUPLICATE_TRANSACTION", txn, remaining, _evidence([], duplicate_refs, documents))
        elif remaining:
            code = "EXCESS_PAYMENT" if bank_cash[txn] else "UNALLOCATED_TRANSACTION"
            flag(code, txn, remaining, _evidence(sorted(invoices_by_txn[txn]), [txn], documents))
            if not bank_cash[txn] and txn not in held_txns:
                flag("MISSING_INVOICE", txn, remaining, _evidence([], [txn], documents))
    return ReconciliationResult(revision=revision, invoices=invoice_balances, transactions=bank_balances,
                                matches=matches, allocations=allocations, discrepancies=discrepancies)


def reconcile_ledger(invoices, credits, *, as_of: date, documents=None, opening=None):
    documents = documents or {}
    matches = build_candidates(invoices, credits, documents, opening)
    return summarize(invoices, credits, matches, as_of=as_of, documents=documents, opening=opening)
