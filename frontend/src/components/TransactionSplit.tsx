import { ArrowRight, Landmark } from 'lucide-react';
import { useRef, useState } from 'react';
import { paiseToINR } from '../lib/allocation';
import { formatDate } from '../lib/format';
import type { Balance, ParsedRecords, PaymentAllocation } from '../types/allocation';
import { revealWorkspaceDetail, WorkspaceRecord } from './WorkspaceSplit';

function transactionStatus(balance: Balance) {
  if (balance.remaining_paise === 0) return 'Fully allocated';
  return balance.cash_allocated_paise > 0 ? 'Partially allocated' : 'Unallocated';
}

export function TransactionSplit({ transactions, bank, allocations }: {
  transactions: Balance[];
  bank: Map<string, ParsedRecords['bank_transactions'][number]>;
  allocations: PaymentAllocation[];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const active = transactions.find(({ record_id }) => record_id === selected) ?? transactions[0];
  if (!active) return null;
  const record = bank.get(active.record_id);
  const linked = allocations.filter(({ txn_id }) => txn_id === active.record_id);

  return (
    <div className="workspace-split">
      <div className="workspace-records" data-lenis-prevent>
        <h3>Bank transactions <span>{transactions.length}</span></h3>
        <ul>{transactions.map((balance) => {
          const source = bank.get(balance.record_id);
          return <li key={balance.record_id}>
            <WorkspaceRecord active={balance === active} controls="transaction-detail" icon={<Landmark size={15} />}
              title={balance.record_id} subtitle={source?.utr ?? 'No bank reference'}
              value={paiseToINR(balance.original_paise)} status={transactionStatus(balance)}
              onSelect={() => { setSelected(balance.record_id); revealWorkspaceDetail(panel.current); }} />
          </li>;
        })}</ul>
      </div>
      <section className="workspace-inline-evidence" id="transaction-detail" aria-labelledby="transaction-detail-title" tabIndex={-1} ref={panel}>
        <header className="workspace-evidence-header">
          <div><p>Bank transaction</p><h2 id="transaction-detail-title">{active.record_id}</h2><span>{transactionStatus(active)}</span></div>
          <div><p>Transaction date</p><strong>{formatDate(record?.txn_date)}</strong></div>
        </header>
        <dl className="workspace-evidence-totals">
          <div><dt>Received</dt><dd>{paiseToINR(active.original_paise)}</dd></div>
          <div><dt>Allocated</dt><dd>{paiseToINR(active.cash_allocated_paise)}</dd></div>
          <div><dt>Unallocated</dt><dd>{paiseToINR(active.remaining_paise)}</dd></div>
        </dl>
        <div className="comparison-detail">
          <section><h3>Bank evidence</h3><dl>
            <div><dt>Bank reference</dt><dd>{record?.utr ?? '—'}</dd></div>
            {record?.narration && <div><dt>Narration</dt><dd>{record.narration}</dd></div>}
          </dl></section>
          <section><h3>Confirmed allocations</h3>
            {linked.length > 0 ? (
              <ul className="evidence-list">{linked.map(({ invoice_id, amount_paise }) => (
                <li key={invoice_id}><a className="text-action" href={`#invoices?invoice=${encodeURIComponent(invoice_id)}`}>{invoice_id} <ArrowRight size={13} /></a><span>{paiseToINR(amount_paise)}</span></li>
              ))}</ul>
            ) : <p className="metric-note">This transaction has no confirmed allocations.</p>}
          </section>
        </div>
      </section>
    </div>
  );
}
