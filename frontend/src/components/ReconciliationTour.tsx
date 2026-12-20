import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, FileText, Landmark, MessageSquareText, Pause, Play } from 'lucide-react';
import './reconciliation-tour.css';

const storageKey = 'finverity-reconciliation-tour-v1';
let seenInSession = false;

export function hasSeenTour() {
  try { return seenInSession || localStorage.getItem(storageKey) === 'seen'; }
  catch { return seenInSession; }
}

const steps = [
  { title: 'Bring your files together', text: 'Choose a bank statement and an invoice register for the same period.' },
  { title: 'Check matched payments', text: 'A bank credit covers invoice INV-1042 in full. Open the match to inspect its evidence.' },
  { title: 'Review a short payment', text: 'INV-1043 still has a balance. Review the payment before drafting a follow-up.' },
  { title: 'See the whole run', text: 'One invoice is paid and one needs review. Next, choose your own files.' },
];

function TourScene({ index }: { index: number }) {
  if (index === 3) return (
    <div className="tour-summary">
      <div><FileText />2 invoices</div>
      <div><Check />1 paid</div>
      <div><MessageSquareText />1 to review</div>
    </div>
  );

  const short = index === 2;
  return (
    <div className="tour-pair">
      <div>
        <FileText />
        <span>{index ? (short ? 'INV-1043' : 'INV-1042') : 'Invoice register'}</span>
        <strong>{index ? '₹28,000' : 'Invoices.json'}</strong>
      </div>
      <div>
        <Landmark />
        <span>{index ? 'Bank credit' : 'Bank statement'}</span>
        <strong>{index ? (short ? '₹21,000' : '₹28,000') : 'Credits.csv'}</strong>
      </div>
      <strong className="tour-result">
        {short ? <MessageSquareText size={16} /> : <Check size={16} />}
        {short ? '₹7,000 outstanding' : index ? 'Paid in full' : 'Both files selected'}
      </strong>
    </div>
  );
}

export function ReconciliationTour({ onFinish }: { onFinish: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden, setHidden] = useState(document.hidden);
  const last = index === steps.length - 1;
  const stopped = paused || hidden;

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      modal.close();
    };
  }, []);

  function finish() {
    seenInSession = true;
    try { localStorage.setItem(storageKey, 'seen'); } catch { /* Session fallback above. */ }
    dialog.current?.close();
    onFinish();
  }

  return (
    <dialog ref={dialog} className="reconciliation-tour" aria-labelledby="tour-title" data-lenis-prevent
      data-stopped={stopped} onCancel={event => { event.preventDefault(); finish(); }}>
      <header>
        <span>Sample reconciliation · {index + 1} / {steps.length}</span>
        <button type="button" onClick={finish}>Skip demo</button>
      </header>
      <div className="tour-progress" key={index} aria-hidden="true">
        {steps.map((step, i) => (
          <span key={step.title} data-state={i < index ? 'done' : i === index ? 'active' : 'waiting'}>
            <i onAnimationEnd={() => {
              if (i !== index || stopped) return;
              if (last) finish();
              else setIndex(index + 1);
            }} />
          </span>
        ))}
      </div>
      <div className="tour-stage" key={steps[index].title}><TourScene index={index} /></div>
      <div className="tour-copy" aria-live="polite" aria-atomic="true">
        <h2 id="tour-title">{steps[index].title}</h2>
        <p>{steps[index].text}</p>
      </div>
      <footer>
        <button type="button" disabled={!index} aria-label="Previous step" onClick={() => setIndex(index - 1)}><ChevronLeft size={19} /></button>
        <button type="button" aria-label={paused ? 'Play demo' : 'Pause demo'} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
        <button type="button" onClick={() => last ? finish() : setIndex(index + 1)}>
          {last ? 'Choose files' : 'Next'} <ArrowRight size={16} />
        </button>
      </footer>
    </dialog>
  );
}
