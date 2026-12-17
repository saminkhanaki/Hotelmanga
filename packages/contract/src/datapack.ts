// Data pack (Part 4-m16): everything the plan writer (Haiku) may use, nothing else.
// The code builds it from the data bank, live prices and the travel matrix. It holds NO URLs: links are built by the
// server from the `slot` ids (4-m19). Every item has an `id`; the writer refers to items by id only.
import type { Id } from './types';

export interface PackNotes { not_peer_reviewed?: boolean }

export interface PackHotel extends PackNotes {
  id: Id; name: string; style: string; cluster_id: Id | null;
  /** live price per night (JPY) from the API; hotels without one are never in the pack */
  nightly_jpy: number; over_cap_pct: number; score: number; guest_score: number | null; quality_class: string | null;
  slot: string; // 'hotel:<id>'
}
export interface PackPlace extends PackNotes {
  /** true for a place found by the web-search tool after the traveller agreed (4-m20): always labelled "Based on web search" */
  based_on_web_search?: boolean;
  id: Id; name: string; cluster_id: Id; place_type: string; visit_minutes: number; anime_ids: Id[]; confidence: string;
  /** short text from the bank; may mention buses or boats */
  how_to_get_there: string | null;
  /** true when reaching it needs a local bus, ferry, boat or car/taxi (so a rail-only rule needs a warning, never a silent drop) */
  needs_bus_ferry_or_car: boolean;
}
export interface PackEvent extends PackNotes {
  id: Id; name: string; kind: string; anime_ids: Id[]; city: string; prefecture: string; venue: string | null;
  start: string; end: string;
  /** the part of the event that falls inside the trip */
  first_day_in_trip: string; last_day_in_trip: string;
  ticket_slot: string | null; // 'ticket:<id>' when the bank has a ticket record for it
}
export interface PackVenue extends PackNotes {
  id: Id; name: string; kind: string; cluster_id: Id; hours_note: string | null; closed_days: string[]; reservation_needed: boolean | null;
  price_band: string | null; why_pick: string | null;
}
export interface PackRegion {
  id: string; hub: Id; hub_name: string; cluster_ids: Id[]; score: number;
  /** rough minutes from the arrival airport; source says if it is from the matrix or an estimate */
  from_arrival_airport: { approx_minutes: number; source: 'travel-matrix' | 'estimate' };
  places: PackPlace[];
  /** best hotels for each stay style the user chose, with live prices */
  hotels: Record<string, PackHotel[]>;
  venues: PackVenue[];
}
export interface PackLeg { from_region: string; to_region: string; mode: 'rail'; approx_minutes: number; source: 'travel-matrix' | 'estimate' }
export interface PackCalendarDay { date: string; kind: 'holiday' | 'peak'; name: string }
export interface PackLinkSlot { slot: string; for_id: Id; kind: 'hotel' | 'ticket' | 'transfer'; label: string }

export type PackMissing = 'live_hotel_prices' | 'venues' | 'tickets' | 'airport_transfers' | 'events';

export interface DataPack {
  schema: 'datapack/1';
  trip: {
    arrive_at: string; depart_at: string; arrival_airport: string; departure_airport: string; nights: number;
    /** usable minutes on day 1 and the last day after the landing / departure buffers */
    day1_usable_minutes: number; last_day_usable_minutes: number;
    day1_mode: string; last_day_mode: string;
  };
  preferences: {
    anime_ids: Id[]; culture_mix: string; pace: string; transport: string; nightly_cap_jpy: number | null; stay_styles: string[];
    travellers: { adults: number; children: number; pet: boolean }; side_interests: string[]; first_trip: boolean;
  };
  rules: { max_fill_ratio: number; max_bases: number; min_nights_per_base: number; max_rail_leg_minutes: number; max_rides_standard_day: number; max_transit_minutes_standard_day: number; hotel_change_warning: string };
  regions: PackRegion[];
  legs: PackLeg[];
  events: PackEvent[];
  calendar: PackCalendarDay[];
  link_slots: PackLinkSlot[];
  /** bank parts that are empty for this trip: the writer must say so, never fill from memory */
  missing: PackMissing[];
  /** ids of items that come from unverified rows: shown as "Not peer reviewed" */
  not_peer_reviewed: Id[];
}
