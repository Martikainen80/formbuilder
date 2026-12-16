import type {
  ClimbCategory,
  RoutePoint,
  RouteSegment,
  SegmentAttempt,
  VirtualRoute,
} from '../../types/cycling';

export function classifyClimbCategory(lengthKm: number, avgGradePct: number): ClimbCategory {
  if (avgGradePct < 2.5) return 'Sprint';
  const score = lengthKm * 1000 * avgGradePct; // Official Strava / Garmin ClimbPro formula
  if (score >= 80000) return 'HC';
  if (score >= 64000) return 'Kat. 1';
  if (score >= 32000) return 'Kat. 2';
  if (score >= 16000) return 'Kat. 3';
  return 'Kat. 4';
}

export function getCategoryColors(category: ClimbCategory): { fg: string; bg: string; border: string } {
  switch (category) {
    case 'HC':
      return { fg: '#f87171', bg: 'rgba(239, 68, 68, 0.18)', border: 'rgba(239, 68, 68, 0.55)' };
    case 'Kat. 1':
      return { fg: '#fb923c', bg: 'rgba(249, 115, 22, 0.18)', border: 'rgba(249, 115, 22, 0.55)' };
    case 'Kat. 2':
      return { fg: '#fbbf24', bg: 'rgba(234, 179, 8, 0.18)', border: 'rgba(234, 179, 8, 0.55)' };
    case 'Kat. 3':
      return { fg: '#4ade80', bg: 'rgba(34, 197, 94, 0.18)', border: 'rgba(34, 197, 94, 0.50)' };
    case 'Kat. 4':
      return { fg: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.50)' };
    case 'Sprint':
      return { fg: '#c084fc', bg: 'rgba(168, 85, 247, 0.18)', border: 'rgba(168, 85, 247, 0.50)' };
  }
}

function computeSegmentStats(points: RoutePoint[], startKm: number, endKm: number) {
  const slice = points.filter((p) => p.distKm >= startKm - 0.05 && p.distKm <= endKm + 0.05);
  if (slice.length < 2) {
    return null;
  }
  const actualStart = slice[0].distKm;
  const actualEnd = slice[slice.length - 1].distKm;
  const lengthKm = Math.max(0.1, Number((actualEnd - actualStart).toFixed(2)));

  let elevGain = 0;
  let maxGrade = 0;
  for (let i = 1; i < slice.length; i++) {
    const dEle = slice[i].eleM - slice[i - 1].eleM;
    if (dEle > 0) elevGain += dEle;
    if (slice[i].gradePct > maxGrade) maxGrade = slice[i].gradePct;
  }

  const netElev = Math.max(0, slice[slice.length - 1].eleM - slice[0].eleM);
  const avgGradePct = Number(((netElev / (lengthKm * 1000)) * 100).toFixed(1));
  return {
    startKm: Number(actualStart.toFixed(2)),
    endKm: Number(actualEnd.toFixed(2)),
    lengthKm,
    elevationGainM: Math.round(Math.max(netElev, elevGain)),
    avgGradePct,
    maxGradePct: Number(maxGrade.toFixed(1)),
  };
}

/**
 * Automatically detects significant climbs on any route (Garmin ClimbPro / Strava style):
 * - Minimum length: 0.5 km
 * - Minimum average grade: 3.0 %
 * - Minimum elevation gain: 25 hm
 * - Tolerates short flat benches (up to 250 m / max 12 m drop) inside a climb.
 */
export function detectClimbSegments(route: VirtualRoute): RouteSegment[] {
  const pts = route.points;
  if (pts.length < 5) return [];

  const rawRanges: Array<{ startIdx: number; endIdx: number }> = [];
  let inClimb = false;
  let startIdx = 0;
  let peakIdx = 0;
  let peakEle = -Infinity;
  let flatDistKm = 0;

  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const segDist = Math.max(0, curr.distKm - prev.distKm);

    if (!inClimb) {
      if (curr.gradePct >= 2.6) {
        inClimb = true;
        startIdx = Math.max(0, i - 1);
        peakIdx = i;
        peakEle = curr.eleM;
        flatDistKm = 0;
      }
    } else {
      if (curr.eleM > peakEle) {
        peakEle = curr.eleM;
        peakIdx = i;
        flatDistKm = 0;
      } else {
        flatDistKm += segDist;
        const dropM = peakEle - curr.eleM;
        if (flatDistKm > 0.3 || dropM > 14) {
          rawRanges.push({ startIdx, endIdx: peakIdx });
          inClimb = false;
        }
      }
    }
  }
  if (inClimb && peakIdx > startIdx) {
    rawRanges.push({ startIdx, endIdx: peakIdx });
  }

  // Merge climbs separated by a short flat bench (<= 0.3 km)
  const merged: Array<{ startIdx: number; endIdx: number }> = [];
  for (const r of rawRanges) {
    const prev = merged[merged.length - 1];
    if (prev && pts[r.startIdx].distKm - pts[prev.endIdx].distKm <= 0.3) {
      prev.endIdx = r.endIdx;
    } else {
      merged.push({ ...r });
    }
  }

  const segments: RouteSegment[] = [];
  merged.forEach((range) => {
    const startKm = pts[range.startIdx].distKm;
    const endKm = pts[range.endIdx].distKm;
    const stats = computeSegmentStats(pts, startKm, endKm);
    if (!stats) return;
    if (stats.lengthKm < 0.5 || stats.avgGradePct < 3.0 || stats.elevationGainM < 25) return;

    const category = classifyClimbCategory(stats.lengthKm, stats.avgGradePct);
    const idx = segments.length + 1;
    // If the entire route is basically one pass (>80% of route length), use the route's pass name
    const totalDist = pts[pts.length - 1]?.distKm ?? 1;
    const isWholePass = stats.lengthKm >= totalDist * 0.78;
    const name = isWholePass
      ? route.name.split('—')[0].trim()
      : `Anstieg ${idx} (${category})`;

    segments.push({
      id: `auto-${route.id}-${idx}`,
      routeId: route.id,
      name,
      ...stats,
      category,
      source: 'auto',
    });
  });

  return segments;
}

export function buildManualSegment(
  route: VirtualRoute,
  name: string,
  startKm: number,
  endKm: number
): RouteSegment | null {
  const sKm = Math.max(0, Math.min(startKm, endKm));
  const eKm = Math.min(route.distanceKm, Math.max(startKm, endKm));
  if (eKm - sKm < 0.2) return null;

  const stats = computeSegmentStats(route.points, sKm, eKm);
  if (!stats) return null;

  const category = classifyClimbCategory(stats.lengthKm, stats.avgGradePct);
  return {
    id: `seg-${route.id}-${Date.now()}`,
    routeId: route.id,
    name: name.trim() || `Segment (${stats.startKm}–${stats.endKm} km)`,
    ...stats,
    category,
    source: 'manual',
  };
}

export function getRouteSegments(
  route: VirtualRoute,
  customSegments: RouteSegment[]
): RouteSegment[] {
  const manualForRoute = customSegments.filter((s) => s.routeId === route.id);
  const auto = detectClimbSegments(route);
  return [...auto, ...manualForRoute].sort((a, b) => a.startKm - b.startKm);
}

export interface LiveSegmentMatch {
  active: RouteSegment | null;
  upcoming: { segment: RouteSegment; distanceToStartM: number } | null;
  segmentIndex: number;
  totalSegments: number;
}

export function getLiveSegmentMatch(
  segments: RouteSegment[],
  routeDistKm: number,
  direction: 'forward' | 'return'
): LiveSegmentMatch {
  if (segments.length === 0 || direction === 'return') {
    return { active: null, upcoming: null, segmentIndex: 0, totalSegments: segments.length };
  }

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (routeDistKm >= seg.startKm && routeDistKm <= seg.endKm) {
      return {
        active: seg,
        upcoming: null,
        segmentIndex: i + 1,
        totalSegments: segments.length,
      };
    }
  }

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const diffKm = seg.startKm - routeDistKm;
    if (diffKm > 0 && diffKm <= 0.35) {
      return {
        active: null,
        upcoming: { segment: seg, distanceToStartM: Math.round(diffKm * 1000) },
        segmentIndex: i + 1,
        totalSegments: segments.length,
      };
    }
  }

  return { active: null, upcoming: null, segmentIndex: 0, totalSegments: segments.length };
}

export function getSegmentPrAttempt(
  attempts: SegmentAttempt[],
  segmentId: string
): { pr: SegmentAttempt | null; count: number } {
  const matching = attempts.filter((a) => a.segmentId === segmentId);
  if (matching.length === 0) return { pr: null, count: 0 };
  const pr = [...matching].sort((a, b) => a.durationSec - b.durationSec)[0];
  return { pr, count: matching.length };
}

export interface SegmentRampSlice {
  label: string;
  startKm: number;
  endKm: number;
  avgGradePct: number;
}

export function getSegmentRampSlices(
  points: RoutePoint[],
  segment: RouteSegment
): SegmentRampSlice[] {
  const stepKm = segment.lengthKm <= 3.5 ? 0.5 : 1.0;
  const slices: SegmentRampSlice[] = [];
  let cursor = segment.startKm;

  while (cursor < segment.endKm - 0.05) {
    const next = Math.min(segment.endKm, Number((cursor + stepKm).toFixed(2)));
    const slicePts = points.filter((p) => p.distKm >= cursor - 0.05 && p.distKm <= next + 0.05);
    let avgGrade = segment.avgGradePct;
    if (slicePts.length >= 2) {
      const dEle = slicePts[slicePts.length - 1].eleM - slicePts[0].eleM;
      const dDistM = Math.max(40, (slicePts[slicePts.length - 1].distKm - slicePts[0].distKm) * 1000);
      avgGrade = Number(((dEle / dDistM) * 100).toFixed(1));
    }
    const relEnd = Number((next - segment.startKm).toFixed(1));
    slices.push({
      label: `${relEnd} km`,
      startKm: cursor,
      endKm: next,
      avgGradePct: avgGrade,
    });
    cursor = next;
  }

  return slices;
}
