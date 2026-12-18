// The plan the Haiku writer returns (Part 4-m17) and what the inspector finds in it (Part 4-m18).
// Plans refer to the data pack by id only; they hold no URLs.
import type { Id } from './types';

export interface PlanPart {
  text: string; place_ids: Id[]; venue_ids: Id[]; event_ids: Id[]; link_slots: string[];
  travel_leg?: { from_region: string; to_region: string };
}
export interface PlanDay { day: number; date: string; region_id: string; theme: string; morning: PlanPart; afternoon: PlanPart; evening: PlanPart }
export interface PlanBase { region_id: string; nights: number; style: string; hotel_id: Id | null; focus: string }
export interface PlanNote { topic: 'budget_hotel' | 'anime_share' | 'transport' | 'events_holidays' | 'assumption'; text: string; suggestion?: string }
export interface PlanV1 {
  schema: 'plan/1'; overview: string; notes: PlanNote[]; bases: PlanBase[]; days: PlanDay[];
  getting_around: { from_region: string; to_region: string; note: string }[];
  booking_checklist: { slot: string; text: string }[];
  anime_share_percent: number | null;
}

export type InspectionTopic = 'budget_hotel' | 'anime_share' | 'transport' | 'events_holidays' | 'assumption';
/** What the inspector sends back to the writer. `numbers` holds the real figures (example: fill 83, cap 75). */
export interface InspectionError { code: string; day?: number; night?: number; scope: 'day' | 'bases' | 'plan'; detail: string; numbers: Record<string, number | string> }
/** Something the traveller should hear, not a fault the writer can fix. */
export interface InspectionWarning { code: string; topic: InspectionTopic; day?: number; numbers: Record<string, number | string>; text: string; suggestion: string }
