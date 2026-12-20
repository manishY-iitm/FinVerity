import { ArrowRight } from 'lucide-react';
import { formatDate, formatINR } from '../lib/format';
import type { AuditEvent, RunSummary } from '../types/contract';

export function RunInsights({ runs, events }: { runs: RunSummary[]; events: AuditEvent[] }) {
  const comparison = [...runs]
    .sort((a, b) => b.as_of_date.localeCompare(a.as_of_date) || b.created_at.localeCompare(a.created_at))
    .slice(0, 6).reverse();
  const scale = Math.max(1, ...comparison.map(({ summary }) => Math.max(summary.total_invoiced, summary.total_received)));
  return (
    <div className="run-insights">
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Payment by run</h2><p>Invoiced and received amounts per run. Runs can cover overlapping dates.</p></div>
        {!comparison.length ? <p className="insight-empty">No saved runs in the selected date range.</p> : (
          <div className="run-comparison" aria-label="Invoiced and received amounts by run">
            <div className="comparison-key"><span>Invoiced</span><span>Received</span></div>
            <ul>
              {comparison.map(({ run_id, as_of_date, label, summary }) => (
                <li key={run_id}>
                  <div><strong title={label}>{label}</strong><time dateTime={as_of_date}>{formatDate(as_of_date)}</time></div>
                  <div className="comparison-bars">
                    <div><i style={{width: `${Math.max(0, summary.total_invoiced) * 100 / scale}%`}} /><span aria-label={`Invoiced ${formatINR(summary.total_invoiced)}`}>{formatINR(summary.total_invoiced)}</span></div>
                    <div><i style={{width: `${Math.max(0, summary.total_received) * 100 / scale}%`}} /><span aria-label={`Received ${formatINR(summary.total_received)}`}>{formatINR(summary.total_received)}</span></div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section className="dashboard-panel analytics-panel">
        <div className="section-heading"><h2>Recent activity</h2><p>Events recorded for the active run.</p></div>
        {!events.length && <p className="insight-empty">No activity to show for this run.</p>}
        <ul className="activity-list">
          {[...events].sort((a, b) => b.id - a.id).slice(0, 5).map((event) => (
            <li key={event.id}><span>{event.action.toLowerCase().replace(/_/g, ' ')}</span><time dateTime={event.created_at}>{formatDate(event.created_at)}</time></li>
          ))}
        </ul>
        <a className="text-action" href="#audit">Open activity history <ArrowRight size={15} /></a>
      </section>
    </div>
  );
}
