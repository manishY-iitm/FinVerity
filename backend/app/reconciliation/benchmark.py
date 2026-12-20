"""Reproducible synthetic benchmark. Run with python -m backend.app.reconciliation.benchmark."""

import argparse
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal
import json
from random import Random
from statistics import median
from time import perf_counter

from ..schemas.models import BankTransaction, Invoice
from .ledger import paise, reconcile_ledger

AS_OF = date(2026, 12, 20)


def add_scenario(scenario, prefix, amount, invoices, credits, truth, discrepancies):
    buyer = f"Synthetic {prefix} Manufacturing"
    issued = date(2026, 10, 1)
    due = date(2026, 11, 1)
    invoice_ids = [f"{prefix}-I{n}" for n in (1, 2)]
    txn_ids = [f"{prefix}-T{n}" for n in (1, 2)]

    def inv(number, total):
        invoices.append(Invoice(invoice_id=invoice_ids[number], buyer_name=buyer, invoice_date=issued,
                                due_date=due, taxable_amount=Decimal(total) / 100, gst_amount=0))

    def txn(number, total, references, *, utr=None, payer=buyer):
        credits.append(BankTransaction(txn_id=txn_ids[number], utr=utr, txn_date=AS_OF, payer_name=payer,
                                       narration="NEFT " + " ".join(invoice_ids[i] for i in references),
                                       amount=Decimal(total) / 100))

    def paid(t, i, value):
        truth.add((txn_ids[t], invoice_ids[i], value))

    if scenario == 0:
        inv(0, amount)
        txn(0, amount, [0])
        paid(0, 0, amount)
    elif scenario == 1:
        inv(0, amount)
        inv(1, amount + 27)
        txn(0, 2 * amount + 27, [0, 1])
        paid(0, 0, amount)
        paid(0, 1, amount + 27)
    elif scenario == 2:
        inv(0, 2 * amount)
        txn(0, amount - 17, [0])
        txn(1, amount + 17, [0])
        paid(0, 0, amount - 17)
        paid(1, 0, amount + 17)
    elif scenario == 3:
        inv(0, amount)
        inv(1, 2 * amount)
        txn(0, 2 * amount, [0, 1])
        txn(1, amount, [1])
        paid(0, 0, amount)
        paid(0, 1, amount)
        paid(1, 1, amount)
    elif scenario == 4:
        inv(0, 2 * amount)
        txn(0, amount, [0])
        paid(0, 0, amount)
        discrepancies.add(("PARTIAL_PAYMENT", invoice_ids[0], amount))
    elif scenario == 5:
        inv(0, amount)
        txn(0, 2 * amount, [0])
        paid(0, 0, amount)
        discrepancies.add(("EXCESS_PAYMENT", txn_ids[0], amount))
    elif scenario == 6:
        txn(0, amount, [], payer="Unidentified Depositor")
        discrepancies.update({("MISSING_INVOICE", txn_ids[0], amount),
                              ("UNALLOCATED_TRANSACTION", txn_ids[0], amount)})
    elif scenario == 7:
        txn(0, amount, [], utr=f"{prefix} DUP")
        txn(1, amount, [], utr=f"{prefix} DUP")
        discrepancies.update(("DUPLICATE_TRANSACTION", txn, amount) for txn in txn_ids)
    else:
        inv(0, amount)
        inv(1, amount)
        txn(0, amount, [0, 1])
        txn(1, amount, [0, 1])
        # Ambiguous candidate IDs are derived from its source records, not guessed allocations.
        from hashlib import sha256
        key = sha256(json.dumps([txn_ids, invoice_ids]).encode()).hexdigest()[:24]
        discrepancies.add(("AMBIGUOUS_MATCH", key, 2 * amount))
        discrepancies.update(("UNALLOCATED_TRANSACTION", txn, amount) for txn in txn_ids)


def synthetic_batch(seed: int, groups: int = 45):
    if not 1 <= groups <= 125:
        raise ValueError("Use between 1 and 125 groups per batch.")
    rng = Random(seed)
    invoices, credits = [], []
    truth, discrepancies = set(), set()
    for group in range(groups):
        add_scenario(group % 9, f"B{group:03}", rng.randrange(10_000, 250_000),
                     invoices, credits, truth, discrepancies)
    rng.shuffle(invoices)
    rng.shuffle(credits)
    return invoices, credits, truth, discrepancies


def exact_amount_baseline(invoices, credits):
    by_amount = defaultdict(list)
    for inv in invoices:
        by_amount[paise(inv.taxable_amount + inv.gst_amount)].append(inv)
    counts = Counter(paise(txn.amount) for txn in credits)
    allocated = set()
    discrepancies = set()
    for txn in credits:
        amount = paise(txn.amount)
        eligible = by_amount[amount]
        if len(eligible) == 1 and counts[amount] == 1 and eligible[0].invoice_date <= txn.txn_date:
            allocated.add((txn.txn_id, eligible[0].invoice_id, amount))
        else:
            discrepancies.update({("UNALLOCATED_TRANSACTION", txn.txn_id, amount),
                                  ("MISSING_INVOICE", txn.txn_id, amount)})
    used_invoices = {invoice for _, invoice, _ in allocated}
    for inv in invoices:
        if inv.invoice_id not in used_invoices and inv.due_date < AS_OF:
            discrepancies.add(("OVERDUE_INVOICE", inv.invoice_id, paise(inv.taxable_amount + inv.gst_amount)))
    return allocated, discrepancies


def advanced(invoices, credits):
    ledger = reconcile_ledger(invoices, credits, as_of=AS_OF)
    return ({(edge.txn_id, edge.invoice_id, edge.amount_paise) for edge in ledger.allocations},
            {(item.code, item.record_id, item.amount_paise) for item in ledger.discrepancies})


def benchmark(seeds, groups):
    stats = {}
    for name, engine in (("advanced", advanced), ("exact_amount", exact_amount_baseline)):
        totals = Counter()
        timings = []
        for seed in seeds:
            invoices, credits, truth, expected = synthetic_batch(seed, groups)
            start = perf_counter()
            allocations, discrepancies = engine(invoices, credits)
            timings.append((perf_counter() - start) * 1000)
            totals.update(true_positive=len(allocations & truth), false_positive=len(allocations - truth),
                          truth=len(truth), discrepancy_correct=len(discrepancies & expected),
                          discrepancy_union=len(discrepancies | expected))
        tp, fp = totals["true_positive"], totals["false_positive"]
        stats[name] = {
            "precision": tp / (tp + fp) if tp + fp else None,
            "recall": tp / totals["truth"] if totals["truth"] else None,
            "false_match_rate": fp / (tp + fp) if tp + fp else None,
            "discrepancy_accuracy_jaccard": (totals["discrepancy_correct"] / totals["discrepancy_union"]
                                               if totals["discrepancy_union"] else None),
            "median_ms_per_batch": round(median(timings), 3),
            "true_positive": tp, "false_positive": fp, "ground_truth_edges": totals["truth"],
            "correct_discrepancies": totals["discrepancy_correct"], "discrepancy_union": totals["discrepancy_union"],
        }
    return {"seeds": list(seeds), "scenario_groups_per_batch": groups, "results": stats}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--groups", type=int, default=45)
    parser.add_argument("--batches", type=int, default=10)
    args = parser.parse_args()
    if args.batches < 1:
        parser.error("--batches must be positive")
    print(json.dumps(benchmark(range(args.batches), args.groups), indent=2))
