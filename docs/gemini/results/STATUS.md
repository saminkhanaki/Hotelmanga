# m21 data bank via Gemini: status (2026-12-22)

All rows are `status: draft`. Nothing here is in `data/` yet; rows move to `checked` and `verified` only after Samin reviews them.

| File | Rows | Notes |
|---|---|---|
| tickets-A.clean.csv | 7 | Ghibli Museum/Park, USJ, teamLab (teamLab Planets row has no sale rule and was left out) |
| tickets-B.clean.csv | 8 | Observation decks, SmartEX Shinkansen, JR Pass, Kansai Area Pass (Umeda Sky Building left out: no sale rule) |
| tickets-C-events.clean.csv | 4 | Ghibli Park exhibition Yokosuka, Evangelion Hirakata, Jujutsu Kaisen Shinjuku, FR@GMENTS Numazu |
| transport-NRT-HND.clean.csv | 8 | includes Numazu (c003); two NRT rows without minutes left out |
| transport-KIX-ITM-NGO-FUK-CTS.clean.csv | 11 | all OK |
| events-6A / 6B | 1 + 16 | Numazu exhibition; 16 stamp-rally spots |
| events-2027-new.clean.csv | 17 | fan events with published dates and the tourist calendar |
| events-2027-pending-dates.md | - | announced, no dates yet |

Not done yet:
- Venues (c001 pilot done, 17 rows): on hold until the hotel update finishes, then rebuild the inputs with `node scripts/gemini-inputs.mjs`.
- Tickets D (collab cafes): no collab cafe for the 25 anime was found for Jan to Mar 2027; check again at the next monthly refresh.
- Tickets for Chibi Maruko-chan Land and Kakegawa Bird Garden: no online sale was found, so no rows.
- Coordinates for the events and for the stamp-rally spots: none yet (run through OSM/GSI like the venues).
- Method for the monthly refresh: `docs/gemini/EVENTS-MONTHLY-REFRESH-fa.md`.
