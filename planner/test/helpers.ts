import { readFileSync } from 'node:fs';
import type { Brief, LockedWindow, PlannerIndex, TravelMatrix } from '../src/types.ts';

const root = new URL('../../', import.meta.url);
export const idx = JSON.parse(readFileSync(new URL('data/index.json', root), 'utf8')) as PlannerIndex;
export const matrix = JSON.parse(readFileSync(new URL('data/travel-matrix.json', root), 'utf8')) as TravelMatrix;
export const brief = (name: string): Brief => JSON.parse(readFileSync(new URL(`packages/contract/fixtures/briefs/${name}.json`, root), 'utf8'));

export function windowOf(arrive: string, depart: string, nights: number, extra: Partial<LockedWindow> = {}): LockedWindow {
  return { arrive_at: arrive, depart_at: depart, arrival_airport: 'HND', departure_airport: 'HND', nights, day1_mode: 'normal', last_day_mode: 'normal', assumed_time: false, short_stay: nights < 10, ...extra };
}
