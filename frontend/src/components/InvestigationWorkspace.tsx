import { useRef, useState } from 'react';
import { CircleAlert, Search } from 'lucide-react';
import { discrepancyDetails, paiseToINR } from '../lib/allocation';
import type { Discrepancy, Investigation } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';
import type { AllocationData } from '../lib/useAllocationLedger';
import { EvidenceList } from './AllocationCandidates';
import { revealWorkspaceDetail, WorkspaceRecord } from './WorkspaceSplit';

const scopes = [
  { value: 'all', label: 'All discrepancies' },
  { value: 'short', label: 'Short payments' },
  { value: 'missing', label: 'Missing invoices' },
  { value: 'overdue', label: 'Overdue invoices' },
  { value: 'review', label: 'Requires review' },
] as const;

function FindingEvidence({ item, requiresReview, data, documents }: {
  item: Discrepancy;
  requiresReview: boolean;
  data: AllocationData;
  documents: DocumentRecord[];
}) {
  const invoiceRefs = item.evidence.filter(({ record_type }) => record_type === 'invoice');
  const invoiceRef = invoiceRefs.find(({ record_id }) => record_id === item.record_id) ?? (invoiceRefs.length === 1 ? invoiceRefs[0] : null);
  const bankRefs = item.evidence.filter(({ record_type }) => record_type === 'bank_transaction');
  const bankRef = bankRefs.find(({ record_id }) => record_id === item.record_id) ?? (bankRefs.length === 1 ? bankRefs[0] : null);
  const invoice = invoiceRef && data.ledger.invoices.find(({ record_id }) => record_id === invoiceRef.record_id);
  const bank = bankRef && data.ledger.transactions.find(({ record_id }) => record_id === bankRef.record_id);
  const cash = invoice?.cash_allocated_paise ?? bank?.original_paise;
  const details = discrepancyDetails[item.code];

  return (
    <>
      <header className="workspace-evidence-header">
        <div><p>Discrepancy details</p><h2 id="discrepancy-detail-title">{details.label}</h2><span>{requiresReview ? 'Requires review' : 'Recorded'}</span></div>
        <div><p>Amount flagged</p><strong>{paiseToINR(item.amount_paise)}</strong></div>
      </header>
      <p className="workbench-evidence-description">{details.explanation}</p>
      <div className="comparison-detail">
        <section><h3>Invoice record</h3><dl>
          <div><dt>Expected</dt><dd>{invoice ? paiseToINR(invoice.original_paise) : '—'}</dd></div>
          <div><dt>Approved adjustments</dt><dd>{invoice ? paiseToINR(invoice.adjustment_paise) : '—'}</dd></div>
        </dl></section>
        <section><h3>Payment evidence</h3><dl>
          <div><dt>{invoice ? 'Confirmed payment' : 'Bank credit'}</dt><dd>{cash !== undefined ? paiseToINR(cash) : '—'}</dd></div>
        </dl></section>
      </div>
      <div className="workspace-evidence-body">
        <div className="section-heading"><h3>Source evidence</h3></div>
        <EvidenceList evidence={item.evidence} documents={documents} />
        <div className="workbench-evidence-actions">
          {requiresReview && <a className="dashboard-button primary-button" href="#reconciliation?scope=review">Open settlement review</a>}
          <a className="text-action" href={`#follow-ups?record=${encodeURIComponent(item.record_id)}`}>Find follow-up record</a>
        </div>
      </div>
    </>
  );
}

export function InvestigationWorkspace({ investigation, data, documents, initial, initialRecord }: {
  investigation: Investigation;
  data: AllocationData;
  documents: DocumentRecord[];
  initial?: string | null;
  initialRecord?: string | null;
}) {
  const [scope, setScope] = useState<typeof scopes[number]['value']>(initial === 'short' || initial === 'missing' || initial === 'overdue' || initial === 'review' ? initial : 'all');
  const [query, setQuery] = useState(initialRecord ?? '');
  const [minAmount, setMinAmount] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const panel = useRef<HTMLElement>(null);
  const flagged = investigation.items_requiring_review.map((item) => ({ item, requiresReview: true }));
  const recorded = investigation.recorded_discrepancies.map((item) => ({ item, requiresReview: false }));
  const entries = [...flagged, ...recorded].map((entry, id) => ({ ...entry, id }));

  function matches(item: Discrepancy, requiresReview: boolean, value: typeof scope) {
    switch (value) {
      case 'review': return requiresReview;
      case 'short': return item.code === 'PARTIAL_PAYMENT';
      case 'missing': return item.code === 'MISSING_INVOICE';
      case 'overdue': return item.code === 'OVERDUE_INVOICE';
      default: return true;
    }
  }

  const needle = query.trim().toLowerCase();
  const visible = entries.filter(({ item, requiresReview }) =>
    matches(item, requiresReview, scope) &&
    `${item.record_id} ${discrepancyDetails[item.code].label}`.toLowerCase().includes(needle) &&
    item.amount_paise >= Number(minAmount) * 100,
  );
  const active = visible.find(({ id }) => id === selected) ?? visible[0];

  return (
    <section className="dashboard-panel ledger-panel workspace-workbench" aria-label="Ledger investigation">
      <header className="panel-heading"><div><h2>Evidence-backed investigation</h2><p>Engine findings and items requiring a settlement decision.</p></div></header>
      <div className="ledger-tabbar allocation-tabs" role="group" aria-label="Discrepancy categories">
        {scopes.map(({ value, label }) => <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)}>{label}<span>{entries.filter(({ item, requiresReview }) => matches(item, requiresReview, value)).length}</span></button>)}
      </div>
      <div className="enterprise-controls">
        <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search discrepancies</span><input type="search" placeholder="Search record ID or discrepancy" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="variance-filter"><span className="sr-only">Minimum discrepancy amount in rupees</span><input type="number" placeholder="Min amount ₹" min="0" step="0.01" value={minAmount} onChange={(event) => { if (Number(event.target.value) >= 0) setMinAmount(event.target.value); }} /></label>
        <span className="results-count" role="status">{visible.length} findings</span>
      </div>
      {active ? (
        <div className="workspace-split">
          <div className="workspace-records" data-lenis-prevent>
            <h3>Findings <span>{visible.length}</span></h3>
            <ul>{visible.map(({ item, requiresReview, id }) => (
              <li key={id}>
                <WorkspaceRecord active={id === active.id} controls="discrepancy-detail" icon={<CircleAlert size={15} />}
                  title={discrepancyDetails[item.code].label} subtitle={item.record_id} value={paiseToINR(item.amount_paise)}
                  status={requiresReview ? 'Requires review' : 'Recorded'}
                  onSelect={() => { setSelected(id); revealWorkspaceDetail(panel.current); }} />
              </li>
            ))}</ul>
          </div>
          <section className="workspace-inline-evidence" id="discrepancy-detail" aria-labelledby="discrepancy-detail-title" tabIndex={-1} ref={panel}>
            <FindingEvidence item={active.item} requiresReview={active.requiresReview} data={data} documents={documents} />
          </section>
        </div>
      ) : <p className="table-note">No findings match this view.</p>}
    </section>
  );
}
