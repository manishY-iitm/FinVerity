import { AlertTriangle, BadgeCheck, FileText, Landmark } from 'lucide-react';
import { ReconciliationSummary } from '../types/contract';
import { formatINR } from '../lib/format';

interface KpiCardsProps {
  summary: ReconciliationSummary;
  totalRows: number;
}

export function KpiCards({ summary, totalRows }: KpiCardsProps) {
  const matchRate = totalRows ? Math.round(summary.auto_matched_count / totalRows * 100) : 0;
  const cards = [
    { label: 'Total invoiced', value: formatINR(summary.total_invoiced), detail: 'Expected from invoices', Icon: FileText, tone: 'violet' },
    { label: 'Total received', value: formatINR(summary.total_received), detail: 'Recorded in bank credits', Icon: Landmark, tone: 'blue' },
    { label: 'Auto-matched', value: String(summary.auto_matched_count), detail: `${matchRate}% of records · ${summary.status_breakdown.LIKELY_TDS} likely TDS`, Icon: BadgeCheck, tone: 'green' },
    { label: 'Amount at risk', value: formatINR(summary.amount_at_risk), detail: `${summary.exception_count} ${summary.exception_count === 1 ? 'record needs' : 'records need'} review`, Icon: AlertTriangle, tone: 'amber' },
  ];

  return (
    <dl className="metric-grid" aria-label="Batch totals">
      {cards.map(({ label, value, detail, Icon, tone }) => (
        <div className="dashboard-panel metric-card" key={label}>
          <span className="metric-icon" data-tone={tone}><Icon size={18} aria-hidden="true" /></span>
          <dt>{label}</dt>
          <dd className="metric-value">{value}</dd>
          <dd className="metric-note">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
