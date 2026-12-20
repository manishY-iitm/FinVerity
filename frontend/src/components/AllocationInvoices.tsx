import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Columns3, Download, LayoutPanelLeft, Search, Table2, X } from 'lucide-react';
import { paiseToINR } from '../lib/allocation';
import { downloadRowsCsv } from '../lib/csv';
import { formatDate } from '../lib/format';
import type { AllocationData } from '../lib/useAllocationLedger';
import type { Balance } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';
import { SourceDocuments } from './WorkspacePanels';

const columns = [
  { key: 'id', label: 'Invoice ID', required: true },
  { key: 'buyer', label: 'Buyer' },
  { key: 'date', label: 'Invoice date' },
  { key: 'due', label: 'Due date' },
  { key: 'gross', label: 'Invoice amount', amount: true },
  { key: 'received', label: 'Cash received', amount: true },
  { key: 'open', label: 'Outstanding', amount: true },
  { key: 'status', label: 'Status' },
] as const;
type Column = typeof columns[number]['key'];
const statuses = ['Settled', 'Partially settled', 'Open'] as const;
const pageSize = 15;

function invoiceStatus(balance: Balance): typeof statuses[number] {
  if (balance.remaining_paise === 0) return 'Settled';
  return balance.cash_allocated_paise || balance.adjustment_paise ? 'Partially settled' : 'Open';
}

function InvoiceDetail({ balance, data, documents, onClose, inline = false }: { balance: Balance; data: AllocationData; documents: DocumentRecord[]; onClose?: () => void; inline?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const invoice = data.records.invoices.find(({ invoice_id }) => invoice_id === balance.record_id);
  const source = documents.find(({ id }) => id === invoice?.document_id);
  const credits = data.ledger.allocations.filter(({ invoice_id }) => invoice_id === balance.record_id);
  useEffect(() => {
    const node = dialog.current;
    if (!inline) node?.showModal();
    return () => node?.close();
  }, [inline]);

  const content = (
    <>
      <header className="invoice-evidence-header">
        <div><p>Invoice details</p><h2 id="invoice-detail-heading">{balance.record_id}</h2><span>{invoiceStatus(balance)}</span></div>
        <div><p>Buyer</p><strong>{invoice?.buyer_name ?? 'Unknown buyer'}</strong></div>
        {!inline && <button type="button" className="icon-button" aria-label="Close invoice details" onClick={onClose}><X size={21} /></button>}
      </header>
      <dl className="invoice-evidence-totals">
        <div><dt>Invoice total</dt><dd>{paiseToINR(balance.original_paise)}</dd></div>
        <div><dt>Confirmed cash</dt><dd>{paiseToINR(balance.cash_allocated_paise)}</dd></div>
        <div><dt>Outstanding</dt><dd>{paiseToINR(balance.remaining_paise)}</dd></div>
      </dl>
      <div className="comparison-detail">
        <section><h3>Invoice</h3>
          <dl>
            <div><dt>Invoice date</dt><dd>{formatDate(invoice?.invoice_date)}</dd></div>
            <div><dt>Due date</dt><dd>{formatDate(invoice?.due_date)}</dd></div>
            <div><dt>Approved adjustments</dt><dd>{paiseToINR(balance.adjustment_paise)}</dd></div>
            <div><dt>Source file</dt><dd>{source?.original_name ?? '—'}</dd></div>
          </dl>
        </section>
        <section><h3>Bank payments</h3>
          {credits.length ? <ul className="evidence-list">{credits.map((credit) => {
            const transaction = data.records.bank_transactions.find(({ txn_id }) => txn_id === credit.txn_id);
            const document = documents.find(({ id }) => id === transaction?.document_id);
            return <li key={credit.txn_id}><div><strong>{credit.txn_id}</strong><small>{[transaction?.utr, document?.original_name].filter(Boolean).join(' · ')}</small></div><span>{paiseToINR(credit.amount_paise)}</span></li>;
          })}</ul> : <p className="metric-note">No confirmed bank allocations for this invoice.</p>}
        </section>
      </div>
      <footer className="detail-footer"><a className="text-action" href={`#follow-ups?record=${encodeURIComponent(balance.record_id)}`} onClick={onClose}>Find follow-up record <ArrowRight size={15} /></a></footer>
    </>
  );

  return inline ? content : (
    <dialog className="invoice-dialog dashboard-panel" ref={dialog} aria-labelledby="invoice-detail-heading" onCancel={onClose} data-lenis-prevent>{content}</dialog>
  );
}

export function AllocationInvoices({ data, documents, initialInvoice, asOfDate }: { data: AllocationData; documents: DocumentRecord[]; initialInvoice?: string | null; asOfDate?: string }) {
  const [query, setQuery] = useState(initialInvoice ?? '');
  const [status, setStatus] = useState<typeof statuses[number] | ''>('');
  const [dueBy, setDueBy] = useState('');
  const [sort, setSort] = useState<{ key: Column; descending: boolean }>({key:'id', descending:false});
  const [hidden, setHidden] = useState<Column[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<'split' | 'table'>('split');
  const [open, setOpen] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(initialInvoice ?? null);
  const evidence = useRef<HTMLElement>(null);
  const lookup = new Map(data.records.invoices.map((invoice) => [invoice.invoice_id, invoice]));
  const needle = query.trim().toLowerCase();
  const display = columns.filter(({key}) => !hidden.includes(key));

  function value(balance: Balance, column: Column): string | number {
    const row = lookup.get(balance.record_id);
    switch (column) {
      case 'id': return balance.record_id;
      case 'buyer': return row?.buyer_name ?? '';
      case 'date': return row?.invoice_date ?? '';
      case 'due': return row?.due_date ?? '';
      case 'gross': return balance.original_paise;
      case 'received': return balance.cash_allocated_paise;
      case 'open': return balance.remaining_paise;
      case 'status': return invoiceStatus(balance);
    }
  }

  const filtered = data.ledger.invoices.filter((balance) => {
    const row = lookup.get(balance.record_id);
    return [balance.record_id, row?.buyer_name, row?.gstin].some((item) => item?.toLowerCase().includes(needle))
      && (!status || invoiceStatus(balance) === status)
      && (!dueBy || Boolean(row?.due_date && row.due_date <= dueBy));
  }).sort((a, b) => {
    const first = value(a, sort.key);
    const second = value(b, sort.key);
    const order = typeof first === 'number' && typeof second === 'number' ? first - second : String(first).localeCompare(String(second));
    return sort.descending ? -order : order;
  });
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * pageSize, (current + 1) * pageSize);
  const selectedSet = new Set(selected);
  const allOnPage = rows.length > 0 && rows.every(({record_id}) => selectedSet.has(record_id));
  const detail = data.ledger.invoices.find(({record_id}) => record_id === open);
  const active = rows.find(({record_id}) => record_id === focused) ?? rows[0];
  const outstanding = data.ledger.invoices.filter(({ remaining_paise }) => remaining_paise > 0);
  const overdue = outstanding.filter(({record_id}) => {
    const date = lookup.get(record_id)?.due_date;
    return Boolean(date && asOfDate && date < asOfDate);
  });
  const sum = (items: Balance[]) => items.reduce((total, item) => total + item.remaining_paise, 0);
  const openTotal = sum(outstanding);
  const overdueTotal = sum(overdue);

  function openInline(id: string) {
    setFocused(id);
    if (window.matchMedia('(max-width: 680px)').matches) {
      requestAnimationFrame(() => {
        const panel = evidence.current;
        if (!panel) return;
        panel.focus({ preventScroll: true });
        window.scrollTo({ top: panel.getBoundingClientRect().top + window.scrollY - 70, behavior: 'instant' });
      });
    }
  }

  function toggle(id: string) { setSelected((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]); }
  function togglePage() {
    const ids = new Set(rows.map(({record_id}) => record_id));
    setSelected((previous) => allOnPage ? previous.filter((id) => !ids.has(id)) : [...new Set([...previous, ...ids])]);
  }
  function changeSort(key: Column) {
    setSort((previous) => ({ key, descending: previous.key === key ? !previous.descending : false }));
    setPage(0);
  }
  function exportInvoices() {
    const eligible = selected.length ? data.ledger.invoices.filter(({record_id}) => selectedSet.has(record_id)) : filtered;
    downloadRowsCsv(display.map(({label}) => label), eligible.map((balance) => display.map(({key}) => {
      const raw = value(balance, key);
      return typeof raw === 'number' ? raw / 100 : raw;
    })), 'finverity-invoices.csv');
  }

  return (
    <>
      <div className="invoice-summary" aria-label="Invoice position">
        <section className="invoice-summary-primary">
          <p>Outstanding invoices</p><strong>{paiseToINR(openTotal)}</strong>
          <small>{outstanding.length} invoices with a balance</small>
          {asOfDate && openTotal > 0 && <div className="invoice-overdue-meter" role="meter" aria-label="Share of outstanding balance overdue" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(overdueTotal / openTotal * 100)}><span style={{width: `${overdueTotal / openTotal * 100}%`}} /></div>}
        </section>
        <dl className="invoice-summary-secondary">
          <div><dt>Overdue balance</dt><dd>{asOfDate ? paiseToINR(overdueTotal) : '—'}</dd><dd className="invoice-summary-note">{asOfDate ? `${overdue.length} overdue` : 'Run date unavailable'}</dd></div>
          <div><dt>Other outstanding</dt><dd>{asOfDate ? paiseToINR(openTotal - overdueTotal) : '—'}</dd><dd className="invoice-summary-note">{asOfDate ? `${outstanding.length - overdue.length} invoices` : 'Run date unavailable'}</dd></div>
          <div><dt>Settled invoices</dt><dd>{data.ledger.invoices.length - outstanding.length}</dd><dd className="invoice-summary-note">of {data.ledger.invoices.length} invoices</dd></div>
        </dl>
      </div>
      <section className="dashboard-panel list-panel invoice-workspace" data-mode={mode}>
        <header className="panel-heading"><div><h2>Invoice register</h2><p>Parsed invoices, confirmed payments, and outstanding balances.</p></div>
          <div className="invoice-view-actions">
            <div className="invoice-mode-group" role="group" aria-label="Invoice view">
              <button type="button" aria-pressed={mode === 'split'} onClick={() => setMode('split')}><LayoutPanelLeft size={16} aria-hidden="true" /> Split view</button>
              <button type="button" aria-pressed={mode === 'table'} onClick={() => setMode('table')}><Table2 size={16} aria-hidden="true" /> Table</button>
            </div>
          <button type="button" className="dashboard-button" onClick={exportInvoices} disabled={filtered.length === 0 && !selected.length}><Download size={15} />{selected.length ? `Export ${selected.length} selected` : 'Export CSV'}</button>
          </div>
        </header>
        <div className="enterprise-controls">
          <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search invoices</span>
            <input type="search" placeholder="Search invoice, buyer or GSTIN" value={query} onChange={(event) => {setQuery(event.target.value); setPage(0);}} />
          </label>
          <select aria-label="Invoice settlement status" value={status} onChange={(event) => {setStatus(event.target.value as typeof status); setPage(0);}}>
            <option value="">Any status</option>{statuses.map((item) => <option key={item}>{item}</option>)}
          </select>
          <label className="invoice-date-filter">Due by <input type="date" aria-label="Invoice due by" value={dueBy} onChange={(event) => {setDueBy(event.target.value);setPage(0);}} /></label>
          {mode === 'table' && <details className="column-picker"><summary className="dashboard-button"><Columns3 size={15} /> Columns</summary>
            <fieldset><legend className="sr-only">Visible invoice columns</legend>
              {columns.filter((column) => !('required' in column)).map(({key,label}) => (
                <label key={key} className="checkbox-label"><input type="checkbox" checked={!hidden.includes(key)} onChange={() => setHidden((previous) => previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key])} />{label}</label>
              ))}
            </fieldset>
          </details>}
          {(query || status || dueBy) && <button type="button" className="text-action" onClick={() => {setQuery('');setStatus('');setDueBy('');setPage(0);}}>Clear filters</button>}
        </div>
        {selected.length > 0 && <div className="table-note invoice-selection"><span role="status">{selected.length} selected</span><button type="button" className="text-action" onClick={() => setSelected([])}>Clear selection</button></div>}
        {rows.length ? (mode === 'split' ? (
          <div className="invoice-split">
            <div className="invoice-records" data-lenis-prevent>
              <h3>{status || 'Invoices'} <span>{filtered.length}</span></h3>
              <ul>{rows.map((balance) => {
                const buyer = lookup.get(balance.record_id)?.buyer_name ?? 'Unknown buyer';
                const initials = buyer.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase();
                return <li key={balance.record_id}>
                  <button type="button" className="invoice-record" aria-pressed={active?.record_id === balance.record_id} aria-controls="invoice-evidence" onClick={() => openInline(balance.record_id)}>
                    <span className="invoice-monogram" aria-hidden="true">{initials}</span>
                    <span className="invoice-record-label"><strong>{balance.record_id}</strong><small>{buyer}</small></span>
                    <span className="invoice-record-amount">{paiseToINR(balance.original_paise)}<small>{invoiceStatus(balance)}</small></span>
                  </button>
                </li>;
              })}</ul>
            </div>
            <section className="invoice-inline-evidence" id="invoice-evidence" aria-labelledby="invoice-detail-heading" tabIndex={-1} ref={evidence}>
              {active && <InvoiceDetail inline balance={active} data={data} documents={documents} />}
            </section>
          </div>
        ) : (
          <div className="workspace-table-scroll" tabIndex={0} aria-label="Confirmed invoice balances table" role="region" data-lenis-prevent>
            <table className="workspace-table invoice-data-table">
              <thead><tr><th scope="col"><input type="checkbox" aria-label="Select invoices on this page" checked={allOnPage} onChange={togglePage} /></th>
                {display.map((column) => <th key={column.key} scope="col" className={'amount' in column ? 'amount-col' : undefined} aria-sort={sort.key === column.key ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                  <button type="button" onClick={() => changeSort(column.key)}>{column.label}{sort.key === column.key && <ArrowDown size={13} className={sort.descending ? undefined : 'rotate-180'} />}</button>
                </th>)}
              </tr></thead>
              <tbody>{rows.map((balance) => <tr key={balance.record_id}>
                <td><input type="checkbox" aria-label={`Select ${balance.record_id}`} checked={selectedSet.has(balance.record_id)} onChange={() => toggle(balance.record_id)} /></td>
                {display.map((column) => {
                  const raw = value(balance, column.key);
                  return <td key={column.key} className={'amount' in column ? 'amount-col' : undefined}>
                    {column.key === 'id' ? <button className="table-action" type="button" onClick={() => setOpen(balance.record_id)}>{raw}</button>
                      : column.key === 'status' ? <span className="source-badge">{raw}</span>
                      : column.key === 'date' || column.key === 'due' ? formatDate(String(raw))
                      : typeof raw === 'number' ? paiseToINR(raw) : raw || '—'}
                  </td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
        )) : <p className="table-note">No invoices match these filters.</p>}
        <div className="table-pagination"><span role="status">{filtered.length} invoices · Page {current + 1} of {pages}</span>
          <button type="button" className="dashboard-button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
          <button type="button" className="dashboard-button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      </section>
      <SourceDocuments title="Invoice source files" documents={documents.filter(({doc_type}) => doc_type === 'INVOICE_FILE')} />
      {mode === 'table' && detail && <InvoiceDetail key={detail.record_id} balance={detail} data={data} documents={documents} onClose={() => setOpen(null)} />}
    </>
  );
}
