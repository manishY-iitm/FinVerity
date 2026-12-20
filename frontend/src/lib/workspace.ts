import { ApiError } from './api';
import type { DocumentRecord, ReconciliationResult, ReconciliationResultV2, ReconciliationSummary, RunDetailResponse, RunSummary } from '../types/contract';

export type LedgerRecord = ReconciliationResult | ReconciliationResultV2;
export type WorkspacePage = 'overview' | 'invoices' | 'bank' | 'reconciliation' | 'exceptions' | 'follow-ups' | 'reports' | 'audit' | 'settings' | 'welcome';
export type LedgerScope = 'all' | 'matched' | 'unmatched';
export type ExceptionScope = 'all' | 'short' | 'missing' | 'overdue';

export interface Batch {
  run: RunSummary | null;
  label: string;
  source: 'demo' | 'upload';
  summary: ReconciliationSummary;
  results: LedgerRecord[];
  documents: DocumentRecord[];
}

export function isDemoRun(run: RunSummary) {
  return run.label === 'Synthetic MSME Demo Batch';
}

export function fromRun(detail: RunDetailResponse): Batch {
  return {
    run: detail.run,
    label: detail.run.label,
    source: isDemoRun(detail.run) ? 'demo' : 'upload',
    summary: detail.summary,
    results: detail.results,
    documents: detail.documents,
  };
}

export function endpointUnavailable(error: unknown) {
  return error instanceof ApiError && [404, 405].includes(error.status);
}

export function isMatched(row: LedgerRecord) {
  return row.status === 'MATCHED' || row.status === 'LUMP_SUM_MATCHED' || row.status === 'LIKELY_TDS';
}

export function isShortPayment(row: LedgerRecord) {
  return row.status === 'PARTIAL_PAYMENT' || row.status === 'SHORT_PAYMENT_DISPUTE';
}

export function recordMatches(row: LedgerRecord, needle: string) {
  const values = [
    row.result_id, row.buyer_name, row.gstin, row.utr, row.txn_id,
    row.narration, row.reason_short, row.status.replace(/_/g, ' '), ...row.invoice_ids,
    'review_state' in row ? row.review_state.replace(/_/g, ' ') : '',
  ];
  return values.some((value) => value?.toLowerCase().includes(needle));
}
