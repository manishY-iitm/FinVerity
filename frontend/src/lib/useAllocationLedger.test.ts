import { describe, expect, it, vi } from 'vitest';
import type { AllocationLedger, Investigation } from '../types/allocation';
import { loadRevisionPair } from './useAllocationLedger';

function ledger(revision: number): AllocationLedger {
  return { revision, invoices: [], transactions: [], matches: [], allocations: [], discrepancies: [] };
}
function investigation(revision: number): Investigation {
  return { revision, recorded_discrepancies: [], items_requiring_review: [] };
}

describe('allocation and investigation revisions', () => {
  it('refreshes whichever response is behind after overlapping reviews', async () => {
    const loadLedger = vi.fn().mockResolvedValueOnce(ledger(3));
    const loadInvestigation = vi.fn().mockResolvedValueOnce(investigation(2)).mockResolvedValueOnce(investigation(3));
    await expect(loadRevisionPair(ledger(1), loadLedger, loadInvestigation))
      .resolves.toEqual({ ledger: ledger(3), investigation: investigation(3) });
    expect(loadLedger).toHaveBeenCalledTimes(1);
    expect(loadInvestigation).toHaveBeenCalledTimes(2);
  });

  it('bounds retries during continuous updates', async () => {
    const loadLedger = vi.fn().mockResolvedValue(ledger(1));
    const loadInvestigation = vi.fn().mockResolvedValue(investigation(2));
    await expect(loadRevisionPair(ledger(1), loadLedger, loadInvestigation)).rejects.toThrow('changed while loading');
    expect(loadLedger).toHaveBeenCalledTimes(3);
  });
});
