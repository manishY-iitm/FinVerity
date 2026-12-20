import { useState } from 'react';
import { ArrowRight, BadgeCheck, FileText, Landmark, Search, Wallet } from 'lucide-react';
import { allocationOverview } from '../lib/overview';
import { discrepancyDetails, ledgerTotals, paiseToINR } from '../lib/allocation';
import { formatDate } from '../lib/format';
import type { AllocationData } from '../lib/useAllocationLedger';
import type { AllocationLedger, CandidateReview } from '../types/allocation';
import type { DocumentRecord } from '../types/contract';
import { AllocationCandidates } from './AllocationCandidates';

const scopes = [
  { key: 'all', label: 'Bank transactions' },
  { key: 'matched', label: 'Matched' },
  { key: 'unmatched', label: 'Unmatched' },
  { key: 'allocations', label: 'Confirmed allocations' },
  { key: 'review', label: 'Review candidates' },
] as const;

export function AllocationWorkspace({ data, documents, initial, initialQuery, onReview, onReload }: {
  data: AllocationData;
  documents: DocumentRecord[];
  initial?: string | null;
  initialQuery?: string | null;
  onReview: (id: string, payload: CandidateReview) => Promise<void>;
  onReload: () => void;
}) {
  const [scope, setScope] = useState<typeof scopes[number]['key']>(initial === 'review' ? 'review' : 'all');
  const [query, setQuery] = useState(initialQuery ?? '');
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

export function AllocationOverview({ ledger }: { ledger: AllocationLedger }) {
  const totals = ledgerTotals(ledger);
  const operational = allocationOverview(ledger);
  const cashShare = totals.received ? Math.round(totals.confirmed * 100 / totals.received) : 0;
  const priorities = [...ledger.discrepancies].filter(({ code }) =>
    ['PARTIAL_PAYMENT', 'MISSING_INVOICE', 'OVERDUE_INVOICE', 'DUPLICATE_TRANSACTION', 'AMBIGUOUS_MATCH'].includes(code)
  ).sort((a, b) => b.amount_paise - a.amount_paise).slice(0, 3);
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
          {totals.received > 0 && <div className="allocation-proportion">
            <p><strong>{cashShare}%</strong> of bank credits allocated</p>
            <div role="meter" aria-label="Share of bank credits allocated" aria-valuenow={cashShare} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${cashShare}%` }} /></div>
          </div>}
          <dl className="review-list">
            <div><dt>Confirmed allocations</dt><dd>{ledger.allocations.length}</dd></div>
            <div><dt>Unallocated bank credits</dt><dd>{paiseToINR(totals.unallocated)}</dd></div>
            <div><dt>Fully matched transactions</dt><dd>{operational.matchRate === null ? '—' : `${operational.matchRate}%`}</dd></div>
          </dl>
          <a className="text-action" href="#reconciliation">Open allocation ledger <ArrowRight size={15} /></a>
        </section>
        <section className="dashboard-panel analytics-panel">
          <div className="section-heading"><h2>Review queue</h2><p>Pending candidates don’t contribute to confirmed cash.</p></div>
          <dl className="review-list">
            <div><dt>Pending candidates</dt><dd>{pending}</dd></div>
            <div><dt>Transactions with unallocated cash</dt><dd>{operational.unmatched}</dd></div>
            <div><dt>Recorded short payments</dt><dd>{paiseToINR(operational.shortPayment)}</dd></div>
          </dl>
          {priorities.length > 0 && <ul className="priority-list" aria-label="Priority discrepancies">{priorities.map((item) => (
            <li key={`${item.record_id}:${item.code}`}>
              <a href={`#exceptions?record=${encodeURIComponent(item.record_id)}`}><span>{discrepancyDetails[item.code].label}<small>{item.record_id}</small></span><strong>{paiseToINR(item.amount_paise)}</strong></a>
            </li>
          ))}</ul>}
          <a className="text-action" href="#reconciliation?scope=review">Review candidates <ArrowRight size={15} /></a>
        </section>
      </div>
    </>
  );
}