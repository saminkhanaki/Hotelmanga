# Data bank: filling the new tables and importing them

For: the new tables (restaurants/cafes/bars, tickets, airport transport) and the new hotel fields, filled by hand in `hotelmanga-data-bank-templates.xlsx` (sheets `venue`, `ticket_link`, `transport_route`, `hotel_additions`) and the hotel picks table (job 1).
Status flow: the sheet row says `draft` → Claude reviews and sets `checked` → Samin sets `verified`. Only `verified` rows can enter this (public) repo.

The Gemini kit for the tables above (prompts, checker, attachments, Persian runbook) is in `docs/gemini/`; start with `docs/gemini/RUNBOOK-fa.md`.

## 1. Export a sheet to CSV
```
pip install openpyxl
python scripts/xlsx-to-csv.py hotelmanga-data-bank-templates.xlsx venue venue.csv
```
Sheets: `venue`, `ticket_link`, `transport_route`, `hotel_additions` (only hotels with at least one new column filled are exported). Job 1 (hotels per cluster) is already a CSV table.
Cells with a comma must be in double quotes (the exporter quotes everything). The importer reports rows with the wrong number of cells.

## 2. Check and import
| What | Command | Result |
| --- | --- | --- |
| venues | `node scripts/import-bank.mjs venue venue.csv` | `drafts/venues/<id>.json` |
| tickets | `node scripts/import-bank.mjs ticket ticket_link.csv` | `drafts/tickets/<id>.json` |
| airport transport | `node scripts/import-bank.mjs transport transport_route.csv` | `drafts/transport_routes/<id>.json` |
| events, exhibitions, single stamp-rally spots (Gemini job 6) | `node scripts/import-bank.mjs event events.csv` | `drafts/events/<id>.json` (optional fields `hours_note`, `closed_days`, `price_note`, `parent_event_id`) |
| new fields of the 118 hotels | `node scripts/import-bank.mjs hotel-fields hotel_additions.csv` | `drafts/hotel_patches/<id>.json` (a patch, merged into the existing record) |
| new hotels and per-cluster moods (job 1) | `node scripts/import-bank.mjs hotels hotels.csv` | `drafts/hotels/<id>.json` (new hotel) or `drafts/hotel_cluster_patches/<id>.json` (existing hotel gets `cluster_scores`) |

Drafts go to `../HotelManga/03-Phase2-Build/drafts` (outside this public repo) unless `--out` says otherwise. Every row is checked before anything is written; a bad row is listed in `import-report-*.csv` and skipped. Exit code 1 means at least one ERROR.
Checks: required columns, lists and yes/no cells, a source for every row ("no source, no row"), ids exist (clusters, hotels, anime, places, events), coordinates read from the Google Maps link (`coord_source = maps-link`; the OSM script can overwrite them), inside Japan, and within 8 km (urban) or 70 km (non-urban) of the cluster centre, the full schema.

Yes/no cells (pet_friendly, allows_children, is_capsule...) may also say `unknown` (or stay empty). Unknown is stored as null and is never changed to `no`, so a real no and a not-yet-known stay different.

## 3. Review and verify
1. Claude reads the drafts and the report, fixes the sheet (sets `status` to `checked`; may add `mood_claude` or `prefecture`/`city` columns to the hotels table).
2. Samin opens a few Maps links per batch and sets `status` to `verified` for the approved rows.
3. Put the verified rows into the repo:
```
node scripts/import-bank.mjs venue venue.csv --into-repo --verified-by Samin --verified-on 2026-12-09
node scripts/build-index.mjs --write
node scripts/validate-data.mjs
```
A new hotel that still lacks prefecture/city is never written into the repo; the importer says so.

## 4. New hotels need one more step
A new hotel from job 1 is a draft with what the table knows (name, Maps coordinates, flags, sources, anime from the cluster's places, `cluster_scores`). Still needed before `verified`: a check of `prefecture`/`city` (taken from the cluster name), the Agoda/Booking page for sources and a price range, and the cluster links (`m6-cluster-links.mjs`, in the project folder) so the hotel appears in `cluster-links.json`.

## Samples
`docs/bank-samples/*.sample.csv` show the exact columns; `node scripts/test-import-bank.mjs` runs the importer on them (CI runs it).
