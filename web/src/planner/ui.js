// HotelManga planner screen (v0.1 test). Buttons first; the free-text bar asks the chat connector (Claude Haiku) to fill the same brief.
// Everything about the plan comes from the engine + data/index.json. Live prices/ratings/flights come from /api/* connectors and fail softly.
import { DEFAULT_BRIEF, buildSketches, buildLookup, validatePlan, mapsLink } from './engine.js';

const root = document.getElementById('planner-root');
const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const post = async (route, body) => { try { const r = await fetch('/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j.error || 'error', message: j.message || j.hint }; } catch { return { error: 'network' }; } };

let index, L, api = { providers: [] };
let brief = { ...DEFAULT_BRIEF, price_bands: ['mid', 'premium'] };
let step = 0, seed = 1, sketches = [], plan = null;
const has = (kind) => api.providers.some((p) => p.kind === kind && p.enabled);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAY = [['anime-pilgrimage', 'Anime pilgrimage'], ['manga-sleepover', 'Manga sleepover'], ['otaku-districts', 'Otaku districts'], ['capsule-cyberpunk', 'Capsule / cyberpunk'], ['character-themed', 'Character themed'], ['ryokan', 'Traditional ryokan']];
const ORIGINS = [['IST', 'Istanbul'], ['DXB', 'Dubai'], ['LON', 'London'], ['PAR', 'Paris'], ['NYC', 'New York'], ['LAX', 'Los Angeles'], ['SYD', 'Sydney']];

function chips(items, selected, multi, onPick) {
  const w = $('<div class="chips" role="group"></div>');
  for (const [v, label] of items) {
    const b = $(`<button type="button" class="chip" aria-pressed="false">${esc(label)}</button>`);
    const sync = () => { const on = multi ? selected().includes(v) : selected() === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
    b.onclick = () => { onPick(v); w.querySelectorAll('.chip').forEach((x) => x.__sync?.()); }; b.__sync = sync; sync(); w.append(b);
  }
  return w;
}
const toggle = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

// ---------- start date ----------
function startDate() {
  if (brief.start_date) return new Date(brief.start_date + 'T00:00:00Z');
  const now = new Date(); let y = now.getUTCFullYear(); const m = brief.month ? brief.month - 1 : (now.getUTCMonth() + 2) % 12;
  let d = new Date(Date.UTC(y, m, 10)); if (d - now < 30 * 864e5) d = new Date(Date.UTC(y + 1, m, 10)); return d;
}
const iso = (d) => d.toISOString().slice(0, 10);
const plus = (d, n) => new Date(d.getTime() + n * 864e5);
const fmt = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------- steps ----------
const STEPS = [
  { title: 'Which anime do you love?', hint: 'Pick one or more. Not sure? Skip and we start from the places.', render(c) {
    const items = index.anime.slice().sort((a, b) => b.location_ids.length - a.location_ids.length).map((a) => [a.id, `${a.title_en.split(':')[0]} (${a.location_ids.length})`]);
    c.append(chips(items, () => brief.anime_ids, true, (v) => { brief.anime_ids = toggle(brief.anime_ids, v); }));
  } },
  { title: 'Only anime places, or Japanese culture too?', render(c) {
    c.append(chips([['anime_only', 'Anime only'], ['mostly_anime', 'Mostly anime, some culture'], ['equal_mix', 'Equal mix']], () => brief.culture_mix, false, (v) => { brief.culture_mix = v; }));
  } },
  { title: 'What kind of stays do you like?', hint: 'Choose several, or none to see everything.', render(c) {
    c.append(chips(STAY, () => brief.stay_categories, true, (v) => { brief.stay_categories = toggle(brief.stay_categories, v); }));
  } },
  { title: 'How many nights?', render(c) {
    c.append(chips([[4, '3-5'], [7, '6-8'], [10, '9-12'], [14, '13+']], () => ({ 3: 4, 4: 4, 5: 4, 6: 7, 7: 7, 8: 7, 9: 10, 10: 10, 11: 10, 12: 10 }[brief.nights] ?? (brief.nights >= 13 ? 14 : brief.nights)), false, (v) => { brief.nights = v; }));
    const n = $(`<label class="num">or exact: <input type="number" min="2" max="21" value="${brief.nights}" aria-label="Number of nights"></label>`); n.querySelector('input').onchange = (e) => { brief.nights = Math.max(2, Math.min(21, +e.target.value || 7)); }; c.append(n);
  } },
  { title: 'When do you travel?', hint: 'A month is enough. Exact dates give live prices for your dates.', render(c) {
    c.append(chips(MONTHS.map((m, i) => [i + 1, m]), () => brief.month, false, (v) => { brief.month = v; brief.start_date = null; }));
    const d = $(`<label class="num">or first night: <input type="date" aria-label="First night" value="${brief.start_date || ''}"></label>`); d.querySelector('input').onchange = (e) => { brief.start_date = e.target.value || null; if (brief.start_date) brief.month = +brief.start_date.slice(5, 7); }; c.append(d);
  } },
  { title: 'Who is travelling?', render(c) {
    c.append(chips([[1, '1 adult'], [2, '2 adults'], [3, '3 adults'], [4, '4 adults']], () => brief.adults, false, (v) => { brief.adults = v; }));
    c.append(chips([[0, 'No children'], [1, '1 child'], [2, '2 children']], () => brief.children, false, (v) => { brief.children = v; }));
  } },
  { title: 'Budget per night?', hint: 'Choose several.', render(c) {
    c.append(chips([['budget', 'Budget'], ['mid', 'Mid'], ['premium', 'Premium'], ['luxury', 'Luxury']], () => brief.price_bands, true, (v) => { brief.price_bands = toggle(brief.price_bands, v); }));
  } },
  { title: 'A few last things (all optional)', render(c) {
    c.append($('<p class="q">Pace</p>')); c.append(chips([['relaxed', 'Relaxed'], ['balanced', 'Balanced'], ['packed', 'Packed']], () => brief.pace, false, (v) => { brief.pace = v; }));
    c.append($('<p class="q">Getting around</p>')); c.append(chips([['rail_only', 'Rail & metro only'], ['rail_taxi', 'Rail + taxi'], ['rent_car', 'I will rent a car']], () => brief.transport, false, (v) => { brief.transport = v; }));
    c.append($('<p class="q">Flying from (for flight prices)</p>')); c.append(chips(ORIGINS, () => brief.origin, false, (v) => { brief.origin = brief.origin === v ? null : v; }));
    const o = $(`<label class="num">other airport/city code: <input maxlength="3" size="4" value="${esc(brief.origin && !ORIGINS.some((x) => x[0] === brief.origin) ? brief.origin : '')}" aria-label="Airport code"></label>`); o.querySelector('input').onchange = (e) => { brief.origin = e.target.value.toUpperCase() || null; }; c.append(o);
  } },
];

function shell() { root.innerHTML = ''; const w = $('<div class="pl"></div>'); root.append(w); return w; }

function renderStep() {
  const w = shell(); const s = STEPS[step];
  w.append($(`<div class="prog" aria-label="Step ${step + 1} of ${STEPS.length}"><span style="width:${((step + 1) / STEPS.length) * 100}%"></span></div>`));
  w.append($(`<h2>${esc(s.title)}</h2>`)); if (s.hint) w.append($(`<p class="hint">${esc(s.hint)}</p>`));
  const c = $('<div class="body"></div>'); s.render(c); w.append(c);
  const nav = $('<div class="nav"></div>');
  if (step > 0) { const b = $('<button class="btn btn-ghost" type="button">Back</button>'); b.onclick = () => { step--; renderStep(); }; nav.append(b); }
  const sk = $('<button class="btn btn-ghost" type="button">Skip</button>'); sk.onclick = next; nav.append(sk);
  const n = $(`<button class="btn" type="button">${step === STEPS.length - 1 ? 'Build my plan' : 'Next'}</button>`); n.onclick = next; nav.append(n); w.append(nav);
  w.append(freeText());
  w.append(statusLine());
}
function next() { if (step < STEPS.length - 1) { step++; renderStep(); } else showSketches(); }

// ---------- free text (Claude Haiku via /api/chat) ----------
function freeText() {
  const f = $(`<form class="free"><label class="sr-only" for="ft">Type your trip idea</label><input id="ft" maxlength="500" placeholder="${has('llm_chat') ? 'Or just type: “10 nights in April, I love Hyouka”' : 'Typing needs the chat connector (not connected here); use the buttons'}" ${has('llm_chat') ? '' : 'disabled'}><button class="btn" ${has('llm_chat') ? '' : 'disabled'}>Send</button><p class="reply" aria-live="polite"></p></form>`);
  f.onsubmit = async (e) => {
    e.preventDefault(); const text = f.querySelector('input').value.trim(); if (!text) return;
    const out = f.querySelector('.reply'); out.textContent = 'Thinking…';
    const r = await post('chat', { text, brief, anime: index.anime.map((a) => ({ id: a.id, title_en: a.title_en })) });
    if (r.error) { out.textContent = 'The chat is not available right now. The buttons still work.'; return; }
    applyPatch(r.patch || {}); document.querySelector('.free .reply').textContent = r.reply || 'Got it.';
  };
  return f;
}
function applyPatch(p) {
  const ok = { nights: (v) => Number.isInteger(v) && v >= 2 && v <= 21, month: (v) => Number.isInteger(v) && v >= 1 && v <= 12, adults: (v) => Number.isInteger(v) && v >= 1 && v <= 6, children: (v) => Number.isInteger(v) && v >= 0 && v <= 6, pace: (v) => ['relaxed', 'balanced', 'packed'].includes(v), transport: (v) => ['rail_only', 'rail_taxi', 'rent_car'].includes(v), culture_mix: (v) => ['anime_only', 'mostly_anime', 'equal_mix'].includes(v), origin: (v) => typeof v === 'string' && /^[A-Za-z]{3}$/.test(v) };
  for (const [k, f] of Object.entries(ok)) if (k in p && f(p[k])) brief[k] = k === 'origin' ? p[k].toUpperCase() : p[k];
  const ids = new Set(index.anime.map((a) => a.id)); if (Array.isArray(p.anime_ids)) brief.anime_ids = [...new Set([...brief.anime_ids, ...p.anime_ids.filter((x) => ids.has(x))])];
  if (Array.isArray(p.price_bands)) brief.price_bands = p.price_bands.filter((x) => ['budget', 'mid', 'premium', 'luxury'].includes(x));
  if (Array.isArray(p.stay_categories)) brief.stay_categories = p.stay_categories.filter((x) => STAY.some((s) => s[0] === x));
  renderStep();
}
function statusLine() {
  const names = { hotel_price: 'Agoda prices', flights: 'Flight prices', place_info: 'Place ratings', llm_chat: 'Chat' };
  return $(`<p class="status">Live connections: ${api.providers.map((p) => `${names[p.kind] || p.kind} ${p.enabled ? '✓' : '✗'}`).join(' · ') || 'none (offline mode)'}</p>`);
}

// ---------- sketches ----------
function showSketches() {
  sketches = buildSketches(index, brief, seed, L);
  const w = shell(); w.append($('<h2>Your route options</h2>'));
  if (!sketches.length) { w.append($('<p>We have no verified places for this combination yet. Try another anime or go back.</p>')); const b = $('<button class="btn" type="button">Back</button>'); b.onclick = () => { step = 0; renderStep(); }; w.append(b); return; }
  if (sketches[0].spare_note) w.append($(`<p class="hint">${esc(sketches[0].spare_note)}</p>`));
  for (const s of sketches) {
    const car = s.days.filter((d) => d.transport?.mode === 'car_taxi').length;
    const c = $(`<div class="card sketch"><h3>${esc(s.label)}</h3><p>${esc(s.summary)}</p><p class="hint">${s.bases.length} stay${s.bases.length > 1 ? 's' : ''}${car ? ` · ${car} car/taxi day${car > 1 ? 's' : ''}` : ' · rail and walking only'}</p></div>`);
    const b = $('<button class="btn" type="button">Choose this</button>'); b.onclick = () => showPlan(s); c.append(b); w.append(c);
  }
  const nav = $('<div class="nav"></div>');
  const bk = $('<button class="btn btn-ghost" type="button">Change my answers</button>'); bk.onclick = () => { step = 0; renderStep(); };
  const more = $('<button class="btn btn-ghost" type="button">Show other options</button>'); more.onclick = () => { seed += 3; showSketches(); };
  nav.append(bk, more); w.append(nav); w.append(statusLine());
}

// ---------- plan ----------
function bookLinks(h, live) {
  const b = h.booking || {}; const out = [];
  if (b.agoda_url || live?.link) out.push(['Agoda', live?.link || b.agoda_url, live?.per_night ? `about ${live.currency === 'USD' ? '$' : live.currency + ' '}${Math.round(live.per_night)} / night (live)` : 'Check price']);
  if (b.trip_url) out.push(['Trip.com', b.trip_url, 'Check price']); if (b.hotels_url) out.push(['Hotels.com', b.hotels_url, 'Check price']);
  if (typeof b.booking_url === 'string' && /(^|\.)booking\.com\//.test(b.booking_url.replace(/^https?:\/\//, ''))) out.push(['Booking.com', b.booking_url, 'Check price']);
  return out;
}
const BAND = { budget: '¥ budget', mid: '¥¥ mid', premium: '¥¥¥ premium', luxury: '¥¥¥¥ luxury' };

function hotelCard(id, base, live) {
  const h = L.hotels.get(id); const links = bookLinks(h, live);
  const g = h.guest_rating ? ` · ${h.guest_rating.score}/10 (${h.guest_rating.platform})` : '';
  const c = $(`<div class="hotel"><b>${esc(h.name_en)}</b><span class="hint">${esc(BAND[h.price_band] || '')}${esc(g)} · ${esc((h.categories || []).filter((x) => x !== 'general').join(', '))}</span></div>`);
  if (live?.per_night) c.append($(`<span class="live">About ${live.currency === 'USD' ? '$' : esc(live.currency) + ' '}${Math.round(live.per_night)} per night for your dates (live from Agoda, test)</span>`));
  c.append($(`<a class="lnk" href="/stay/${esc(h.id)}/" target="_blank" rel="noopener">See stay page</a>`));
  if (links.length) {
    const d = $(`<details class="book"><summary class="btn">Book this stay</summary><div class="panel">${links.map(([n, u, p]) => `<a class="opt" href="${esc(u)}" target="_blank" rel="sponsored noopener"><span>${esc(n)}</span><span class="pp">${esc(p)}</span></a>`).join('')}<p class="fine">Affiliate links: we may earn a commission at no extra cost to you.</p></div></details>`); c.append(d);
  } else c.append($('<p class="fine">No partner link yet. Book on your usual site.</p>'));
  return c;
}

function showPlan(p) {
  plan = p; const errs = validatePlan(index, p, L); const sd = startDate();
  const w = shell(); w.append($(`<h2>${esc(p.label)}: ${esc(p.summary)}</h2>`));
  w.append($(`<p class="hint">First night ${fmt(sd)} · ${brief.adults} adult${brief.adults > 1 ? 's' : ''}${brief.children ? ` + ${brief.children} child${brief.children > 1 ? 'ren' : ''}` : ''}. ${brief.start_date ? '' : 'Dates are an example in your month; pick exact dates for exact prices.'}</p>`));
  if (errs.length) w.append($(`<p class="warn">Plan check found: ${esc(errs.join('; '))}</p>`));
  for (const x of [...p.warnings, ...p.relaxed]) w.append($(`<p class="warn">${esc(x)}</p>`));

  // flights
  const fl = $('<div class="card flights"><h3>Flights</h3><p class="hint" data-s>' + (brief.origin ? 'Looking up fares…' : 'Add your departure airport in the last question to see fares.') + '</p></div>'); w.append(fl);
  // bases with hotels
  const hotelSlots = {};
  w.append($('<h3>Where you stay</h3>'));
  for (const b of p.bases) {
    const ci = plus(sd, b.first_day - 1);
    const box = $(`<div class="card base"><h4>Stay ${b.index + 1}: ${esc(b.area)}</h4><p class="hint">${fmt(ci)} to ${fmt(plus(ci, b.nights))} · ${b.nights} nights</p><div class="hotels"></div></div>`);
    for (const id of b.options) { const hc = hotelCard(id, b, null); hc.dataset.id = id; box.querySelector('.hotels').append(hc); (hotelSlots[b.index] ||= []).push(hc); }
    w.append(box);
  }
  // days
  w.append($('<h3>Day by day</h3>'));
  for (const d of p.days) {
    const date = plus(sd, d.n - 1);
    const el = $(`<details class="day" ${d.n <= 2 ? 'open' : ''}><summary><b>Day ${d.n}</b> · ${fmt(date)} · ${esc(d.area.split(' - ')[0])}${d.transport ? ` <span class="badge ${d.transport.mode === 'car_taxi' ? 'car' : ''}">${d.transport.mode === 'car_taxi' ? 'car / taxi' : d.transport.minutes < 11 ? 'walk' : 'rail / metro'}</span>` : ''}${d.light ? ' <span class="badge">light day</span>' : ''}</summary></details>`);
    if (d.items.length) { const ul = $('<ul class="items"></ul>'); for (const id of d.items) { const pl = L.places.get(id); ul.append($(`<li data-place="${esc(id)}"><a href="/places/${esc(id)}/" target="_blank" rel="noopener">${esc(pl.name_en)}</a> <span class="hint">about ${pl.visit_minutes || 60} min</span> <a class="map" href="${esc(mapsLink(pl))}" target="_blank" rel="noopener">Map</a><span class="ta"></span>${pl.how_to_get_there ? `<br><span class="hint">${esc(pl.how_to_get_there)}</span>` : ''}</li>`)); } el.append(ul); }
    else el.append($(`<p class="hint">${d.theme === 'departure' ? '' : 'Free day: rest, shop or revisit a favourite.'}</p>`));
    if (d.transport) el.append($(`<p class="hint">${esc(d.transport.note)}</p>`));
    for (const x of d.warnings) el.append($(`<p class="warn">${esc(x)}</p>`));
    if (d.items.length) { const b = $('<button class="btn btn-ghost small" type="button">Show Tripadvisor ratings</button>'); b.onclick = () => ratings(el, d, b); if (has('place_info')) el.append(b); }
    w.append(el);
  }
  const nav = $('<div class="nav"></div>'); const bk = $('<button class="btn btn-ghost" type="button">Other route options</button>'); bk.onclick = showSketches; const pr = $('<button class="btn btn-ghost" type="button">Print / save as PDF</button>'); pr.onclick = () => print(); nav.append(bk, pr); w.append(nav);
  w.append($('<p class="fine">Prices are live or cached from our partners and can change. Ratings come from Tripadvisor. Times are approximate. This is a test version.</p>'));
  w.append(statusLine());
  scrollTo({ top: 0 });
  livePrices(p, sd, hotelSlots); liveFlights(p, sd, fl);
}

async function livePrices(p, sd, slots) {
  if (!has('hotel_price')) return;
  for (const b of p.bases) {
    const ci = plus(sd, b.first_day - 1);
    const r = await post('hotel-prices', { hotels: b.options.map((id) => { const h = L.hotels.get(id); return { id, name: h.name_en, prefecture: h.prefecture, agoda_hotel_id: h.agoda_hotel_id || null }; }), checkin: iso(ci), checkout: iso(plus(ci, b.nights)), adults: brief.adults, children: brief.children, currency: 'USD' });
    if (r.error) continue;
    (slots[b.index] || []).forEach((el) => { const live = r.prices?.[el.dataset.id]; if (live) { const nc = hotelCard(el.dataset.id, b, live); nc.dataset.id = el.dataset.id; el.replaceWith(nc); } });
  }
}
async function liveFlights(p, sd, box) {
  const s = box.querySelector('[data-s]'); if (!brief.origin) return;
  if (!has('flights')) { s.textContent = 'Flight connector not connected here.'; return; }
  const first = L.hotels.get(p.bases[0].hotel_id); const dest = ['Osaka', 'Kyoto', 'Hyogo', 'Nara'].includes(first.prefecture) ? 'osaka' : 'tokyo';
  const r = await post('flights', { origin: brief.origin, destination: dest, depart: iso(sd), nights: p.nights, adults: brief.adults, currency: 'USD' });
  if (r.error || !r.offers?.length) { s.textContent = r.notes?.[0] || 'No fares found right now. Try other dates.'; return; }
  s.remove(); box.append($(`<p class="hint">${esc(brief.origin)} → ${dest === 'tokyo' ? 'Tokyo' : 'Osaka'}, round trip, about these prices per person:</p>`));
  for (const o of r.offers) box.append($(`<a class="opt" ${o.link ? `href="${esc(o.link)}" target="_blank" rel="sponsored noopener"` : ''}><span>${esc(fmt(new Date(o.depart + 'T00:00:00Z')))} → ${esc(fmt(new Date(o.return + 'T00:00:00Z')))} (${o.days} days)${o.transfers != null ? ` · ${o.transfers} stop${o.transfers === 1 ? '' : 's'}` : ''}${o.airline ? ' · ' + esc(o.airline) : ''}</span><span class="pp">about $${Math.round(o.price)}</span></a>`));
  box.append($('<p class="fine">Cached fares. The final price is on the booking site.</p>'));
}
async function ratings(el, d, btn) {
  btn.disabled = true; btn.textContent = 'Loading…';
  const r = await post('place-info', { places: d.items.slice(0, 8).map((id) => { const p = L.places.get(id); return { id, name: p.name_en, lat: p.lat, lng: p.lng }; }) });
  if (r.error) { btn.textContent = 'Ratings not available right now'; return; }
  let n = 0; for (const [id, info] of Object.entries(r.places || {})) { const li = el.querySelector(`li[data-place="${id}"] .ta`); if (li && info.rating) { li.textContent = ` · Tripadvisor ${info.rating}/5${info.reviews ? ` (${info.reviews} reviews)` : ''}`; n++; } }
  btn.textContent = n ? 'Ratings loaded' : 'No Tripadvisor match found for these places';
}

// ---------- start ----------
(async function start() {
  try {
    const [i, s] = await Promise.all([fetch('/data/index.json').then((r) => r.json()), fetch('/api/status').then((r) => r.json()).catch(() => ({ providers: [] }))]);
    index = i; api = s; L = buildLookup(index);
  } catch { root.innerHTML = '<p>The planner could not load its data. Please reload.</p>'; return; }
  const q = new URLSearchParams(location.search); const a = q.get('anime'); if (a && L.anime.has(a)) { brief.anime_ids = [a]; step = 1; }
  window.__hm = { get brief() { return brief; }, set brief(v) { brief = v; }, get plan() { return plan; } };
  renderStep();
})();
