import { ArrowRightLeft, FileStack, ScanSearch } from 'lucide-react';

const steps = [
  { Icon: FileStack, title: 'Bring your files', description: 'Upload an invoice register and the corresponding bank statement, or load the demo batch.' },
  { Icon: ArrowRightLeft, title: 'See what matches', description: 'Compare invoices and bank credits, including combined payments and likely TDS deductions.' },
  { Icon: ScanSearch, title: 'Review exceptions', description: 'Open a record to see the calculation and draft a follow-up when needed.' },
];

export function EmptyState() {
  return (
    <section className="dashboard-section" aria-labelledby="getting-started">
      <div className="section-heading">
        <h2 id="getting-started">Start a reconciliation</h2>
        <p>Your results will appear here after you run a batch.</p>
      </div>
      <ol className="workflow-grid">
        {steps.map(({ Icon, title, description }) => (
          <li key={title} className="dashboard-panel workflow-step">
            <span className="metric-icon"><Icon size={19} aria-hidden="true" /></span>
            <h3>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
