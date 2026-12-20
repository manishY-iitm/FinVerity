import { requireLists } from './responseShape';
import type { AllocationLedger, CandidateReview, Investigation, ParsedRecords } from '../types/allocation';

import {
  AuditEvent,
  FollowUpLanguage,
  FollowUpRequest,
  FollowUpResponse,
  FollowUpTone,
  FollowUpV2Response,
  HealthResponse,
  ReconcileResponse,
  ReconciliationResultV2,
  ReviewAction,
  RunDetailResponse,
  RunSummary,
} from '../types/contract';

const DEFAULT_API_URL =
  typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? window.location.origin
    : 'http://localhost:8000';

export const API_BASE_URL: string = (
  import.meta.env.VITE_API_URL?.trim() || DEFAULT_API_URL
).replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly isNetworkError: boolean;

  constructor(message: string, status = 0, isNetworkError = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as { detail?: unknown; message?: unknown; error?: unknown };
      if (typeof payload.detail === 'string') return payload.detail;
      if (typeof payload.message === 'string') return payload.message;
      if (typeof payload.error === 'string') return payload.error;
      if (payload.detail) return JSON.stringify(payload.detail);
    }
    const text = await response.text();
    if (text.trim()) return text.trim().slice(0, 240);
  } catch {
    // Ignore parse errors and fall back to status text
  }
  return `Request failed with status ${response.status}`;
}

async function request<T>(path: string, read: (response: Response) => Promise<T>, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      cache: 'no-store',
      ...init,
      signal: controller.signal,
    });
    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(message, response.status, false);
    }
    return await read(response);
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(`Request to ${API_BASE_URL} timed out.`, 0, true);
    }
    throw new ApiError(
      `Unable to reach FinVerity backend at ${API_BASE_URL}. Start FastAPI and retry.`,
      0,
      true
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function requestJson<T>(path: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  return request(path, (response) => response.json(), init, timeoutMs);
}

export async function checkHealth(): Promise<boolean> {
  try {
    const data = await requestJson<HealthResponse>('/health', { method: 'GET' }, 4000);
    return data?.status === 'ok';
  } catch {
    return false;
  }
}

export async function reconcileDemo(): Promise<ReconcileResponse> {
  return requestJson<ReconcileResponse>('/api/reconcile/demo', { method: 'POST' }, 20000);
}

export async function reconcileFiles(
  invoicesFile: File,
  bankFile: File
): Promise<ReconcileResponse> {
  const formData = new FormData();
  formData.append('invoices_file', invoicesFile);
  formData.append('bank_file', bankFile);

  return requestJson<ReconcileResponse>(
    '/api/reconcile',
    {
      method: 'POST',
      body: formData,
    },
    30000
  );
}

export async function generateFollowUp(
  payload: FollowUpRequest
): Promise<FollowUpResponse> {
  return requestJson<FollowUpResponse>(
    '/api/followup',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    20000
  );
}

// --- Reconova AI v2 persisted runs, human review, and audit endpoints ---

export async function listRunsV2(): Promise<RunSummary[]> {
  const data = await requestJson<{ runs: RunSummary[] }>('/api/v2/runs', { method: 'GET' }, 10000);
  return data.runs;
}

export async function createDemoRunV2(): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>('/api/v2/runs/demo', { method: 'POST' }, 25000);
}

export interface PdfUploadOptions {
  bankPdfPassword?: string;
  invoicePdfPassword?: string;
  statementFrom?: string;
  statementTo?: string;
}

export async function createUploadRunV2(
  invoicesFile: File,
  bankFile: File,
  label?: string,
  options: PdfUploadOptions = {},
): Promise<RunDetailResponse> {
  const formData = new FormData();
  formData.append('invoices_file', invoicesFile);
  formData.append('bank_file', bankFile);
  if (label?.trim()) {
    formData.append('label', label.trim());
  }
  if (options.bankPdfPassword) formData.append('bank_pdf_password', options.bankPdfPassword);
  if (options.invoicePdfPassword) formData.append('invoice_pdf_password', options.invoicePdfPassword);
  if (options.statementFrom) formData.append('statement_from', options.statementFrom);
  if (options.statementTo) formData.append('statement_to', options.statementTo);
  return requestJson<RunDetailResponse>('/api/v2/runs', { method: 'POST', body: formData }, 90000);
}

export async function getRunV2(runId: string): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>(`/api/v2/runs/${encodeURIComponent(runId)}`, { method: 'GET' }, 15000);
}

export async function getRunAuditV2(runId: string): Promise<AuditEvent[]> {
  const data = await requestJson<{ events: AuditEvent[] }>(
    `/api/v2/runs/${encodeURIComponent(runId)}/audit`,
    { method: 'GET' },
    10000
  );
  return data.events;
}

export async function submitReviewV2(
  resultDbId: string,
  payload: { action: ReviewAction; note: string; actor?: string; new_invoice_ids?: string[] }
): Promise<ReconciliationResultV2> {
  const data = await requestJson<{ result: ReconciliationResultV2 }>(
    `/api/v2/results/${encodeURIComponent(resultDbId)}/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    15000
  );
  return data.result;
}

export async function generateFollowUpV2(
  resultDbId: string,
  tone: FollowUpTone,
  language: FollowUpLanguage
): Promise<FollowUpV2Response> {
  return requestJson<FollowUpV2Response>(
    `/api/v2/results/${encodeURIComponent(resultDbId)}/followup`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tone, language, actor: 'reviewer:local' }),
    },
    20000
  );
}

export function getRunExportCsv(runId: string, ledgerView = false): Promise<Blob> {
  return request(`/api/v2/runs/${encodeURIComponent(runId)}/export.csv${ledgerView ? '?view=ledger' : ''}`, (response) => response.blob());
}


export async function getAllocationLedger(runId: string): Promise<AllocationLedger> {
  const data = await requestJson<unknown>(`/api/v2/runs/${encodeURIComponent(runId)}/ledger`);
  return requireLists(data, 'allocation ledger', ['invoices', 'transactions', 'matches', 'allocations', 'discrepancies']);
}

export async function getParsedRecords(runId: string): Promise<ParsedRecords> {
  const data = await requestJson<unknown>(`/api/v2/runs/${encodeURIComponent(runId)}/records`);
  return requireLists(data, 'source records', ['invoices', 'bank_transactions']);
}

export async function getInvestigation(runId: string): Promise<Investigation> {
  const data = await requestJson<unknown>(`/api/v2/runs/${encodeURIComponent(runId)}/investigation`);
  return requireLists(data, 'investigation', ['recorded_discrepancies', 'items_requiring_review']);
}

export function submitCandidateReview(runId: string, candidateId: string, payload: CandidateReview): Promise<AllocationLedger> {
  return requestJson(`/api/v2/runs/${encodeURIComponent(runId)}/matches/${encodeURIComponent(candidateId)}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
