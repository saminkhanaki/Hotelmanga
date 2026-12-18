// Loads the data bank and the connector status, then starts the planner chat.
import { startPlanner } from './ui.js';
import { newLedger, refill, charge, chargeAll, estimate, needsConfirmation, InsufficientCredits } from '../../../planner/src/index.ts';
// Every language-model turn costs credits (this device; the server-side ledger arrives with sign-in). Chatting is the visitor's free choice, it just uses the daily credit faster.
const LKEY = 'hm-credits-v1';
let cfg = {};
const ledgerNow = () => { const today = new Date().toISOString().slice(0, 10), now = new Date().toISOString(); let l; try { l = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch {} if (!l || !l.daily_cap) l = newLedger('device', 'guest', today, now); return refill(l, today, now); };
const saveLedger = (l) => { try { localStorage.setItem(LKEY, JSON.stringify({ ...l, entries: l.entries.slice(-30) })); } catch {} const m = document.getElementById('pm-credits'); if (m) m.textContent = 'Free credits today: ' + Math.floor(l.balance_daily + l.balance_packs); };
let tsPromise = null;
function turnstileToken() {
  if (!cfg.turnstile_site_key) return Promise.resolve(null);
  return new Promise((resolve) => {
    const run = () => { const box = document.createElement('div'); box.style.display = 'none'; document.body.appendChild(box); window.turnstile.render(box, { sitekey: cfg.turnstile_site_key, appearance: 'interaction-only', callback: (t) => { resolve(t); box.remove(); }, 'error-callback': () => { resolve(null); box.remove(); } }); };
    if (window.turnstile) return run();
    tsPromise ??= new Promise((ok) => { const sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
    tsPromise.then(() => (window.turnstile ? run() : resolve(null)));
  });
}
const post = async (route, body) => {
  let led = null;
  if (route === 'chat') {
    try { led = charge(ledgerNow(), body && body.step === 'plans' ? 'itinerary_overhead' : body && body.step === 'itinerary' ? 'hotel_alternatives' : 'chat_turn', 1, new Date().toISOString()); } catch (e) { if (e instanceof InsufficientCredits) return { error: 'no_credit' }; }
    if (cfg.turnstile_required || cfg.turnstile_site_key) body = { ...body, turnstile: await turnstileToken() };
  } else if ((route === 'plan/build' || route === 'plan/edit') && (cfg.turnstile_required || cfg.turnstile_site_key)) body = { ...body, turnstile: await turnstileToken() }; // the plan routes charge nothing here: the page spends the approved credits itself after success
  try { const r = await fetch('/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (led && r.ok) saveLedger(led); const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j.error || 'error', message: j.message || null }; } catch { return { error: 'network' }; }
};
(async () => {
  const root = document.getElementById('pm-loading');
  try {
    const [index, st] = await Promise.all([fetch('/data/index.json').then((r) => r.json()), fetch('/api/status').then((r) => r.json()).catch(() => ({ providers: [] }))]);
    index.hotels = index.hotels.filter((h) => h.planner_eligible !== false); // hotels hidden from the planner only (the public site still lists them)
    cfg = st.config || {};saveLedger(ledgerNow());
    const on = new Set((st.providers || []).filter((p) => p.enabled).map((p) => p.kind));
    const credits = { // this device's credits (the server-side ledger arrives with sign-in)
      balance: () => { const l = ledgerNow(); return { balance_daily: l.balance_daily, balance_packs: l.balance_packs }; },
      estimate: (lines) => { const e = estimate(ledgerNow(), lines); return { estimate: e, needs_confirmation: needsConfirmation(e) }; },
      charge: (lines, ref) => { try { saveLedger(chargeAll(ledgerNow(), lines, new Date().toISOString(), ref || {})); return true; } catch { return false; } },
    };
    const api = { has: (k) => on.has(k), post, credits };
    document.getElementById('pm-live').textContent = 'Live connections: ' + [['hotel_price', 'Agoda prices'], ['flights', 'Flight prices'], ['flights_live', 'Live flights'], ['place_info', 'Place ratings'], ['llm_chat', 'Free-text chat']].map(([k, n]) => `${n} ${on.has(k) ? '✓' : '✗'}`).join(' · ');
    root?.remove();
    if (new URLSearchParams(location.search).get('v') === '2') { // the approved chat planner is the default; ?v=2 opens the tap-only preview
      const [{ startPlannerV2 }, matrix] = await Promise.all([import('./v2.js'), fetch('/data/travel-matrix.json').then((r) => r.json())]);
      startPlannerV2(index, matrix, st);
    } else startPlanner(index, api);
  } catch (e) { if (root) root.textContent = 'The planner could not load its data. Please reload.'; console.error(e); }
})();
