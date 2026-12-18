import type { BudgetFit, BudgetLine, BudgetScopeInput, BudgetScopeResult } from '../../packages/contract/src/index.ts';
import { C } from './time.ts';

const LABELS = {
  total: 'Your total budget',
  flights: 'Flights',
  local_transport: 'Local transport',
  food: 'Food',
  remainder: 'Left for the hotel',
  per_night: 'Per night',
} as const;

/** Which items are subtracted for a scope (design 2.15.2). The rest are shown but not deducted. */
export const DEDUCTED: Record<BudgetScopeInput['scope'], ('flights' | 'local_transport' | 'food')[]> = {
  stay: [],
  stay_flights: ['flights'],
  stay_flights_transport: ['flights', 'local_transport'],
  everything: ['flights', 'local_transport', 'food'],
};

/** The calculation, line by line: total, each deducted item, remainder, per-night. Deductions are negative numbers. */
export function budgetScope(inp: BudgetScopeInput): BudgetScopeResult {
  const deducted = new Set(DEDUCTED[inp.scope]);
  const items: ['flights' | 'local_transport' | 'food', number | null][] = [
    ['flights', inp.flights_jpy], ['local_transport', inp.local_transport_jpy], ['food', inp.food_jpy],
  ];
  const lines: BudgetLine[] = [{ key: 'total', label: LABELS.total, kind: 'budget', amount_jpy: inp.total_jpy, approx: false }];
  let remainder = inp.total_jpy;
  for (const [key, amount] of items) {
    if (amount == null) continue;
    const isDed = deducted.has(key);
    if (isDed) remainder -= amount;
    lines.push({
      key, kind: isDed ? 'deduction' : 'not_deducted',
      label: isDed ? LABELS[key] : `${LABELS[key]} (estimate, not deducted)`,
      amount_jpy: isDed ? -amount : amount,
      approx: true,
    });
  }
  remainder = Math.max(0, Math.round(remainder));
  const nights = Math.max(1, inp.nights);
  const perNight = Math.floor(remainder / nights);
  lines.push({ key: 'remainder', label: LABELS.remainder, kind: 'remainder', amount_jpy: remainder, approx: true });
  lines.push({ key: 'per_night', label: LABELS.per_night, kind: 'remainder', amount_jpy: perNight, approx: true });
  return {
    scope: inp.scope, nights: inp.nights, lines, remainder_jpy: remainder, per_night_jpy: perNight,
    cap_exceeds_remainder: inp.nightly_cap_jpy != null && inp.nightly_cap_jpy > perNight,
  };
}

/** ok up to the cap, slightly_over up to +25% (architecture 3.5; was 20%), hidden above (design 2.15.2). No cap means everything is ok. */
export function nightlyCap(priceJpy: number | null, capJpy: number | null): BudgetFit {
  if (capJpy == null || priceJpy == null) return 'ok';
  if (priceJpy <= capJpy) return 'ok';
  return priceJpy <= capJpy * (1 + C.over_budget_band) + 1e-9 ? 'slightly_over' : 'hidden';
}
