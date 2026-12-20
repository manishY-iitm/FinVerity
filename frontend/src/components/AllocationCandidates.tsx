import { useId, useState } from 'react';
import { ChevronDown, Plus, X } from 'lucide-react';
import { paiseToINR, parsePaise } from '../lib/allocation';
import { ApiError } from '../lib/api';
import { messageFor } from '../lib/useWorkspace';
import type { CandidateReview, EvidenceReference, MatchCandidate, PaymentAllocation, SettlementAdjustment } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';

export function EvidenceList({ evidence, documents }: { evidence: EvidenceReference[]; documents: DocumentRecord[] }) {
  if (!evidence.length) return <p className="metric-note">No source references were returned.</p>;
  return (
    <ul className="evidence-list">
      {evidence.map((ref, index) => {
        const source = documents.find(({ id }) => id === ref.document_id)?.original_name ?? ref.document_id;
        return <li key={`${ref.record_id}:${index}`}><strong>{ref.record_id}</strong><span>{source ?? (ref.record_type === 'invoice' ? 'Invoice register' : 'Bank statement')}{ref.page && ` · Page ${ref.page}`}</span></li>;
      })}
    </ul>
  );
}

type OverrideLine = { id: number; pair: string; cash: string; note: string };

function CandidateReviewForm({ candidate, revision, onReview, onReload }: {
  candidate: MatchCandidate;
  revision: number;
  onReview: (id: string, payload: CandidateReview) => Promise<void>;
  onReload: () => void;
}) {
  const [note, setNote] = useState('');
  const [override, setOverride] = useState(false);
  const [lines, setLines] = useState<OverrideLine[]>([]);
  const [nextLine, setNextLine] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const noteId = useId();

  function addLine() {
    setLines([...lines, { id: nextLine, pair: '', cash: '', note: '' }]);
    setNextLine(nextLine + 1);
  }

  async function review(action: CandidateReview['action']) {
    setError(null);
    const payload: CandidateReview = { revision, action, note: note.trim() };
    if (action === 'OVERRIDE') {
      const allocations: PaymentAllocation[] = [];
      const creditNotes: SettlementAdjustment[] = [];
      for (const line of lines) {
        const pair = line.pair === '' ? undefined : candidate.eligible_pairs[Number(line.pair)];
        const cash = parsePaise(line.cash);
        const credit = line.note.trim() ? parsePaise(line.note) : null;
        if (!pair || cash === null || (line.note.trim() && credit === null)) {
          setError('Choose a pair and enter positive rupee amounts with up to two decimal places.');
          return;
        }
        const [txn_id, invoice_id] = pair;
        if (allocations.some((allocation) => allocation.txn_id === txn_id && allocation.invoice_id === invoice_id)) {
          setError('Each invoice and transaction pair can appear only once.');
          return;
        }
        allocations.push({ txn_id, invoice_id, amount_paise: cash });
        if (credit !== null) creditNotes.push({ txn_id, invoice_id, amount_paise: credit, kind: 'CREDIT_NOTE' });
      }
      if (!allocations.length) {
        setError('Add at least one allocation.');
        return;
      }
      payload.allocations = allocations;
      payload.credit_notes = creditNotes;
    }
    setSaving(true);
    try {
      await onReview(candidate.candidate_id, payload);
    } catch (failure) {
      setError(messageFor(failure, 'Could not save the review.'));
      setStale(failure instanceof ApiError && failure.status === 409);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="candidate-form">
      <label className="review-note" htmlFor={noteId}>Review note <small>Optional</small>
        <textarea id={noteId} rows={2} maxLength={1000} value={note} disabled={saving} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="candidate-actions">
        {candidate.proposed_allocations.length > 0 && (
          <button type="button" className="dashboard-button primary-button" disabled={saving || stale} onClick={() => void review('APPROVE')}>Approve allocation</button>
        )}
        <button type="button" className="dashboard-button" disabled={saving || stale} onClick={() => void review('REJECT')}>Reject candidate</button>
        {candidate.eligible_pairs.length > 0 && (
          <button type="button" className="dashboard-button" aria-expanded={override} disabled={saving || stale} onClick={() => { setOverride(!override); if (!lines.length) addLine(); }}>Set allocations manually</button>
        )}
      </div>
      {override && (
        <div className="allocation-override">
          <p className="metric-note">Enter cash for each eligible transaction and invoice pair. Use a credit note amount only when it is documented.</p>
          {lines.map((line, index) => (
            <div key={line.id} className="override-line">
              <select aria-label={`Allocation ${index + 1} pair`} value={line.pair} disabled={saving} onChange={(event) => setLines(lines.map((item) => item.id === line.id ? { ...item, pair: event.target.value } : item))}>
                <option value="">Select a pair</option>
                {candidate.eligible_pairs.map(([txn, invoice], pairIndex) => <option key={`${txn}:${invoice}`} value={pairIndex}>{txn} → {invoice}</option>)}
              </select>
              <input aria-label={`Allocation ${index + 1} cash in rupees`} inputMode="decimal" value={line.cash} placeholder="Cash ₹" disabled={saving} onChange={(event) => setLines(lines.map((item) => item.id === line.id ? { ...item, cash: event.target.value } : item))} />
              <input aria-label={`Allocation ${index + 1} credit note in rupees`} inputMode="decimal" value={line.note} placeholder="Credit note ₹" disabled={saving} onChange={(event) => setLines(lines.map((item) => item.id === line.id ? { ...item, note: event.target.value } : item))} />
              <button type="button" className="icon-button" aria-label={`Remove allocation ${index + 1}`} disabled={saving} onClick={() => setLines(lines.filter((item) => item.id !== line.id))}><X size={16} /></button>
            </div>
          ))}
          <div className="candidate-actions">
            <button type="button" className="dashboard-button" disabled={saving || stale} onClick={addLine}><Plus size={15} /> Add allocation</button>
            <button type="button" className="dashboard-button primary-button" disabled={saving || stale} onClick={() => void review('OVERRIDE')}>Save allocations</button>
          </div>
        </div>
      )}
      {saving && <p className="metric-note" role="status">Saving decision…</p>}
      {error && <p className="inline-message" role="alert">{error}{stale && <button className="text-action" type="button" onClick={onReload}>Reload ledger</button>}</p>}
    </div>
  );
}

export function AllocationCandidates({ candidates, documents, revision, onReview, onReload }: {
  candidates: MatchCandidate[];
  documents: DocumentRecord[];
  revision: number;
  onReview: (id: string, payload: CandidateReview) => Promise<void>;
  onReload: () => void;
}) {
  const [pendingOnly, setPendingOnly] = useState(true);
  const visible = pendingOnly ? candidates.filter(({ state }) => state === 'PENDING_REVIEW') : candidates;
  return (
    <>
      <div className="enterprise-controls">
        <label className="checkbox-label"><input type="checkbox" checked={pendingOnly} onChange={(event) => setPendingOnly(event.target.checked)} /> Pending review only</label>
        <span className="results-count" role="status">{visible.length} candidates</span>
      </div>
      {!visible.length && <p className="table-note">No candidates in this view.</p>}
      <div className="candidate-list">
        {visible.map((candidate) => (
          <details key={candidate.candidate_id}>
            <summary>
              <span><strong>{candidate.invoice_ids.join(', ')}</strong><small>{candidate.transaction_ids.join(', ')}</small></span>
              <span className="source-badge">{candidate.state.toLowerCase().replace(/_/g, ' ')}</span><ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className="candidate-detail">
              <p className="metric-note">{candidate.method.toLowerCase().replace(/_/g, ' ')} match · {candidate.reason.toLowerCase().replace(/_/g, ' ')}</p>
              {candidate.proposed_allocations.length > 0 && (
                <ul className="candidate-amounts">
                  {candidate.proposed_allocations.map((item) => <li key={`${item.txn_id}:${item.invoice_id}`}><span>{item.txn_id} → {item.invoice_id}</span><strong>{paiseToINR(item.amount_paise)}</strong></li>)}
                </ul>
              )}
              {candidate.adjustments.length > 0 && (
                <ul className="candidate-amounts">
                  {candidate.adjustments.map((item) => <li key={`${item.txn_id}:${item.invoice_id}:${item.kind}`}><span>{item.kind === 'CREDIT_NOTE' ? 'Credit note' : 'Possible TDS'} · {item.invoice_id}</span><strong>{paiseToINR(item.amount_paise)}</strong></li>)}
                </ul>
              )}
              <EvidenceList evidence={candidate.evidence} documents={documents} />
              {candidate.state === 'PENDING_REVIEW' && <CandidateReviewForm candidate={candidate} revision={revision} onReview={onReview} onReload={onReload} />}
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
