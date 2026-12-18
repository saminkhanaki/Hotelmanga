// Links and buttons (Part 4-m19). The writer never writes a URL: it writes slot ids ("hotel:<id>", "ticket:<id>", "transfer:<id>").
// This module turns each slot into server-built links, or into plain text when the bank has no link for it. An unknown slot never becomes a link.
import type { DataPack, PlanV1, ResolvedLink, InspectionWarning } from '../../packages/contract/src/index.ts';

/** The bank rows the link builder reads. Hotels come from the planner index; ticket and transport rows are empty until 4-m21. */
export interface LinkBank {
  hotels: { id: string; name_en?: string; booking?: { agoda_url?: string | null; trip_url?: string | null; hotels_url?: string | null; booking_url?: string | null } | null }[];
  tickets?: { id: string; target_id?: string | null; title?: string; official_url?: string | null; affiliate_url?: string | null }[];
  transport_routes?: { id: string; from_airport: string; to_area: string; mode?: string; booking_url?: string | null }[];
}
export interface LinkOptions {
  /** affiliate link for car rental, from the partner sign-up (DiscoverCars via Travelpayouts). Not set: the suggestion is shown without a link. */
  carRentalUrl?: string | null;
  /** how many travellers, for hotel links */
  adults?: number;
}
export interface SlotResult { slot: string; label: string; links: ResolvedLink[]; text_only: boolean }
export interface LinksResult { by_slot: Record<string, SlotResult>; extra_checklist: { slot: string; text: string }[]; warnings: InspectionWarning[] }

const HTTPS = /^https:\/\/[^\s"'<>]+$/i;
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const addParams = (u: string, p: Record<string, string | number>) => { try { const x = new URL(u); for (const [k, v] of Object.entries(p)) if (!x.searchParams.has(k)) x.searchParams.set(k, String(v)); return x.toString(); } catch { return u; } };
const warning = (code: string, topic: InspectionWarning['topic'], text: string, suggestion: string, numbers: InspectionWarning['numbers'] = {}): InspectionWarning => ({ code, topic, text, suggestion, numbers });
const link = (label: string, url: string, partner: string, sponsored: boolean): ResolvedLink => ({ label, url, partner, sponsored });

function hotelLinks(h: LinkBank['hotels'][number], checkIn: string, checkOut: string, nights: number, adults: number): ResolvedLink[] {
  const b = h.booking ?? {};
  const out: ResolvedLink[] = [];
  const ok = (u?: string | null): u is string => typeof u === 'string' && HTTPS.test(u);
  if (ok(b.agoda_url)) out.push(link('Agoda', addParams(b.agoda_url, { checkIn, checkOut, los: nights, rooms: 1, adults }), 'agoda', true));
  if (ok(b.trip_url)) out.push(link('Trip.com', addParams(b.trip_url, { checkin: checkIn, checkout: checkOut, adult: adults }), 'trip', true));
  if (ok(b.hotels_url)) out.push(link('Hotels.com', b.hotels_url, 'hotels', true));
  if (ok(b.booking_url)) out.push(link(/(^|\.)booking\.com$/.test(host(b.booking_url)) ? 'Booking.com' : 'Official site', b.booking_url, /(^|\.)booking\.com$/.test(host(b.booking_url)) ? 'booking' : 'official', /(^|\.)booking\.com$/.test(host(b.booking_url))));
  return out;
}

/** Every slot of the pack and the plan, resolved. Slots the bank cannot resolve come back as text only. */
export function renderLinks(plan: PlanV1, pack: DataPack, bank: LinkBank, opts: LinkOptions = {}): LinksResult {
  const by_slot: Record<string, SlotResult> = {};
  const warnings: InspectionWarning[] = [];
  const adults = opts.adults ?? pack.preferences.travellers.adults ?? 1;
  const known = new Map(pack.link_slots.map((s) => [s.slot, s]));
  const hotelById = new Map(bank.hotels.map((h) => [h.id, h]));
  const ticketByTarget = new Map((bank.tickets ?? []).map((t) => [String(t.target_id ?? ''), t]));
  const routeById = new Map((bank.transport_routes ?? []).map((r) => [r.id, r]));
  // stay dates per hotel from the plan's own bases
  const first = pack.trip.arrive_at.slice(0, 10);
  const stays = new Map<string, { in: string; out: string; nights: number }>();
  let n = 0;
  for (const b of plan.bases) {
    if (b.hotel_id && !stays.has(b.hotel_id)) stays.set(b.hotel_id, { in: addDaysIso(first, n), out: addDaysIso(first, n + b.nights), nights: b.nights });
    n += b.nights;
  }

  const resolve = (slot: string): SlotResult => {
    const meta = known.get(slot);
    const textOnly = (label: string): SlotResult => ({ slot, label, links: [], text_only: true });
    if (!meta) return textOnly(slot); // a slot the pack never offered: never a link
    const [kind, ...rest] = slot.split(':'); const id = rest.join(':');
    if (kind === 'hotel') {
      const h = hotelById.get(id); const st = stays.get(id);
      if (!h || !st) return textOnly(meta.label);
      const ls = hotelLinks(h, st.in, st.out, st.nights, adults);
      return { slot, label: meta.label, links: ls, text_only: !ls.length };
    }
    if (kind === 'ticket') {
      const t = ticketByTarget.get(meta.for_id);
      const url = t?.affiliate_url && HTTPS.test(t.affiliate_url) ? t.affiliate_url : t?.official_url && HTTPS.test(t.official_url) ? t.official_url : null;
      return url ? { slot, label: meta.label, links: [link('Tickets', url, host(url), url === t?.affiliate_url)], text_only: false } : textOnly(meta.label);
    }
    if (kind === 'transfer') {
      const r = routeById.get(id);
      return r?.booking_url && HTTPS.test(r.booking_url) ? { slot, label: meta.label, links: [link('Book transfer', r.booking_url, host(r.booking_url), true)], text_only: false } : textOnly(meta.label);
    }
    return textOnly(meta.label);
  };

  // every slot used anywhere in the plan, plus the checklist, plus hotels of the bases
  const used = new Set<string>();
  for (const d of plan.days) for (const p of [d.morning, d.afternoon, d.evening]) for (const s of p.link_slots) used.add(s);
  for (const c of plan.booking_checklist) used.add(c.slot);
  for (const b of plan.bases) if (b.hotel_id) used.add(`hotel:${b.hotel_id}`);
  for (const s of [...used].sort()) {
    by_slot[s] = resolve(s);
    if (!known.has(s)) warnings.push(warning('LINK_SLOT_UNKNOWN', 'assumption', `A link was asked for ("${s}") that is not in our bank, so it is shown as plain text.`, 'Search for it yourself or ask me to look it up.', { slot: s }));
  }

  // one airport-transfer deep link, added to the checklist when the bank has one for the arrival airport
  const extra: { slot: string; text: string }[] = [];
  const tr = pack.link_slots.find((s) => s.kind === 'transfer' && !plan.booking_checklist.some((c) => c.slot === s.slot));
  if (tr) { const r = resolve(tr.slot); by_slot[tr.slot] = r; if (!r.text_only) extra.push({ slot: tr.slot, text: `Airport transfer: ${tr.label}` }); }

  // optional car-rental suggestion: only when a place needs a car, bus or boat; the plan itself stays as the traveller asked
  const needsCar = pack.regions.flatMap((r) => r.places).filter((p) => p.needs_bus_ferry_or_car && p.anime_ids.some((a) => pack.preferences.anime_ids.includes(a)));
  if (needsCar.length) {
    const url = opts.carRentalUrl && HTTPS.test(opts.carRentalUrl) ? opts.carRentalUrl : null;
    const w = warning('CAR_RENTAL_OPTION', 'transport', `${needsCar.slice(0, 3).map((p) => p.name).join(', ')} ${needsCar.length === 1 ? 'is' : 'are'} outside the city and easier by car. Your plan stays rail-only as you asked.`, url ? 'If you would rather drive for a day, there is a car-rental link below.' : 'If you would rather drive for a day, a car rental is the simplest way.', { places: needsCar.slice(0, 3).map((p) => p.id).join(',') });
    warnings.push(w);
    if (url) by_slot['car:rental'] = { slot: 'car:rental', label: 'Car rental', links: [link('Rent a car', url, host(url), true)], text_only: false };
  }
  return { by_slot, extra_checklist: extra, warnings };
}

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
