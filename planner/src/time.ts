import constants from '../../packages/contract/constants.json' with { type: 'json' };
import type { LockedWindow } from './types.ts';

export const C = constants;
export const toMin = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const fromMin = (m: number): string => {
  const x = Math.max(0, Math.min(24 * 60 - 1, Math.round(m)));
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};
export const dateOf = (dt: string): string => dt.slice(0, 10);
export const timeOf = (dt: string): string => dt.slice(11, 16);

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export interface Usable { from: number; until: number; minutes: number }

/** Usable time of day number `day` (1-based) of a locked window (design 2.15). */
export function usableTime(w: LockedWindow, day: number): Usable {
  const open = toMin(C.usable_day.from);
  const close = toMin(C.usable_day.until);
  const last = w.nights + 1;
  let from = open;
  let until = close;
  if (day === 1) from = Math.max(open, toMin(timeOf(w.arrive_at)) + C.arrival_buffer_minutes);
  if (day === last) until = Math.min(close, toMin(timeOf(w.depart_at)) - C.departure_buffer_minutes);
  const minutes = Math.max(0, until - from);
  return { from, until: Math.max(from, until), minutes };
}
