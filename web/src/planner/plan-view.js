// Renders a finished plan (days, transport badges, stays, warnings). Used by the planner screen and by /trip/.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const yen = (n) => '¥' + Math.round(n).toLocaleString('en-US');
export const CLOSING_NOTE = 'Prices are approximate and were fetched when this answer was written. Check each booking site for the final price.';

export function hotelLinks(h) {
  const b = h.booking || {}; const o = [];
  if (b.agoda_url) o.push(['Agoda', b.agoda_url]); if (b.trip_url) o.push(['Trip.com', b.trip_url]);
  if (b.hotels_url) o.push(['Hotels.com', b.hotels_url]); if (b.booking_url) o.push(['Official site', b.booking_url]);
  return o.filter(([, u]) => /^https:\/\//.test(u));
}

export function renderPlan(root, index, { skeleton, stayPlan, notes }) {
  const places = new Map(index.locations.map((p) => [p.id, p])), hotels = new Map(index.hotels.map((h) => [h.id, h]));
  const events = new Map(index.events.map((e) => [e.id, e])), clusters = new Map(index.clusters.map((c) => [c.id, c]));
  const stayOn = (date) => stayPlan.stays.find((s) => date >= s.check_in && date < s.check_out) || stayPlan.stays.at(-1);
  const wrap = document.createElement('div'); wrap.className = 'v2plan';
  const shown = new Set();
  for (const s of stayPlan.stays) {
    const h = s.hotel_id ? hotels.get(s.hotel_id) : null;
    const c = document.createElement('div'); c.className = 'card';
    c.innerHTML = h ? `<h4>Stay: ${esc(h.name_en)}</h4><p>${esc(s.check_in)} to ${esc(s.check_out)} (${s.nights} night${s.nights > 1 ? 's' : ''}) · ${esc(h.neighbourhood || h.city)}</p>` : `<h4>Stay: hotel search</h4><p>${esc(s.check_in)} to ${esc(s.check_out)}: I have no checked hotel here yet, so search this area on a booking site.</p>`;
    if (h) { const row = document.createElement('div'); row.className = 'plat'; hotelLinks(h).forEach(([n, u]) => { const a = document.createElement('a'); a.className = 'pbtn'; a.href = u; a.target = '_blank'; a.rel = 'noopener sponsored'; a.textContent = 'Book: ' + n; row.appendChild(a); }); c.appendChild(row); }
    wrap.appendChild(c);
  }
  for (const d of skeleton.days) {
    const s = stayOn(d.date); const h = s && s.hotel_id ? hotels.get(s.hotel_id) : null;
    const items = d.items.map((i) => {
      if (i.kind === 'place') { const p = places.get(i.place_id); return `<li>${esc(p?.name_en || i.place_id)} <small>(about ${i.minutes} min)</small></li>`; }
      if (i.kind === 'event') { const e = events.get(i.event_id); return `<li>Event: ${esc(e?.name || i.event_id)}${e?.official_url ? ` · <a href="${esc(e.official_url)}" target="_blank" rel="noopener">official page</a>` : ''}</li>`; }
      const to = clusters.get(i.to)?.name?.split(' - ')[0] || i.to;
      return `<li><span class="badge${i.mode === 'car_taxi' ? ' car' : ''}">${i.mode === 'rail' ? 'train' : i.mode === 'car_taxi' ? 'car or taxi' : 'metro or walk'}</span> about ${i.approx_min} min to ${esc(to)}</li>`;
    }).join('');
    const c = document.createElement('div'); c.className = 'card';
    c.innerHTML = `<h4>Day ${d.day} · ${esc(d.date)}</h4><p>${esc(notes[d.day])}</p><ul>${items}</ul><p>Sleep: ${h ? esc(h.name_en) : 'hotel in this area'}</p>`;
    wrap.appendChild(c);
  }
  const labels = { ASSUMED_FLIGHT_TIME: 'flight times were assumed', SHORT_STAY: 'short stay', MANY_HOTEL_CHANGES: 'several hotel changes', LEFT_OUT_AREA: 'something far away was left out', NIGHTS_UNFILLED: 'some nights have few places' };
  const w = [...new Set(skeleton.warnings.map((x) => labels[x.code]).filter(Boolean))];
  const foot = document.createElement('p'); foot.className = 'closing'; foot.textContent = (w.length ? 'Notes: ' + w.join(', ') + '. ' : '') + CLOSING_NOTE;
  wrap.appendChild(foot);
  root.appendChild(wrap);
  return wrap;
}
