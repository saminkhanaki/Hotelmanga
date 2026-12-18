# Gemini job 2: restaurants, cafes, bars, arcades and shops (table `venue`)

**Attach for each run:** `inputs/venue/<cluster_id>.csv` (the cluster, its centre, and our hotels near it with their ids) and `inputs/anime-ids.csv`. Both are rebuilt from the repo by `node scripts/gemini-inputs.mjs`.
**Batch:** ONE cluster per prompt (about 20 rows). Order: wave 1 first (c001 to c008), then wave 2, then wave 3 (the wave is in the file `inputs/venue/<cluster>.csv`). Pilot: c005 (Akihabara) only; compare it with a second model or with our checks before running the rest.
**Tool setting:** strongest Gemini model, web search ON. New chat for every cluster.
**After each run:** save as `venue-c005.csv`, run `python tools/check_gemini_output.py venue venue-c005.csv`. The checker fills lat and lng from the Maps link. **New step before the checker:** `node scripts/venue-osm.mjs docs/gemini/work/venue-c005.csv` (finds coordinates in OpenStreetMap, never from Google; writes `venue-c005.osm.csv`); run the checker on THAT file. Then import `venue-c005.osm.clean.csv` with `node scripts/import-bank.mjs venue ...`.

---- COPY FROM HERE ----

You are a careful travel-data researcher. Project: HotelManga, an anime-fan trip planner for Japan. Fill the table `venue` for ONE cluster. The attached file `<cluster_id>.csv` has the cluster centre and the hotels of our bank near it (use THEIR ids in `nearest_hotel_ids`).

CLUSTER FOR THIS RUN: <PASTE e.g. c005>

## Rules that apply to everything (read twice)
0. TODAY'S DATE: <PASTE YYYY-MM-DD>. Use it wherever a date is needed.
1. NEVER GUESS. If you did not see a value on a page you opened, leave the cell EMPTY. Do not write "N/A", "unknown", "?", "-", "TBD". Empty is correct; a wrong value is much worse than an empty one.
2. Every row needs `source_urls`: at least one real page you actually opened (several links separated by `|`) and `source_note` saying what each link proves. No source, no row. Do not invent URLs. Do not shorten URLs.
3. Write every text in your OWN words. Do not copy sentences from other sites. No photos, no image links.
4. Japan only. Skip places that are permanently closed. If you open a link and the place is gone, drop the row.
5. Prices are bands or ranges, never live prices. Dates are YYYY-MM-DD. Lists inside one cell use `|` (pipe), never a comma.
6. `status` is always `draft` where the column exists. A human checks everything later.
7. Use only ids that I give you (cluster ids, hotel ids, anime ids, ticket target ids). Never create a new cluster id or hotel id.
8. OUTPUT FORMAT: one single CSV table inside ONE code block, first line = the header exactly as given, nothing renamed, no column added or removed, no blank lines, no text inside the code block except the CSV. EVERY cell inside "double quotes" (links contain commas). No line breaks inside a cell. If a text needs a double quote, write it as two double quotes. Write UTF-8 (Japanese names are welcome).
9. Maps link and coordinates: in THIS job leave `map_url` EMPTY and never write coordinates. Instead copy the Google Place ID (starts with `ChIJ`) of every place from your Maps tool into `google_place_id`; we keep the ID (Google allows storing Place IDs); the coordinates are found by a script in OpenStreetMap. If your tool gives no Place ID for a place, leave `google_place_id` empty and fill `address_jp`. Never make up an ID.
10. After the code block write at most 5 plain lines: what you could not find or are unsure about. Nothing else.

## What to find (about 20 rows)
Only places within about 800 m of one of our hotels listed in the attached file (fill `nearest_hotel_ids`), or, if the file lists no hotel, inside the cluster area (within about 1.5 km of the centre):
- 8 to 10 restaurants (ramen, conveyor sushi, izakaya, street food, restaurant) at budget and mid prices
- 4 cafes (1 or 2 themed or collab cafes if they exist)
- 2 bars (calm, solo friendly, no tourist traps)
- 2 to 3 arcades or otaku shops
Prefer places a foreign visitor can enter (English menu, picture menu, ticket machine). Mark `reservation_needed` honestly. Fewer good rows are better than padding with doubtful ones.

## Columns (exact header, 28 columns, one row per place)
`id,name_en,name_jp,kind,cluster_id,also_cluster_ids,google_place_id,osm_ref,lat,lng,coord_source,nearest_hotel_ids,walk_min_from_hotel,price_band,hours_note,closed_days,reservation_needed,reservation_url,solo_friendly,vegetarian_option,halal_note,anime_ids,why_pick,map_url,address_jp,source_urls,source_note,status`

Fill / leave empty:
- id: lowercase-hyphen slug, unique, e.g. `ichiran-shibuya`. REQUIRED
- name_en REQUIRED; name_jp optional
- kind REQUIRED, exactly one of: ramen, conveyor-sushi, izakaya, street-food, restaurant, cafe, maid-cafe, themed-cafe, collab-cafe, bar, arcade, shop-otaku, konbini-pick
- cluster_id REQUIRED: the cluster of this run. also_cluster_ids: leave empty unless the place clearly belongs to another cluster too (ids with `|`)
- google_place_id: copy the ID (ChIJ...) your Maps tool returned for the place; if you did not actually receive one, LEAVE EMPTY (never construct one)
- osm_ref, lat, lng, coord_source: LEAVE EMPTY (a script fills them from OpenStreetMap or from the address)
- address_jp REQUIRED when you saw it: the full postal address in Japanese exactly as printed on the venue's own page or a reliable listing (prefecture, city, ward, block and number, e.g. 京都府宇治市宇治蓮華21), no building name needed. Empty if you did not see it (never guess). A government geocoder turns it into coordinates
- nearest_hotel_ids: ids from the attached file, separated by `|`; walk_min_from_hotel: minutes on foot from the first one, number only
- price_band REQUIRED (venues keep it; only hotels lost it): budget = a normal meal or drink under about 1,500 yen per person, mid = about 1,500 to 4,000 yen, premium = above that. Judge by the menu prices you saw, not by the look of the place
- hours_note REQUIRED: short, e.g. "evenings until late"; no exact hours
- closed_days optional, e.g. "Wednesdays"
- reservation_needed REQUIRED: yes / no / recommended; reservation_url optional
- solo_friendly (optional): yes / no or empty; vegetarian_option: yes / no or empty; halal_note: short text or empty
- anime_ids: ids from the attached `anime-ids.csv`, separated by `|`, only if the place is clearly themed on that anime
- why_pick REQUIRED: ONE sentence in your own words: why an otaku traveller would go
- map_url: LEAVE EMPTY (rule 9; our script fills it)
- source_urls REQUIRED, source_note REQUIRED, status = draft

After the code block: 5 lines at most (rule 10) on what is missing or uncertain in this cluster.

---- END OF PROMPT ----
