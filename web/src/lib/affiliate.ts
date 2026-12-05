// One place that builds booking links. Part 5 fills this in with the real
// affiliate ids (Agoda, Trip.com, Travelpayouts ...). Until then it returns the
// hotel's existing booking URLs; an empty list means "no booking link, book directly".
export interface BookingLink { label: string; url: string }

const LABELS: Record<string, string> = {
  booking_url: 'Official / booking page',
  agoda_url: 'Agoda',
  trip_url: 'Trip.com',
  hotels_url: 'Hotels.com',
};

export function affiliateLinks(hotel: { booking?: Record<string, string | null> | null }): BookingLink[] {
  const b = hotel.booking ?? {};
  return Object.entries(b)
    .filter(([, url]) => typeof url === 'string' && url.length > 0)
    .map(([key, url]) => ({ label: LABELS[key] ?? key, url: url as string }));
}
