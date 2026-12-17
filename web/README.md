# HotelManga web (new site, Part 1)

Astro static site, built from `../data/index.json`. The old hand-written site in the repo root is untouched and still what production serves.

```
cd web
npm install
npm run dev      # http://localhost:4321
npm run build    # output in web/dist
```

Deploy: Cloudflare Pages project "hotelmanga-preview", root directory `web`, build command `npm run build`, output `dist`. The preview sends `noindex` (see `public/_headers`, `public/robots.txt`); remove both at go-live (Part 1-m7).

## Planner test version (v0.1)
- Screen: `src/pages/planner.astro` + `src/planner/boot.js` + `src/planner/ui.js`. `ui.js` is Samin's mock-up (`02-Phase1-Design/part-4-mockup/planner-mockup.html`: flow, rules, texts) running on the real data bank; the plan engine inside it needs no network and no AI. The mock-up's embedded data is rebuilt from `data/index.json` by `buildDB()`.
- Connectors (server side, keys never reach the browser): `functions/_lib/registry.js` lists them. Add a new API = one file in `functions/_lib/providers/` + one line in the registry. Kinds: hotel_price (Agoda), flights (Travelpayouts), place_info (Tripadvisor Terra), llm_chat (Claude Haiku).
- Keys (Cloudflare Pages > Settings > Variables, as secrets): AGODA_API_KEY, TRAVELPAYOUTS_TOKEN, TRIPADVISOR_API_KEY, ANTHROPIC_API_KEY, optional TRAVELPAYOUTS_MARKER. A missing key only switches that connector off.
- Try on a computer: double-click `scripts/start-planner-test.bat` (reads `%USERPROFILE%\Downloads\.env`) or `node scripts/planner-local.mjs <path-to-.env>`, then open http://localhost:4322/planner/.

## Live flights (Sky Scrapper on RapidAPI)
- Provider `functions/_lib/providers/skyscrapper.js`, kind `flights_live`, route `/api/flights-live`. Key: `RAPID_API_KEY` in `.env` (host is built in). Kayak can be added later as another `flights_live` provider with the same result shape.
- Only works in the local test server (needs the disk store `web/.cache/skyscrapper.json`: cache + request counter). The hosted site never calls it.
- Hard cap: `SKY_REQUEST_CAP` (default 20, the free plan). On the paid plan set `SKY_REQUEST_CAP=10600` and `SKY_CAP_PERIOD=month`. When the cap is hit the planner says so and shows the cached Aviasales fares.
- Test the key with at most 2 requests: double-click `scripts/test-skyscrapper.bat` (or `node scripts/test-skyscrapper.mjs`).

### Live flights: SerpApi (Google Flights) is the default live provider
- `functions/_lib/providers/serpapi.js`, key `SERPAPI_KEY`. First enabled `flights_live` provider wins (SerpApi, then Sky Scrapper); `?provider=skyscrapper` picks the other one. Shared result shape: see `providers/live-common.js`.
- One check = at most 2 searches (the search, then the return flights of the cheapest outbound, to get the return departure time). Cap `SERPAPI_CAP` (default 250 a month), counted in `web/.cache/skyscrapper.json`. Raw finished answers are saved there too.
- Tests: `scripts/test-serpapi-parse.mjs` (offline), `scripts/test-serpapi.bat` (1 real search).

## Writer routes (4-m17..m22) with live data
- `POST /api/plan/build` `{brief, window | flight_offer}`: prices the hotels the pack would show on Agoda (JPY, `functions/_lib/live-pack.js`), builds the data pack, writes with the model (`LLM_MODEL` / `WRITER_MODEL`, `WRITER_MAX_TOKENS`), inspects and repairs (max 3 rounds). `flight_offer` is one offer of `/api/flights-live` (arrival and departure times become the trip window).
- `plan/edit` (classify; one-day edit, or the credit estimate for a re-layout), `plan/relayout` (needs `approved_credits` equal to the estimate), `plan/undo`, `plan/search` (web search, only with recorded consent). The client keeps plan, pack and history; the credit ledger is a fresh anonymous balance until accounts exist (4-m7).
- Real run: `node web/scripts/run-real-trip.mjs <.env> <out-dir>` (flight + prices + both models); route check: `node web/scripts/test-plan-routes.mjs <.env> [model]`.
