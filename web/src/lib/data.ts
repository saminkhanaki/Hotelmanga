import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Reads the built planner index (never edited by hand). Only verified records are in it.
const file = fileURLToPath(new URL('../../../data/index.json', import.meta.url));
const raw = JSON.parse(readFileSync(file, 'utf-8'));

export const index = raw as {
  counts: Record<string, number>;
  clusters: any[]; anime: any[]; locations: any[]; hotels: any[]; events: any[];
};

const ids = (list: any[]) => new Set(list.map((x) => x.id));

/** Fail the build when a record points to something that does not exist. */
export function checkReferences(): string[] {
  const errors: string[] = [];
  const hotels = ids(index.hotels), places = ids(index.locations), anime = ids(index.anime), clusters = ids(index.clusters);
  for (const c of index.clusters) {
    for (const p of c.place_ids ?? []) if (!places.has(p)) errors.push(`cluster ${c.id}: missing place ${p}`);
    for (const h of [...(c.home_hotels ?? []), ...(c.reachable_hotels ?? [])]) if (!hotels.has(h.hotel_id ?? h)) errors.push(`cluster ${c.id}: missing hotel ${h.hotel_id ?? h}`);
  }
  for (const h of index.hotels) {
    for (const l of h.clusters ?? []) if (!clusters.has(l.cluster_id)) errors.push(`hotel ${h.id}: missing cluster ${l.cluster_id}`);
    for (const a of h.anime_ids ?? []) if (!anime.has(a)) errors.push(`hotel ${h.id}: missing anime ${a}`);
  }
  for (const l of index.locations) for (const a of l.anime_ids ?? []) if (!anime.has(a)) errors.push(`place ${l.id}: missing anime ${a}`);
  return errors;
}

const problems = checkReferences();
if (problems.length) throw new Error('Dangling references in data/index.json:\n' + problems.slice(0, 20).join('\n'));
