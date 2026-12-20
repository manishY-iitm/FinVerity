import { LayoutDashboard, List, ShieldCheck } from 'lucide-react';

interface HeaderProps {
  healthStatus: 'checking' | 'live' | 'offline';
  onRefreshHealth: () => void;
  hasData: boolean;
}

const healthLabels = {
  checking: 'Connecting',
  live: 'API connected',
  offline: 'API offline',
};

export function Header({ healthStatus, onRefreshHealth, hasData }: HeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <a href="#overview" className="brand">
          <span className="brand-mark"><ShieldCheck size={20} aria-hidden="true" /></span>
          <span>FinVerity</span>
        </a>
        <nav aria-label="Dashboard sections">
          <a href="#overview" className="section-link"><LayoutDashboard size={15} /> Overview</a>
          {hasData && <a href="#ledger" className="section-link"><List size={16} /> Ledger</a>}
        </nav>
        <button
          type="button"
          onClick={onRefreshHealth}
          className="health-button"
          data-health={healthStatus}
          aria-label={`${healthLabels[healthStatus]}. Check API connection`}
        >
          <span className="health-dot" aria-hidden="true" />
          <span role="status">{healthLabels[healthStatus]}</span>
        </button>
      </div>
    </header>
  );
}
