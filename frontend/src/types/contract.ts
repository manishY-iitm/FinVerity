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

export type ReviewState =
  | 'AUTO_APPROVED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'OVERRIDDEN';

export type ReviewAction = 'APPROVE' | 'REJECT' | 'OVERRIDE';

export interface ReconciliationResultV2 extends ReconciliationResult {
  db_id: string;
  review_state: ReviewState;
  msme_45day_alert: boolean;
  solver_used: string;
  evidence_json: Record<string, unknown>;
  flags: string[];
}

export interface RunSummary {
  run_id: string;
  label: string;
  as_of_date: string;
  engine_version: string;
  status: string;
  summary: ReconciliationSummary;
  created_at: string;
}

export interface DocumentRecord {
  id: string;
  run_id: string;
  doc_type: 'INVOICE_FILE' | 'BANK_STATEMENT' | string;
  original_name: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  page_count: number | null;
  parse_method: string;
  status: string;
  diagnostics: Record<string, unknown>;
  created_at: string;
}

export interface AuditEvent {
  id: number;
  run_id: string | null;
  result_id: string | null;
  actor: string;
  action: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  note: string | null;
  created_at: string;
}

export interface RunDetailResponse {
  run: RunSummary;
  summary: ReconciliationSummary;
  documents: DocumentRecord[];
  results: ReconciliationResultV2[];
}

export interface FollowUpV2Response extends FollowUpResponse {
  draft_id: string;
  provider_used: string;
}
