#!/usr/bin/env node
// Builds packages/contract/schemas/contract.schema.json from a compact definition (the JSON Schema twin of
// packages/contract/src/types.ts). No dependencies (Node 18+).
// Usage: node scripts/build-contract-schemas.mjs [--write|--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'packages/contract/schemas/contract.schema.json');

// ---- tiny DSL ----------------------------------------------------------------------------------------------
const OPT = Symbol('optional');
const opt = (s) => ({ ...s, [OPT]: true });
const ref = (n) => ({ $ref: `#/$defs/${n}` });
const str = (extra = {}) => ({ type: 'string', ...extra });
const text = (max, min = 0) => ({ type: 'string', ...(min ? { minLength: min } : {}), maxLength: max });
const int = (min, max) => ({ type: 'integer', ...(min !== undefined ? { minimum: min } : {}), ...(max !== undefined ? { maximum: max } : {}) });
const num = (min, max) => ({ type: 'number', ...(min !== undefined ? { minimum: min } : {}), ...(max !== undefined ? { maximum: max } : {}) });
const bool = () => ({ type: 'boolean' });
const en = (...v) => ({ enum: v });
const nullable = (s) => (s.$ref ? { oneOf: [s, { type: 'null' }] } : s.enum ? { enum: [...s.enum, null] } : { ...s, type: [].concat(s.type, 'null') });
const arr = (items, o = {}) => ({ type: 'array', items, ...o });
const obj = (props) => {
  const required = Object.entries(props).filter(([, v]) => !v[OPT]).map(([k]) => k);
  const properties = Object.fromEntries(Object.entries(props).map(([k, v]) => { const { [OPT]: _o, ...rest } = v; void _o; return [k, rest]; }));
  return { type: 'object', additionalProperties: false, required, properties };
};
const rec = (valueSchema) => ({ type: 'object', additionalProperties: valueSchema });

const ID = str({ pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' });
const DATE = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const LDT = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$' });
const CLOCK = str({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' });
const INSTANT = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$' });
const IATA = str({ pattern: '^[A-Z]{3}$' });
const CLUSTER = str({ pattern: '^c\\d{3}$' });
const noUrl = (max) => ({ type: 'string', maxLength: max, not: { pattern: '[Hh][Tt][Tt][Pp][Ss]?:|[Ww][Ww][Ww]\\.' } });

const STYLE = en('manga-sleepover', 'otaku-districts', 'capsule-cyberpunk', 'character-themed', 'ryokan', 'general');
const SCOPE = en('stay', 'stay_flights', 'stay_flights_transport', 'everything');
const RANKING = en('cheapest', 'fastest', 'balanced');
const SEVERITY = en('info', 'warn');
const OPS = ['chat_turn', 'flight_search', 'stay_allocation', 'hotel_proposal', 'hotel_alternatives', 'itinerary_day', 'itinerary_overhead', 'day_edit', 'hotel_change_relayout', 'date_change_relayout', 'live_place_lookup', 'web_search'];
const SOURCE = en('bank', 'api', 'web');
const WARNINGS = ['ASSUMED_FLIGHT_TIME', 'SHORT_STAY', 'MANY_HOTEL_CHANGES', 'CAPSULE_WITH_CHILDREN_BLOCKED', 'CAPSULE_CHILDREN_UNKNOWN', 'PET_POLICY_UNKNOWN', 'NO_HOME_HOTEL', 'CAR_OR_TAXI_NEEDED', 'SHORT_DAY', 'LEFT_OUT_AREA', 'ESTIMATE_ONLY', 'SLIGHTLY_OVER_BUDGET', 'NIGHTS_UNFILLED', 'EVENT_DAY_REPLACED_PLACES', 'NO_HOTEL_UNDER_CAP', 'NEIGHBOUR_CLUSTER_HOTEL', 'MOVE_ONE_NIGHT_SUGGESTED'];

const defs = {
  Id: ID, ClusterId: CLUSTER, IsoDate: DATE, LocalDateTime: LDT, ClockTime: CLOCK, IsoInstant: INSTANT, Iata: IATA,
  Money: obj({ amount: num(0), currency: en('JPY', 'USD', 'EUR', 'GBP'), approx: bool() }),
  Warning: obj({
    code: en(...WARNINGS), severity: SEVERITY, day: opt(int(1)), stay_id: opt(ref('Id')),
    params: opt(rec({ type: ['string', 'number', 'boolean'] })),
  }),
  ResolvedLink: obj({ label: text(120, 1), url: str({ pattern: '^https://\\S+$' }), partner: text(40, 1), sponsored: bool() }),
  BookRef: obj({
    ref_id: text(60, 1), kind: en('hotel', 'tour', 'car', 'flight', 'ticket', 'shuttle', 'festival', 'map', 'area_search'),
    target_id: nullable(ID), params: opt(rec({ type: ['string', 'number', 'boolean'] })),
  }),
  LinkMap: rec(arr(ref('ResolvedLink'))),

  // ---- brief
  Origin: obj({ kind: en('airport', 'city'), value: text(80, 1) }),
  DateIntent: obj({ start_date: nullable(DATE), end_date: nullable(DATE), month: nullable(str({ pattern: '^\\d{4}-(0[1-9]|1[0-2])$' })), nights: nullable(int(2, 21)) }),
  Travellers: obj({ men: int(0, 12), women: int(0, 12), child_ages: arr(int(0, 17), { maxItems: 8 }), pet: bool() }),
  TotalBudget: obj({ amount_jpy: int(1), scope: SCOPE }),
  StayHint: obj({ category: STYLE, nights: int(1, 21) }),
  Brief: obj({
    schema_version: { const: 2 },
    anime_ids: arr(ID, { uniqueItems: true, maxItems: 8 }),
    culture_mix: en('anime_only', 'mostly_anime', 'equal'),
    origin: nullable(ref('Origin')),
    travellers: ref('Travellers'),
    flight_mode: en('search', 'own_tickets', 'one_way', 'in_japan'),
    cabins: arr(en('economy', 'premium_economy', 'business', 'first'), { uniqueItems: true, minItems: 1 }),
    flight_ranking: RANKING,
    dates: ref('DateIntent'),
    nightly_cap_jpy: nullable(int(1)),
    total_budget: nullable(ref('TotalBudget')),
    stay_styles: arr(STYLE, { uniqueItems: true, maxItems: 3 }),
    stay_free_text: nullable(text(500)),
    stay_hints: arr(ref('StayHint'), { maxItems: 3 }),
    hotel_mode: nullable(en('planner', 'manual')),
    pace: en('relaxed', 'balanced', 'packed'),
    transport: en('rail_metro', 'car', 'mix'),
    side_interests: arr(text(40, 1), { uniqueItems: true, maxItems: 10 }),
    first_trip: bool(),
    seed: nullable(obj({ anime_id: opt(ID), cluster_id: opt(CLUSTER) })),
    locale: str({ pattern: '^[a-z]{2}(-[A-Za-z0-9]+)?$' }),
  }),

  // ---- flights
  FlightLeg: obj({
    from: IATA, to: IATA, depart_local: LDT, arrive_local: LDT, assumed_time: bool(),
    duration_min: nullable(int(1)), stops: nullable(int(0, 5)), carrier: nullable(text(60, 1)),
  }),
  FlightOffer: obj({
    offer_id: text(80, 1), outbound: ref('FlightLeg'), inbound: ref('FlightLeg'), price: ref('Money'),
    price_kind: en('cached_approx', 'live'), rank_tags: arr(RANKING, { uniqueItems: true }),
    total_minutes: nullable(int(1)), nights: int(0, 60), provider_ref: text(200, 1),
  }),
  LockedWindow: obj({
    arrive_at: LDT, depart_at: LDT, arrival_airport: IATA, departure_airport: IATA, nights: int(1, 60),
    day1_mode: en('normal', 'late_start', 'evening_only'), last_day_mode: en('normal', 'early_end', 'transfer_morning'),
    assumed_time: bool(), short_stay: bool(),
  }),
  FlightChoice: obj({ offer: nullable(ref('FlightOffer')), locked: ref('LockedWindow'), chosen_at: INSTANT }),
  FlightSearchRequest: obj({
    brief: ref('Brief'), action: en('search', 'next', 'choose'), rejected_offer_ids: arr(text(80, 1)),
    shift_days_tried: int(0, 3), airports_tried: arr(IATA, { uniqueItems: true }), offer_id: nullable(text(80, 1)),
    typed_window: nullable(obj({ arrive_at: nullable(LDT), depart_at: nullable(LDT), arrival_airport: nullable(IATA), departure_airport: nullable(IATA) })),
  }),
  FlightSearchResult: obj({
    offers: arr(ref('FlightOffer'), { maxItems: 3 }),
    no_result_reason: nullable(en('none_found', 'no_cabin', 'provider_error')),
    shift_days_tried: int(0, 3), airports_tried: arr(IATA, { uniqueItems: true }), exhausted: bool(),
    warnings: arr(ref('Warning')), choice: nullable(ref('FlightChoice')), links: ref('LinkMap'),
  }),

  // ---- budget
  BudgetLine: obj({
    key: en('total', 'flights', 'local_transport', 'food', 'stay', 'remainder', 'per_night'), label: text(80, 1),
    kind: en('budget', 'deduction', 'remainder', 'not_deducted'), amount_jpy: num(), approx: bool(),
  }),
  BudgetScopeInput: obj({
    total_jpy: int(1), scope: SCOPE, nights: int(1, 60), flights_jpy: nullable(int(0)), local_transport_jpy: nullable(int(0)),
    food_jpy: nullable(int(0)), nightly_cap_jpy: nullable(int(1)),
  }),
  BudgetScopeResult: obj({
    scope: SCOPE, nights: int(1, 60), lines: arr(ref('BudgetLine'), { minItems: 2 }), remainder_jpy: num(), per_night_jpy: num(),
    cap_exceeds_remainder: bool(),
  }),

  // ---- stays and hotels
  Base: obj({ base_id: ID, city_key: text(80, 1), nights: int(1, 21), check_in: DATE, check_out: DATE, cluster_ids: arr(CLUSTER, { minItems: 1, uniqueItems: true }) }),
  Stay: obj({
    stay_id: ID, base_id: ID, category: STYLE, nights: int(1, 21), check_in: DATE, check_out: DATE,
    status: en('planned', 'proposed', 'confirmed'), hotel_id: nullable(ID),
  }),
  StayPlan: obj({ stays: arr(ref('Stay'), { minItems: 1 }), hotel_changes: int(0), warnings: arr(ref('Warning')) }),
  HotelChoice: obj({
    stay_id: ID, hotel_id: nullable(ID), mode: en('planner', 'manual'), total_price: nullable(ref('Money')), nightly_price: nullable(ref('Money')),
    price_kind: en('live', 'estimate', 'band', 'unknown'), fit: en('ok', 'slightly_over', 'hidden'), reason: noUrl(200),
    book_ref: ref('BookRef'), seen_hotel_ids: arr(ID, { uniqueItems: true }), exhausted: bool(), warnings: arr(ref('Warning')),
  }),

  // ---- skeleton and day plan
  TransferItem: obj({
    kind: { const: 'transfer' }, mode: en('walk_transit', 'car_taxi', 'rail', 'flight'), from: text(20, 1), to: text(20, 1),
    approx_min: int(0, 600), distance_km: nullable(num(0)),
  }),
  PlaceItem: obj({ kind: { const: 'place' }, place_id: ID, cluster_id: CLUSTER, minutes: int(5, 600) }),
  EventItem: obj({ kind: { const: 'event' }, event_id: ID, minutes: int(5, 600) }),
  DayItem: { oneOf: [ref('TransferItem'), ref('PlaceItem'), ref('EventItem')] },
  SkeletonDay: obj({
    day: int(1, 61), date: DATE, base_id: ID, kind: en('arrival', 'standard', 'relocation', 'departure'),
    usable_from: CLOCK, usable_until: CLOCK, usable_minutes: int(0, 1440), fill_minutes: int(0, 1440), fill_ratio: num(0, 0.75),
    rides: int(0, 6), transit_minutes: int(0, 600), cluster_ids: arr(CLUSTER, { uniqueItems: true }), items: arr(ref('DayItem')),
  }),
  Leg: obj({ from_base: ID, to_base: ID, mode: en('rail', 'local_transit', 'car', 'flight'), approx_hours: num(0, 24), source: en('travel-matrix', 'estimate') }),
  Skeleton: obj({
    schema_version: { const: 2 }, trip_id: text(40, 4), version: int(1), created: DATE, variant: en('A', 'B', 'C'),
    window: ref('LockedWindow'), bases: arr(ref('Base'), { minItems: 1 }), days: arr(ref('SkeletonDay'), { minItems: 2 }),
    legs: arr(ref('Leg')), warnings: arr(ref('Warning')),
  }),
  Suggestion: obj({
    kind: en('visit', 'shop', 'restaurant', 'cafe', 'bar', 'onsen', 'event'), source: SOURCE, ref_id: text(120, 1), name: text(120, 1),
    why: noUrl(160), approx_minutes: nullable(int(5, 600)), price_note: nullable(text(80, 1)),
    label: en('verified', 'suggestion_not_verified'), book_ref: nullable(ref('BookRef')),
  }),
  WriterFact: obj({
    source: SOURCE, ref_id: text(120, 1), kind: en('visit', 'shop', 'restaurant', 'cafe', 'bar', 'onsen', 'event'), name: text(120, 1),
    detail: noUrl(300), price_note: nullable(text(80, 1)), walk_min_from_hotel: nullable(int(0, 600)), book_ref: nullable(ref('BookRef')),
  }),
  ArrivalBlock: obj({
    airport: IATA, transfer_route_id: nullable(ID), transfer_ref: nullable(ref('BookRef')), check_in_note: noUrl(200),
    dinner: arr(ref('Suggestion'), { maxItems: 5 }), bar: nullable(ref('Suggestion')),
  }),
  StayLine: obj({ mode: en('stay', 'check_in', 'change', 'check_out'), hotel_id: nullable(ID), from_hotel_id: nullable(ID) }),
  DayPlan: (() => {
    const base = defsSkeletonDay();
    return {
      ...base,
      required: [...base.required, 'stay_line', 'theme', 'summary', 'arrival_block', 'suggestions', 'sources_used'],
      properties: {
        ...base.properties,
        stay_line: ref('StayLine'), theme: noUrl(80), summary: noUrl(300), arrival_block: nullable(ref('ArrivalBlock')),
        suggestions: arr(ref('Suggestion'), { maxItems: 12 }), sources_used: arr(SOURCE),
      },
    };
  })(),
  Trip: obj({
    schema_version: { const: 2 }, trip_id: text(40, 4), version: int(1), status: en('layout', 'hotels_pending', 'hotels_confirmed', 'written'),
    created: DATE, updated: DATE, brief: ref('Brief'), flight: nullable(ref('FlightChoice')), budget: nullable(ref('BudgetScopeResult')),
    stay_plan: nullable(ref('StayPlan')), hotel_choices: arr(ref('HotelChoice')), skeleton: nullable(ref('Skeleton')),
    days: arr(ref('DayPlan')), warnings: arr(ref('Warning')), closing_note: nullable(text(400)),
  }),

  // ---- edits
  EditRequest: obj({
    trip_id: text(40, 4), base_version: int(1), kind: en('remove_item', 'replace_item', 'add_item', 'rewrite_day', 'change_hotel', 'change_dates', 'other'),
    day: nullable(int(1, 61)), target_ref_id: nullable(text(120, 1)), text: text(500), stay_id: nullable(ID),
    new_dates: nullable(obj({ start_date: DATE, end_date: DATE })),
  }),

  // ---- credits
  CreditOp: en(...OPS),
  CreditEstimate: obj({
    op: en(...OPS, 'composite'), credits: num(0), placeholder: bool(),
    lines: arr(obj({ op: en(...OPS), units: num(0), credits: num(0) })), affordable: bool(), from_daily: num(0), from_packs: num(0),
  }),
  Edit: obj({
    edit_id: text(40, 4), trip_id: text(40, 4), from_version: int(1), to_version: nullable(int(1)), request: ref('EditRequest'),
    scope: en('one_day', 'relayout'), affected_days: arr(int(1, 61), { uniqueItems: true }), estimate: ref('CreditEstimate'),
    needs_confirmation: bool(), status: en('proposed', 'applied', 'rejected', 'failed', 'undone'), credits_charged: num(0),
    created_at: INSTANT, applied_at: nullable(INSTANT),
  }),
  LedgerEntry: obj({
    entry_id: text(40, 4), at: INSTANT, kind: en('refill', 'charge', 'pack_purchase', 'refund', 'adjust'), op: nullable(en(...OPS)),
    units: nullable(num(0)), amount: num(), from_daily: num(0), from_packs: num(0), balance_daily_after: num(0), balance_packs_after: num(0),
    trip_id: nullable(text(40, 4)), edit_id: nullable(text(40, 4)),
  }),
  CreditLedger: obj({
    account_id: text(60, 4), account_kind: en('member', 'guest'), plan_unit: num(1), daily_cap: num(1), balance_daily: num(0), balance_packs: num(0),
    last_refill_date: DATE, spend_order: en('daily_first', 'packs_first'), entries: arr(ref('LedgerEntry')), updated_at: INSTANT,
  }),
  ApiError: obj({
    error: obj({
      code: en(...JSON.parse(fs.readFileSync(path.join(root, 'packages/contract/error-codes.json'), 'utf8')).codes.map((c) => c.code)),
      message: text(300, 1), details: opt(rec({})), retry_after_s: opt(int(0)),
    }),
  }),
};

// SkeletonDay is needed while defining DayPlan; build it once.
function defsSkeletonDay() {
  return obj({
    day: int(1, 61), date: DATE, base_id: ID, kind: en('arrival', 'standard', 'relocation', 'departure'),
    usable_from: CLOCK, usable_until: CLOCK, usable_minutes: int(0, 1440), fill_minutes: int(0, 1440), fill_ratio: num(0, 0.75),
    rides: int(0, 6), transit_minutes: int(0, 600), cluster_ids: arr(CLUSTER, { uniqueItems: true }), items: arr(ref('DayItem')),
  });
}

const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://hotelmanga.com/schemas/planner-contract-v2.json',
  title: 'HotelManga planner contract v2',
  description: 'Generated by scripts/build-contract-schemas.mjs. Use "#/$defs/<Name>" for one object, e.g. #/$defs/Brief.',
  $defs: defs,
};
const out = JSON.stringify(schema, null, 2) + '\n';

if (process.argv.includes('--write')) {
  fs.writeFileSync(OUT, out);
  console.log(`wrote ${path.relative(root, OUT)} (${Object.keys(defs).length} definitions)`);
} else if (process.argv.includes('--check')) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== out) { console.error('contract.schema.json is out of date: run node scripts/build-contract-schemas.mjs --write'); process.exit(1); }
  console.log('contract.schema.json is up to date');
} else {
  process.stdout.write(out);
}
