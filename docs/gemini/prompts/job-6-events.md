# Gemini job 6: events, exhibitions and stamp-rally spots (table `event`)

**Attach:** `inputs/anime-ids.csv` and `inputs/ticket/known-ids.csv` (so you can see which events we already have: do not repeat them).
**Why:** the Love Live! Sunshine!! trip in February 2027 needs the Numazu exhibition (from 19 February 2027) and the 16 Shizuoka stamp-rally spots as events with dates, hours and ticket links.
**Two prompts, in this order:** 6A (the exhibition), then 6B (the 16 spots). New chat for each.
**Tool setting:** strongest Gemini model, web search ON.
**After each run:** save as `events-6A.csv` / `events-6B.csv`, run `python tools/check_gemini_output.py event events-6A.csv`, then `node scripts/import-bank.mjs event events-6A.clean.csv`.
**Facts below are STARTING POINTS that a person read on the pages. Gemini must open the pages itself and confirm every fact; where the page says something else, the page wins and the difference goes into the last 5 lines.**

---- 6A: COPY FROM HERE ----

You are a careful travel-data researcher. Project: HotelManga, an anime-fan trip planner for Japan. Fill the table `event` for ONE exhibition.

TODAY'S DATE: <PASTE YYYY-MM-DD>

THE EVENT: the exhibition "FR@GMENTS of LoveLive! Sunshine!!" (フラグメンツ オブ ラブライブ サンシャイン) in Numazu, Shizuoka. Starting facts to confirm on the official pages (https://fragments-lovelive.com/ and the press release of 2 Nov 2026): venue Numazu Lacoon 8th floor (沼津ラクーン8階), 3-4-1 Otemachi, about 1 minute from the south exit of JR Numazu Station; 19 February 2027 to 23 March 2027; open 10:00 to 18:00, last entry 17:00, no closed days; advance ticket 1,700 yen, day-of 1,800 yen (tax included), advance sale from 2 Nov 2026 21:00 to 18 Feb 2027; tickets only on e+ (https://eplus.jp/lovelive/exh/), none sold at the venue.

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
9. Google Maps link: the long address of the place's own Google Maps page (the address that contains `@35.xxxx,139.xxxx` or `!3d35.xxxx!4d139.xxxx`). Never a short link (maps.app.goo.gl), never a search link (`maps/search/?query=Name`). The coordinates are read ONLY from this link by a script, so do NOT write coordinates yourself anywhere and never make up a link: if you cannot open the real place page, leave the link empty and the row will be dropped.
10. After the code block write at most 5 plain lines: what you could not find or are unsure about. Nothing else.

## What to give (ONE row, plus at most 2 more rows only if you find another Love Live! Sunshine!! event in Numazu or Uchiura between 2027-02-01 and 2027-03-31 that you can confirm on an official page; our existing events are in `known-ids.csv`: do not repeat them)
Row 1: id `fragments-lovelive-sunshine-numazu`, kind `exhibition`, anime_ids `love-live-sunshine`, recurrence `one-off`, start 2027-02-19, end 2027-03-23 (only if the official page confirms), hours_note, price_note, official_url `https://fragments-lovelive.com/` (if it opens), ticket_url the e+ page, confirmed_for_year 2027.

## Columns (exact header, 23 columns, one row per event or spot)
`id,name,kind,anime_ids,parent_event_id,city,prefecture,venue,map_url,recurrence,start,end,typical_month,hours_note,closed_days,price_note,official_url,ticket_url,confirmed_for_year,notes,source_urls,source_note,status`

- id: lowercase-hyphen slug, unique. REQUIRED. Use the id I give you where I give one.
- name REQUIRED: the official English name if one exists, otherwise a short clear English name (Japanese name goes in `notes` or `venue`).
- kind REQUIRED, exactly one of: convention, festival, exhibition, collab-cafe, pilgrimage-stamp-rally
- anime_ids: only ids from the attached `anime-ids.csv`, separated by `|`; empty if the work is not on that list (never invent an id)
- parent_event_id: only for ONE spot of a bigger event: the id of the parent event (given below)
- city, prefecture REQUIRED (English, e.g. Numazu, Shizuoka); venue: the venue name as printed by the organiser (Japanese is fine)
- map_url: rule 9 (the long Google Maps address of the venue's own page). The script reads latitude and longitude from it
- recurrence REQUIRED: one-off or annual. start, end: YYYY-MM-DD from the official page; leave empty if the page gives none. typical_month: leave empty when `start` is filled
- hours_note: opening hours in your own words, e.g. "10:00 to 18:00, last entry 17:00" (exact times are wanted for events). closed_days: e.g. "Thursdays" or "29 Dec to 3 Jan"; leave EMPTY when there are no closed days (never write "none")
- price_note: admission as a short note, e.g. "advance 1,700 yen, day-of 1,800 yen" or "free"; never a live price
- official_url: the organiser's own page. ticket_url: the page where a ticket is bought (leave empty if free or not sold online). confirmed_for_year: the year the dates belong to
- notes: one or two sentences in your own words that help a planner (prize exchange point, e+ only, no sale at the venue...). source_urls, source_note REQUIRED; status = draft

After the code block: 5 lines at most (rule 10).

---- END OF 6A ----

---- 6B: COPY FROM HERE ----

You are a careful travel-data researcher. Project: HotelManga, an anime-fan trip planner for Japan. Fill the table `event` with the 16 spots of the Shizuoka Anime Model Spot Stamp Rally, ONE ROW PER SPOT.

TODAY'S DATE: <PASTE YYYY-MM-DD>

THE RALLY: the parent event already exists in our bank with the id `shizuoka-anime-model-spot-stamp-rally` (official page https://shizuoka-anime.com/stamprally2026, site https://shizuoka-anime.com/). Our record says it runs from 2026-11-06 to 2027-02-28, free, digital stamps with the TIPS app. Open the official page and its spot pages. For every spot: `parent_event_id` = `shizuoka-anime-model-spot-stamp-rally`, kind = `pilgrimage-stamp-rally`, prefecture = Shizuoka, recurrence = `one-off`, start and end = the rally dates (copy 2026-11-06 and 2027-02-28 unless the official page shows other dates), confirmed_for_year = 2026 (the year the rally started), official_url = `https://shizuoka-anime.com/stamprally2026`. `name` = "Shizuoka stamp rally spot: " + the English name below. The spot's own web page, if it has one, goes into `source_urls` (and `ticket_url` only if tickets are bought online).
The 16 spots (use these ids exactly; the starting facts come from the official page, confirm each one and write the hours in your own words in `hours_note`, the closed days in `closed_days`, the admission in `price_note`; a spot may differ from my note: the page wins):

id | Japanese name | English name | city | anime_ids | starting facts (confirm!)
rally-tenryu-futamata-station | 天竜浜名湖鉄道 天竜二俣駅 | Tenryu-Futamata Station (Tenryu Hamanako Railway) | Hamamatsu | neon-genesis-evangelion | 9:00-16:00, open all year; prize exchange point
rally-dogashima-shokudo | 漁師カフェ「堂ヶ島食堂」 | Dogashima Shokudo (fisherman's cafe) | Nishiizu | laid-back-camp | 11:00-16:00, last order 15:30; closed Thursdays and irregular days; prize exchange point
rally-fujisan-hongu-sengen-taisha | 富士山本宮浅間大社 | Fujisan Hongu Sengen Taisha | Fujinomiya | laid-back-camp | information office 10:00-15:00; closed 27 Dec to 5 Jan
rally-horai-bridge-teahouse | 蓬莱橋897.4茶屋 | Horai Bridge 897.4 Teahouse | Shimada | laid-back-camp | 9:00-17:00 (Apr-Nov), 9:00-16:00 (Dec-Mar); closed 1 Jan
rally-hamamatsu-nagisaen | 浜松市渚園 | Hamamatsu Nagisaen | Hamamatsu | laid-back-camp | 8:30-21:00; closed 29 Dec to 3 Jan; parking 400 yen
rally-ito-marine-town | 道の駅 伊東マリンタウン | Ito Marine Town (roadside station) | Ito | laid-back-camp | information office 9:00-18:00, open all year
rally-chibi-maruko-chan-land | ちびまる子ちゃんランド | Chibi Maruko-chan Land | Shizuoka | (empty) | 10:00-20:00, last entry 19:30, open all year; adults 1,200 yen; prize exchange point; paid entry
rally-oiwake-yokan | 追分羊かん 本店 | Oiwake Yokan main store | Shizuoka | (empty) | 9:30-15:30; closed Sundays and Mondays
rally-georia-izu-geopark-museum | 伊豆半島ジオパークミュージアム ジオリア | GEORIA (Izu Peninsula Geopark Museum) | Izu | (empty) | 9:00-17:00, last entry 16:30; closed Wednesdays and 29 Dec to 3 Jan; free
rally-izu-gateway-kannami | 道の駅 伊豆ゲートウェイ函南 | Izu Gateway Kannami (roadside station) | Kannami | (empty) | 9:00-18:00, open all year; free
rally-kakegawa-kachoen | 掛川花鳥園 | Kakegawa Bird Garden | Kakegawa | (empty) | 9:00-16:30, last entry 16:00; closed 2nd, 3rd and 4th Thursdays; adults 2,000 yen; paid entry
rally-numazu-tourist-information | 沼津観光案内所 | Numazu Tourist Information Center | Numazu | love-live-sunshine | 10:00-18:00; closed 1 Jan; prize exchange point; free
rally-sanoura-information-center | 三の浦総合案内所 | Sanoura General Information Center | Numazu | love-live-sunshine | 9:00-17:00; closed 29 Dec to 3 Jan; free
rally-izu-matsuzaki-roadside-station | 道の駅 花の三聖苑伊豆松崎 | Izu Matsuzaki (Hana no Sanseien) roadside station | Matsuzaki | love-live-sunshine | shop 9:00-17:00, meals 11:00-15:00; closed Thursdays
rally-shizuoka-sengen-shrine | 静岡浅間神社 | Shizuoka Sengen (Asama) Shrine | Shizuoka | love-live-sunshine | 9:00-17:00, open all year
rally-kaikokan-imagire | 今切体験の里 海湖館 | Imagire Experience Village Kaikokan | Kosai | love-live-sunshine | 9:00-17:00; closed Mondays and 29 Dec to 3 Jan

`venue` = the Japanese name above. `map_url` = the Google Maps page of THAT spot (rule 9; the address given in the official page is only a help to find the right place). Prize exchange points: say so in `notes`. The two paid spots (Chibi Maruko-chan Land and Kakegawa Bird Garden) need `price_note` with the adult price and, if the spot sells tickets online, `ticket_url`.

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
9. Google Maps link: the long address of the place's own Google Maps page (the address that contains `@35.xxxx,139.xxxx` or `!3d35.xxxx!4d139.xxxx`). Never a short link (maps.app.goo.gl), never a search link (`maps/search/?query=Name`). The coordinates are read ONLY from this link by a script, so do NOT write coordinates yourself anywhere and never make up a link: if you cannot open the real place page, leave the link empty and the row will be dropped.
10. After the code block write at most 5 plain lines: what you could not find or are unsure about. Nothing else.

## Columns (exact header, 23 columns, one row per event or spot)
`id,name,kind,anime_ids,parent_event_id,city,prefecture,venue,map_url,recurrence,start,end,typical_month,hours_note,closed_days,price_note,official_url,ticket_url,confirmed_for_year,notes,source_urls,source_note,status`

- id: lowercase-hyphen slug, unique. REQUIRED. Use the id I give you where I give one.
- name REQUIRED: the official English name if one exists, otherwise a short clear English name (Japanese name goes in `notes` or `venue`).
- kind REQUIRED, exactly one of: convention, festival, exhibition, collab-cafe, pilgrimage-stamp-rally
- anime_ids: only ids from the attached `anime-ids.csv`, separated by `|`; empty if the work is not on that list (never invent an id)
- parent_event_id: only for ONE spot of a bigger event: the id of the parent event (given below)
- city, prefecture REQUIRED (English, e.g. Numazu, Shizuoka); venue: the venue name as printed by the organiser (Japanese is fine)
- map_url: rule 9 (the long Google Maps address of the venue's own page). The script reads latitude and longitude from it
- recurrence REQUIRED: one-off or annual. start, end: YYYY-MM-DD from the official page; leave empty if the page gives none. typical_month: leave empty when `start` is filled
- hours_note: opening hours in your own words, e.g. "10:00 to 18:00, last entry 17:00" (exact times are wanted for events). closed_days: e.g. "Thursdays" or "29 Dec to 3 Jan"; leave EMPTY when there are no closed days (never write "none")
- price_note: admission as a short note, e.g. "advance 1,700 yen, day-of 1,800 yen" or "free"; never a live price
- official_url: the organiser's own page. ticket_url: the page where a ticket is bought (leave empty if free or not sold online). confirmed_for_year: the year the dates belong to
- notes: one or two sentences in your own words that help a planner (prize exchange point, e+ only, no sale at the venue...). source_urls, source_note REQUIRED; status = draft

After the code block: 5 lines at most (rule 10): name every spot whose hours, closed days or Maps page you could not confirm.

---- END OF 6B ----
