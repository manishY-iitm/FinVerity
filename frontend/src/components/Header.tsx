import { Loader2, RefreshCw, ShieldCheck, Upload } from 'lucide-react';

interface HeaderProps {
  healthStatus: 'checking' | 'live' | 'offline';
  onRefreshHealth: () => void;
  onLoadDemo: () => void;
  onOpenUpload: () => void;
  isLoadingDemo: boolean;
  hasData: boolean;
  apiBaseUrl: string;
}

export function Header({
  healthStatus,
  onRefreshHealth,
  onLoadDemo,
  onOpenUpload,
  isLoadingDemo,
  hasData,
  apiBaseUrl,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold tracking-tight text-slate-900">
                FinVerity
              </span>
              <span className="hidden rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-700 sm:inline-block">
                Reconova AI
              </span>
            </div>
            <p className="hidden truncate text-xs text-slate-500 sm:block">
              Deterministic B2B invoice-to-payment reconciliation
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onRefreshHealth}
            title={`Backend: ${apiBaseUrl} (click to re-check)`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              healthStatus === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                : healthStatus === 'checking'
                  ? 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/70'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                healthStatus === 'live'
                  ? 'bg-emerald-500'
                  : healthStatus === 'checking'
                    ? 'animate-pulse bg-slate-400'
                    : 'bg-rose-500'
              }`}
            />
            <span>
              {healthStatus === 'live'
                ? 'Live'
                : healthStatus === 'checking'
                  ? 'Checking'
                  : 'Offline'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          >
            <Upload className="h-4 w-4 text-slate-500" />
            <span className="hidden sm:inline">Upload Files</span>
            <span className="sm:hidden">Upload</span>
          </button>

          <button
            type="button"
            onClick={onLoadDemo}
            disabled={isLoadingDemo}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/20 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoadingDemo ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{isLoadingDemo ? 'Loading…' : hasData ? 'Reload Demo Batch' : 'Load Demo Batch'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
