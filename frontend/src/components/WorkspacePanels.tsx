import { ArrowUpRight, FileSearch, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDate, formatINR } from '../lib/format';
import { isDemoRun } from '../lib/workspace';
import type { DocumentRecord, RunSummary } from '../types/contract';

const runTime = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' });

function formatRunTimestamp(value: string): string {
  const parsed = new Date(value.endsWith('Z') || value.includes('+') ? value : `${value}Z`);
  return Number.isNaN(parsed.getTime()) ? '' : ` · ${runTime.format(parsed)}`;
}

export function PageHeading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <div className="page-heading">
      <div>
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function EmptyPanel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="dashboard-panel workspace-empty">
      <span className="empty-icon"><FileSearch size={22} aria-hidden="true" /></span>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function LoadingPanel({ children }: { children: ReactNode }) {
  return (
    <div className="dashboard-panel workspace-loading" role="status">
      <LoaderCircle size={19} className="animate-spin" aria-hidden="true" />
      {children}
    </div>
  );
}

interface RunsProps {
  runs: RunSummary[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  isBusy: boolean;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  legacy: boolean;
  compact?: boolean;
}

export function RunHistory({
  runs, selected, onSelect, isBusy, isLoading, error, onRetry, legacy, compact,
}: RunsProps) {
  const visible = compact ? runs.slice(0, 5) : runs;

  return (
    <section className={`dashboard-panel list-panel${compact ? '' : ' workspace-workbench report-history'}`} aria-labelledby="history-title">
      <header className="panel-heading">
        <div>
          <h2 id="history-title">{compact ? 'Recent runs' : 'Run history'}</h2>
          <p>Figures are from the original run summary. Open a run to see its confirmed ledger balances.</p>
        </div>
        {compact && runs.length > 0 && <a href="#reports" className="text-action">View reports <ArrowUpRight size={15} /></a>}
      </header>
      {error && (
        <div className="inline-message" role="alert">
          <span>{error}</span>
          <button type="button" className="text-action" onClick={onRetry}>Retry</button>
        </div>
      )}
      {isLoading && visible.length === 0 && <p className="table-note" role="status">Loading saved runs…</p>}
      {!isLoading && !error && visible.length === 0 && (
        <p className="table-note">{legacy ? 'Saved runs require the v2 backend.' : 'No saved runs. Upload files or load the demo to create a run.'}</p>
      )}
      {visible.length > 0 && (
        <div className="workspace-table-scroll" tabIndex={compact ? 0 : undefined} data-lenis-prevent>
          <table className="workspace-table" role="table">
            <caption className="sr-only">Saved reconciliation runs</caption>
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Run</th><th scope="col" role="columnheader">As of</th><th scope="col" role="columnheader" className="amount-col">Invoiced</th><th scope="col" role="columnheader" className="amount-col">Received</th><th scope="col" role="columnheader" className="amount-col">At risk</th></tr></thead>
            <tbody role="rowgroup">
              {visible.map((run) => (
                <tr key={run.run_id} role="row" className={selected === run.run_id ? 'active-run-row' : undefined}>
                  <td role="cell">
                    <button type="button" className="table-action" onClick={() => onSelect(run.run_id)} disabled={isBusy} aria-current={selected === run.run_id ? 'true' : undefined}>
                      <span>{run.label}</span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                    <small>{isDemoRun(run) ? 'Demo data' : 'File upload'}{formatRunTimestamp(run.created_at)}{selected === run.run_id && ' · Active run'}</small>
                  </td>
                  <td role="cell"><span className="history-mobile-label" aria-hidden="true">As of</span><time dateTime={run.as_of_date}>{formatDate(run.as_of_date)}</time></td>
                  <td role="cell" className="amount-col"><span className="history-mobile-label" aria-hidden="true">Invoiced</span><span>{formatINR(run.summary.total_invoiced)}</span></td>
                  <td role="cell" className="amount-col"><span className="history-mobile-label" aria-hidden="true">Received</span><span>{formatINR(run.summary.total_received)}</span></td>
                  <td role="cell" className="amount-col"><span className="history-mobile-label" aria-hidden="true">At risk</span><span>{formatINR(run.summary.amount_at_risk)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SourceDocuments({ documents, title }: { documents: DocumentRecord[]; title: string }) {
  return (
    <section className="dashboard-panel list-panel workspace-workbench">
      <header className="panel-heading"><h2>{title}</h2></header>
      {documents.length ? (
        <ul className="document-list">
          {documents.map((doc) => (
            <li key={doc.id}>
              <div><strong>{doc.original_name}</strong><small>{(doc.byte_size / 1024).toFixed(1)} KB · {doc.parse_method.replace(/_/g, ' ')}</small></div>
              <span className="source-badge">{doc.status.replace(/_/g, ' ')}</span>
            </li>
          ))}
        </ul>
      ) : <p className="table-note">No saved source documents for this run.</p>}
    </section>
  );
}
