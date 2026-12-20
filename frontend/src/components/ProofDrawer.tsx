import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Landmark,
  Receipt,
  X,
} from 'lucide-react';
import { ReconciliationResult, ReconciliationResultV2 } from '../types/contract';
import { formatConfidence, formatDate, formatINR, isMsmeOverdue } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';
import { FollowUpGenerator } from './FollowUpGenerator';
import { ReviewControls } from './ReviewControls';

interface ProofDrawerProps {
  record: ReconciliationResult | ReconciliationResultV2 | null;
  onClose: () => void;
  onReviewUpdated?: (updated: ReconciliationResultV2) => void;
  onDraftSaved?: () => void;
}

export function ProofDrawer({
  record,
  onClose,
  onReviewUpdated,
  onDraftSaved,
}: ProofDrawerProps) {
  const [copiedUtr, setCopiedUtr] = useState(false);

  useEffect(() => {
    setCopiedUtr(false);
  }, [record?.result_id]);

  useEffect(() => {
    if (!record) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [record, onClose]);

  if (!record) return null;

  const meta = getStatusMeta(record.status);
  const msmeAlert = isMsmeOverdue(record.days_overdue);
  const hasVariance = Math.abs(record.variance_amount) > 0.01;

  const handleCopyUtr = async () => {
    if (!record.utr) return;
    try {
      await navigator.clipboard.writeText(record.utr);
      setCopiedUtr(true);
      window.setTimeout(() => setCopiedUtr(false), 1600);
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-labelledby="proof-drawer-title"
    >
      <div
        className="animate-backdrop-in fixed inset-0 bg-slate-900/25 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="animate-drawer-in relative z-10 flex h-full w-full max-w-[560px] flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Drawer header */}
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                {meta.label}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                {formatConfidence(record.confidence)} confidence
              </span>
              {msmeAlert ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                  <AlertCircle className="h-3 w-3" />
                  45d+ MSME Alert
                </span>
              ) : null}
            </div>
            <h2
              id="proof-drawer-title"
              className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-900"
            >
              {record.buyer_name || 'Unknown Counterparty'}
            </h2>
            <p className="mt-0.5 break-all font-mono text-xs text-slate-500">
              {record.gstin || 'No GSTIN provided'} · ID: {record.result_id}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-dialog-focus
            aria-label="Close proof drawer"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* Scrollable proof content */}
        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
          {/* Amount summary strip */}
          <div className="grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Expected
              </p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-900 tabular-nums">
                {formatINR(record.amount_expected)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Received
              </p>
              <p className="mt-1 font-mono text-[15px] font-semibold text-slate-900 tabular-nums">
                {formatINR(record.amount_received)}
              </p>
            </div>
            <div
              className={`rounded-lg border p-3 ${
                !hasVariance
                  ? 'border-emerald-200 bg-emerald-50/70'
                  : record.status === 'LIKELY_TDS'
                    ? 'border-sky-200 bg-sky-50/70'
                    : record.variance_amount > 0
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-amber-200 bg-amber-50/70'
              }`}
            >
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Variance
              </p>
              <p
                className={`mt-1 font-mono text-[15px] font-semibold tabular-nums ${
                  !hasVariance
                    ? 'text-emerald-700'
                    : record.status === 'LIKELY_TDS'
                      ? 'text-sky-700'
                      : record.variance_amount > 0
                        ? 'text-rose-700'
                        : 'text-amber-800'
                }`}
              >
                {hasVariance ? formatINR(record.variance_amount) : '₹0'}
              </p>
            </div>
          </div>

          {/* Plain-English explanation */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-slate-500" />
              Discrepancy explanation
            </h3>
            <p className="mt-1 text-xs font-medium text-teal-800">{record.reason_short}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{record.explanation}</p>
          </div>

          {/* Line-by-line Math Breakdown */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Receipt className="h-4 w-4 text-slate-500" />
                Math Breakdown
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                Deterministic proof
              </span>
            </div>

            {record.math_breakdown.length > 0 ? (
              <table className="w-full border-collapse text-sm">
                <tbody className="divide-y divide-slate-100">
                  {record.math_breakdown.map((step, index) => {
                    const isLast = index === record.math_breakdown.length - 1;
                    return (
                      <tr
                        key={`${step.label}-${index}`}
                        className={isLast ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'}
                      >
                        <td className="px-4 py-2.5 text-[13px]">{step.label}</td>
                        <td
                          className={`whitespace-nowrap px-4 py-2.5 text-right font-mono text-[13px] tabular-nums ${
                            step.amount < 0
                              ? 'text-rose-700'
                              : isLast
                                ? 'text-slate-900'
                                : 'text-slate-800'
                          }`}
                        >
                          {formatINR(step.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="px-4 py-3 text-xs text-slate-500">
                No line-item math breakdown provided for this entry.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/40 px-4 py-2 text-[11px] text-slate-500 tabular-nums">
              <span>Taxable: {formatINR(record.taxable_amount)}</span>
              <span>GST: {formatINR(record.gst_amount)}</span>
              <span>Overdue: {record.days_overdue} days</span>
            </div>
          </div>

          {/* Bank & Invoice Evidence */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Landmark className="h-4 w-4 text-slate-500" />
              Bank &amp; Invoice Evidence
            </h3>
            <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Invoice ID(s)
                </dt>
                <dd className="mt-1 flex flex-wrap gap-1">
                  {record.invoice_ids.length > 0 ? (
                    record.invoice_ids.map((id) => (
                      <span
                        key={id}
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-800"
                      >
                        {id}
                      </span>
                    ))
                  ) : (
                    <span className="italic text-slate-400">None linked</span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Transaction Date
                </dt>
                <dd className="mt-1 font-medium text-slate-800 tabular-nums">
                  {formatDate(record.txn_date)}
                </dd>
              </div>

              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  UTR Reference
                </dt>
                <dd className="mt-1 flex items-center gap-1.5">
                  {record.utr ? (
                    <>
                      <span className="break-all font-mono text-[12px] font-medium text-slate-900">
                        {record.utr}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUtr}
                        aria-label="Copy UTR"
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        {copiedUtr ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </>
                  ) : (
                    <span className="italic text-slate-400">No bank credit yet</span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Transaction ID
                </dt>
                <dd className="mt-1 font-mono text-[12px] text-slate-700">
                  {record.txn_id || '—'}
                </dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Bank Narration
                </dt>
                <dd className="mt-1 rounded-md border border-slate-100 bg-slate-50 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-700">
                  {record.narration || 'No narration available.'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Human Review Controls (when persisted v2 record) */}
          {'db_id' in record && record.db_id && onReviewUpdated ? (
            <ReviewControls record={record} onUpdated={onReviewUpdated} />
          ) : null}

          {/* Follow-Up Generator */}
          <FollowUpGenerator record={record} onDraftSaved={onDraftSaved} />
        </div>
      </aside>
    </div>
  );
}
