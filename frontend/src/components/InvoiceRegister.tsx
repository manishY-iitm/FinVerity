import { useId, useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { ALL_STATUSES, type ReconciliationStatus } from '../types/contract';
import { getStatusMeta } from '../lib/statusMeta';
import { type LedgerRecord } from '../lib/workspace';
import { EmptyPanel, SourceDocuments } from './WorkspacePanels';
import type { DocumentRecord } from '../types/contract';

export function InvoiceRegister({
  records, documents, onOpen, initialQuery,
}: {
  records: LedgerRecord[];
  documents: DocumentRecord[];
  onOpen: (record: LedgerRecord) => void;
  initialQuery?: string | null;
}) {
  const [query, setQuery] = useState(initialQuery ?? '');
  const [status, setStatus] = useState<ReconciliationStatus | 'all'>('all');
  const inputId = useId();
  const invoices = useMemo(() => records.flatMap((row) => row.invoice_ids.map((id) => ({ id, row }))), [records]);
  const needle = query.trim().toLowerCase();
  const filtered = invoices.filter(({ id, row }) =>
    (status === 'all' || row.status === status) &&
    (!needle || [id, row.buyer_name, row.gstin].some((value) => value?.toLowerCase().includes(needle))),
  );

  return (
    <>
      <section className="dashboard-panel list-panel">
        <header className="panel-heading">
          <div><h2>Invoice register</h2><p>Invoice IDs and their reconciliation status in the active run.</p></div>
          <span className="source-badge">{invoices.length} invoices</span>
        </header>
        <div className="enterprise-controls">
          <label className="workspace-search" htmlFor={inputId}><Search size={16} aria-hidden="true" /><span className="sr-only">Search invoices</span>
            <input id={inputId} type="search" placeholder="Search invoice ID or buyer" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} aria-label="Filter invoices by status">
            <option value="all">All statuses</option>
            {ALL_STATUSES.map((key) => <option key={key} value={key}>{getStatusMeta(key).label}</option>)}
          </select>
          <span className="results-count" role="status">{filtered.length} of {invoices.length} invoices</span>
        </div>
        {filtered.length === 0 ? (
          <EmptyPanel title="No invoices found">
            {invoices.length ? 'Try a different search or status.' : 'No invoice IDs were returned for this run.'}
          </EmptyPanel>
        ) : (
          <div className="workspace-table-scroll" tabIndex={0} data-lenis-prevent>
            <table className="workspace-table invoice-table">
              <caption className="sr-only">Invoices in the active run</caption>
              <thead><tr><th scope="col">Invoice ID</th><th scope="col">Buyer</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {filtered.map(({ id, row }) => {
                  const meta = getStatusMeta(row.status);
                  return (
                    <tr key={`${row.result_id}:${id}`}>
                      <td><button type="button" className="table-action" onClick={() => onOpen(row)} aria-label={`Inspect invoice ${id}`}>{id}<ArrowUpRight size={14} aria-hidden="true" /></button></td>
                      <td><span>{row.buyer_name ?? 'Unknown counterparty'}</span>{row.gstin && <small>{row.gstin}</small>}</td>
                      <td><span className={`status-chip ${meta.badgeClass}`}>{meta.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <SourceDocuments documents={documents.filter(({ doc_type }) => doc_type === 'INVOICE_FILE')} title="Invoice source files" />
    </>
  );
}
