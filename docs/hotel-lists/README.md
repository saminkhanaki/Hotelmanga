# Hotel lists (public site)

All hotels shown on the public site (`/stay/`): **1098 hotels in 11 files** of 100 (the last, `hotels-1001-1098.csv`, has 98). Sorted by `hotel_id`; checked: no hotel missing, none duplicated, ids match `data/index.json` exactly.

Columns: `hotel_id, name_en, name_jp, prefecture, city, neighbourhood, agoda_url, google_maps_url`.

- `agoda_url`: 1044 hotels have one; 54 have it empty (no Agoda link in the record).
- `google_maps_url`: every hotel has one (a Maps search by name and coordinates, so it opens the right spot).

Rebuild after the data changes: `node scripts/build-hotel-lists.mjs`. Only data files; no site page is touched.
