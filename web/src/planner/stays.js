// Stay choice by the visitor's nightly budget and live availability. Pure functions (tested in scripts/test-stays.mjs).
export const TOLERANCE = 0.2; // a stay may cost up to 20% over the cap, to give more choice

/**
 * all: stays in ranking order (best match first). price(h): live per-night price in USD or null (unknown). sold(h): true when sold out.
 * Returns {list, pick, over:Map(h->dollars over the cap), kind, hidden}
 *  kind: 'fit' (some stay within the cap), 'tolerance' (only within +20%), 'none' (nothing priced within +20%: closest above), 'unpriced' (no live prices at all), 'nocap'.
 */
export function chooseStays(all, { price, sold, cap, limit = 3 }) {
  const live = all.filter((h) => !sold(h));
  const hidden = all.length - live.length;
  const priced = live.filter((h) => price(h) != null), unk = live.filter((h) => price(h) == null);
  const over = new Map();
  if (!cap) {
    const list = [...priced, ...unk].slice(0, limit);
    return { list, pick: priced.length ? list.find((h) => price(h) != null) : null, over, kind: priced.length ? 'nocap' : 'unpriced', hidden };
  }
  const within = priced.filter((h) => price(h) <= cap);
  const tol = priced.filter((h) => price(h) > cap && price(h) <= cap * (1 + TOLERANCE));
  tol.forEach((h) => over.set(h, price(h) - cap));
  if (within.length || tol.length) {
    const list = [...within, ...tol, ...unk].slice(0, limit);
    // the default pick is a confirmed, available stay inside the cap when there is one, else the best within +20%
    const pick = within[0] || tol[0];
    return { list, pick, over, kind: within.length ? 'fit' : 'tolerance', hidden };
  }
  if (priced.length) { // nothing fits: the closest above the cap, cheapest first, with how much over
    const near = priced.slice().sort((a, b) => price(a) - price(b)).slice(0, limit);
    near.forEach((h) => over.set(h, price(h) - cap));
    return { list: near, pick: near[0], over, kind: 'none', hidden };
  }
  const list = unk.slice(0, limit);
  return { list, pick: null, over, kind: 'unpriced', hidden };
}

/**
 * Next page of stays (default 3) from `ordered` (already filtered by budget and availability, best first), skipping `used`.
 * Variety: at most 2 of the same type on a page (capsule counts as one type); one slot goes to a regular, non-capsule option
 * for contrast unless the visitor asked for capsule hotels only. Returns up to `limit` stays, never repeating `used`.
 * cats(h): category list of a stay. match(h): fits the visitor's chosen style. onlyCapsule: the visitor wants capsule only.
 */
export function nextPage(ordered, used, { limit = 3, cats, match, onlyCapsule = false, ranked = true }) {
  const rem = ordered.filter((h) => !used.has(h));
  if (!ranked || rem.length <= limit) return rem.slice(0, limit);
  const isCap = (h) => cats(h).includes('capsule-cyberpunk');
  const type = (h) => (isCap(h) ? 'capsule' : cats(h)[0] || 'general');
  const regular = (h) => !isCap(h) && (cats(h).includes('general') || !cats(h).length || !match(h));
  const picks = [], cnt = {};
  const add = (h) => { picks.push(h); cnt[type(h)] = (cnt[type(h)] || 0) + 1; };
  const roomFor = (h) => onlyCapsule || (cnt[type(h)] || 0) < 2;
  const contrast = onlyCapsule ? null : (rem.find((h) => regular(h) && !match(h)) || rem.find(regular) || null);
  for (const h of rem) { if (picks.length >= limit - (contrast ? 1 : 0)) break; if (h !== contrast && match(h) && roomFor(h)) add(h); }
  if (contrast && !picks.includes(contrast)) add(contrast);
  for (const h of rem) { if (picks.length >= limit) break; if (!picks.includes(h) && roomFor(h)) add(h); }
  for (const h of rem) { if (picks.length >= limit) break; if (!picks.includes(h)) add(h); } // relax the type limit when there is nothing else
  return picks;
}
