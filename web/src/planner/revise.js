// Free text at any step: turns what the language model (or the local fallback) read into one clear
// list of brief changes, or one clarifying question. Pure functions, tested in web/scripts/test-revise.mjs.
const iso = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(x || '') ? new Date(x + 'T00:00:00Z') : null);
const int = (x, lo, hi) => (Number.isInteger(x) && x >= lo && x <= hi ? x : null);
const MIX = { anime_only: 'Anime only', mostly_anime: 'Mostly anime + some traditional', equal_mix: 'Equal mix' };
const TR = { rail_only: 'Rail and metro only', rail_taxi: 'Mix, you decide', rent_car: 'I will rent a car' };
const CAT = { 'anime-pilgrimage': 'Anime Pilgrimage', 'manga-sleepover': 'Manga Sleepover', 'otaku-districts': 'Otaku Districts', 'capsule-cyberpunk': 'Capsule / Cyberpunk', 'character-themed': 'Character Themed', ryokan: 'Traditional Ryokan' };
// Approximate rates to US dollars (the planner works in USD; hotel prices are checked live at booking). Update when the finance module lands.
export const USD_PER = { USD: 1, GBP: 1.27, EUR: 1.08, JPY: 0.0067, CAD: 0.73, AUD: 0.65, NZD: 0.6, CHF: 1.12, CNY: 0.14, HKD: 0.128, TWD: 0.031, KRW: 0.00073, SGD: 0.74, MYR: 0.22, THB: 0.028, IDR: 0.000063, PHP: 0.017, VND: 0.00004, INR: 0.012, AED: 0.27, SAR: 0.27, ILS: 0.27, TRY: 0.03, RUB: 0.011, PLN: 0.25, CZK: 0.043, HUF: 0.0027, SEK: 0.095, NOK: 0.093, DKK: 0.145, MXN: 0.05, BRL: 0.18, ARS: 0.001, ZAR: 0.054, EGP: 0.02, IRR: 0.0000238 };
export const SYMBOL = { USD: '$', GBP: '£', EUR: '€', JPY: '¥' };
export const toUsd = (n, cur) => Math.round(n * (USD_PER[cur] || 1));
export const money = (n, cur) => (SYMBOL[cur] || cur + ' ') + Math.round(n).toLocaleString('en-US');
/** Reads "£120", "120 GBP", "under 90 euros", "15000 yen" from text. Returns {n, cur} or null. */
export function moneyFrom(text) {
  const t = String(text); let cur = null;
  if (/£|\bgbp\b|\bpounds?\b|\bquid\b/i.test(t)) cur = 'GBP'; else if (/€|\beur\b|\beuros?\b/i.test(t)) cur = 'EUR';
  else if (/¥|\bjpy\b|\byen\b/i.test(t)) cur = 'JPY'; else if (/\busd\b|\$|\bdollars?\b/i.test(t)) cur = 'USD';
  const m = t.replace(/,/g, '').match(/(\d{2,6})/); if (!m) return null;
  return { n: +m[1], cur };
}
const CAP = { budget: 70, mid: 130, premium: 250, luxury: null };

/** r: model result. ctx: {today: Date, iataOf: fn}. Returns {changes, clarify, answer}; changes holds only fields that really change. */
const norm = (x) => String(x || '').toLowerCase().normalize('NFKC').replace(/[\s‌‏‎]+/g, ' ').replace(/[.,;:!?"'“”‘’()\[\]]/g, '').trim();
/** True when the quote really is in the typed text: exact after tidying case/punctuation, or most of its words are in the text (the model may shorten or reorder a quote, never invent one). */
export const quoted = (text, q) => {
  const t = norm(text), e = norm(q); if (!e) return false; if (t.includes(e)) return true;
  const w = e.split(' ').filter((x) => x.length > 1 || /\d/.test(x)); if (!w.length) return false;
  return w.filter((x) => t.includes(x)).length / w.length >= 0.75;
};
const GROUPS = { origin: ['origin_city', 'origin_iata'], dates: ['earliest_start', 'latest_start', 'min_days', 'max_days'], travellers: ['men', 'women', 'children', 'adults', 'pet'], cabin: ['cabin'], price: ['max_price_per_night', 'price_currency', 'hotel_tier'], anime: ['anime_titles'], stay: ['stay_styles'], mix: ['culture_mix'], transport: ['transport'], cities: ['cities_min', 'cities_max'] };
/** The model sometimes sends the evidence as a JSON string, or as a list: accept those. */
function evidenceOf(r) {
  let e = r.evidence; if (typeof e === 'string') { try { e = JSON.parse(e); } catch { e = null; } }
  if (Array.isArray(e)) e = Object.fromEntries(e.filter((x) => x && x.field).map((x) => [x.field, x.quote ?? x.text ?? null]));
  if (!e || typeof e !== 'object') return null;
  return Object.values(e).some((v) => typeof v === 'string' && v.trim()) ? e : null; // all empty = the model skipped it
}
const has = (r, k) => (Array.isArray(r[k]) ? r[k].length > 0 : r[k] !== null && r[k] !== undefined && r[k] !== false);
/** No evidence object at all (model ignored it): keep only what can be checked in the text itself. */
function groundedLocally(g, r, text) {
  const t = norm(text);
  if (g === 'origin') return [r.origin_city, r.origin_iata].some((x) => x && t.includes(norm(x)));
  if (g === 'anime') return (r.anime_titles || []).every((x) => norm(x).split(' ').filter((w) => w.length > 2).some((w) => t.includes(w)));
  if (g === 'cabin') return /econom|business|first class|premium/.test(t);
  if (g === 'dates') return /\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|month|weekend|tomorrow|next/.test(t);
  if (g === 'travellers') return /\d|alone|solo|myself|just me|couple|family|wife|husband|friend|kid|child|partner|girlfriend|boyfriend|two|three|four/.test(t);
  if (g === 'price') return /\d/.test(t) || /cheap|budget|luxur|mid|premium/.test(t);
  if (g === 'cities') return /\d/.test(t) || /cities|city|places/.test(t);
  return false;
}
export function readRevision(r0, ctx) {
  const out = { changes: {}, clarify: null, answer: null, dropped: [] };
  if (!r0 || typeof r0 !== 'object') return out;
  let r = r0;
  if (typeof ctx.text === 'string') { // drop every field group the visitor did not actually say
    r = { ...r0 }; const ev = evidenceOf(r0);
    for (const [g, keys] of Object.entries(GROUPS)) {
      if (!keys.some((k) => has(r0, k))) continue;
      const ok = ev ? quoted(ctx.text, ev[g]) : groundedLocally(g, r0, ctx.text);
      if (!ok) { out.dropped.push(g); for (const k of keys) r[k] = Array.isArray(r0[k]) ? [] : null; }
    }
  }
  const c = out.changes;
  const city = typeof r.origin_city === 'string' ? r.origin_city.trim().slice(0, 60) : '';
  const code = typeof r.origin_iata === 'string' && /^[A-Za-z]{3}$/.test(r.origin_iata) ? r.origin_iata.toUpperCase() : null;
  if (city || code) { const ok = ctx.iataOf(code || city) || ctx.iataOf(city); if (ok) c.origin = city && ctx.iataOf(city) ? city : (code || city); else out.clarify = `I do not know the airport for "${city || code}". Which city or airport code should I use?`; }
  const f = iso(r.earliest_start), t = iso(r.latest_start) || f, mn = int(r.min_days, 2, 30), mx = int(r.max_days, 2, 30) || mn;
  if (f && f < ctx.today) out.clarify = out.clarify || 'That date is already in the past. Which date in the future do you mean?';
  else if (f || mn) c.dates = { from: f, to: f ? (t >= f ? t : f) : null, min: mn, max: mn ? Math.max(mx, mn) : null };
  let men = int(r.men, 0, 9), women = int(r.women, 0, 9); const kids = int(r.children, 0, 9), ad = int(r.adults, 1, 9);
  if (men != null || women != null || kids != null || ad || typeof r.pet === 'boolean') c.travellers = { men, women, kids, adults: men == null && women == null ? ad : null, pet: typeof r.pet === 'boolean' ? r.pet : null };
  const cab = (Array.isArray(r.cabin) ? r.cabin : []).filter((x) => ['Economy', 'Premium economy', 'Business / First'].includes(x)); if (cab.length) c.cabin = cab;
  if (r.max_price_per_night > 0) {
    const cu = typeof r.price_currency === 'string' ? r.price_currency.toUpperCase() : null, amt = Math.round(r.max_price_per_night);
    if (cu && USD_PER[cu]) c.price = { n: toUsd(amt, cu), tier: null, orig: cu === 'USD' ? null : { n: amt, cur: cu } };
    else if (cu) { out.clarify = out.clarify || `I cannot convert ${cu} yet. Please give the price in US dollars, euros, pounds or yen.`; }
    else { out.askPrice = amt; out.clarify = (typeof r.clarify === 'string' && r.clarify.trim()) ? r.clarify.trim().slice(0, 240) : `Which currency is ${amt} a night: US dollars, pounds, euros, yen or another?`; }
  }
  else if (r.hotel_tier && r.hotel_tier in CAP) c.price = { n: CAP[r.hotel_tier], tier: r.hotel_tier };
  if (MIX[r.culture_mix]) c.mix = MIX[r.culture_mix];
  const st = (Array.isArray(r.stay_styles) ? r.stay_styles : []).map((x) => CAT[x]).filter(Boolean); if (st.length) c.stay = st;
  if (TR[r.transport]) c.tr = TR[r.transport];
  const an = (Array.isArray(r.anime_titles) ? r.anime_titles : []).map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 6); if (an.length) c.anime = an;
  const cmin = int(r.cities_min, 1, 8), cmax = int(r.cities_max, 1, 8) || cmin; if (cmin) c.cities = { min: cmin, max: Math.max(cmin, cmax) };
  if (typeof r.clarify === 'string' && r.clarify.trim() && !Object.keys(c).length) out.clarify = r.clarify.trim().slice(0, 240);
  else if (typeof r.clarify === 'string' && r.clarify.trim()) out.clarify = out.clarify || r.clarify.trim().slice(0, 240);
  if (typeof r.answer === 'string' && r.answer.trim()) out.answer = r.answer.trim().slice(0, 600);
  return out;
}

/** Local fallback when the model is off or failed: only what a plain pattern can read safely. */
export function readLocal(text, ctx) {
  const c = {}; const t = String(text);
  const m = t.match(/\bfrom\s+([A-Za-z][A-Za-z .'-]{1,30}?)(?=$|[,.;]|\s+(?:on|in|at|to|for|and)\b)/i);
  if (m && ctx.iataOf(m[1].trim())) c.origin = m[1].trim();
  const d = ctx.parseDates ? ctx.parseDates(t) : {};
  if (d && (d.from || d.min)) c.dates = { from: d.from || null, to: d.to || d.from || null, min: d.min || null, max: d.max || d.min || null };
  const mf = moneyFrom(t); if (mf && mf.cur && USD_PER[mf.cur]) c.price = { n: toUsd(mf.n, mf.cur), tier: null, orig: mf.cur === 'USD' ? null : mf };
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

/** Start dates (Date, UTC) inside the window [s0, s0+W] whose trip of L days catches the event {st,en}: fully when it fits, else partly. Up to 3, earliest to latest. */
export function startsToCatch(x, { s0, W, L }) {
  const day = (d) => Math.round((d.getTime() - s0.getTime()) / 864e5), add = (n) => new Date(s0.getTime() + n * 864e5);
  const full = [Math.max(day(x.en) - L + 1, 0), Math.min(day(x.st), W)], ov = [Math.max(day(x.st) - L + 1, 0), Math.min(day(x.en), W)];
  const r = full[0] <= full[1] ? full : ov; if (r[0] > r[1]) return [];
  return [...new Set([r[0], Math.round((r[0] + r[1]) / 2), r[1]])].map(add);
}

const near = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
/** Fallback when the model gave nothing usable: anime titles found by name in the text (one-letter typos allowed). */
export function scanAnime(text, titles) {
  const t = norm(text), tw = t.split(' ');
  return titles.filter((x) => { const n = norm(x).replace(/!/g, ''); if (t.includes(n)) return true; const words = n.split(' ').filter((w) => w.length > 2); const hit = words.filter((w) => tw.some((y) => near(w, y))); return words.length >= 2 && hit.length >= Math.min(words.length, 2) && words.slice(0, 2).every((w) => tw.some((y) => near(w, y))); });
}

const timeOk = (x) => (/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(x || '')) ? String(x).padStart(5, '0') : null);
/** Flight times typed at the flight step. Each side counts only when the model quoted the visitor's own words for it. */
export function readFlightTimes(r, ctx) {
  const out = { arrival: { date: null, time: null }, departure: { date: null, time: null }, answer: null };
  if (!r || typeof r !== 'object') return out;
  let ev = r.evidence; if (typeof ev === 'string') { try { ev = JSON.parse(ev); } catch { ev = null; } }
  const gate = (side) => { if (typeof ctx.text !== 'string') return true; const q = ev && typeof ev === 'object' ? ev[side] : null; return q ? quoted(ctx.text, q) : /\d/.test(ctx.text); };
  const day = (x) => { const d = iso(x); return d && d >= ctx.today ? x : null; };
  if (gate('arrival')) { out.arrival.date = day(r.arrival_date); out.arrival.time = timeOk(r.arrival_time); }
  if (gate('departure')) { out.departure.date = day(r.departure_date); out.departure.time = timeOk(r.departure_time); }
  if (typeof r.answer === 'string' && r.answer.trim()) out.answer = r.answer.trim().slice(0, 600);
  return out;
}
/** The four confirmed values are the source of truth for the itinerary. */
export function checkFlightTimes({ arrDate, arrTime, depDate, depTime }) {
  if (!iso(arrDate) || !timeOk(arrTime) || !iso(depDate) || !timeOk(depTime)) return { ok: false, error: 'Please fill in all four: arrival date and time, departure date and time.' };
  const days = Math.round((iso(depDate) - iso(arrDate)) / 864e5);
  if (days < 2) return { ok: false, error: 'Your departure must be at least 2 days after you land, so there is time to plan.' };
  if (days > 30) return { ok: false, error: 'That is more than 30 days in Japan. Please check the dates.' };
  return { ok: true, days, arrH: +timeOk(arrTime).slice(0, 2) + +timeOk(arrTime).slice(3) / 60, depH: +timeOk(depTime).slice(0, 2) + +timeOk(depTime).slice(3) / 60 };
}
/** Event dates with years when the run is long or crosses a new year ("17 Oct 2026 to 14 Feb 2027"). */
export function fmtEventRange(st, en, fmt, fmtY) { const long = (en - st) / 864e5 >= 60 || st.getUTCFullYear() !== en.getUTCFullYear(); return long ? `${fmtY(st)} to ${fmtY(en)}` : (en > st ? `${fmt(st)} to ${fmt(en)}` : fmt(st)); }

/** Who is travelling, for hotels with a gender policy. Unknown (not stated) is never guessed. */
export function genderGroup({ men = null, women = null, adultsOnly = 0 }) {
  if (adultsOnly || men == null || women == null) return 'unknown';
  if (men > 0 && women > 0) return 'mixed';
  if (women > 0) return 'women';
  if (men > 0) return 'men';
  return 'unknown';
}
/** A hotel with a gender restriction is allowed only when the whole group fits it. Unknown group: only hotels without a restriction. */
export function genderOk(policy, group) {
  if (!policy || policy === 'mixed') return true;
  if (policy === 'women-only') return group === 'women';
  if (policy === 'men-only') return group === 'men';
  return true;
}
export const GENDER_WHY = 'I ask because some hotels in Japan have gender restrictions (for example women-only or men-only floors and capsule hotels). You do not have to say. If you prefer not to, that is fine: I will only consider hotels without gender restrictions.';

/** 24-hour time from what a person types: "14:35", "1435", "9:05", "905", "6.20", also "6:20pm". Returns "HH:MM" or null. */
export function normalizeTime(x) {
  const t = String(x || '').trim().toLowerCase().replace(/\s+/g, '');
  const m = t.match(/^(\d{1,2})(?:[:.h]?(\d{2}))?(am|pm)?$/) || t.match(/^(\d{3,4})(am|pm)?$/);
  if (!m) return null;
  let h, mi, ap;
  if (m.length === 3 && m[1].length >= 3) { const d = m[1].padStart(4, '0'); h = +d.slice(0, 2); mi = +d.slice(2); ap = m[2]; } else { h = +m[1]; mi = m[2] != null ? +m[2] : 0; ap = m[3]; }
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}
/** Keeps the box 24-hour while typing: digits only, a colon after the hour. */
export function maskTime(raw) {
  const d = String(raw || '').replace(/[^\d]/g, '').slice(0, 4); if (d.length <= 2) return d;
  return +d.slice(0, 2) > 23 ? d.slice(0, 1) + ':' + d.slice(1, 3) : d.slice(0, 2) + ':' + d.slice(2); // "905" = 9:05, "1435" = 14:35
}

const MON_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Month options for "I am flexible": start about 10 days after `today` (a Date or {y,m,d}), then the next months.
 *  The first option starts on that day itself; the others start on the 10th. A month that is almost over (earliest start after the 24th) is skipped. */
export function flexMonths(today, count = 4, leadDays = 10) {
  const t = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + leadDays));
  let y = t.getUTCFullYear(), m = t.getUTCMonth(); const first = t.getUTCDate() <= 24;
  if (!first) { m++; if (m > 11) { m = 0; y++; } }
  const out = [];
  for (let i = 0; i < count; i++) {
    const mm = (m + i) % 12, yy = y + Math.floor((m + i) / 12);
    out.push({ label: `${MON_NAMES[mm]} ${yy}`, year: yy, month: mm + 1, start: (i === 0 && first) ? t : new Date(Date.UTC(yy, mm, 10)) });
  }
  return out;
}

export const FLEX_MIN = 7;
export const FLEX_LENS = ['1 week (7 days)', '10 days', '2 weeks (14 days)', '3 weeks (21 days)'];
/** Trip length from a chip or short typed text ("10 days", "2 weeks", "1 week (7 days)"); null when it is not clear. */
export function flexLenFrom(x) {
  const t = String(x || '').toLowerCase().trim();
  let m = t.match(/\((\d+)\s*days?\)/) || t.match(/^(\d{1,2})\s*(?:days?|nights?)?$/); if (m) return +m[1];
  m = t.match(/^(\d{1,2}|a|one|two|three|four)\s*weeks?$/);
  if (m) { const n = { a: 1, one: 1, two: 2, three: 3, four: 4 }[m[1]] || +m[1]; return n * 7; }
  return null;
}
