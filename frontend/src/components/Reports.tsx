import { ledgerTotals, paiseToINR } from '../lib/allocation';
import type { AllocationLedger } from '../types/allocation';
import { formatINR } from '../lib/format';
import type { ReconciliationSummary } from '../types/contract';

export function RunAnalytics({ summary }: { summary: ReconciliationSummary }) {
  const cash = [
    { label: 'Invoiced', value: summary.total_invoiced, tone: 'invoiced' },
    { label: 'Received', value: summary.total_received, tone: 'received' },
    { label: 'At risk', value: summary.amount_at_risk, tone: 'risk' },
  ];
  const scale = Math.max(1, ...cash.map(({ value }) => Math.abs(value)));
  const records = summary.auto_matched_count + summary.exception_count;
  const rate = records ? Math.round(100 * summary.auto_matched_count / records) : 0;

  return (
    <div className="breakdown-grid">
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Payment position</h2><p>Amounts reported by the active run.</p></div>
        <dl className="cash-bars">
          {cash.map(({ label, value, tone }) => (
            <div key={label}>
              <dt>{label}</dt><dd>{formatINR(value)}</dd>
              <span aria-hidden="true"><i data-tone={tone} style={{ width: `${Math.abs(value) / scale * 100}%` }} /></span>
            </div>
          ))}
        </dl>
      </section>
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Match performance</h2><p>Automated results and exceptions.</p></div>
        <p className="analytics-number">{records ? `${rate}%` : '—'}</p>
        <p className="metric-note">Auto-matched share of run records</p>
        <dl className="review-list">
          <div><dt>Auto-matched</dt><dd>{summary.auto_matched_count}</dd></div>
          <div><dt>Exceptions reported</dt><dd>{summary.exception_count}</dd></div>
        </dl>
      </section>
    </div>
  );
}


export function LedgerAnalytics({ ledger }: { ledger: AllocationLedger }) {
  const totals = ledgerTotals(ledger);
  const values = [
    { label: 'Total invoices', amount: totals.invoiced, tone: 'invoiced' },
    { label: 'Cash allocated', amount: totals.confirmed, tone: 'received' },
    { label: 'Open invoice balance', amount: totals.open, tone: 'risk' },
  ];
  const scale = Math.max(1, ...values.map(({ amount }) => amount));
  const allocatedShare = totals.received > 0 ? Math.round(totals.confirmed / totals.received * 100) : null;
  return (
    <div className="breakdown-grid">
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Payment position</h2><p>Confirmed cash and outstanding invoice balances.</p></div>
        <dl className="cash-bars">{values.map(({ label, amount, tone }) => (
          <div key={label}><dt>{label}</dt><dd>{paiseToINR(amount)}</dd><span aria-hidden="true"><i data-tone={tone} style={{ width: `${amount / scale * 100}%` }} /></span></div>
        ))}</dl>
      </section>
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Bank credit allocation</h2><p>Cash confirmed against the active run.</p></div>
        <p className="analytics-number">{allocatedShare === null ? '—' : `${allocatedShare}%`}</p>
        <p className="metric-note">Share of bank credits allocated</p>
        <dl className="review-list">
          <div><dt>Bank credits</dt><dd>{paiseToINR(totals.received)}</dd></div>
          <div><dt>Unallocated bank credits</dt><dd>{paiseToINR(totals.unallocated)}</dd></div>
        </dl>
      </section>
    </div>
  );
}
