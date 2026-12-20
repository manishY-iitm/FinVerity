import { ChangeEvent, DragEvent, FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (invoicesFile: File, bankFile: File) => Promise<void>;
  isSubmitting: boolean;
  error: string | null;
}

interface DropZoneProps {
  id: string;
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  icon: 'invoices' | 'bank';
  onFileSelect: (file: File | null) => void;
}

function FileDropZone({ id, label, hint, accept, file, icon, onFileSelect }: DropZoneProps) {
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onFileSelect(dropped);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    onFileSelect(picked);
    e.target.value = '';
  };

  const Icon = icon === 'invoices' ? FileText : FileSpreadsheet;

  return (
    <div>
      <span className="mb-1.5 block text-xs font-semibold text-slate-700">{label}</span>
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed p-3.5 transition-colors ${
          file
            ? 'border-emerald-300 bg-emerald-50/50'
            : dragging
              ? 'border-indigo-400 bg-indigo-50/60'
              : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
              file ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-500 shadow-2xs ring-1 ring-slate-200'
            }`}
          >
            {file ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">
              {file ? file.name : 'Choose a file or drag & drop'}
            </p>
            <p className="text-xs text-slate-500">
              {file ? `${(file.size / 1024).toFixed(1)} KB` : hint}
            </p>
          </div>
        </div>

        {file ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onFileSelect(null);
            }}
            aria-label={`Remove ${label}`}
            className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <span className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs">
            Browse
          </span>
        )}
        <input
          id={id}
          type="file"
          accept={accept}
          onChange={handleChange}
          className="sr-only"
        />
      </label>
    </div>
  );
}

export function UploadModal({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting,
  error,
}: UploadModalProps) {
  const [invoicesFile, setInvoicesFile] = useState<File | null>(null);
  const [bankFile, setBankFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalError(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!invoicesFile || !bankFile) {
      setLocalError('Select both an invoices file and a bank statement file to reconcile.');
      return;
    }
    setLocalError(null);
    await onSubmit(invoicesFile, bankFile);
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div
        className="animate-backdrop-in fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
      />

      <form
        onSubmit={handleSubmit}
        className="animate-modal-in relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="upload-modal-title" className="text-base font-semibold text-slate-900">
              Upload Reconciliation Files
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Files are sent to <span className="font-mono text-[11px]">POST /api/reconcile</span>{' '}
              for deterministic matching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close upload modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <FileDropZone
            id="invoices-file-input"
            label="Invoices File (invoices_file)"
            hint="JSON, CSV, PDF, PNG, JPEG, or WebP · max 5 MiB / 250 rows"
            accept=".json,.csv,.pdf,.png,.jpg,.jpeg,.webp"
            file={invoicesFile}
            icon="invoices"
            onFileSelect={setInvoicesFile}
          />

          <FileDropZone
            id="bank-file-input"
            label="Bank Statement File (bank_file)"
            hint="CSV, XLSX, JSON, PDF, PNG, JPEG, or WebP · max 5 MiB / 250 rows"
            accept=".csv,.xlsx,.json,.pdf,.png,.jpg,.jpeg,.webp"
            file={bankFile}
            icon="bank"
            onFileSelect={setBankFile}
          />

          {displayError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayError}</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || !invoicesFile || !bankFile}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>{isSubmitting ? 'Reconciling…' : 'Run Reconciliation'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
