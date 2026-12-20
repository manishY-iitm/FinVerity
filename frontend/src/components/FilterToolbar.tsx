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
  searchQuery, onSearchChange, selectedStatus, onSelectStatus, breakdown, totalCount,
  filteredCount, onExportCsv, msmeOnly, onToggleMsmeOnly, msmeCount,
}: FilterToolbarProps) {
  return (
    <div className="ledger-controls" aria-label="Filter and export controls">
      <div className="ledger-fields">
        <div className="ledger-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search buyer, invoice or UTR…"
            aria-label="Search reconciliation records"
          />
          {searchQuery && (
            <button type="button" onClick={() => onSearchChange('')} aria-label="Clear search">
              <X size={15} />
            </button>
          )}
        </div>
        <select
          aria-label="Filter by reconciliation status"
          value={selectedStatus}
          onChange={(event) => onSelectStatus(event.target.value as ReconciliationStatus | 'ALL')}
        >
          <option value="ALL">All statuses</option>
          {ALL_STATUSES.map((status) => (
            <option value={status} key={status}>{getStatusMeta(status).label} ({breakdown[status] ?? 0})</option>
          ))}
        </select>
        {msmeCount > 0 && (
          <button className="dashboard-button overdue-toggle" type="button" aria-pressed={msmeOnly} onClick={onToggleMsmeOnly}>
            45d+ overdue <span>{msmeCount}</span>
          </button>
        )}
      </div>
      <div className="ledger-output">
        <span role="status">{filteredCount} of {totalCount} records</span>
        <button className="dashboard-button" type="button" disabled={filteredCount === 0} onClick={onExportCsv}>
          <Download size={16} /> Export CSV
        </button>
      </div>
    </div>
  );
}
