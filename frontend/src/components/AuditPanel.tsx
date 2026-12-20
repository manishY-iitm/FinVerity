import { FileCheck2, History, ShieldCheck } from 'lucide-react';
import { AuditEvent, DocumentRecord } from '../types/contract';

interface AuditPanelProps {
  documents: DocumentRecord[];
  events: AuditEvent[];
  eventsUnavailable?: boolean;
}

const ACTION_COLOR: Record<string, string> = {
  UPLOADED: 'bg-slate-100 text-slate-700 border-slate-200',
  MATCHED: 'bg-sky-50 text-sky-700 border-sky-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  OVERRIDDEN: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DRAFT_CREATED: 'bg-violet-50 text-violet-700 border-violet-200',
  EXPORTED: 'bg-amber-50 text-amber-800 border-amber-200',
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AuditPanel({ documents, events, eventsUnavailable }: AuditPanelProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Uploaded Documents & Security Provenance */}
      <section className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <FileCheck2 className="h-4 w-4 text-emerald-600" />
          Verified Source Documents
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Magic-byte checked &amp; SHA-256 deduplicated
        </p>

        <div className="mt-3 space-y-2.5">
          {documents.length === 0 ? (
            <p className="text-xs text-slate-500">No documents attached to this run.</p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-slate-900">
                    {doc.original_name}
                  </span>
                  <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-slate-600 ring-1 ring-slate-200">
                    {doc.parse_method}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                  <span>{doc.doc_type === 'INVOICE_FILE' ? 'Invoices' : 'Bank Statement'}</span>
                  <span>{(doc.byte_size / 1024).toFixed(1)} KB</span>
                  {doc.page_count ? <span>{doc.page_count}p</span> : null}
                </div>
                <p
                  className="mt-1.5 truncate font-mono text-[10px] text-slate-400"
                  title={doc.sha256}
                >
                  SHA-256: {doc.sha256.slice(0, 20)}…
                </p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Immutable Audit Log */}
      <section className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <History className="h-4 w-4 text-indigo-600" />
              Immutable Audit Trail
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Append-only log of uploads, deterministic matches, human reviews, drafts, and exports
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
            <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
            {events.length} events
          </span>
        </div>

        <div data-lenis-prevent className="mt-3 max-h-[420px] divide-y divide-slate-100 overflow-y-auto pr-1">
          {events.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">{eventsUnavailable ? 'Audit events could not be loaded.' : 'No audit events recorded yet.'}</p>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        ACTION_COLOR[ev.action] || 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {ev.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{ev.actor}</span>
                  </div>
                  {ev.note ? (
                    <p className="mt-1 text-slate-700">{ev.note}</p>
                  ) : null}
                </div>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                  {formatTime(ev.created_at)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
