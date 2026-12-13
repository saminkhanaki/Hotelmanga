// Loads the data bank and the connector status, then starts the planner chat.
import { startPlanner } from './ui.js';
const post = async (route, body) => {
  try { const r = await fetch('/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); return r.ok ? j : { error: j.error || 'error', message: j.message || null }; } catch { return { error: 'network' }; }
};
(async () => {
  const root = document.getElementById('pm-loading');
  try {
    const [index, st] = await Promise.all([fetch('/data/index.json').then((r) => r.json()), fetch('/api/status').then((r) => r.json()).catch(() => ({ providers: [] }))]);
    const on = new Set((st.providers || []).filter((p) => p.enabled).map((p) => p.kind));
    const api = { has: (k) => on.has(k), post };
    document.getElementById('pm-live').textContent = 'Live connections: ' + [['hotel_price', 'Agoda prices'], ['flights', 'Flight prices'], ['flights_live', 'Live flights'], ['place_info', 'Place ratings'], ['llm_chat', 'Free-text chat']].map(([k, n]) => `${n} ${on.has(k) ? '✓' : '✗'}`).join(' · ');
    root?.remove();
    if (new URLSearchParams(location.search).get('v') === '2') { // the approved chat planner is the default; ?v=2 opens the tap-only preview
      const [{ startPlannerV2 }, matrix] = await Promise.all([import('./v2.js'), fetch('/data/travel-matrix.json').then((r) => r.json())]);
      startPlannerV2(index, matrix, st);
    } else startPlanner(index, api);
  } catch (e) { if (root) root.textContent = 'The planner could not load its data. Please reload.'; console.error(e); }
})();
