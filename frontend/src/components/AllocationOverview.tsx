import { useRef, useState } from 'react';
import { ArrowRight, Banknote, CircleAlert, Layers3 } from 'lucide-react';
import { allocationOverview } from '../lib/overview';
import { discrepancyDetails, ledgerTotals, paiseToINR } from '../lib/allocation';
import type { AllocationLedger } from '../types/allocation';
import { revealWorkspaceDetail, WorkspaceRecord } from './WorkspaceSplit';

export function AllocationOverview({ ledger }: { ledger: AllocationLedger }) {
  const [active, setActive] = useState('cash');
  const evidence = useRef<HTMLElement>(null);
  const totals = ledgerTotals(ledger);
  const operational = allocationOverview(ledger);
  const cashShare = totals.received ? Math.round(totals.confirmed * 100 / totals.received) : 0;
  const pending = ledger.matches.filter(({ state }) => state === 'PENDING_REVIEW').length;
  const priorities = [...ledger.discrepancies].filter(({ code }) =>
    ['PARTIAL_PAYMENT', 'MISSING_INVOICE', 'OVERDUE_INVOICE', 'DUPLICATE_TRANSACTION', 'AMBIGUOUS_MATCH'].includes(code)
  ).sort((a, b) => b.amount_paise - a.amount_paise).slice(0, 3);
  const priorityKey = (item: typeof priorities[number]) => `${item.record_id}:${item.code}`;
  const priority = priorities.find((item) => priorityKey(item) === active);
  const view = active === 'review' ? 'review' : priority ? 'priority' : 'cash';

  function select(value: string) {
    setActive(value);
    revealWorkspaceDetail(evidence.current);
  }

  return (
    <>
      <div className="workspace-summary" aria-label="Allocation ledger totals">
        <section className="workspace-summary-primary">
          <p>Open invoice balance</p><strong>{paiseToINR(totals.open)}</strong>
          <small>{ledger.invoices.filter(({ remaining_paise }) => remaining_paise > 0).length} invoices with a balance</small>
        </section>
        <dl className="workspace-summary-secondary">
          <div><dt>Total invoiced</dt><dd>{paiseToINR(totals.invoiced)}</dd></div>
          <div><dt>Bank credits</dt><dd>{paiseToINR(totals.received)}</dd></div>
          <div><dt>Confirmed cash</dt><dd>{paiseToINR(totals.confirmed)}</dd></div>
        </dl>
      </div>

      <section className="dashboard-panel workspace-workbench" aria-labelledby="run-overview-title">
        <header className="panel-heading"><div><h2 id="run-overview-title">Run overview</h2><p>Confirmed cash, pending reviews, and priority discrepancies.</p></div></header>
        <div className="workspace-split">
          <div className="workspace-records" data-lenis-prevent>
            <h3>Activity to review</h3>
            <ul>
              <li><WorkspaceRecord active={view === 'cash'} controls="overview-detail" icon={<Banknote size={16} />} title="Cash allocation" subtitle="Confirmed movements" value={paiseToINR(totals.confirmed)} onSelect={() => select('cash')} /></li>
              <li><WorkspaceRecord active={view === 'review'} controls="overview-detail" icon={<Layers3 size={15} />} title="Review queue" subtitle="Pending candidates" value={String(pending)} onSelect={() => select('review')} /></li>
              {priorities.map((item) => <li key={priorityKey(item)}>
                <WorkspaceRecord active={priority === item} controls="overview-detail" icon={<CircleAlert size={15} />} title={discrepancyDetails[item.code].label} subtitle={item.record_id} value={paiseToINR(item.amount_paise)} onSelect={() => select(priorityKey(item))} />
              </li>)}
            </ul>
          </div>
          <section className="workspace-inline-evidence" id="overview-detail" aria-labelledby="overview-detail-title" ref={evidence} tabIndex={-1}>
            <div className="workspace-evidence-body">
              {view === 'cash' ? (
                <>
                  <div className="section-heading"><h2 id="overview-detail-title">Cash allocation</h2><p>Confirmed settlements for the active run.</p></div>
                  {totals.received > 0 && <div className="allocation-proportion">
                    <p><strong>{cashShare}%</strong> of bank credits allocated</p>
                    <div role="meter" aria-label="Share of bank credits allocated" aria-valuenow={cashShare} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${cashShare}%` }} /></div>
                  </div>}
                  <dl className="review-list">
                    <div><dt>Confirmed allocations</dt><dd>{ledger.allocations.length}</dd></div>
                    <div><dt>Unallocated bank credits</dt><dd>{paiseToINR(totals.unallocated)}</dd></div>
                    <div><dt>Fully matched transactions</dt><dd>{operational.matchRate === null ? '—' : `${operational.matchRate}%`}</dd></div>
                  </dl>
                  <a className="text-action" href="#reconciliation">Open allocation ledger <ArrowRight size={15} /></a>
                </>
              ) : priority ? (
                <>
                  <div className="section-heading"><h2 id="overview-detail-title">{discrepancyDetails[priority.code].label}</h2><p>{priority.record_id}</p></div>
                  <dl className="review-list"><div><dt>Amount identified</dt><dd>{paiseToINR(priority.amount_paise)}</dd></div></dl>
                  <a className="text-action" href={`#exceptions?record=${encodeURIComponent(priority.record_id)}`}>Investigate discrepancy <ArrowRight size={15} /></a>
                </>
              ) : (
                <>
                  <div className="section-heading"><h2 id="overview-detail-title">Review queue</h2><p>Pending candidates await a settlement decision.</p></div>
                  <dl className="review-list">
                    <div><dt>Pending candidates</dt><dd>{pending}</dd></div>
                    <div><dt>Transactions with unallocated cash</dt><dd>{operational.unmatched}</dd></div>
                    <div><dt>Recorded short payments</dt><dd>{paiseToINR(operational.shortPayment)}</dd></div>
                  </dl>
                  <a className="text-action" href="#reconciliation?scope=review">Review candidates <ArrowRight size={15} /></a>
                </>
              )}
            </div>
          </section>
        </div>
      </section>
    </>
  );
}
