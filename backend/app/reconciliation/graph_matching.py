"""Integer max flow and an exact uniqueness check for the induced payment allocations."""

from collections import defaultdict, deque

from ortools.graph.python import max_flow


def components(pairs: set[tuple[str, str]]):
    """Yield disconnected groups of edges, separating transaction and invoice ID namespaces."""
    by_txn = defaultdict(set)
    by_invoice = defaultdict(set)
    for txn, invoice in pairs:
        by_txn[txn].add(invoice)
        by_invoice[invoice].add(txn)
    visited = set()
    for start in sorted(by_txn):
        if start in visited:
            continue
        stack = [start]
        group = set()
        visited_invoices = set()
        while stack:
            txn = stack.pop()
            if txn in visited:
                continue
            visited.add(txn)
            for invoice in by_txn[txn]:
                group.add((txn, invoice))
                if invoice not in visited_invoices:
                    visited_invoices.add(invoice)
                    stack.extend(by_invoice[invoice])
        yield sorted(group)


def unique_maximum_flow(
    pairs: list[tuple[str, str]], bank: dict[str, int], invoices: dict[str, int]
) -> dict[tuple[str, str], int] | None:
    transactions = {txn: i for i, txn in enumerate(sorted({t for t, _ in pairs}), 2)}
    bills = {inv: i for i, inv in enumerate(sorted({i for _, i in pairs}), 2 + len(transactions))}
    network = max_flow.SimpleMaxFlow()
    for txn, node in transactions.items():
        network.add_arc_with_capacity(0, node, bank[txn])
    for inv, node in bills.items():
        network.add_arc_with_capacity(node, 1, invoices[inv])
    payment_arcs = {}
    for txn, inv in pairs:
        payment_arcs[txn, inv] = network.add_arc_with_capacity(
            transactions[txn], bills[inv], min(bank[txn], invoices[inv])
        )
    if network.solve(0, 1) != network.OPTIMAL:
        raise RuntimeError("Payment flow could not be solved.")

    residual = defaultdict(set)
    for arc in range(network.num_arcs()):
        tail, head = network.tail(arc), network.head(arc)
        amount = network.flow(arc)
        if amount < network.capacity(arc):
            residual[tail].add(head)
        if amount:
            residual[head].add(tail)

    # Another maximum flow must reduce at least one positive payment arc.
    # Its reverse arc can be used exactly when an alternate residual path closes the cycle.
    for (txn, inv), arc in payment_arcs.items():
        if not network.flow(arc):
            continue
        start, end = transactions[txn], bills[inv]
        visited = {start}
        queue = deque([start])
        while queue:
            node = queue.popleft()
            for other in residual[node]:
                if (node, other) == (start, end):
                    continue
                if other == end:
                    return None
                if other not in visited:
                    visited.add(other)
                    queue.append(other)
    return {pair: network.flow(arc) for pair, arc in payment_arcs.items() if network.flow(arc)}
