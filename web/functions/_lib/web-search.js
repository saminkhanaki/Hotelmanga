// Web search for items the data bank lacks (Part 4-m20). Runs ONLY after the traveller agreed (consent stage "granted").
// Findings become places "web-<slug>" in a copy of the data pack, flagged and labelled "Based on web search". No URL is kept.
import { callTool } from './llm.js';
import { canSearch, extendPackWithWeb, webSearchLog, WEB_SEARCH_LIMITS, WEB_LABEL } from '../../../planner/src/index.ts';

const TOOL = { name: 'submit_web_places', description: 'Submit the places you found by searching the web. Only real, currently open places. No URLs.', schema: { type: 'object', properties: {
  places: { type: 'array', items: { type: 'object', properties: {
    name: { type: 'string' }, region_id: { type: 'string', description: 'id of one region from the pack where it is, or the nearest one' },
    anime_id: { type: 'string', description: 'id of the anime it belongs to, when it does' }, why: { type: 'string', description: 'one short sentence' },
    minutes: { type: 'integer', description: 'typical visit length in minutes' } }, required: ['name', 'region_id', 'why'] } },
}, required: ['places'] } };

const SYSTEM = `You help build a trip plan for Japan. Our data bank has no places for the items listed. The traveller agreed that you search the web for them. Search, then call submit_web_places.
Rules: only places that exist and are open to visitors; use the region ids from the message; do not write URLs or prices; if you find nothing reliable, return an empty list. Never invent a place. Keep names exactly as the source writes them in English letters.`;

/**
 * consent: the recorded ConsentState. Without stage "granted" this throws before any model call.
 * Returns { pack (extended copy), found, usage, log }. `call` replaces the model call in tests.
 */
export async function searchWebForGaps(env, pack, consent, { call = callTool, now = new Date().toISOString(), logger = console.log } = {}) {
  if (!canSearch(consent)) throw new Error('web search is not allowed: the traveller has not agreed');
  const regions = pack.regions.map((r) => ({ id: r.id, name: r.hub_name }));
  const user = JSON.stringify({ items: consent.gaps.map((g) => ({ kind: g.kind, id: g.id, name: g.name })), regions, dates: { from: pack.trip.arrive_at.slice(0, 10), to: pack.trip.depart_at.slice(0, 10) } });
  const r = await call(env, { role: 'write', system: SYSTEM, tool: TOOL, user, maxTokens: WEB_SEARCH_LIMITS.max_output_tokens, timeoutMs: 90000, webSearch: { consent: true, maxUses: WEB_SEARCH_LIMITS.max_uses } });
  const raw = Array.isArray(r?.input?.places) ? r.input.places : [];
  const findings = raw.filter((p) => p && typeof p.name === 'string' && typeof p.region_id === 'string').map((p) => ({ name: p.name, region_id: p.region_id, anime_id: typeof p.anime_id === 'string' ? p.anime_id : undefined, why: String(p.why ?? '').slice(0, 200), minutes: Number(p.minutes) || undefined }));
  const extended = extendPackWithWeb(pack, findings);
  const found = extended.regions.reduce((s, x) => s + x.places.filter((p) => p.based_on_web_search).length, 0);
  const uses = Math.min(WEB_SEARCH_LIMITS.max_uses, r?.searches ?? 0);
  const log = webSearchLog({ gaps: consent.gaps, uses, tokens_in: r?.usage?.in, tokens_out: r?.usage?.out, found, at: now });
  logger('[web-search]', JSON.stringify(log));
  return { pack: extended, found, usage: r?.usage ?? null, log, label: WEB_LABEL };
}
