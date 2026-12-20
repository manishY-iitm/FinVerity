import { useEffect, useState } from 'react';
import {
  ChartNoAxesCombined, ChevronRight, ClipboardList, History, Landmark, LayoutDashboard,
  Bell, ListChecks, Menu, Plus, Search, Settings, MessageSquareText, ShieldCheck, TriangleAlert, Wifi, WifiOff, X,
} from 'lucide-react';
import type { RunPeriod } from '../lib/overview';
import type { WorkspacePage } from '../lib/workspace';

const groups = [
  {
    name: 'Workspace',
    links: [
      { page: 'overview', label: 'Overview', icon: LayoutDashboard },
      { page: 'invoices', label: 'Invoices', icon: ClipboardList },
      { page: 'bank', label: 'Bank statements', icon: Landmark },
      { page: 'reconciliation', label: 'Reconciliation', icon: ListChecks },
      { page: 'exceptions', label: 'Discrepancies', icon: TriangleAlert },
      { page: 'follow-ups', label: 'Follow-ups', icon: MessageSquareText },
    ],
  },
  {
    name: 'Insights',
    links: [
      { page: 'reports', label: 'Reports & analytics', icon: ChartNoAxesCombined },
      { page: 'audit', label: 'Activity history', icon: History },
      { page: 'settings', label: 'Settings', icon: Settings },
    ],
  },
] as const;

const pages = groups.flatMap(({ links }) => [...links]);
const pageNames = new Map<WorkspacePage, string>(pages.map(({ page, label }) => [page, label]));

export function readWorkspacePage(): WorkspacePage {
  const value = window.location.hash.slice(1).split('?')[0] as WorkspacePage;
  if (!value || value === 'welcome') return 'welcome';
  return pageNames.has(value) ? value : 'overview';
}

function Brand() {
  return (
    <a href="#overview" className="workspace-brand" aria-label="FinVerity overview">
      <span className="workspace-mark"><ShieldCheck size={21} strokeWidth={1.9} aria-hidden="true" /></span>
      FinVerity
    </a>
  );
}

function WorkspaceLinks({ page, onNavigate }: { page: WorkspacePage; onNavigate?: () => void }) {
  return (
    <nav className="workspace-navigation" aria-label="Workspace">
      {groups.map(({ name, links }) => (
        <div className="nav-group" key={name}>
          <p>{name}</p>
          {links.map(({ page: target, label, icon: Icon }) => (
            <a key={target} href={`#${target}`} onClick={onNavigate} aria-current={page === target ? 'page' : undefined}>
              <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function WorkspaceSidebar({ page }: { page: WorkspacePage }) {
  return (
    <aside className="workspace-sidebar">
      <Brand />
      <WorkspaceLinks page={page} />
      <a className="sidebar-upload" href="#bank">
        <Landmark size={20} aria-hidden="true" />
        <strong>Reconcile payments</strong>
        <span>Upload statements <ChevronRight size={14} aria-hidden="true" /></span>
      </a>
    </aside>
  );
}

const healthLabels = {
  checking: 'Connecting',
  live: 'Service available',
  offline: 'Offline',
};

export function Header({ page, health, onRefresh, onSearch, period, onPeriod, onNew, busy }: {
  page: WorkspacePage;
  health: keyof typeof healthLabels;
  onRefresh: () => void;
  onSearch: () => void;
  period: RunPeriod;
  onPeriod: (period: RunPeriod) => void;
  onNew: () => void;
  busy: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      document.getElementById('workspace-menu-button')?.focus();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  return (
    <header className="workspace-header">
      <div className="mobile-brand">
        <button
          type="button"
          className="workspace-menu-button"
          id="workspace-menu-button"
          aria-expanded={menuOpen}
          aria-controls="mobile-workspace-nav"
          aria-label={menuOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <Brand />
      </div>
      <div className="workspace-crumb">
        <span>Workspace</span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong>{pageNames.get(page)}</strong>
      </div>
      <div className="header-actions">
        <button type="button" className="dashboard-button header-search" onClick={onSearch} aria-label="Search workspace" aria-keyshortcuts="Control+k Meta+k" title="Search workspace (Ctrl+K or ⌘K)"><Search size={16} aria-hidden="true" /><span>Search workspace</span></button>
        <label className="header-period"><span className="sr-only">Saved run date range</span>
          <select value={period} onChange={(event) => onPeriod(event.target.value as RunPeriod)} title="Filter saved runs and payment comparisons">
            <option value="all">All run dates</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option>
          </select>
        </label>
        <a href="#audit" className="icon-button header-activity" aria-label="Open recent activity"><Bell size={18} /></a>
        {page !== 'overview' && page !== 'bank' && <button type="button" className="dashboard-button primary-button header-new" onClick={onNew} disabled={busy} aria-label="New run"><Plus size={17} /><span>New run</span></button>}
        <button className="health-button" data-health={health} aria-label={`${healthLabels[health]}. Check connection`} title={`${healthLabels[health]} · Check connection`} type="button" onClick={onRefresh}>
          {health === 'offline' ? <WifiOff size={15} aria-hidden="true" /> : <Wifi size={15} aria-hidden="true" />}
          <span role="status" className={health === 'live' ? 'sr-only' : undefined}>{healthLabels[health]}</span>
        </button>
      </div>
      <div id="mobile-workspace-nav" className="mobile-workspace-nav" hidden={!menuOpen}>
        <WorkspaceLinks page={page} onNavigate={() => setMenuOpen(false)} />
      </div>
    </header>
  );
}
