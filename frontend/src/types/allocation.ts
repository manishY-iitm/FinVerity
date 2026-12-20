export interface EvidenceReference {
  record_type: 'invoice' | 'bank_transaction';
  record_id: string;
  document_id: string | null;
  page: number | null;
}

export interface PaymentAllocation {
  txn_id: string;
  invoice_id: string;
  amount_paise: number;
}

export interface SettlementAdjustment extends PaymentAllocation {
  kind: 'CREDIT_NOTE' | 'POSSIBLE_TDS';
}

export interface MatchCandidate {
  candidate_id: string;
  invoice_ids: string[];
  transaction_ids: string[];
  eligible_pairs: [string, string][];
  cardinality: string;
  method: string;
  state: 'AUTO_APPROVED' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  reason: string;
  proposed_allocations: PaymentAllocation[];
  adjustments: SettlementAdjustment[];
  evidence: EvidenceReference[];
}

export interface Balance {
  record_id: string;
  original_paise: number;
  cash_allocated_paise: number;
  adjustment_paise: number;
  remaining_paise: number;
}

export type DiscrepancyCode =
  | 'PARTIAL_PAYMENT'
  | 'EXCESS_PAYMENT'
  | 'DUPLICATE_TRANSACTION'
  | 'UNALLOCATED_TRANSACTION'
  | 'MISSING_INVOICE'
  | 'OPEN_INVOICE'
  | 'OVERDUE_INVOICE'
  | 'AMBIGUOUS_MATCH'
  | 'UNVERIFIED_TDS'
  | 'UNVERIFIED_CREDIT_NOTE'
  | 'REVIEW_REQUIRED';

export interface Discrepancy {
  code: DiscrepancyCode;
  record_id: string;
  amount_paise: number;
  evidence: EvidenceReference[];
}

export interface AllocationLedger {
  revision: number;
  invoices: Balance[];
  transactions: Balance[];
  matches: MatchCandidate[];
  allocations: PaymentAllocation[];
  discrepancies: Discrepancy[];
}

export interface ParsedRecords {
  invoices: { invoice_id: string; buyer_name: string; gstin: string | null; invoice_date: string; due_date: string | null; document_id: string | null }[];
  bank_transactions: { txn_id: string; utr: string | null; txn_date: string | null; narration: string | null; document_id: string | null }[];
}

export interface Investigation {
  revision: number;
  recorded_discrepancies: Discrepancy[];
  items_requiring_review: Discrepancy[];
}

export interface CandidateReview {
  revision: number;
  action: 'APPROVE' | 'REJECT' | 'OVERRIDE';
  note: string;
  allocations?: PaymentAllocation[];
  credit_notes?: SettlementAdjustment[];
}
