import { Download, Search, X } from 'lucide-react';
import { ALL_STATUSES, ReconciliationStatus, StatusBreakdown } from '../types/contract';
import { getStatusMeta } from '../lib/statusMeta';

interface FilterToolbarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  selectedStatus: ReconciliationStatus | 'ALL';
  onSelectStatus: (status: ReconciliationStatus | 'ALL') => void;
  breakdown: StatusBreakdown;
  totalCount: number;
  filteredCount: number;
  onExportCsv: () => void;
  msmeOnly: boolean;
  onToggleMsmeOnly: () => void;
  msmeCount: number;
}

export function FilterToolbar({
  searchQuery,
  onSearchChange,
  selectedStatus,
  onSelectStatus,
  breakdown,
  totalCount,
  filteredCount,
  onExportCsv,
  msmeOnly,
  onToggleMsmeOnly,
  msmeCount,
}: FilterToolbarProps) {
  return (
    <section
      aria-label="Filter and export controls"
      className="space-y-3 rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search buyer, invoice ID, UTR, GSTIN, or narration…"
            aria-label="Search reconciliation records"
            className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/5"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <span className="text-xs text-slate-500 tabular-nums">
            Showing <span className="font-semibold text-slate-700">{filteredCount}</span> of{' '}
            {totalCount}
          </span>
          <button
            type="button"
            onClick={onExportCsv}
            disabled={filteredCount === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-slate-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onSelectStatus('ALL')}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
            selectedStatus === 'ALL'
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
          }`}
        >
          <span>All</span>
          <span
            className={`tabular-nums rounded-full px-1.5 py-0 text-[10px] ${
              selectedStatus === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {totalCount}
          </span>
        </button>

        {ALL_STATUSES.map((status) => {
          const meta = getStatusMeta(status);
          const count = breakdown[status] ?? 0;
          const active = selectedStatus === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => onSelectStatus(active ? 'ALL' : status)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? meta.pillActiveClass
                  : count === 0
                    ? 'border-slate-100 bg-slate-50/60 text-slate-400 hover:border-slate-200 hover:text-slate-600'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : meta.dotClass} ${
                  count === 0 && !active ? 'opacity-40' : ''
                }`}
              />
              <span>{meta.shortLabel}</span>
              <span
                className={`tabular-nums rounded-full px-1.5 text-[10px] ${
                  active
                    ? 'bg-white/20 text-white'
                    : count === 0
                      ? 'bg-slate-100 text-slate-400'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}

        {msmeCount > 0 ? (
          <button
            type="button"
            onClick={onToggleMsmeOnly}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              msmeOnly
                ? 'border-rose-700 bg-rose-700 text-white'
                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/80'
            }`}
          >
            <span>45d+ MSME Alert</span>
            <span
              className={`tabular-nums rounded-full px-1.5 text-[10px] ${
                msmeOnly ? 'bg-white/20 text-white' : 'bg-rose-200/70 text-rose-800'
              }`}
            >
              {msmeCount}
            </span>
          </button>
        ) : null}
      </div>
    </section>
  );
}
