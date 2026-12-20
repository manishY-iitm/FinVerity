import { FileCheck2, History } from 'lucide-react';
import type { AuditEvent, DocumentRecord } from '../types/contract';

interface AuditPanelProps {
  documents: DocumentRecord[];
  events: AuditEvent[];
  eventsUnavailable?: boolean;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AuditPanel({ documents, events, eventsUnavailable }: AuditPanelProps) {
  return (
    <section className="dashboard-panel workspace-workbench" aria-labelledby="run-activity-title">
      <header className="panel-heading">
        <div><h2 id="run-activity-title">Run activity</h2><p>Source documents and recorded changes for the active run.</p></div>
      </header>
      <div className="workspace-split audit-workspace">
        <section className="audit-sources" aria-labelledby="audit-sources-title">
          <h3 id="audit-sources-title"><FileCheck2 size={17} aria-hidden="true" /> Source documents</h3>
          {documents.length === 0 ? <p className="audit-source-note">No documents attached to this run.</p> : (
            <ul>
              {documents.map((doc) => (
                <li key={doc.id}>
                  <strong>{doc.original_name}</strong>
                  <p>{doc.doc_type === 'INVOICE_FILE' ? 'Invoices' : 'Bank statement'} · {(doc.byte_size / 1024).toFixed(1)} KB{doc.page_count ? ` · ${doc.page_count} pages` : ''}</p>
                  <p>{doc.parse_method.replace(/_/g, ' ')} · {doc.status.replace(/_/g, ' ')}</p>
                  <details>
                    <summary>SHA-256 fingerprint</summary>
                    <code>{doc.sha256}</code>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="workspace-inline-evidence" aria-labelledby="audit-trail-title">
          <div className="workspace-evidence-body">
            <header className="audit-trail-heading">
              <h3 id="audit-trail-title"><History size={18} aria-hidden="true" /> Audit trail</h3>
              {!eventsUnavailable && <span>{events.length} {events.length === 1 ? 'event' : 'events'}</span>}
            </header>
            {events.length === 0 ? (
              <p className="metric-note audit-empty">{eventsUnavailable ? 'Audit events could not be loaded.' : 'No audit events recorded yet.'}</p>
            ) : (
              <ul className="audit-events" aria-label="Recorded events" tabIndex={0} data-lenis-prevent>
                {events.map((event) => (
                  <li key={event.id}>
                    <div>
                      <strong data-action={event.action}>{event.action.toLowerCase().replace(/_/g, ' ')}</strong>
                      <span>{event.actor}</span>
                    </div>
                    <time dateTime={event.created_at}>{formatTime(event.created_at)}</time>
                    {event.note && <p>{event.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
