import { ArrowUpRight, TriangleAlert } from 'lucide-react';
import { ALL_STATUSES, ReconciliationStatus, ReconciliationSummary } from '../types/contract';
import { formatINR } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';

interface BreakdownChartProps {
  summary: ReconciliationSummary;
  amountByStatus: Partial<Record<ReconciliationStatus, number>>;
  selectedStatus: ReconciliationStatus | 'ALL';
  onSelectStatus: (status: ReconciliationStatus | 'ALL') => void;
  msmeCount: number;
  onReviewOverdue: () => void;
}

export function BreakdownChart({
  summary, amountByStatus, selectedStatus, onSelectStatus, msmeCount, onReviewOverdue,
}: BreakdownChartProps) {
  const statuses = ALL_STATUSES.map((status) => ({
    ...getStatusMeta(status),
    count: summary.status_breakdown[status] ?? 0,
  }));
  const total = statuses.reduce((count, status) => count + status.count, 0);

  return (
    <div className="breakdown-grid">
      <section className="dashboard-panel breakdown-panel" aria-labelledby="breakdown-heading">
        <div className="section-heading">
          <h2 id="breakdown-heading">Status breakdown</h2>
          <p>Select a status to filter the ledger.</p>
        </div>
        <div className="breakdown-bar" aria-hidden="true">
          {statuses.filter(({ count }) => count > 0).map(({ key, count, chartColor }) => (
            <span key={key} style={{ flexGrow: count, backgroundColor: chartColor }} />
          ))}
        </div>
        {total === 0 && <p className="metric-note">This batch returned no records.</p>}
        <div className="breakdown-legend">
          {statuses.map(({ key, label, count, chartColor }) => (
            <button
              key={key}
              type="button"
              className="legend-button"
              aria-pressed={key === selectedStatus}
              title={`${label} · ${formatINR(amountByStatus[key] ?? 0)} in record value`}
              onClick={() => onSelectStatus(key === selectedStatus ? 'ALL' : key)}
            >
              <span className="legend-dot" style={{ backgroundColor: chartColor }} aria-hidden="true" />
              <span>{label}</span>
              <strong>{count}</strong>
            </button>
          ))}
        </div>
      </section>
      <section className="dashboard-panel review-panel" aria-labelledby="review-heading">
        <div className="section-heading">
          <h2 id="review-heading">Needs attention</h2>
          <p>Exceptions in the active batch.</p>
        </div>
        <dl className="review-list">
          <div><dt>Open or unpaid invoices</dt><dd>{summary.unpaid_count}</dd></div>
          <div><dt>Missing invoices</dt><dd>{summary.missing_invoice_count}</dd></div>
        </dl>
        <button type="button" className="review-button" onClick={onReviewOverdue} disabled={msmeCount === 0}>
          <TriangleAlert size={17} />
          <span>MSME alerts <small>More than 45 days overdue</small></span>
          <strong>{msmeCount}</strong>
          {msmeCount > 0 && <ArrowUpRight size={16} aria-hidden="true" />}
        </button>
      </section>
    </div>
  );
}
