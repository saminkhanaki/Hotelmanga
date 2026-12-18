// Copies of packages/contract/constants.json and config/credit-costs.json as plain TypeScript.
// Why: Cloudflare's Pages build bundles with an older esbuild that cannot read `import ... with { type: 'json' }`.
// planner/test/constants.test.ts fails when a copy drifts from its JSON file, so edit the JSON first, then update here.
export const CONSTANTS = {
  "$comment": "Shared numbers every planner module must use (design 2.15 and 3.10). Change here, not in code.",
  "schema_version": 2,
  "min_nights_default": 10,
  "nights_range": [
    2,
    21
  ],
  "flight_date_shift_days_max": 3,
  "usable_day": {
    "from": "09:30",
    "until": "21:00"
  },
  "arrival_buffer_minutes": 150,
  "departure_buffer_minutes": 180,
  "assumed_flight_time": "12:00",
  "max_fill_ratio": 0.75,
  "max_rides_standard_day": 3,
  "max_transit_minutes_standard_day": 120,
  "max_transit_minutes_relocation_day": 300,
  "over_budget_band": 0.25,
  "hotel_change_warning": {
    "per_nights": 3,
    "more_than_changes": 1
  },
  "max_stay_styles": 3,
  "max_chat_message_chars": 500,
  "max_flight_offers_shown": 3,
  "plan_unit_credits": 100,
  "daily_credit_cap_plans": 1.5,
  "closing_note": "Prices are approximate and were fetched when this answer was written."
} as const;

export const CREDIT_COSTS = {
  "$comment": "Credit cost table for planner v2. PLACEHOLDER values (module 4-m0): 4-m3 measures real tokens and API cost and replaces them. Target: one typical 10-night plan is about 100 credits (the unit of 'one plan'); the daily balance cap is 1.5 plans = 150.",
  "status": "placeholder",
  "plan_unit": 100,
  "daily_cap": 150,
  "spend_order": "daily_first",
  "usd_per_credit": null,
  "costs": {
    "chat_turn": {
      "unit": "per_turn",
      "credits": 0.5,
      "basis": "one Haiku conversation turn"
    },
    "flight_search": {
      "unit": "per_search",
      "credits": 2,
      "basis": "one flight search (cached fares) plus ranking"
    },
    "stay_allocation": {
      "unit": "per_trip",
      "credits": 3,
      "basis": "allocating nights to stay styles and building bases"
    },
    "hotel_proposal": {
      "unit": "per_stay",
      "credits": 2,
      "basis": "one confirmation card incl. the Haiku reason line"
    },
    "hotel_alternatives": {
      "unit": "per_request",
      "credits": 1,
      "basis": "alternatives for one stay (or one 'More alternatives' press)"
    },
    "itinerary_day": {
      "unit": "per_day",
      "credits": 6,
      "basis": "Sonnet writer for one day incl. repair retry on average"
    },
    "itinerary_overhead": {
      "unit": "per_plan",
      "credits": 10,
      "basis": "validator, template fallback, closing note, saving"
    },
    "day_edit": {
      "unit": "per_day",
      "credits": 5,
      "basis": "rewrite of one affected day after a remove/replace"
    },
    "hotel_change_relayout": {
      "unit": "per_affected_day",
      "credits": 6,
      "basis": "re-layout and rewrite of every day after the changed hotel"
    },
    "date_change_relayout": {
      "unit": "per_affected_day",
      "credits": 7,
      "basis": "new flight window, re-layout and rewrite of all days"
    },
    "live_place_lookup": {
      "unit": "per_lookup",
      "credits": 0.3,
      "basis": "one live restaurant/bar/sight lookup through the source router"
    },
    "web_search": {
      "unit": "per_use",
      "credits": 4,
      "basis": "one web-search use by the plan writer after the traveller agreed (PLACEHOLDER until real cost is measured)"
    }
  },
  "heavy_operations": [
    "hotel_change_relayout",
    "date_change_relayout"
  ],
  "confirm_above_credits": 20
} as const;
