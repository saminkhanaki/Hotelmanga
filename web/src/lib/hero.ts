import cfg from '../data/hero-photos.json';

export interface HeroPhoto { id: string; caption: string; place: string; position: string; licence: string; link?: string }
export type HeroTheme = 'night' | 'day';
export const heroSets = { night: cfg.night as HeroPhoto[], day: cfg.day as HeroPhoto[] };

/** ISO 8601 week number (1-53) of a date. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** Photo for a week and theme: same for every visitor, changes every Monday. A `pin` forces one. */
export function heroFor(week: number, theme: HeroTheme = 'night'): HeroPhoto {
  const set = heroSets[theme];
  const pinned = set.find((p) => p.id === (cfg as any).pin);
  return pinned ?? set[week % set.length];
}
