import type { ReactNode } from 'react';
import { LayoutPanelLeft, Table2 } from 'lucide-react';

export type WorkspaceView = 'split' | 'table';

export function WorkspaceViewToggle({ label, value, onChange }: {
  label: string;
  value: WorkspaceView;
  onChange: (view: WorkspaceView) => void;
}) {
  return (
    <div className="workspace-view-toggle" role="group" aria-label={label}>
      <button type="button" aria-pressed={value === 'split'} onClick={() => onChange('split')}><LayoutPanelLeft size={16} aria-hidden="true" /> Split view</button>
      <button type="button" aria-pressed={value === 'table'} onClick={() => onChange('table')}><Table2 size={16} aria-hidden="true" /> Table</button>
    </div>
  );
}

export function WorkspaceRecord({ active, controls, icon, title, subtitle, value, status, onSelect }: {
  active: boolean;
  controls: string;
  icon: ReactNode;
  title: string;
  subtitle?: string;
  value?: string;
  status?: string;
  onSelect: () => void;
}) {
  return (
    <button type="button" className="workspace-record" aria-pressed={active} aria-controls={controls} onClick={onSelect}>
      <span className="workspace-record-icon" aria-hidden="true">{icon}</span>
      <span className="workspace-record-label"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
      {(value || status) && <span className="workspace-record-amount">{value}{status && <small>{status}</small>}</span>}
    </button>
  );
}

export function revealWorkspaceDetail(panel: HTMLElement | null) {
  if (!panel || !window.matchMedia('(max-width: 680px)').matches) return;
  requestAnimationFrame(() => {
    if (!panel.isConnected) return;
    panel.focus({ preventScroll: true });
    window.scrollTo({ top: panel.getBoundingClientRect().top + window.scrollY - 70, behavior: 'instant' });
  });
}
