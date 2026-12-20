export const ALL_STATUSES = [
  'MATCHED',
  'LUMP_SUM_MATCHED',
  'LIKELY_TDS',
  'PROBABLE_MATCH_NAME_MISMATCH',
  'PARTIAL_PAYMENT',
  'SHORT_PAYMENT_DISPUTE',
  'UNPAID_OVERDUE',
  'MISSING_INVOICE',
] as const;

export type ReconciliationStatus = (typeof ALL_STATUSES)[number];

export type StatusBreakdown = Record<ReconciliationStatus, number>;

export interface MathBreakdownItem {
  label: string;
  amount: number;
}

export interface ReconciliationResult {
  result_id: string;
  status: ReconciliationStatus;
  confidence: number;
  buyer_name: string | null;
  gstin: string | null;
  invoice_ids: string[];
  txn_id: string | null;
  utr: string | null;
  txn_date: string | null;
  narration: string | null;
  taxable_amount: number;
  gst_amount: number;
  amount_expected: number;
  amount_received: number;
  variance_amount: number;
  days_overdue: number;
  reason_short: string;
  explanation: string;
  math_breakdown: MathBreakdownItem[];
}

export interface ReconciliationSummary {
  total_invoiced: number;
  total_received: number;
  auto_matched_count: number;
  exception_count: number;
  unpaid_count: number;
  missing_invoice_count: number;
  amount_at_risk: number;
  status_breakdown: StatusBreakdown;
}

export interface ReconcileResponse {
  summary: ReconciliationSummary;
  results: ReconciliationResult[];
}

export type FollowUpTone = 'polite' | 'firm' | 'msme_45day';
export type FollowUpLanguage = 'en' | 'hinglish';

export interface FollowUpRequest {
  result_id: string;
  buyer_name: string | null;
  invoice_ids: string[];
  status: ReconciliationStatus;
  amount_expected: number;
  amount_received: number;
  variance_amount: number;
  utr: string | null;
  days_overdue: number;
  tone: FollowUpTone;
  language: FollowUpLanguage;
}

export interface FollowUpResponse {
  subject: string;
  whatsapp_text: string;
  email_text: string;
  wa_link: string;
}

export interface HealthResponse {
  status: 'ok' | string;
}
