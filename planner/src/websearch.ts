// Web search fallback with the traveller's consent (Part 4-m20). Rules (architecture 3.3):
//  1. tell the traveller the bank is incomplete for an item;  2. if they insist, warn that web-only planning has a higher error rate and ask;
//  3. yes: the writer may search the web for that part and the result is labelled "Based on web search";  4. no: the item is left out.
// The writer never adds a place from memory, and never searches without a recorded yes.
import type { DataPack, PackPlace, PlanV1 } from '../../packages/contract/src/index.ts';
import { creditsFor } from './credits.ts';

export const WEB_LABEL = 'Based on web search';
/** Hard limits for one consented search session. */
export const WEB_SEARCH_LIMITS = { max_uses: 3, max_output_tokens: 3000, max_items: 8 } as const;

export interface Gap { kind: 'anime' | 'item'; id: string; name: string }
export type ConsentStage = 'told' | 'warned' | 'granted' | 'declined';
export interface ConsentState { gaps: Gap[]; stage: ConsentStage; asked_at?: string; answered_at?: string }
export type ConsentAnswer = 'insist' | 'drop' | 'yes' | 'no';

/** What the bank cannot give: chosen anime with no place in the pack, plus items the traveller named that the bank does not know. */
export function findGaps(pack: DataPack, requested: { id: string; name: string }[] = []): Gap[] {
  const have = new Set(pack.regions.flatMap((r) => r.places.flatMap((p) => p.anime_ids)));
  const gaps: Gap[] = pack.preferences.anime_ids.filter((a) => !have.has(a)).map((a) => ({ kind: 'anime' as const, id: a, name: a }));
  const known = new Set(pack.regions.flatMap((r) => r.places.map((p) => p.id)));
  for (const r of requested) if (!known.has(r.id)) gaps.push({ kind: 'item', id: r.id, name: r.name });
  return gaps;
}

export function startConsent(gaps: Gap[]): ConsentState | null { return gaps.length ? { gaps, stage: 'told' } : null; }

/** The words for each stage, in plain English. The planner shows them; nothing is searched yet. */
export function consentMessage(s: ConsentState): { text: string; options: ConsentAnswer[] } {
  const names = s.gaps.map((g) => g.name).join(', ');
  if (s.stage === 'told') return { text: `Our data bank is not complete yet for: ${names}. I can plan without it.`, options: ['insist', 'drop'] };
  if (s.stage === 'warned') return { text: `For ${names} I would have to search the web instead of our bank. Web-only planning makes more mistakes: places can be closed, moved or wrong. The result will be labelled "${WEB_LABEL}" and costs ${creditsFor('web_search', 1)} credits per search (at most ${WEB_SEARCH_LIMITS.max_uses}). Do you agree?`, options: ['yes', 'no'] };
  if (s.stage === 'granted') return { text: `Thanks. I will search the web for ${names} and label everything it finds "${WEB_LABEL}".`, options: [] };
  return { text: `Understood: ${names} will not be in your plan.`, options: [] };
}

/** One step of the conversation. Anything out of order leaves the state unchanged: a yes can only come after the warning. */
export function advance(s: ConsentState, answer: ConsentAnswer, now: string): ConsentState {
  if (s.stage === 'told') return answer === 'insist' ? { ...s, stage: 'warned', asked_at: now } : answer === 'drop' ? { ...s, stage: 'declined', answered_at: now } : s;
  if (s.stage === 'warned') return answer === 'yes' ? { ...s, stage: 'granted', answered_at: now } : answer === 'no' ? { ...s, stage: 'declined', answered_at: now } : s;
  return s;
}

/** The only gate for the search tool. */
export function canSearch(s: ConsentState | null | undefined): boolean { return !!s && s.stage === 'granted'; }
/** Gaps the traveller declined are left out of the plan: ids the writer must not use. */
export function leftOutGaps(s: ConsentState | null | undefined): Gap[] { return s && s.stage === 'declined' ? s.gaps : []; }

const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item';
export interface WebFinding { name: string; region_id: string; anime_id?: string; why: string; minutes?: number }

/** Adds web findings to a copy of the pack as places with ids "web-<slug>", flagged and unverified. Existing ids are never overwritten. */
export function extendPackWithWeb(pack: DataPack, findings: WebFinding[]): DataPack {
  const ids = new Set(pack.regions.flatMap((r) => r.places.map((p) => p.id)));
  const regions = pack.regions.map((r) => ({ ...r, places: [...r.places] }));
  const added: string[] = [];
  for (const f of findings.slice(0, WEB_SEARCH_LIMITS.max_items)) {
    const r = regions.find((x) => x.id === f.region_id);
    let id = `web-${slug(f.name)}`;
    if (!r || ids.has(id) || /https?:|www\./i.test(f.name)) continue;
    const place: PackPlace = { id, name: f.name.slice(0, 80), cluster_id: r.cluster_ids[0], place_type: 'web-find', visit_minutes: Math.min(240, Math.max(30, Math.round(f.minutes ?? 90))), anime_ids: f.anime_id ? [f.anime_id] : [], confidence: 'web-search', how_to_get_there: null, needs_bus_ferry_or_car: false, not_peer_reviewed: true, based_on_web_search: true };
    r.places.push(place); ids.add(id); added.push(id);
  }
  return { ...pack, regions, not_peer_reviewed: [...new Set([...pack.not_peer_reviewed, ...added])].sort() };
}

/** Every web-found item used in the plan, with the label that must be shown next to it. Never empty for a used web item. */
export function webLabels(plan: PlanV1, pack: DataPack): { id: string; name: string; label: string }[] {
  const web = new Map(pack.regions.flatMap((r) => r.places).filter((p) => p.based_on_web_search).map((p) => [p.id, p.name]));
  const used = new Set<string>();
  for (const d of plan.days) for (const part of [d.morning, d.afternoon, d.evening]) for (const id of part.place_ids) if (web.has(id)) used.add(id);
  return [...used].sort().map((id) => ({ id, name: web.get(id)!, label: WEB_LABEL }));
}

/** One log line per use, no personal data: what was searched for, how many uses, how big, what it cost. */
export function webSearchLog(info: { gaps: Gap[]; uses: number; tokens_in?: number; tokens_out?: number; found: number; at: string }) {
  return { event: 'web_search', at: info.at, items: info.gaps.map((g) => g.id), uses: info.uses, tokens_in: info.tokens_in ?? null, tokens_out: info.tokens_out ?? null, found: info.found, credits: creditsFor('web_search', info.uses) };
}
