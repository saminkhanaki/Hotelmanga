import { index } from './data';
import hotelText from '../data/hotel-text.json';

export const CATEGORY_LABEL: Record<string, string> = {
  'anime-pilgrimage': 'Anime pilgrimage',
  'manga-sleepover': 'Manga sleepover',
  'otaku-districts': 'Otaku districts',
  'capsule-cyberpunk': 'Capsule / cyberpunk / futuristic',
  'character-themed': 'Character themed',
  'manga-kissa': 'Manga café',
  ryokan: 'Traditional ryokan',
  general: 'Comfortable base',
};
export const PRICE_LABEL: Record<string, string> = { budget: 'Budget', mid: 'Mid-range', premium: 'Upscale', luxury: 'Luxury' };
export const PRICE_HINT: Record<string, string> = { budget: 'under ¥8,000', mid: 'about ¥8,000–15,000', premium: 'about ¥15,000–30,000', luxury: 'over ¥30,000' };
export const INTEREST_LABEL: Record<string, string> = {
  'anime-pilgrimage': 'Anime pilgrimage', 'traditional-culture': 'Traditional culture', 'otaku-shopping': 'Otaku shopping',
  'manga-culture': 'Manga culture', nature: 'Nature', food: 'Food', onsen: 'Onsen',
};
export const label = (map: Record<string, string>, k: string) => map[k] ?? k.replace(/-/g, ' ');

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const byId = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
export const hotelById = byId(index.hotels);
export const placeById = byId(index.locations);
export const animeById = byId(index.anime);
export const clusterById = byId(index.clusters);

export const text = (id: string) => (hotelText as Record<string, { headline?: string; description?: string; image?: string }>)[id] ?? {};

/** "Tokyo / Bunkyo - 秋葉原" -> { title: "Bunkyo, Tokyo", target: "秋葉原" } */
export function areaName(c: { name: string }) {
  const [loc, target = ''] = c.name.split(' - ');
  const [region, sub] = loc.split(' / ').map((x) => x.trim());
  const title = sub && sub !== region ? `${sub}, ${region}` : region;
  return { title, target: target.trim(), region, sub: sub ?? '' };
}
export const areaSlug = (c: { id: string; name: string }) => { const n = areaName(c); return `${slugify(n.region)}-${slugify(n.sub || 'area')}-${c.id}`; };
export const hasAreaPage = (c: any) => (c.home_hotels?.length ?? 0) + (c.reachable_hotels?.length ?? 0) > 0;

export const modeText = (mode: string, role = 'home') =>
  mode === 'car_taxi' ? 'by car or taxi' : role === 'home' ? 'on foot or by train' : 'by train';

export const mapUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}&z=15&output=embed`;
export const mapLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export const monthName = (m: number) => ['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1];
