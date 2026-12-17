# Data pack token-size report (4-m16)

Shortlist limits: {"regions":5,"places_per_region":12,"hotels_per_style":4,"venues_per_region":6,"events":8}. Tokens are estimated as JSON characters / 4 (English and ids); a real tokenizer count will differ by roughly 10-20%.

| Trip | Regions | Places | Hotels | Events | Characters | ~Tokens |
| --- | --- | --- | --- | --- | --- | --- |
| Reference: Love Live Sunshine, 14 nights, Feb 2027 | 5 | 48 | 29 | 1 | 27828 | 6957 |
| Two adults, Death Note + Suzume, 10 nights, Apr 2027 | 5 | 19 | 16 | 0 | 15419 | 3855 |
| Family with children, 10 nights, Apr 2027 | 6 | 46 | 40 | 1 | 31387 | 7847 |

No-venue, no-ticket and no-transfer tables are empty today (4-m21), so those parts add nothing yet; when filled, venues add up to 6 per region.
