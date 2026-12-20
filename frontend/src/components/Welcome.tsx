import { useState } from 'react';
import { ArrowDown, ArrowDownRight, ArrowRight, Check, FileText, Landmark, Pause, Play, ShieldCheck, Waves } from 'lucide-react';
import { LedgerParticleField, type LedgerScene } from './LedgerParticleField';
import ledgerFold from '../assets/ledger-fold.webp';
import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/newsreader/wght-italic.css';
import './welcome.css';

const scenes: { key: LedgerScene; label: string; description: string }[] = [
  { key: 'all', label: 'All records', description: 'Start with invoices and bank credits in one run.' },
  { key: 'matched', label: 'Confirmed matches', description: 'See which payments have been allocated to an invoice.' },
  { key: 'review', label: 'Needs review', description: 'Bring short payments and unresolved credits into focus.' },
];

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

function scrollToWorkflow() {
  const section = document.getElementById('landing-workflow');
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

export function Welcome() {
  const [active, setActive] = useState(0);
  const [scene, setScene] = useState<LedgerScene>('all');
  const [paused, setPaused] = useState(false);
  const [pulse, setPulse] = useState(0);
  const step = workflow[active];

  return (
    <div className="editorial-landing">
      <header className="editorial-header">
        <a className="editorial-brand" href="#welcome" aria-label="FinVerity home">
          <ShieldCheck size={24} strokeWidth={1.6} aria-hidden="true" /> FinVerity
        </a>
        <button className="editorial-header-link" type="button" onClick={scrollToWorkflow}>How it works</button>
        <a className="editorial-workspace" href="#overview">Open workspace <ArrowDownRight size={17} aria-hidden="true" /></a>
      </header>

      <main className="editorial-main">
        <section className="editorial-hero" aria-labelledby="page-title">
          <LedgerParticleField scene={scene} paused={paused} pulse={pulse} />
          <div className="editorial-hero-inner">
            <div className="editorial-hero-copy">
              <p className="editorial-kicker">Invoice &amp; payment reconciliation</p>
              <h1 id="page-title" tabIndex={-1}>Make the<br /><em>books agree.</em></h1>
              <p className="editorial-summary">Match invoices to bank payments. See what’s missing, find the evidence, and follow up with confidence.</p>
              <div className="editorial-hero-actions">
                <a className="editorial-button" href="#bank">Start reconciliation <ArrowRight size={17} aria-hidden="true" /></a>
                <button className="editorial-text-button" type="button" onClick={scrollToWorkflow}>See how it works <ArrowDown size={16} aria-hidden="true" /></button>
              </div>
            </div>
          </div>
          <div className="editorial-hero-note">
            <div className="editorial-scenes">
              <div role="group" aria-label="Explore reconciliation records">
                {scenes.map(({ key, label }) => (
                  <button key={key} className="editorial-scene-button" type="button" onClick={() => setScene(key)} aria-pressed={scene === key}>
                    <span className="editorial-scene-dot" aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
              <p role="status">{scenes.find(({ key }) => scene === key)?.description}</p>
            </div>
            <div className="editorial-motion-actions">
              <button type="button" className="editorial-motion-toggle editorial-pulse" disabled={paused} onClick={() => setPulse((current) => current + 1)}><Waves size={16} aria-hidden="true" /> Send a ripple</button>
              <button type="button" className="editorial-motion-toggle" onClick={() => setPaused(!paused)}>
                {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
                {paused ? 'Play motion' : 'Pause motion'}
              </button>
            </div>
          </div>
        </section>

        <section className="editorial-intro" aria-labelledby="editorial-intro-heading">
          <div>
            <p className="editorial-kicker">The reconciliation workflow</p>
            <h2 id="editorial-intro-heading">Every payment has a paper trail.</h2>
            <p>FinVerity connects the records and shows where they agree, where they don’t, and what needs a human decision.</p>
          </div>
          <figure className="editorial-art">
            <img src={ledgerFold} alt="Interwoven ivory and rust-orange ledger sheets folded into a ribbon" width="1200" height="1200" loading="lazy" decoding="async" />
          </figure>
        </section>

        <section id="landing-workflow" className="editorial-workflow" tabIndex={-1} aria-label="Explore the workflow">
          <div className="editorial-workflow-inner">
            <div className="editorial-step-nav" aria-label="Choose a workflow step">
              {workflow.map(({ label }, index) => (
                <button key={label} type="button" aria-pressed={index === active} aria-controls="editorial-step" onClick={() => setActive(index)}>
                  <span>{label}</span><ArrowDownRight size={17} aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="editorial-step" id="editorial-step" aria-live="polite" key={active}>
              <div>
                <h2>{step.title}</h2>
                <p>{step.description}</p>
                <a className="editorial-text-button" href={step.href}>{step.action} <ArrowRight size={17} aria-hidden="true" /></a>
              </div>
              <article className="editorial-proof" aria-label="Illustrative reconciliation record">
                <div className="editorial-proof-sources"><FileText size={17} aria-hidden="true" /><span /><Landmark size={18} aria-hidden="true" /></div>
                <p className="editorial-kicker">Illustrative record</p>
                <h3>{active === 0 && <Check size={20} aria-hidden="true" />}{step.example}</h3>
                <dl>{step.entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              </article>
            </div>
          </div>
        </section>

        <section className="editorial-closing" aria-labelledby="editorial-closing-heading">
          <h2 id="editorial-closing-heading">Start with the records you already have.</h2>
          <a className="editorial-button" href="#bank">Start reconciliation <ArrowRight size={17} aria-hidden="true" /></a>
        </section>
      </main>
      <footer className="editorial-footer">
        <a className="editorial-brand" href="#welcome"><ShieldCheck size={21} strokeWidth={1.6} aria-hidden="true" /> FinVerity</a>
        <a className="editorial-text-button" href="#overview">Open workspace <ArrowRight size={16} aria-hidden="true" /></a>
      </footer>
    </div>
  );
}
