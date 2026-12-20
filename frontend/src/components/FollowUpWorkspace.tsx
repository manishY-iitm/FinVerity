import { useId, useRef, useState } from 'react';
import { MessageSquareText, Search } from 'lucide-react';
import { formatINR } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';
import { isMatched, recordMatches, type LedgerRecord } from '../lib/workspace';
import { FollowUpGenerator } from './FollowUpGenerator';
import { revealWorkspaceDetail, WorkspaceRecord } from './WorkspaceSplit';

export function FollowUpWorkspace({ records, initialRecord, onDraftSaved }: { records: LedgerRecord[]; initialRecord?: string | null; onDraftSaved: () => void }) {
  const [query, setQuery] = useState(initialRecord ?? '');
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const match = initialRecord
      ? records.find((row) => row.result_id === initialRecord || row.invoice_ids.includes(initialRecord) || row.txn_id === initialRecord)
      : records.find((row) => !isMatched(row));
    return match?.result_id ?? null;
  });
  const [scope, setScope] = useState<'exceptions' | 'all'>(initialRecord ? 'all' : 'exceptions');
  const inputId = useId();
  const composer = useRef<HTMLElement>(null);
  const needle = query.trim().toLowerCase();
  const visible = records.filter((row) => (scope === 'all' || !isMatched(row)) && recordMatches(row, needle));
  const selected = records.find(({ result_id }) => result_id === selectedId);

  return (
    <section className="dashboard-panel ledger-panel workspace-workbench" aria-labelledby="follow-up-workbench-title">
      <header className="panel-heading">
        <div><h2 id="follow-up-workbench-title">Follow-up workspace</h2><p>Verify amounts against the allocation ledger before sharing a draft.</p></div>
      </header>
      <div className="enterprise-controls">
        <label className="workspace-search" htmlFor={inputId}><Search size={16} aria-hidden="true" /><span className="sr-only">Search follow-up records</span>
          <input id={inputId} type="search" placeholder="Search buyer or invoice" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <select aria-label="Filter follow-up records" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
          <option value="exceptions">Exceptions</option><option value="all">All records</option>
        </select>
        <span className="results-count" role="status">{visible.length} records</span>
      </div>
      <div className="workspace-split">
        <div className="workspace-records" data-lenis-prevent>
          <h3>Reconciliation records <span>{visible.length}</span></h3>
          {visible.length ? (
            <ul>{visible.map((row) => (
              <li key={row.result_id}>
                <WorkspaceRecord active={selectedId === row.result_id} controls="follow-up-composer" icon={<MessageSquareText size={15} />}
                  title={row.buyer_name ?? 'Unknown counterparty'} subtitle={row.invoice_ids.join(', ') || row.result_id}
                  status={getStatusMeta(row.status).label} value={formatINR(row.variance_amount)}
                  onSelect={() => { setSelectedId(row.result_id); revealWorkspaceDetail(composer.current); }} />
              </li>
            ))}</ul>
          ) : <p className="workbench-list-empty">No records match this view.</p>}
        </div>
        <section className="workspace-inline-evidence followup-evidence" id="follow-up-composer" aria-labelledby="follow-up-composer-title" tabIndex={-1} ref={composer}>
          {selected ? (
            <>
              <header className="workspace-evidence-header">
                <div><p>Follow-up draft</p><h2 id="follow-up-composer-title">{selected.buyer_name ?? 'Unknown counterparty'}</h2><span>{getStatusMeta(selected.status).label}</span></div>
              </header>
              <div className="followup-evidence-content"><FollowUpGenerator key={selected.result_id} record={selected} onDraftSaved={onDraftSaved} /></div>
            </>
          ) : (
            <div className="workspace-evidence-body section-heading">
              <h2 id="follow-up-composer-title">Select a record to draft a message</h2>
              <p>Review and copy the draft before sharing it through email or WhatsApp.</p>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
