# HotelManga data

Plain JSON records, one file per record, checked automatically on every push.

```
data/
  schema/       JSON Schemas: anime, location, hotel, event, venue, ticket_link, transport_route
  anime/        <slug>.json
  locations/    <slug>.json
  hotels/       <slug>.json   (slug = the stay/ page slug)
  events/       <yyyy>-<slug>.json
  venues/       <slug>.json   restaurants, cafes, bars, arcades, shops near a hotel or in a cluster (added 2026-12-09)
  tickets/      <slug>.json   where and when to buy a ticket or early booking (added 2026-12-09)
  transport_routes/ <slug>.json  airport to city area (added 2026-12-09)
  index.json    the flattened file the trip planner reads (built, never edited by hand)
  walk-times.json  the walking time of every hotel <-> place pair (built)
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

## Adding a new batch (the slow line after launch)

The database keeps growing after launch, one small batch at a time. The order is always the same:

1. **Draft** - the new records are written in the project folder (`HotelManga/03-Phase2-Build/drafts/`), never straight into this repo. Every record carries the URL of the page it came from.
2. **Check** - a check pass re-opens every source page, fixes what is wrong and puts the point on the map. The record goes from `draft` to `checked`.
3. **Verify** - Samin looks at a small random sample plus everything marked "needs a human". What he approves becomes `verified` (`verified_by`, `verified_on`).
4. **Copy** - the verified records are copied into `data/hotels/`, `data/locations/`, `data/anime/` or `data/events/`. The file name must be the same as the `id` inside.
5. **Link** - `node <project>/03-Phase2-Build/scripts/m6-link.mjs --write` works out the real walking times between the hotels and the places and writes `location_ids` (hotel, with `minutes_walk`) and `nearest_hotel_ids` (place), plus `data/walk-times.json`. The numbers of the linking live in one file: `03-Phase2-Build/scripts/link-rules.json`. The script is safe to run again: every walking time is cached.
5b. **Cluster links** - `node <project>/03-Phase2-Build/scripts/m6-cluster-links.mjs --write` writes `data/cluster-links.json`: every hotel gets its *home* clusters (inside the normal limit of the cluster) and its *reachable* clusters (farther, but inside the reach limit: urban 24 km by road-equivalent, non-urban 100 km), each with the distance to the cluster centre and a `mode` (`walk_transit` in a city, `car_taxi` outside). Walking minutes are kept only for links of 30 minutes or less; longer hotel-place links are replaced by these cluster links. All numbers are in `03-Phase2-Build/scripts/hotel-rules.json` (`cluster_links`).
6. **Index** - `node scripts/build-index.mjs --write` rebuilds `data/index.json` for the planner (hotels carry `clusters`, places carry `cluster_ids`, the index has a `clusters` list). Run it after every change, it reads the record files and writes the flattened file.
7. **Check** - `node scripts/validate-data.mjs` must pass before the batch is committed.

Only `verified` records are committed. Drafts, notes and the walking-time cache stay in the project folder, because this repo is public.


## The data bank tables added on 2026-12-09 (venue, ticket_link, transport_route, new hotel fields)
The sheets of `hotelmanga-data-bank-templates.xlsx` are filled by hand (Gemini did not deliver), reviewed by Claude and verified by Samin. Full guide: `docs/data-bank-import.md`.

```
python scripts/xlsx-to-csv.py hotelmanga-data-bank-templates.xlsx venue venue.csv          # export one sheet
node scripts/import-bank.mjs venue venue.csv                                               # check + write drafts outside the repo
node scripts/import-bank.mjs venue venue.csv --into-repo --verified-by Samin --verified-on 2026-12-09   # only rows with status "verified"
node scripts/build-index.mjs --write && node scripts/validate-data.mjs
```
- New hotel fields (all optional): `styles_confirmed`, `nightly_usd_min/max`, `agoda_hotel_id`, `google_place_id`, `pet_friendly`, `allows_children`, `children_note`, `is_capsule`, `gender_policy`, `nearest_station`, `station_walk_min`, `checkin_note`, `luggage_note`, `coord_source`, and `cluster_scores[{cluster_id, mood_user, mood_claude, extra_points, extra_direct}]` (the per-cluster mood of `Part-4-hotel-bank-scoring.md`). `build-index.mjs` copies them into `index.json` (cluster scores go into each `hotels[].clusters[]` entry).
- `index.json` now also holds `venues`, `tickets` and `transport_routes` (verified records only; empty until the first batch is verified).
- Unknown stays empty (`null`), never guessed. `google_place_id` is copied from Google or left empty.

## Importing the confirmed hotel rows (2026-12-17)
- `scripts/import-bank.mjs hotels <csv>` now also reads `hotel_id`, `name_en`, `agoda_id`, `agoda_link`, `prefecture`, `city` columns (`agoda_hotel_id` and `booking.agoda_url` are written into the record).
- `node scripts/score-hotels.mjs --write` fills `base_score` for hotels that have none (rules: `scripts/lib/hotel-rules.json`; R is 0 and `rating_missing` until a guest score is stored; F is 0). It never changes an existing `base_score`.
- `node scripts/cluster-links.mjs --write` rebuilds `data/cluster-links.json` (home and reachable clusters of every hotel). Then `node scripts/build-index.mjs --write`.
