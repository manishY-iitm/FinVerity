"""Google OR-Tools CP-SAT subset-sum solver for large lump-sum settlements.

All arithmetic is performed in exact integer paise (1 INR = 100 paise) — zero floating point.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from ..schemas.models import Invoice

try:
    from ortools.sat.python import cp_model
except ImportError:  # pragma: no cover - optional fallback
    cp_model = None

TDS_RATES = tuple(map(Decimal, ("0.001", "0.01", "0.02", "0.05", "0.10")))


@dataclass(frozen=True)
class SubsetSolution:
    invoices: tuple[Invoice, ...]
    tds_amount: Decimal
    tds_rate: Decimal
    solver: str


def _to_paise(amount: Decimal) -> int:
    return int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _solve_for_target_paise(
    group: list[Invoice],
    required_ids: set[str],
    target_paise: int,
    tds_rate: Decimal,
    max_invoices: int = 12,
    timeout_sec: float = 0.5,
) -> tuple[Invoice, ...] | None:
    """Return unique matching subset or None if infeasible or ambiguous."""
    if cp_model is None or not group:
        return None

    weights: list[int] = []
    for inv in group:
        gross = inv.taxable_amount + inv.gst_amount
        tds = (inv.taxable_amount * tds_rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        net = gross - tds
        weights.append(_to_paise(net))

    def build_model(exclude_indices: list[int] | None = None) -> tuple[cp_model.CpModel, list[cp_model.IntVar]]:
        model = cp_model.CpModel()
        xs = [model.new_bool_var(f"x_{i}") for i in range(len(group))]
        for i, inv in enumerate(group):
            if inv.invoice_id in required_ids:
                model.add(xs[i] == 1)
        model.add(sum(xs) >= max(2, len(required_ids)))
        model.add(sum(xs) <= max_invoices)
        model.add(sum(weights[i] * xs[i] for i in range(len(group))) == target_paise)
        if exclude_indices is not None:
            model.add(
                sum(xs[i] if i in exclude_indices else (1 - xs[i]) for i in range(len(group)))
                <= len(group) - 1
            )
        return model, xs

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = timeout_sec
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 42

    model1, xs1 = build_model()
    status1 = solver.solve(model1)
    if status1 not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None

    chosen = [i for i, var in enumerate(xs1) if solver.value(var) == 1]

    # Verify uniqueness — if a second distinct subset exists, refuse to auto-match
    model2, _ = build_model(exclude_indices=chosen)
    status2 = solver.solve(model2)
    if status2 in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None

    return tuple(group[i] for i in chosen)


def solve_lump_sum_cpsat(
    group: list[Invoice],
    required_ids: set[str],
    target_amount: Decimal,
    *,
    max_invoices: int = 12,
    timeout_sec: float = 0.5,
) -> SubsetSolution | None:
    """Find a unique multi-invoice match (exact or single TDS rate) using OR-Tools CP-SAT."""
    if cp_model is None or len(group) < 2:
        return None

    target_paise = _to_paise(target_amount)
    candidates: list[SubsetSolution] = []

    for rate in (Decimal("0"), *TDS_RATES):
        batch = _solve_for_target_paise(
            group,
            required_ids,
            target_paise,
            rate,
            max_invoices=max_invoices,
            timeout_sec=timeout_sec,
        )
        if batch is not None:
            taxable_sum = sum((inv.taxable_amount for inv in batch), Decimal("0"))
            gross_sum = sum((inv.taxable_amount + inv.gst_amount for inv in batch), Decimal("0"))
            tds_amt = (taxable_sum * rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if rate else Decimal("0")
            # Re-verify exact paise equality after combined rounding
            if gross_sum - tds_amt == target_amount:
                candidates.append(
                    SubsetSolution(
                        invoices=batch,
                        tds_amount=tds_amt,
                        tds_rate=rate,
                        solver="ortools_cpsat",
                    )
                )
                if len(candidates) > 1:
                    return None

    return candidates[0] if len(candidates) == 1 else None
