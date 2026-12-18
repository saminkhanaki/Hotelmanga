import test from 'node:test';
import assert from 'node:assert/strict';
import { renderLinks } from '../src/index.ts';
import type { DataPack, PlanV1 } from '../../packages/contract/src/index.ts';

const place = (id: string, bus = false) => ({ id, name: id.toUpperCase(), cluster_id: 'c1', place_type: 'shrine', visit_minutes: 60, anime_ids: ['x'], confidence: 'official', how_to_get_there: null, needs_bus_ferry_or_car: bus });
const pack = (over: Partial<DataPack> = {}): DataPack => ({
  schema: 'datapack/1',
  trip: { arrive_at: '2027-02-12T13:45', depart_at: '2027-02-16T20:00', arrival_airport: 'HND', departure_airport: 'HND', nights: 4, day1_usable_minutes: 300, last_day_usable_minutes: 300, day1_mode: 'normal', last_day_mode: 'normal' },
  preferences: { anime_ids: ['x'], culture_mix: 'equal', pace: 'balanced', transport: 'rail_metro', nightly_cap_jpy: 16000, stay_styles: ['general'], travellers: { adults: 2, children: 0, pet: false }, side_interests: [], first_trip: false },
  rules: { max_fill_ratio: 0.75, max_bases: 2, min_nights_per_base: 2, max_rail_leg_minutes: 300, max_rides_standard_day: 3, max_transit_minutes_standard_day: 120, hotel_change_warning: '' },
  regions: [{ id: 'a', hub: 'tokyo', hub_name: 'Tokyo', cluster_ids: ['c1'], score: 1, from_arrival_airport: { approx_minutes: 60, source: 'estimate' }, places: [place('p1'), place('far', true)], hotels: {}, venues: [] }],
  legs: [], events: [], calendar: [],
  link_slots: [{ slot: 'hotel:hA', for_id: 'hA', kind: 'hotel', label: 'Hotel A' }, { slot: 'hotel:hNoLink', for_id: 'hNoLink', kind: 'hotel', label: 'No link hotel' }, { slot: 'ticket:ev', for_id: 'ev', kind: 'ticket', label: 'Exhibition' }, { slot: 'ticket:ev2', for_id: 'ev2', kind: 'ticket', label: 'Other' }, { slot: 'transfer:r1', for_id: 'r1', kind: 'transfer', label: 'HND to Asakusa' }],
  missing: [], not_peer_reviewed: [], ...over,
});
const part = (slots: string[] = []) => ({ text: 'x', place_ids: [], venue_ids: [], event_ids: [], link_slots: slots });
const day = (n: number, slots: string[] = []) => ({ day: n, date: `2027-02-${11 + n}`, region_id: 'a', theme: 't', morning: part(slots), afternoon: part(), evening: part() });
const plan = (over: Partial<PlanV1> = {}): PlanV1 => ({ schema: 'plan/1', overview: '', notes: [], bases: [{ region_id: 'a', nights: 2, style: 'general', hotel_id: 'hA', focus: '' }, { region_id: 'a', nights: 2, style: 'general', hotel_id: 'hNoLink', focus: '' }], days: [day(1), day(2, ['ticket:ev']), day(3), day(4), day(5)], getting_around: [], booking_checklist: [{ slot: 'ticket:ev', text: 'Book it' }], anime_share_percent: null, ...over });
const bank = {
  hotels: [{ id: 'hA', booking: { agoda_url: 'https://www.agoda.com/hotel-a/hotel/tokyo-jp.html', trip_url: 'https://www.trip.com/hotels/a', booking_url: 'http://insecure.example/a' } }, { id: 'hNoLink', booking: { agoda_url: null } }],
  tickets: [{ id: 't1', target_id: 'ev', official_url: 'https://tickets.example.jp/ev', affiliate_url: null }, { id: 't2', target_id: 'ev2', official_url: 'javascript:alert(1)' }],
  transport_routes: [{ id: 'r1', from_airport: 'HND', to_area: 'Asakusa', booking_url: 'https://transfer.example.com/hnd' }],
};

test('hotel slots become booking links with the dates of that stay; only https links are kept', () => {
  const r = renderLinks(plan(), pack(), bank);
  const a = r.by_slot['hotel:hA'];
  assert.equal(a.text_only, false);
  const agoda = a.links.find((l) => l.partner === 'agoda')!;
  const u = new URL(agoda.url);
  assert.deepEqual([u.searchParams.get('checkIn'), u.searchParams.get('checkOut'), u.searchParams.get('los'), u.searchParams.get('adults')], ['2027-02-12', '2027-02-14', '2', '2']);
  assert.equal(agoda.sponsored, true);
  assert.ok(a.links.every((l) => l.url.startsWith('https://')), 'the http link is dropped');
  const second = r.by_slot['hotel:hNoLink'];
  assert.equal(second.text_only, true); assert.deepEqual(second.links, []);
});

test('ticket slot: official https url becomes a button; an unsafe url or a missing row stays plain text', () => {
  const r = renderLinks(plan({ days: [day(1, ['ticket:ev']), day(2, ['ticket:ev2']), day(3), day(4), day(5)] }), pack(), bank);
  assert.equal(r.by_slot['ticket:ev'].links[0].url, 'https://tickets.example.jp/ev');
  assert.equal(r.by_slot['ticket:ev'].links[0].sponsored, false);
  assert.equal(r.by_slot['ticket:ev2'].text_only, true);
  const none = renderLinks(plan(), pack(), { ...bank, tickets: [] });
  assert.equal(none.by_slot['ticket:ev'].text_only, true);
});

test('an unknown slot never becomes a link, and is reported', () => {
  const r = renderLinks(plan({ booking_checklist: [{ slot: 'ticket:made-up', text: 'x' }, { slot: 'https://evil.example', text: 'y' }] }), pack(), bank);
  for (const s of ['ticket:made-up', 'https://evil.example']) { assert.equal(r.by_slot[s].text_only, true); assert.deepEqual(r.by_slot[s].links, []); }
  assert.equal(r.warnings.filter((w) => w.code === 'LINK_SLOT_UNKNOWN').length, 2);
  // a slot the pack knows but whose bank row vanished is also text only
  const gone = renderLinks(plan({ days: [day(1, ['hotel:hA']), day(2), day(3), day(4), day(5)] }), pack(), { hotels: [] });
  assert.equal(gone.by_slot['hotel:hA'].text_only, true);
});

test('airport transfer: one deep link is added to the checklist when the bank has one', () => {
  const r = renderLinks(plan(), pack(), bank);
  assert.equal(r.extra_checklist.length, 1);
  assert.equal(r.by_slot['transfer:r1'].links[0].url, 'https://transfer.example.com/hnd');
  const none = renderLinks(plan(), pack(), { ...bank, transport_routes: [] });
  assert.deepEqual(none.extra_checklist, []);
});

test('car rental: an optional suggestion only when a place needs a car; the link only when configured', () => {
  const noLink = renderLinks(plan(), pack(), bank);
  const w = noLink.warnings.find((x) => x.code === 'CAR_RENTAL_OPTION')!;
  assert.match(w.text, /rail-only/); assert.equal(noLink.by_slot['car:rental'], undefined);
  const withLink = renderLinks(plan(), pack(), bank, { carRentalUrl: 'https://cars.example.com/aff?x=1' });
  assert.equal(withLink.by_slot['car:rental'].links[0].sponsored, true);
  assert.equal(renderLinks(plan(), pack(), bank, { carRentalUrl: 'http://cars.example.com' }).by_slot['car:rental'], undefined);
  const nothing = pack({ regions: [{ ...pack().regions[0], places: [place('p1')] }] });
  assert.equal(renderLinks(plan(), nothing, bank).warnings.some((x) => x.code === 'CAR_RENTAL_OPTION'), false);
});
