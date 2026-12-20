import { ReconciliationResult } from '../types/contract';
import { getStatusMeta } from './statusMeta';

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw);
  if (typeof raw === 'string' && CSV_FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildReconciliationCsv(rows: ReconciliationResult[]): string {
  const headers = [
    'Result ID',
    'Status',
    'Confidence',
    'Buyer Name',
    'GSTIN',
    'Invoice IDs',
    'Txn ID',
    'UTR',
    'Txn Date',
    'Narration',
    'Taxable Amount (INR)',
    'GST Amount (INR)',
    'Expected Amount (INR)',
    'Received Amount (INR)',
    'Variance Amount (INR)',
    'Days Overdue',
    'MSME 45d+ Alert',
    'Reason',
  ];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      [
        row.result_id,
        getStatusMeta(row.status).label,
        row.confidence <= 1 ? `${Math.round(row.confidence * 100)}%` : `${Math.round(row.confidence)}%`,
        row.buyer_name,
        row.gstin ?? '',
        row.invoice_ids.join('; '),
        row.txn_id ?? '',
        row.utr ?? '',
        row.txn_date ?? '',
        row.narration ?? '',
        row.taxable_amount,
        row.gst_amount,
        row.amount_expected,
        row.amount_received,
        row.variance_amount,
        row.days_overdue,
        row.days_overdue > 45 ? 'YES' : 'NO',
        row.reason_short,
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  return lines.join('\n');
}

export function downloadCsv(rows: ReconciliationResult[], filename?: string): void {
  const csv = buildReconciliationCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const stamp = new Date().toISOString().slice(0, 10);
  saveCsv(blob, filename ?? `finverity-reconciliation-${stamp}.csv`);
}

export function saveCsv(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadRowsCsv(headers: string[], rows: (string | number)[][], filename: string) {
  const text = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  saveCsv(new Blob([text], {type: 'text/csv;charset=utf-8;'}), filename);
}
