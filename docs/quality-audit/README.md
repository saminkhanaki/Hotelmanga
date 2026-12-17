# quality_class photo audit

`quality_class` (`budget`, `mid`, `prime`, `luxury`) says how good the property itself is: quality and facilities, **not** price or stars. It replaces the removed `price_band`. **No value exists yet.** Every hotel has it empty, the planner works with it empty, and nothing here fills it in: the values must come from a photo audit (DeepSeek or a human).

## Files

| File | What |
|---|---|
| `quality-audit-input.csv` | the 1047 planner-eligible hotels: `hotel_id, name_en, name_jp, prefecture, city, agoda_url, agoda_hotel_id, maps_search_url, official_or_other_url, photo_url_1..5, guest_score, guest_reviews, categories` |
| `batches/batch-01.csv … batch-42.csv` | the same rows in batches of 25, one per chat |
| `deepseek-photo-audit-prompt.md` | the ready-to-paste prompt and the class definitions |
| `scripts/build-quality-audit-input.mjs` | rebuilds the input from `data/hotels` (`--only-missing` to list only hotels still without a class) |
| `scripts/import-quality-audit.mjs` | validates a result CSV and merges it into `data/hotels/*.json` |

Photo links: the hotel records hold no photo URLs today, so `photo_url_1..5` are empty and the auditor opens `agoda_url` (7 hotels have no Agoda link; they have `maps_search_url` instead). Fill `photo_url_*` in the input if you collect links.

## Output format (what the auditor returns)

```
hotel_id,quality_class,confidence,photos_seen,reason
9h-nine-hours-suidobashi,budget,high,6,"capsule pods and shared bathroom"
some-other-hotel,unknown,low,0,
```

`quality_class` is `budget|mid|prime|luxury|unknown`; `confidence` is `high|medium|low`; `photos_seen` is a whole number; `reason` is one line.

## Import

```
node scripts/import-quality-audit.mjs result.csv                 # dry run: checks everything, writes nothing
node scripts/import-quality-audit.mjs result.csv --write         # merges into data/hotels/*.json
node scripts/build-index.mjs --write && node scripts/validate-data.mjs
```

Rules enforced: id must be a planner-eligible hotel; class must be one of the four or `unknown`/empty (unknown writes nothing, the field stays absent, never null); `photos_seen` ≥ 1 and a `reason` for every class; no duplicate ids; low-confidence rows are held back unless `--accept-low`; an existing different value is kept unless `--overwrite`; the merged record must pass the hotel schema; one ERROR row blocks `--write` for the whole file. Options: `--source human` for a manual review (then `confidence` and `photos_seen` are not required), `--report file.md`.

The merge writes `quality_class`, `quality_class_note` (the reason) and `quality_class_source` (`photo-audit` or `human`). Only `quality_class` goes into `data/index.json` for the planner.

For a manual review in a sheet, the existing `hotel-fields` import also accepts `quality_class` and `quality_class_note` columns (`node scripts/import-bank.mjs hotel-fields sheet.csv`).

`node scripts/test-quality-audit.mjs` tests all of this (CI runs it).
