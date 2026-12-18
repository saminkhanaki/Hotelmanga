// The final plan on the planner page, from the new plan pipeline (4-m15 to 4-m22): live Agoda prices -> data pack -> Haiku writer ->
// inspector -> notes and links. Also: web search only after a recorded yes, the credit cost shown and confirmed first, and editing.
// ui.js passes in its chat helpers (ctx). When the writer is not switched on or anything fails, ctx.fallback() shows the basic plan.
import { lockTrip, startConsent, advance, consentMessage, WEB_SEARCH_LIMITS, WEB_LABEL, maxBases } from '../../../planner/src/index.ts';
import { CLOSING_NOTE } from './plan-view.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const AIRPORT = { Tokyo: 'HND', Osaka: 'KIX', Nagoya: 'NGO', Fukuoka: 'FUK' };
const MIX = { 'Anime only': 'anime_only', 'Mostly anime + some traditional': 'mostly_anime', 'Equal mix': 'equal' };
const TRANSPORT = { 'Rail and metro only': 'rail_metro', 'I will rent a car': 'car', 'Mix, you decide': 'mix' };
const CABIN = { Economy: 'economy', 'Premium economy': 'premium_economy', 'Business / First': 'business' };
const STYLE = { 'Anime Pilgrimage': 'anime-pilgrimage', 'Manga Sleepover': 'manga-sleepover', 'Otaku Districts': 'otaku-districts', 'Capsule / Cyberpunk': 'capsule-cyberpunk', 'Character Themed': 'character-themed', 'Traditional Ryokan': 'ryokan' };
const hhmm = (h) => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** The visitor's answers (ui.js state S) as the brief the plan routes expect. */
export function briefFromState(S, ctx) {
  const ids = (S.anime || []).map((n) => ctx.DB.A.find((a) => a[1] === n)?.[0]).filter(Boolean).slice(0, 4);
  const styles = (S.stay || []).map((x) => STYLE[x]).filter(Boolean).slice(0, 3);
  const capJpy = S.maxOrig && S.maxOrig.cur === 'JPY' ? S.maxOrig.n : S.maxNight ? Math.round(S.maxNight / (ctx.USD_PER.JPY || 0.0067) / 100) * 100 : null;
  const origin = ctx.iataOf(S.origin);
  const adults = S.adultsOnly || 0;
  return {
    schema_version: 2, anime_ids: ids, culture_mix: MIX[S.mix] || 'mostly_anime', origin: origin ? { kind: 'airport', value: origin } : null,
    travellers: { men: adults || S.men || 0, women: adults ? 0 : S.women || 0, child_ages: Array(S.nCh || 0).fill(8), pet: !!S.pets },
    flight_mode: 'search', cabins: (S.cabin || []).map((x) => CABIN[x]).filter(Boolean).slice(0, 3).length ? (S.cabin || []).map((x) => CABIN[x]).filter(Boolean) : ['economy'],
    flight_ranking: 'balanced', dates: { start_date: ctx.isoD(S.start), end_date: null, month: null, nights: S.days },
    nightly_cap_jpy: capJpy, total_budget: null, stay_styles: styles.length ? styles : ['general'], stay_free_text: null, stay_hints: [], hotel_mode: 'planner',
    pace: 'balanced', transport: TRANSPORT[S.tr] || 'mix', side_interests: [], first_trip: true, seed: null, locale: 'en',
  };
}

/** The locked window: arrival date + landing time (noon when unknown), departure date + flight time. */
export function windowFromState(S, ctx) {
  const a = ctx.isoD(S.start), d = ctx.isoD(ctx.addD(S.start, S.days));
  return lockTrip({ arrive_at: S.arrH != null ? `${a}T${hhmm(S.arrH)}` : a, depart_at: S.depH != null ? `${d}T${hhmm(S.depH)}` : d, arrival_airport: AIRPORT[S.gin] || 'HND', departure_airport: AIRPORT[S.gout || S.gin] || 'HND' });
}

const https = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(u || '') ? u : null);
function linkButtons(res, slot) {
  const r = res.links?.by_slot?.[slot]; if (!r) return '';
  if (r.text_only || !r.links.length) return `<span class="fine">${esc(r.label)} (no booking link yet)</span>`;
  return r.links.filter((l) => https(l.url)).map((l) => `<a class="pbtn" href="${esc(l.url)}" target="_blank" rel="${l.sponsored ? 'sponsored ' : ''}noopener">${esc(l.label)}</a>`).join(' ');
}

/** The plan as HTML. Every string from the server is escaped; links come only from the server's slot results. */
export function planHtml(res, ctx) {
  const { plan, names } = res; const S = ctx.S;
  const webIds = new Set((res.web || []).map((w) => w.id));
  const nm = (id) => names.places[id] || names.venues[id] || names.events[id] || id;
  const region = (id) => names.regions[id] || id;
  const place = (id) => `<b>${esc(nm(id))}</b>${webIds.has(id) ? ` <span class="badge" style="background:#ffb86b;color:#201000">${esc(res.web_label || WEB_LABEL)}</span>` : ''}`;
  const part = (label, p) => {
    const ids = [...p.place_ids, ...p.venue_ids, ...p.event_ids];
    const links = p.link_slots.map((s) => linkButtons(res, s)).filter(Boolean).join(' ');
    return `<div class="it"><b>${label}</b>: ${esc(p.text)}${ids.length ? `<br>${ids.map(place).join(' · ')}` : ''}${links ? `<br>${links}` : ''}</div>`;
  };
  const notes = [...(res.notes?.notes || []).map((n) => ({ text: n.text, suggestion: n.suggestion })), ...plan.notes.map((n) => ({ text: n.text, suggestion: n.suggestion }))];
  const seen = new Set(); const uniq = notes.filter((n) => (seen.has(n.text) ? false : (seen.add(n.text), true)));
  const notesHtml = uniq.length ? `<div class="card"><h4>Notes before you go</h4><ul>${uniq.map((n) => `<li>${esc(n.text)}${n.suggestion ? ` <span class="fine">${esc(n.suggestion)}</span>` : ''}</li>`).join('')}</ul>${res.notes?.more ? `<p class="fine">${res.notes.more} more small notes were left out to keep this short.</p>` : ''}</div>` : '';
  const bases = `<div style="overflow-x:auto"><table class="sumtab" style="border-collapse:collapse;width:100%;font-size:.88rem;margin:6px 0"><thead><tr><th>Area</th><th>Nights</th><th>Stay</th><th>Focus</th></tr></thead><tbody>${plan.bases.map((b) => `<tr><td>${esc(region(b.region_id))}</td><td>${b.nights}</td><td>${b.hotel_id ? `${esc(names.hotels[b.hotel_id] || b.hotel_id)}<br>${linkButtons(res, 'hotel:' + b.hotel_id)}` : '<span class="fine">hotel search (no hotel with a live price)</span>'}</td><td>${esc(b.focus)}</td></tr>`).join('')}</tbody></table></div><style>.sumtab th,.sumtab td{border:1px solid var(--line,#3a3560);padding:5px 8px;text-align:left;vertical-align:top}</style>`;
  const days = plan.days.map((d) => `<div class="day"><h4>Day ${d.day} · ${esc(d.date)} · ${esc(region(d.region_id))}</h4><div class="it"><span class="badge">${esc(d.theme)}</span></div>${part('Morning', d.morning)}${part('Afternoon', d.afternoon)}${part('Evening', d.evening)}</div>`).join('');
  const around = plan.getting_around.length ? `<p class="fine"><b>Getting around</b></p><ul class="fine">${plan.getting_around.map((g) => `<li>${esc(region(g.from_region))} to ${esc(region(g.to_region))}: ${esc(g.note)}</li>`).join('')}</ul>` : '';
  const extra = res.links?.extra_checklist || [];
  const checklist = [...plan.booking_checklist, ...extra];
  const book = checklist.length ? `<p class="fine"><b>Booking checklist</b></p><ul class="fine">${checklist.map((b) => `<li>${esc(b.text)} ${linkButtons(res, b.slot)}</li>`).join('')}</ul>` : '';
  const left = (res.left_out || []).length ? `<p class="fine">Left out as you asked: ${res.left_out.map((g) => esc(g.name)).join(', ')}.</p>` : '';
  const webNote = (res.web || []).length ? `<p class="fine">${esc(res.web_label || WEB_LABEL)}: ${res.web.map((w) => esc(w.name)).join(', ')}. Web results can be wrong or out of date, so check them before you go.</p>` : '';
  const month = S.m && S.m !== 'Not sure' ? S.m : 'your dates';
  return `<div class="card"><h4>Your plan · ${plan.bases.reduce((n, b) => n + b.nights, 0)} nights · ${esc(month)}</h4><p>${esc(plan.overview)}</p>${bases}</div>${notesHtml}<div class="card">${days}${around}${book}${left}${webNote}<p class="fine">${esc(CLOSING_NOTE)}</p>
    <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="go ghost" data-live="print">Save as PDF</button><button class="go ghost" data-live="edit">Change something</button><button class="go ghost" data-live="undo" ${ctx.state.history.length ? '' : 'hidden'}>Undo last change</button></div></div>`;
}

const credits = (e) => `${e.credits} credit${e.credits === 1 ? '' : 's'}`;
const ask = (ctx, text, options) => new Promise((resolve) => { ctx.bot(text); ctx.chips(options.map((o) => o[0]), { next: (c) => resolve(options.find((o) => o[0] === c[0])[1]) }); });

/** Told -> (insist) -> warned -> yes/no, exactly the states of planner/src/websearch.ts. Nothing is searched here. */
async function consentFlow(ctx, gaps) {
  let st = startConsent(gaps);
  if (!st) return null;
  const label = { insist: 'Search the web anyway', drop: 'Leave it out', yes: 'Yes, search the web', no: 'No, leave it out' };
  while (st.stage === 'told' || st.stage === 'warned') {
    const m = consentMessage(st);
    const a = await ask(ctx, esc(m.text), m.options.map((o) => [label[o], o]));
    st = advance(st, a, new Date().toISOString());
  }
  ctx.bot(esc(consentMessage(st).text));
  return st;
}

export async function livePlan(ctx) {
  const { S, api, bot, el, fallback } = ctx;
  const state = ctx.state = { history: [], res: null, card: null, brief: null, window: null, consent: null, busy: false };
  let brief, window;
  try { brief = briefFromState(S, ctx); window = windowFromState(S, ctx); } catch (e) { console.log('[plan-live] could not build the request', e); return fallback(); }
  state.brief = brief; state.window = window;

  const w = bot('Checking live hotel prices…');
  const prep = await api.post('plan/prepare', { brief, window });
  w.remove();
  if (!prep || prep.error || !prep.writer) { bot('The plan writer is not switched on right now, so here is the basic plan.'); return fallback(); }
  bot(prep.live.available ? `Live Agoda prices found for <b>${prep.live.priced}</b> of ${prep.live.asked} hotels I looked at. Only hotels with a live price for your dates are offered.` : 'I could not get live hotel prices for your dates, so I will not name hotels in the plan. Each stay will say to search the booking site.');

  const gaps = prep.gaps.map((g) => ({ ...g, name: g.kind === 'anime' ? ctx.DB.A.find((a) => a[0] === g.id)?.[1] || g.name : g.name }));
  state.consent = await consentFlow(ctx, gaps);
  const searching = state.consent && state.consent.stage === 'granted';

  // the cost first: nothing runs, nothing is charged, until the traveller says yes to this number
  const nights = window.nights, stays = Math.min(maxBases(nights), Math.max(1, Math.round(nights / 5)));
  const lines = [{ op: 'itinerary_day', units: nights + 1 }, { op: 'itinerary_overhead', units: 1 }, { op: 'hotel_proposal', units: stays }];
  const est = api.credits.estimate(lines); const bal = api.credits.balance();
  const webMax = searching ? api.credits.estimate([{ op: 'web_search', units: WEB_SEARCH_LIMITS.max_uses }]).estimate.credits : 0;
  if (!est.estimate.affordable) { bot(`This plan costs about <b>${credits(est.estimate)}</b> and you have <b>${Math.floor(bal.balance_daily + bal.balance_packs)}</b> today. Your free credit refills tomorrow. Here is the basic plan, which is free.`); return fallback(); }
  const go = await ask(ctx, `Writing this plan costs about <b>${credits(est.estimate)}</b>${searching ? `, plus up to <b>${webMax}</b> for the web search` : ''}. You have <b>${Math.floor(bal.balance_daily + bal.balance_packs)}</b> today. You pay only when the plan is ready. Write it?`, [[`Yes, write my plan (${credits(est.estimate)})`, true], ['No, show the basic plan', false]]);
  if (!go) return fallback();

  const wait = bot(searching ? 'Searching the web and writing your plan… this can take a minute or two.' : 'Writing your plan… this can take up to a minute.');
  const res = await api.post('plan/build', { brief, window, consent: state.consent });
  wait.remove();
  if (!res || res.error || !res.plan) { bot('I could not write the plan just now (' + esc(res && (res.message || res.error) || 'no answer') + '). Nothing was charged. Here is the basic plan.'); return fallback(); }
  const spent = [...lines, ...(res.web_search?.uses ? [{ op: 'web_search', units: res.web_search.uses }] : [])];
  api.credits.charge(spent, {});
  state.res = res;
  show(ctx);
  bot('Every Book button opens a partner page: they are affiliate links, we may earn a commission at no extra cost to you. Use "Change something" to edit a day or move your stays.');
}

function show(ctx) {
  const { state } = ctx;
  const html = planHtml(state.res, ctx);
  if (!state.card) state.card = document.createElement('div'); // the card stays one element, so an edit replaces the plan in place
  state.card.className = ''; state.card.innerHTML = html;
  if (!state.card.isConnected) ctx.log.appendChild(state.card);
  state.card.querySelectorAll('[data-live]').forEach((b) => { b.onclick = () => ({ print: () => ctx.print(), edit: () => startEdit(ctx), undo: () => undo(ctx) })[b.dataset.live](); });
}

export function startEdit(ctx) {
  ctx.bot('Tell me what to change, in the box below. For example "make day 5 lighter", "swap the evening of day 3", or "one more night in the second area". A change to one day is quick; moving stays re-writes everything after that day, and I show the credit cost first.');
  ctx.setOnText(async (v) => { ctx.setOnText(null); await runEdit(ctx, v); return true; });
}

async function runEdit(ctx, text) {
  const { api, bot, state } = ctx;
  if (state.busy) return bot('One moment, I am still working on the last change.');
  state.busy = true;
  try {
    const bal = api.credits.balance();
    const cl = await api.post('plan/edit', { step: 'classify', plan: state.res.plan, text, ledger: bal });
    if (!cl || cl.error) return bot('I could not read that change just now (' + esc(cl && (cl.message || cl.error) || 'no answer') + '). Nothing was charged.');
    const c = cl.classification;
    if (c.scope === 'unclear') return bot('I am not sure which day or stay you mean. Press "Change something" and name a day, for example "make day 5 lighter".');
    if (!cl.estimate.affordable) return bot(`This change costs <b>${credits(cl.estimate)}</b> and you have <b>${Math.floor(bal.balance_daily + bal.balance_packs)}</b> today. Your free credit refills tomorrow.`);
    if (c.scope === 'relayout' || cl.needs_confirmation) {
      const what = c.scope === 'relayout' ? `Moving stays re-writes <b>${cl.affected_days}</b> day${cl.affected_days === 1 ? '' : 's'} from day ${c.from_day}. Cost: <b>${credits(cl.estimate)}</b>.` : `This change costs <b>${credits(cl.estimate)}</b>.`;
      const yes = await ask(ctx, `${what} Nothing runs until you say yes. Go ahead?`, [[`Yes, do it (${credits(cl.estimate)})`, true], ['No, keep my plan', false]]);
      if (!yes) return bot('Okay, your plan stays as it is. Nothing was charged.');
    }
    const w = bot('Changing your plan…');
    const r = await api.post('plan/edit', { step: 'apply', plan: state.res.plan, text, classification: c, approved_credits: cl.estimate.credits, brief: state.brief, window: state.window, consent: state.consent, web_places: state.res.web_places || [], ledger: bal });
    w.remove();
    if (!r || r.error) return bot('The change did not go through (' + esc(r && (r.message || r.error) || 'no answer') + '). Your plan is unchanged and nothing was charged.');
    if (!r.applied) return bot('I could not make that change without breaking a rule of the plan, so your plan is unchanged and nothing was charged. Try asking a little differently.');
    api.credits.charge(cl.estimate.lines.map((l) => ({ op: l.op, units: l.units })), {});
    state.history.push(state.res);
    state.res = { ...state.res, ...r, web_places: r.web_places?.length ? r.web_places : state.res.web_places };
    show(ctx);
    bot(c.scope === 'one_day' ? `Done: day ${c.day} was rewritten and every other day is exactly as before.` : `Done: days from ${c.from_day} were re-written, earlier days are unchanged.`);
  } finally { state.busy = false; }
}

export function undo(ctx) {
  const { state } = ctx; const prev = state.history.pop();
  if (!prev) return;
  state.res = prev; show(ctx);
  ctx.bot('Your previous plan is back. The credits for the change are not refunded.');
}
