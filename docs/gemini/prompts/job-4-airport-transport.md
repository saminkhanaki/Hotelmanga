# Gemini job 4: airport to city transport (table `transport_route`)

**Attach:** `inputs/clusters.csv` (cluster ids and names; rebuilt from the repo by `node scripts/gemini-inputs.mjs`).
**Batch:** one airport per prompt: NRT, HND, KIX, ITM, NGO, FUK, CTS (7 prompts, about 15 to 20 rows in total).
**Tool setting:** strongest Gemini model, web search ON.
**After each batch:** `python tools/check_gemini_output.py transport transport-NRT.csv`, then `node scripts/import-bank.mjs transport transport-NRT.clean.csv`.

---- COPY FROM HERE ----

You are a careful travel-data researcher. Project: HotelManga, an anime-fan trip planner for Japan. Fill the table `transport_route`: how a tourist gets from an airport to the main city areas.

AIRPORT FOR THIS RUN: <PASTE e.g. NRT>
TODAY'S DATE (use it for `last_checked`): <PASTE YYYY-MM-DD>
AREAS: use these where they apply to this airport (only the ones that make sense for this airport; do not invent a route that does not exist). Where an area has a cluster id, write the CLUSTER ID in `to_area`, otherwise the plain English name:
- Akihabara = c005, Asakusa = c004, Shibuya = c006, Kamakura = c008, Numazu (Shizuoka) = c003, Dotonbori / Namba (Osaka) = c034
- plain names: Shinjuku, Tokyo Station, Kyoto Station, Nagoya Station, Hakata Station, Sapporo Station
The Numazu rows matter most for NRT and HND (Love Live trip): give the real train route (for example via Tokyo or Shinagawa to Mishima, then to Numazu) and its Shinkansen or JR line cost, as the operator shows it.

## Rules that apply to everything (read twice)
1. NEVER GUESS. If you did not see a value on a page you opened, leave the cell EMPTY. Do not write "N/A", "unknown", "?", "-", "TBD". Empty is correct; a wrong value is much worse than an empty one.
2. Every row needs `source_urls`: at least one real page you actually opened (several links separated by `|`) and `source_note` saying what each link proves. No source, no row. Do not invent URLs. Do not shorten URLs.
3. Write every text in your OWN words. Do not copy sentences from other sites. No photos, no image links.
4. Japan only. Skip places that are permanently closed. If you open a link and the place is gone, drop the row.
5. Prices are bands or ranges, never live prices. Dates are YYYY-MM-DD. Lists inside one cell use `|` (pipe), never a comma.
6. `status` is always `draft` where the column exists. A human checks everything later.
7. Use only ids that I give you (cluster ids, hotel ids, anime ids, ticket target ids). Never create a new cluster id or hotel id.
8. OUTPUT FORMAT: one single CSV table inside ONE code block, first line = the header exactly as given, nothing renamed, no column added or removed, no blank lines, no text inside the code block except the CSV. EVERY cell inside "double quotes" (links contain commas). No line breaks inside a cell. If a text needs a double quote, write it as two double quotes. Write UTF-8 (Japanese names are welcome).
9. Google Maps link: the long address of the place's own Google Maps page (the address that contains `@35.xxxx,139.xxxx` or `!3d35.xxxx!4d139.xxxx`). Never a short link (maps.app.goo.gl), never a search link (`maps/search/?query=Name`). The coordinates are read ONLY from this link by a script, so do NOT write coordinates yourself anywhere and never make up a link: if you cannot open the real place page, leave the link empty and the row will be dropped.
10. After the code block write at most 5 plain lines: what you could not find or are unsure about. Nothing else.

## Extra rules for this table
- One row per airport + area + mode. Modes (exactly): train / limousine-bus / shuttle / taxi.
- `from_airport`: IATA code. `to_area`: a cluster id from the workbook if the area is a cluster centre, otherwise the city or area name in English.
- `typical_minutes`: one whole number (a typical door-to-station time). `cost_jpy_min` and `cost_jpy_max`: whole numbers in yen for one adult; min is not bigger than max; take them from the operator's page.
- `howto_note`: 2 to 4 lines in your own words: line / station / where to buy the ticket.
- `booking_url`: the operator's ticket or shuttle page, only if one exists. `late_night_note`: last train / what to do after 22:00. `luggage_note`: tips for big suitcases.
- `last_checked` = TODAY'S DATE given above (YYYY-MM-DD). `id`: slug like `nrt-to-shinjuku-train`.

## Columns (exact header, one row per route)
`id,from_airport,to_area,mode,typical_minutes,cost_jpy_min,cost_jpy_max,howto_note,booking_url,late_night_note,luggage_note,source_urls,source_note,last_checked,status`

---- END OF PROMPT ----
