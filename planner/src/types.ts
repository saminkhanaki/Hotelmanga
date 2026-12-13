import type { Brief, LockedWindow, Skeleton, SkeletonDay, Base, Leg, Warning } from '../../packages/contract/src/index.ts';
export type { Brief, LockedWindow, Skeleton, SkeletonDay, Base, Leg, Warning };

/** The parts of data/index.json, data/travel-matrix.json the engine reads. */
export interface Place {
  id: string; name_en: string; prefecture: string; city: string; lat: number; lng: number;
  place_type: string; interests: string[]; anime_ids: string[]; match_confidence: string;
  visit_minutes: number; cluster_ids: string[];
}
export interface Cluster {
  id: string; name: string; area: 'urban' | 'non-urban'; centre: { lat: number; lng: number };
  mode: 'walk_transit' | 'car_taxi'; home_limit_road_km: number; reach_limit_road_km: number;
  place_ids: string[]; home_hotels: { hotel_id: string; distance_km: number }[];
  reachable_hotels: { hotel_id: string; distance_km: number }[];
}
export interface Hotel { id: string; prefecture: string; city: string; lat: number | null; lng: number | null }
export interface EventRec {
  id: string; name: string; anime_ids: string[]; city: string; prefecture: string;
  lat: number | null; lng: number | null; recurrence: string; start: string | null; end: string | null;
}
export interface PlannerIndex { clusters: Cluster[]; locations: Place[]; hotels: Hotel[]; events: EventRec[] }
export interface MatrixHub { id: string; name_en: string; lat: number; lng: number }
export interface MatrixPair { from: string; to: string; approx_minutes: number }
export interface TravelMatrix { hubs: MatrixHub[]; pairs: MatrixPair[] }

export interface Sketch {
  sketch_id: 'A' | 'B' | 'C';
  title: string;
  /** cluster ids per base, in route order */
  bases: { region: string; nights: number; cluster_ids: string[] }[];
}
