import type { PdfUploadOptions } from '../lib/api';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, FileSpreadsheet, FileText, LoaderCircle, Upload, X } from 'lucide-react';
import { combineInvoiceFiles, MAX_DOCUMENT_BYTES } from '../lib/invoiceFiles';

const formats = ['.csv', '.json', '.pdf', '.png', '.jpg', '.jpeg', '.webp'];

interface UploadFormProps {
  onSubmit: (invoice: File, bank: File, label: string, options?: PdfUploadOptions) => Promise<boolean>;
  isSubmitting: boolean;
  disabled: boolean;
  supportsExcel: boolean;
  error: string | null;
  onCancel?: () => void;
  onFileChange: () => void;
}

function ImagePreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url && <img className="local-image-preview" src={url} alt={`Selected document ${file.name}`} />;
}

function FileField({ label, files, accept, disabled, Icon, multiple, onChange }: {
  label: string;
  files: File[];
  accept: string[];
  disabled: boolean;
  Icon: typeof FileText;
  multiple?: boolean;
  onChange: (files: File[]) => void;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<File | null>(null);

  function receive(next: File[]) {
    if (!next.length || disabled) return;
    setPreview(null);
    const selected = multiple ? [...files, ...next] : next;
    const unique = new Map(selected.map((file) => [`${file.name}:${file.size}:${file.lastModified}`, file]));
    onChange([...unique.values()]);
  }

  return (
    <div className="file-field">
      <label htmlFor={id} className="upload-dropzone" data-dragging={dragging} data-selected={files.length > 0} data-disabled={disabled}
        onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); receive(Array.from(event.dataTransfer.files)); }}
      >
        <span className="file-icon"><Icon size={21} aria-hidden="true" /></span>
        <span className="file-copy"><strong>{label}</strong><small>{multiple ? 'Choose files or drag them here' : 'Choose a file or drag it here'}</small></span>
        <span className="browse-label">{files.length ? (multiple ? 'Add files' : 'Replace') : 'Browse'}</span>
        <input className="sr-only" id={id} type="file" accept={accept.join(',')} multiple={multiple} disabled={disabled}
          onChange={(event) => { receive(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      </label>
      {files.length > 0 && (
        <ul className="upload-file-list">
          {files.map((file, index) => <li key={`${file.name}:${file.size}:${index}`}>
            <span><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB · {disabled ? 'Selected for this request' : 'Ready'}</small></span>
            {['image/png', 'image/jpeg', 'image/webp'].includes(file.type) && <button type="button" className="text-action" aria-expanded={preview === file} onClick={() => setPreview(preview === file ? null : file)}>Preview</button>}
            <button type="button" className="icon-button" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={() => {if (preview === file) setPreview(null); onChange(files.filter((_, item) => index !== item));}}><X size={15} /></button>
          </li>)}
        </ul>
      )}
      {preview && files.includes(preview) && <ImagePreview key={preview.name} file={preview} />}
    </div>
  );
}

export function UploadForm({ onSubmit, isSubmitting, disabled, supportsExcel, error, onCancel, onFileChange, workspace = false }: UploadFormProps & { workspace?: boolean }) {
  const [invoices, setInvoices] = useState<File[]>([]);
  const [bank, setBank] = useState<File[]>([]);
  const [label, setLabel] = useState('');
  const [bankPdfPassword, setBankPdfPassword] = useState('');
  const [invoicePdfPassword, setInvoicePdfPassword] = useState('');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const bankIsPdf = bank[0]?.name.toLowerCase().endsWith('.pdf');
  const invoiceIsPdf = invoices[0]?.name.toLowerCase().endsWith('.pdf');
  const [validation, setValidation] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const labelId = useId();
  const accepted = supportsExcel ? ['.xlsx', ...formats] : formats;
  const formatLabel = `${supportsExcel ? 'XLSX, ' : ''}CSV, JSON, PDF, PNG, JPEG or WebP. Up to 5 MiB per file.`;

  function choose(files: File[], save: (files: File[]) => void, invoiceField: boolean) {
    onFileChange();
    setValidation(null);
    if (files.some((file) => !accepted.some((extension) => file.name.toLowerCase().endsWith(extension)))) {
      setValidation('Choose files in one of the supported formats.');
      return;
    }
    if (files.some(({size}) => size === 0 || size > MAX_DOCUMENT_BYTES)) {
      setValidation('Each file must contain data and be 5 MiB or smaller.');
      return;
    }
    if (!invoiceField && files.length > 1) {
      setValidation('Choose one bank statement for this run.');
      return;
    }
    if (files.length > 1 && !files.every(({name}) => name.toLowerCase().endsWith('.json'))) {
      setValidation('Choose one invoice register, or several JSON registers to combine.');
      return;
    }
    if (invoiceField) setInvoicePdfPassword('');
    else { setBankPdfPassword(''); setStatementFrom(''); setStatementTo(''); }
    save(files);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invoices.length || !bank[0] || disabled || preparing) return;
    if (label.trim() === 'Synthetic MSME Demo Batch') {
      setValidation('Choose a different name. This name is reserved for the demo run.');
      return;
    }
    setValidation(null);
    setPreparing(true);
    try {
      const register = await combineInvoiceFiles(invoices);
      if (await onSubmit(register, bank[0], label, {
        bankPdfPassword: bankIsPdf ? bankPdfPassword : undefined,
        invoicePdfPassword: invoiceIsPdf ? invoicePdfPassword : undefined,
        statementFrom: bankIsPdf ? statementFrom : undefined,
        statementTo: bankIsPdf ? statementTo : undefined,
      })) {
        setInvoices([]); setBank([]); setLabel('');
        setBankPdfPassword(''); setInvoicePdfPassword('');
        setStatementFrom(''); setStatementTo('');
      }
    } catch (failure) {
      setValidation(failure instanceof Error ? failure.message : 'Could not prepare the invoice files.');
    } finally {
      setPreparing(false);
    }
  }

  const selectedSources = Number(invoices.length > 0) + Number(bank.length > 0);
  const invoiceField = <FileField label="Invoice register" files={invoices} accept={accepted} disabled={disabled || preparing} Icon={FileText} multiple onChange={(files) => choose(files, setInvoices, true)} />;
  const bankField = <FileField label="Bank statement" files={bank} accept={accepted} disabled={disabled || preparing} Icon={FileSpreadsheet} onChange={(files) => choose(files, setBank, false)} />;

  return (
    <form onSubmit={(event) => void submit(event)} className={workspace ? 'workspace-split bank-upload-workspace' : 'bank-upload-form'}>
      <div className={workspace ? 'bank-upload-sources' : 'upload-file-grid'}>
        {workspace && <h3>Source files</h3>}
        {workspace ? <>{bankField}{invoiceField}</> : <>{invoiceField}{bankField}</>}
        {workspace && <p className="upload-formats">{formatLabel} Multiple JSON invoice registers can be combined.</p>}
      </div>
      <div className={workspace ? 'workspace-inline-evidence bank-upload-details' : undefined}>
        {workspace ? (
          <>
            <h3>Run details</h3>
            <p className="upload-readiness" data-ready={selectedSources === 2} role="status">
              {selectedSources === 2 && <Check size={15} aria-hidden="true" />}
              {selectedSources === 2 ? 'Both required sources selected' : `${selectedSources} of 2 required sources selected`}
            </p>
          </>
        ) : (
          <p className="upload-formats">{formatLabel} You can combine multiple JSON invoice registers in one run.</p>
        )}
        <label className="upload-run-name" htmlFor={labelId}>Run name <span>Optional</span>
          <input id={labelId} type="text" maxLength={180} value={label} disabled={disabled || preparing} placeholder="e.g. December close" onChange={(event) => { setLabel(event.target.value); setValidation(null); }} />
        </label>
        {(bankIsPdf || invoiceIsPdf) && (
          <details className="upload-formats" open={error?.includes('PDF password') || error?.includes('statement date range') || undefined}>
            <summary>PDF options</summary>
            <p>PDF files are processed locally. Enter a PDF password only if the file is locked.</p>
            {bankIsPdf && (
              <label className="upload-run-name">Bank statement PDF password
                <input type="password" autoComplete="off" maxLength={512} value={bankPdfPassword} disabled={disabled || preparing}
                  onChange={(event) => setBankPdfPassword(event.target.value)} />
              </label>
            )}
            {invoiceIsPdf && (
              <label className="upload-run-name">Invoice PDF password
                <input type="password" autoComplete="off" maxLength={512} value={invoicePdfPassword} disabled={disabled || preparing}
                  onChange={(event) => setInvoicePdfPassword(event.target.value)} />
              </label>
            )}
            {bankIsPdf && (
              <div className="upload-file-grid">
                <label className="upload-run-name">Statement from <span>Optional</span>
                  <input type="date" value={statementFrom} disabled={disabled || preparing}
                    onChange={(event) => setStatementFrom(event.target.value)} />
                </label>
                <label className="upload-run-name">Statement to <span>Optional</span>
                  <input type="date" value={statementTo} min={statementFrom || undefined} disabled={disabled || preparing}
                    onChange={(event) => setStatementTo(event.target.value)} />
                </label>
              </div>
            )}
          </details>
        )}
        {(validation || error) && <p className="inline-message upload-error" role="alert">{validation || error}</p>}
        {isSubmitting && <p className="upload-progress" role="status"><LoaderCircle className="animate-spin" size={16} aria-hidden="true" /> Waiting for the backend to process this run…</p>}
        {!isSubmitting && preparing && <p className="upload-progress" role="status"><LoaderCircle className="animate-spin" size={16} aria-hidden="true" /> Preparing the invoice register…</p>}
        <div className="upload-actions">
          {onCancel && <button type="button" className="dashboard-button" disabled={disabled || preparing} onClick={onCancel}>Cancel</button>}
          <button className="dashboard-button primary-button" type="submit" disabled={disabled || preparing || selectedSources < 2}>
            <Upload size={16} aria-hidden="true" />{isSubmitting || preparing ? 'Reconciling…' : 'Run reconciliation'}
          </button>
        </div>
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
      <div className="animate-backdrop-in fixed inset-0 bg-black/60" onClick={() => { if (!form.isSubmitting) onClose(); }} />
      <div className="dashboard-panel upload-dialog-panel animate-modal-in relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto overscroll-contain shadow-2xl">
        <header className="panel-heading">
          <div><h2 id="upload-dialog-title">New reconciliation run</h2><p>Add invoice documents and the corresponding bank statement.</p></div>
          <button type="button" className="icon-button" data-dialog-focus aria-label="Close upload dialog" disabled={form.isSubmitting} onClick={onClose}><X size={20} /></button>
        </header>
        <UploadForm {...form} onCancel={onClose} />
      </div>
    </div>
  );
}
