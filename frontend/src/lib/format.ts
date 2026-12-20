const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrPreciseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(
  value: number | null | undefined,
  options?: { signed?: boolean; decimals?: boolean }
): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const hasFraction = Math.abs(abs - Math.round(abs)) > 0.005;
  const useDecimals = options?.decimals ?? hasFraction;
  const formatted = useDecimals
    ? inrPreciseFormatter.format(abs)
    : inrWholeFormatter.format(Math.round(abs));

  if (safe < -0.005) {
    return `-${formatted}`;
  }
  if (options?.signed && safe > 0.005) {
    return `+${formatted}`;
  }
  return formatted;
}

export function formatINRCompact(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toFixed(2).replace(/\.00$/, '')}Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${(abs / 1e5).toFixed(2).replace(/\.00$/, '')}L`;
  }
  if (abs >= 1e3) {
    return `${sign}₹${(abs / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return formatINR(safe);
}

export function formatConfidence(confidence: number | null | undefined): string {
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) {
    return '—';
  }
  const pct = confidence <= 1 ? confidence * 100 : confidence;
  return `${Math.round(Math.max(0, Math.min(100, pct)))}%`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ? 'UTC' : undefined,
  });
}

export function getSafeWhatsAppHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('https://wa.me/') ||
    trimmed.startsWith('https://api.whatsapp.com/') ||
    trimmed.startsWith('whatsapp://')
  ) {
    return trimmed;
  }
  return null;
}

export function isMsmeOverdue(daysOverdue: number | null | undefined): boolean {
  return typeof daysOverdue === 'number' && daysOverdue > 45;
}
