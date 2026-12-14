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
