import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, FileText, GitMerge, Landmark, MessageSquareText, ShieldCheck } from 'lucide-react';

function LedgerLight() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let inView = false;
    let lastFrame = 0;
    let time = 0;

    function draw() {
      if (!node || !ctx) return;
      const width = node.width;
      const height = node.height;
      ctx.clearRect(0, 0, width, height);
      for (let index = 0; index < 38; index += 1) {
        const phase = index / 37;
        const y = height * (0.18 + 0.69 * phase);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(width * 0.39, y * 0.8, width * 0.60, height * (0.6 + Math.sin(time + phase * 6) * 0.15), width, height * (0.52 + phase * 0.48));
        ctx.strokeStyle = `rgba(255,${Math.round(110 + phase * 68)},58,${0.04 + phase * 0.22})`;
        ctx.stroke();
      }
    }

    function tick(now: number) {
      if (now - lastFrame >= 32) {
        if (lastFrame) time += Math.min(now - lastFrame, 42) * 0.00045;
        lastFrame = now;
        draw();
      }
      frame = window.requestAnimationFrame(tick);
    }

    const sync = () => {
      window.cancelAnimationFrame(frame);
      lastFrame = 0;
      if (inView && !document.hidden && !preference.matches) frame = window.requestAnimationFrame(tick);
    };
    const size = new ResizeObserver(([entry]) => {
      if (!entry) return;
      node.width = Math.min(850, Math.max(1, Math.round(entry.contentRect.width)));
      node.height = Math.max(1, Math.round(entry.contentRect.height));
      draw();
    });
    const intersection = new IntersectionObserver(([entry]) => { inView = Boolean(entry?.isIntersecting); sync(); });
    size.observe(node);
    intersection.observe(node);
    preference.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.cancelAnimationFrame(frame);
      size.disconnect();
      intersection.disconnect();
      preference.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return <canvas ref={canvas} className="ledger-light" aria-hidden="true" />;
}

export function Welcome() {
  const [view, setView] = useState<'matched' | 'review'>('matched');
  return (
    <div className="welcome-page">
      <header className="welcome-header">
        <a className="workspace-brand" href="#welcome"><span className="workspace-mark"><ShieldCheck size={21} /></span>FinVerity</a>
        <a className="dashboard-button" href="#overview">Open workspace <ArrowRight size={16} /></a>
      </header>
      <main className="welcome-main">
        <section className="welcome-hero">
          <div className="welcome-copy">
            <p className="page-eyebrow">Finance operations</p>
            <h1 id="page-title" tabIndex={-1}>Know what came in.<br /><em>Know what’s missing.</em></h1>
            <p>Reconcile invoices against bank payments, investigate differences, and draft follow-ups from the same workspace.</p>
            <div className="page-actions">
              <a className="dashboard-button primary-button" href="#bank">Start reconciliation <ArrowRight size={16} /></a>
              <button type="button" className="dashboard-button" onClick={() => document.getElementById('welcome-workflow')?.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})}>See the workflow <ArrowDown size={16} /></button>
            </div>
          </div>
          <div className="welcome-illustration">
            <LedgerLight />
            <div className="welcome-diagram">
              <p className="page-eyebrow">Illustrative workflow</p>
              <div className="welcome-sources"><span><FileText size={19} /> Invoice register</span><span><Landmark size={19} /> Bank statement</span></div>
              <div className="welcome-join"><GitMerge size={23} aria-hidden="true" /></div>
              <div className="welcome-result" aria-live="polite">
                <strong>{view === 'matched' ? 'Confirmed match' : 'Discrepancy for review'}</strong>
                <p>{view === 'matched' ? 'A bank payment is allocated to an invoice.' : 'Compare the invoice balance with the recorded payment before resolving the case.'}</p>
              </div>
              <div className="welcome-switch">
                <button type="button" className="dashboard-button" aria-pressed={view === 'matched'} onClick={() => setView('matched')}>Matched</button>
                <button type="button" className="dashboard-button" aria-pressed={view === 'review'} onClick={() => setView('review')}>Needs review</button>
              </div>
            </div>
          </div>
        </section>
        <section id="welcome-workflow" className="welcome-workflow" aria-labelledby="workflow-title">
          <h2 id="workflow-title">From documents to decisions</h2>
          <div>
            <article><FileText size={22} /><h3>Bring the source files</h3><p>Add the invoice register and a bank statement for the same period.</p></article>
            <article><GitMerge size={22} /><h3>Review the differences</h3><p>Compare confirmed allocations, short payments and the underlying evidence.</p></article>
            <article><MessageSquareText size={22} /><h3>Prepare the follow-up</h3><p>Generate a draft from the record, then review and edit it before sharing.</p></article>
          </div>
          <a className="dashboard-button primary-button" href="#overview">Open FinVerity <ArrowRight size={16} /></a>
        </section>
      </main>
    </div>
  );
}
