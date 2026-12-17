// Plan build pipeline (4-m17 + 4-m18): write with Haiku, inspect with code, send exact errors back (max 3 rounds), render Notes before you go.
import { inspectLoop, renderNotes, renderLinks, MAX_ROUNDS } from '../../../planner/src/index.ts';
import { writePlan, repairDays, lintPlan } from './plan-write.js';

/** Text-rule findings as inspector errors, so the writer fixes them like any other fault. */
export function lintErrors(plan) {
  return lintPlan(plan).map((l) => ({ code: 'TEXT_RULE', scope: l.day ? 'day' : 'plan', ...(l.day ? { day: l.day } : {}), detail: `${l.where}: ${l.detail} (${l.code})`, numbers: { rule: l.code } }));
}

/**
 * pack -> { plan, notes, rounds, errors, usage }. `call` replaces the model call in tests.
 * Plan-level errors (no day to rewrite) cannot be repaired by day: they stay and show up in the notes.
 */
export async function buildPlan(env, pack, { call, locale = 'en', bank = null } = {}) {
  const usage = { in: 0, out: 0, calls: 0 };
  const add = (u) => { if (u) { usage.in += u.in ?? 0; usage.out += u.out ?? 0; usage.calls++; } };
  const first = await writePlan(env, pack, { call, locale });
  add(first.usage);
  if (!first.plan) return { plan: null, notes: { notes: [], more: 0 }, rounds: 0, errors: [{ code: 'NO_PLAN', scope: 'plan', detail: 'the writer returned no usable plan', numbers: {} }], usage, model: first.model };
  const loop = await inspectLoop(first.plan, pack, async (plan, errors) => {
    const r = await repairDays(env, plan, errors, pack, { call });
    add(r.usage);
    return { plan: r.plan, changed: r.changed };
  }, { maxRounds: MAX_ROUNDS, extra: lintErrors });
  // the server turns slot ids into links (4-m19); without a bank every slot stays plain text
  const links = renderLinks(loop.plan, pack, bank ?? { hotels: [] }, { carRentalUrl: env?.CAR_RENTAL_AFFILIATE_URL || null });
  const warnings = [...loop.warnings, ...links.warnings];
  return { plan: loop.plan, links, notes: renderNotes(warnings), rounds: loop.rounds, errors: loop.errors, warnings, metrics: loop.metrics, history: loop.history, usage, model: first.model };
}
