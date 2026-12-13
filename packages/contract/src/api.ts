import type {
  Brief, BudgetScopeInput, BudgetScopeResult, CreditEstimate, CreditLedger, CreditOp, Edit, EditRequest,
  FlightChoice, FlightSearchRequest, FlightSearchResult, HotelChoice, Id, LinkMap, Skeleton, StayPlan, Trip, Warning,
} from './types';

/** Conversation steps of the v2 flow (design 2.15). The client may go back to any earlier step. */
export type Step =
  | 'anime' | 'origin' | 'travellers' | 'flight' | 'events' | 'budget'
  | 'stay_style' | 'hotel_mode' | 'hotels' | 'plan' | 'edit' | 'done';

// POST /api/chat  (Server-Sent Events)
export interface ChatRequest {
  session_id: string;
  trip_id: string | null;
  step: Step;
  /** max 500 chars */
  message: string;
  brief: Brief | null;
}
/** SSE `data:` payloads, event names: token | result | error. */
export interface ChatTokenEvent { text: string }
export interface ChatResultEvent {
  reply: string;
  /** partial Brief; the client merges it */
  brief_patch: Partial<Brief>;
  next_step: Step;
  /** set when free text contains an edit request for an existing trip */
  edit_request: EditRequest | null;
  credits_charged: number;
  warnings: Warning[];
}

// POST /api/flights: FlightSearchRequest -> FlightSearchResult (see types.ts)
export type { FlightSearchRequest, FlightSearchResult };

// POST /api/budget/scope: BudgetScopeInput -> BudgetScopeResult
export type { BudgetScopeInput, BudgetScopeResult };

// POST /api/stays
export interface StaysRequest {
  /** null on the first call: the server creates the trip and returns its id */
  trip_id: string | null;
  brief: Brief;
  flight: FlightChoice;
  /** sketch variant picked by the user, default 'B' */
  variant: 'A' | 'B' | 'C';
}
export interface StaysResponse {
  trip_id: string;
  version: number;
  stay_plan: StayPlan;
  skeleton: Skeleton;
  estimate: CreditEstimate;
}

// POST /api/hotels/propose  (planner mode: one card per stay, no alternatives shown)
export interface HotelsProposeRequest {
  trip_id: string;
  /** null = every stay that is not confirmed yet */
  stay_id: Id | null;
}
export interface HotelsProposeResponse {
  proposals: HotelChoice[];
  links: LinkMap;
}

// POST /api/hotels/alternatives
export interface HotelsAlternativesRequest {
  trip_id: string;
  stay_id: Id;
  /** planner_reject: user dislikes the proposed hotel, return every other valid hotel.
   *  manual_next: return the next hotel; when none is left, return the first again with exhausted = true. */
  mode: 'planner_reject' | 'manual_next';
  seen_hotel_ids: Id[];
}
export interface HotelsAlternativesResponse {
  /** planner_reject: all alternatives (never states a count). manual_next: exactly one. */
  alternatives: HotelChoice[];
  links: LinkMap;
}

// POST /api/hotels/confirm
export interface HotelsConfirmRequest { trip_id: string; stay_id: Id; hotel_id: Id | null }
export interface HotelsConfirmResponse { stay_plan: StayPlan; all_confirmed: boolean; version: number }

// POST /api/plan  (409 STAYS_NOT_CONFIRMED until every stay is confirmed)
export interface PlanRequest {
  trip_id: string;
  /** must equal the estimate shown to the user; otherwise CONFIRMATION_REQUIRED */
  accepted_credits: number | null;
}
export interface TripView { trip: Trip; links: LinkMap; credits: CreditsSummary }

// POST /api/plan/edit  (two-step for heavy changes)
export interface PlanEditRequest {
  request: EditRequest;
  /** null on the first call; the edit_id of the proposed edit when confirming */
  confirm_edit_id: string | null;
}
export interface PlanEditResponse {
  edit: Edit;
  /** present only when the edit was applied (one-day edits apply at once; re-layouts after confirmation) */
  trip_view: TripView | null;
}

// GET /api/credits, POST /api/credits/estimate
export interface CreditsSummary {
  balance_daily: number;
  balance_packs: number;
  daily_cap: number;
  plan_unit: number;
  next_refill_at: string;
}
export interface CreditsResponse { summary: CreditsSummary; ledger: CreditLedger }
export interface CreditEstimateRequest { op: CreditOp | 'new_plan' | 'hotel_change' | 'date_change' | 'day_edit'; trip_id: string | null; units: number | null }

// GET /api/trip/:id -> TripView
