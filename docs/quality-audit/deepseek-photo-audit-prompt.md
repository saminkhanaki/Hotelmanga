# DeepSeek photo-audit prompt: `quality_class`

Use one batch file from `batches/` (25 hotels) per chat. Paste the prompt below (everything inside the fence), then paste or attach the batch CSV. Save the reply as CSV and import it with `scripts/import-quality-audit.mjs` (see `README.md`).

The four class definitions below are the working definitions from the plan-building architecture (quality and facilities, **not** price or stars). The exact wording is still an open point for Samin: if it changes, edit the definitions here only and nothing else changes.

```
You are auditing hotels in Japan for a travel-planning site. For each hotel in the CSV I give you, look at its PHOTOS (open agoda_url and view the photo gallery; use photo_url_1..5 if they are filled; the maps_search_url or official_or_other_url may help to find more photos) and assign ONE quality_class.

quality_class measures the QUALITY and FACILITIES of the property as seen in the photos. It is NOT about price, NOT about star ratings, NOT about guest score, NOT about location. Ignore the price and the stars even if the page shows them.

The four classes:
- budget: basic and functional. Capsule pods, hostels and dorms, very simple or dated business rooms, tiny rooms, shared bath/toilet, little or no common space, minimal furnishing.
- mid: clean, modern, standard. Typical business/city hotel, comfortable guesthouse or simple ryokan, private bath, ordinary design and finishes, few extra facilities (small lobby, breakfast room, laundry).
- prime: clearly above standard. Design-led or upscale finishes, spacious rooms, good bedding and furniture, and notable facilities such as a proper restaurant or lounge, large public bath/onsen, spa, garden, strong views, or a well-kept traditional ryokan with meals and fine rooms.
- luxury: top tier. Premium materials throughout, large rooms or suites, high-end dining, spa or private onsen, resort or top-level ryokan, internationally recognisable luxury standard.

Hard rules:
1. Decide only from photos you actually opened and looked at. Never decide from the hotel name, brand, location, price, stars or what you remember about the hotel.
2. If you cannot open the page, cannot see photos, or the photos are too few or too unclear to judge, answer unknown for that hotel. unknown is a correct, useful answer. A wrong guess is worse than unknown.
3. If two classes seem possible, pick the lower one and set confidence to low.
4. Do not change, add or drop any hotel. Return exactly one row per input hotel, in the same order, using the exact hotel_id.
5. photos_seen is the number of photos you really viewed for that hotel (a whole number; 0 means you must answer unknown).
6. reason is ONE short English line (max 200 characters) naming what you SAW (for example "pod beds and shared bathroom; no lobby seating"). No marketing words, no price, no stars.

Output: ONLY a CSV, no text before or after, no code fence. Exactly these columns in this order, with a header row, and double quotes around the reason:
hotel_id,quality_class,confidence,photos_seen,reason

quality_class: budget | mid | prime | luxury | unknown
confidence: high | medium | low   (for unknown use low)

Example:
hotel_id,quality_class,confidence,photos_seen,reason
example-capsule-hotel,budget,high,6,"capsule pods and shared bathroom; very small common area"
example-unclear-hotel,unknown,low,1,"only one exterior photo available"
```

## Notes for the person running it

- DeepSeek often cannot open links or look at images by itself. If it answers `unknown` for everything with `photos_seen` 0, that is the correct answer: either give it a model/tool that can browse and view images, attach the photos, or do the batch by hand (import with `--source human`, which only needs `hotel_id, quality_class, reason`).
- Do the first batch alone and read the result before running the other 41. Spot-check a few `reason` lines against the real photos.
- Never fill gaps yourself with a "reasonable" class. A hotel left `unknown` is simply not scored on quality (the planner works without it).
