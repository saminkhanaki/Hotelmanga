# HotelManga data

Plain JSON records, one file per record, checked automatically on every push.

```
data/
  schema/     JSON Schemas: anime, location, hotel, event
  anime/      <slug>.json
  locations/  <slug>.json
  hotels/     <slug>.json   (slug = the stay/ page slug)
  events/     <yyyy>-<slug>.json
```

Run the check locally: `node scripts/validate-data.mjs` (Node 18+, no installs).

## Status workflow
`draft` -> `checked` (re-read against sources) -> `verified` (approved by a human; needs `verified_by` and `verified_on`).
Only `verified` records may reach the site and the trip planner. The repo is public: commit only publishable data here; research notes stay outside.

## What the validator enforces
- every record matches its schema; file name equals `id`; ids unique per type
- every reference (`anime_ids`, `location_ids`, `nearest_hotel_ids`, ...) points to an existing record
- `lat`/`lng` fall inside Japan (country `JP`)
- `verified` needs `verified_by` + `verified_on`; `checked`/`verified` need at least one source
- a `verified` anime-linked location must have `match_confidence` `official` or `well-documented` (never `fan-reported`)
- a `verified` record may only reference `verified` records

## Rules
- Anime is optional for hotels and locations (use `interests[]` / `categories[]` instead).
- No anime screenshots or official art. Every image carries `source_and_licence`.
- Write descriptions in our own words; never copy from other sites.
- `country` is `JP` for now; other countries need no schema change.
- The files in `example-*` and `2026-example-event.json` are drafts for illustration; delete them before the first real import.
