// Plan editing (Part 4-m22). After the plan is shown the traveller can ask for changes.
//  - one day ("make day 18 lighter"): only that day is rewritten and re-inspected; every other day stays byte-identical.
//  - re-layout ("one more night in Numazu", new dates): everything from that day on is re-laid out. The credit estimate comes first
//    and nothing runs, and nothing is charged, until the traveller approves exactly that estimate.
// The previous version is kept for undo and every edit is logged.
import { callTool } from './llm.js';
import { repairDays } from './plan-write.js';
import { lintErrors } from './plan-build.js';
import { inspect, estimate, needsConfirmation, charge, InsufficientCredits, MAX_ROUNDS } from '../../../planner/src/index.ts';

export const CLASSIFY_TOOL = { name: 'classify_edit', description: 'Classify the traveller request about their finished plan.', schema: { type: 'object', properties: {
  scope: { type: 'string', enum: ['one_day', 'relayout', 'unclear'], description: 'one_day: change inside a single day. relayout: a hotel, base, nights or dates change that moves later days. unclear: you cannot tell.' },
  kind: { type: 'string', enum: ['remove_item', 'replace_item', 'add_item', 'rewrite_day', 'change_hotel', 'change_dates', 'other'] },
  day: { type: ['integer', 'null'], description: 'the day number for one_day' },
  from_day: { type: ['integer', 'null'], description: 'first day affected for relayout' },
  summary: { type: 'string', description: 'the request in one short sentence' },
}, required: ['scope', 'kind', 'summary'] } };
const CLASSIFY_SYSTEM = 'You sort edit requests for a finished Japan trip plan. A change inside one day (lighter, swap a place, remove a stop) is one_day with that day number. Changing a hotel, adding or removing nights in a base, or moving dates changes every later day: relayout, with the first affected day. If the request is vague or names no day or base, answer unclear. Call classify_edit.';
const KINDS = new Set(['remove_item', 'replace_item', 'add_item', 'rewrite_day', 'change_hotel', 'change_dates', 'other']);

/** Fixed-schema classification. Anything odd becomes "unclear" so the planner asks instead of guessing. */
export async function classifyEdit(env, text, plan, { call = callTool } = {}) {
  const n = plan.days.length;
  const unclear = (summary = '') => ({ scope: 'unclear', kind: 'other', day: null, from_day: null, summary });
  let r;
  try { r = await call(env, { role: 'read', system: CLASSIFY_SYSTEM, tool: CLASSIFY_TOOL, user: JSON.stringify({ request: String(text).slice(0, 500), days: plan.days.map((d) => ({ day: d.day, date: d.date, region_id: d.region_id, theme: d.theme })), bases: plan.bases }), maxTokens: 300, timeoutMs: 15000 }); } catch { return unclear(); }
  const i = r?.input; if (!i || typeof i !== 'object') return unclear();
  const kind = KINDS.has(i.kind) ? i.kind : 'other';
  const inRange = (x) => Number.isInteger(x) && x >= 1 && x <= n;
  const summary = String(i.summary ?? '').slice(0, 160);
  if (i.scope === 'one_day' && inRange(i.day)) return { scope: 'one_day', kind, day: i.day, from_day: null, summary };
  if (i.scope === 'relayout' && (inRange(i.from_day) || inRange(i.day))) return { scope: 'relayout', kind: kind === 'other' ? 'change_hotel' : kind, day: null, from_day: inRange(i.from_day) ? i.from_day : i.day, summary };
  return unclear(summary);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let counter = 0;
const newId = (now) => `edit-${now.replace(/\D/g, '').slice(0, 14)}-${++counter}`;

/** Errors of the current plan that belong to the edited part: days >= fromDay (or one day), the bases table, and the text rules for those days. */
function relevant(plan, pack, days) {
  const errs = [...inspect(plan, pack).errors, ...lintErrors(plan)];
  return errs.filter((e) => (e.day != null ? days.has(e.day) : e.scope === 'bases'));
}

async function rewriteAndCheck(env, plan, pack, first, days, allowBases, call) {
  let cur = plan; let usage = { in: 0, out: 0, calls: 0 };
  const add = (u) => { if (u) { usage.in += u.in ?? 0; usage.out += u.out ?? 0; usage.calls++; } };
  const r0 = await repairDays(env, cur, first, pack, { call }); add(r0.usage); cur = r0.plan;
  let rounds = 0;
  for (let i = 0; i < MAX_ROUNDS; i++) {
    const errs = relevant(cur, pack, days);
    if (!errs.length) break;
    rounds++;
    const r = await repairDays(env, cur, errs.map((e) => (allowBases || e.scope !== 'bases' ? e : { ...e, scope: 'plan' })), pack, { call }); add(r.usage);
    if (same(r.plan, cur)) break;
    cur = r.plan;
  }
  return { plan: cur, leftover: relevant(cur, pack, days), rounds, usage };
}

/** One-day change. Other days are guaranteed byte-identical or the edit fails and the old plan is returned. */
export async function editOneDay(env, plan, pack, { day, text, now = new Date().toISOString(), tripId = null }, { call = callTool, history = [], ledger = null, logger = console.log } = {}) {
  if (!plan.days.some((d) => d.day === day)) throw new Error(`no day ${day}`);
  const first = [{ code: 'USER_EDIT', scope: 'day', day, detail: `The traveller asks: ${String(text).slice(0, 500)}`, numbers: {} }];
  const out = await rewriteAndCheck(env, plan, pack, first, new Set([day]), false, call);
  const untouched = plan.days.every((d, i) => d.day === day || same(d, out.plan.days[i])) && same(plan.bases, out.plan.bases);
  const edit = { edit_id: newId(now), at: now, scope: 'one_day', kind: 'rewrite_day', day, text: String(text).slice(0, 500), trip_id: tripId, status: untouched && !same(plan.days.find((d) => d.day === day), out.plan.days.find((d) => d.day === day)) ? 'applied' : 'failed', leftover: out.leftover.map((e) => e.code) };
  logger('[plan-edit]', JSON.stringify({ edit_id: edit.edit_id, scope: edit.scope, day, status: edit.status, calls: out.usage.calls }));
  if (edit.status !== 'applied') return { plan, edit, history, ledger, usage: out.usage };
  const nextLedger = ledger ? charge(ledger, 'day_edit', 1, now, { trip_id: tripId ?? undefined, edit_id: edit.edit_id }) : null;
  return { plan: out.plan, edit, history: [...history, { edit_id: edit.edit_id, at: now, before: plan, edit }], ledger: nextLedger, usage: out.usage };
}

/** Credit estimate for a re-layout from `fromDay` to the end. Heavy operations always need confirmation. */
export function estimateRelayout(ledger, plan, { fromDay, kind }) {
  const affected = plan.days.filter((d) => d.day >= fromDay).length;
  const op = kind === 'change_dates' ? 'date_change_relayout' : 'hotel_change_relayout';
  const est = estimate(ledger, [{ op, units: affected }]);
  return { estimate: est, affected_days: affected, needs_confirmation: needsConfirmation(est) };
}

/**
 * Re-layout. `newPack` is the data pack rebuilt for the changed range by the caller (new prices and dates).
 * `approvedCredits` must equal the estimate shown to the traveller, or nothing runs. Charged only after success.
 */
export async function applyRelayout(env, plan, newPack, { fromDay, kind = 'change_hotel', text, ledger, approvedCredits, now = new Date().toISOString(), tripId = null }, { call = callTool, history = [], logger = console.log } = {}) {
  const est = estimateRelayout(ledger, plan, { fromDay, kind });
  if (approvedCredits == null || Math.abs(approvedCredits - est.estimate.credits) > 1e-9) throw new Error(`the traveller has not approved this estimate (${est.estimate.credits} credits)`);
  if (!est.estimate.affordable) throw new InsufficientCredits(`need ${est.estimate.credits} credits`);
  const days = new Set(plan.days.filter((d) => d.day >= fromDay).map((d) => d.day));
  const first = [...days].sort((a, b) => a - b).map((d, i) => ({ code: 'RELAYOUT', scope: i === 0 ? 'bases' : 'day', day: d, ...(i === 0 ? { night: fromDay } : {}), detail: `The traveller asks: ${String(text).slice(0, 500)}. Re-lay out from day ${fromDay} to the end; keep earlier days.`, numbers: { from_day: fromDay } }));
  const out = await rewriteAndCheck(env, plan, newPack, first, days, true, call);
  const earlierSame = plan.days.every((d, i) => d.day >= fromDay || same(d, out.plan.days[i]));
  const edit = { edit_id: newId(now), at: now, scope: 'relayout', kind, from_day: fromDay, text: String(text).slice(0, 500), trip_id: tripId, credits: est.estimate.credits, status: earlierSame && !same(plan, out.plan) ? 'applied' : 'failed', leftover: out.leftover.map((e) => e.code) };
  logger('[plan-edit]', JSON.stringify({ edit_id: edit.edit_id, scope: edit.scope, from_day: fromDay, status: edit.status, credits: edit.status === 'applied' ? edit.credits : 0, calls: out.usage.calls }));
  if (edit.status !== 'applied') return { plan, edit, history, ledger, usage: out.usage };
  const lines = est.estimate.lines.map((l) => ({ op: l.op, units: l.units }));
  let next = ledger; for (const l of lines) next = charge(next, l.op, l.units, now, { trip_id: tripId ?? undefined, edit_id: edit.edit_id });
  return { plan: out.plan, edit, history: [...history, { edit_id: edit.edit_id, at: now, before: plan, edit }], ledger: next, usage: out.usage };
}

/** Undo the latest edit: the stored previous version comes back. Only the newest edit can be undone. Credits are not refunded here (a product decision). */
export function undoLastEdit(history) {
  const last = history.at(-1);
  if (!last) return null;
  return { plan: last.before, history: history.slice(0, -1), undone: { ...last.edit, status: 'undone' } };
}
