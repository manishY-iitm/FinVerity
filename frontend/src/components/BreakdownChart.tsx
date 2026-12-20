import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ALL_STATUSES, ReconciliationStatus, StatusBreakdown } from '../types/contract';
import { formatINR } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';

interface BreakdownChartProps {
  breakdown: StatusBreakdown;
  amountByStatus: Record<string, number>;
  selectedStatus: ReconciliationStatus | 'ALL';
  onSelectStatus: (status: ReconciliationStatus | 'ALL') => void;
  totalInvoiced: number;
  totalReceived: number;
}

interface ChartDatum {
  status: ReconciliationStatus;
  name: string;
  count: number;
  amount: number;
  color: string;
}

export function BreakdownChart({
  breakdown,
  amountByStatus,
  selectedStatus,
  onSelectStatus,
  totalInvoiced,
  totalReceived,
}: BreakdownChartProps) {
  const data: ChartDatum[] = ALL_STATUSES.map((status) => {
    const meta = getStatusMeta(status);
    return {
      status,
      name: meta.shortLabel,
      count: breakdown[status] ?? 0,
      amount: amountByStatus[status] ?? 0,
      color: meta.chartColor,
    };
  }).filter((item) => item.count > 0 || item.status === selectedStatus);

  const collectionRatio =
    totalInvoiced > 0 ? Math.min(100, Math.round((totalReceived / totalInvoiced) * 100)) : 0;

  return (
    <section
      aria-label="Status breakdown chart"
      className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Reconciliation Breakdown</h2>
          <p className="text-xs text-slate-500">
            Click any bar to filter the ledger table
            {selectedStatus !== 'ALL' ? ` · Filtering by ${getStatusMeta(selectedStatus).label}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 sm:flex">
            <span className="text-xs text-slate-500">Collection ratio</span>
            <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${collectionRatio}%` }}
              />
            </div>
            <span className="tabular-nums text-xs font-semibold text-slate-700">
              {collectionRatio}%
            </span>
          </div>

          {selectedStatus !== 'ALL' ? (
            <button
              type="button"
              onClick={() => onSelectStatus('ALL')}
              className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              Reset filter
            </button>
          ) : null}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
          No reconciliation categories to plot yet.
        </div>
      ) : (
        <div className="h-[196px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 2, right: 20, left: 4, bottom: 2 }}
              barCategoryGap="22%"
            >
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={98}
                tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: '#f8fafc' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as ChartDatum;
                  return (
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        {getStatusMeta(item.status).label}
                      </div>
                      <div className="mt-1 space-y-0.5 text-xs text-slate-600 tabular-nums">
                        <p>
                          Count: <span className="font-semibold text-slate-900">{item.count}</span>
                        </p>
                        <p>
                          Expected:{' '}
                          <span className="font-semibold text-slate-900">
                            {formatINR(item.amount)}
                          </span>
                        </p>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="count"
                radius={[0, 5, 5, 0]}
                maxBarSize={18}
                className="cursor-pointer"
                onClick={(entry) => {
                  const payload = entry as unknown as ChartDatum;
                  if (!payload?.status) return;
                  onSelectStatus(selectedStatus === payload.status ? 'ALL' : payload.status);
                }}
              >
                {data.map((entry) => {
                  const dimmed = selectedStatus !== 'ALL' && selectedStatus !== entry.status;
                  return (
                    <Cell
                      key={entry.status}
                      fill={entry.color}
                      fillOpacity={dimmed ? 0.25 : 0.92}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
