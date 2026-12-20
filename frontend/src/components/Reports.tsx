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
