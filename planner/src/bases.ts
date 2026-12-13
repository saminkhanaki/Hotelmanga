import type { Brief, Cluster, LockedWindow, PlannerIndex, Sketch, TravelMatrix, Leg } from './types.ts';
import { haversineKm, orderRoute, roadKm } from './geo.ts';
import type { LL } from './geo.ts';
import { scoreClusters, matchEvents, clusterById } from './scoring.ts';
import { hashSeed, mulberry32 } from './rng.ts';

export const AIRPORTS: Record<string, LL> = {
  HND: { lat: 35.5494, lng: 139.7798 }, NRT: { lat: 35.772, lng: 140.3929 }, KIX: { lat: 34.4347, lng: 135.244 },
  ITM: { lat: 34.7855, lng: 135.4382 }, NGO: { lat: 34.8584, lng: 136.8054 }, CTS: { lat: 42.7752, lng: 141.6923 },
  FUK: { lat: 33.5859, lng: 130.451 }, OKA: { lat: 26.1958, lng: 127.6459 }, UKB: { lat: 34.6328, lng: 135.2239 },
};
export const MIN_BASE_NIGHTS = 3;
export const MAX_LEG_MIN = 300;

export interface Region { key: string; hub: string; anchor: LL; clusterIds: string[]; score: number }

export function nearestHub(p: LL, m: TravelMatrix): string {
  let best = m.hubs[0].id;
  let bd = Infinity;
  for (const h of m.hubs) {
    const d = haversineKm(p, h);
    if (d < bd) { bd = d; best = h.id; }
  }
  return best;
}

/** Group scored clusters by nearest rail hub; the anchor is the centre of the region's best cluster. */
export function buildRegions(idx: PlannerIndex, m: TravelMatrix, scores: Map<string, number>): Region[] {
  const by = new Map<string, Cluster[]>();
  for (const c of idx.clusters) {
    if (!scores.has(c.id)) continue;
    const h = nearestHub(c.centre, m);
    by.set(h, [...(by.get(h) ?? []), c]);
  }
  const out: Region[] = [];
  for (const [hub, cs] of by) {
    cs.sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || a.id.localeCompare(b.id));
    const score = cs.slice(0, 6).reduce((s, c) => s + scores.get(c.id)!, 0);
    out.push({ key: hub, hub, anchor: cs[0].centre, clusterIds: cs.map((c) => c.id), score: Math.round(score * 100) / 100 });
  }
  return out.sort((a, b) => b.score - a.score || a.hub.localeCompare(b.hub));
}

/** Regions for the brief plus one for every matched event that no region's anchor reaches (design: event city must be covered). */
export function regionsFor(idx: PlannerIndex, m: TravelMatrix, brief: Brief, window: LockedWindow): { regions: Region[]; eventRegions: Region[] } {
  const regions = buildRegions(idx, m, scoreClusters(idx, brief));
  const eventRegions: Region[] = [];
  for (const me of matchEvents(idx, brief, window)) {
    const pt = { lat: me.event.lat!, lng: me.event.lng! };
    const hit = [...regions, ...eventRegions].find((r) => roadKm(r.anchor, pt, true) <= 24);
    if (hit) { if (!eventRegions.includes(hit)) eventRegions.push(hit); continue; }
    const hub = nearestHub(pt, m);
    const synth: Region = { key: `ev-${me.event.id}`, hub, anchor: pt, clusterIds: idx.clusters.filter((c) => roadKm(pt, c.centre, true) <= 24).map((c) => c.id), score: 1 };
    regions.push(synth);
    eventRegions.push(synth);
  }
  return { regions, eventRegions };
}

export function maxBases(nights: number): number {
  return Math.max(1, Math.min(3, Math.floor(nights / MIN_BASE_NIGHTS)));
}

/** Night split in proportion to region score, at least 3 each, sum = nights. */
export function splitNights(nights: number, scores: number[]): number[] {
  const k = scores.length;
  const n = Array(k).fill(MIN_BASE_NIGHTS) as number[];
  let rest = nights - MIN_BASE_NIGHTS * k;
  const total = scores.reduce((a, b) => a + b, 0) || 1;
  const extra = scores.map((s) => (rest * s) / total);
  extra.forEach((e, i) => { n[i] += Math.floor(e); });
  rest = nights - n.reduce((a, b) => a + b, 0);
  const order = extra.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0; rest > 0; i++, rest--) n[order[i % k][1]]++;
  return n;
}

export function legBetween(a: string, b: string, m: TravelMatrix): Leg & { minutes: number } {
  const p = m.pairs.find((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
  if (p) return { from_base: '', to_base: '', mode: 'rail', approx_hours: Math.round((p.approx_minutes / 60) * 10) / 10, source: 'travel-matrix', minutes: p.approx_minutes };
  const ha = m.hubs.find((h) => h.id === a)!;
  const hb = m.hubs.find((h) => h.id === b)!;
  const minutes = Math.round(30 + ((haversineKm(ha, hb) * 1.4) / 80) * 60);
  return { from_base: '', to_base: '', mode: 'rail', approx_hours: Math.round((minutes / 60) * 10) / 10, source: 'estimate', minutes };
}

const TITLES = { A: 'Focused: fewer hotel changes', B: 'Balanced', C: 'Wider: more areas' } as const;

/** Three route sketches (design 2.15). Pure and deterministic for (brief, window, seed). */
export function buildSketches(idx: PlannerIndex, m: TravelMatrix, brief: Brief, window: LockedWindow, seed: string): Sketch[] {
  const { regions, eventRegions } = regionsFor(idx, m, brief, window);
  const clusters = clusterById(idx);
  const kMax = maxBases(window.nights);
  const rng = mulberry32(hashSeed(`${seed}|${brief.anime_ids.join(',')}|${window.arrive_at}|${window.nights}`));
  const arr = AIRPORTS[window.arrival_airport] ?? AIRPORTS.HND;

  const make = (id: 'A' | 'B' | 'C', k: number, offset: number, jitter: boolean): Sketch => {
    let ranked = regions.filter((r) => r.score > 1 || !r.key.startsWith('ev-')).map((r) => ({ r, s: r.score * (jitter ? 0.75 + 0.5 * rng() : 1) })).sort((a, b) => b.s - a.s || a.r.hub.localeCompare(b.r.hub)).map((x) => x.r);
    if (offset && ranked.length > 1 && ranked[1].score >= ranked[0].score * 0.5) ranked = ranked.slice(offset);
    // every pair of bases must be one comfortable rail ride apart (max 5 h)
    const near = (r: Region, set: Region[]) => set.every((x) => x.hub === r.hub || legBetween(x.hub, r.hub, m).minutes <= MAX_LEG_MIN);
    let chosen: Region[] = [];
    for (const r of ranked) {
      if (chosen.length >= k) break;
      if (near(r, chosen)) chosen.push(r);
    }
    for (const ev of eventRegions) {
      if (chosen.some((r) => r.key === ev.key)) continue;
      const keep = chosen.length < kMax ? chosen : chosen.slice(0, -1);
      if (near(ev, keep)) chosen = [...keep, ev];
    }
    const pts = [arr, ...chosen.map((r) => r.anchor)];
    const route = orderRoute(pts).slice(1).map((i) => chosen[i - 1]);
    const nights = splitNights(window.nights, route.map((r) => r.score));
    return {
      sketch_id: id, title: TITLES[id],
      bases: route.map((r, i) => ({
        region: r.key, nights: nights[i],
        cluster_ids: r.clusterIds.filter((cid) => clusters.has(cid)),
      })),
    };
  };
  const kA = Math.max(1, Math.ceil(kMax / 2));
  return [make('A', kA, 0, false), make('B', kMax, 0, false), make('C', kMax, 1, true)];
}
