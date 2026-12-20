import { useId, useRef, useState } from 'react';
import { MessageSquareText, Search } from 'lucide-react';
import { formatINR } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';
import { isMatched, recordMatches, type LedgerRecord } from '../lib/workspace';
import { FollowUpGenerator } from './FollowUpGenerator';
import { EmptyPanel } from './WorkspacePanels';

export function FollowUpWorkspace({ records, initialRecord, onDraftSaved }: { records: LedgerRecord[]; initialRecord?: string | null; onDraftSaved: () => void }) {
  const initialMatch = records.find((row) => initialRecord && (row.invoice_ids.includes(initialRecord) || row.txn_id === initialRecord));
  const [query, setQuery] = useState(initialRecord ?? '');
  const [selectedId, setSelectedId] = useState<string | null>(initialMatch?.result_id ?? null);
  const [scope, setScope] = useState<'exceptions' | 'all'>(initialRecord ? 'all' : 'exceptions');
  const inputId = useId();
  const composerTitle = useRef<HTMLHeadingElement>(null);
  const visible = records.filter((row) => (scope === 'all' || !isMatched(row)) && recordMatches(row, query.trim().toLowerCase()));
  const selected = records.find(({ result_id }) => result_id === selectedId);

  return (
    <div className="workbench-grid">
      <section className="dashboard-panel list-panel">
        <header className="panel-heading"><div><h2>Choose a record</h2><p>Drafts use the original reconciliation record. Verify amounts against the allocation ledger before sharing.</p></div></header>
        <div className="enterprise-controls">
          <label className="workspace-search" htmlFor={inputId}><Search size={16} aria-hidden="true" /><span className="sr-only">Search follow-up records</span>
            <input id={inputId} type="search" placeholder="Search buyer or invoice" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <select aria-label="Filter follow-up records" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
            <option value="exceptions">Exceptions</option><option value="all">All records</option>
          </select>
        </div>
        {!visible.length && <p className="table-note">No records match this view.</p>}
        <ul className="follow-up-list" data-lenis-prevent>
          {visible.map((row) => (
            <li key={row.result_id}>
              <button type="button" aria-pressed={selectedId === row.result_id} onClick={() => { setSelectedId(row.result_id); requestAnimationFrame(() => composerTitle.current?.focus()); }}>
                <span><strong>{row.buyer_name ?? 'Unknown counterparty'}</strong><small>{getStatusMeta(row.status).label}</small></span>
                <span className="amount-col">{formatINR(row.variance_amount)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {selected ? (
        <section className="dashboard-panel list-panel composer-panel">
          <header className="panel-heading">
            <div><h2 ref={composerTitle} tabIndex={-1}>{selected.buyer_name ?? 'Unknown counterparty'}</h2><p>{selected.invoice_ids.join(', ') || selected.result_id}</p></div>
            <MessageSquareText size={20} aria-hidden="true" />
          </header>
          <FollowUpGenerator key={selected.result_id} record={selected} onDraftSaved={onDraftSaved} />
        </section>
      ) : (
        <EmptyPanel title="Select a record to draft a message">Review and copy the draft before sharing it through email or WhatsApp.</EmptyPanel>
      )}
    </div>
  );
}
