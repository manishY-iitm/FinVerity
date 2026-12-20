import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { FileSpreadsheet, FileText, LoaderCircle, Upload, X } from 'lucide-react';

const maxBytes = 5 * 1024 * 1024;
const formats = ['.csv', '.json', '.pdf', '.png', '.jpg', '.jpeg', '.webp'];

interface UploadFormProps {
  onSubmit: (invoice: File, bank: File, label: string) => Promise<boolean>;
  isSubmitting: boolean;
  disabled: boolean;
  supportsExcel: boolean;
  error: string | null;
  onCancel?: () => void;
  onFileChange: () => void;
}

function FileField({ label, file, accept, disabled, Icon, onChange }: {
  label: string;
  file: File | null;
  accept: string[];
  disabled: boolean;
  Icon: typeof FileText;
  onChange: (file: File | null) => void;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);

  return (
    <div className="file-field">
      <label
        htmlFor={id}
        className="upload-dropzone"
        data-dragging={dragging}
        onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const dropped = event.dataTransfer.files[0];
          if (dropped && !disabled) onChange(dropped);
        }}
      >
        <span className="file-icon"><Icon size={21} aria-hidden="true" /></span>
        <span className="file-copy">
          <strong>{label}</strong>
          <small>{file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB` : 'Choose a file or drag it here'}</small>
        </span>
        <span className="browse-label">{file ? 'Replace' : 'Browse'}</span>
        <input
          className="sr-only"
          id={id}
          type="file"
          accept={accept.join(',')}
          disabled={disabled}
          onChange={(event) => {
            const next = event.target.files?.[0];
            if (next) onChange(next);
            event.target.value = '';
          }}
        />
      </label>
      {file && <button type="button" className="text-action remove-file" disabled={disabled} onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`}>Remove</button>}
    </div>
  );
}

export function UploadForm({ onSubmit, isSubmitting, disabled, supportsExcel, error, onCancel, onFileChange }: UploadFormProps) {
  const [invoices, setInvoices] = useState<File | null>(null);
  const [bank, setBank] = useState<File | null>(null);
  const [label, setLabel] = useState('');
  const [validation, setValidation] = useState<string | null>(null);
  const labelId = useId();
  const accepted = supportsExcel ? ['.xlsx', ...formats] : formats;

  function selectFile(file: File | null, save: (value: File | null) => void) {
    onFileChange();
    setValidation(null);
    if (file && !accepted.some((extension) => file.name.toLowerCase().endsWith(extension))) {
      setValidation('Choose a file in one of the supported formats.');
      return;
    }
    if (file && file.size > maxBytes) {
      setValidation('Each file must be 5 MiB or smaller.');
      return;
    }
    save(file);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invoices || !bank || disabled) return;
    if (label.trim() === 'Synthetic MSME Demo Batch') {
      setValidation('Choose a different name. This name is reserved for the demo run.');
      return;
    }
    setValidation(null);
    if (await onSubmit(invoices, bank, label)) {
      setInvoices(null);
      setBank(null);
      setLabel('');
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="bank-upload-form">
      <div className="upload-file-grid">
        <FileField label="Invoice register" file={invoices} accept={accepted} disabled={disabled} Icon={FileText} onChange={(file) => selectFile(file, setInvoices)} />
        <FileField label="Bank statement" file={bank} accept={accepted} disabled={disabled} Icon={FileSpreadsheet} onChange={(file) => selectFile(file, setBank)} />
      </div>
      <p className="upload-formats">{supportsExcel && 'XLSX, '}CSV, JSON, PDF, PNG, JPEG or WebP. Up to 5 MiB per file.</p>
      <label className="upload-run-name" htmlFor={labelId}>Run name <span>Optional</span>
        <input id={labelId} type="text" maxLength={180} value={label} disabled={disabled} placeholder="e.g. December close" onChange={(event) => { setLabel(event.target.value); setValidation(null); }} />
      </label>
      {(validation || error) && <p className="inline-message" role="alert">{validation || error}</p>}
      <div className="upload-actions">
        {onCancel && <button type="button" className="dashboard-button" disabled={disabled} onClick={onCancel}>Cancel</button>}
        <button className="dashboard-button primary-button" type="submit" disabled={disabled || !invoices || !bank}>
          {isSubmitting ? <LoaderCircle size={16} className="animate-spin" /> : <Upload size={16} />}
          {isSubmitting ? 'Reconciling…' : 'Run reconciliation'}
        </button>
      </div>
    </form>
  );
}

export function UploadModal({ isOpen, onClose, ...form }: UploadFormProps & { isOpen: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!isOpen) return;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !form.isSubmitting) onClose();
    };
    window.addEventListener('keydown', dismissOnEscape);
    return () => window.removeEventListener('keydown', dismissOnEscape);
  }, [isOpen, form.isSubmitting, onClose]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" data-lenis-prevent role="dialog" aria-modal="true" aria-labelledby="upload-dialog-title">
      <div className="animate-backdrop-in fixed inset-0 bg-slate-900/35" onClick={() => { if (!form.isSubmitting) onClose(); }} />
      <div className="dashboard-panel animate-modal-in relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto overscroll-contain shadow-2xl">
        <header className="panel-heading">
          <div><h2 id="upload-dialog-title">New reconciliation run</h2><p>Add an invoice register and its corresponding bank statement.</p></div>
          <button type="button" className="icon-button" data-dialog-focus aria-label="Close upload dialog" disabled={form.isSubmitting} onClick={onClose}><X size={20} /></button>
        </header>
        <UploadForm {...form} onCancel={onClose} />
      </div>
    </div>
  );
}
