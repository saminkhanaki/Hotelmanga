# Which module uses which contract types

Review of Part 4-m1 to 4-m12 against the frozen contract (4-m0, 2026-12-09). "Reads" = input, "Writes" = output.
Shared numbers (fill cap 0.75, rides, buffers, nights range, closing note) are in `constants.json`; error codes in `error-codes.json`; credit costs in `../../config/credit-costs.json`.

| Module | Reads | Writes | Endpoint or file |
| --- | --- | --- | --- |
| 4-m1 Plan engine | `Brief`, `LockedWindow`, `StayPlan` (after 4-m11), `data/index.json` | `Skeleton` (`Base`, `SkeletonDay`, `DayItem`, `Leg`, `Warning`), template notes as `DayPlan` | library only; `/api/stays` calls it |
| 4-m2 Travel matrix | - | `data/travel-matrix.json` (done) | `Leg.source = "travel-matrix"` points at it |
| 4-m3 Prompts | `Brief`, `ChatRequest`, `WriterFact`, `SkeletonDay`, `EditRequest`, `HotelChoice.reason` limits, `Warning` | `ChatResultEvent` (`brief_patch`, `stay_hints`, `edit_request`), `DayPlan` writing fields, `config/credit-costs.json` | `planner/prompts/*` |
| 4-m4 Worker | everything | `ApiError`, `LinkMap`, `Trip` storage, `bookLinks(BookRef) -> ResolvedLink[]` | all endpoints in `docs/planner-api.openapi.yaml` |
| 4-m5 Chat widget | `ChatResultEvent`, `FlightSearchResult`, `BudgetScopeResult`, `StaysResponse`, `HotelChoice`, `TripView`, `CreditsSummary`, `CreditEstimate`, `Warning` | `ChatRequest`, `FlightSearchRequest`, `BudgetScopeInput`, `HotelsConfirmRequest`, `PlanEditRequest` | `fixtures/` for the mock API |
| 4-m6 Itinerary page | `TripView` (`Trip`, `DayPlan`, `Suggestion`, `ArrivalBlock`, `StayLine`, `LinkMap`) | - | `/trip/<id>/`, fixtures `trips/` |
| 4-m7 Money cap, sign-in | `ApiError`, `CreditLedger.account_id`, `CreditsSummary` | account id for 4-m10 (the USD budget counter is internal and not in the contract) | `RATE_LIMITED`, `TURNSTILE_*`, `DAILY_CAP_REACHED`, `LLM_DISABLED` |
| 4-m8 Scenario tests | `Brief`, `Trip`, `Edit`, `CreditLedger`, `ApiError` | scenario file and report | every endpoint |
| 4-m9 Flights | `FlightSearchRequest`, `Brief.dates/cabins/flight_ranking/flight_mode` | `FlightOffer`, `FlightSearchResult`, `FlightChoice`, `LockedWindow` (`day1_mode`, `last_day_mode`, `assumed_time`, `short_stay`) | `POST /api/flights` |
| 4-m10 Budget and credits | `BudgetScopeInput`, `CreditOp`, `config/credit-costs.json` | `BudgetScopeResult`, `BudgetFit`, `CreditLedger`, `LedgerEntry`, `CreditEstimate`, `CreditsSummary` | `/api/budget/scope`, `/api/credits`, `/api/credits/estimate` |
| 4-m11 Stay style and hotels | `Brief.stay_styles/stay_hints/travellers/nightly_cap_jpy`, `Skeleton.bases`, hotel records (new fields, see `data/schema/hotel.schema.json`) | `StayPlan` (`Stay`), `HotelChoice` (`fit`, `seen_hotel_ids`, `exhausted`, `book_ref`) | `/api/stays`, `/api/hotels/*` |
| 4-m12 Itinerary writing and edit | `Trip`, `Skeleton`, `WriterFact`, `EditRequest` | `DayPlan`, `Suggestion`, `ArrivalBlock`, `Edit`, `LedgerEntry` | `/api/plan`, `/api/plan/edit` |
| 4-m13 Reminders (post-launch) | `Trip` | - | not in this contract yet |

## Decisions made while freezing (please challenge in review)
1. **Skeleton vs DayPlan.** The engine writes `Skeleton`; the writer adds `stay_line`, `theme`, `summary`, `arrival_block`, `suggestions` and the result is a `DayPlan`. `Trip` holds both (`skeleton` and `days`) so an edit can re-run one day.
2. **No URL anywhere in model output.** Text fields that the model fills carry a schema pattern that rejects `http:`, `https:` and `www.`. Links exist only as `ResolvedLink` in the `links` map of API responses, keyed by `BookRef.ref_id`.
3. **Not hour by hour.** Days have a usable window and `fill_minutes` (visits + transit + 15 min per extra stop). No `start` times on items. `fill_ratio` is capped at 0.75 in the schema itself.
4. **Day kinds:** `arrival`, `standard`, `relocation` (hotel/base change), `departure`. Standard days: at most 3 rides and 120 transit minutes. Relocation days may go up to 300 transit minutes (design 3.10).
5. **Flights:** `FlightOffer` carries a provider reference only (`provider_ref`), never a booking URL. Missing API times become 12:00 with `assumed_time`. `LockedWindow.short_stay` is true when nights < 10.
6. **Credits are plain numbers** (one plan is about 100). Costs in `config/credit-costs.json` are placeholders until 4-m3 measures them. Spend order is a ledger field (`daily_first` proposed).
7. **Hotel counts are never exposed.** `HotelChoice` has no `total` or `remaining` field; manual mode only has `exhausted`.
8. **Traveller fields** follow design 2.7: `men`, `women`, `child_ages`, `pet` (adults = men + women). The brief note in design section 4 (`adults`, `children`, `price_bands`) is replaced by this and by `nightly_cap_jpy`.
9. Design section 3 and the briefs name `web/src/planner/engine.js`; it does not exist (MISMATCHES #12). Contract types replace the v0.1 shapes in `ui.js`.
