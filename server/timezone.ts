const DEFAULT_TIMEZONE = 'Europe/Bucharest';

export function normalizeTimezone(tz?: string | null): string {
  const candidate = (tz || DEFAULT_TIMEZONE).trim();
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getTodayInTimezone(tz?: string | null): string {
  const safeTz = normalizeTimezone(tz);
  // en-CA formats YYYY-MM-DD consistently
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isDateUnlocked(scheduledDate: string, tz?: string | null): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
    return false;
  }
  const today = getTodayInTimezone(tz);
  return scheduledDate <= today;
}

export function isTodayInTimezone(scheduledDate: string, tz?: string | null): boolean {
  return scheduledDate === getTodayInTimezone(tz);
}

export function computeScheduledDate(startDate: string, dayNumber: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date(Date.UTC(2026, 11, 1));
  base.setUTCDate(base.getUTCDate() + (dayNumber - 1));
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
