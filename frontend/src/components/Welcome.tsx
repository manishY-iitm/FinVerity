import { useState } from 'react';
import { ArrowDown, ArrowDownRight, RotateCw, ArrowRight, ArrowUpRight, Check, FileText, Landmark, Pause, Play, ShieldCheck, Waves } from 'lucide-react';
import { LedgerParticleField, type LedgerScene } from './LedgerParticleField';
import '@fontsource/anton/latin-400.css';
import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/newsreader/wght-italic.css';
import footerCoins from '../assets/footer-coins.webp';
import './welcome.css';

const projectUrl = 'https://github.com/manishY-iitm/FinVerity';

const workflow = [
  {
    label: 'Match payments',
    title: 'Bring the ledger and bank statement together.',
    description: 'Upload the invoice register and the corresponding bank statement. FinVerity records confirmed allocations and holds uncertain matches for review.',
    href: '#bank',
    action: 'Upload documents',
    example: 'Confirmed allocation',
    entries: [['Invoice', 'INV-1042'], ['Invoice total', '₹28,000'], ['Bank credit', '₹28,000']],
  },
  {
    label: 'Investigate discrepancies',
    title: 'See where the numbers stopped agreeing.',
    description: 'Find short payments, missing invoices, and unallocated credits. Open the source evidence before confirming or correcting a match.',
    href: '#exceptions',
    action: 'Open discrepancies',
    example: 'Short payment',
    entries: [['Invoice', 'INV-1042'], ['Invoice total', '₹28,000'], ['Bank credit', '₹21,000'], ['Outstanding', '₹7,000']],
  },
  {
    label: 'Draft a follow-up',
    title: 'Ask the buyer about the difference.',
    description: 'Generate a message from the reconciliation record, then edit it and review the recipient before sharing it by email or WhatsApp.',
    href: '#follow-ups',
    action: 'Open follow-ups',
    example: 'Draft for review',
    entries: [['Invoice', 'INV-1042'], ['Subject', 'Confirm the remaining payment'], ['Draft', 'Could you confirm the expected payment date for the remaining ₹7,000?']],
  },
];

function scrollToWorkflow(paused: boolean) {
  const section = document.getElementById('landing-workflow');
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ behavior: paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

export function Welcome({ onStart }: { onStart: () => void }) {
  function startReconciliation(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onStart();
  }

  const [active, setActive] = useState(0);
  const scene: LedgerScene = active === 0 ? 'all' : active === 1 ? 'review' : 'matched';
  const [paused, setPaused] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [card, setCard] = useState<{ side: 0 | 1; faces: (number | null)[] }>({
    side: 0, faces: [null, 0],
  });
  const flipped = card.faces[card.side] !== null;

  function showCard(record: number | null) {
    setCard(previous => {
      if (previous.faces[previous.side] === record) return previous;
      const side = previous.side === 0 ? 1 : 0;
      const faces = [...previous.faces];
      faces[side] = record;
      return { side, faces };
    });
  }

  return (
    <div className="editorial-landing">
      <header className="editorial-header">
        <a className="editorial-brand" href="#welcome" aria-label="FinVerity home">
          <ShieldCheck size={24} strokeWidth={1.6} aria-hidden="true" /> FinVerity
        </a>
        <button className="editorial-header-link" type="button" onClick={() => scrollToWorkflow(paused)}>How it works</button>
        <a className="editorial-workspace" href="#overview">Open workspace <ArrowDownRight size={17} aria-hidden="true" /></a>
      </header>

      <main className="editorial-main" data-paused={paused}>
        <section className="editorial-hero" aria-labelledby="page-title">
          <LedgerParticleField scene={scene} paused={paused} pulse={pulse} />
          <div className="editorial-hero-inner">
            <div className="kinetic-brand" aria-hidden="true"
              onPointerMove={event => {
                if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                const box = event.currentTarget.getBoundingClientRect();
                const position = (event.clientX - box.left) / box.width;
                Array.from(event.currentTarget.children).forEach((letter, index) => {
                  const distance = Math.abs((index + 0.5) / 9 - position);
                  (letter as HTMLElement).style.setProperty('--pull', String(Math.max(0, 1 - distance * 4)));
                });
              }}
              onPointerLeave={event => Array.from(event.currentTarget.children).forEach(letter => letter.removeAttribute('style'))}>
              {'FINVERITY'.split('').map((letter, index) => <span key={index}>{letter}</span>)}
            </div>
            <h1 id="page-title" tabIndex={-1}>Every payment, accounted for.</h1>
            <p>Match invoices to bank credits, investigate gaps and draft follow-ups.</p>
            <a className="editorial-button" href="#bank" onClick={startReconciliation}>Start reconciliation <ArrowRight size={17} aria-hidden="true" /></a>
          </div>
          <div className="editorial-hero-note">
            <button className="editorial-text-button" type="button" onClick={() => scrollToWorkflow(paused)}><ArrowDown size={16} /> Explore the workflow</button>
            <div className="editorial-motion-actions">
              <button type="button" className="editorial-motion-toggle" title="Send a ripple" aria-label="Send a ripple" disabled={paused} onClick={() => setPulse((current) => current + 1)}><Waves size={16} aria-hidden="true" /></button>
              <button type="button" className="editorial-motion-toggle" aria-label={paused ? 'Play motion' : 'Pause motion'} onClick={() => setPaused(!paused)}>
                {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </section>

        <section id="landing-workflow" className="editorial-workflow" tabIndex={-1} aria-label="Explore the workflow">
          <div className="editorial-workflow-inner">
            <div className="editorial-step-nav" role="group" aria-label="Choose a workflow step">
              {workflow.map(({ label }, index) => (
                <button key={label} type="button" aria-pressed={index === active} aria-controls="editorial-step" onClick={() => { setActive(index); showCard(index === 0 ? null : index); }}>
                  <span>{label}</span><ArrowDownRight size={17} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="editorial-step" id="editorial-step">
              <div className="workflow-copy" aria-live="polite">
                {workflow.map((item, index) => (
                  <div key={item.label} aria-hidden={index !== active}>
                    <h2>{item.title}</h2>
                    <p>{item.description}</p>
                    <a className="editorial-text-button" href={item.href} tabIndex={index === active ? 0 : -1}>
                      {item.action} <ArrowRight size={17} aria-hidden="true" />
                    </a>
                  </div>
                ))}
              </div>
              <button className="proof-flip" type="button" aria-pressed={flipped} data-side={card.side} onClick={() => showCard(flipped ? null : active)}>
                <span className="proof-ticket">
                  {card.faces.map((record, side) => (
                    <span key={side} className={side === 0 ? 'proof-face' : 'proof-face proof-back'} aria-hidden={side !== card.side}>
                      {record === null ? (
                        <>
                          <FileText size={32} /><small>Illustrative invoice</small>
                          <strong>₹28,000</strong><span>INV-1042</span>
                        </>
                      ) : (
                        <>
                          <Landmark size={28} /><small>Illustrative record</small>
                          <b>{record === 0 && <Check size={17} />}{workflow[record].example}</b>
                          {workflow[record].entries.map(([label, value]) => (
                            <span className="proof-line" key={label}><span>{label}</span><span>{value}</span></span>
                          ))}
                        </>
                      )}
                    </span>
                  ))}
                </span>
                <span className="proof-hint"><RotateCw size={15} /> {flipped ? 'Show invoice' : active === 2 ? 'Show draft' : 'Show payment'}</span>
              </button>
            </div>
          </div>
        </section>

      </main>
      <footer className="editorial-footer" data-paused={paused} aria-labelledby="editorial-closing-heading">
        <img className="editorial-footer-art" src={footerCoins} alt="" loading="lazy" decoding="async" />
        <div className="editorial-closing">
          <h2 id="editorial-closing-heading">Ready to reconcile?</h2>
          <a className="editorial-button" href="#bank" onClick={startReconciliation}>Start reconciliation <ArrowRight size={17} aria-hidden="true" /></a>
        </div>
        <div className="editorial-footer-wordmark" role="img" aria-label="FinVerity">
          <ShieldCheck strokeWidth={1.4} aria-hidden="true" />
          <span aria-hidden="true">FINVERITY</span>
        </div>
        <div className="editorial-footer-details">
          <nav className="editorial-footer-nav" aria-label="Footer">
            <div>
              <h3>Product</h3>
              <ul>
                <li><a href="#overview">Open workspace</a></li>
                <li><a href="#reconciliation">Payment reconciliation</a></li>
                <li><a href="#reports">Reports &amp; analytics</a></li>
              </ul>
            </div>
            <div>
              <h3>Resources</h3>
              <ul>
                <li><button type="button" onClick={() => scrollToWorkflow(paused)}>How it works</button></li>
                <li><a href={projectUrl}>GitHub repository <ArrowUpRight size={14} aria-hidden="true" /></a></li>
              </ul>
            </div>
            <div>
              <h3>Contact</h3>
              <ul>
                <li><a href={`${projectUrl}/issues`}>Get help on GitHub <ArrowUpRight size={14} aria-hidden="true" /></a></li>
                <li><a href={`${projectUrl}/issues/new`}>Report an issue <ArrowUpRight size={14} aria-hidden="true" /></a></li>
              </ul>
            </div>
          </nav>
          <p className="editorial-footer-copyright">© {new Date().getFullYear()} FinVerity</p>
        </div>
      </footer>
    </div>
  );
}
