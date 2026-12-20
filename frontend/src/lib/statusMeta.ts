import { ReconciliationStatus } from '../types/contract';

export interface StatusVisualMeta {
  key: ReconciliationStatus;
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  pillActiveClass: string;
  chartColor: string;
  severity: 'ok' | 'info' | 'warn' | 'danger';
  sortOrder: number;
}

export const STATUS_META: Record<ReconciliationStatus, StatusVisualMeta> = {
  MATCHED: {
    key: 'MATCHED',
    label: 'Matched',
    shortLabel: 'Matched',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dotClass: 'bg-emerald-500',
    pillActiveClass: 'bg-emerald-600 text-white border-emerald-600',
    chartColor: '#059669',
    severity: 'ok',
    sortOrder: 7,
  },
  LUMP_SUM_MATCHED: {
    key: 'LUMP_SUM_MATCHED',
    label: 'Lump-Sum Matched',
    shortLabel: 'Lump-Sum',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/80',
    dotClass: 'bg-teal-500',
    pillActiveClass: 'bg-teal-600 text-white border-teal-600',
    chartColor: '#0d9488',
    severity: 'ok',
    sortOrder: 6,
  },
  LIKELY_TDS: {
    key: 'LIKELY_TDS',
    label: 'Likely TDS',
    shortLabel: 'Likely TDS',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
    dotClass: 'bg-sky-500',
    pillActiveClass: 'bg-sky-600 text-white border-sky-600',
    chartColor: '#0284c7',
    severity: 'info',
    sortOrder: 4,
  },
  PROBABLE_MATCH_NAME_MISMATCH: {
    key: 'PROBABLE_MATCH_NAME_MISMATCH',
    label: 'Name Mismatch',
    shortLabel: 'Name Mismatch',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    dotClass: 'bg-indigo-500',
    pillActiveClass: 'bg-indigo-600 text-white border-indigo-600',
    chartColor: '#4f46e5',
    severity: 'info',
    sortOrder: 5,
  },
  PARTIAL_PAYMENT: {
    key: 'PARTIAL_PAYMENT',
    label: 'Partial Payment',
    shortLabel: 'Partial',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/90',
    dotClass: 'bg-amber-500',
    pillActiveClass: 'bg-amber-600 text-white border-amber-600',
    chartColor: '#d97706',
    severity: 'warn',
    sortOrder: 3,
  },
  SHORT_PAYMENT_DISPUTE: {
    key: 'SHORT_PAYMENT_DISPUTE',
    label: 'Short Payment',
    shortLabel: 'Short Pay',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200/90',
    dotClass: 'bg-orange-500',
    pillActiveClass: 'bg-orange-600 text-white border-orange-600',
    chartColor: '#ea580c',
    severity: 'warn',
    sortOrder: 2,
  },
  UNPAID_OVERDUE: {
    key: 'UNPAID_OVERDUE',
    label: 'Unpaid / Overdue',
    shortLabel: 'Unpaid',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/90',
    dotClass: 'bg-rose-500',
    pillActiveClass: 'bg-rose-600 text-white border-rose-600',
    chartColor: '#e11d48',
    severity: 'danger',
    sortOrder: 0,
  },
  MISSING_INVOICE: {
    key: 'MISSING_INVOICE',
    label: 'Missing Invoice',
    shortLabel: 'Missing Inv',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/90',
    dotClass: 'bg-violet-500',
    pillActiveClass: 'bg-violet-600 text-white border-violet-600',
    chartColor: '#7c3aed',
    severity: 'danger',
    sortOrder: 1,
  },
};

export const MSME_OVERDUE_THRESHOLD_DAYS = 45;

export function getStatusMeta(status: string): StatusVisualMeta {
  if (status in STATUS_META) {
    return STATUS_META[status as ReconciliationStatus];
  }
  return {
    key: status as ReconciliationStatus,
    label: status.replace(/_/g, ' '),
    shortLabel: status.replace(/_/g, ' '),
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-400',
    pillActiveClass: 'bg-slate-800 text-white border-slate-800',
    chartColor: '#64748b',
    severity: 'info',
    sortOrder: 99,
  };
}
