import { useState } from 'react';
import { Download, Search } from 'lucide-react';
import { ALL_STATUSES, type ReconciliationStatus, type ReviewState } from '../types/contract';
import { formatINR, isMsmeOverdue } from '../lib/format';
import { getStatusMeta } from '../lib/statusMeta';
import { isMatched, isShortPayment, recordMatches, type ExceptionScope, type LedgerRecord, type LedgerScope } from '../lib/workspace';
import { ReconciliationTable } from './ReconciliationTable';

const ledgerScopes = [
  { value: 'all', label: 'All records' },
  { value: 'matched', label: 'Matched' },
  { value: 'unmatched', label: 'Unmatched' },
] as const;

const exceptionScopes = [
  { value: 'all', label: 'All exceptions' },
  { value: 'short', label: 'Short payments' },
  { value: 'missing', label: 'Missing invoices' },
  { value: 'overdue', label: '45d+ overdue' },
] as const;

const reviewOptions: ReviewState[] = ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'OVERRIDDEN', 'AUTO_APPROVED'];

function matchesException(row: LedgerRecord, scope: ExceptionScope) {
  switch (scope) {
    case 'short': return isShortPayment(row);
    case 'missing': return row.status === 'MISSING_INVOICE';
    case 'overdue': return isMsmeOverdue(row.days_overdue);
    default: return !isMatched(row);
  }
}

interface LedgerWorkspaceProps {
  records: LedgerRecord[];
  exceptions: boolean;
  preset: URLSearchParams;
  savedRun: boolean;
  selectedResultId: string | null;
  onSelect: (record: LedgerRecord) => void;
  onExport: (records: LedgerRecord[], complete: boolean) => Promise<void>;
  exportBusy: boolean;
}

export function LedgerWorkspace({
  records, exceptions, preset, savedRun, selectedResultId, onSelect, onExport, exportBusy,
}: LedgerWorkspaceProps) {
  const presetStatus = preset.get('status') as ReconciliationStatus;
  const presetException = preset.get('scope') as ExceptionScope;
  const [status, setStatus] = useState<ReconciliationStatus | 'ALL'>(ALL_STATUSES.includes(presetStatus) ? presetStatus : 'ALL');
  const [scope, setScope] = useState<LedgerScope>('all');
  const [exception, setException] = useState<ExceptionScope>(exceptionScopes.some(({ value }) => value === presetException) ? presetException : 'all');
  const [review, setReview] = useState<ReviewState | 'all'>('all');
  const [query, setQuery] = useState('');
  const [minVariance, setMinVariance] = useState('');

  const scopeRows = records.filter((row) => exceptions ? matchesException(row, exception) : (
    scope === 'all' || (scope === 'matched' ? isMatched(row) : !isMatched(row))
  ));
  const queryText = query.trim().toLowerCase();
  const varianceLimit = minVariance === '' ? 0 : Number(minVariance);
  const visible = scopeRows.filter((row) =>
    (status === 'ALL' || row.status === status) &&
    (review === 'all' || ('review_state' in row && row.review_state === review)) &&
    Math.abs(row.variance_amount) >= varianceLimit &&
    recordMatches(row, queryText),
  );
  const filtersActive = status !== 'ALL' || review !== 'all' || Boolean(queryText) || minVariance !== '';
  const scopeIsSubset = exceptions || scope !== 'all';
  const resetFilters = () => { setStatus('ALL'); setReview('all'); setQuery(''); setMinVariance(''); };

  return (
    <section className="dashboard-panel ledger-panel" aria-label={exceptions ? 'Exception queue' : 'Payment reconciliation ledger'}>
      <div className="ledger-tabbar" aria-label={exceptions ? 'Exception categories' : 'Match categories'}>
        {exceptions ? exceptionScopes.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={exception === value} onClick={() => { setException(value); resetFilters(); }}>
            {label}<span>{records.filter((row) => matchesException(row, value)).length}</span>
          </button>
        )) : ledgerScopes.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={scope === value} onClick={() => { setScope(value); resetFilters(); }}>
            {label}<span>{records.filter((row) => value === 'all' || (value === 'matched' ? isMatched(row) : !isMatched(row))).length}</span>
          </button>
        ))}
      </div>
      <div className="enterprise-controls ledger-filters">
        <label className="workspace-search">
          <Search size={16} aria-hidden="true" /><span className="sr-only">Search reconciliation records</span>
          <input type="search" placeholder="Search buyer, invoice or UTR" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <select aria-label="Filter by reconciliation status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
          <option value="ALL">All statuses</option>
          {ALL_STATUSES.map((value) => <option key={value} value={value}>{getStatusMeta(value).label}</option>)}
        </select>
        {savedRun && (
          <select aria-label="Filter by review state" value={review} onChange={(event) => setReview(event.target.value as typeof review)}>
            <option value="all">Any review state</option>
            {reviewOptions.map((value) => <option key={value} value={value}>{value.toLowerCase().replace(/_/g, ' ')}</option>)}
          </select>
        )}
        <label className="variance-filter"><span className="sr-only">Minimum absolute variance in rupees</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={minVariance} placeholder="Min variance ₹" onChange={(event) => {
            const value = event.target.value;
            if (value === '' || Number(value) >= 0) setMinVariance(value);
          }} />
        </label>
        {filtersActive && <button type="button" className="text-action" onClick={resetFilters}>Clear filters</button>}
      </div>
      <div className="ledger-results-bar">
        <span role="status">{visible.length} of {scopeRows.length} records{varianceLimit > 0 && ` · Variance ≥ ${formatINR(varianceLimit)}`}</span>
        <button type="button" className="dashboard-button" disabled={exportBusy || visible.length === 0} onClick={() => void onExport(visible, !filtersActive && !scopeIsSubset)}>
          <Download size={16} />{exportBusy ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>
      <ReconciliationTable rows={visible} selectedResultId={selectedResultId} onSelectRow={onSelect} hasActiveFilters={filtersActive} onClearFilters={resetFilters} />
    </section>
  );
}
