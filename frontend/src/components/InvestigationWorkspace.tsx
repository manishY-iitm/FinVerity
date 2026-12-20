import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { discrepancyDetails, paiseToINR } from '../lib/allocation';
import type { Discrepancy, Investigation } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';
import { EvidenceList } from './AllocationCandidates';

const scopes = [
  { value: 'all', label: 'All discrepancies' },
  { value: 'short', label: 'Short payments' },
  { value: 'missing', label: 'Missing invoices' },
  { value: 'overdue', label: 'Overdue invoices' },
  { value: 'review', label: 'Requires review' },
] as const;

export function InvestigationWorkspace({ investigation, documents, initial }: {
  investigation: Investigation;
  documents: DocumentRecord[];
  initial?: string | null;
}) {
  const [scope, setScope] = useState<typeof scopes[number]['value']>(initial === 'short' || initial === 'missing' || initial === 'overdue' || initial === 'review' ? initial : 'all');
  const [query, setQuery] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const flagged = investigation.items_requiring_review.map((item) => ({ item, requiresReview: true }));
  const recorded = investigation.recorded_discrepancies.map((item) => ({ item, requiresReview: false }));
  const entries = [...flagged, ...recorded];

  function matches(item: Discrepancy, requiresReview: boolean, value: typeof scope) {
    switch (value) {
      case 'review': return requiresReview;
      case 'short': return item.code === 'PARTIAL_PAYMENT';
      case 'missing': return item.code === 'MISSING_INVOICE';
      case 'overdue': return item.code === 'OVERDUE_INVOICE';
      default: return true;
    }
  }

  const visible = entries.filter(({ item, requiresReview }) =>
    matches(item, requiresReview, scope) &&
    `${item.record_id} ${discrepancyDetails[item.code].label}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    item.amount_paise >= Number(minAmount) * 100,
  );

  return (
    <section className="dashboard-panel ledger-panel" aria-label="Ledger investigation">
      <header className="panel-heading"><div><h2>Evidence-backed investigation</h2><p>Engine findings and items requiring a settlement decision.</p></div></header>
      <div className="ledger-tabbar" aria-label="Discrepancy categories">
        {scopes.map(({ value, label }) => <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)}>{label}<span>{entries.filter(({ item, requiresReview }) => matches(item, requiresReview, value)).length}</span></button>)}
      </div>
      <div className="enterprise-controls">
        <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search discrepancies</span><input type="search" placeholder="Search record ID or discrepancy" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="variance-filter"><span className="sr-only">Minimum discrepancy amount in rupees</span><input type="number" placeholder="Min amount ₹" min="0" step="0.01" value={minAmount} onChange={(event) => { if (Number(event.target.value) >= 0) setMinAmount(event.target.value); }} /></label>
        <span className="results-count" role="status">{visible.length} findings</span>
      </div>
      {!visible.length && <p className="table-note">No findings match this view.</p>}
      <div className="candidate-list">
        {visible.map(({ item, requiresReview }, index) => (
          <details key={`${item.code}:${item.record_id}:${index}`}>
            <summary>
              <span><strong>{discrepancyDetails[item.code].label}</strong><small>{item.record_id}</small></span>
              <span className="source-badge" data-tone={requiresReview ? 'review' : undefined}>{requiresReview ? 'Requires review' : 'Recorded'}</span>
              <span className="amount-col">{paiseToINR(item.amount_paise)}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div className="candidate-detail">
              <p>{discrepancyDetails[item.code].explanation}</p>
              <h3>Source evidence</h3>
              <EvidenceList evidence={item.evidence} documents={documents} />
              {requiresReview && <a className="text-action" href="#reconciliation?scope=review">Open settlement review</a>}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
