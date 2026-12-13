// Planner v2 (preview): tap-only flow on the new plan engine (/planner package) running in the browser.
// Opened with /planner/?v=2. Same look as the v0.1 chat (.pm). No server and no keys needed; live flights and
// the writing model arrive in later steps. Every name, price band and link comes from data/index.json.
import { buildSketches, buildSkeleton, validateSkeleton, templateNotes, lockTrip, allocateStays, candidatesFor, proposeHotel, alternatives, confirmStay, allConfirmed, acceptable } from '../../../planner/src/index.ts';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const STYLES = [['capsule-cyberpunk', 'Capsule cyberpunk'], ['manga-sleepover', 'Manga sleepover'], ['otaku-districts', 'Otaku district stay'], ['character-themed', 'Character themed'], ['ryokan', 'Ryokan'], ['general', 'Regular hotel']];
const CAPS = [['No limit', null], ['Up to ¥10,000', 10000], ['Up to ¥16,000', 16000], ['Up to ¥25,000', 25000], ['Up to ¥40,000', 40000]];
const yen = (n) => '¥' + Math.round(n).toLocaleString('en-US');

export function startPlannerV2(index, matrix) {
  const log = $('#log');
  const bar = document.querySelector('.pm .bar');
  if (bar) bar.style.display = 'none'; // tap-only flow
  const steps = ['Anime', 'Dates', 'Travellers', 'Budget', 'Stay style', 'Route', 'Hotels', 'Plan'];
  const setStep = (i) => { $('#stepl').textContent = `Step ${i + 1}/${steps.length}: ${steps[i]}`; };
  const names = { place: new Map(index.locations.map((p) => [p.id, p])), hotel: new Map(index.hotels.map((h) => [h.id, h])), event: new Map(index.events.map((e) => [e.id, e])), cluster: new Map(index.clusters.map((c) => [c.id, c])) };
  const add = (html, cls = 'm') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; log.appendChild(d); d.scrollIntoView({ block: 'nearest' }); return d; };
  const say = (html) => add(html, 'm');
  const you = (html) => add(esc(html), 'm u');
  const brief = { schema_version: 2, anime_ids: [], culture_mix: 'mostly_anime', origin: null, travellers: { men: 1, women: 1, child_ages: [], pet: false }, flight_mode: 'own_tickets', cabins: ['economy'], flight_ranking: 'balanced', dates: { start_date: null, end_date: null, month: null, nights: 10 }, nightly_cap_jpy: null, total_budget: null, stay_styles: ['general'], stay_free_text: null, stay_hints: [], hotel_mode: 'planner', pace: 'balanced', transport: 'mix', side_interests: [], first_trip: true, seed: null, locale: 'en' };
  const st = { window: null, sketches: [], sketch: null, skeleton: null, stayPlan: null, choices: {}, seed: String(Date.now() % 100000) };

  // ---- helpers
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
      const go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = cta;
      go.onclick = () => { w.remove(); go.remove(); you([...sel].length ? list.filter(([, v]) => sel.has(v)).map(([l]) => l).join(', ') : 'No preference'); onDone([...sel]); };
      log.appendChild(go);
    }
  }
  function form(html, onSubmit, cta = 'Continue') {
    const d = add(`<form class="v2form" style="display:grid;gap:10px">${html}<button class="go" type="submit">${cta}</button></form>`, 'card');
    d.querySelector('form').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); const msg = onSubmit(f); if (msg === false) return; d.remove(); };
  }

  // ---- 1 anime
  function qAnime() {
    setStep(0);
    say('Welcome! Which anime do you love? Pick up to 4, or skip to get a mix of Japan highlights.');
    const top = [...index.anime].sort((a, b) => b.location_ids.length - a.location_ids.length).slice(0, 14);
    chips(top.map((a) => [a.title_en.replace(/\s*\(.*?\)/, '').split(':')[0], a.id]), { multi: true, max: 4, onDone: (ids) => { brief.anime_ids = ids; qDates(); } });
  }

  // ---- 2 dates
  function qDates() {
    setStep(1);
    say('When do you want to travel? Add your flight times if you have them. If not, I assume noon and tell you so.');
    const t = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);
    form(`<label>Arrive in Japan <input type="date" name="a" value="${t}" required></label>
      <label>Landing time (optional) <input type="time" name="at"></label>
      <label>Nights <select name="n">${[4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 21].map((n) => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Departure flight time (optional) <input type="time" name="dt"></label>`, (f) => {
      const a = f.get('a'); const n = +f.get('n');
      if (!a) return false;
      const dep = new Date(Date.parse(a + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
      st.window = lockTrip({ arrive_at: f.get('at') ? `${a}T${f.get('at')}` : a, depart_at: f.get('dt') ? `${dep}T${f.get('dt')}` : dep, arrival_airport: 'HND', departure_airport: 'HND' });
      brief.dates = { start_date: a, end_date: dep, month: null, nights: n };
      you(`${a}, ${n} nights`);
      if (st.window.assumed_time) say('I assumed 12:00 for a flight time you did not give, so day 1 and the last day are approximate.');
      if (st.window.short_stay) say('This is a short stay, so I will keep it to one or two areas.');
      qTravellers();
    });
  }

  // ---- 3 travellers
  function qTravellers() {
    setStep(2);
    say('Who is travelling?');
    form(`<label>Men <input type="number" name="m" min="0" max="9" value="1"></label>
      <label>Women <input type="number" name="w" min="0" max="9" value="1"></label>
      <label>Children (ages, comma separated, leave empty if none) <input type="text" name="c" placeholder="e.g. 4, 9"></label>
      <label><input type="checkbox" name="p"> A pet comes along</label>`, (f) => {
      const ages = String(f.get('c') || '').split(',').map((x) => parseInt(x)).filter((x) => x >= 0 && x < 18);
      const m = +f.get('m') || 0; const w = +f.get('w') || 0;
      if (m + w < 1) return false;
      brief.travellers = { men: m, women: w, child_ages: ages, pet: !!f.get('p') };
      you(`${m + w} adult(s)${ages.length ? ', ' + ages.length + ' child(ren)' : ''}${f.get('p') ? ', pet' : ''}`);
      qBudget();
    });
  }

  // ---- 4 budget
  function qBudget() {
    setStep(3);
    say('What is the most you want to pay per night for a room? Prices are approximate bands until a live price is checked.');
    chips(CAPS.map(([l, v]) => [l, v]), { onDone: ([v]) => { brief.nightly_cap_jpy = v; qStyle(); } });
  }

  // ---- 5 style
  function qStyle() {
    setStep(4);
    say('What kind of stay do you like? Pick up to 3.');
    chips(STYLES.map(([v, l]) => [l, v]), { multi: true, max: 3, onDone: (v) => { brief.stay_styles = v.length ? v : ['general']; qRoute(); } });
  }

  // ---- 6 route sketches
  function qRoute() {
    setStep(5);
    st.sketches = buildSketches(index, matrix, brief, st.window, st.seed);
    say('Here are three ways to shape your trip. Pick one.');
    const grid = add('', 'chips cards');
    for (const sk of st.sketches) {
      const parts = sk.bases.map((b) => {
        const cl = b.cluster_ids.slice(0, 3).map((id) => (names.cluster.get(id)?.name || id).split(' - ')[0]).join(', ');
        return `<b>${b.nights} nights</b> ${esc(cl || 'around ' + b.region)}`;
      });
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
    st.choices = {}; st.alt = {};
    setStep(6);
    say('Now your hotels. I propose one for each stay. Tell me if you dislike one and I will show others.');
    nextStay();
  }

  // ---- 7 hotels
  function baseOf(stay) { return st.skeleton.bases.find((b) => b.base_id === stay.base_id); }
  function nextStay() {
    const stay = st.stayPlan.stays.find((s) => s.status !== 'confirmed');
    if (!stay) return showPlan();
    const base = baseOf(stay);
    const cands = candidatesFor(stay, base.cluster_ids, index.hotels, brief);
    st.alt[stay.stay_id] = { cands, seen: [] };
    present(stay, proposeHotel(stay, cands, base.city_key), cands, base);
  }
  function hotelCard(choice) {
    const h = choice.hotel_id ? names.hotel.get(choice.hotel_id) : null;
    return h ? h : null;
  }
  function links(h) {
    const b = h.booking || {}; const o = [];
    if (b.agoda_url) o.push(['Agoda', b.agoda_url]); if (b.trip_url) o.push(['Trip.com', b.trip_url]);
    if (b.hotels_url) o.push(['Hotels.com', b.hotels_url]); if (b.booking_url) o.push(['Official site', b.booking_url]);
    return o.filter(([, u]) => /^https:\/\//.test(u));
  }
  function present(stay, choice, cands, base) {
    const h = hotelCard(choice);
    const when = `${stay.check_in} to ${stay.check_out} (${stay.nights} night${stay.nights > 1 ? 's' : ''})`;
    const card = add('', 'card pick');
    if (!h) {
      card.innerHTML = `<h4>Stay ${esc(stay.stay_id.slice(1))}: ${esc(when)}</h4><p>I have no checked hotel for this area yet, so use a hotel search for <b>${esc(base.city_key)}</b>. The planner will not invent one.</p>`;
      const ok = btn('Continue', () => { finish(stay, null, card); }); card.appendChild(ok);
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
    if (!alts.length) { say('That was the only hotel I have checked for this stay. Pick the one I showed, or ask for a hotel search later.'); return present(stay, proposeHotel(stay, cands, base.city_key), cands, base); }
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
  function btn(label, fn, ghost) { const b = document.createElement('button'); b.type = 'button'; b.className = 'go' + (ghost ? ' ghost' : ''); b.textContent = label; b.style.marginRight = '8px'; b.onclick = fn; return b; }
  function finish(stay, hotelId, card) {
    if (card) card.querySelectorAll('button').forEach((b) => b.remove());
    you(hotelId ? names.hotel.get(hotelId).name_en : 'Continue');
    st.stayPlan = confirmStay(st.stayPlan, stay.stay_id, hotelId);
    nextStay();
  }

  // ---- 8 plan
  function showPlan() {
    setStep(7);
    if (!allConfirmed(st.stayPlan)) return;
    const sk = st.skeleton; const notes = templateNotes(sk, index);
    const stayOn = (date) => st.stayPlan.stays.find((s) => date >= s.check_in && date < s.check_out) || st.stayPlan.stays.at(-1);
    say('Your plan is ready. Prices are approximate and were fetched when this answer was written. Check each booking site for the final price.');
    const wrap = add('', 'v2plan');
    for (const d of sk.days) {
      const s = stayOn(d.date); const h = s && s.hotel_id ? names.hotel.get(s.hotel_id) : null;
      const items = d.items.map((i) => {
        if (i.kind === 'place') { const p = names.place.get(i.place_id); return `<li>${esc(p?.name_en || i.place_id)} <small>(about ${i.minutes} min)</small></li>`; }
        if (i.kind === 'event') return `<li>Event: ${esc(names.event.get(i.event_id)?.name || i.event_id)}</li>`;
        const to = names.cluster.get(i.to)?.name?.split(' - ')[0] || i.to;
        return `<li><span class="badge${i.mode === 'car_taxi' ? ' car' : ''}">${i.mode === 'rail' ? 'train' : i.mode === 'car_taxi' ? 'car or taxi' : 'metro or walk'}</span> about ${i.approx_min} min to ${esc(to)}</li>`;
      }).join('');
      const c = document.createElement('div'); c.className = 'card';
      c.innerHTML = `<h4>Day ${d.day} · ${esc(d.date)}</h4><p>${esc(notes[d.day])}</p><ul>${items}</ul>${h ? `<p>Stay: ${esc(h.name_en)}</p>` : '<p>Stay: hotel search in this area</p>'}`;
      wrap.appendChild(c);
    }
    const w = sk.warnings.filter((x) => ['ASSUMED_FLIGHT_TIME', 'SHORT_STAY', 'MANY_HOTEL_CHANGES', 'LEFT_OUT_AREA', 'NIGHTS_UNFILLED'].includes(x.code));
    if (w.length) say('Notes: ' + [...new Set(w.map((x) => ({ ASSUMED_FLIGHT_TIME: 'flight times were assumed', SHORT_STAY: 'short stay', MANY_HOTEL_CHANGES: 'several hotel changes', LEFT_OUT_AREA: 'something far away was left out', NIGHTS_UNFILLED: 'some nights have few places' })[x.code]))].join(', ') + '.');
    const again = add('', 'chips');
    again.appendChild(btn('Print this plan', () => window.print()));
    again.appendChild(btn('Start again', () => { log.innerHTML = ''; qAnime(); }, true));
  }

  qAnime();
}
