// One place that builds partner booking links. Part 5 fills this in with the real affiliate
// ids and (when the partner APIs are connected) live prices. The hotel page only shows
// what this file returns: official hotel sites are never linked, only partner pages.
export interface PartnerPrice { amount: number; currency: string; per: 'night'; checkedAt: string }
export interface BookingLink { partner: string; label: string; url: string; price?: PartnerPrice }

const PARTNERS: Record<string, string> = {
  agoda_url: 'Agoda',
  trip_url: 'Trip.com',
  hotels_url: 'Hotels.com',
};

export function affiliateLinks(hotel: { booking?: Record<string, string | null> | null }): BookingLink[] {
  const b = hotel.booking ?? {};
  const out: BookingLink[] = [];
  for (const [key, partner] of Object.entries(PARTNERS)) {
    const url = b[key];
    if (typeof url === 'string' && url) out.push({ partner, label: partner, url });
  }
  // booking_url is a partner page only when it points to a known booking site (never an official hotel site)
  const u = b.booking_url;
  if (typeof u === 'string' && /(^|\.)booking\.com\//.test(u.replace(/^https?:\/\//, '')) ) out.push({ partner: 'Booking.com', label: 'Booking.com', url: u });
  // Future (Part 5): fetch live prices from partner APIs here and set `price` on each link.
  return out;
}
