import type { RoutePoint } from '../../types/cycling';

export function getRoutePointAtDistance(points: RoutePoint[], distanceKm: number): RoutePoint {
  if (points.length === 0) {
    return { lat: 46.556, lng: 8.567, eleM: 1200, distKm: 0, gradePct: 5 };
  }
  if (distanceKm <= 0) return points[0];
  const last = points[points.length - 1];
  if (distanceKm >= last.distKm) return last;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (distanceKm >= a.distKm && distanceKm <= b.distKm) {
      const span = Math.max(0.001, b.distKm - a.distKm);
      const t = (distanceKm - a.distKm) / span;
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        eleM: Math.round(a.eleM + (b.eleM - a.eleM) * t),
        distKm: distanceKm,
        gradePct: Number((a.gradePct + (b.gradePct - a.gradePct) * t).toFixed(1)),
      };
    }
  }
  return last;
}
