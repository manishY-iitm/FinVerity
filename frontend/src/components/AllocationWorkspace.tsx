import { useRef, useState } from 'react';
import { ArrowRight, BadgeCheck, FileText, Landmark, Search, Wallet } from 'lucide-react';
import { ledgerTotals, paiseToINR } from '../lib/allocation';
import { formatDate } from '../lib/format';
import type { AllocationData } from '../lib/useAllocationLedger';
import type { AllocationLedger, CandidateReview } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';
import { AllocationCandidates } from './AllocationCandidates';
import { SourceDocuments } from './WorkspacePanels';

const scopes = [
  { key: 'all', label: 'Bank transactions' },
  { key: 'matched', label: 'Matched' },
  { key: 'unmatched', label: 'Unmatched' },
  { key: 'allocations', label: 'Confirmed allocations' },
  { key: 'review', label: 'Review candidates' },
] as const;

export function AllocationWorkspace({ data, documents, initial, onReview, onReload }: {
  data: AllocationData;
  documents: DocumentRecord[];
  initial?: string | null;
  onReview: (id: string, payload: CandidateReview) => Promise<void>;
  onReload: () => void;
}) {
  const [scope, setScope] = useState<typeof scopes[number]['key']>(initial === 'review' ? 'review' : 'all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'record' | 'amount' | 'unallocated'>('record');
  const ledger = data.ledger;
  const lookup = new Map(data.records.bank_transactions.map((record) => [record.txn_id, record]));
  const needle = query.trim().toLowerCase();
  const transactionCount = (fullyMatched: boolean) => ledger.transactions.filter(({ remaining_paise }) => fullyMatched === (remaining_paise === 0)).length;
  const counts = { all: ledger.transactions.length, matched: transactionCount(true), unmatched: transactionCount(false), allocations: ledger.allocations.length, review: ledger.matches.filter(({ state }) => state === 'PENDING_REVIEW').length };
  const transactions = ledger.transactions.filter((balance) => {
    const record = lookup.get(balance.record_id);
    return (scope === 'all' || (scope === 'matched' ? balance.remaining_paise === 0 : balance.remaining_paise > 0)) &&
      [balance.record_id, record?.utr, record?.narration].some((value) => value?.toLowerCase().includes(needle));
  });
  transactions.sort((a, b) => {
    if (sort === 'amount') return b.original_paise - a.original_paise;
    if (sort === 'unallocated') return b.remaining_paise - a.remaining_paise;
    return a.record_id.localeCompare(b.record_id);
  });
  const allocations = ledger.allocations.filter(({ invoice_id, txn_id }) => [invoice_id, txn_id].some((value) => value.toLowerCase().includes(needle)));

  allocations.sort((a, b) => sort === 'amount' ? b.amount_paise - a.amount_paise : a.txn_id.localeCompare(b.txn_id) || a.invoice_id.localeCompare(b.invoice_id));

  return (
    <section className="dashboard-panel ledger-panel" aria-label="Allocation ledger">
      <div className="ledger-tabbar allocation-tabs" aria-label="Allocation ledger views">
        {scopes.map(({ key, label }) => <button key={key} type="button" aria-pressed={scope === key} onClick={() => { setScope(key); setQuery(''); setSort('record'); }}>{label}<span>{counts[key]}</span></button>)}
      </div>
      {scope === 'review' ? <AllocationCandidates candidates={ledger.matches} documents={documents} revision={ledger.revision} onReview={onReview} onReload={onReload} /> : (
        <>
          <div className="enterprise-controls">
            <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search allocation ledger</span>
              <input type="search" placeholder={scope === 'allocations' ? 'Search transaction or invoice ID' : 'Search transaction, UTR or narration'} value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <select aria-label="Sort allocation ledger" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
              <option value="record">By record ID</option>
              <option value="amount">{scope === 'allocations' ? 'Largest allocation' : 'Largest credit'}</option>
              {scope !== 'allocations' && <option value="unallocated">Most unallocated</option>}
            </select>
            <span className="results-count" role="status">{scope === 'allocations' ? allocations.length : transactions.length} records</span>
          </div>
          {scope === 'allocations' ? (
            allocations.length > 0 ? <div className="workspace-table-scroll" tabIndex={0} aria-label="Confirmed allocations table" role="region" data-lenis-prevent>
              <table className="workspace-table allocation-table">
                <thead><tr><th scope="col">Transaction ID</th><th scope="col">Invoice ID</th><th scope="col" className="amount-col">Confirmed cash</th></tr></thead>
                <tbody>{allocations.map(({ invoice_id, txn_id, amount_paise }) => <tr key={`${invoice_id}:${txn_id}`}><td>{txn_id}</td><td>{invoice_id}</td><td className="amount-col">{paiseToINR(amount_paise)}</td></tr>)}</tbody>
              </table>
            </div> : <p className="table-note">No confirmed allocations match this search.</p>
          ) : (
            transactions.length > 0 ? <>
              <div className="workspace-table-scroll allocation-primary-table" tabIndex={0} aria-label="Bank transaction balances table" role="region" data-lenis-prevent>
              <table className="workspace-table allocation-table">
                <thead><tr><th scope="col">Transaction</th><th scope="col">Bank reference</th><th scope="col" className="amount-col">Received</th><th scope="col" className="amount-col">Allocated</th><th scope="col" className="amount-col">Unallocated</th></tr></thead>
                <tbody>{transactions.map((balance) => {
                  const record = lookup.get(balance.record_id);
                  return <tr key={balance.record_id}>
                    <td><strong>{balance.record_id}</strong><small>{formatDate(record?.txn_date)}</small></td>
                    <td><span>{record?.utr ?? '—'}</span>{record?.narration && <small>{record.narration}</small>}</td>
                    <td className="amount-col">{paiseToINR(balance.original_paise)}</td><td className="amount-col">{paiseToINR(balance.cash_allocated_paise)}</td><td className="amount-col">{paiseToINR(balance.remaining_paise)}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
              <ul className="allocation-mobile-items" aria-label="Bank transaction balances">
                {transactions.map((balance) => {
                  const record = lookup.get(balance.record_id);
                  return <li key={balance.record_id}>
                    <strong>{balance.record_id}</strong>
                    <p>{record?.utr ?? 'No bank reference'} · {formatDate(record?.txn_date)}</p>
                    <dl>
                      <div><dt>Received</dt><dd>{paiseToINR(balance.original_paise)}</dd></div>
                      <div><dt>Allocated</dt><dd>{paiseToINR(balance.cash_allocated_paise)}</dd></div>
                      <div><dt>Unallocated</dt><dd>{paiseToINR(balance.remaining_paise)}</dd></div>
                    </dl>
                  </li>;
                })}
              </ul>
            </> : <p className="table-note">No transactions match this view.</p>
          )}
        </>
      )}
    </section>
  );
}

export function AllocationInvoices({ data, documents }: { data: AllocationData; documents: DocumentRecord[] }) {
  const [query, setQuery] = useState('');
  const [outstanding, setOutstanding] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const evidencePanel = useRef<HTMLDivElement>(null);
  function showEvidence(id: string) {
    if (selected === id) {
      setSelected(null);
    } else {
      setSelected(id);
      requestAnimationFrame(() => evidencePanel.current?.focus());
    }
  }
  const lookup = new Map(data.records.invoices.map((invoice) => [invoice.invoice_id, invoice]));
  const needle = query.trim().toLowerCase();
  const visible = data.ledger.invoices.filter((balance) =>
    (!outstanding || balance.remaining_paise > 0) &&
    [balance.record_id, lookup.get(balance.record_id)?.buyer_name].some((value) => value?.toLowerCase().includes(needle)),
  );
  const selectedInvoice = selected ? lookup.get(selected) : undefined;
  const source = documents.find(({ id }) => id === selectedInvoice?.document_id);
  const selectedBalance = selected ? data.ledger.invoices.find(({ record_id }) => record_id === selected) : null;

  return (
    <>
      <section className="dashboard-panel list-panel">
        <header className="panel-heading"><div><h2>Invoice register</h2><p>Parsed invoices with confirmed allocations and outstanding balances.</p></div></header>
        <div className="enterprise-controls">
          <label className="workspace-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search invoices</span><input type="search" placeholder="Search invoice ID or buyer" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label className="checkbox-label"><input type="checkbox" checked={outstanding} onChange={(event) => setOutstanding(event.target.checked)} /> Outstanding only</label>
          <span className="results-count" role="status">{visible.length} of {data.ledger.invoices.length} invoices</span>
        </div>
        {visible.length > 0 ? (
          <>
          <div className="workspace-table-scroll allocation-primary-table" tabIndex={0} aria-label="Confirmed invoice balances table" role="region" data-lenis-prevent>
            <table className="workspace-table allocation-table">
              <thead><tr><th scope="col">Invoice</th><th scope="col">Buyer</th><th scope="col" className="amount-col">Gross</th><th scope="col" className="amount-col">Cash allocated</th><th scope="col" className="amount-col">Open balance</th></tr></thead>
              <tbody>{visible.map((balance) => {
                const record = lookup.get(balance.record_id);
                return <tr key={balance.record_id}>
                  <td><button className="table-action" type="button" aria-expanded={selected === balance.record_id} onClick={() => showEvidence(balance.record_id)}>{balance.record_id}</button><small>Due {formatDate(record?.due_date)}</small></td>
                  <td>{record?.buyer_name ?? '—'}</td><td className="amount-col">{paiseToINR(balance.original_paise)}</td><td className="amount-col">{paiseToINR(balance.cash_allocated_paise)}</td><td className="amount-col">{paiseToINR(balance.remaining_paise)}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <ul className="allocation-mobile-items" aria-label="Invoice balances">
            {visible.map((balance) => {
              const record = lookup.get(balance.record_id);
              return <li key={balance.record_id}>
                <button className="table-action" type="button" aria-expanded={selected === balance.record_id} onClick={() => showEvidence(balance.record_id)}>{balance.record_id}</button>
                <p>{record?.buyer_name ?? 'Unknown buyer'} · Due {formatDate(record?.due_date)}</p>
                <dl>
                  <div><dt>Gross</dt><dd>{paiseToINR(balance.original_paise)}</dd></div>
                  <div><dt>Cash allocated</dt><dd>{paiseToINR(balance.cash_allocated_paise)}</dd></div>
                  <div><dt>Open balance</dt><dd>{paiseToINR(balance.remaining_paise)}</dd></div>
                </dl>
              </li>;
            })}
          </ul>
          </>
        ) : <p className="table-note">No invoices match these filters.</p>}
        {selectedBalance && (
          <div className="invoice-evidence" role="region" tabIndex={-1} ref={evidencePanel} aria-label={`Invoice ${selectedBalance.record_id} details`}>
            <h3>{selectedBalance.record_id}</h3>
            <p>Approved noncash adjustments: <strong>{paiseToINR(selectedBalance.adjustment_paise)}</strong></p>
            {source && <p>Source file: <strong>{source.original_name}</strong></p>}
            <a className="text-action" href={`#follow-ups?record=${encodeURIComponent(selectedBalance.record_id)}`}>Find follow-up record <ArrowRight size={15} /></a>
          </div>
        )}
      </section>
      <SourceDocuments title="Invoice source files" documents={documents.filter(({ doc_type }) => doc_type === 'INVOICE_FILE')} />
    </>
  );
}

export function AllocationOverview({ ledger }: { ledger: AllocationLedger }) {
  const totals = ledgerTotals(ledger);
  const cards = [
    { label: 'Total invoiced', value: totals.invoiced, Icon: FileText, color: 'green' },
    { label: 'Bank credits', value: totals.received, Icon: Landmark, color: 'blue' },
    { label: 'Confirmed cash', value: totals.confirmed, Icon: BadgeCheck, color: 'green' },
    { label: 'Open invoice balance', value: totals.open, Icon: Wallet, color: 'amber' },
  ];
  const pending = ledger.matches.filter(({ state }) => state === 'PENDING_REVIEW').length;
  return (
    <>
      <dl className="metric-grid" aria-label="Allocation ledger totals">
        {cards.map(({ label, value, Icon, color }) => (
          <div key={label} className="dashboard-panel metric-card"><dt><span className="metric-icon" data-tone={color}><Icon size={17} aria-hidden="true" /></span>{label}</dt><dd className="metric-value">{paiseToINR(value)}</dd></div>
        ))}
      </dl>
      <div className="breakdown-grid">
        <section className="dashboard-panel analytics-panel">
          <div className="section-heading"><h2>Cash allocation</h2><p>Allocation is based on the confirmed settlement ledger.</p></div>
          <dl className="review-list">
            <div><dt>Confirmed allocations</dt><dd>{ledger.allocations.length}</dd></div>
            <div><dt>Unallocated bank credits</dt><dd>{paiseToINR(totals.unallocated)}</dd></div>
          </dl>
          <a className="text-action" href="#reconciliation">Open allocation ledger <ArrowRight size={15} /></a>
        </section>
        <section className="dashboard-panel analytics-panel">
          <div className="section-heading"><h2>Review queue</h2><p>Pending candidates don’t contribute to confirmed cash.</p></div>
          <dl className="review-list">
            <div><dt>Pending candidates</dt><dd>{pending}</dd></div>
            <div><dt>Investigation findings</dt><dd>{ledger.discrepancies.length}</dd></div>
          </dl>
          <a className="text-action" href="#reconciliation?scope=review">Review candidates <ArrowRight size={15} /></a>
        </section>
      </div>
    </>
  );
}
