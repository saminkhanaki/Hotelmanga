// All hotel-scoring numbers live here and nowhere else (Part 4-m15, agreed 2026-12-16).
// Total score = 40% base + 60% relative. Edit this file to retune; tests read these values, not copies.

/** Share of the total score. Must add up to 1. */
export const TOTAL_SPLIT = { base: 0.4, relative: 0.6 } as const;

/** Relative score parts, out of 100 before renormalising. */
export const RELATIVE_WEIGHTS = { price: 23, value: 22, anime: 25, style: 20, needs: 10 } as const;
export type RelativePart = keyof typeof RELATIVE_WEIGHTS;

/** Style fit points (out of 100). A style the user did not ask for is excluded, not scored. */
export const STYLE_POINTS = { confirmed: 100, category_only: 70 } as const;

/** Anime relevance of one hotel for one anime: 10 if the hotel is itself a filming/inspiration spot, else 0..9 extra points. */
export const ANIME_DIRECT = 10;
export const ANIME_EXTRA_MAX = 9;

/** Price: full score up to the cap, falling linearly to 0 at cap x (1 + OVER_CAP_MAX). Cheaper never scores higher. */
export const OVER_CAP_MAX = 0.25;
/** Above this share over the cap the warning is stronger (open question 3.5, decided in 4-m15: 0-20% info, 20-25% warn). */
export const OVER_CAP_STRONG = 0.2;

/** Base score is stored out of 100 (schema allows up to 110 with the bonus); it is clamped here. */
export const BASE_SCORE_MAX = 100;

/** Quality index for the value part. quality_class gives points; guest rating and base score are averaged in. */
export const QUALITY_CLASS_POINTS = { budget: 40, mid: 60, prime: 80, luxury: 100 } as const;

/** Needs part: points that add up to 10, then scaled to 100. */
export const NEEDS_POINTS = { breakfast: 3, station_close: 3, station_mid: 2, luggage: 2, guest_fit: 2 } as const;
export const STATION_CLOSE_MIN = 5;
export const STATION_MID_MIN = 10;

/** Neighbour-cluster fallback: clusters whose centre is within this many km of a base cluster, at most this many. */
export const NEIGHBOUR_MAX_KM = 25;
export const NEIGHBOUR_MAX_CLUSTERS = 4;
