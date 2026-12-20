import { ArrowRight } from 'lucide-react';
import { ledgerTotals, paiseToINR } from '../lib/allocation';
import { formatINR } from '../lib/format';
import type { AllocationLedger } from '../types/allocation';
import type { ReconciliationSummary } from '../types/contract';

interface ReportAnalyticsProps {
  positionDescription: string;
  amounts: { label: string; value: number; tone: 'invoiced' | 'received' | 'risk' }[];
  formatAmount: (value: number) => string;
  performance: {
    title: string;
    share: number | null;
    shareLabel: string;
    emptyLabel: string;
    totals: { label: string; value: string | number }[];
  };
}

function ReportAnalytics({ positionDescription, amounts, formatAmount, performance }: ReportAnalyticsProps) {
  const scale = Math.max(1, ...amounts.map(({ value }) => Math.abs(value)));

  return (
    <section className="dashboard-panel workspace-workbench" aria-labelledby="run-analytics-title">
      <header className="panel-heading">
        <div><h2 id="run-analytics-title">Run analytics</h2><p>{positionDescription}</p></div>
      </header>
      <div className="workspace-split reports-split">
        <section className="reports-position" aria-labelledby="payment-position-title">
          <h3 id="payment-position-title">Payment position</h3>
          <dl className="reports-amounts">
            {amounts.map(({ label, value, tone }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {formatAmount(value)}
                  <span className="reports-amount-track" aria-hidden="true">
                    <span data-tone={tone} style={{ width: `${Math.abs(value) / scale * 100}%` }} />
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="workspace-inline-evidence" aria-labelledby="run-performance-title">
          <div className="workspace-evidence-body">
            <h3 className="reports-performance-title" id="run-performance-title">{performance.title}</h3>
            {performance.share === null ? <p className="metric-note reports-performance-empty">{performance.emptyLabel}</p> : (
              <div className="reports-performance-share">
                <p><strong>{performance.share}%</strong> {performance.shareLabel}</p>
                <div className="workspace-summary-meter" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, Math.max(0, performance.share))}%` }} />
                </div>
              </div>
            )}
            <dl className="review-list">
              {performance.totals.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <a className="text-action" href="#reconciliation">Open reconciliation ledger <ArrowRight size={15} aria-hidden="true" /></a>
          </div>
        </section>
      </div>
    </section>
  );
}

export function RunAnalytics({ summary }: { summary: ReconciliationSummary }) {
  const records = summary.auto_matched_count + summary.exception_count;

  return (
    <ReportAnalytics
      positionDescription="Amounts reported by the active run."
      amounts={[
        { label: 'Invoiced', value: summary.total_invoiced, tone: 'invoiced' },
        { label: 'Received', value: summary.total_received, tone: 'received' },
        { label: 'At risk', value: summary.amount_at_risk, tone: 'risk' },
      ]}
      formatAmount={formatINR}
      performance={{
        title: 'Match performance',
        share: records ? Math.round(100 * summary.auto_matched_count / records) : null,
        shareLabel: 'of run records auto-matched',
        emptyLabel: 'No records to measure match performance.',
        totals: [
          { label: 'Auto-matched', value: summary.auto_matched_count },
          { label: 'Exceptions reported', value: summary.exception_count },
        ],
      }}
    />
  );
}

export function LedgerAnalytics({ ledger }: { ledger: AllocationLedger }) {
  const totals = ledgerTotals(ledger);

  return (
    <ReportAnalytics
      positionDescription="Confirmed cash and outstanding invoice balances for the active run."
      amounts={[
        { label: 'Total invoiced', value: totals.invoiced, tone: 'invoiced' },
        { label: 'Cash allocated', value: totals.confirmed, tone: 'received' },
        { label: 'Open invoice balance', value: totals.open, tone: 'risk' },
      ]}
      formatAmount={paiseToINR}
      performance={{
        title: 'Bank credit allocation',
        share: totals.received > 0 ? Math.round(totals.confirmed / totals.received * 100) : null,
        shareLabel: 'of bank credits allocated',
        emptyLabel: 'No bank credits to allocate.',
        totals: [
          { label: 'Bank credits', value: paiseToINR(totals.received) },
          { label: 'Unallocated bank credits', value: paiseToINR(totals.unallocated) },
        ],
      }}
    />
  );
}
