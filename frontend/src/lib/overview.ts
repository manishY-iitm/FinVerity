import type { AllocationLedger } from '../types/allocation';
import type { RunSummary } from '../types/contract';

export type RunPeriod = 'all' | '30' | '90' | '365';

export function runsWithinPeriod(runs: RunSummary[], period: RunPeriod, today = new Date()) {
  if (period === 'all') return runs;
  const end = today.toISOString().slice(0, 10);
  const start = new Date(`${end}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - Number(period) + 1);
  const from = start.toISOString().slice(0, 10);
  return runs.filter(({ as_of_date }) => as_of_date >= from && as_of_date <= end);
}

export function allocationOverview(ledger: AllocationLedger) {
  const count = ledger.transactions.length;
  const fullyMatched = ledger.transactions.filter(({ original_paise, remaining_paise }) => original_paise > 0 && remaining_paise === 0).length;
  const shortfalls = new Map<string, number>();
  for (const discrepancy of ledger.discrepancies) {
    if (discrepancy.code === 'PARTIAL_PAYMENT') {
      shortfalls.set(discrepancy.record_id, Math.max(shortfalls.get(discrepancy.record_id) ?? 0, discrepancy.amount_paise));
    }
  }
  return {
    matchRate: count ? Math.round(fullyMatched * 100 / count) : null,
    unmatched: ledger.transactions.filter(({ remaining_paise }) => remaining_paise > 0).length,
    shortPayment: [...shortfalls.values()].reduce((sum, amount) => sum + amount, 0),
  };
}
