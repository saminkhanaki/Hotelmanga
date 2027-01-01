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
| venues/venue-c002 to c008 (wave 1) | 18, 5, 20, 20, 14, 22, 19 | Takayama, Numazu, Asakusa, Akihabara, Harajuku/Shibuya, Shimokitazawa, Kamakura (118 rows). Coordinates from the GSI geocoder by the printed Japanese address (coord_source gsi); c001 pilot (17 rows) is on Samin's machine |
| venues/venue-c010, c012, c014, c015, c016 (wave 2, part 1) | 18, 20, 17, 18, 16 | Enoshima, Ginza, Kyoto Shijo-Karasuma, Azabu-Juban/Tamachi, Kyoto Gion/Ginkaku-ji (89 rows). Same method (GSI by address). c016 Gioncoffee Nanafuku dropped: no source |
| venues/venue-c009, c011, c013, c017, c018 (wave 2, part 2) | 15, 12, 14, 20, 14 | Hida, Chichibu, Oarai, Ikebukuro/Sugamo, Hakone (75 rows). GSI by address. Dropped for no source or too vague an address: c011 Kobai-type rows (4), c013 Uotome Shoten and Hanaichi |
| venues/venue-c019 to c023, c025 to c027 (wave 2, part 3) | 16, 13, 14, 7, 2, 12, 16 | Arashiyama, Hita, Koganei, Fushimi Inari, Tottori sand dunes, Yakushima (2 rows only), Kumamoto Mifune, Nagakute Ghibli Park. c021 hotel column mostly empty; rows without a source URL were left out (c023 keeps 7 of 20, c025 2 of 20: the rest were Kagoshima city) |
| venues/venue-c024, c028 to c031 (wave 2, part 4) | 19, 8, 9, 15, 18 | Naruto, Takamori, Hokuei (Conan town), Kuki (Lucky Star), Minobu. Rows without a source URL or hours were left out. c031 (Minobu): Gemini gave addresses without the oaza name, so GSI found only 1 of 18; coordinates are empty and a person adds them. c028-01 and c024 bimbi-ya also have no coordinates |
| venues/venue-c032, c033, c035, c036, c037 (wave 2, part 5) | 18, 10, 18, 15, 16 | Numazu, Yufu/Bungo-Mori, Tokorozawa, Kusatsu, Miyajima. c033: Gemini drifted to Yufuin (Bungo-Mori area has few venues), 9 of 10 rows have no coordinates (GSI does not find Yufu addresses); c032 has 2 and c035 3 rows without coordinates; rows without a source were left out |
| venues/venue-c039 to c042 (wave 3, part 1) | 14, 17, 15, 15 | Dogo Onsen, Hakone-Yumoto, Takayama, Koenji. c042: place_id empty (Gemini left it blank); rows without source or hours left out |
| venues/venue-c038, c043 to c046 (wave 3, part 2) | 1, 8, 16, 1, 10 | Ozu, Yamada (Orikasa), Kinugawa Onsen, Okutama, Daigo. c038 and c045 keep 1 row each: Gemini gave no real source URL or no address for the rest. c045 coordinate not found by GSI |
| venues/venue-c047, c048, c050, c051 (wave 3, part 3) | 16, 18, 16, 4 | Hakodate, Hirosaki, Ikaho Onsen, Iya Valley. c051: Gemini invented anime ids for Iya, left blank; 4 rows only |

Not done yet:
- Venues: wave 1 done (c001 to c008); wave 2/3 done up to c075 except (Gemini gave only Google Maps links, no real source), c072 (4 rows only, Gemini found few sourced venues) and c034, c049, c052, c056 (Gemini drifted to Obihiro, retry) and c060 (Onomichi: Gemini gave no real sources, retried twice); c055 Oshima has no coordinates (GSI misses the island addresses) (c052 Dazaifu: Gemini gave only 1 source, retry); thin clusters: c038 Ozu (1 row), c045 Okutama (1 row), because Gemini gave no sources or addresses (its centre in clusters.csv, 34.68/135.68, is in Ikoma/Nara, not Dotonbori at 34.668/135.501: fix the centre, then ask Gemini). Next: only the retries listed; c073 has 3 rows, c074 Gero and c075 Ginzan have no coordinates (GSI misses them); c066 Kesennuma: rows 04 to 08 of Gemini output were not read (blocked), 5 of 7 rows have no coordinates (c062 Iida has no coordinates: GSI misses the addresses), biggest clusters first; rebuild inputs with `node scripts/gemini-inputs.mjs` if hotels change. Status: all 862 venue rows set to verified by Samin (2027-01-01) and imported into data/venues; index rebuilt, validation passed. Tickets (19), airport transport (19) and events (34 new) also set to verified and imported 2027-01-01.
- Venue caveats for the person who verifies: c007 `reservation_needed` was empty in the Gemini answer and was set to `no` (except Shelter: recommended); check it. `nearest_hotel_ids` is empty on c004, c005 and c008 rows (Gemini gave none; walk minutes are empty everywhere). Rows without a source or hours were dropped by the checker (c006 Sakura Tei, c008 Kohana Sushi); the c006 One Piece store row was dropped for a column shift. Some c004 and c005 rows list Google Maps pages as a source.
- Tickets D (collab cafes): no collab cafe for the 25 anime was found for Jan to Mar 2027; check again at the next monthly refresh.
- Tickets for Chibi Maruko-chan Land and Kakegawa Bird Garden: no online sale was found, so no rows.
- Coordinates for the events and for the stamp-rally spots: none yet (run through OSM/GSI like the venues).
- Method for the monthly refresh: `docs/gemini/EVENTS-MONTHLY-REFRESH-fa.md`.

- c018 caveat: the cluster centre in clusters.csv (35.230, 139.007) is about 4 km from the Motohakone addresses Gemini returned, so the `nearest_hotel_ids` distance warnings on c018 are about the centre or the hotel coordinate, not the venue coordinates (GSI by address puts the venues at Motohakone). Check the hakone-shichifukusou hotel coordinates. c013: coordinates come from GSI by address after a fix for full-width digits and the 郡 part of the address (scripts/venue-osm.mjs).

- c027 caveat: the cluster centre in clusters.csv (35.169, 136.943, Nagoya city) is about 12 km from Ghibli Park (Nagakute, 137.08, 35.17). The GSI geocoder finds the Nagakute addresses, but the checker rejects them as too far, so 12 of 16 c027 rows have empty coordinates. Fix the cluster centre (or the location record) and run venue-osm.mjs again.
