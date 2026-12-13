// Free text at any step: turns what the language model (or the local fallback) read into one clear
// list of brief changes, or one clarifying question. Pure functions, tested in web/scripts/test-revise.mjs.
const iso = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? new Date(x + 'T00:00:00Z') : null);
const int = (x, lo, hi) => (Number.isInteger(x) && x >= lo && x <= hi ? x : null);
const MIX = { anime_only: 'Anime only', mostly_anime: 'Mostly anime + some traditional', equal_mix: 'Equal mix' };
const TR = { rail_only: 'Rail and metro only', rail_taxi: 'Mix, you decide', rent_car: 'I will rent a car' };
const CAT = { 'anime-pilgrimage': 'Anime Pilgrimage', 'manga-sleepover': 'Manga Sleepover', 'otaku-districts': 'Otaku Districts', 'capsule-cyberpunk': 'Capsule / Cyberpunk', 'character-themed': 'Character Themed', ryokan: 'Traditional Ryokan' };
const CAP = { budget: 70, mid: 130, premium: 250, luxury: null };

/** r: model result. ctx: {today: Date, iataOf: fn}. Returns {changes, clarify, answer}; changes holds only fields that really change. */
export function readRevision(r, ctx) {
  const out = { changes: {}, clarify: null, answer: null };
  if (!r || typeof r !== 'object') return out;
  const c = out.changes;
  const city = typeof r.origin_city === 'string' ? r.origin_city.trim().slice(0, 60) : '';
  const code = typeof r.origin_iata === 'string' && /^[A-Za-z]{3}$/.test(r.origin_iata) ? r.origin_iata.toUpperCase() : null;
  if (city || code) { const ok = ctx.iataOf(code || city) || ctx.iataOf(city); if (ok) c.origin = city && ctx.iataOf(city) ? city : (code || city); else out.clarify = `I do not know the airport for "${city || code}". Which city or airport code should I use?`; }
  const f = iso(r.earliest_start), t = iso(r.latest_start) || f, mn = int(r.min_days, 2, 30), mx = int(r.max_days, 2, 30) || mn;
  if (f && f < ctx.today) out.clarify = out.clarify || 'That date is already in the past. Which date in the future do you mean?';
  else if (f || mn) c.dates = { from: f, to: f ? (t >= f ? t : f) : null, min: mn, max: mn ? Math.max(mx, mn) : null };
  let men = int(r.men, 0, 9), women = int(r.women, 0, 9); const kids = int(r.children, 0, 9), ad = int(r.adults, 1, 9);
  if (ad && men == null && women == null) { men = Math.ceil(ad / 2); women = Math.floor(ad / 2); }
  if (men != null || women != null || kids != null || typeof r.pet === 'boolean') c.travellers = { men, women, kids, pet: typeof r.pet === 'boolean' ? r.pet : null };
  const cab = (Array.isArray(r.cabin) ? r.cabin : []).filter((x) => ['Economy', 'Premium economy', 'Business / First'].includes(x)); if (cab.length) c.cabin = cab;
  if (r.max_price_per_night > 0) c.price = { n: Math.round(r.max_price_per_night), tier: null };
  else if (r.hotel_tier && r.hotel_tier in CAP) c.price = { n: CAP[r.hotel_tier], tier: r.hotel_tier };
  if (MIX[r.culture_mix]) c.mix = MIX[r.culture_mix];
  const st = (Array.isArray(r.stay_styles) ? r.stay_styles : []).map((x) => CAT[x]).filter(Boolean); if (st.length) c.stay = st;
  if (TR[r.transport]) c.tr = TR[r.transport];
  const an = (Array.isArray(r.anime_titles) ? r.anime_titles : []).map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 6); if (an.length) c.anime = an;
  if (typeof r.clarify === 'string' && r.clarify.trim() && !Object.keys(c).length) out.clarify = r.clarify.trim().slice(0, 240);
  else if (typeof r.clarify === 'string' && r.clarify.trim()) out.clarify = out.clarify || r.clarify.trim().slice(0, 240);
  if (typeof r.answer === 'string' && r.answer.trim()) out.answer = r.answer.trim().slice(0, 300);
  return out;
}

/** Local fallback when the model is off or failed: only what a plain pattern can read safely. */
export function readLocal(text, ctx) {
  const c = {}; const t = String(text);
  const m = t.match(/\bfrom\s+([A-Za-z][A-Za-z .'-]{1,30}?)(?=$|[,.;]|\s+(?:on|in|at|to|for|and)\b)/i);
  if (m && ctx.iataOf(m[1].trim())) c.origin = m[1].trim();
  const d = ctx.parseDates ? ctx.parseDates(t) : {};
  if (d && (d.from || d.min)) c.dates = { from: d.from || null, to: d.to || d.from || null, min: d.min || null, max: d.max || d.min || null };
  const p = t.match(/\$\s*(\d{2,4})|(\d{2,4})\s*(?:usd|dollars?)/i); if (p) c.price = { n: +(p[1] || p[2]), tier: null };
  return { changes: c, clarify: null, answer: null };
}

/** Which step must run again after the changes. cur = step index shown in the header (0 anime ... 9 plan). */
export function whatNext(changes, cur) {
  const k = Object.keys(changes);
  if (!k.length) return 'none';
  const trip = k.some((x) => ['origin', 'dates', 'travellers', 'cabin'].includes(x));
  if (trip && cur >= 3) return changes.dates ? 'events' : 'flights';
  if (trip) return 'noted';
  const prefs = k.some((x) => ['price', 'mix', 'stay', 'tr'].includes(x));
  if (prefs && cur >= 7) return 'sketches';
  return 'noted';
}
