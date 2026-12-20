import { describe, expect, it } from 'vitest';
import type { AllocationLedger } from '../types/allocation';
import type { RunSummary } from '../types/contract';
import { allocationOverview, runsWithinPeriod } from './overview';

describe('allocation overview', () => {
  it('keeps pending cash out of the match rate and deduplicates invoice shortfalls', () => {
    const ledger: AllocationLedger = {
      revision: 0, invoices: [], matches: [], allocations: [],
      transactions: [
        {record_id: 'B1', original_paise: 100, cash_allocated_paise: 100, adjustment_paise: 0, remaining_paise: 0},
        {record_id: 'B2', original_paise: 80, cash_allocated_paise: 0, adjustment_paise: 0, remaining_paise: 80},
      ],
      discrepancies: [
        {code: 'PARTIAL_PAYMENT', record_id: 'INV-1', amount_paise: 500, evidence: []},
        {code: 'PARTIAL_PAYMENT', record_id: 'INV-1', amount_paise: 450, evidence: []},
        {code: 'UNVERIFIED_TDS', record_id: 'INV-2', amount_paise: 120, evidence: []},
      ],
    };
    expect(allocationOverview(ledger)).toEqual({matchRate: 50, unmatched: 1, shortPayment: 500});
  });

  it('filters saved run dates without rolling up financial amounts', () => {
    const runs = [
      {run_id: 'recent', as_of_date: '2026-12-01'},
      {run_id: 'old', as_of_date: '2026-08-01'},
      {run_id: 'future', as_of_date: '2027-01-01'},
    ] as RunSummary[];
    expect(runsWithinPeriod(runs, '30', new Date('2026-12-20T12:00:00Z')).map(({run_id}) => run_id)).toEqual(['recent']);
    expect(runsWithinPeriod(runs, 'all')).toEqual(runs);
  });
});
