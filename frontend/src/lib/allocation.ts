import { formatINR } from './format';
import type { AllocationLedger, Balance, DiscrepancyCode } from '../types/allocation';

export const discrepancyDetails: Record<DiscrepancyCode, { label: string; explanation: string }> = {
  PARTIAL_PAYMENT: { label: 'Short payment', explanation: 'Confirmed cash and approved adjustments cover only part of this invoice.' },
  EXCESS_PAYMENT: { label: 'Excess payment', explanation: 'The bank transaction has cash remaining after allocations were applied.' },
  DUPLICATE_TRANSACTION: { label: 'Duplicate transaction', explanation: 'A repeated bank reference was held from automatic allocation.' },
  UNALLOCATED_TRANSACTION: { label: 'Unallocated transaction', explanation: 'The ledger has no confirmed allocation for this transaction.' },
  MISSING_INVOICE: { label: 'Missing invoice', explanation: 'The transaction has no assignable invoice in this run.' },
  OPEN_INVOICE: { label: 'Open invoice', explanation: 'This invoice has an outstanding balance within its payment terms.' },
  OVERDUE_INVOICE: { label: 'Overdue invoice', explanation: 'The invoice passed its due date with a balance remaining.' },
  AMBIGUOUS_MATCH: { label: 'Ambiguous match', explanation: 'The engine found competing matches and held the proposed cash for human review.' },
  UNVERIFIED_TDS: { label: 'Unverified TDS', explanation: 'The difference may represent TDS. The ledger has not applied it as a confirmed deduction.' },
  UNVERIFIED_CREDIT_NOTE: { label: 'Unverified credit note', explanation: 'A credit note requires review before it can reduce the invoice balance.' },
  REVIEW_REQUIRED: { label: 'Review required', explanation: 'The engine held this candidate for a reviewer before allocating cash.' },
};

export const paiseToINR = (paise: number) => formatINR(paise / 100);

export function parsePaise(value: string): number | null {
  const match = /^([0-9]+)(?:\.([0-9]{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(result) && result > 0 ? result : null;
}

export function ledgerTotals(ledger: AllocationLedger) {
  const sum = (balances: Balance[], field: 'original_paise' | 'cash_allocated_paise' | 'remaining_paise') =>
    balances.reduce((total, balance) => total + balance[field], 0);
  return {
    invoiced: sum(ledger.invoices, 'original_paise'),
    received: sum(ledger.transactions, 'original_paise'),
    confirmed: sum(ledger.transactions, 'cash_allocated_paise'),
    open: sum(ledger.invoices, 'remaining_paise'),
    unallocated: sum(ledger.transactions, 'remaining_paise'),
  };
}
