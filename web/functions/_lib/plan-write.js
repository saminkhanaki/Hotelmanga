// Plan writer (Part 4-m17). Haiku writes the whole itinerary itself (bases, nights, days) and only from the data pack the code builds.
// One forced tool call returns structured JSON that refers to items by id. It never carries a URL: the server turns `slot` ids into links (4-m19).
// The code inspects the result (4-m18) and sends exact errors back; `repairDays` rewrites only the faulty days.
import { callTool } from './llm.js';

export const PARTS = ['morning', 'afternoon', 'evening'];
export const NOTE_TOPICS = ['budget_hotel', 'anime_share', 'transport', 'events_holidays', 'assumption'];

const part = { type: 'object', properties: {
  text: { type: 'string', description: 'One or two plain sentences. No times, no URLs, no prices.' },
  place_ids: { type: 'array', items: { type: 'string' }, description: 'ids of places from the pack' },
  venue_ids: { type: 'array', items: { type: 'string' } },
  event_ids: { type: 'array', items: { type: 'string' } },
  link_slots: { type: 'array', items: { type: 'string' }, description: 'slot ids from pack.link_slots, e.g. ticket:... ; never a URL' },
  travel_leg: { type: 'object', properties: { from_region: { type: 'string' }, to_region: { type: 'string' } }, description: 'only when this part is a move between regions; both ids must be a pair in pack.legs' },
}, required: ['text'] };
export const DAY_SCHEMA = { type: 'object', properties: {
  day: { type: 'integer' }, date: { type: 'string' }, region_id: { type: 'string', description: 'id of the base region the traveller sleeps in that night' },
  theme: { type: 'string', description: 'three to six words' }, morning: part, afternoon: part, evening: part,
}, required: ['day', 'date', 'region_id', 'theme', 'morning', 'afternoon', 'evening'] };

export const PLAN_TOOL = { name: 'submit_plan', description: 'Submit the whole itinerary as structured data. Use only ids from the data pack.', schema: { type: 'object', properties: {
  overview: { type: 'string', description: 'Three or four sentences: dates, the main event inside the trip, the anime/culture split.' },
  notes: { type: 'array', description: 'Notes before you go, ordered by importance: budget_hotel, anime_share, transport, events_holidays, assumption.', items: { type: 'object', properties: {
    topic: { type: 'string', enum: NOTE_TOPICS }, text: { type: 'string', description: 'One sentence.' }, suggestion: { type: 'string', description: 'One concrete question or action for the traveller.' } }, required: ['topic', 'text'] } },
  bases: { type: 'array', description: 'Route table. One row per stay, in order. Nights add up to the trip nights.', items: { type: 'object', properties: {
    region_id: { type: 'string' }, nights: { type: 'integer' }, style: { type: 'string' }, hotel_id: { type: ['string', 'null'], description: 'a hotel id from pack.regions[].hotels, or null when none fits' },
    focus: { type: 'string', description: 'Short: what this stay is for.' } }, required: ['region_id', 'nights', 'style', 'hotel_id', 'focus'] } },
  days: { type: 'array', items: DAY_SCHEMA },
  getting_around: { type: 'array', items: { type: 'object', properties: { from_region: { type: 'string' }, to_region: { type: 'string' }, note: { type: 'string' } }, required: ['from_region', 'to_region'] } },
  booking_checklist: { type: 'array', items: { type: 'object', properties: { slot: { type: 'string', description: 'a slot id from pack.link_slots' }, text: { type: 'string' } }, required: ['slot', 'text'] } },
  anime_share_percent: { type: 'integer', description: 'Your honest estimate of the share of parts that are anime places or events.' },
}, required: ['overview', 'notes', 'bases', 'days'] } };

export const FIX_TOOL = { name: 'submit_fix', description: 'Submit corrected versions of ONLY the faulty days (and the bases table only if a night-level error asks for it).', schema: { type: 'object', properties: {
  days: { type: 'array', items: DAY_SCHEMA }, bases: PLAN_TOOL.schema.properties.bases, note: { type: 'string', description: 'Optional one sentence for Notes before you go if something cannot be fixed.' } }, required: ['days'] } };

export const SYSTEM_PROMPT = `You write a trip itinerary for an anime fan visiting Japan. You are given a DATA PACK as JSON. It is the only source of facts you may use.

HOW YOU WORK
- You choose the layout yourself: which regions (bases) to stay in, how many nights in each, and the order of days. The pack lists candidate regions with places, hotels, events and travel legs. Respect pack.rules (at most max_bases bases, at least min_nights_per_base nights each, no part of a day over max_fill_ratio of usable time, rail legs only from pack.legs).
- Nights in bases must add up to pack.trip.nights. There is one day per date from arrival to departure.
- Day 1 starts at landing (use pack.trip.day1_usable_minutes) and its evening is light. The last day keeps a buffer (pack.trip.last_day_usable_minutes). If preferences.pace is relaxed, keep the end of the trip light.
- Every day has a morning, an afternoon and an evening. Put nightlife in the evening. Do not write hours of the day or hour-by-hour schedules.
- Choose a hotel for each base only from that region's hotels in the pack. Prefer the style the traveller asked for, live prices within preferences.nightly_cap_jpy, and few hotel changes. If no hotel fits, set hotel_id to null and say so in the notes.

ONLY FROM THE PACK
- Refer to places, venues, events, hotels and regions by their pack id. Never add a place, hotel, restaurant or route from your own memory.
- Transport between regions: use only pack.legs (minutes and mode are given). Never write a transport time or line from memory. Places with needs_bus_ferry_or_car true need a local bus, ferry, boat or car: if the traveller wants rail and metro only, do NOT silently drop such a place: keep it out of the days but add a note that asks whether to include it.
- If pack.missing lists venues, tickets, airport_transfers or events, tell the traveller in one sentence in the notes that this data is incomplete for this trip. Do not fill the gap yourself. If an item has not_peer_reviewed, say "Not peer reviewed" next to it in the notes once.
- Events inside the trip (pack.events) shape the plan: build days around them on dates inside first_day_in_trip..last_day_in_trip.
- Public holidays and busy days in pack.calendar are real: mention the ones that affect the plan.

NEVER
- Never write a URL, web address or email. Links are built by the server. To offer a ticket, booking or transfer, put its slot id (from pack.link_slots) in link_slots or booking_checklist.
- Never write vague phrases such as "check the timetable", "check the route in advance" or "roughly 1.5 to 2 hours". Give a number from the pack or leave the sentence out.
- Never end with offers such as "want me to build a budget tracker?".
- Never write prices. The budget is filled in by code.

BE HONEST
- If the anime share you can reach is lower than the traveller asked for (preferences.culture_mix), say it in the notes with the real reason (for example "this anime has only N days of places") as a plain statement. Never phrase it as an offer or a question (no "want me to", "would you like", "I can also"): put the concrete next step in the note's suggestion field, for example "Add another anime to raise the share".
- Notes before you go: at most seven, ordered by importance: budget and hotel, anime share, transport, events and holidays, then assumptions. One sentence each plus one concrete suggestion or question.
- Write in the language given in "locale" in the user message, otherwise English. Plain, friendly, short.

Call submit_plan with the whole plan.`;

export const FIX_SYSTEM_PROMPT = `${SYSTEM_PROMPT.split('Call submit_plan')[0]}
REPAIR MODE
You already wrote a plan. A code inspector found the errors listed below. Each error has a code, the day or night it belongs to, and the real numbers. Fix only those days (and the bases table only when an error is about nights or hotels). Do not touch other days. Use only the data pack. Call submit_fix with the corrected days.`;

/** The compact user message: the pack and the brief fields the writer needs. */
export function planUserMessage(pack, extra = {}) {
  return JSON.stringify({ pack, ...extra });
}

const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x, n = 600) => (typeof x === 'string' ? x.slice(0, n) : '');
const ids = (x) => arr(x).filter((v) => typeof v === 'string' && v).slice(0, 12);
function cleanPart(p) {
  const o = { text: str(p?.text, 400), place_ids: ids(p?.place_ids), venue_ids: ids(p?.venue_ids), event_ids: ids(p?.event_ids), link_slots: ids(p?.link_slots) };
  const t = p?.travel_leg;
  if (t && typeof t.from_region === 'string' && typeof t.to_region === 'string') o.travel_leg = { from_region: t.from_region, to_region: t.to_region };
  return o;
}
export function cleanDay(d) {
  return { day: Math.round(Number(d?.day)), date: str(d?.date, 10), region_id: str(d?.region_id, 80), theme: str(d?.theme, 80), morning: cleanPart(d?.morning), afternoon: cleanPart(d?.afternoon), evening: cleanPart(d?.evening) };
}
function cleanBases(b) {
  return arr(b).map((x) => ({ region_id: str(x?.region_id, 80), nights: Math.round(Number(x?.nights)) || 0, style: str(x?.style, 40), hotel_id: typeof x?.hotel_id === 'string' && x.hotel_id ? x.hotel_id : null, focus: str(x?.focus, 160) }));
}

/** Turn the model's tool arguments into the stored plan shape. Small models send strings for lists: unwrap and clamp. Returns null if there is no usable days list. */
export function normalizePlan(input) {
  if (!input || typeof input !== 'object') return null;
  let o = input;
  if (!('days' in o)) { const v = Object.values(o); if (v.length === 1 && v[0] && typeof v[0] === 'object') o = v[0]; }
  for (const k of ['days', 'bases', 'notes', 'getting_around', 'booking_checklist']) if (typeof o[k] === 'string') { try { o = { ...o, [k]: JSON.parse(o[k]) }; } catch { /* leave it */ } }
  const days = arr(o.days).map(cleanDay).filter((d) => Number.isInteger(d.day) && d.day >= 1).sort((a, b) => a.day - b.day);
  if (!days.length) return null;
  return {
    schema: 'plan/1', overview: str(o.overview, 900),
    notes: arr(o.notes).filter((n) => NOTE_TOPICS.includes(n?.topic)).slice(0, 7).map((n) => ({ topic: n.topic, text: str(n.text, 360), ...(n.suggestion ? { suggestion: str(n.suggestion, 240) } : {}) })),
    bases: cleanBases(o.bases), days,
    getting_around: arr(o.getting_around).filter((g) => typeof g?.from_region === 'string' && typeof g?.to_region === 'string').map((g) => ({ from_region: g.from_region, to_region: g.to_region, note: str(g.note, 240) })),
    booking_checklist: arr(o.booking_checklist).filter((c) => typeof c?.slot === 'string').map((c) => ({ slot: c.slot, text: str(c.text, 200) })),
    anime_share_percent: Number.isFinite(Number(o.anime_share_percent)) ? Math.max(0, Math.min(100, Math.round(Number(o.anime_share_percent)))) : null,
  };
}

// ---- quick text lint: the forbidden things from the architecture doc (4.4 and 6). The inspector (4-m18) reuses it.
const VAGUE = [/check (the )?(timetable|time ?table|schedule|route)/i, /check .{0,30}in advance/i, /roughly \d(\.\d)? (to|-) \d(\.\d)? hours?/i, /\bdouble[- ]check\b/i];
const CLOSING_OFFER = /(want me to|would you like me to|shall i|let me know if you(?:'d| would) like me to|i can also (?:build|make|create))/i;
const URL_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|jp|net|org|io|co)\b)/i;
const CLOCK = /\b([01]?\d|2[0-3]):[0-5]\d\b|\b\d{1,2}\s?(am|pm)\b/i;
export function planTexts(plan) {
  const out = [{ where: 'overview', text: plan.overview }];
  plan.notes.forEach((n, i) => { out.push({ where: `notes[${i}]`, text: `${n.text} ${n.suggestion ?? ''}` }); });
  for (const d of plan.days) for (const p of PARTS) out.push({ where: `day ${d.day} ${p}`, day: d.day, text: `${d[p].text}${p === 'morning' ? ` ${d.theme}` : ''}` });
  plan.bases.forEach((b, i) => out.push({ where: `bases[${i}]`, text: b.focus }));
  plan.getting_around.forEach((g, i) => out.push({ where: `getting_around[${i}]`, text: g.note }));
  plan.booking_checklist.forEach((c, i) => out.push({ where: `booking_checklist[${i}]`, text: c.text }));
  return out;
}
export function lintPlan(plan) {
  const out = [];
  for (const { where, day, text } of planTexts(plan)) {
    if (!text) continue;
    if (URL_RE.test(text)) out.push({ code: 'URL_IN_TEXT', where, day, detail: 'a web address was written' });
    if (VAGUE.some((r) => r.test(text))) out.push({ code: 'VAGUE_PHRASE', where, day, detail: 'vague phrase instead of a number or a link' });
    if (CLOSING_OFFER.test(text)) out.push({ code: 'CLOSING_OFFER', where, day, detail: 'closing offer' });
    if (CLOCK.test(text)) out.push({ code: 'HOUR_BY_HOUR', where, day, detail: 'a clock time was written' });
  }
  return out;
}

// ---- the two calls
/** One forced tool call writes the whole plan. `call` can be replaced in tests. */
export async function writePlan(env, pack, { call = callTool, locale = 'en' } = {}) {
  const r = await call(env, { role: 'write', system: SYSTEM_PROMPT, tool: PLAN_TOOL, user: planUserMessage(pack, { locale }), maxTokens: 8000, timeoutMs: 90000 });
  const plan = normalizePlan(r?.input);
  return { plan, usage: r?.usage ?? null, model: r?.model ?? null, stop: r?.stop ?? null };
}

/** Rewrites only the days named by the errors. Every other day stays byte-identical. errors: [{code, day?, night?, detail, numbers}] */
export async function repairDays(env, plan, errors, pack, { call = callTool } = {}) {
  const faulty = new Set(errors.map((e) => e.day).filter((d) => Number.isInteger(d)));
  const baseFix = errors.some((e) => e.night != null || e.scope === 'bases');
  if (!faulty.size && !baseFix) return { plan, changed: [], usage: null };
  const user = JSON.stringify({ pack, errors, faulty_days: plan.days.filter((d) => faulty.has(d.day)), bases: plan.bases, all_day_themes: plan.days.map((d) => ({ day: d.day, date: d.date, region_id: d.region_id, theme: d.theme })) });
  const r = await call(env, { role: 'write', system: FIX_SYSTEM_PROMPT, tool: FIX_TOOL, user, maxTokens: 4000, timeoutMs: 60000 });
  const input = r?.input && typeof r.input === 'object' ? r.input : null;
  if (!input) return { plan, changed: [], usage: r?.usage ?? null };
  return { ...mergeFix(plan, input, faulty, baseFix), usage: r?.usage ?? null };
}

/** Applies a fix: only days in `faulty` are replaced, bases only when a night-level error asked for it. */
export function mergeFix(plan, fix, faulty, allowBases) {
  const byDay = new Map(arr(typeof fix.days === 'string' ? safeJson(fix.days) : fix.days).map(cleanDay).filter((d) => faulty.has(d.day)).map((d) => [d.day, d]));
  const changed = [...byDay.keys()].sort((a, b) => a - b);
  const next = { ...plan, days: plan.days.map((d) => byDay.get(d.day) ?? d) };
  if (allowBases) { const b = cleanBases(typeof fix.bases === 'string' ? safeJson(fix.bases) : fix.bases); if (b.length) next.bases = b; }
  if (typeof fix.note === 'string' && fix.note.trim()) next.notes = [...plan.notes, { topic: 'assumption', text: str(fix.note, 360) }].slice(0, 7);
  return { plan: next, changed };
}
const safeJson = (s) => { try { return JSON.parse(s); } catch { return []; } }; // hoisted use above is inside a function, so this is defined in time
