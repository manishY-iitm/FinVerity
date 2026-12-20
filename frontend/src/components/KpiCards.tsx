import { AlertTriangle, CheckCircle2, Clock, IndianRupee } from 'lucide-react';
import { ReconciliationSummary } from '../types/contract';
import { formatINR } from '../lib/format';

interface KpiCardsProps {
  summary: ReconciliationSummary;
  totalRows: number;
  msmeAlertCount: number;
}

export function KpiCards({ summary, totalRows, msmeAlertCount }: KpiCardsProps) {
  const collectionPct =
    summary.total_invoiced > 0
      ? Math.round((summary.total_received / summary.total_invoiced) * 100)
      : 0;

  const autoMatchedPct =
    totalRows > 0 ? Math.round((summary.auto_matched_count / totalRows) * 100) : 0;

  const unpaidAndMissing = summary.unpaid_count + summary.missing_invoice_count;

  const cards = [
    {
      label: 'Total Invoiced',
      value: formatINR(summary.total_invoiced),
      subtext: `${formatINR(summary.total_received)} received (${collectionPct}%)`,
      icon: IndianRupee,
      iconWrap: 'bg-slate-100 text-slate-700',
      valueClass: 'text-slate-900',
      accent: 'bg-slate-900',
    },
    {
      label: 'Auto-Matched',
      value: String(summary.auto_matched_count),
      badge: `${autoMatchedPct}%`,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
      subtext: `${summary.status_breakdown.MATCHED} exact · ${summary.status_breakdown.LUMP_SUM_MATCHED} lump-sum · ${summary.status_breakdown.LIKELY_TDS} TDS`,
      icon: CheckCircle2,
      iconWrap: 'bg-emerald-50 text-emerald-600',
      valueClass: 'text-slate-900',
      accent: 'bg-emerald-500',
    },
    {
      label: 'Amount at Risk',
      value: formatINR(summary.amount_at_risk),
      badge: summary.exception_count > 0 ? `${summary.exception_count} exceptions` : undefined,
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
      subtext:
        msmeAlertCount > 0
          ? `${msmeAlertCount} record${msmeAlertCount === 1 ? '' : 's'} past 45-day MSME limit`
          : 'No records past 45-day MSME limit',
      icon: AlertTriangle,
      iconWrap: 'bg-amber-50 text-amber-600',
      valueClass: summary.amount_at_risk > 0 ? 'text-rose-700' : 'text-slate-900',
      accent: 'bg-amber-500',
    },
    {
      label: 'Unpaid / Missing',
      value: String(unpaidAndMissing),
      subtext: `${summary.unpaid_count} unpaid overdue · ${summary.missing_invoice_count} missing invoice`,
      icon: Clock,
      iconWrap: 'bg-rose-50 text-rose-600',
      valueClass: unpaidAndMissing > 0 ? 'text-slate-900' : 'text-emerald-700',
      accent: 'bg-rose-500',
    },
  ];

  return (
    <section
      aria-label="Reconciliation summary metrics"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <article
            key={card.label}
            className="relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300/90"
          >
            <div className={`absolute inset-x-0 top-0 h-0.5 ${card.accent} opacity-80`} />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                  <p className={`tabular-nums text-2xl font-semibold tracking-tight ${card.valueClass}`}>
                    {card.value}
                  </p>
                  {card.badge ? (
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${card.badgeClass}`}
                    >
                      {card.badge}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.iconWrap}`}>
                <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
              </div>
            </div>
            <p className="mt-2.5 truncate text-xs text-slate-500 tabular-nums">{card.subtext}</p>
          </article>
        );
      })}
    </section>
  );
}
