import type { Brief, Cluster, EventRec, LockedWindow, Place, PlannerIndex } from './types.ts';
import { addDays } from './time.ts';

const CONF: Record<string, number> = { official: 1, 'well-documented': 0.9, 'fan-reported': 0.5 };

export function placeScore(p: Place, brief: Brief): number {
  const anime = new Set(brief.anime_ids);
  const hits = p.anime_ids.filter((a) => anime.has(a)).length;
  const conf = CONF[p.match_confidence] ?? 0.5;
  let s = hits * 10 * conf;
  const mix = brief.culture_mix;
  const culture = p.interests.includes('traditional-culture') || ['shrine', 'temple', 'onsen'].includes(p.place_type);
  if (culture && mix !== 'mostly_anime') s += mix === 'mostly_culture' ? 6 : 3;
  for (const side of brief.side_interests) if (p.interests.includes(side)) s += 2;
  if (brief.anime_ids.length === 0 && hits === 0) s += culture ? 1 : 0.5;
  if (brief.seed?.cluster_id && p.cluster_ids.includes(brief.seed.cluster_id)) s += 5;
  return s;
}

/** Score of every cluster that has places: sum of its top places (a cluster is worth its best days). */
export function scoreClusters(idx: PlannerIndex, brief: Brief): Map<string, number> {
  const byId = new Map(idx.locations.map((p) => [p.id, p]));
  const out = new Map<string, number>();
  for (const c of idx.clusters) {
    const scores = c.place_ids.map((id) => byId.get(id)).filter((p): p is Place => !!p).map((p) => placeScore(p, brief)).sort((a, b) => b - a);
    const total = scores.slice(0, 8).reduce((a, b) => a + b, 0);
    if (total > 0) out.set(c.id, Math.round(total * 100) / 100);
  }
  return out;
}

/** Events about the traveller's anime (or any event when no anime chosen is not matched) that overlap the window. */
export function matchEvents(idx: PlannerIndex, brief: Brief, w: LockedWindow): { event: EventRec; first: string; last: string }[] {
  const from = w.arrive_at.slice(0, 10);
  const to = addDays(from, w.nights);
  const anime = new Set(brief.anime_ids);
  const out: { event: EventRec; first: string; last: string }[] = [];
  for (const e of idx.events) {
    if (!e.start || !e.end || e.lat == null || e.lng == null) continue;
    if (!e.anime_ids.some((a) => anime.has(a))) continue;
    const first = e.start > from ? e.start : from;
    const last = e.end < to ? e.end : to;
    if (first <= last) out.push({ event: e, first, last });
  }
  return out.sort((a, b) => a.first.localeCompare(b.first) || a.event.id.localeCompare(b.event.id));
}

export function clusterById(idx: PlannerIndex): Map<string, Cluster> {
  return new Map(idx.clusters.map((c) => [c.id, c]));
}
