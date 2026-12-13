// Planner v2: tap-first flow on the plan engine (/planner package) running in the browser.
// Same look as v0.1 (.pm). Every name, price band and link comes from data/index.json. Optional features switch on from /api/status:
//   cached flight fares (Travelpayouts), typed-text understanding and AI day intros (language model), Turnstile bot check.
import { buildSketches, buildSkeleton, validateSkeleton, templateNotes, lockTrip, allocateStays, candidatesFor, proposeHotel, alternatives, confirmStay, allConfirmed, newLedger, refill, planEstimate, chargeAll, InsufficientCredits } from '../../../planner/src/index.ts';
import { encodeTrip } from './trip-share.js';
import { renderPlan } from './plan-view.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const STYLES = [['capsule-cyberpunk', 'Capsule cyberpunk'], ['manga-sleepover', 'Manga sleepover'], ['otaku-districts', 'Otaku district stay'], ['character-themed', 'Character themed'], ['ryokan', 'Ryokan'], ['general', 'Regular hotel']];
const CAPS = [['No limit', null], ['Up to ¥10,000', 10000], ['Up to ¥16,000', 16000], ['Up to ¥25,000', 25000], ['Up to ¥40,000', 40000]];
const CITIES = { london: 'LON', istanbul: 'IST', 'new york': 'NYC', 'los angeles': 'LAX', 'san francisco': 'SFO', chicago: 'CHI', dubai: 'DXB', doha: 'DOH', paris: 'PAR', rome: 'ROM', madrid: 'MAD', berlin: 'BER', frankfurt: 'FRA', amsterdam: 'AMS', toronto: 'YTO', vancouver: 'YVR', sydney: 'SYD', singapore: 'SIN', bangkok: 'BKK', delhi: 'DEL', mumbai: 'BOM', tehran: 'THR', moscow: 'MOW', cairo: 'CAI', seoul: 'SEL', 'mexico city': 'MEX', 'sao paulo': 'SAO' };
const yen = (n) => '¥' + Math.round(n).toLocaleString('en-US');
const LKEY = 'hm-credits-v1';

export function startPlannerV2(index, matrix, status = {}) {
  const log = $('#log');
  const bar = document.querySelector('.pm .bar');
  const on = new Set((status.providers || []).filter((p) => p.enabled).map((p) => p.kind));
  const cfg = status.config || {};
  const hasFlights = on.has('flights'), hasLlm = on.has('llm_chat');
  if (bar && !hasLlm) bar.style.display = 'none';
  const steps = ['Anime', 'Flights', 'Dates', 'Travellers', 'Budget', 'Stay style', 'Route', 'Hotels', 'Plan'];
  let ledger = loadLedger();
  const meter = () => ` · Credit ${Math.floor(ledger.balance_daily + ledger.balance_packs)}/${ledger.daily_cap}`;
  const setStep = (i) => { $('#stepl').textContent = `Step ${i + 1}/${steps.length}: ${steps[i]}${meter()}`; };
  const names = { place: new Map(index.locations.map((p) => [p.id, p])), hotel: new Map(index.hotels.map((h) => [h.id, h])), cluster: new Map(index.clusters.map((c) => [c.id, c])) };
  const add = (html, cls = 'm') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; log.appendChild(d); d.scrollIntoView({ block: 'nearest' }); return d; };
  const say = (html) => add(html, 'm');
  const you = (text) => add(esc(text), 'm u');
  const brief = { schema_version: 2, anime_ids: [], culture_mix: 'mostly_anime', origin: null, travellers: { men: 1, women: 1, child_ages: [], pet: false }, flight_mode: 'own_tickets', cabins: ['economy'], flight_ranking: 'balanced', dates: { start_date: null, end_date: null, month: null, nights: 10 }, nightly_cap_jpy: null, total_budget: null, stay_styles: ['general'], stay_free_text: null, stay_hints: [], hotel_mode: 'planner', pace: 'balanced', transport: 'mix', side_interests: [], first_trip: true, seed: null, locale: 'en' };
  const st = { window: null, sketches: [], sketch: null, skeleton: null, stayPlan: null, alt: {}, seed: String(Date.now() % 100000), pre: {}, flight: null };

  // ---- credits (this device; the server-side ledger arrives with sign-in)
  function loadLedger() {
    const today = new Date().toISOString().slice(0, 10), now = new Date().toISOString();
    let l; try { l = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch {}
    if (!l || !l.daily_cap) l = newLedger('device', 'guest', today, now);
    l = refill(l, today, now);
    try { localStorage.setItem(LKEY, JSON.stringify(l)); } catch {}
    return l;
  }
  const saveLedger = () => { try { localStorage.setItem(LKEY, JSON.stringify({ ...ledger, entries: ledger.entries.slice(-30) })); } catch {} };

  // ---- Turnstile (only when a site key is configured)
  let tsPromise = null;
  function turnstileToken() {
    if (!cfg.turnstile_site_key) return Promise.resolve(null);
    return new Promise((resolve) => {
      const run = () => {
        const box = document.createElement('div'); box.style.display = 'none'; document.body.appendChild(box);
        window.turnstile.render(box, { sitekey: cfg.turnstile_site_key, appearance: 'interaction-only', callback: (t) => { resolve(t); box.remove(); }, 'error-callback': () => { resolve(null); box.remove(); } });
      };
      if (window.turnstile) return run();
      tsPromise ??= new Promise((ok) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
      tsPromise.then(() => (window.turnstile ? run() : resolve(null)));
    });
  }
  async function post(route, body) {
    try { const r = await fetch('/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() : { error: r.status }; } catch { return { error: 'network' }; }
  }

  // ---- ui helpers
  function btn(label, fn, ghost) { const b = document.createElement('button'); b.type = 'button'; b.className = 'go' + (ghost ? ' ghost' : ''); b.textContent = label; b.style.marginRight = '8px'; b.onclick = fn; return b; }
  function chips(list, { multi = false, max = 99, cta = 'Continue', onDone }) {
    const sel = new Set();
    const w = add('', 'chips');
    list.forEach(([label, val]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = label; b.setAttribute('aria-pressed', 'false');
      b.onclick = () => {
        if (!multi) { w.remove(); you(label); onDone([val]); return; }
        if (sel.has(val)) sel.delete(val); else if (sel.size < max) sel.add(val);
        b.classList.toggle('on', sel.has(val)); b.setAttribute('aria-pressed', String(sel.has(val)));
      };
      w.appendChild(b);
    });
    if (multi) {
      const go = btn(cta, () => { w.remove(); go.remove(); you(sel.size ? list.filter(([, v]) => sel.has(v)).map(([l]) => l).join(', ') : 'No preference'); onDone([...sel]); });
      log.appendChild(go);
    }
  }
  function form(html, onSubmit, cta = 'Continue') {
    const d = add(`<form class="v2form" style="display:grid;gap:10px">${html}<button class="go" type="submit">${cta}</button></form>`, 'card');
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); if (onSubmit(new FormData(e.target)) !== false) d.remove(); };
  }

  // ---- typed text (language model, when switched on)
  async function describe(text) {
    you(text);
    const t = await turnstileToken();
    const r = await post('chat', { text, anime: index.anime.map((a) => ({ id: a.id, title_en: a.title_en })), brief: { anime_ids: brief.anime_ids }, turnstile: t });
    const patch = r && r.patch ? r.patch : null;
    if (!patch) { say('I could not read that. Please use the buttons.'); return; }
    const ids = (patch.anime_ids || []).filter((x) => index.anime.some((a) => a.id === x));
    if (ids.length) brief.anime_ids = [...new Set([...brief.anime_ids, ...ids])].slice(0, 4);
    if (patch.nights >= 2 && patch.nights <= 21) st.pre.nights = patch.nights;
    if (patch.month) { const now = new Date(); let y = now.getUTCFullYear(); if (patch.month - 1 < now.getUTCMonth() + 1) y++; st.pre.start = `${y}-${String(patch.month).padStart(2, '0')}-10`; }
    if (patch.adults) { st.pre.men = 1; st.pre.women = Math.max(0, patch.adults - 1); }
    if (patch.children) st.pre.kids = Array(patch.children).fill(8).join(', ');
    const cap = { budget: 10000, mid: 16000, premium: 25000, luxury: 40000 }; if (patch.price_bands?.length) st.pre.cap = cap[patch.price_bands.at(-1)] ?? null;
    say(esc(r.reply || 'Got it. I noted that.') + (ids.length ? ` Anime: ${ids.map((i) => esc(index.anime.find((a) => a.id === i).title_en.split(':')[0])).join(', ')}.` : ''));
  }
  if (hasLlm) {
    const send = () => { const v = $('#ft').value.trim(); if (!v) return; $('#ft').value = ''; describe(v); };
    $('#fs').onclick = send; $('#ft').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  }

  // ---- 1 anime
  function qAnime() {
    setStep(0);
    say('Welcome! Which anime do you love? Pick up to 4, or skip to get a mix of Japan highlights.' + (hasLlm ? ' You can also type your trip idea below.' : ''));
    const top = [...index.anime].sort((a, b) => b.location_ids.length - a.location_ids.length).slice(0, 14);
    chips(top.map((a) => [a.title_en.replace(/\s*\(.*?\)/, '').split(':')[0], a.id]), { multi: true, max: 4, onDone: (ids) => { if (ids.length) brief.anime_ids = ids; qOrigin(); } });
  }

  // ---- 2 origin (only when cached fares are switched on)
  function qOrigin() {
    if (!hasFlights) return qDates();
    setStep(1);
    say('Where will you fly from? Type a city or an airport code (for example London or LHR). I will look for cached fares.');
    form(`<label>From <input name="o" list="v2cities" placeholder="London" required autocomplete="off"><datalist id="v2cities">${Object.keys(CITIES).map((c) => `<option value="${c}">`).join('')}</datalist></label>`, (f) => {
      const raw = String(f.get('o')).trim(); const code = CITIES[raw.toLowerCase()] || (/^[A-Za-z]{3}$/.test(raw) ? raw.toUpperCase() : null);
      if (!code) { say('I know the big cities and any 3-letter airport code. Please type a code like LHR.'); return false; }
      brief.origin = { kind: 'airport', value: code }; you(`From ${raw}`); qDates();
    });
  }

  // ---- 3 dates
  function qDates() {
    setStep(2);
    say(hasFlights ? 'When do you want to leave, and how many nights in Japan? I will also check up to 3 days earlier or later.' : 'When do you want to travel? Add your flight times if you have them. If not, I assume noon and tell you so.');
    const t = st.pre.start || new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);
    const nOpts = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 21].map((n) => `<option ${n === (st.pre.nights || 10) ? 'selected' : ''}>${n}</option>`).join('');
    form(`<label>${hasFlights ? 'Arrive in Japan' : 'Arrive in Japan'} <input type="date" name="a" value="${t}" required></label>
      <label>Nights <select name="n">${nOpts}</select></label>
      ${hasFlights ? '' : '<label>Landing time (optional) <input type="time" name="at"></label><label>Departure flight time (optional) <input type="time" name="dt"></label>'}`, (f) => {
      const a = f.get('a'); const n = +f.get('n');
      if (!a) return false;
      const dep = new Date(Date.parse(a + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
      brief.dates = { start_date: a, end_date: null, month: null, nights: n };
      you(`${a}, ${n} nights`);
      if (hasFlights) return void qFlights(a, dep, n);
      setWindow(lockTrip({ arrive_at: f.get('at') ? `${a}T${f.get('at')}` : a, depart_at: f.get('dt') ? `${dep}T${f.get('dt')}` : dep, arrival_airport: 'HND', departure_airport: 'HND' }));
    });
  }
  function setWindow(w) {
    st.window = w;
    if (w.assumed_time) say('I assumed 12:00 for a flight time that is not known, so day 1 and the last day are approximate.');
    if (w.short_stay) say('This is a short stay, so I will keep it to one or two areas.');
    qTravellers();
  }

  // ---- flights (cached fares)
  async function qFlights(a, dep, n) {
    const w = say('Looking for fares…');
    const r = await post('flights/offers', { origin: brief.origin.value, brief });
    w.remove();
    const manual = () => setWindow(lockTrip({ arrive_at: a, depart_at: dep, arrival_airport: 'HND', departure_airport: 'HND' }));
    if (!r.available || !r.offers?.length) { say('I could not find cached fares for these dates. I will plan with your dates and noon flight times, and you can search flights yourself on the booking sites.'); return manual(); }
    say('Here are cached fares for return flights (about this price, not a live quote). Pick one, or keep your own dates.');
    const grid = add('', 'chips cards');
    for (const o of r.offers) {
      const tag = o.rank_tags.map((t) => ({ cheapest: 'Cheapest', fastest: 'Fastest', balanced: 'Balanced' })[t]).filter(Boolean).join(' · ');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip';
      b.innerHTML = `<b>${esc(tag || 'Option')}</b><br>${esc(o.outbound.depart_local.slice(0, 10))} to ${esc(o.inbound.depart_local.slice(0, 10))} (${o.nights} nights)<br>${esc(o.outbound.from)} to ${esc(o.outbound.to)} · about ${yen(o.price.amount)}${o.outbound.stops != null ? ` · ${o.outbound.stops === 0 ? 'direct' : o.outbound.stops + ' stop(s)'}` : ''}`;
      b.onclick = () => { grid.remove(); you(tag || 'Fare chosen'); st.flight = o; brief.dates = { start_date: o.outbound.depart_local.slice(0, 10), end_date: o.inbound.depart_local.slice(0, 10), month: null, nights: o.nights }; setWindow(lockTrip(o)); };
      grid.appendChild(b);
    }
    const own = btn('Keep my dates', () => { grid.remove(); own.remove(); you('Keep my dates'); manual(); }, true); log.appendChild(own);
  }

  // ---- 4 travellers
  function qTravellers() {
    setStep(3);
    say('Who is travelling?');
    form(`<label>Men <input type="number" name="m" min="0" max="9" value="${st.pre.men ?? 1}"></label>
      <label>Women <input type="number" name="w" min="0" max="9" value="${st.pre.women ?? 1}"></label>
      <label>Children (ages, comma separated, leave empty if none) <input type="text" name="c" placeholder="e.g. 4, 9" value="${esc(st.pre.kids || '')}"></label>
      <label><input type="checkbox" name="p"> A pet comes along</label>`, (f) => {
      const ages = String(f.get('c') || '').split(',').map((x) => parseInt(x)).filter((x) => x >= 0 && x < 18);
      const m = +f.get('m') || 0; const w = +f.get('w') || 0;
      if (m + w < 1) return false;
      brief.travellers = { men: m, women: w, child_ages: ages, pet: !!f.get('p') };
      you(`${m + w} adult(s)${ages.length ? ', ' + ages.length + ' child(ren)' : ''}${f.get('p') ? ', pet' : ''}`);
      qBudget();
    });
  }

  // ---- 5 budget
  function qBudget() {
    setStep(4);
    if (st.pre.cap !== undefined) { brief.nightly_cap_jpy = st.pre.cap; say(`I noted your hotel limit: ${st.pre.cap ? yen(st.pre.cap) + ' per night' : 'no limit'}.`); return qStyle(); }
    say('What is the most you want to pay per night for a room? Prices are approximate bands until a live price is checked.');
    chips(CAPS, { onDone: ([v]) => { brief.nightly_cap_jpy = v; qStyle(); } });
  }

  // ---- 6 style
  function qStyle() {
    setStep(5);
    say('What kind of stay do you like? Pick up to 3.');
    chips(STYLES.map(([v, l]) => [l, v]), { multi: true, max: 3, onDone: (v) => { brief.stay_styles = v.length ? v : ['general']; qRoute(); } });
  }

  // ---- 7 route sketches
  function qRoute() {
    setStep(6);
    st.sketches = buildSketches(index, matrix, brief, st.window, st.seed);
    say('Here are three ways to shape your trip. Pick one.');
    const grid = add('', 'chips cards');
    for (const sk of st.sketches) {
      const parts = sk.bases.map((b) => `<b>${b.nights} nights</b> ${esc(b.cluster_ids.slice(0, 3).map((id) => (names.cluster.get(id)?.name || id).split(' - ')[0]).join(', ') || 'around ' + b.region)}`);
      const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'chip';
      bt.innerHTML = `<b>${esc(sk.title)}</b><br>${parts.join('<br>')}`;
      bt.onclick = () => { grid.remove(); you(sk.title); st.sketch = sk; build(); };
      grid.appendChild(bt);
    }
  }

  function build() {
    st.skeleton = buildSkeleton(index, matrix, brief, st.window, st.sketch, { seed: st.seed, created: new Date().toISOString().slice(0, 10) });
    const problems = validateSkeleton(st.skeleton, index, brief);
    if (problems.length) console.warn('[planner v2] skeleton problems', problems);
    st.stayPlan = allocateStays(st.skeleton.bases, brief.stay_styles, brief.stay_hints);
    st.alt = {};
    setStep(7);
    const h = st.stayPlan.warnings.some((w) => w.code === 'MANY_HOTEL_CHANGES');
    say('Now your hotels. I propose one for each stay. Tell me if you dislike one and I will show others.' + (h ? ' Note: this plan has many hotel changes. Choose fewer styles for fewer moves.' : ''));
    nextStay();
  }

  // ---- 8 hotels
  const baseOf = (stay) => st.skeleton.bases.find((b) => b.base_id === stay.base_id);
  function nextStay() {
    const stay = st.stayPlan.stays.find((s) => s.status !== 'confirmed');
    if (!stay) return finalPlan();
    const base = baseOf(stay);
    const cands = candidatesFor(stay, base.cluster_ids, index.hotels, brief);
    present(stay, proposeHotel(stay, cands, base.city_key), cands, base);
  }
  function links(h) { const b = h.booking || {}; const o = []; if (b.agoda_url) o.push(['Agoda', b.agoda_url]); if (b.trip_url) o.push(['Trip.com', b.trip_url]); if (b.hotels_url) o.push(['Hotels.com', b.hotels_url]); if (b.booking_url) o.push(['Official site', b.booking_url]); return o.filter(([, u]) => /^https:\/\//.test(u)); }
  function present(stay, choice, cands, base) {
    const h = choice.hotel_id ? names.hotel.get(choice.hotel_id) : null;
    const when = `${stay.check_in} to ${stay.check_out} (${stay.nights} night${stay.nights > 1 ? 's' : ''})`;
    const card = add('', 'card pick');
    if (!h) {
      card.innerHTML = `<h4>${esc(when)}</h4><p>I have no checked hotel for this area yet, so use a hotel search for <b>${esc(base.city_key)}</b>. The planner will not invent one.</p>`;
      card.appendChild(btn('Continue', () => finish(stay, null, card)));
      return;
    }
    const price = choice.nightly_price ? `about ${yen(choice.nightly_price.amount)} per night, ${yen(choice.total_price.amount)} total (${choice.price_kind === 'band' ? 'price band, ' : ''}approximate)` : 'price not available';
    const warn = choice.warnings.map((w) => ({ SLIGHTLY_OVER_BUDGET: 'Slightly over your budget.', CAPSULE_CHILDREN_UNKNOWN: 'Check the child policy with the hotel.' })[w.code]).filter(Boolean).join(' ');
    card.innerHTML = `<h4>${esc(h.name_en)}</h4><p>${esc(when)} · ${esc(h.neighbourhood || h.city)}</p><p>${esc(price)}${warn ? ' · ' + esc(warn) : ''}</p>`;
    const row = document.createElement('div'); row.className = 'plat';
    links(h).forEach(([n, u]) => { const a = document.createElement('a'); a.className = 'pbtn'; a.href = u; a.target = '_blank'; a.rel = 'noopener sponsored'; a.textContent = n; row.appendChild(a); });
    card.appendChild(row);
    card.appendChild(btn('Looks good', () => finish(stay, h.id, card)));
    card.appendChild(btn('Show others', () => { card.remove(); others(stay, cands, base, [choice.hotel_id]); }, true));
  }
  function others(stay, cands, base, seen) {
    const alts = alternatives(stay, cands, seen);
    if (!alts.length) { say('That was the only hotel I have checked for this stay.'); return present(stay, proposeHotel(stay, cands, base.city_key), cands, base); }
    say('Here are the other options:');
    const grid = add('', 'cards');
    alts.forEach((c) => {
      const h = names.hotel.get(c.hotel_id);
      const d = document.createElement('div'); d.className = 'card';
      d.innerHTML = `<h4>${esc(h.name_en)}</h4><p>${esc(h.neighbourhood || h.city)} · ${c.nightly_price ? 'about ' + yen(c.nightly_price.amount) + ' per night' : 'price not available'}</p>`;
      d.appendChild(btn('Choose this one', () => { grid.remove(); finish(stay, h.id, null); }));
      grid.appendChild(d);
    });
  }
  function finish(stay, hotelId, card) {
    if (card) card.querySelectorAll('button').forEach((b) => b.remove());
    you(hotelId ? names.hotel.get(hotelId).name_en : 'Continue');
    st.stayPlan = confirmStay(st.stayPlan, stay.stay_id, hotelId);
    nextStay();
  }

  // ---- 9 final plan: credits, AI intros (or template), share
  async function finalPlan() {
    setStep(8);
    if (!allConfirmed(st.stayPlan)) return;
    const lines = [{ op: 'itinerary_day', units: st.skeleton.days.length }, { op: 'itinerary_overhead', units: 1 }, { op: 'hotel_proposal', units: st.stayPlan.stays.length }];
    try { ledger = chargeAll(ledger, lines, new Date().toISOString()); saveLedger(); setStep(8); }
    catch (e) {
      if (!(e instanceof InsufficientCredits)) throw e;
      say(`Your free credit for today is used up (a full plan costs about ${planEstimate(ledger, st.skeleton.days.length, st.stayPlan.stays.length).credits} credits). It refills tomorrow, up to ${ledger.daily_cap}. Your choices are saved on this page until then.`);
      return;
    }
    let notes = templateNotes(st.skeleton, index);
    if (cfg.writer) {
      const w = say('Writing your day intros…');
      const t = await turnstileToken();
      const r = await post('plan/write', { skeleton: st.skeleton, turnstile: t });
      w.remove();
      if (r.notes) notes = r.notes;
    }
    say('Your plan is ready.');
    const holder = add('', 'plan-holder'); renderPlan(holder, index, { skeleton: st.skeleton, stayPlan: st.stayPlan, notes });
    const row = add('', 'chips');
    row.appendChild(btn('Copy share link', async (e) => {
      const url = `${location.origin}/trip/#${encodeTrip({ brief, window: st.window, sketchId: st.sketch.sketch_id, seed: st.seed, stayPlan: st.stayPlan })}`;
      try { await navigator.clipboard.writeText(url); e.target.textContent = 'Link copied'; } catch { prompt('Copy this link', url); }
    }));
    row.appendChild(btn('Print this plan', () => window.print(), true));
    row.appendChild(btn('Start again', () => { log.innerHTML = ''; st.pre = {}; st.flight = null; qAnime(); }, true));
  }

  qAnime();
}
