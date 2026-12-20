import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { ReconciliationResultV2, ReviewAction, ReviewState } from '../types/contract';
import { submitReviewV2 } from '../lib/api';

interface ReviewControlsProps {
  record: ReconciliationResultV2;
  onUpdated: (updated: ReconciliationResultV2) => void;
}

const REVIEW_BADGE: Record<ReviewState, string> = {
  AUTO_APPROVED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  APPROVED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  PENDING_REVIEW: 'border-amber-200 bg-amber-50 text-amber-800',
  REJECTED: 'border-rose-200 bg-rose-50 text-rose-700',
  OVERRIDDEN: 'border-indigo-200 bg-indigo-50 text-indigo-700',
};

export function ReviewControls({ record, onUpdated }: ReviewControlsProps) {
  const [note, setNote] = useState('');
  const [overrideIds, setOverrideIds] = useState(record.invoice_ids.join(', '));
  const [showOverride, setShowOverride] = useState(false);
  const [isSaving, setIsSaving] = useState<ReviewAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedLabel, setSavedLabel] = useState<string | null>(null);

  const handleAction = async (action: ReviewAction) => {
    setIsSaving(action);
    setError(null);
    setSavedLabel(null);
    try {
      const parsedOverride =
        action === 'OVERRIDE'
          ? overrideIds
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      const updated = await submitReviewV2(record.db_id, {
        action,
        note: note.trim(),
        actor: 'reviewer:local',
        new_invoice_ids: parsedOverride,
      });
      onUpdated(updated);
      setNote('');
      setShowOverride(false);
      setSavedLabel(`Saved as ${updated.review_state.replace(/_/g, ' ')}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save review action.');
    } finally {
      setIsSaving(null);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-slate-500" />
            Human Review Decision
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Recorded in the immutable audit log · Solver:{' '}
            <span className="font-mono text-[11px] text-slate-700">{record.solver_used}</span>
          </p>
        </div>

        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${REVIEW_BADGE[record.review_state]}`}
        >
          {record.review_state.replace(/_/g, ' ')}
        </span>
      </div>

      {record.flags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {record.flags.map((flag) => (
            <span
              key={flag}
              className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800"
            >
              {flag}
            </span>
          ))}
        </div>
      ) : null}

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={1000}
        aria-label="Review note"
        placeholder="Add optional audit note (e.g., confirmed TDS certificate or payer alias)…"
        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/5"
      />

      {showOverride ? (
        <div className="space-y-1.5 rounded-lg border border-indigo-100 bg-indigo-50/50 p-2.5">
          <label className="block text-[11px] font-semibold text-indigo-900">
            Override Invoice IDs (comma-separated)
          </label>
          <input
            type="text"
            aria-label="Override invoice IDs"
            value={overrideIds}
            onChange={(e) => setOverrideIds(e.target.value)}
            className="h-8 w-full rounded-md border border-indigo-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            placeholder="INV-101, INV-102"
          />
          <button
            type="button"
            disabled={isSaving !== null}
            onClick={() => void handleAction('OVERRIDE')}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSaving === 'OVERRIDE' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save Override
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isSaving !== null}
          onClick={() => void handleAction('APPROVE')}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
        >
          {isSaving === 'APPROVE' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          Approve
        </button>
        <button
          type="button"
          disabled={isSaving !== null}
          onClick={() => void handleAction('REJECT')}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60"
        >
          {isSaving === 'REJECT' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <XCircle className="h-3.5 w-3.5" />
          )}
          Reject
        </button>
        <button
          type="button"
          disabled={isSaving !== null}
          onClick={() => {
            setOverrideIds(record.invoice_ids.join(', '));
            setShowOverride((prev) => !prev);
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          <Edit3 className="h-3.5 w-3.5 text-slate-500" />
          Override
        </button>

        {savedLabel ? (
          <span className="text-xs font-medium text-emerald-700">{savedLabel}</span>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
