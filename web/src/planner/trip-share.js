// Share link: the plan is rebuilt from a small payload (brief, flight window, route sketch id, seed, chosen hotels), so no storage is needed.
// /trip/#<base64url json>. The engine is deterministic, so everyone who opens the link sees the same plan.
import { buildSketches, buildSkeleton, allocateStays, confirmStay, templateNotes } from '../../../planner/src/index.ts';

const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

export function encodeTrip({ brief, window, sketchId, seed, stayPlan }) {
  const hotels = Object.fromEntries(stayPlan.stays.map((s) => [s.stay_id, s.hotel_id]));
  return b64(JSON.stringify({ v: 1, b: brief, w: window, k: sketchId, s: seed, h: hotels }));
}
export function decodeTrip(hash) {
  try {
    const p = JSON.parse(unb64(String(hash).replace(/^#/, '')));
    if (p && p.v === 1 && p.b && p.w && /^[ABC]$/.test(p.k)) return p;
  } catch {}
  return null;
}
export function rebuildTrip(index, matrix, p) {
  const sketch = buildSketches(index, matrix, p.b, p.w, p.s).find((x) => x.sketch_id === p.k);
  const skeleton = buildSkeleton(index, matrix, p.b, p.w, sketch, { seed: p.s, created: new Date().toISOString().slice(0, 10) });
  let stayPlan = allocateStays(skeleton.bases, p.b.stay_styles, p.b.stay_hints);
  for (const s of stayPlan.stays) if (s.stay_id in (p.h || {})) stayPlan = confirmStay(stayPlan, s.stay_id, p.h[s.stay_id]);
  return { skeleton, stayPlan, notes: templateNotes(skeleton, index) };
}
