import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import {
  FollowUpLanguage,
  FollowUpResponse,
  FollowUpTone,
  ReconciliationResult,
  ReconciliationResultV2,
} from '../types/contract';
import { generateFollowUp, generateFollowUpV2 } from '../lib/api';
import { getSafeWhatsAppHref, isMsmeOverdue } from '../lib/format';

interface FollowUpGeneratorProps {
  record: ReconciliationResult | ReconciliationResultV2;
  onDraftSaved?: () => void;
}

const TONE_OPTIONS: Array<{ value: FollowUpTone; label: string }> = [
  { value: 'polite', label: 'Polite' },
  { value: 'firm', label: 'Firm' },
  { value: 'msme_45day', label: '45-Day MSME Rule' },
];

const LANGUAGE_OPTIONS: Array<{ value: FollowUpLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hinglish', label: 'Hinglish' },
];

export function FollowUpGenerator({ record, onDraftSaved }: FollowUpGeneratorProps) {
  const defaultTone: FollowUpTone = isMsmeOverdue(record.days_overdue)
    ? 'msme_45day'
    : 'polite';

  const [tone, setTone] = useState<FollowUpTone>(defaultTone);
  const [language, setLanguage] = useState<FollowUpLanguage>('en');
  const [activeChannel, setActiveChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [draft, setDraft] = useState<FollowUpResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Reset generator state whenever user switches to another row
  useEffect(() => {
    setTone(isMsmeOverdue(record.days_overdue) ? 'msme_45day' : 'polite');
    setLanguage('en');
    setActiveChannel('whatsapp');
    setDraft(null);
    setError(null);
    setCopied(false);
  }, [record.result_id, record.days_overdue]);

  const handleGenerate = async () => {
    setIsLoading(true);
    setError(null);
    setCopied(false);

    try {
      const response =
        'db_id' in record && record.db_id
          ? await generateFollowUpV2(record.db_id, tone, language)
          : await generateFollowUp({
              result_id: record.result_id,
              buyer_name: record.buyer_name,
              invoice_ids: record.invoice_ids,
              status: record.status,
              amount_expected: record.amount_expected,
              amount_received: record.amount_received,
              variance_amount: record.variance_amount,
              utr: record.utr,
              days_overdue: record.days_overdue,
              tone,
              language,
            });
      setDraft(response);
      if ('db_id' in record && record.db_id && onDraftSaved) {
        onDraftSaved();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate follow-up message. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const textToCopy = draft
    ? activeChannel === 'whatsapp'
      ? draft.whatsapp_text
      : `Subject: ${draft.subject}\n\n${draft.email_text}`
    : '';

  const handleCopy = async () => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard copy failed. Select the text manually.');
    }
  };

  const safeWaHref = getSafeWhatsAppHref(draft?.wa_link);

  return (
    <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Follow-Up Generator
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Draft buyer-ready WhatsApp &amp; email messages via{' '}
            <span className="font-mono text-[11px] text-slate-600">/api/followup</span>
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Tone
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {TONE_OPTIONS.map((opt) => {
              const selected = tone === opt.value;
              const isMsme = opt.value === 'msme_45day';
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTone(opt.value)}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    selected
                      ? isMsme
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Language
            </p>
            <div className="inline-flex gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {LANGUAGE_OPTIONS.map((opt) => {
                const selected = language === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLanguage(opt.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{isLoading ? 'Drafting…' : draft ? 'Regenerate' : 'Generate Draft'}</span>
          </button>
        </div>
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

      {draft ? (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setActiveChannel('whatsapp')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeChannel === 'whatsapp'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                WhatsApp
              </button>
              <button
                type="button"
                onClick={() => setActiveChannel('email')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeChannel === 'email'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Mail className="h-3.5 w-3.5 text-indigo-600" />
                Email
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-500" />
                    Copy
                  </>
                )}
              </button>

              {safeWaHref ? (
                <a
                  href={safeWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Open in WhatsApp
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
              ) : null}
            </div>
          </div>

          {activeChannel === 'email' ? (
            <div className="rounded-md bg-slate-50 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-500">Subject: </span>
              <span className="font-medium text-slate-900">{draft.subject}</span>
            </div>
          ) : null}

          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-slate-50/60 p-3 font-sans text-[13px] leading-relaxed text-slate-800">
            {activeChannel === 'whatsapp' ? draft.whatsapp_text : draft.email_text}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
