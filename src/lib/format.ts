/** Small amounts need more decimals: most calls cost a fraction of a cent. */
export function formatUsd(usd: number): string {
  const digits = usd > 0 && usd < 0.1 ? 4 : 2;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(usd);
}

export function formatTokens(tokens: number): string {
  return new Intl.NumberFormat('id-ID', { notation: tokens >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(tokens);
}

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? `${Math.max(1, seconds)} dtk` : `${Math.floor(seconds / 60)} mnt ${seconds % 60} dtk`;
}

const CLOCK = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DAY_MONTH = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' });
const FULL_DATE = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });

/** When a message was sent, as short as it can be understood. */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return CLOCK.format(date);
  if (date.toDateString() === yesterday.toDateString()) return `Kemarin ${CLOCK.format(date)}`;
  return date.getFullYear() === now.getFullYear() ? `${DAY_MONTH.format(date)} ${CLOCK.format(date)}` : FULL_DATE.format(date);
}

/** "2026-12-01" as "1 Des". */
export function formatDay(day: string): string {
  return DAY_MONTH.format(new Date(`${day}T00:00:00`));
}

/** "2026-12-01" as "1 Des 2026". */
export function formatFullDay(day: string): string {
  return FULL_DATE.format(new Date(`${day}T00:00:00`));
}

/** Seconds as a running clock, "1:05". */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
