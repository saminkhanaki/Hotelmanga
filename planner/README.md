# @hotelmanga/planner (Part 4-m1, plan engine core)

Pure library: no network, no LLM. It turns a brief plus a locked flight window into three route sketches, then into a day-by-day skeleton, and checks it.

Run the tests: `node --test planner/test/*.test.ts` (Node 22.18+, TypeScript is run directly).

| Function | What |
| --- | --- |
| `buildSketches(idx, matrix, brief, window, seed)` | three sketches A (focused), B (balanced), C (wider). Same input and seed always give the same output |
| `buildSkeleton(idx, matrix, brief, window, sketch, {seed, created, edits})` | the skeleton of the contract: bases, legs, days, warnings. Nights and dates come only from the locked window |
| `validateSkeleton(skeleton, idx, brief?)` | list of broken rules (empty = valid): ids exist, dates and nights equal the window, fill cap 75%, rides and transit per day, no rail leg over 5 h, event city covered or warned |
| `templateNotes(skeleton, idx)` | one plain English line per day, so a plan exists with no LLM |
| `scoreClusters`, `matchEvents`, `dayCost`, `orderRoute`, `usableTime`, `splitNights` | the building blocks |

Rules (numbers from `packages/contract/constants.json`): normal day 09:30 to 21:00; day 1 starts at landing + 150 min, the last day ends 180 min before departure; no day filled above 75% of its usable time; at most 3 rides and 120 transit minutes on a normal day (300 on a moving day); at least 3 nights per base, at most 3 bases; bases at most 5 h apart by rail.

Not in this module (later modules): flight search (4-m9), hotel choice (4-m11), the LLM writing (4-m12). The old v0.1 engine in `web/` keeps working until the website switches to this package.
