import { ArrowDown, Check, FileText, FlaskConical, Landmark, Loader2, Upload } from 'lucide-react';

interface DashboardHeroProps {
  batchLabel: string | null;
  busy: boolean;
  isLoadingDemo: boolean;
  onLoadDemo: () => void;
  onOpenUpload: () => void;
}

export function DashboardHero({ batchLabel, busy, isLoadingDemo, onLoadDemo, onOpenUpload }: DashboardHeroProps) {
  return (
    <section className="dashboard-hero" aria-labelledby="dashboard-title">
      <div className="hero-content">
        <p className="hero-label"><span /> Reconciliation workspace</p>
        <h1 id="dashboard-title">Payment reconciliation</h1>
        <p className="hero-description">Match invoices to bank credits and see which payments need a closer look.</p>
        <div className="hero-actions">
          <button type="button" className="dashboard-button hero-primary" onClick={onOpenUpload} disabled={busy}>
            <Upload size={16} /> Upload files
          </button>
          <button type="button" className="dashboard-button hero-secondary" onClick={onLoadDemo} disabled={busy}>
            {isLoadingDemo ? <Loader2 size={16} className="animate-spin" /> : <FlaskConical size={16} />}
            {isLoadingDemo ? 'Loading demo…' : 'Load demo batch'}
          </button>
        </div>
        {batchLabel && <p className="hero-batch">Active batch <span>{batchLabel}</span></p>}
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="hero-grid" />
        <div className="hero-orbit hero-orbit-outer" />
        <div className="hero-orbit hero-orbit-inner" />
        <div className="hero-connector" />
        <span className="hero-document"><FileText size={29} strokeWidth={1.45} /></span>
        <span className="hero-check"><Check size={28} strokeWidth={2.5} /></span>
        <span className="hero-bank"><Landmark size={28} strokeWidth={1.5} /></span>
      </div>
      {batchLabel && <a className="hero-jump" href="#ledger" aria-label="Jump to the reconciliation ledger"><ArrowDown size={18} /></a>}
    </section>
  );
}
