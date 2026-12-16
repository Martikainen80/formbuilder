import type { RouteAttempt, RoutePoint, RouteSplit, VirtualRoute } from '../../types/cycling';
import { calculateRealisticSpeedKmh } from '../fitness/cyclingPhysics';

export interface GhostDelta {
  metersDiff: number; // positive = rider ahead of ghost, negative = rider behind
  secDiff: number; // negative = rider faster than ghost (e.g. -14s)
  ahead: boolean;
  label: string;
}

export interface UpcomingClimbAlert {
  distanceToStartM: number;
  lengthM: number;
  avgGradePct: number;
  maxGradePct: number;
  label: string;
}

export function formatTimeClock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getPrAndLastAttempts(
  attempts: RouteAttempt[],
  routeId: string
): { pr: RouteAttempt | null; last: RouteAttempt | null; count: number } {
  const matching = attempts.filter((a) => a.routeId === routeId);
  if (matching.length === 0) return { pr: null, last: null, count: 0 };

  const pr = matching.reduce((best, cur) => (cur.durationSec < best.durationSec ? cur : best), matching[0]);
  const sortedByDate = [...matching].sort((a, b) => b.isoDate.localeCompare(a.isoDate));
  const last = sortedByDate[0];

  return {
    pr,
    last: last.id === pr.id && sortedByDate.length > 1 ? sortedByDate[1] : last,
    count: matching.length,
  };
}

/**
 * Interpolates a Ghost's exact distance (km) along the route at a given elapsed time (sec).
 */
export function interpolateSplitsDistanceKm(
  splits: RouteSplit[],
  totalDistKm: number,
  totalDurationSec: number,
  elapsedSec: number
): number {
  if (elapsedSec <= 0) return 0;
  if (totalDurationSec <= 0) return 0;

  if (!splits || splits.length < 2) {
    // Linear fallback if no splits recorded
    return Math.min(totalDistKm, (elapsedSec / totalDurationSec) * totalDistKm);
  }

  const lastSplit = splits[splits.length - 1];
  if (elapsedSec >= lastSplit.sec) return lastSplit.distKm;

  for (let i = 0; i < splits.length - 1; i++) {
    const a = splits[i];
    const b = splits[i + 1];
    if (elapsedSec >= a.sec && elapsedSec <= b.sec) {
      const span = Math.max(0.001, b.sec - a.sec);
      const t = (elapsedSec - a.sec) / span;
      return a.distKm + (b.distKm - a.distKm) * t;
    }
  }
  return lastSplit.distKm;
}

/**
 * Builds realistic physics-based splits for a steady Ziel-Pacer-Bot (e.g. 3.5 W/kg) on any route.
 */
export function buildPacerSplits(
  route: VirtualRoute,
  targetWkg: number,
  weightKg: number,
  heightCm = 179
): { splits: RouteSplit[]; totalSec: number } {
  const powerWatts = Math.max(80, Math.round(targetWkg * weightKg));
  const splits: RouteSplit[] = [{ distKm: 0, sec: 0 }];
  let accSec = 0;

  for (let i = 1; i < route.points.length; i++) {
    const prev = route.points[i - 1];
    const cur = route.points[i];
    const segKm = Math.max(0.005, cur.distKm - prev.distKm);
    const speedKmh = Math.max(
      5,
      calculateRealisticSpeedKmh({
        powerWatts,
        gradePct: cur.gradePct,
        riderWeightKg: weightKg,
        riderHeightCm: heightCm,
        altitudeM: cur.eleM,
      })
    );
    accSec += (segKm / speedKmh) * 3600;
    splits.push({ distKm: cur.distKm, sec: Math.round(accSec) });
  }

  return { splits, totalSec: Math.max(1, Math.round(accSec)) };
}

/**
 * Computes live time & meter gap between rider and a Ghost (PR, Last Ride, or Pacer).
 */
export function computeGhostDelta(
  riderDistKm: number,
  ghostDistKm: number,
  riderSpeedKmh: number
): GhostDelta {
  const metersDiff = Math.round((riderDistKm - ghostDistKm) * 1000);
  const effectiveSpeedMs = Math.max(2.5, (riderSpeedKmh || 20) / 3.6);
  const secDiff = Math.round(-metersDiff / effectiveSpeedMs); // negative = faster/ahead!
  const ahead = metersDiff >= 0;
  const absSec = Math.abs(secDiff);
  const absM = Math.abs(metersDiff);

  const label =
    absM < 5
      ? 'Gleichauf'
      : ahead
      ? `−${absSec}s · ${absM} m voraus`
      : `+${absSec}s · ${absM} m zurück`;

  return { metersDiff, secDiff, ahead, label };
}

/**
 * Garmin ClimbPro-style radar: scans the next 1.5 km along the route for steep ramps (>= 7%).
 */
export function scanUpcomingClimb(
  points: RoutePoint[],
  routeDistKm: number
): UpcomingClimbAlert | null {
  if (points.length < 3) return null;
  const scanLimitKm = routeDistKm + 1.5;

  let rampStartKm: number | null = null;
  let rampEndKm = 0;
  let gradeSum = 0;
  let gradeCount = 0;
  let maxGrade = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.distKm <= routeDistKm + 0.05) continue;
    if (p.distKm > scanLimitKm && rampStartKm === null) break;

    if (p.gradePct >= 6.8) {
      if (rampStartKm === null) rampStartKm = p.distKm;
      rampEndKm = p.distKm;
      gradeSum += p.gradePct;
      gradeCount += 1;
      if (p.gradePct > maxGrade) maxGrade = p.gradePct;
    } else if (rampStartKm !== null) {
      break;
    }
  }

  if (rampStartKm === null || gradeCount === 0) return null;

  const distanceToStartM = Math.max(50, Math.round((rampStartKm - routeDistKm) * 1000));
  const lengthM = Math.max(150, Math.round((rampEndKm - rampStartKm) * 1000));
  const avgGradePct = Number((gradeSum / gradeCount).toFixed(1));

  return {
    distanceToStartM,
    lengthM,
    avgGradePct,
    maxGradePct: Number(maxGrade.toFixed(1)),
    label: `In ${distanceToStartM} m: Rampe ${avgGradePct} % (${lengthM} m)`,
  };
}
