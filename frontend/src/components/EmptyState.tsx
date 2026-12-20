import { AlertTriangle, Calculator, Loader2, RefreshCw, ShieldCheck, Upload } from 'lucide-react';

interface EmptyStateProps {
  healthStatus: 'checking' | 'live' | 'offline';
  onLoadDemo: () => void;
  onOpenUpload: () => void;
  onRefreshHealth: () => void;
  isLoadingDemo: boolean;
  apiBaseUrl: string;
}

export function EmptyState({
  healthStatus,
  onLoadDemo,
  onOpenUpload,
  onRefreshHealth,
  isLoadingDemo,
  apiBaseUrl,
}: EmptyStateProps) {
  return (
    <section className="mx-auto max-w-2xl py-10 sm:py-16">
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
          <ShieldCheck className="h-6 w-6" />
        </div>

        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900">
          Reconcile B2B invoices with mathematical proof
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Load the hackathon demo batch or upload your invoices and bank statement to detect exact
          matches, lump-sum subset settlements, likely TDS deductions, name mismatches, partial
          payments, and 45-day+ MSME overdue risks.
        </p>

        {healthStatus === 'offline' ? (
          <div className="mt-5 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Backend currently offline</p>
                <p className="mt-0.5 text-amber-800">
                  Start FastAPI at <span className="font-mono">{apiBaseUrl}</span> to run live
                  reconciliation and follow-up generation.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRefreshHealth}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-xs font-medium text-amber-900 hover:bg-amber-100/60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onLoadDemo}
            disabled={isLoadingDemo}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoadingDemo ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span>{isLoadingDemo ? 'Loading Demo Batch…' : 'Load Demo Batch'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4 text-slate-500" />
            <span>Upload Files</span>
          </button>
        </div>

        <div className="mt-7 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 text-xs text-slate-600 sm:grid-cols-3">
          <div className="flex items-start gap-2">
            <Calculator className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>Deterministic TDS &amp; subset-sum matching in Python</span>
          </div>
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>Automatic 45d+ MSME overdue compliance flags</span>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>Line-by-line proof &amp; WhatsApp/Email drafts</span>
          </div>
        </div>
      </div>
    </section>
  );
}
