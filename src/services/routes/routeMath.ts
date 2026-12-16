import type { RoutePoint } from '../../types/cycling';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Returns true if the route's start and end are within 1.2 km (closed loop circuit).
 */
export function isLoopRoute(points: RoutePoint[]): boolean {
  if (points.length < 3) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return haversineKm(first.lat, first.lng, last.lat, last.lng) <= 1.2;
}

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

export interface EndlessRoutePosition {
  point: RoutePoint;
  lookAheadPoint: RoutePoint;
  lapNumber: number;
  direction: 'forward' | 'return';
  isLoop: boolean;
  routeDistKm: number;
}

/**
 * Endless Zwift-style route progression:
 * - Closed loops seamlessly wrap to Runde 2, Runde 3, ...
 * - Point-to-point / Alpine passes automatically reverse at the summit (Out-and-Back with inverted grade).
 */
export function getEndlessRoutePosition(
  points: RoutePoint[],
  totalDistanceKm: number
): EndlessRoutePosition {
  const totalLen = Math.max(0.2, points[points.length - 1]?.distKm ?? 1);
  const loop = isLoopRoute(points);
  const safeDist = Math.max(0, totalDistanceKm);

  if (loop) {
    const lapNumber = Math.floor(safeDist / totalLen) + 1;
    const routeDistKm = safeDist % totalLen;
    const aheadDistKm = (routeDistKm + 0.08) % totalLen;
    return {
      point: getRoutePointAtDistance(points, routeDistKm),
      lookAheadPoint: getRoutePointAtDistance(points, aheadDistKm),
      lapNumber,
      direction: 'forward',
      isLoop: true,
      routeDistKm,
    };
  }

  // Point-to-point / Pass: ping-pong seamlessly (0 -> L forward, L -> 0 return)
  const cycleLen = totalLen * 2;
  const lapNumber = Math.floor(safeDist / cycleLen) + 1;
  const inCycle = safeDist % cycleLen;

  if (inCycle <= totalLen) {
    const routeDistKm = inCycle;
    const aheadDistKm = Math.min(totalLen, routeDistKm + 0.08);
    return {
      point: getRoutePointAtDistance(points, routeDistKm),
      lookAheadPoint: getRoutePointAtDistance(points, aheadDistKm),
      lapNumber,
      direction: 'forward',
      isLoop: false,
      routeDistKm,
    };
  }

  // Return leg (descending back to start): invert gradePct
  const routeDistKm = Math.max(0, totalLen - (inCycle - totalLen));
  const aheadDistKm = Math.max(0, routeDistKm - 0.08);
  const basePt = getRoutePointAtDistance(points, routeDistKm);
  const aheadPt = getRoutePointAtDistance(points, aheadDistKm);
  return {
    point: {
      ...basePt,
      gradePct: Number((-basePt.gradePct).toFixed(1)),
    },
    lookAheadPoint: aheadPt,
    lapNumber,
    direction: 'return',
    isLoop: false,
    routeDistKm,
  };
}
