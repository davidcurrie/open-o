import type { TimeOfDay } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

/** "10:05:09" */
export function formatClock(t: TimeOfDay | null): string {
  return t === null ? '' : `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}

/** Orienteering style: "65:09" for just over an hour. */
export function formatElapsed(seconds: number | null): string {
  if (seconds === null) return '';
  const s = Math.abs(seconds);
  return `${seconds < 0 ? '-' : ''}${Math.floor(s / 60)}:${pad(s % 60)}`;
}

/** Accepts "HH:MM", "HH:MM:SS" or an Excel day fraction. */
export function parseTime(raw: string | number | null | undefined): TimeOfDay | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' || /^\d*\.\d+$/.test(raw)) {
    const fraction = Number(raw) % 1;
    return fraction >= 0 ? Math.round(fraction * 86400) % 86400 : null;
  }
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(raw);
  if (!m || +m[2] > 59 || +(m[3] ?? 0) > 59) return null;
  const t = +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0);
  return t < 86400 ? t : null;
}

/**
 * Seconds from one time of day to another, which may be after midnight. Up to an hour backwards is taken as
 * a station with the wrong time, so it comes out negative rather than as nearly a whole day.
 */
export function elapsed(from: TimeOfDay, to: TimeOfDay): number {
  const forwards = (((to - from) % 86400) + 86400) % 86400;
  return forwards > 86400 - 3600 ? forwards - 86400 : forwards;
}

export function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function secondsOfDay(d: Date): TimeOfDay {
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

/** ISO 8601 with this device's time zone. `seconds` may run past midnight. */
export function isoDateTime(date: string, seconds: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const at = new Date(y, m - 1, d, 0, 0, seconds);
  const offset = -at.getTimezoneOffset();
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${localDate(at)}T${formatClock(secondsOfDay(at))}${zone}`;
}

/** "2026-12-22" as "22 December 2026". */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
