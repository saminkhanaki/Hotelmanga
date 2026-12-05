// One place that builds booking links. Part 5 fills this in with the real
// affiliate ids (Agoda, Trip.com, Travelpayouts ...). Until then it returns the
// hotel's existing booking URL, or null ("no booking link, book directly").
export interface BookingLink { label: string; url: string }

export function affiliateLinks(hotel: { booking?: Record<string, string | null> | null }): BookingLink[] {
  const b = hotel.booking ?? {};
  return Object.entries(b)
    .filter(([, url]) => typeof url === 'string' && url.length > 0)
    .map(([label, url]) => ({ label, url: url as string }));
}
