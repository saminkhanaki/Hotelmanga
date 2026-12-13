// Connector registry. To add a new API: create a file in providers/ that exports
//   { id, kind, requires: ['ENV_NAME'], run(env, params) }
// and add it to the list below. The site code talks to /api/<kind> only, never to a provider directly,
// so a provider can be swapped or added without touching the planner screens.
//   kinds now: hotel_price, flights (cached fares), flights_live (real prices and times; first enabled wins: SerpApi Google Flights, then Sky Scrapper; Kayak can be added later; ?provider=id picks one), place_info, llm_chat
import agoda from './providers/agoda.js';
import travelpayouts from './providers/travelpayouts.js';
import tripadvisor from './providers/tripadvisor.js';
import anthropic from './providers/anthropic.js';
import skyscrapper from './providers/skyscrapper.js';
import serpapi from './providers/serpapi.js';

export const PROVIDERS = [agoda, travelpayouts, serpapi, skyscrapper, tripadvisor, anthropic];

export const enabled = (env, p) => (p.isEnabled ? p.isEnabled(env) : p.requires.every((k) => env[k]));

export function status(env) {
  return PROVIDERS.map((p) => ({ id: p.id, kind: p.kind, enabled: enabled(env, p), needs: p.needsFor ? p.needsFor(env) : p.requires }));
}
export function providerFor(env, kind, wanted) {
  const list = PROVIDERS.filter((p) => p.kind === kind && (!wanted || p.id === wanted));
  return list.find((p) => enabled(env, p)) ?? null;
}
