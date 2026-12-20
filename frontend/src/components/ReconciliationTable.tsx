import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  SearchX,
} from 'lucide-react';
import { ReconciliationResult, ReconciliationResultV2 } from '../types/contract';
import { formatConfidence, formatINR, isMsmeOverdue } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';

type SortKey = 'status' | 'buyer' | 'expected' | 'received' | 'variance' | 'overdue';
type SortDirection = 'asc' | 'desc';

interface ReconciliationTableProps {
  rows: Array<ReconciliationResult | ReconciliationResultV2>;
  selectedResultId: string | null;
  onSelectRow: (row: ReconciliationResult | ReconciliationResultV2) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

export function ReconciliationTable({
  rows,
  selectedResultId,
  onSelectRow,
  hasActiveFilters,
  onClearFilters,
}: ReconciliationTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'buyer' || key === 'status' ? 'asc' : 'desc');
    }
  };

  const sortedRows = useMemo(() => {
    const copy = [...rows];
    const dir = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      switch (sortKey) {
        case 'status': {
          const orderDiff = getStatusMeta(a.status).sortOrder - getStatusMeta(b.status).sortOrder;
          if (orderDiff !== 0) return orderDiff * dir;
          return b.days_overdue - a.days_overdue;
        }
        case 'buyer':
          return (a.buyer_name ?? '').localeCompare(b.buyer_name ?? '') * dir;
        case 'expected':
          return (a.amount_expected - b.amount_expected) * dir;
        case 'received':
          return (a.amount_received - b.amount_received) * dir;
        case 'variance':
          return (Math.abs(a.variance_amount) - Math.abs(b.variance_amount)) * dir;
        case 'overdue':
          return (a.days_overdue - b.days_overdue) * dir;
        default:
          return 0;
      }
    });
    return copy;
  }, [rows, sortKey, sortDir]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-slate-700" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-slate-700" />
    );
  };

  if (rows.length === 0) {
    return (
      <section className="flex flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white px-6 py-16 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <SearchX className="h-5 w-5" />
        </div>
        <h3 className="mt-3 text-sm font-semibold text-slate-900">No matching records</h3>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          {hasActiveFilters
            ? 'No invoices or bank entries match the current search and status filters.'
            : 'No reconciliation records were returned by the backend.'}
        </p>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="mt-4 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Clear all filters
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-label="Reconciliation ledger table"
      className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-3 pl-4 pr-3">
                <button
                  type="button"
                  onClick={() => handleSort('buyer')}
                  className="inline-flex items-center gap-1 hover:text-slate-800"
                >
                  Buyer / GSTIN
                  {renderSortIcon('buyer')}
                </button>
              </th>
              <th className="px-3 py-3">Invoice ID(s)</th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort('status')}
                  className="inline-flex items-center gap-1 hover:text-slate-800"
                >
                  Status
                  {renderSortIcon('status')}
                </button>
              </th>
              <th className="px-3 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('expected')}
                  className="inline-flex items-center justify-end gap-1 hover:text-slate-800"
                >
                  Expected
                  {renderSortIcon('expected')}
                </button>
              </th>
              <th className="px-3 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('received')}
                  className="inline-flex items-center justify-end gap-1 hover:text-slate-800"
                >
                  Received
                  {renderSortIcon('received')}
                </button>
              </th>
              <th className="px-3 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('variance')}
                  className="inline-flex items-center justify-end gap-1 hover:text-slate-800"
                >
                  Variance
                  {renderSortIcon('variance')}
                </button>
              </th>
              <th className="px-3 py-3">
                <button
                  type="button"
                  onClick={() => handleSort('overdue')}
                  className="inline-flex items-center gap-1 hover:text-slate-800"
                >
                  Age / MSME
                  {renderSortIcon('overdue')}
                </button>
              </th>
              <th className="px-3 py-3">Reason</th>
              <th className="w-8 py-3 pr-3" aria-label="Open proof drawer" />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 text-sm">
            {sortedRows.map((row) => {
              const meta = getStatusMeta(row.status);
              const isSelected = row.result_id === selectedResultId;
              const msmeAlert = isMsmeOverdue(row.days_overdue);
              const hasVariance = Math.abs(row.variance_amount) > 0.01;

              return (
                <tr
                  key={row.result_id}
                  onClick={() => onSelectRow(row)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectRow(row);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`Open proof drawer for ${row.buyer_name || 'Unknown Counterparty'}`}
                  className={`group cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-500/40 ${
                    isSelected
                      ? 'bg-indigo-50/70 hover:bg-indigo-50'
                      : 'hover:bg-slate-50/90'
                  }`}
                >
                  <td className="max-w-[220px] py-3 pl-4 pr-3">
                    <div className="truncate font-medium text-slate-900">{row.buyer_name || 'Unknown Counterparty'}</div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                      {row.gstin || 'No GSTIN'}
                    </div>
                  </td>

                  <td className="max-w-[160px] px-3 py-3">
                    {row.invoice_ids.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {row.invoice_ids.slice(0, 2).map((inv) => (
                          <span
                            key={inv}
                            className="inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700"
                          >
                            {inv}
                          </span>
                        ))}
                        {row.invoice_ids.length > 2 ? (
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                            +{row.invoice_ids.length - 2}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs italic text-slate-400">No invoice</span>
                    )}
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </span>
                      <span className="pl-1 text-[11px] text-slate-400 tabular-nums">
                        {formatConfidence(row.confidence)} confidence
                        {'review_state' in row ? (
                          <span
                            className={`ml-1.5 rounded px-1 py-0 text-[9px] font-semibold uppercase ${
                              row.review_state === 'APPROVED' || row.review_state === 'AUTO_APPROVED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : row.review_state === 'REJECTED'
                                  ? 'bg-rose-50 text-rose-700'
                                  : row.review_state === 'OVERRIDDEN'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.review_state.replace(/_/g, ' ')}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[13px] text-slate-800 tabular-nums">
                    {formatINR(row.amount_expected)}
                  </td>

                  <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[13px] text-slate-800 tabular-nums">
                    {formatINR(row.amount_received)}
                  </td>

                  <td
                    className={`whitespace-nowrap px-3 py-3 text-right font-mono text-[13px] font-medium tabular-nums ${
                      !hasVariance
                        ? 'text-emerald-600'
                        : row.status === 'LIKELY_TDS'
                          ? 'text-sky-700'
                          : row.variance_amount > 0
                            ? 'text-rose-700'
                            : 'text-amber-700'
                    }`}
                  >
                    {hasVariance ? formatINR(row.variance_amount) : '₹0'}
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={`tabular-nums text-xs font-medium ${
                          msmeAlert
                            ? 'text-rose-700'
                            : row.days_overdue > 30
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {row.days_overdue > 0 ? `${row.days_overdue}d overdue` : 'Current'}
                      </span>
                      {msmeAlert ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                          <AlertCircle className="h-3 w-3" />
                          45d+ MSME Alert
                        </span>
                      ) : null}
                    </div>
                  </td>

                  <td className="max-w-[210px] px-3 py-3">
                    <p className="line-clamp-2 text-xs text-slate-600">{row.reason_short}</p>
                  </td>

                  <td className="py-3 pr-3 text-right">
                    <ChevronRight
                      className={`ml-auto h-4 w-4 transition-transform group-hover:translate-x-0.5 ${
                        isSelected ? 'text-indigo-600' : 'text-slate-300 group-hover:text-slate-500'
                      }`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
