# @hotelmanga/contract

Planner v2 data contract (Part 4-m0). **Types only, no logic.**

| File | What |
| --- | --- |
| `src/types.ts` | `Brief`, `FlightOffer`, `FlightChoice`, `LockedWindow`, `BudgetScopeInput/Result`, `StayPlan`, `HotelChoice`, `Skeleton`, `SkeletonDay`, `DayPlan`, `Trip`, `Edit`, `CreditLedger` and friends |
| `src/api.ts` | request and response bodies of every endpoint |
| `src/errors.ts`, `error-codes.json` | error codes (same list in both, checked) |
| `schemas/contract.schema.json` | the JSON Schema twin of the types, one `$defs` entry per type |
| `fixtures/` | example objects, every one valid against the schema (and checked against `data/index.json`) |
| `../../docs/planner-api.openapi.yaml` | the endpoints |
| `../../config/credit-costs.json` | credit cost table (placeholder until 4-m3 measures it) |

Hard rules: ids come from `data/index.json`; the model returns ids and plain text only, never a URL; the server turns a `BookRef` into `ResolvedLink[]`; no day is filled above 75% of its usable time.

Check everything: `node scripts/validate-contract.mjs` (CI runs it). Rebuild the schema after editing `scripts/build-contract-schemas.mjs`: `node scripts/build-contract-schemas.mjs --write`.

Which module uses which types: see `MODULES.md`.
