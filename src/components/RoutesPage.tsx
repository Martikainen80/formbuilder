import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  MapPin,
  Maximize2,
  Minimize2,
  Mountain,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { VIRTUAL_ROUTES } from '../data/mockData';
import {
  buildGoogleCyclingRoute,
  loadGoogleMapsApi,
  searchGooglePlaces,
  simplifyPathDouglasPeucker,
  snapClassicRouteToRoads,
  type GooglePlaceSuggestion,
  type MapWaypoint,
  type RoutingProfile,
} from '../services/maps/googleMapsLoader';
import { formatTimeClock, getPrAndLastAttempts } from '../services/routes/ghostEngine';
import { isLoopRoute } from '../services/routes/routeMath';
import {
  buildManualSegment,
  getCategoryColors,
  getRouteSegments,
  getSegmentPrAttempt,
} from '../services/routes/segmentEngine';
import type {
  RouteAttempt,
  RoutePoint,
  RouteSegment,
  SegmentAttempt,
  VirtualRoute,
} from '../types/cycling';

interface RoutesPageProps {
  googleMapsApiKey: string;
  customRoutes: VirtualRoute[];
  routeAttempts: RouteAttempt[];
  routeProgress: Record<string, number>;
  customSegments: RouteSegment[];
  segmentAttempts: SegmentAttempt[];
  selectedRouteId: string | null;
  onAddCustomRoute: (route: VirtualRoute) => void;
  onDeleteCustomRoute: (routeId: string) => void;
  onAddCustomSegment: (segment: RouteSegment) => void;
  onDeleteCustomSegment: (segmentId: string) => void;
  onRideRoute: (routeId: string) => void;
}

function getGradeColor(gradePct: number): string {
  if (gradePct >= 10) return '#ef4444';
  if (gradePct >= 7) return '#f97316';
  if (gradePct >= 5) return '#eab308';
  if (gradePct >= 3) return '#22c55e';
  return '#38bdf8';
}

function parseSimpleGpx(xmlText: string, fileName: string): VirtualRoute | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const trkpts = Array.from(doc.querySelectorAll('trkpt'));
    if (trkpts.length < 2) return null;

    const rawPts = trkpts.map((el) => ({
      lat: parseFloat(el.getAttribute('lat') || '0'),
      lng: parseFloat(el.getAttribute('lon') || '0'),
      eleM: parseFloat(el.querySelector('ele')?.textContent || '500'),
    }));

    // Curve-preserving Douglas-Peucker simplification (never cuts hairpins!)
    let simplified = simplifyPathDouglasPeucker(rawPts, 3.5);
    if (simplified.length > 1600) {
      simplified = simplifyPathDouglasPeucker(rawPts, 6.5);
    }
    if (simplified.length > 2200) {
      simplified = simplifyPathDouglasPeucker(rawPts, 11);
    }

    const haversine = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const R = 6371;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLng = ((lng2 - lng1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const cumDist: number[] = [0];
    let totalKm = 0;
    for (let i = 1; i < simplified.length; i++) {
      const segKm = haversine(
        simplified[i - 1].lat,
        simplified[i - 1].lng,
        simplified[i].lat,
        simplified[i].lng
      );
      totalKm += segKm;
      cumDist.push(totalKm);
    }

    const points: RoutePoint[] = [];
    let elevGain = 0;
    let maxGrade = 0;

    simplified.forEach((pt, idx) => {
      const eleM = Math.round(pt.eleM);
      if (idx === 0) {
        points.push({ lat: pt.lat, lng: pt.lng, eleM, distKm: 0, gradePct: 0 });
        return;
      }
      const dEleStep = pt.eleM - simplified[idx - 1].eleM;
      if (dEleStep > 0) elevGain += dEleStep;

      // Rolling ~80 m window for smooth, realistic grade %
      let backIdx = idx - 1;
      while (backIdx > 0 && cumDist[idx] - cumDist[backIdx] < 0.08) {
        backIdx--;
      }
      const winDistM = Math.max(20, (cumDist[idx] - cumDist[backIdx]) * 1000);
      const winEleM = pt.eleM - simplified[backIdx].eleM;
      const gradePct = Number(Math.max(-14, Math.min(20, (winEleM / winDistM) * 100)).toFixed(1));
      if (gradePct > maxGrade) maxGrade = gradePct;

      points.push({
        lat: pt.lat,
        lng: pt.lng,
        eleM,
        distKm: Number(cumDist[idx].toFixed(3)),
        gradePct,
      });
    });

    const avgGradePct = Number(((elevGain / Math.max(100, totalKm * 1000)) * 100).toFixed(1));
    return {
      id: `gpx-${Date.now()}`,
      name: fileName.replace(/\.gpx$/i, ''),
      region: 'Importierte GPX-Strecke',
      distanceKm: Number(totalKm.toFixed(1)),
      elevationGainM: Math.round(elevGain),
      avgGradePct,
      maxGradePct: maxGrade,
      difficulty: avgGradePct > 6.5 ? 'HC-Pass' : avgGradePct > 3.5 ? 'Anspruchsvoll' : 'Moderat',
      points,
    };
  } catch {
    return null;
  }
}

const MiniClimbProSvg: React.FC<{ points: RoutePoint[] }> = ({ points }) => {
  if (points.length < 2) return null;
  const minEle = Math.min(...points.map((p) => p.eleM));
  const maxEle = Math.max(...points.map((p) => p.eleM));
  const span = Math.max(30, maxEle - minEle);
  const maxDist = Math.max(0.5, points[points.length - 1]?.distKm ?? 1);
  const W = 260;
  const H = 46;

  const toPt = (p: RoutePoint) => ({
    x: (p.distKm / maxDist) * W,
    y: H - 4 - ((p.eleM - minEle) / span) * (H - 10),
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, display: 'block', marginTop: 8 }}>
      {points.slice(0, -1).map((a, i) => {
        const b = points[i + 1];
        const pa = toPt(a);
        const pb = toPt(b);
        const color = getGradeColor(b.gradePct);
        return (
          <g key={i}>
            <path
              d={`M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)} L ${pb.x.toFixed(1)} ${H} L ${pa.x.toFixed(1)} ${H} Z`}
              fill={color}
              fillOpacity="0.22"
            />
            <path
              d={`M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`}
              fill="none"
              stroke={color}
              strokeWidth="2"
            />
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Finds the exact index in `waypoints` where a point clicked along the rendered route polyline
 * should be inserted, even on curvy passes or round-trip loops.
 */
function findWaypointInsertIndex(
  waypoints: MapWaypoint[],
  routePoints: RoutePoint[],
  clickLat: number,
  clickLng: number
): number {
  if (waypoints.length < 2) return waypoints.length;
  const distSq = (lat1: number, lng1: number, lat2: number, lng2: number) =>
    (lat1 - lat2) ** 2 + (lng1 - lng2) ** 2;

  if (routePoints.length >= 2) {
    // 1. Find nearest route point to click
    let clickIdx = 0;
    let bestClickD = Infinity;
    for (let i = 0; i < routePoints.length; i++) {
      const d = distSq(routePoints[i].lat, routePoints[i].lng, clickLat, clickLng);
      if (d < bestClickD) {
        bestClickD = d;
        clickIdx = i;
      }
    }

    // 2. Map each waypoint monotonically to its nearest route point
    const wpRouteIdx: number[] = [];
    let searchStart = 0;
    for (let w = 0; w < waypoints.length; w++) {
      let bestI = searchStart;
      let bestD = Infinity;
      for (let i = searchStart; i < routePoints.length; i++) {
        const d = distSq(routePoints[i].lat, routePoints[i].lng, waypoints[w].lat, waypoints[w].lng);
        if (d < bestD) {
          bestD = d;
          bestI = i;
        }
      }
      wpRouteIdx.push(bestI);
      searchStart = bestI;
    }

    // 3. Insert between the two waypoints bracketing clickIdx
    for (let w = 0; w < wpRouteIdx.length - 1; w++) {
      if (clickIdx >= wpRouteIdx[w] && clickIdx <= wpRouteIdx[w + 1]) {
        return w + 1;
      }
    }
  }

  return waypoints.length - 1;
}

/**
 * Komoot-style minimum-detour insertion: finds the leg (i -> i+1) where inserting a new
 * intermediate waypoint adds the smallest geographic detour between Start and Ziel.
 */
function findBestGeographicInsertionIndex(
  waypoints: MapWaypoint[],
  lat: number,
  lng: number
): number {
  if (waypoints.length < 2) return waypoints.length;
  const dist = (aLat: number, aLng: number, bLat: number, bLng: number) =>
    Math.hypot(aLat - bLat, (aLng - bLng) * Math.cos(((aLat + bLat) * Math.PI) / 360));

  let bestIdx = waypoints.length - 1;
  let bestDetour = Infinity;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const detour = dist(a.lat, a.lng, lat, lng) + dist(lat, lng, b.lat, b.lng) - dist(a.lat, a.lng, b.lat, b.lng);
    if (detour < bestDetour) {
      bestDetour = detour;
      bestIdx = i + 1;
    }
  }
  return bestIdx;
}

const PlannerElevationChart: React.FC<{
  points: RoutePoint[];
  hoverPoint: RoutePoint | null;
  onHoverPoint: (pt: RoutePoint | null) => void;
}> = ({ points, hoverPoint, onHoverPoint }) => {
  if (points.length < 2) return null;
  const minEle = Math.min(...points.map((p) => p.eleM));
  const maxEle = Math.max(...points.map((p) => p.eleM));
  const span = Math.max(30, maxEle - minEle);
  const maxDist = Math.max(0.2, points[points.length - 1]?.distKm ?? 1);
  const W = 720;
  const H = 84;

  const toPt = (p: RoutePoint) => ({
    x: (p.distKm / maxDist) * W,
    y: H - 6 - ((p.eleM - minEle) / span) * (H - 14),
  });

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetDist = ratio * maxDist;
    let nearest = points[0];
    let bestDiff = Infinity;
    for (const p of points) {
      const diff = Math.abs(p.distKm - targetDist);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = p;
      }
    }
    onHoverPoint(nearest);
  };

  const hoverSvg = hoverPoint ? toPt(hoverPoint) : null;

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: H, display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => onHoverPoint(null)}
      >
        {points.slice(0, -1).map((a, i) => {
          const b = points[i + 1];
          const pa = toPt(a);
          const pb = toPt(b);
          const color = getGradeColor(b.gradePct);
          return (
            <g key={i}>
              <path
                d={`M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)} L ${pb.x.toFixed(1)} ${H} L ${pa.x.toFixed(1)} ${H} Z`}
                fill={color}
                fillOpacity="0.28"
              />
              <path
                d={`M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`}
                fill="none"
                stroke={color}
                strokeWidth="2.4"
              />
            </g>
          );
        })}
        {hoverSvg && (
          <>
            <line
              x1={hoverSvg.x}
              y1={0}
              x2={hoverSvg.x}
              y2={H}
              stroke="rgba(251, 191, 36, 0.75)"
              strokeDasharray="3 3"
              strokeWidth="1.5"
            />
            <circle cx={hoverSvg.x} cy={hoverSvg.y} r="5" fill="#fbbf24" stroke="#0b0d10" strokeWidth="2" />
          </>
        )}
      </svg>
      <div
        className="mono"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-tertiary)',
          marginTop: 4,
        }}
      >
        <span>Start · {points[0]?.eleM} m</span>
        {hoverPoint ? (
          <span style={{ color: '#fbbf24', fontWeight: 700 }}>
            km {hoverPoint.distKm.toFixed(1)} · {hoverPoint.eleM} m ü. M. ·{' '}
            {hoverPoint.gradePct >= 0 ? `+${hoverPoint.gradePct}` : hoverPoint.gradePct} %
          </span>
        ) : (
          <span>Maus über Höhenprofil bewegen für Vorschau auf der Karte</span>
        )}
        <span>Ziel · {points[points.length - 1]?.eleM} m</span>
      </div>
    </div>
  );
};

export const RoutesPage: React.FC<RoutesPageProps> = ({
  googleMapsApiKey,
  customRoutes,
  routeAttempts,
  routeProgress,
  customSegments,
  segmentAttempts,
  selectedRouteId,
  onAddCustomRoute,
  onDeleteCustomRoute,
  onAddCustomSegment,
  onDeleteCustomSegment,
  onRideRoute,
}) => {
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [plannerFullscreen, setPlannerFullscreen] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [expandedSegmentsId, setExpandedSegmentsId] = useState<string | null>(null);
  const [segName, setSegName] = useState('');
  const [segStartKm, setSegStartKm] = useState('0');
  const [segEndKm, setSegEndKm] = useState('2');
  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Trophy Overview Map refs
  const trophyMapContainerRef = useRef<HTMLDivElement | null>(null);
  const trophyMapRef = useRef<any>(null);

  // Interactive Planner Map refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const previewCasingRef = useRef<any>(null);
  const previewPolyRef = useRef<any>(null);
  const hoverMarkerRef = useRef<any>(null);
  const pendingMarkerRef = useRef<any>(null);
  const routeReqIdRef = useRef<number>(0);
  const waypointsRef = useRef<MapWaypoint[]>([]);
  const livePreviewRef = useRef<VirtualRoute | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GooglePlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [waypoints, setWaypoints] = useState<MapWaypoint[]>([]);
  const [pendingPoint, setPendingPoint] = useState<MapWaypoint | null>(null);
  const [routingProfile, setRoutingProfile] = useState<RoutingProfile>('road_bike');
  const [plannerMapStyle, setPlannerMapStyle] = useState<'terrain' | 'roadmap' | 'hybrid'>('terrain');
  const [livePreviewRoute, setLivePreviewRoute] = useState<VirtualRoute | null>(null);
  const [hoverElevPoint, setHoverElevPoint] = useState<RoutePoint | null>(null);
  const [routeName, setRouteName] = useState('');
  const [building, setBuilding] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  waypointsRef.current = waypoints;
  livePreviewRef.current = livePreviewRoute;

  const [snappedClassics, setSnappedClassics] = useState<Record<string, VirtualRoute>>({});
  const resolvedClassics = useMemo(
    () => VIRTUAL_ROUTES.map((r) => snappedClassics[r.id] ?? r),
    [snappedClassics]
  );
  const allRoutes = useMemo(() => [...customRoutes, ...resolvedClassics], [customRoutes, resolvedClassics]);
  const conqueredRouteIds = useMemo(
    () => new Set(routeAttempts.map((a) => a.routeId)),
    [routeAttempts]
  );
  const conqueredClassicsCount = useMemo(
    () => VIRTUAL_ROUTES.filter((r) => conqueredRouteIds.has(r.id)).length,
    [conqueredRouteIds]
  );

  // Snap all Swiss classic routes onto exact curvy roads once (cached locally)
  useEffect(() => {
    if (!googleMapsApiKey) return;
    let cancelled = false;
    Promise.all(
      VIRTUAL_ROUTES.map((r) => snapClassicRouteToRoads(r, googleMapsApiKey))
    ).then((snappedList) => {
      if (cancelled) return;
      const next: Record<string, VirtualRoute> = {};
      snappedList.forEach((s) => {
        if (s.points.length >= 20) next[s.id] = s;
      });
      if (Object.keys(next).length > 0) {
        setSnappedClassics(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey]);

  // Load Google Maps API once when key is present
  useEffect(() => {
    if (!googleMapsApiKey) return;
    let cancelled = false;
    loadGoogleMapsApi(googleMapsApiKey)
      .then(() => {
        if (!cancelled) {
          setMapsReady(true);
          setMapsError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setMapsReady(false);
          setMapsError(err?.message || 'Google Maps konnte nicht geladen werden.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey]);

  // Swiss Pass Trophy Overview Map (conquered routes glow GOLD!)
  useEffect(() => {
    if (!mapsReady || !trophyMapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    const map = new gmaps.Map(trophyMapContainerRef.current, {
      center: { lat: 46.85, lng: 8.45 },
      zoom: 8,
      mapTypeId: 'terrain',
      streetViewControl: false,
      fullscreenControl: false,
      mapTypeControl: false,
    });
    trophyMapRef.current = map;

    const overlays: any[] = [];
    allRoutes.forEach((r) => {
      const conquered = conqueredRouteIds.has(r.id);
      const { pr } = getPrAndLastAttempts(routeAttempts, r.id);
      const color = conquered ? '#fbbf24' : '#38bdf8';

      const poly = new gmaps.Polyline({
        path: r.points.map((p) => ({ lat: p.lat, lng: p.lng })),
        geodesic: true,
        strokeColor: color,
        strokeOpacity: conquered ? 0.95 : 0.72,
        strokeWeight: conquered ? 5 : 3.5,
        map,
      });
      overlays.push(poly);

      const summitPt = r.points[r.points.length - 1] ?? r.points[0];
      if (summitPt) {
        const marker = new gmaps.Marker({
          position: { lat: summitPt.lat, lng: summitPt.lng },
          map,
          title: pr ? `${r.name} · PR ${formatTimeClock(pr.durationSec)}` : r.name,
          label: conquered
            ? { text: '★', color: '#0b0d10', fontWeight: '800', fontSize: '12px' }
            : undefined,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: conquered ? 10 : 7,
            fillColor: color,
            fillOpacity: 1,
            strokeColor: '#ffffff',
            strokeWeight: 2,
          },
        });
        marker.addListener('click', () => onRideRoute(r.id));
        overlays.push(marker);
      }
    });

    return () => {
      overlays.forEach((o) => o.setMap(null));
      trophyMapRef.current = null;
    };
  }, [mapsReady, allRoutes, conqueredRouteIds, routeAttempts, onRideRoute]);

  // Initialize interactive Pro Rennvelo planner map
  useEffect(() => {
    if (!plannerOpen || !mapsReady || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    if (!mapInstanceRef.current) {
      const map = new gmaps.Map(mapContainerRef.current, {
        center: { lat: 46.8182, lng: 8.2275 },
        zoom: 9,
        mapTypeId: plannerMapStyle,
        tilt: 0,
        draggableCursor: 'crosshair',
        streetViewControl: false,
        fullscreenControl: true,
        mapTypeControl: false,
      });

      map.addListener('click', (e: any) => {
        if (!e?.latLng) return;
        const pt: MapWaypoint = { lat: e.latLng.lat(), lng: e.latLng.lng() };
        setBuilderError(null);
        if (waypointsRef.current.length < 2) {
          setWaypoints((prev) => [...prev, pt]);
          setPendingPoint(null);
        } else {
          // Komoot-style choice once Start & Ziel are set!
          setPendingPoint(pt);
        }
      });

      mapInstanceRef.current = map;
    }

    return () => {
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current = [];
      previewCasingRef.current?.setMap(null);
      previewCasingRef.current = null;
      previewPolyRef.current?.setMap(null);
      previewPolyRef.current = null;
      hoverMarkerRef.current?.setMap(null);
      hoverMarkerRef.current = null;
      pendingMarkerRef.current?.setMap(null);
      pendingMarkerRef.current = null;
      mapInstanceRef.current = null;
    };
  }, [plannerOpen, mapsReady]);

  // Sync planner map style (Terrain / Strasse / Hybrid)
  useEffect(() => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setMapTypeId(plannerMapStyle);
    }
  }, [plannerMapStyle]);

  // LIVE Road-Bike Routing whenever waypoints or routing profile changes!
  useEffect(() => {
    if (!plannerOpen || !mapsReady) return;
    if (waypoints.length < 2) {
      setLivePreviewRoute(null);
      setHoverElevPoint(null);
      setBuilding(false);
      return;
    }

    const reqId = ++routeReqIdRef.current;
    setBuilding(true);
    setBuilderError(null);

    const timer = window.setTimeout(async () => {
      try {
        const computed = await buildGoogleCyclingRoute(
          waypoints,
          routeName || undefined,
          googleMapsApiKey,
          routingProfile
        );
        if (reqId !== routeReqIdRef.current) return;
        setLivePreviewRoute(computed);
      } catch (err: any) {
        if (reqId !== routeReqIdRef.current) return;
        setBuilderError(err?.message || 'Route konnte nicht berechnet werden.');
      } finally {
        if (reqId === routeReqIdRef.current) {
          setBuilding(false);
        }
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [plannerOpen, mapsReady, waypoints, routingProfile, googleMapsApiKey]);

  // Render DRAGGABLE waypoint markers (drag to move, right-click to delete)
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map) return;

    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = waypoints.map((wp, idx) => {
      const isLast = idx === waypoints.length - 1 && waypoints.length > 1;
      const label = idx === 0 ? 'S' : isLast ? 'Z' : String(idx + 1);
      const marker = new gmaps.Marker({
        position: { lat: wp.lat, lng: wp.lng },
        map,
        draggable: true,
        zIndex: 30 + idx,
        title: `${idx === 0 ? 'Start' : isLast ? 'Ziel' : `Punkt ${idx + 1}`} · Ziehen zum Verschieben · Rechtsklick zum Löschen`,
        label: {
          text: label,
          color: '#ffffff',
          fontWeight: '700',
          fontSize: '12px',
        },
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 12,
          fillColor: idx === 0 ? '#22c55e' : isLast ? '#ef4444' : '#38bdf8',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2.5,
        },
      });

      marker.addListener('dragend', (e: any) => {
        if (!e?.latLng) return;
        const nextLat = e.latLng.lat();
        const nextLng = e.latLng.lng();
        setWaypoints((prev) =>
          prev.map((item, i) => (i === idx ? { ...item, lat: nextLat, lng: nextLng } : item))
        );
      });

      marker.addListener('rightclick', () => {
        setWaypoints((prev) => prev.filter((_, i) => i !== idx));
      });

      return marker;
    });
  }, [waypoints]);

  // Render live routed road polyline (casing + bright road line) + click-on-line to insert waypoint!
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map) return;

    previewCasingRef.current?.setMap(null);
    previewCasingRef.current = null;
    previewPolyRef.current?.setMap(null);
    previewPolyRef.current = null;

    if (livePreviewRoute && livePreviewRoute.points.length >= 2) {
      const path = livePreviewRoute.points.map((p) => ({ lat: p.lat, lng: p.lng }));

      previewCasingRef.current = new gmaps.Polyline({
        path,
        geodesic: true,
        strokeColor: '#0b0d10',
        strokeOpacity: 0.72,
        strokeWeight: 8,
        zIndex: 10,
        clickable: false,
        map,
      });

      const poly = new gmaps.Polyline({
        path,
        geodesic: true,
        strokeColor: routingProfile === 'road_bike' ? '#38bdf8' : '#4ade80',
        strokeOpacity: 0.96,
        strokeWeight: 5,
        zIndex: 12,
        clickable: true,
        map,
      });

      // Clicking directly on the road line inserts a new draggable waypoint at the exact segment!
      poly.addListener('click', (e: any) => {
        if (!e?.latLng) return;
        const lat = e.latLng.lat();
        const lng = e.latLng.lng();
        const currentWps = waypointsRef.current;
        const currentPts = livePreviewRef.current?.points ?? [];
        const insertIdx = findWaypointInsertIndex(currentWps, currentPts, lat, lng);
        setWaypoints((prev) => {
          const next = [...prev];
          next.splice(insertIdx, 0, { lat, lng });
          return next;
        });
      });

      previewPolyRef.current = poly;
    }
  }, [livePreviewRoute, routingProfile]);

  // Sync yellow hover preview dot on the map when hovering over the live elevation chart
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map) return;

    if (!hoverElevPoint) {
      if (hoverMarkerRef.current) {
        hoverMarkerRef.current.setMap(null);
        hoverMarkerRef.current = null;
      }
      return;
    }

    const pos = { lat: hoverElevPoint.lat, lng: hoverElevPoint.lng };
    if (!hoverMarkerRef.current) {
      hoverMarkerRef.current = new gmaps.Marker({
        position: pos,
        map,
        zIndex: 60,
        clickable: false,
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: '#fbbf24',
          fillOpacity: 1,
          strokeColor: '#0b0d10',
          strokeWeight: 2.5,
        },
      });
    } else {
      hoverMarkerRef.current.setPosition(pos);
      hoverMarkerRef.current.setMap(map);
    }
  }, [hoverElevPoint]);

  // Show glowing amber pin at the clicked spot while Komoot-style choice menu is open
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map) return;

    if (!pendingPoint) {
      if (pendingMarkerRef.current) {
        pendingMarkerRef.current.setMap(null);
        pendingMarkerRef.current = null;
      }
      return;
    }

    const pos = { lat: pendingPoint.lat, lng: pendingPoint.lng };
    if (!pendingMarkerRef.current) {
      pendingMarkerRef.current = new gmaps.Marker({
        position: pos,
        map,
        zIndex: 70,
        clickable: false,
        label: {
          text: '+',
          color: '#0b0d10',
          fontWeight: '800',
          fontSize: '14px',
        },
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 13,
          fillColor: '#fbbf24',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 3,
        },
      });
    } else {
      pendingMarkerRef.current.setPosition(pos);
      pendingMarkerRef.current.setMap(map);
    }
  }, [pendingPoint]);

  // Dismiss Komoot choice menu on Escape key
  useEffect(() => {
    if (!pendingPoint) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingPoint(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingPoint]);

  const handleApplyPendingPoint = (mode: 'via' | 'end' | 'start') => {
    if (!pendingPoint) return;
    const pt = pendingPoint;
    setWaypoints((prev) => {
      if (mode === 'start') return [pt, ...prev];
      if (mode === 'end') return [...prev, pt];
      const idx = findBestGeographicInsertionIndex(prev, pt.lat, pt.lng);
      const next = [...prev];
      next.splice(idx, 0, pt);
      return next;
    });
    setPendingPoint(null);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setBuilderError(null);
    try {
      const results = await searchGooglePlaces(searchQuery, googleMapsApiKey);
      setSuggestions(results);
      if (results.length === 0) {
        setBuilderError('Kein Ort gefunden — versuche z. B. "Airolo", "Gotthardpass" oder "Zürich".');
      }
    } finally {
      setSearching(false);
    }
  };

  const handlePickSuggestion = (s: GooglePlaceSuggestion) => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.panTo({ lat: s.lat, lng: s.lng });
      mapInstanceRef.current.setZoom(13);
    }
    const pt: MapWaypoint = { lat: s.lat, lng: s.lng, label: s.label };
    if (waypoints.length < 2) {
      setWaypoints((prev) => [...prev, pt]);
      setPendingPoint(null);
    } else {
      setPendingPoint(pt);
    }
    setSuggestions([]);
    setSearchQuery('');
  };

  const handleCloseLoop = () => {
    if (waypoints.length < 2) return;
    setPendingPoint(null);
    setWaypoints((prev) => [...prev, { lat: prev[0].lat, lng: prev[0].lng, label: prev[0].label }]);
  };

  const handleReverseRoute = () => {
    if (waypoints.length < 2) return;
    setPendingPoint(null);
    setWaypoints((prev) => [...prev].reverse());
  };

  const handleClearPlanner = () => {
    setWaypoints([]);
    setPendingPoint(null);
    setLivePreviewRoute(null);
    setHoverElevPoint(null);
    setBuilderError(null);
  };

  const handleSaveRoute = async (rideImmediately = false) => {
    if (waypoints.length < 2) {
      setBuilderError('Bitte mindestens Start und Ziel auf der Karte anklicken.');
      return;
    }

    let finalRoute = livePreviewRoute;
    if (!finalRoute) {
      setBuilding(true);
      setBuilderError(null);
      try {
        finalRoute = await buildGoogleCyclingRoute(
          waypoints,
          routeName || undefined,
          googleMapsApiKey,
          routingProfile
        );
      } catch (err: any) {
        setBuilderError(err?.message || 'Route konnte nicht berechnet werden.');
        setBuilding(false);
        return;
      } finally {
        setBuilding(false);
      }
    }

    const saved: VirtualRoute = {
      ...finalRoute,
      id: `custom-${Date.now()}`,
      name: routeName.trim() || finalRoute.name,
      region:
        routingProfile === 'road_bike'
          ? 'Rennvelo-Route · Google Maps'
          : 'Veloweg-Route · Google Maps',
    };

    onAddCustomRoute(saved);
    setWaypoints([]);
    setLivePreviewRoute(null);
    setHoverElevPoint(null);
    setRouteName('');
    setPlannerOpen(false);
    setPlannerFullscreen(false);
    setStatusMessage(
      `Strecke "${saved.name}" (${saved.distanceKm} km · ${saved.elevationGainM} hm) in der Cloud gespeichert!`
    );
    if (rideImmediately) {
      onRideRoute(saved.id);
    }
  };

  const handleGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSimpleGpx(text, file.name);
    if (parsed) {
      onAddCustomRoute(parsed);
      setStatusMessage(
        `GPX-Strecke "${parsed.name}" (${parsed.distanceKm} km · ${parsed.elevationGainM} hm) importiert & in der Cloud gespeichert!`
      );
    } else {
      setStatusMessage('Konnte GPX-Datei nicht lesen. Bitte gültige GPX-Track-Datei wählen.');
    }
    e.target.value = '';
  };

  const renderRouteCard = (route: VirtualRoute, isCustom: boolean) => {
    const loop = isLoopRoute(route.points);
    const isSelected = selectedRouteId === route.id;
    const { pr, count } = getPrAndLastAttempts(routeAttempts, route.id);
    const attemptsForRoute = routeAttempts
      .filter((a) => a.routeId === route.id)
      .sort((a, b) => b.isoDate.localeCompare(a.isoDate));
    const etappeKm = routeProgress[route.id] ?? 0;
    const historyOpen = expandedHistoryId === route.id;

    return (
      <div
        key={route.id}
        className="surface-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 10,
          borderColor: pr
            ? 'rgba(251, 191, 36, 0.45)'
            : isSelected
            ? 'rgba(56, 189, 248, 0.55)'
            : undefined,
        }}
      >
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                {pr && <Trophy size={14} color="#fbbf24" />}
                {route.name}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>{route.region}</div>
            </div>
            <span
              className="mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 999,
                whiteSpace: 'nowrap',
                background: loop ? 'rgba(34, 197, 94, 0.14)' : 'rgba(56, 189, 248, 0.14)',
                color: loop ? '#4ade80' : '#38bdf8',
              }}
            >
              {loop ? '∞ Rundkurs' : '⇄ Hin & Zurück'}
            </span>
          </div>

          <MiniClimbProSvg points={route.points} />

          <div
            className="mono"
            style={{
              display: 'flex',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 12,
              color: 'var(--text-secondary)',
              marginTop: 8,
            }}
          >
            <span>{route.distanceKm} km</span>
            <span>{route.elevationGainM} hm</span>
            <span>Ø {route.avgGradePct} %</span>
            <span>Max {route.maxGradePct} %</span>
          </div>

          {/* PR Best Time Pill */}
          {pr && (
            <div
              className="mono"
              style={{
                marginTop: 8,
                padding: '6px 10px',
                borderRadius: 8,
                background: 'rgba(251, 191, 36, 0.10)',
                border: '1px solid rgba(251, 191, 36, 0.30)',
                fontSize: 11.5,
                color: '#fde68a',
              }}
            >
              <strong>PR {formatTimeClock(pr.durationSec)}</strong> · {pr.avgPower} W ({pr.wkg} W/kg) · Ø{' '}
              {pr.avgHr} bpm · {pr.weightKg} kg
            </div>
          )}

          {/* Multi-day Etappe Progress Pill */}
          {etappeKm > 0.5 && (
            <div
              className="mono"
              style={{
                marginTop: 6,
                fontSize: 11.5,
                color: '#38bdf8',
              }}
            >
              Etappe pausiert bei {etappeKm.toFixed(1)} / {route.distanceKm} km
            </div>
          )}

          {/* Expandable Pass / Lap History Table */}
          {count > 0 && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 6px', fontSize: 11.5 }}
                onClick={() => setExpandedHistoryId(historyOpen ? null : route.id)}
              >
                {historyOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                Verlauf ({count} {count === 1 ? 'Fahrt' : 'Fahrten'})
              </button>

              {historyOpen && (
                <div
                  style={{
                    marginTop: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: 11,
                  }}
                >
                  {attemptsForRoute.slice(0, 6).map((att) => (
                    <div
                      key={att.id}
                      className="mono"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 6,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background:
                          att.id === pr?.id ? 'rgba(251, 191, 36, 0.12)' : 'rgba(255,255,255,0.03)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>
                        {att.id === pr?.id ? '★ ' : ''}
                        {att.date}
                      </span>
                      <strong style={{ color: 'var(--text-primary)' }}>{formatTimeClock(att.durationSec)}</strong>
                      <span>
                        {att.avgPower} W ({att.wkg} W/kg)
                      </span>
                      <span>{att.avgHr} bpm</span>
                      <span>{att.weightKg} kg</span>
                      {att.vam > 0 && <span>VAM {att.vam}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Auto-detected & Manual Climb Segments (ClimbPro / Strava style) */}
          {(() => {
            const segments = getRouteSegments(route, customSegments);
            const segsOpen = expandedSegmentsId === route.id;
            return (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '4px 6px', fontSize: 11.5 }}
                  onClick={() => {
                    if (segsOpen) {
                      setExpandedSegmentsId(null);
                    } else {
                      setExpandedSegmentsId(route.id);
                      setSegName('');
                      setSegStartKm('0');
                      setSegEndKm(String(Math.min(route.distanceKm, 3)));
                    }
                  }}
                >
                  {segsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  <Flag size={12} color="#fb923c" />
                  Segmente ({segments.length} {segments.length === 1 ? 'Anstieg' : 'Anstiege'})
                </button>

                {!segsOpen && segments.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                    {segments.slice(0, 3).map((seg) => {
                      const col = getCategoryColors(seg.category);
                      return (
                        <span
                          key={seg.id}
                          className="mono"
                          style={{
                            fontSize: 10.5,
                            padding: '2px 7px',
                            borderRadius: 999,
                            background: col.bg,
                            color: col.fg,
                            border: `1px solid ${col.border}`,
                          }}
                        >
                          {seg.category} · {seg.lengthKm} km ({seg.avgGradePct}%)
                        </span>
                      );
                    })}
                  </div>
                )}

                {segsOpen && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: 8,
                      borderRadius: 8,
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    {segments.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                        Kein automatischer Anstieg (&ge; 500 m, &ge; 3 %) erkannt. Du kannst unten ein eigenes Segment anlegen.
                      </div>
                    ) : (
                      segments.map((seg) => {
                        const col = getCategoryColors(seg.category);
                        const { pr: segPr } = getSegmentPrAttempt(segmentAttempts, seg.id);
                        return (
                          <div
                            key={seg.id}
                            className="mono"
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 6,
                              flexWrap: 'wrap',
                              padding: '5px 7px',
                              borderRadius: 6,
                              background: 'rgba(11, 13, 16, 0.55)',
                              fontSize: 11,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 999,
                                  background: col.bg,
                                  color: col.fg,
                                  border: `1px solid ${col.border}`,
                                }}
                              >
                                {seg.category}
                              </span>
                              <strong style={{ color: 'var(--text-primary)' }}>{seg.name}</strong>
                              <span style={{ color: 'var(--text-tertiary)' }}>
                                km {seg.startKm}–{seg.endKm} · {seg.elevationGainM} hm · Ø {seg.avgGradePct}%
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {segPr && (
                                <span style={{ color: '#fbbf24', fontWeight: 700 }}>
                                  ★ {formatTimeClock(segPr.durationSec)} ({segPr.avgPower} W)
                                </span>
                              )}
                              {seg.source === 'manual' && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: 2 }}
                                  title="Eigenes Segment löschen"
                                  onClick={() => onDeleteCustomSegment(seg.id)}
                                >
                                  <Trash2 size={12} color="#ef4444" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}

                    {/* Inline Manual Segment Creator */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const s = parseFloat(segStartKm);
                        const end = parseFloat(segEndKm);
                        if (Number.isNaN(s) || Number.isNaN(end) || Math.abs(end - s) < 0.2) return;
                        const created = buildManualSegment(route, segName, s, end);
                        if (created) {
                          onAddCustomSegment(created);
                          setSegName('');
                          setStatusMessage(
                            `Segment "${created.name}" (${created.category} · ${created.lengthKm} km · Ø ${created.avgGradePct} %) gespeichert!`
                          );
                        }
                      }}
                      style={{
                        display: 'flex',
                        gap: 6,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        paddingTop: 6,
                        borderTop: '1px solid var(--border-subtle)',
                      }}
                    >
                      <input
                        type="text"
                        className="text-input"
                        style={{ flex: '1 1 110px', padding: '4px 8px', fontSize: 11.5 }}
                        placeholder="Name (z. B. Albis Süd)"
                        value={segName}
                        onChange={(e) => setSegName(e.target.value)}
                      />
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max={route.distanceKm}
                        className="text-input mono"
                        style={{ width: 64, padding: '4px 6px', fontSize: 11.5 }}
                        placeholder="Start"
                        title="Start-Kilometer"
                        value={segStartKm}
                        onChange={(e) => setSegStartKm(e.target.value)}
                      />
                      <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>–</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.2"
                        max={route.distanceKm}
                        className="text-input mono"
                        style={{ width: 64, padding: '4px 6px', fontSize: 11.5 }}
                        placeholder="Ziel"
                        title="Ziel-Kilometer"
                        value={segEndKm}
                        onChange={(e) => setSegEndKm(e.target.value)}
                      />
                      <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>km</span>
                      <button type="submit" className="btn btn-accent btn-sm" style={{ padding: '4px 8px', fontSize: 11 }}>
                        <Plus size={12} />
                        Segment
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-accent btn-sm"
            style={{ flex: 1 }}
            onClick={() => onRideRoute(route.id)}
          >
            <Play size={13} />
            {etappeKm > 0.5 ? `Ab km ${etappeKm.toFixed(1)} fahren` : 'Auf dieser Strecke fahren'}
          </button>
          {isCustom && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Strecke löschen"
              onClick={() => onDeleteCustomRoute(route.id)}
            >
              <Trash2 size={14} color="#ef4444" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Strecken, Pässe & Bestzeiten</h1>
          <p className="page-subtitle">
            Schweizer Pass-Sammelkarte, Google Maps Velorouten-Planer, PR-Historie mit Watt/Puls/Gewicht & Live-Ghosts.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${plannerOpen ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => setPlannerOpen((o) => !o)}
          >
            <Plus size={15} />
            {plannerOpen ? 'Planer schliessen' : 'Neue Route planen'}
          </button>

          <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
            <Upload size={15} />
            GPX importieren
            <input type="file" accept=".gpx" onChange={handleGpxUpload} style={{ display: 'none' }} />
          </label>
        </div>
      </header>

      {statusMessage && <div className="notice-banner">{statusMessage}</div>}

      {/* Interactive Pro Rennvelo Google Maps Route Planner */}
      {plannerOpen && (
        <section
          className="surface-card"
          style={
            plannerFullscreen
              ? {
                  position: 'fixed',
                  inset: 0,
                  height: '100dvh',
                  zIndex: 1100,
                  borderRadius: 0,
                  paddingTop: 'env(safe-area-inset-top)',
                  paddingBottom: 'env(safe-area-inset-bottom)',
                  paddingLeft: 'env(safe-area-inset-left)',
                  paddingRight: 'env(safe-area-inset-right)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  background: '#0b0d10',
                  border: 'none',
                }
              : { padding: 0, overflow: 'hidden' }
          }
        >
          {/* Top Pro Toolbar */}
          <div
            style={{
              padding: plannerFullscreen ? '10px 16px' : '14px 16px',
              background: 'rgba(15, 23, 34, 0.96)',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14, color: '#38bdf8' }}>Rennvelo-Routenplaner</strong>

                {/* Routing Profile Switcher */}
                <div
                  style={{
                    display: 'inline-flex',
                    borderRadius: 999,
                    padding: 2,
                    background: 'rgba(11, 13, 16, 0.7)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    className={`btn btn-sm ${routingProfile === 'road_bike' ? 'btn-accent' : 'btn-ghost'}`}
                    style={{ borderRadius: 999, padding: '4px 10px', fontSize: 11.5 }}
                    onClick={() => setRoutingProfile('road_bike')}
                    title="Fährt auf asphaltierten Haupt- & Nebenstrassen wie Autos, meidet Autobahnen & Fähren"
                  >
                    Rennvelo (Asphalt)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${routingProfile === 'bike_paths' ? 'btn-accent' : 'btn-ghost'}`}
                    style={{ borderRadius: 999, padding: '4px 10px', fontSize: 11.5 }}
                    onClick={() => setRoutingProfile('bike_paths')}
                    title="Bevorzugt offizielle Radwege & Velonetz"
                  >
                    Velowege
                  </button>
                </div>
              </div>

              {/* Map Style Switcher + Fullscreen Toggle */}
              <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'terrain', label: 'Topografie' },
                    { id: 'roadmap', label: 'Strasse' },
                    { id: 'hybrid', label: 'Satellit' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`btn btn-sm ${plannerMapStyle === s.id ? 'btn-secondary' : 'btn-ghost'}`}
                    style={{ fontSize: 11.5, padding: '4px 9px' }}
                    onClick={() => setPlannerMapStyle(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`btn btn-sm ${plannerFullscreen ? 'btn-accent' : 'btn-secondary'}`}
                  style={{ fontSize: 11.5, padding: '4px 10px', marginLeft: 4 }}
                  onClick={() => setPlannerFullscreen((f) => !f)}
                  title={plannerFullscreen ? 'Vollbild verlassen' : 'Planer im Vollbild öffnen'}
                >
                  {plannerFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  {plannerFullscreen ? 'Normal' : 'Vollbild'}
                </button>
              </div>
            </div>

            {/* Search + Route Name Row */}
            <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                className="text-input"
                style={{ flex: '1 1 240px', padding: '8px 12px', fontSize: 13 }}
                placeholder="Ort oder Pass suchen (z. B. Airolo, Andermatt, Zürichsee)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={searching || !mapsReady}>
                <Search size={14} />
                {searching ? 'Suche...' : 'Ort finden'}
              </button>
              <input
                type="text"
                className="text-input"
                style={{ flex: '0 1 240px', padding: '8px 12px', fontSize: 13 }}
                placeholder="Routenname (z. B. Susten-Runde)"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
              />
            </form>

            {suggestions.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {suggestions.map((s) => (
                  <button
                    key={s.placeId}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: 12 }}
                    onClick={() => handlePickSuggestion(s)}
                  >
                    <MapPin size={12} color="#38bdf8" />
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {/* Action Toolbar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={waypoints.length === 0}
                  onClick={() => setWaypoints((prev) => prev.slice(0, -1))}
                  title="Letzten Wegpunkt entfernen"
                >
                  <RotateCcw size={13} />
                  Rückgängig
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={waypoints.length < 2}
                  onClick={handleReverseRoute}
                  title="Start und Ziel umkehren"
                >
                  <ArrowLeftRight size={13} />
                  Umkehren
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={waypoints.length < 2}
                  onClick={handleCloseLoop}
                  title="Verbindet das Ende wieder mit dem Startpunkt für einen Rundkurs"
                >
                  <Repeat size={13} />
                  Rundkurs schliessen
                </button>
                {waypoints.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleClearPlanner}
                    title="Alle Wegpunkte löschen"
                  >
                    <Trash2 size={13} color="#ef4444" />
                    Leeren
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={waypoints.length < 2 || building}
                  onClick={() => handleSaveRoute(false)}
                >
                  <Check size={14} />
                  Speichern
                </button>
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  disabled={waypoints.length < 2 || building}
                  onClick={() => handleSaveRoute(true)}
                >
                  <Play size={14} />
                  Speichern & fahren
                </button>
              </div>
            </div>

            {builderError && <div style={{ fontSize: 12.5, color: '#f59e0b' }}>{builderError}</div>}
          </div>

          {/* Interactive Map Canvas */}
          {!googleMapsApiKey ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
              Bitte zuerst deinen Google Maps API-Key in den Einstellungen hinterlegen.
            </div>
          ) : mapsError ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#fca5a5', fontSize: 13 }}>{mapsError}</div>
          ) : (
            <div
              style={{
                position: 'relative',
                flex: plannerFullscreen ? '1 1 0%' : undefined,
                minHeight: plannerFullscreen ? 0 : undefined,
              }}
            >
              <div
                ref={mapContainerRef}
                style={{
                  width: '100%',
                  height: plannerFullscreen ? '100%' : 'clamp(300px, 55dvh, 720px)',
                  background: '#0b0d10',
                }}
              />

              {/* Floating Live Calculation Badge */}
              {building && (
                <div
                  className="mono"
                  style={{
                    position: 'absolute',
                    top: 12,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 20,
                    padding: '6px 14px',
                    borderRadius: 999,
                    background: 'rgba(11, 13, 16, 0.88)',
                    border: '1px solid rgba(56, 189, 248, 0.5)',
                    color: '#38bdf8',
                    fontSize: 12,
                    fontWeight: 600,
                    backdropFilter: 'blur(8px)',
                  }}
                >
                  Berechne {routingProfile === 'road_bike' ? 'Rennvelo-Strasse' : 'Veloroute'} & Höhenprofil...
                </div>
              )}

              {/* Komoot-Style Choice Popup when clicking map after Start & Ziel are set */}
              {pendingPoint && (
                <div
                  style={{
                    position: 'absolute',
                    top: building ? 52 : 14,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 25,
                    maxWidth: '94%',
                    padding: '10px 14px',
                    borderRadius: 12,
                    background: 'rgba(11, 13, 16, 0.94)',
                    border: '1px solid rgba(251, 191, 36, 0.55)',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      fontSize: 12.5,
                    }}
                  >
                    <strong style={{ color: '#fbbf24' }}>
                      {pendingPoint.label
                        ? `Punkt «${pendingPoint.label}»:`
                        : 'Was soll mit diesem Punkt passieren?'}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', fontSize: 12 }}
                      onClick={() => setPendingPoint(null)}
                      title="Abbrechen (Esc)"
                    >
                      ✕
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-accent btn-sm"
                      onClick={() => handleApplyPendingPoint('via')}
                    >
                      <Plus size={13} />
                      Zur Route hinzufügen (Zwischenziel)
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleApplyPendingPoint('end')}
                    >
                      Als neues Ziel setzen
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleApplyPendingPoint('start')}
                    >
                      Als neuen Start
                    </button>
                  </div>
                </div>
              )}

              {/* Compact Bottom-Left Mouse Controls Hint */}
              <div
                style={{
                  position: 'absolute',
                  bottom: 10,
                  left: 10,
                  zIndex: 15,
                  padding: '5px 10px',
                  borderRadius: 8,
                  background: 'rgba(11, 13, 16, 0.82)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: 'var(--text-secondary)',
                  fontSize: 11.5,
                  backdropFilter: 'blur(6px)',
                  pointerEvents: 'none',
                }}
              >
                {waypoints.length === 0
                  ? '1. Klicke auf die Karte für den Startpunkt (S)'
                  : waypoints.length === 1
                  ? '2. Klicke auf die Karte für das Ziel (Z) — Route erscheint sofort live'
                  : 'Klick = Punkt einfügen oder neues Ziel · Marker ziehen = Verschieben · Rechtsklick = Löschen'}
              </div>
            </div>
          )}

          {/* Live Route Stats + Interactive ClimbPro Elevation Profile */}
          {livePreviewRoute && (
            <div
              style={{
                padding: '12px 16px 14px',
                background: 'rgba(11, 13, 16, 0.96)',
                borderTop: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span>
                    <strong style={{ color: '#38bdf8', fontSize: 15 }}>{livePreviewRoute.distanceKm}</strong> km
                  </span>
                  <span>
                    <strong style={{ color: '#4ade80', fontSize: 15 }}>{livePreviewRoute.elevationGainM}</strong> hm
                  </span>
                  <span>
                    Ø <strong>{livePreviewRoute.avgGradePct} %</strong>
                  </span>
                  <span>
                    Max <strong>{livePreviewRoute.maxGradePct} %</strong>
                  </span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    ≈ {Math.max(5, Math.round((livePreviewRoute.distanceKm / 26 + livePreviewRoute.elevationGainM / 900) * 60))} min
                  </span>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(56, 189, 248, 0.14)',
                    color: '#38bdf8',
                    fontWeight: 600,
                  }}
                >
                  {waypoints.length} Wegpunkte · {livePreviewRoute.difficulty}
                </span>
              </div>

              <PlannerElevationChart
                points={livePreviewRoute.points}
                hoverPoint={hoverElevPoint}
                onHoverPoint={setHoverElevPoint}
              />
            </div>
          )}
        </section>
      )}

      {/* Swiss Pass Trophy Map */}
      {!plannerOpen && googleMapsApiKey && (
        <section className="surface-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div
            style={{
              padding: '12px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Award size={16} color="#fbbf24" />
              <strong style={{ fontSize: 14 }}>Schweizer Pass-Sammelkarte</strong>
              <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                Bezwungene Pässe & Strecken leuchten golden · Klicke einen Marker zum Starten
              </span>
            </div>
            <span
              className="mono"
              style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(251, 191, 36, 0.14)',
                color: '#fbbf24',
              }}
            >
              ★ {conqueredClassicsCount} / {VIRTUAL_ROUTES.length} Klassiker bezwungen
            </span>
          </div>
          <div ref={trophyMapContainerRef} style={{ width: '100%', height: 260, background: '#0b0d10' }} />
        </section>
      )}

      {/* User's Saved Cloud Routes */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
          <MapPin size={16} color="#38bdf8" />
          Deine gespeicherten Strecken ({customRoutes.length})
        </h2>

        {customRoutes.length === 0 ? (
          <div className="surface-card" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Noch keine eigenen Strecken gespeichert. Klicke oben auf <strong>«Neue Route planen»</strong> oder importiere
            eine <strong>GPX-Datei</strong> — deine Routen werden automatisch auf all deinen Geräten synchronisiert.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
              gap: 14,
            }}
          >
            {customRoutes.map((r) => renderRouteCard(r, true))}
          </div>
        )}
      </section>

      {/* Swiss Classics */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Mountain size={16} color="#fbbf24" />
          Schweizer Klassiker & Flachrunden ({VIRTUAL_ROUTES.length})
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
            gap: 14,
          }}
        >
          {resolvedClassics.map((r) => renderRouteCard(r, false))}
        </div>
      </section>
    </>
  );
};
