# Gemini job 3: tickets and early-booking links (table `ticket_link`)

**Attach:** `inputs/ticket/known-ids.csv` (every event and place id we already have, with its name; rebuilt from the repo by `node scripts/gemini-inputs.mjs`).
**Batch:** 8 to 10 rows per prompt, three or four prompts (about 25 to 30 rows in total): (A) Ghibli Museum, Ghibli Park, Universal Studios Japan + Express Pass, teamLab venues; (B) Tokyo Skytree and other paid observation decks, Shinkansen and JR passes or reserved seats; (C) paid events from our events list (`target_type` = event); (D) popular collab cafes; (E) the new events of job 6 (run it AFTER job 6): FR@GMENTS of LoveLive! Sunshine!! in Numazu (e+ only) and the two paid stamp-rally spots (Chibi Maruko-chan Land, Kakegawa Bird Garden). For (E) leave `target_id` EMPTY and write the event name in `target_name`, because those events are not in our bank yet.
**Tool setting:** strongest Gemini model, web search ON. New chat per batch.
**After each batch:** `python tools/check_gemini_output.py ticket tickets-A.csv`, then `node scripts/import-bank.mjs ticket tickets-A.clean.csv`.

---- COPY FROM HERE ----

You are a careful travel-data researcher. Project: HotelManga, an anime-fan trip planner for Japan. Fill the table `ticket_link`: official purchase pages for things that need early booking or tickets.

BATCH FOR THIS RUN: <PASTE e.g. (A) Ghibli Museum, Ghibli Park, Universal Studios Japan and Express Pass, teamLab>
TODAY'S DATE (use it for `last_checked`): <PASTE YYYY-MM-DD>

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
- `official_url` = the official purchase page only. If an affiliate programme exists, put it in `affiliate_url`, never replace the official one. If you do not know of one, leave `affiliate_url` empty.
- `target_id`: use the id from `known-ids.csv` if the thing is in it (e.g. `ghibli-museum-mitaka`, `ghibli-park-mononoke`, or an event id). If it is not in the file, leave `target_id` EMPTY and fill `target_name`.
- `target_type`: location / event / transport / venue. Use `target_id` only when the id is in `known-ids.csv` EXACTLY as written there; the checker rejects any other id. A thing that is not in the file (Shinkansen, JR Pass, a new event) gets an empty `target_id` and a `target_name`.
- `sale_opens_rule`: when sales open, in your words, e.g. "10th of each month, 10:00 JST, for next month" (only what the official page says).
- `sells_out_risk`: high / medium / low (your honest judgement from the official page; if you cannot judge, say medium and explain in `source_note`).
- `needs_passport_name`: yes / no / empty. `price_note`: approximate range, not a live price. `language_note`: is an English page available. `book_how_far_ahead`: e.g. "1 month".
- `last_checked` = TODAY'S DATE given above (YYYY-MM-DD). `id`: unique lowercase-hyphen slug.
- For events from our list: the dates come from the file; do not change them; link the event's official ticket page.

## Columns (exact header, one row per ticket link)
`id,target_type,target_id,target_name,title,official_url,affiliate_url,sale_opens_rule,sells_out_risk,needs_passport_name,price_note,language_note,book_how_far_ahead,source_urls,source_note,last_checked,status`

---- END OF PROMPT ----
