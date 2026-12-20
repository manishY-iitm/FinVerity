import {
  FollowUpRequest,
  FollowUpResponse,
  HealthResponse,
  ReconcileResponse,
} from '../types/contract';

const DEFAULT_API_URL = 'http://localhost:8000';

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

async function requestJson<T>(path: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
    });
    if (!response.ok) {
      const message = await parseErrorMessage(response);
      throw new ApiError(message, response.status, false);
    }
    return (await response.json()) as T;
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
