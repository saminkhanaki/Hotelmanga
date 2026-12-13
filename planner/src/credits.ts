import type { CreditEstimate, CreditLedger, CreditOp, LedgerEntry } from '../../packages/contract/src/index.ts';
import costs from '../../config/credit-costs.json' with { type: 'json' };

/**
 * Credit ledger rules (design 2.15.7, decisions 2026-12-09 and 2026-12-13). Pure functions: each returns a new
 * ledger, so a Durable Object can apply one call at a time and stay atomic.
 * Launch: free daily credit only. Pack purchase is a stub (TODO: decision on price and payment provider, after launch).
 */
export function newLedger(account_id: string, kind: 'member' | 'guest', today: string, now: string): CreditLedger {
  return {
    account_id, account_kind: kind, plan_unit: costs.plan_unit, daily_cap: costs.daily_cap,
    balance_daily: costs.daily_cap, balance_packs: 0, last_refill_date: today,
    spend_order: costs.spend_order as 'daily_first', entries: [], updated_at: now,
  };
}

const eid = (l: CreditLedger) => `l-${l.entries.length + 1}`;
const push = (l: CreditLedger, e: Omit<LedgerEntry, 'entry_id'>): CreditLedger => ({ ...l, entries: [...l.entries, { entry_id: eid(l), ...e }], updated_at: e.at });

/** On a new calendar date the daily balance is topped up to the cap, never above. Packs are untouched. */
export function refill(l: CreditLedger, today: string, now: string): CreditLedger {
  if (today <= l.last_refill_date) return l;
  const amount = Math.max(0, l.daily_cap - l.balance_daily);
  const next = { ...l, balance_daily: Math.min(l.daily_cap, l.balance_daily + amount), last_refill_date: today };
  return push(next, { at: now, kind: 'refill', op: null, units: null, amount, from_daily: 0, from_packs: 0, balance_daily_after: next.balance_daily, balance_packs_after: next.balance_packs, trip_id: null, edit_id: null });
}

export function creditsFor(op: CreditOp, units: number): number {
  const c = (costs.costs as Record<string, { credits: number }>)[op];
  if (!c) throw new Error(`unknown credit operation: ${op}`);
  return Math.round(c.credits * units * 100) / 100;
}

/** Split a cost over the two balances in the ledger's spend order. */
function split(l: CreditLedger, credits: number): { daily: number; packs: number; ok: boolean } {
  const first = l.spend_order === 'daily_first' ? l.balance_daily : l.balance_packs;
  const takeFirst = Math.min(first, credits);
  const rest = Math.round((credits - takeFirst) * 100) / 100;
  const second = l.spend_order === 'daily_first' ? l.balance_packs : l.balance_daily;
  const ok = rest <= second + 1e-9;
  const takeSecond = ok ? rest : 0;
  return l.spend_order === 'daily_first' ? { daily: takeFirst, packs: takeSecond, ok } : { daily: takeSecond, packs: takeFirst, ok };
}

export function estimate(l: CreditLedger, lines: { op: CreditOp; units: number }[]): CreditEstimate {
  const priced = lines.map((x) => ({ op: x.op, units: x.units, credits: creditsFor(x.op, x.units) }));
  const total = Math.round(priced.reduce((s, x) => s + x.credits, 0) * 100) / 100;
  const s = split(l, total);
  return {
    op: priced.length === 1 ? priced[0].op : 'composite', credits: total, placeholder: costs.status === 'placeholder',
    lines: priced, affordable: s.ok, from_daily: s.ok ? s.daily : 0, from_packs: s.ok ? s.packs : 0,
  };
}

/** Whether the person must confirm first (heavy operation or a large cost). */
export function needsConfirmation(est: CreditEstimate): boolean {
  const heavy = new Set(costs.heavy_operations);
  return est.credits > costs.confirm_above_credits || est.lines.some((x) => heavy.has(x.op));
}

export class InsufficientCredits extends Error {}

/** Spend; throws InsufficientCredits and changes nothing when the balances cannot pay. */
export function charge(l: CreditLedger, op: CreditOp, units: number, now: string, ref: { trip_id?: string; edit_id?: string } = {}): CreditLedger {
  const credits = creditsFor(op, units);
  const s = split(l, credits);
  if (!s.ok) throw new InsufficientCredits(`need ${credits}, have ${l.balance_daily + l.balance_packs}`);
  const next = { ...l, balance_daily: Math.round((l.balance_daily - s.daily) * 100) / 100, balance_packs: Math.round((l.balance_packs - s.packs) * 100) / 100 };
  return push(next, { at: now, kind: 'charge', op, units, amount: -credits, from_daily: s.daily, from_packs: s.packs, balance_daily_after: next.balance_daily, balance_packs_after: next.balance_packs, trip_id: ref.trip_id ?? null, edit_id: ref.edit_id ?? null });
}

/** Charge several lines all-or-nothing. */
export function chargeAll(l: CreditLedger, lines: { op: CreditOp; units: number }[], now: string, ref: { trip_id?: string; edit_id?: string } = {}): CreditLedger {
  let cur = l;
  for (const x of lines) cur = charge(cur, x.op, x.units, now, ref); // throws before returning, so the caller keeps `l`
  return cur;
}

/** TODO (open decision: pack prices and payment provider, after launch): credit a purchased pack. Packs never expire. */
export function addPack(l: CreditLedger, credits: number, now: string): CreditLedger {
  const next = { ...l, balance_packs: l.balance_packs + credits };
  return push(next, { at: now, kind: 'pack_purchase', op: null, units: null, amount: credits, from_daily: 0, from_packs: 0, balance_daily_after: next.balance_daily, balance_packs_after: next.balance_packs, trip_id: null, edit_id: null });
}

/** Full plan estimate: days of writing, overhead, stays, as in the fixture (design: ~80-100 credits). */
export function planEstimate(l: CreditLedger, days: number, stays: number): CreditEstimate {
  return estimate(l, [{ op: 'itinerary_day', units: days }, { op: 'itinerary_overhead', units: 1 }, { op: 'hotel_proposal', units: stays }]);
}
