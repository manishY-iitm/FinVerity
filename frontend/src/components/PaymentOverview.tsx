import { useId, useState } from 'react';
import { ArrowUpRight, Banknote, FileText, Landmark, Wallet } from 'lucide-react';
import { paiseToINR, type ledgerTotals } from '../lib/allocation';
import type { AllocationLedger, ParsedRecords } from '../types/allocation';

interface OverviewProps {
  ledger: AllocationLedger;
  records: ParsedRecords;
  totals: ReturnType<typeof ledgerTotals>;
  cashShare: number;
  pending: number;
}

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function PaymentChart({ ledger, records }: Pick<OverviewProps, 'ledger' | 'records'>) {
  const [confirmed, setConfirmed] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const fill = useId();
  const dates = new Map(records.bank_transactions.map(row => [row.txn_id, row.txn_date]));
  const amounts = new Map<string, number>();
  for (const row of ledger.transactions) {
    const date = dates.get(row.record_id);
    if (!date || !Number.isFinite(Date.parse(date))) continue;
    const value = confirmed ? row.cash_allocated_paise : row.original_paise;
    amounts.set(date, (amounts.get(date) ?? 0) + value);
  }
  const entries = [...amounts].sort(([a], [b]) => a.localeCompare(b));
  const peak = entries.reduce((max, [, amount]) => Math.max(max, amount), 1);
  const last = entries.length - 1;
  const points = entries.map(([date, amount], index) => ({
    x: last ? index / last * 100 : 50, y: 100 - amount / peak * 86,
    amount, date, label: shortDate.format(new Date(date)),
  }));
  const active = points[cursor ?? last];
  const line = points.map(({ x, y }, index) => {
    if (!index) return `M ${x} ${y}`;
    const previous = points[index - 1];
    const mid = (x + previous.x) / 2;
    return `C ${mid} ${previous.y} ${mid} ${y} ${x} ${y}`;
  }).join(' ');

  return (
    <section className="dashboard-panel payment-chart" aria-labelledby="credit-chart-title">
      <header>
        <div><h2 id="credit-chart-title">Payment activity</h2><p>By bank transaction date · Active dates only</p></div>
        <div className="workspace-view-toggle" role="group" aria-label="Payment series">
          <button type="button" aria-pressed={!confirmed} onClick={() => setConfirmed(false)}>Bank credits</button>
          <button type="button" aria-pressed={confirmed} onClick={() => setConfirmed(true)}>Allocated</button>
        </div>
      </header>
      {active ? <>
        <div className="payment-plot" onPointerMove={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          setCursor(Math.max(0, Math.min(last, Math.round((event.clientX - rect.left) / rect.width * last))));
        }} onPointerLeave={() => setCursor(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs><linearGradient id={fill} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".28" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
            </linearGradient></defs>
            <path d={line + ' L100 100 L0 100 Z'} fill={last ? `url(#${fill})` : 'none'} />
            <path d={line} stroke="currentColor" strokeWidth="2.3" fill="none" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="payment-point" style={{left: active.x + '%', top: active.y + '%'}} />
          <output style={{left: `clamp(60px, ${active.x}%, 100% - 60px)`, top: active.y > 50 ? '5%' : '58%'}}>
            {active.label} · {paiseToINR(active.amount)}
          </output>
          <input type="range" aria-label={confirmed ? 'Allocated by date' : 'Bank credits by date'}
            aria-valuetext={active.date + ' ' + paiseToINR(active.amount)} min={0} max={last}
            value={cursor ?? last} onChange={event => setCursor(event.target.valueAsNumber)} />
        </div>
        <div className="payment-dates">
          {points.map((point, index) => {
            const step = Math.max(1, Math.ceil(last / 5));
            if (index !== last && (index % step || last - index < step)) return null;
            return <span key={point.date} style={{left: point.x + '%'}}>{point.label}</span>;
          })}
        </div>
      </> : <p className="insight-empty">No dated bank credits in this run.</p>}
    </section>
  );
}

export function PaymentOverview({ ledger, records, totals, cashShare, pending }: OverviewProps) {
  const openCount = ledger.invoices.filter(row => row.remaining_paise > 0).length;
  const metrics = [
    { label: 'Total invoiced', value: totals.invoiced, note: ledger.invoices.length + ' invoices', icon: FileText, href: '#invoices' },
    { label: 'Bank credits', value: totals.received, note: ledger.transactions.length + ' transactions', icon: Landmark, href: '#reconciliation' },
    { label: 'Confirmed cash', value: totals.confirmed, note: ledger.allocations.length + ' allocations', icon: Banknote, href: '#reconciliation' },
    { label: 'Open invoice balance', value: totals.open, note: openCount + ' outstanding', icon: Wallet, href: '#invoices' },
  ];
  return (
    <>
      <div className="payment-metrics">
        {metrics.map(({ label, value, note, icon: Icon, href }) => (
          <a key={label} className="dashboard-panel" href={href}>
            <span>{label}<Icon size={16} aria-hidden="true" /></span>
            <strong>{paiseToINR(value)}</strong><small>{note} <ArrowUpRight size={12} aria-hidden="true" /></small>
          </a>
        ))}
      </div>
      <div className="payment-analytics">
        <PaymentChart ledger={ledger} records={records} />
        <section className="dashboard-panel payment-gauge">
          <h2>Cash allocation</h2>
          <div>
            <svg viewBox="0 0 164 108" aria-hidden="true">
              <path d="M14 96 A70 70 0 1 1 150 96" pathLength="100" />
              {cashShare > 0 && <path d="M14 96 A70 70 0 1 1 150 96" pathLength="100" strokeDasharray={cashShare + ' 100'} />}
            </svg>
            <strong>{totals.received ? cashShare + '%' : '—'}</strong>
            <p>of bank credits</p>
          </div>
          <a href="#reconciliation?scope=review">{pending} pending review <ArrowUpRight size={15} /></a>
        </section>
      </div>
    </>
  );
}
