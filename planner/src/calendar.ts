// Japanese calendar flags for a trip window: public holidays and busy periods (Part 4-m16).
import { addDays, daysBetween } from './time.ts';
import type { PackCalendarDay } from '../../packages/contract/src/index.ts';

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
/** n-th Monday of a month (Happy Monday rule). */
function nthMonday(y: number, m: number, n: number): string {
  const first = iso(y, m, 1);
  const shift = (8 - dow(first)) % 7; // days to the first Monday
  return addDays(first, shift + 7 * (n - 1));
}
const equinox = (y: number, spring: boolean) => Math.floor((spring ? 20.8431 : 23.2488) + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));

/** National holidays of one year (valid 1980-2099), with the substitute day when a holiday falls on a Sunday. */
export function holidaysOf(y: number): { date: string; name: string }[] {
  const base: { date: string; name: string }[] = [
    { date: iso(y, 1, 1), name: "New Year's Day" }, { date: nthMonday(y, 1, 2), name: 'Coming of Age Day' },
    { date: iso(y, 2, 11), name: 'National Foundation Day' }, { date: iso(y, 2, 23), name: "The Emperor's Birthday" },
    { date: iso(y, 3, equinox(y, true)), name: 'Vernal Equinox Day' }, { date: iso(y, 4, 29), name: 'Showa Day' },
    { date: iso(y, 5, 3), name: 'Constitution Memorial Day' }, { date: iso(y, 5, 4), name: 'Greenery Day' }, { date: iso(y, 5, 5), name: "Children's Day" },
    { date: nthMonday(y, 7, 3), name: 'Marine Day' }, { date: iso(y, 8, 11), name: 'Mountain Day' }, { date: nthMonday(y, 9, 3), name: 'Respect for the Aged Day' },
    { date: iso(y, 9, equinox(y, false)), name: 'Autumnal Equinox Day' }, { date: nthMonday(y, 10, 2), name: 'Sports Day' },
    { date: iso(y, 11, 3), name: 'Culture Day' }, { date: iso(y, 11, 23), name: 'Labor Thanksgiving Day' },
  ];
  const taken = new Set(base.map((h) => h.date));
  const out = [...base];
  for (const h of base) {
    if (dow(h.date) !== 0) continue;
    let d = addDays(h.date, 1);
    while (taken.has(d)) d = addDays(d, 1);
    taken.add(d);
    out.push({ date: d, name: `${h.name} (substitute holiday)` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

interface Period { name: string; from: [number, number]; to: [number, number] }
const PEAK: Period[] = [
  { name: 'Golden Week (very busy, book early)', from: [4, 29], to: [5, 5] },
  { name: 'Obon (busy trains and hotels)', from: [8, 13], to: [8, 16] },
  { name: 'New Year (many places closed Dec 29 to Jan 3)', from: [12, 29], to: [12, 31] },
  { name: 'New Year (many places closed Dec 29 to Jan 3)', from: [1, 1], to: [1, 3] },
  { name: 'Cherry blossom season (busy)', from: [3, 25], to: [4, 10] },
];

/** Holidays and peak days that fall on the days of the trip (arrival day to departure day). */
export function calendarFlags(fromDate: string, toDate: string): PackCalendarDay[] {
  const out: PackCalendarDay[] = [];
  const n = daysBetween(fromDate, toDate);
  const years = new Set([Number(fromDate.slice(0, 4)), Number(toDate.slice(0, 4))]);
  const hol = new Map([...years].flatMap((y) => holidaysOf(y)).map((h) => [h.date, h.name] as const));
  for (let i = 0; i <= n; i++) {
    const date = addDays(fromDate, i);
    const h = hol.get(date);
    if (h) out.push({ date, kind: 'holiday', name: h });
    const md = Number(date.slice(5, 7)) * 100 + Number(date.slice(8, 10));
    for (const p of PEAK) if (md >= p.from[0] * 100 + p.from[1] && md <= p.to[0] * 100 + p.to[1]) out.push({ date, kind: 'peak', name: p.name });
  }
  return out;
}
