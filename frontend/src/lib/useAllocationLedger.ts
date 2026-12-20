import { useEffect, useState } from 'react';
import { getAllocationLedger, getInvestigation, getParsedRecords, submitCandidateReview } from './api';
import { endpointUnavailable } from './workspace';
import { messageFor } from './useWorkspace';
import type { AllocationLedger, CandidateReview, Investigation, ParsedRecords } from '../types/allocation';

export interface AllocationData {
  ledger: AllocationLedger;
  records: ParsedRecords;
  investigation: Investigation;
}

type Snapshot =
  | { runId: string; state: 'ready'; data: AllocationData }
  | { runId: string; state: 'legacy' }
  | { runId: string; state: 'error'; message: string };

export function useAllocationLedger(runId: string | undefined, onReviewed: () => void) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [requestVersion, setRequestVersion] = useState(0);

  useEffect(() => {
    if (!runId) return;
    let active = true;

    async function load(id: string) {
      let ledger: AllocationLedger;
      try {
        ledger = await getAllocationLedger(id);
      } catch (failure) {
        if (!active) return;
        setSnapshot(endpointUnavailable(failure) ? { runId: id, state: 'legacy' } : {
          runId: id, state: 'error', message: messageFor(failure, 'Could not load the allocation ledger.'),
        });
        return;
      }
      try {
        const [records, investigation] = await Promise.all([getParsedRecords(id), getInvestigation(id)]);
        if (ledger.revision !== investigation.revision) ledger = await getAllocationLedger(id);
        if (ledger.revision !== investigation.revision) throw new Error('The ledger changed while loading. Retry to view its current revision.');
        if (active) setSnapshot({ runId: id, state: 'ready', data: { ledger, records, investigation } });
      } catch (failure) {
        if (active) setSnapshot({ runId: id, state: 'error', message: messageFor(failure, 'Could not load ledger records and evidence.') });
      }
    }

    void load(runId);
    return () => { active = false; };
  }, [runId, requestVersion]);

  function refresh() {
    setSnapshot(null);
    setRequestVersion((version) => version + 1);
  }

  async function review(candidateId: string, payload: CandidateReview) {
    if (!runId) return;
    const ledger = await submitCandidateReview(runId, candidateId, payload);
    onReviewed();
    try {
      const investigation = await getInvestigation(runId);
      if (investigation.revision !== ledger.revision) {
        refresh();
        return;
      }
      setSnapshot((previous) => previous?.runId === runId && previous.state === 'ready'
        && previous.data.ledger.revision <= ledger.revision
        ? { ...previous, data: { ...previous.data, ledger, investigation } }
        : previous);
    } catch {
      refresh();
    }
  }

  return { snapshot: snapshot?.runId === runId ? snapshot : null, refresh, review };
}
