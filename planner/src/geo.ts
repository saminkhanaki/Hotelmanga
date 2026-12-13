export interface LL { lat: number; lng: number }

export function haversineKm(a: LL, b: LL): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Road factor and speeds follow design 3.4: 10 min plus road km at 18 km/h (urban) or 40 km/h (car/taxi). */
export function roadKm(a: LL, b: LL, urban: boolean): number {
  return haversineKm(a, b) * (urban ? 1.35 : 1.5);
}
export function localMinutes(km: number, urban: boolean): number {
  return Math.round(10 + (km / (urban ? 18 : 40)) * 60);
}

function pathLength(order: number[], pts: LL[]): number {
  let t = 0;
  for (let i = 1; i < order.length; i++) t += haversineKm(pts[order[i - 1]], pts[order[i]]);
  return t;
}

/** Nearest neighbour from point 0, then 2-opt (point 0 stays first). Deterministic. */
export function orderRoute(pts: LL[]): number[] {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const left = new Set(pts.map((_, i) => i).slice(1));
  const order = [0];
  while (left.size) {
    const cur = pts[order[order.length - 1]];
    let best = -1;
    let bd = Infinity;
    for (const i of [...left].sort((a, b) => a - b)) {
      const d = haversineKm(cur, pts[i]);
      if (d < bd) { bd = d; best = i; }
    }
    order.push(best);
    left.delete(best);
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (pathLength(cand, pts) + 1e-9 < pathLength(order, pts)) { order.splice(0, n, ...cand); improved = true; }
      }
    }
  }
  return order;
}
