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
