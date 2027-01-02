import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  EyeOff,
  Globe2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeBearingDeg,
  fetchLiveLocationWeather,
  loadGoogleMapsApi,
  snapClassicRouteToRoads,
  type LiveLocationWeather,
} from '../services/maps/googleMapsLoader';
import {
  computeGhostDelta,
  formatTimeClock,
  scanUpcomingClimb,
} from '../services/routes/ghostEngine';
import { getEndlessRoutePosition } from '../services/routes/routeMath';
import {
  getCategoryColors,
  getSegmentRampSlices,
} from '../services/routes/segmentEngine';
import type {
  HrGuardAdjustmentEvent,
  RouteSegment,
  VirtualRoute,
  WorkoutInterval,
} from '../types/cycling';

export type MapVisualMode = 'satellite' | 'off';

export interface LiveSegmentHudState {
  mode: 'upcoming' | 'active' | 'finished';
  segment: RouteSegment;
  segmentIndex: number;
  totalSegments: number;
  distanceToStartM?: number;
  progressPct: number;
  remainingKm: number;
  remainingEleM: number;
  elapsedSec: number;
  avgPower: number;
  avgHr: number;
  wkg: number;
  vam: number;
  prDurationSec: number | null;
  prDeltaSec: number | null;
  isNewPr?: boolean;
}

export interface HudWorkoutProgress {
  workoutTitle: string;
  intervals: WorkoutInterval[];
  ftp: number;
  activeIntervalIndex: number;
  intervalElapsedSec: number;
  intervalRemainingSec: number;
  intervalDurationSec: number;
  totalWorkoutSec: number;
  remainingWorkoutSec: number;
  workoutProgressPct: number;
  targetCadenceRpm: number;
  intervalStars?: Record<number, number>;
  activeIntervalAccuracyPct?: number;
  starBanner?: { title: string; stars: number; accuracyPct: number } | null;
}

export interface WorkoutCompleteOverlayState {
  workoutTitle: string;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgPower: number;
  normalizedPower: number;
  avgHr: number;
  tss: number;
  starsEarned?: number;
  maxStars?: number;
  hrGuardEvents?: HrGuardAdjustmentEvent[];
  ergBiasMinPct?: number;
  coachSummary: string | null;
  coachLoading: boolean;
  onContinueRiding: () => void;
  onFinishAndSave: () => void;
}

export interface LiveHudTelemetry {
  powerWatts: number;
  targetWatts: number;
  plannedTargetWatts?: number;
  ergBiasPct?: number;
  hrGuardAuto?: boolean;
  z2HrCeiling?: number;
  hrGuardDownCount?: number;
  heartRateBpm: number;
  cadenceRpm: number;
  speedKmh: number;
  distanceKm?: number;
  elevationGainM?: number;
  elapsedSec: number;
  isRunning: boolean;
  waitingForPedal?: boolean;
  audioEnabled: boolean;
  coachListening?: boolean;
  coachThinking?: boolean;
  speechSupported?: boolean;
  onTogglePlay: () => void;
  onToggleAudio: () => void;
  onAskCoachVoice?: () => void;
  onRequestFinish?: () => void;
}

export interface ActiveGhostState {
  prDistKm: number | null;
  prLabel?: string;
  lastDistKm: number | null;
  pacerDistKm: number | null;
  pacerWkg: number | null;
}

export interface KmSplitStat {
  avgPower: number;
  avgHr: number;
}

interface GoogleRouteStageProps {
  route: VirtualRoute;
  currentDistanceKm: number;
  currentGradePct: number;
  effectiveGradePct?: number;
  controlMode: 'erg' | 'sim';
  isFreeRide: boolean;
  apiKey: string;
  viewMode: MapVisualMode;
  onChangeViewMode: (mode: MapVisualMode) => void;
  kinoHud: boolean;
  onChangeKinoHud: (open: boolean) => void;
  compact?: boolean;
  ghosts?: ActiveGhostState;
  kmStats?: Record<number, KmSplitStat>;
  coachBannerText?: string | null;
  liveSegmentHud?: LiveSegmentHudState | null;
  hudWorkout?: HudWorkoutProgress | null;
  workoutCompleteOverlay?: WorkoutCompleteOverlayState | null;
  hudTelemetry?: LiveHudTelemetry;
  hudWorkoutSlot?: React.ReactNode;
  onResolvedRoute?: (snapped: VirtualRoute) => void;
}

function getGradeColor(gradePct: number): string {
  if (gradePct >= 10) return '#ef4444';
  if (gradePct >= 7) return '#f97316';
  if (gradePct >= 5) return '#eab308';
  if (gradePct >= 3) return '#22c55e';
  return '#38bdf8';
}

function getZoneColor(zone: number): string {
  if (zone >= 6) return '#ef4444';
  if (zone === 5) return '#f97316';
  if (zone === 4) return '#eab308';
  if (zone === 3) return '#22c55e';
  if (zone === 2) return '#38bdf8';
  return '#94a3b8';
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GoogleRouteStage: React.FC<GoogleRouteStageProps> = ({
  route,
  currentDistanceKm,
  currentGradePct,
  effectiveGradePct,
  controlMode,
  isFreeRide,
  apiKey,
  viewMode,
  onChangeViewMode,
  kinoHud,
  onChangeKinoHud,
  compact = false,
  ghosts,
  kmStats,
  coachBannerText,
  liveSegmentHud,
  hudWorkout,
  workoutCompleteOverlay,
  hudTelemetry,
  hudWorkoutSlot,
  onResolvedRoute,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const completedPolylineRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);
  const prMarkerRef = useRef<any>(null);
  const lastMarkerRef = useRef<any>(null);
  const pacerMarkerRef = useRef<any>(null);
  const manualPanUntilRef = useRef<number>(0);

  // Photorealistic 3D Helicopter Map (Google Maps maps3d) refs
  const map3dContainerRef = useRef<HTMLDivElement | null>(null);
  const map3dInstanceRef = useRef<any>(null);
  const polyline3dRef = useRef<any>(null);
  const completedPolyline3dRef = useRef<any>(null);
  const riderMarker3dRef = useRef<any>(null);
  const smoothHeadingRef = useRef<number | null>(null);

  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [fixedZoom, setFixedZoom] = useState<number>(16);
  const [is3DMode, setIs3DMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('fb_hud_map_3d') !== 'false';
    } catch {
      return true;
    }
  });
  const [fallback3dNote, setFallback3dNote] = useState<string | null>(null);
  const [snappedRoute, setSnappedRoute] = useState<VirtualRoute>(route);
  const [weather, setWeather] = useState<LiveLocationWeather | null>(null);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [mobileTab, setMobileTab] = useState<'split' | 'data' | 'phases'>('split');
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 800 }
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewport({
        width: Math.round(vv?.width ?? window.innerWidth),
        height: Math.round(vv?.height ?? window.innerHeight),
      });
    };
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  // Dedicated Smartphone HUD: activates automatically in Phone Landscape (short viewport height) OR Phone Portrait
  const isPhoneLandscape = kinoHud && viewport.height <= 540 && viewport.width > viewport.height;
  const isPhonePortrait = kinoHud && viewport.width <= 720 && viewport.height >= viewport.width;
  const isMobileKinoHud = isPhoneLandscape || isPhonePortrait;

  const toggle3DMode = () => {
    setFallback3dNote(null);
    setIs3DMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('fb_hud_map_3d', String(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  // Snap classic Swiss routes (route-*) onto exact real curvy roads once
  useEffect(() => {
    let cancelled = false;
    setSnappedRoute(route);
    if (!apiKey || !route.id.startsWith('route-')) {
      return;
    }
    snapClassicRouteToRoads(route, apiKey).then((resolved) => {
      if (!cancelled && resolved.points.length >= 20) {
        setSnappedRoute(resolved);
        onResolvedRoute?.(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [route, apiKey, onResolvedRoute]);

  const activeRoute = snappedRoute.id === route.id ? snappedRoute : route;

  // Fetch purely informational live weather at route summit/midpoint (NO physics effect!)
  useEffect(() => {
    const midPt = activeRoute.points[Math.floor(activeRoute.points.length * 0.7)] ?? activeRoute.points[0];
    if (!midPt) return;
    let cancelled = false;
    fetchLiveLocationWeather(midPt.lat, midPt.lng).then((w) => {
      if (!cancelled) setWeather(w);
    });
    return () => {
      cancelled = true;
    };
  }, [activeRoute.id, activeRoute.points]);

  // Endless Zwift-style progression (loops seamlessly or reverses smoothly at summit)
  const endlessPos = useMemo(
    () => getEndlessRoutePosition(activeRoute.points, currentDistanceKm),
    [activeRoute.points, currentDistanceKm]
  );

  const currentPoint = endlessPos.point;
  const currentHeading = useMemo(
    () =>
      computeBearingDeg(
        endlessPos.point.lat,
        endlessPos.point.lng,
        endlessPos.lookAheadPoint.lat,
        endlessPos.lookAheadPoint.lng
      ),
    [endlessPos]
  );

  // Garmin ClimbPro upcoming steep ramp radar (relevant in SIM/Free Ride)
  const climbAlert = useMemo(
    () =>
      isFreeRide && endlessPos.direction === 'forward'
        ? scanUpcomingClimb(activeRoute.points, endlessPos.routeDistKm)
        : null,
    [isFreeRide, activeRoute.points, endlessPos.direction, endlessPos.routeDistKm]
  );

  // Compute Ghost positions & live deltas
  const prGhostPos = useMemo(
    () =>
      ghosts?.prDistKm != null
        ? getEndlessRoutePosition(activeRoute.points, ghosts.prDistKm)
        : null,
    [activeRoute.points, ghosts?.prDistKm]
  );
  const lastGhostPos = useMemo(
    () =>
      ghosts?.lastDistKm != null
        ? getEndlessRoutePosition(activeRoute.points, ghosts.lastDistKm)
        : null,
    [activeRoute.points, ghosts?.lastDistKm]
  );
  const pacerGhostPos = useMemo(
    () =>
      ghosts?.pacerDistKm != null
        ? getEndlessRoutePosition(activeRoute.points, ghosts.pacerDistKm)
        : null,
    [activeRoute.points, ghosts?.pacerDistKm]
  );

  const riderSpeed = hudTelemetry?.speedKmh ?? 22;
  const prDelta = useMemo(
    () =>
      ghosts?.prDistKm != null
        ? computeGhostDelta(currentDistanceKm, ghosts.prDistKm, riderSpeed)
        : null,
    [currentDistanceKm, ghosts?.prDistKm, riderSpeed]
  );
  const lastDelta = useMemo(
    () =>
      ghosts?.lastDistKm != null
        ? computeGhostDelta(currentDistanceKm, ghosts.lastDistKm, riderSpeed)
        : null,
    [currentDistanceKm, ghosts?.lastDistKm, riderSpeed]
  );
  const pacerDelta = useMemo(
    () =>
      ghosts?.pacerDistKm != null
        ? computeGhostDelta(currentDistanceKm, ghosts.pacerDistKm, riderSpeed)
        : null,
    [currentDistanceKm, ghosts?.pacerDistKm, riderSpeed]
  );

  const effectiveView: MapVisualMode = kinoHud && viewMode === 'off' ? 'satellite' : viewMode;
  const showMap = effectiveView === 'satellite';

  // Load Google Maps JavaScript API once
  useEffect(() => {
    if (!apiKey || effectiveView === 'off') return;
    let cancelled = false;
    loadGoogleMapsApi(apiKey)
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
  }, [apiKey, effectiveView]);

  // Keep screen awake during active rides or Kino-HUD (hands-free tablet/laptop mode)
  useEffect(() => {
    const active = Boolean(hudTelemetry?.isRunning || kinoHud);
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: any = null;
    let cancelled = false;

    const requestLock = async () => {
      try {
        sentinel = await (navigator as any).wakeLock.request('screen');
      } catch {
        // Ignore browser policy rejections
      }
    };

    const handleVisibility = () => {
      if (!cancelled && document.visibilityState === 'visible') {
        requestLock();
      }
    };

    requestLock();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      sentinel?.release?.().catch?.(() => {});
    };
  }, [hudTelemetry?.isRunning, kinoHud]);

  // Initialize / update Google Map instance (ROCK-STEADY FIXED ZOOM — ZERO auto-zooming!)
  useEffect(() => {
    if (!mapsReady || !showMap || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    const start = activeRoute.points[0] ?? { lat: 46.556, lng: 8.567 };

    if (!mapInstanceRef.current || mapInstanceRef.current.getDiv?.() !== mapContainerRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapContainerRef.current, {
        center: { lat: start.lat, lng: start.lng },
        zoom: fixedZoom,
        mapTypeId: 'hybrid',
        tilt: 45,
        heading: 0,
        disableDefaultUI: kinoHud,
        streetViewControl: false,
        fullscreenControl: false,
        mapTypeControl: !kinoHud,
        mapTypeControlOptions: {
          position: gmaps.ControlPosition.TOP_LEFT,
        },
      });

      mapInstanceRef.current.addListener('dragstart', () => {
        manualPanUntilRef.current = Date.now() + 8000;
        setCameraPaused(true);
      });
    }

    const map = mapInstanceRef.current;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
    }
    polylineRef.current = new gmaps.Polyline({
      path: activeRoute.points.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: '#fc6719',
      strokeOpacity: 0.92,
      strokeWeight: 6,
      zIndex: 2,
      map,
    });

    if (completedPolylineRef.current) {
      completedPolylineRef.current.setMap(null);
    }
    completedPolylineRef.current = new gmaps.Polyline({
      path: [],
      geodesic: true,
      strokeColor: '#ffb347',
      strokeOpacity: 0.98,
      strokeWeight: 6.5,
      zIndex: 5,
      map,
    });

    if (!riderMarkerRef.current) {
      riderMarkerRef.current = new gmaps.Marker({
        position: { lat: start.lat, lng: start.lng },
        map,
        zIndex: 30,
        title: 'Du (Live)',
        icon: {
          path: gmaps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 7,
          rotation: 0,
          fillColor: '#fc6719',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2.5,
        },
      });
    } else {
      riderMarkerRef.current.setMap(map);
    }

    map.setCenter({ lat: start.lat, lng: start.lng });
    map.setTilt(45);
    manualPanUntilRef.current = 0;
    setCameraPaused(false);
  }, [mapsReady, showMap, activeRoute, isMobileKinoHud]);

  // Trigger Google Maps tile redraw cleanly after smartphone rotation or mobile HUD tab switch
  useEffect(() => {
    const map = mapInstanceRef.current;
    const gmaps = (window as any).google?.maps;
    if (!map || !gmaps?.event) return;
    const timer = window.setTimeout(() => {
      gmaps.event.trigger(map, 'resize');
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isMobileKinoHud, mobileTab, viewport.width, viewport.height, kinoHud]);

  // Apply manual zoom changes only when the user explicitly clicks + / -
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setZoom(fixedZoom);
  }, [fixedZoom]);

  // Toggle clean distraction-free UI when entering/leaving Kino-HUD without resetting camera position
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setOptions({
      disableDefaultUI: kinoHud,
      mapTypeControl: !kinoHud,
      zoomControl: false,
    });
  }, [kinoHud]);

  // Clean up map instance when hidden
  useEffect(() => {
    if (!showMap) {
      polylineRef.current?.setMap(null);
      polylineRef.current = null;
      completedPolylineRef.current?.setMap(null);
      completedPolylineRef.current = null;
      riderMarkerRef.current?.setMap(null);
      riderMarkerRef.current = null;
      prMarkerRef.current?.setMap(null);
      prMarkerRef.current = null;
      lastMarkerRef.current?.setMap(null);
      lastMarkerRef.current = null;
      pacerMarkerRef.current?.setMap(null);
      pacerMarkerRef.current = null;
      mapInstanceRef.current = null;
    }
  }, [showMap]);

  // Smooth, steady camera follow at FIXED scale (NEVER auto-zooms!)
  useEffect(() => {
    if (!showMap || !mapInstanceRef.current || !riderMarkerRef.current) return;
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    const pos = { lat: currentPoint.lat, lng: currentPoint.lng };

    riderMarkerRef.current.setPosition(pos);
    if (gmaps) {
      riderMarkerRef.current.setIcon({
        path: gmaps.SymbolPath.FORWARD_CLOSED_ARROW,
        scale: 7,
        rotation: currentHeading,
        fillColor: '#fc6719',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2.5,
      });
    }

    if (completedPolylineRef.current && activeRoute.points.length > 1) {
      const donePts = activeRoute.points
        .filter((p) => p.distKm <= endlessPos.routeDistKm)
        .map((p) => ({ lat: p.lat, lng: p.lng }));
      donePts.push(pos);
      completedPolylineRef.current.setPath(donePts);
    }

    const now = Date.now();
    if (now < manualPanUntilRef.current) {
      return;
    }
    if (cameraPaused) {
      setCameraPaused(false);
    }

    // Gentle constant look-ahead (~100m) with ZERO zoom changes
    const aheadPos = getEndlessRoutePosition(activeRoute.points, currentDistanceKm + 0.1).point;
    map.panTo({ lat: aheadPos.lat, lng: aheadPos.lng });
  }, [
    showMap,
    activeRoute.points,
    currentDistanceKm,
    endlessPos.routeDistKm,
    currentPoint.lat,
    currentPoint.lng,
    currentHeading,
    cameraPaused,
  ]);

  // Update PR / Last / Pacer Ghost markers on Google Map
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map || !showMap) return;

    const syncGhostMarker = (
      ref: React.MutableRefObject<any>,
      pos: { lat: number; lng: number } | null,
      color: string,
      title: string
    ) => {
      if (!pos) {
        if (ref.current) {
          ref.current.setMap(null);
          ref.current = null;
        }
        return;
      }
      if (!ref.current) {
        ref.current = new gmaps.Marker({
          position: pos,
          map,
          zIndex: 20,
          title,
          icon: {
            path: gmaps.SymbolPath.CIRCLE,
            scale: 7,
            fillColor: color,
            fillOpacity: 0.92,
            strokeColor: '#0b0d10',
            strokeWeight: 2,
          },
        });
      } else {
        ref.current.setPosition(pos);
        ref.current.setMap(map);
      }
    };

    syncGhostMarker(
      prMarkerRef,
      prGhostPos ? { lat: prGhostPos.point.lat, lng: prGhostPos.point.lng } : null,
      '#fbbf24',
      'PR-Ghost (Bestzeit)'
    );
    syncGhostMarker(
      lastMarkerRef,
      lastGhostPos ? { lat: lastGhostPos.point.lat, lng: lastGhostPos.point.lng } : null,
      '#a78bfa',
      'Letzte Fahrt (Ghost)'
    );
    syncGhostMarker(
      pacerMarkerRef,
      pacerGhostPos ? { lat: pacerGhostPos.point.lat, lng: pacerGhostPos.point.lng } : null,
      '#4ade80',
      'Ziel-Pacer-Bot'
    );
  }, [showMap, prGhostPos, lastGhostPos, pacerGhostPos]);

  // Helper: map user's fixedZoom (14..18) to constant 3D helicopter range in meters (ZERO auto-zoom!)
  const range3D = useMemo(() => {
    const table: Record<number, number> = {
      13: 1200,
      14: 850,
      15: 600,
      16: 420,
      17: 280,
      18: 180,
    };
    return table[fixedZoom] ?? 420;
  }, [fixedZoom]);

  const use3DActive = showMap && is3DMode && !fallback3dNote;

  // Initialize Photorealistic 3D Helicopter Map (Google Maps maps3d) with graceful 2D fallback
  useEffect(() => {
    if (!mapsReady || !use3DActive || !map3dContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps?.importLibrary) {
      setFallback3dNote('2D aktiv (3D-Bibliothek nicht verfügbar)');
      return;
    }

    let cancelled = false;

    const init3D = async () => {
      try {
        const maps3d: any = await gmaps.importLibrary('maps3d');
        if (cancelled || !map3dContainerRef.current) return;

        const { Map3DElement, Polyline3DElement, Marker3DElement, MapMode, AltitudeMode } = maps3d;
        if (!Map3DElement) {
          setFallback3dNote('2D aktiv (3D-Modus vom Browser nicht unterstützt)');
          return;
        }

        const startPt = currentPoint || activeRoute.points[0];
        const initHeading = currentHeading;
        smoothHeadingRef.current = initHeading;

        // Clean existing 3D element if route changed
        map3dContainerRef.current.innerHTML = '';

        const map3d = new Map3DElement({
          center: { lat: startPt.lat, lng: startPt.lng, altitude: Math.max(0, startPt.eleM + 10) },
          range: range3D,
          tilt: 64,
          heading: initHeading,
          mode: MapMode?.HYBRID ?? 'HYBRID',
          defaultUIHidden: true,
        });
        map3d.style.width = '100%';
        map3d.style.height = '100%';
        map3d.style.display = 'block';

        map3d.addEventListener('gmp-error', (ev: any) => {
          if (!cancelled) {
            const detail = ev?.detail?.message || ev?.message || '';
            setFallback3dNote(
              detail
                ? `3D nicht verfügbar (${detail}) — ggf. «Map Tiles API» in Google Cloud aktivieren`
                : '«Map Tiles API» in Google Cloud Console aktivieren für 3D-Ansicht'
            );
          }
        });

        map3dContainerRef.current.appendChild(map3d);
        map3dInstanceRef.current = map3d;

        const clampMode = AltitudeMode?.CLAMP_TO_GROUND ?? 'CLAMP_TO_GROUND';

        // Full route glowing Zwift Signal Orange 3D polyline clamped to real mountain terrain
        if (Polyline3DElement && activeRoute.points.length >= 2) {
          try {
            const fullLine = new Polyline3DElement({
              strokeColor: '#fc6719',
              strokeWidth: 10,
              altitudeMode: clampMode,
              drawsOccludedSegments: true,
            });
            fullLine.coordinates = activeRoute.points.map((p) => ({
              lat: p.lat,
              lng: p.lng,
            }));
            map3d.append(fullLine);
            polyline3dRef.current = fullLine;

            const doneLine = new Polyline3DElement({
              strokeColor: '#ffb347',
              strokeWidth: 12,
              altitudeMode: clampMode,
              drawsOccludedSegments: true,
            });
            doneLine.coordinates = [
              { lat: startPt.lat, lng: startPt.lng },
              { lat: startPt.lat, lng: startPt.lng },
            ];
            map3d.append(doneLine);
            completedPolyline3dRef.current = doneLine;
          } catch (polyErr) {
            console.warn('3D Polyline init skipped:', polyErr);
          }
        }

        if (Marker3DElement) {
          try {
            const marker = new Marker3DElement({
              position: { lat: startPt.lat, lng: startPt.lng },
              altitudeMode: clampMode,
              label: 'DU',
            });
            map3d.append(marker);
            riderMarker3dRef.current = marker;
          } catch (markerErr) {
            console.warn('3D Marker init skipped:', markerErr);
          }
        }
      } catch (err: any) {
        console.warn('3D Map init failed:', err);
        if (!cancelled) {
          const msg = err?.message ? String(err.message).slice(0, 80) : '';
          setFallback3dNote(
            msg
              ? `3D-Fallback (${msg}) — ggf. «Map Tiles API» in Google Cloud aktivieren`
              : '«Map Tiles API» in Google Cloud Console aktivieren für 3D-Ansicht'
          );
        }
      }
    };

    void init3D();

    return () => {
      cancelled = true;
      if (map3dContainerRef.current) {
        map3dContainerRef.current.innerHTML = '';
      }
      map3dInstanceRef.current = null;
      polyline3dRef.current = null;
      completedPolyline3dRef.current = null;
      riderMarker3dRef.current = null;
    };
    // Intentionally re-init only when 3D mode toggles, layout switches, or activeRoute changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapsReady, use3DActive, activeRoute, isMobileKinoHud]);

  // Smooth, damped Tour-de-France Helicopter camera follow in 3D (constant range, silky heading sweep)
  useEffect(() => {
    const map3d = map3dInstanceRef.current;
    if (!use3DActive || !map3d) return;

    const prevH = smoothHeadingRef.current ?? currentHeading;
    const diff = ((currentHeading - prevH + 540) % 360) - 180;
    const nextHeading = (prevH + diff * 0.16 + 360) % 360;
    smoothHeadingRef.current = nextHeading;

    // Gentle look-ahead (~80m) so rider sees the upcoming Alpine switchback
    const aheadPt = getEndlessRoutePosition(activeRoute.points, currentDistanceKm + 0.08).point;
    map3d.center = {
      lat: aheadPt.lat,
      lng: aheadPt.lng,
      altitude: Math.max(0, aheadPt.eleM + 10),
    };
    map3d.heading = nextHeading;
    map3d.tilt = 64;
    map3d.range = range3D;

    if (riderMarker3dRef.current) {
      riderMarker3dRef.current.position = {
        lat: currentPoint.lat,
        lng: currentPoint.lng,
        altitude: 0,
      };
    }

    if (completedPolyline3dRef.current && activeRoute.points.length > 1) {
      const donePts = activeRoute.points
        .filter((p) => p.distKm <= endlessPos.routeDistKm)
        .map((p) => ({ lat: p.lat, lng: p.lng, altitude: 0 }));
      donePts.push({ lat: currentPoint.lat, lng: currentPoint.lng, altitude: 0 });
      completedPolyline3dRef.current.coordinates = donePts;
    }
  }, [
    use3DActive,
    activeRoute.points,
    currentDistanceKm,
    endlessPos.routeDistKm,
    currentPoint.lat,
    currentPoint.lng,
    currentHeading,
    range3D,
  ]);

  // ClimbPro Grade-Colored Elevation Profile SVG
  const minEle = Math.min(...activeRoute.points.map((p) => p.eleM));
  const maxEle = Math.max(...activeRoute.points.map((p) => p.eleM));
  const eleSpan = Math.max(40, maxEle - minEle);
  const maxDist = Math.max(1, activeRoute.points[activeRoute.points.length - 1]?.distKm ?? 1);
  const W = 600;
  const H = kinoHud ? 84 : compact ? 58 : 74;

  // Per-kilometer Tour-de-France breakdown (ONLY for Free Ride / SIM — max 10 visible, ZERO scrollbar!)
  const kmSegments = useMemo(() => {
    const totalFullKm = Math.max(1, Math.ceil(maxDist));
    const list: Array<{ km: number; avgGradePct: number; color: string }> = [];
    for (let k = 1; k <= totalFullKm; k++) {
      const startKm = k - 1;
      const endKm = Math.min(maxDist, k);
      const ptsInKm = activeRoute.points.filter((p) => p.distKm >= startKm && p.distKm <= endKm);
      let avgGrade = 0;
      if (ptsInKm.length >= 2) {
        const dEle = ptsInKm[ptsInKm.length - 1].eleM - ptsInKm[0].eleM;
        const dDistM = Math.max(50, (ptsInKm[ptsInKm.length - 1].distKm - ptsInKm[0].distKm) * 1000);
        avgGrade = Number(((dEle / dDistM) * 100).toFixed(1));
      } else {
        const nearest = activeRoute.points.find((p) => p.distKm >= startKm) ?? activeRoute.points[0];
        avgGrade = nearest?.gradePct ?? 0;
      }
      list.push({ km: k, avgGradePct: avgGrade, color: getGradeColor(avgGrade) });
    }
    return list;
  }, [activeRoute.points, maxDist]);

  const routeProgressPct = Math.min(100, Math.round((endlessPos.routeDistKm / Math.max(0.1, maxDist)) * 100));
  const remainingKm = Math.max(0, maxDist - endlessPos.routeDistKm);
  const summitEleM = activeRoute.points[activeRoute.points.length - 1]?.eleM ?? maxEle;
  const remainingEleM = Math.max(0, Math.round(summitEleM - currentPoint.eleM));
  const currentKmIndex = Math.max(1, Math.floor(endlessPos.routeDistKm) + 1);

  // Sliding 10-km window (no horizontal scrollbar!): 1 previous completed + current + next 8
  const visibleKmWindow = useMemo(() => {
    const startIdx = Math.max(0, Math.min(Math.max(0, kmSegments.length - 10), currentKmIndex - 2));
    return kmSegments.slice(startIdx, startIdx + 10);
  }, [kmSegments, currentKmIndex]);

  const toSvgPt = (distKm: number, eleM: number) => ({
    x: Math.min(W, Math.max(0, (distKm / maxDist) * W)),
    y: H - 6 - ((eleM - minEle) / eleSpan) * (H - 14),
  });

  const coloredSegments = useMemo(() => {
    const segs: Array<{ poly: string; line: string; color: string }> = [];
    for (let i = 0; i < activeRoute.points.length - 1; i++) {
      const a = activeRoute.points[i];
      const b = activeRoute.points[i + 1];
      const pa = toSvgPt(a.distKm, a.eleM);
      const pb = toSvgPt(b.distKm, b.eleM);
      const color = getGradeColor(b.gradePct);
      segs.push({
        poly: `M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)} L ${pb.x.toFixed(
          1
        )} ${H} L ${pa.x.toFixed(1)} ${H} Z`,
        line: `M ${pa.x.toFixed(1)} ${pa.y.toFixed(1)} L ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`,
        color,
      });
    }
    return segs;
  }, [activeRoute.points, maxDist, minEle, eleSpan, H]);

  const riderSvg = toSvgPt(endlessPos.routeDistKm, currentPoint.eleM);
  const prSvg = prGhostPos ? toSvgPt(prGhostPos.routeDistKm, prGhostPos.point.eleM) : null;
  const lastSvg = lastGhostPos ? toSvgPt(lastGhostPos.routeDistKm, lastGhostPos.point.eleM) : null;
  const pacerSvg = pacerGhostPos ? toSvgPt(pacerGhostPos.routeDistKm, pacerGhostPos.point.eleM) : null;

  const gradeBadgeColor = getGradeColor(currentGradePct);
  const stageHeight = kinoHud ? '100%' : compact ? 240 : 340;
  const showStructuredHud = Boolean(hudWorkout && !isFreeRide && controlMode === 'erg');
  const activeInterval = showStructuredHud
    ? hudWorkout!.intervals[hudWorkout!.activeIntervalIndex] ?? hudWorkout!.intervals[0]
    : null;
  const activeIntervalPct =
    hudWorkout && hudWorkout.intervalDurationSec > 0
      ? Math.min(100, Math.round((hudWorkout.intervalElapsedSec / hudWorkout.intervalDurationSec) * 100))
      : 0;

  // ==================== DEDICATED SMARTPHONE QUERFORMAT (LANDSCAPE) & PORTRAIT HUD ====================
  if (isMobileKinoHud && hudTelemetry) {
    const activeTab = !showStructuredHud && mobileTab === 'phases' ? 'split' : mobileTab;
    const hrGuardLowered = hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct < 100;
    const hasErgBias = hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct !== 100;
    const onPowerTarget =
      showStructuredHud &&
      hudTelemetry.targetWatts > 0 &&
      Math.abs(hudTelemetry.powerWatts - hudTelemetry.targetWatts) <=
        Math.max(10, hudTelemetry.targetWatts * 0.06);
    const onCadenceTarget =
      showStructuredHud &&
      Boolean(hudWorkout?.targetCadenceRpm) &&
      Math.abs(hudTelemetry.cadenceRpm - (hudWorkout?.targetCadenceRpm ?? 0)) <= 5;
    const activeZoneColor = activeInterval ? getZoneColor(activeInterval.zone) : '#fc6719';
    const showRightPane = activeTab !== 'data';
    const showMapInsideRight = activeTab === 'split' && showMap;

    const renderMobilePhasesList = () => {
      if (!showStructuredHud || !hudWorkout) return null;
      return (
        <div
          style={{
            flex: '1 1 0%',
            minHeight: 0,
            borderRadius: 12,
            background: 'rgba(14, 17, 23, 0.94)',
            border: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '6px 10px',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--text-secondary)',
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {hudWorkout.workoutTitle}
            </span>
            <span className="mono" style={{ color: '#38bdf8' }}>
              {hudWorkout.workoutProgressPct}%
            </span>
          </div>
          <div style={{ height: 3, background: 'rgba(255,255,255,0.08)', flexShrink: 0 }}>
            <div
              style={{
                width: `${hudWorkout.workoutProgressPct}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #38bdf8 0%, #4ade80 100%)',
              }}
            />
          </div>
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '5px 7px',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {hudWorkout.intervals.map((iv, idx) => {
              const isDone = idx < hudWorkout.activeIntervalIndex;
              const isActive = idx === hudWorkout.activeIntervalIndex;
              const ivWatts = Math.round(hudWorkout.ftp * iv.targetFtpPct);
              const hasRamp =
                iv.startFtpPct !== undefined &&
                iv.endFtpPct !== undefined &&
                Math.abs(iv.startFtpPct - iv.endFtpPct) >= 0.03;
              const ivStartWatts = hasRamp ? Math.round(hudWorkout.ftp * iv.startFtpPct!) : ivWatts;
              const ivEndWatts = hasRamp ? Math.round(hudWorkout.ftp * iv.endFtpPct!) : ivWatts;
              const zCol = getZoneColor(iv.zone);
              const starVal = hudWorkout.intervalStars?.[idx];
              return (
                <div
                  key={iv.id}
                  className="mono"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '5px 8px',
                    borderRadius: 8,
                    fontSize: 11,
                    background: isActive
                      ? `${zCol}26`
                      : isDone
                      ? starVal && starVal >= 1
                        ? 'rgba(251, 191, 36, 0.12)'
                        : 'rgba(34, 197, 94, 0.08)'
                      : 'rgba(255,255,255,0.03)',
                    border: isActive
                      ? `1px solid ${zCol}`
                      : '1px solid rgba(255,255,255,0.06)',
                    opacity: isDone ? 0.8 : 1,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span
                      style={{
                        width: 5,
                        height: 16,
                        borderRadius: 3,
                        background: isDone ? (starVal && starVal >= 1 ? '#fbbf24' : '#22c55e') : zCol,
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          color: isActive ? '#ffffff' : 'var(--text-primary)',
                          fontWeight: isActive ? 700 : 500,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {isDone
                          ? starVal === 1
                            ? '★ '
                            : starVal === 0.5
                            ? '½★ '
                            : '✓ '
                          : isActive
                          ? '▶ '
                          : ''}
                        {iv.name}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>
                        {formatClock(iv.durationSec)}
                        {iv.cadenceTarget ? ` · ${iv.cadenceTarget} rpm` : ''}
                      </div>
                    </div>
                  </div>
                  <strong
                    style={{
                      color:
                        isDone && starVal && starVal >= 0.5
                          ? '#fbbf24'
                          : isActive
                          ? zCol
                          : 'var(--text-secondary)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {hasRamp ? `${ivStartWatts}→${ivEndWatts} W` : `${ivWatts} W`}
                  </strong>
                </div>
              );
            })}
          </div>
        </div>
      );
    };

    const renderCompactElevationSvg = () => (
      <div
        style={{
          padding: '6px 8px 4px',
          borderRadius: 10,
          background: 'rgba(14, 17, 23, 0.92)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 48, display: 'block' }}>
          {coloredSegments.map((seg, idx) => (
            <g key={idx}>
              <path d={seg.poly} fill={seg.color} fillOpacity="0.28" />
              <path d={seg.line} fill="none" stroke={seg.color} strokeWidth="2.4" />
            </g>
          ))}
          <line
            x1={riderSvg.x}
            y1={0}
            x2={riderSvg.x}
            y2={H}
            stroke="rgba(255,255,255,0.45)"
            strokeDasharray="3 3"
          />
          <circle cx={riderSvg.x} cy={riderSvg.y} r="5.5" fill="#38bdf8" stroke="#ffffff" strokeWidth="2" />
        </svg>
        <div
          className="mono"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 10,
            color: 'var(--text-tertiary)',
            marginTop: 2,
          }}
        >
          <span>{endlessPos.routeDistKm.toFixed(1)} / {activeRoute.distanceKm} km</span>
          <span>{currentPoint.eleM} m ü. M.</span>
        </div>
      </div>
    );

    return (
      <div
        className="mobile-kino-hud"
        style={{
          position: 'fixed',
          inset: 0,
          height: '100dvh',
          zIndex: 1000,
          background: '#090b0f',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        {/* 1. ULTRA-SLIM SINGLE-ROW TOP BAR */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '5px 10px',
            background: 'rgba(13, 16, 22, 0.96)',
            borderBottom: '1px solid rgba(255,255,255,0.09)',
            flexShrink: 0,
            minHeight: 38,
          }}
        >
          {/* Left: Route + Grade */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: '1 1 0%' }}>
            <strong
              style={{
                fontSize: 12.5,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                color: '#f8fafc',
              }}
            >
              {activeRoute.name}
            </strong>
            <span
              className="mono"
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 999,
                background: `${gradeBadgeColor}22`,
                color: gradeBadgeColor,
                border: `1px solid ${gradeBadgeColor}55`,
                flexShrink: 0,
              }}
            >
              {currentGradePct >= 0 ? `+${currentGradePct.toFixed(1)}%` : `${currentGradePct.toFixed(1)}%`}
            </span>
          </div>

          {/* Center: Instant View Tabs (Split / Daten / Phasen) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'split' ? 'btn-accent' : 'btn-ghost'}`}
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => setMobileTab('split')}
            >
              Split
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'data' ? 'btn-accent' : 'btn-ghost'}`}
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => setMobileTab('data')}
            >
              Daten
            </button>
            {showStructuredHud && (
              <button
                type="button"
                className={`btn btn-sm ${activeTab === 'phases' ? 'btn-accent' : 'btn-ghost'}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => setMobileTab('phases')}
              >
                Phasen
              </button>
            )}
          </div>

          {/* Right: 2D/3D + Map Toggle + Exit */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {activeTab === 'split' && showMap && (
              <button
                type="button"
                className={`btn btn-sm ${use3DActive ? 'btn-accent' : 'btn-secondary'}`}
                style={{ padding: '3px 7px', fontSize: 10.5 }}
                onClick={toggle3DMode}
                title="Zwischen 2D-Satellitenkarte und 3D-Helikopter umschalten"
              >
                {use3DActive ? '3D' : '2D'}
              </button>
            )}
            {activeTab === 'split' && (
              <button
                type="button"
                className={`btn btn-sm ${effectiveView === 'satellite' ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ padding: '3px 7px', fontSize: 10.5 }}
                onClick={() => onChangeViewMode(effectiveView === 'satellite' ? 'off' : 'satellite')}
                title={effectiveView === 'satellite' ? 'Karte ausblenden' : 'Karte einblenden'}
              >
                {effectiveView === 'satellite' ? <Globe2 size={12} /> : <EyeOff size={12} />}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => onChangeKinoHud(false)}
              title="HUD-Vollbild verlassen"
            >
              <Minimize2 size={12} />
            </button>
          </div>
        </div>

        {/* 2. NON-OVERLAPPING LIVE COACH / HF-GUARD BANNER (when speaking or warning) */}
        {coachBannerText && (
          <div
            style={{
              padding: '4px 12px',
              background: coachBannerText.includes('HF-Guard')
                ? 'linear-gradient(90deg, rgba(245, 158, 11, 0.28), rgba(14, 17, 23, 0.96))'
                : 'linear-gradient(90deg, rgba(252, 103, 25, 0.24), rgba(14, 17, 23, 0.96))',
              borderBottom: coachBannerText.includes('HF-Guard')
                ? '1px solid rgba(245, 158, 11, 0.45)'
                : '1px solid rgba(252, 103, 25, 0.4)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 11.5,
              fontWeight: 600,
              color: '#f8fafc',
              flexShrink: 0,
            }}
          >
            <span
              className="mono"
              style={{
                fontSize: 9.5,
                fontWeight: 800,
                padding: '1px 6px',
                borderRadius: 999,
                background: coachBannerText.includes('HF-Guard') ? '#f59e0b' : '#fc6719',
                color: '#0b0d10',
                flexShrink: 0,
              }}
            >
              COACH
            </span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {coachBannerText}
            </span>
          </div>
        )}

        {/* 3. MAIN WORKSPACE: 2-COLUMN LANDSCAPE (OR STACKED PORTRAIT) — ZERO OVERLAPS */}
        <div
          style={{
            flex: '1 1 0%',
            minHeight: 0,
            display: 'flex',
            flexDirection: isPhoneLandscape ? 'row' : 'column',
            gap: 8,
            padding: '6px 10px',
            overflow: 'hidden',
          }}
        >
          {/* LEFT PANE: BIKE-COMPUTER LIVE METRICS CORE */}
          <div
            style={{
              flex:
                activeTab === 'data'
                  ? '1 1 100%'
                  : isPhoneLandscape
                  ? '0 0 46%'
                  : '0 0 auto',
              minWidth: isPhoneLandscape && activeTab !== 'data' ? 268 : 0,
              maxWidth: isPhoneLandscape && activeTab !== 'data' ? 430 : undefined,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              justifyContent: 'space-between',
              minHeight: 0,
              overflowY: activeTab === 'data' ? 'auto' : 'hidden',
            }}
          >
            {/* Hero Power Card */}
            <div
              style={{
                padding: isPhoneLandscape ? '7px 12px' : '10px 14px',
                borderRadius: 12,
                background: 'linear-gradient(145deg, rgba(252, 103, 25, 0.2), rgba(14, 17, 23, 0.96))',
                border: '1.5px solid rgba(252, 103, 25, 0.72)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <div className="mono" style={{ fontSize: 9.5, color: '#ff9c63', fontWeight: 700, letterSpacing: '0.07em' }}>
                  LEISTUNG
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                  <span
                    className="display"
                    style={{
                      fontSize: isPhoneLandscape ? 'clamp(36px, 11vh, 52px)' : 54,
                      fontWeight: 900,
                      fontStyle: 'italic',
                      lineHeight: 0.92,
                      color: '#ffffff',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {hudTelemetry.powerWatts}
                  </span>
                  <span className="mono" style={{ fontSize: 13, fontWeight: 800, color: '#fc6719' }}>
                    W
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                {showStructuredHud && hudTelemetry.targetWatts > 0 ? (
                  <span
                    className="mono"
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: 8,
                      background: onPowerTarget ? 'rgba(34, 197, 94, 0.18)' : 'rgba(255,255,255,0.06)',
                      border: `1px solid ${onPowerTarget ? 'rgba(34, 197, 94, 0.5)' : 'rgba(255,255,255,0.14)'}`,
                      color: onPowerTarget ? '#4ade80' : '#fbbf24',
                    }}
                  >
                    Ziel {hudTelemetry.targetWatts} W
                  </span>
                ) : (
                  <span className="mono" style={{ fontSize: 11.5, color: '#38bdf8', fontWeight: 700 }}>
                    {hudTelemetry.speedKmh.toFixed(1)} km/h
                  </span>
                )}

                {showStructuredHud && hasErgBias && (
                  <span
                    className="mono"
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: hrGuardLowered ? 'rgba(245, 158, 11, 0.24)' : 'rgba(34, 197, 94, 0.2)',
                      border: `1px solid ${hrGuardLowered ? '#f59e0b' : '#22c55e'}`,
                      color: hrGuardLowered ? '#fde68a' : '#86efac',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <ShieldCheck size={11} />
                    {hudTelemetry.ergBiasPct}%
                    {hudTelemetry.plannedTargetWatts &&
                    hudTelemetry.plannedTargetWatts !== hudTelemetry.targetWatts
                      ? ` (statt ${hudTelemetry.plannedTargetWatts})`
                      : ''}
                  </span>
                )}
              </div>
            </div>

            {/* 3-Tile Live Metrics Row: PULS · RPM · ZEIT */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              {/* HR Tile */}
              <div
                style={{
                  padding: '6px 8px',
                  borderRadius: 10,
                  background: hrGuardLowered ? 'rgba(245, 158, 11, 0.16)' : 'rgba(14, 17, 23, 0.94)',
                  border: hrGuardLowered
                    ? '1.5px solid rgba(245, 158, 11, 0.75)'
                    : '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                  <span className="mono" style={{ fontSize: 9, color: hrGuardLowered ? '#fcd34d' : 'var(--text-tertiary)', fontWeight: 700 }}>
                    PULS
                  </span>
                  {showStructuredHud && hudTelemetry.hrGuardAuto && hudTelemetry.z2HrCeiling && (
                    <span className="mono" style={{ fontSize: 8.5, fontWeight: 700, color: hrGuardLowered ? '#fcd34d' : '#4ade80' }}>
                      {hrGuardLowered ? `GUARD` : `≤${hudTelemetry.z2HrCeiling}`}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 3, marginTop: 1 }}>
                  <span
                    className="display"
                    style={{
                      fontSize: isPhoneLandscape ? 'clamp(22px, 6.5vh, 30px)' : 30,
                      fontWeight: 800,
                      fontStyle: 'italic',
                      lineHeight: 1,
                      color: hrGuardLowered ? '#fcd34d' : '#f87171',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {hudTelemetry.heartRateBpm || '–'}
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>bpm</span>
                </div>
              </div>

              {/* Cadence Tile */}
              <div
                style={{
                  padding: '6px 8px',
                  borderRadius: 10,
                  background: 'rgba(14, 17, 23, 0.94)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                  <span className="mono" style={{ fontSize: 9, color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    RPM
                  </span>
                  {showStructuredHud && hudWorkout && hudWorkout.targetCadenceRpm > 0 && (
                    <span className="mono" style={{ fontSize: 8.5, fontWeight: 700, color: onCadenceTarget ? '#4ade80' : '#fbbf24' }}>
                      Ziel {hudWorkout.targetCadenceRpm}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 3, marginTop: 1 }}>
                  <span
                    className="display"
                    style={{
                      fontSize: isPhoneLandscape ? 'clamp(22px, 6.5vh, 30px)' : 30,
                      fontWeight: 800,
                      fontStyle: 'italic',
                      lineHeight: 1,
                      color: '#f8fafc',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {hudTelemetry.cadenceRpm}
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>rpm</span>
                </div>
              </div>

              {/* Clock Tile */}
              <div
                style={{
                  padding: '6px 8px',
                  borderRadius: 10,
                  background: 'rgba(14, 17, 23, 0.94)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                  <span className="mono" style={{ fontSize: 9, color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    ZEIT
                  </span>
                  {showStructuredHud && hudWorkout && (
                    <span className="mono" style={{ fontSize: 8.5, color: '#38bdf8', fontWeight: 700 }}>
                      -{formatClock(hudWorkout.remainingWorkoutSec)}
                    </span>
                  )}
                </div>
                <div
                  className="display"
                  style={{
                    fontSize: isPhoneLandscape ? 'clamp(20px, 6vh, 27px)' : 27,
                    fontWeight: 800,
                    fontStyle: 'italic',
                    lineHeight: 1.05,
                    color: '#f8fafc',
                    fontVariantNumeric: 'tabular-nums',
                    marginTop: 1,
                  }}
                >
                  {formatClock(hudTelemetry.elapsedSec)}
                </div>
              </div>
            </div>

            {/* Active Interval Phase & Countdown Card (Structured) OR Free Ride Speed/Distance Card */}
            {showStructuredHud && hudWorkout && activeInterval ? (
              <div
                style={{
                  padding: '7px 10px',
                  borderRadius: 11,
                  background: 'rgba(14, 17, 23, 0.94)',
                  border: `1.5px solid ${activeZoneColor}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="mono"
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        color: activeZoneColor,
                        letterSpacing: '0.06em',
                      }}
                    >
                      PHASE {hudWorkout.activeIntervalIndex + 1}/{hudWorkout.intervals.length} · ZONE {activeInterval.zone}
                    </div>
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 800,
                        color: '#ffffff',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeInterval.name}
                    </div>
                  </div>
                  <div
                    className="display"
                    style={{
                      fontSize: isPhoneLandscape ? 'clamp(26px, 7.5vh, 34px)' : 34,
                      fontWeight: 900,
                      fontStyle: 'italic',
                      lineHeight: 0.95,
                      color: '#ffffff',
                      fontVariantNumeric: 'tabular-nums',
                      flexShrink: 0,
                    }}
                  >
                    {formatClock(hudWorkout.intervalRemainingSec)}
                  </div>
                </div>

                {/* Live Interval Progress Bar */}
                <div style={{ height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${activeIntervalPct}%`,
                      height: '100%',
                      borderRadius: 999,
                      background: activeZoneColor,
                      transition: 'width 0.4s linear',
                    }}
                  />
                </div>

                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 10.5,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>
                    {(hudTelemetry.distanceKm ?? currentDistanceKm).toFixed(1)} km · {hudTelemetry.speedKmh.toFixed(1)} km/h
                  </span>
                  {hudWorkout.activeIntervalAccuracyPct !== undefined && (
                    <span style={{ color: hudWorkout.activeIntervalAccuracyPct >= 80 ? '#fbbf24' : 'var(--text-tertiary)', fontWeight: 700 }}>
                      ★ {hudWorkout.activeIntervalAccuracyPct} %
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div
                className="mono"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                <div style={{ padding: '6px 8px', borderRadius: 10, background: 'rgba(14, 17, 23, 0.94)', border: '1px solid rgba(255,255,255,0.09)' }}>
                  <div style={{ fontSize: 9, color: 'var(--text-tertiary)' }}>SPEED</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#38bdf8' }}>{hudTelemetry.speedKmh.toFixed(1)} km/h</div>
                </div>
                <div style={{ padding: '6px 8px', borderRadius: 10, background: 'rgba(14, 17, 23, 0.94)', border: '1px solid rgba(255,255,255,0.09)' }}>
                  <div style={{ fontSize: 9, color: 'var(--text-tertiary)' }}>DISTANZ</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#f8fafc' }}>{(hudTelemetry.distanceKm ?? currentDistanceKm).toFixed(1)} km</div>
                </div>
                <div style={{ padding: '6px 8px', borderRadius: 10, background: 'rgba(14, 17, 23, 0.94)', border: '1px solid rgba(255,255,255,0.09)' }}>
                  <div style={{ fontSize: 9, color: 'var(--text-tertiary)' }}>HÖHE</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#4ade80' }}>{Math.round(hudTelemetry.elevationGainM ?? 0)} hm</div>
                </div>
              </div>
            )}

            {/* In full-width Daten mode: show live workout bars or elevation profile directly */}
            {activeTab === 'data' && (
              <div style={{ flexShrink: 0 }}>
                {hudWorkoutSlot ? (
                  <div
                    style={{
                      padding: '6px 8px',
                      borderRadius: 10,
                      background: 'rgba(14, 17, 23, 0.92)',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    {hudWorkoutSlot}
                  </div>
                ) : (
                  renderCompactElevationSvg()
                )}
              </div>
            )}
          </div>

          {/* RIGHT PANE (LIVE MAP + WORKOUT BARS OR PHASES LIST — KEPT MOUNTED FOR GOOGLE MAPS STABILITY) */}
          <div
            style={{
              flex: '1 1 0%',
              minWidth: 0,
              minHeight: 0,
              display: showRightPane ? 'flex' : 'none',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {/* Unobstructed Live Google Map / 3D Helicopter Stage */}
            <div
              style={{
                position: 'relative',
                flex: '1 1 0%',
                minHeight: isPhonePortrait ? 180 : 0,
                borderRadius: 12,
                overflow: 'hidden',
                background: '#0e1014',
                border: '1px solid rgba(255,255,255,0.1)',
                display: showMapInsideRight ? 'block' : 'none',
              }}
            >
              {!apiKey ? (
                <div style={{ padding: 16, textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                  Google Maps API-Key in den Einstellungen hinterlegen.
                </div>
              ) : mapsError ? (
                <div style={{ padding: 16, textAlign: 'center', fontSize: 12, color: '#fca5a5' }}>{mapsError}</div>
              ) : (
                <>
                  <div
                    ref={mapContainerRef}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      visibility: use3DActive ? 'hidden' : 'visible',
                    }}
                  />
                  <div
                    ref={map3dContainerRef}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      display: use3DActive ? 'block' : 'none',
                    }}
                  />
                  {!use3DActive && cameraPaused && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ position: 'absolute', bottom: 8, right: 8, zIndex: 18, padding: '4px 9px', fontSize: 11 }}
                      onClick={() => {
                        manualPanUntilRef.current = 0;
                        setCameraPaused(false);
                        if (mapInstanceRef.current) {
                          const aheadPos = getEndlessRoutePosition(
                            activeRoute.points,
                            currentDistanceKm + 0.1
                          ).point;
                          mapInstanceRef.current.panTo({ lat: aheadPos.lat, lng: aheadPos.lng });
                        }
                      }}
                    >
                      Zentrieren
                    </button>
                  )}
                </>
              )}

              {/* Compact Gold Star Award Banner inside Map Top */}
              {hudWorkout?.starBanner && (
                <div
                  className="mono"
                  style={{
                    position: 'absolute',
                    top: 8,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 24,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: 'rgba(11, 13, 16, 0.9)',
                    border: '1px solid rgba(251, 191, 36, 0.65)',
                    color: '#fef08a',
                    fontSize: 10.5,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                  }}
                >
                  {hudWorkout.starBanner.stars >= 1 ? '★' : '½★'} {hudWorkout.starBanner.title} ({hudWorkout.starBanner.accuracyPct}%)
                </div>
              )}
            </div>

            {/* Phases List when Phasen tab is active OR when map is turned off during structured ride */}
            {(activeTab === 'phases' || (activeTab === 'split' && !showMap && showStructuredHud)) &&
              renderMobilePhasesList()}

            {/* Free Ride Elevation fallback when map is turned off in Split */}
            {activeTab === 'split' && !showMap && !showStructuredHud && renderCompactElevationSvg()}

            {/* Compact Live Workout Bars docked right below Map in Split mode */}
            {activeTab === 'split' && hudWorkoutSlot && (
              <div
                style={{
                  padding: '5px 8px 3px',
                  borderRadius: 10,
                  background: 'rgba(14, 17, 23, 0.94)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  flexShrink: 0,
                }}
              >
                {hudWorkoutSlot}
              </div>
            )}
          </div>
        </div>

        {/* 4. THUMB-FRIENDLY BOTTOM CONTROL DOCK */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '5px 10px 6px',
            background: 'rgba(13, 16, 22, 0.97)',
            borderTop: '1px solid rgba(255,255,255,0.09)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${hudTelemetry.isRunning ? 'btn-secondary' : 'btn-accent'}`}
              style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700 }}
              onClick={hudTelemetry.onTogglePlay}
            >
              {hudTelemetry.isRunning ? <Pause size={14} /> : <Play size={14} />}
              {hudTelemetry.isRunning ? 'Pause' : 'Start'}
            </button>

            {hudTelemetry.onAskCoachVoice && hudTelemetry.speechSupported && (
              <button
                type="button"
                className={`btn btn-sm ${
                  hudTelemetry.coachListening ? 'btn-danger' : hudTelemetry.coachThinking ? 'btn-accent' : 'btn-secondary'
                }`}
                style={{ padding: '6px 10px', fontSize: 12 }}
                onClick={hudTelemetry.onAskCoachVoice}
                disabled={hudTelemetry.coachThinking}
              >
                {hudTelemetry.coachListening ? <MicOff size={14} /> : <Mic size={14} color="#fc6719" />}
                {hudTelemetry.coachListening ? 'Hört…' : hudTelemetry.coachThinking ? 'Denkt…' : 'Coach'}
              </button>
            )}

            <button
              type="button"
              className={`btn btn-sm ${hudTelemetry.audioEnabled ? 'btn-secondary' : 'btn-ghost'}`}
              style={{ padding: '6px 9px', fontSize: 12 }}
              onClick={hudTelemetry.onToggleAudio}
              title={hudTelemetry.audioEnabled ? 'Audio-Coach stumm schalten' : 'Audio-Coach aktivieren'}
            >
              {hudTelemetry.audioEnabled ? <Volume2 size={14} color="#fc6719" /> : <VolumeX size={14} />}
            </button>
          </div>

          {/* Center: Quick Map Zoom in Split Mode */}
          {showMapInsideRight && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 7px' }}
                onClick={() => setFixedZoom((z) => Math.max(13, z - 1))}
                aria-label="Herauszoomen"
              >
                <Minus size={13} />
              </button>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-tertiary)', minWidth: 26, textAlign: 'center' }}>
                Z{fixedZoom}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 7px' }}
                onClick={() => setFixedZoom((z) => Math.min(18, z + 1))}
                aria-label="Heranzoomen"
              >
                <Plus size={13} />
              </button>
            </div>
          )}

          {hudTelemetry.onRequestFinish && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              style={{ padding: '6px 12px', fontSize: 12, fontWeight: 700 }}
              onClick={hudTelemetry.onRequestFinish}
            >
              <Square size={12} />
              Beenden
            </button>
          )}
        </div>

        {/* Wait-for-Pedaling Overlay (Mobile-optimized) */}
        {hudTelemetry.waitingForPedal && !hudTelemetry.isRunning && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 35,
              background: 'rgba(7, 10, 15, 0.72)',
              backdropFilter: 'blur(6px)',
              display: 'grid',
              placeItems: 'center',
              padding: 16,
            }}
          >
            <div
              style={{
                padding: '14px 18px',
                borderRadius: 14,
                background: 'rgba(13, 17, 24, 0.96)',
                border: '1.5px solid rgba(56, 189, 248, 0.55)',
                maxWidth: 400,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <div className="mono" style={{ fontSize: 10.5, fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase' }}>
                Bereit zum Start
              </div>
              <strong style={{ fontSize: 15, color: '#f8fafc' }}>
                Tritt in die Pedale — Zeit &amp; Coach starten automatisch
              </strong>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                style={{ marginTop: 4 }}
                onClick={hudTelemetry.onTogglePlay}
              >
                <Play size={13} /> Sofort starten
              </button>
            </div>
          </div>
        )}

        {/* Workout Complete Overlay (Scrollable for 360px landscape phones!) */}
        {workoutCompleteOverlay && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 45,
              background: 'rgba(7, 10, 15, 0.8)',
              backdropFilter: 'blur(6px)',
              display: 'grid',
              placeItems: 'center',
              padding: 10,
            }}
          >
            <div
              className="surface-card"
              style={{
                width: '100%',
                maxWidth: 520,
                maxHeight: 'calc(100dvh - 20px)',
                overflowY: 'auto',
                padding: 16,
                borderColor: 'rgba(74, 222, 128, 0.55)',
                background: 'rgba(13, 18, 28, 0.98)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#4ade80', textTransform: 'uppercase' }}>
                    Training abgeschlossen ✓
                  </div>
                  <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>{workoutCompleteOverlay.workoutTitle}</h3>
                </div>
                {workoutCompleteOverlay.maxStars !== undefined && workoutCompleteOverlay.maxStars > 0 && (
                  <span className="tag tag-amber mono">
                    ★ {workoutCompleteOverlay.starsEarned ?? 0}/{workoutCompleteOverlay.maxStars}
                  </span>
                )}
              </div>

              <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                {[
                  { label: 'Dauer', value: `${workoutCompleteOverlay.durationMin} min` },
                  { label: 'Ø Watt / NP', value: `${workoutCompleteOverlay.avgPower}/${workoutCompleteOverlay.normalizedPower} W` },
                  { label: 'Ø Puls / TSS', value: `${workoutCompleteOverlay.avgHr || '–'} · ${workoutCompleteOverlay.tss}` },
                ].map((st) => (
                  <div key={st.label} style={{ padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)' }}>
                    <div style={{ fontSize: 9.5, color: 'var(--text-tertiary)' }}>{st.label}</div>
                    <div style={{ fontSize: 12.5, fontWeight: 700 }}>{st.value}</div>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                <strong style={{ color: '#38bdf8' }}>Coach:</strong>{' '}
                {workoutCompleteOverlay.coachLoading
                  ? 'Analysiere deine Fahrt...'
                  : workoutCompleteOverlay.coachSummary || 'Sauber durchgezogen!'}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ flex: '1 1 140px' }}
                  onClick={workoutCompleteOverlay.onContinueRiding}
                >
                  <Play size={13} /> Weiterfahren
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flex: '1 1 160px' }}
                  onClick={workoutCompleteOverlay.onFinishAndSave}
                >
                  <Check size={13} /> Beenden &amp; speichern
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="surface-card"
      style={
        kinoHud
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              borderRadius: 0,
              padding: 0,
              overflow: 'hidden',
              background: '#0b0d10',
              display: 'flex',
              flexDirection: 'column',
            }
          : { padding: 0, overflow: 'hidden' }
      }
    >
      {/* Top Route & Controls Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: kinoHud ? '8px 14px' : '12px 16px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(11, 13, 16, 0.94)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5 }}>{activeRoute.name}</strong>
          <span
            className="mono"
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 999,
              background: `${gradeBadgeColor}22`,
              color: gradeBadgeColor,
              border: `1px solid ${gradeBadgeColor}55`,
            }}
          >
            {currentGradePct >= 0 ? `+${currentGradePct.toFixed(1)}%` : `${currentGradePct.toFixed(1)}%`}
            {controlMode === 'sim' && effectiveGradePct !== undefined && effectiveGradePct !== currentGradePct
              ? ` (Trainer ${effectiveGradePct.toFixed(1)}%)`
              : ''}
          </span>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            {currentPoint.eleM} m ü. M.
          </span>
          {weather && (
            <span
              className="mono"
              title="Reine Live-Wetterinfo vom Pass (kein Einfluss auf deinen Rollentrainer)"
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.06)',
                color: 'var(--text-secondary)',
              }}
            >
              {weather.icon} {weather.tempC}°C · {weather.label}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {/* Manual Fixed-Zoom Controls (no auto-zoom ever!) */}
          {showMap && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginRight: 4 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 6px' }}
                onClick={() => setFixedZoom((z) => Math.max(13, z - 1))}
                title="Karte weiter rauszoomen (fixer Massstab)"
                aria-label="Herauszoomen"
              >
                <Minus size={13} />
              </button>
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-tertiary)', minWidth: 28, textAlign: 'center' }}>
                Z{fixedZoom}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '4px 6px' }}
                onClick={() => setFixedZoom((z) => Math.min(18, z + 1))}
                title="Karte näher ranzoomen (fixer Massstab)"
                aria-label="Heranzoomen"
              >
                <Plus size={13} />
              </button>
            </div>
          )}

          {showMap && (
            <button
              type="button"
              className={`btn btn-sm ${use3DActive ? 'btn-accent' : 'btn-secondary'}`}
              onClick={toggle3DMode}
              title={
                fallback3dNote
                  ? fallback3dNote
                  : use3DActive
                  ? 'Auf klassische 2D-Satellitenkarte wechseln'
                  : 'Echte 3D-Helikopter-Ansicht (Google Photorealistic 3D) aktivieren'
              }
              style={{ padding: '5px 9px', fontSize: 11.5 }}
            >
              <Globe2 size={13} />
              {use3DActive ? '3D Helikopter' : '2D Karte'}
            </button>
          )}

          {(
            [
              { id: 'satellite', label: 'Karte', icon: <Globe2 size={13} /> },
              { id: 'off', label: 'Aus', icon: <EyeOff size={13} /> },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`btn btn-sm ${effectiveView === m.id ? 'btn-accent' : 'btn-ghost'}`}
              onClick={() => onChangeViewMode(m.id)}
              style={{ padding: '5px 9px', fontSize: 11.5 }}
            >
              {m.icon}
              {m.label}
            </button>
          ))}

          <button
            type="button"
            className={`btn btn-sm ${kinoHud ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeKinoHud(!kinoHud)}
            title={kinoHud ? 'HUD-Vollbild beenden' : 'Profi-HUD im Vollbild öffnen'}
            style={{ padding: '5px 10px', fontSize: 11.5 }}
          >
            {kinoHud ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {kinoHud ? 'HUD verlassen' : 'Profi-HUD'}
          </button>
        </div>
      </div>

      {/* Live Ghost Deltas & ClimbPro Steep Ramp Alert Strip (Free Ride / SIM) */}
      {(prDelta || lastDelta || pacerDelta || climbAlert) && (
        <div
          className="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            padding: '6px 14px',
            background: 'rgba(15, 23, 42, 0.9)',
            borderBottom: '1px solid var(--border-subtle)',
            fontSize: 11.5,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {prDelta && (
              <span style={{ color: '#fbbf24', fontWeight: 700 }}>
                ★ PR-Ghost: {prDelta.label}
              </span>
            )}
            {lastDelta && (
              <span style={{ color: '#a78bfa' }}>
                Letzte Fahrt: {lastDelta.label}
              </span>
            )}
            {pacerDelta && ghosts?.pacerWkg && (
              <span style={{ color: '#4ade80' }}>
                Pacer {ghosts.pacerWkg} W/kg: {pacerDelta.label}
              </span>
            )}
          </div>
          {climbAlert && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#fb923c', fontWeight: 700 }}>
              <AlertTriangle size={13} />
              {climbAlert.label}
            </span>
          )}
        </div>
      )}

      {effectiveView !== 'off' && (
        <>
          <div
            style={{
              position: 'relative',
              flex: kinoHud ? '1 1 0%' : undefined,
              minHeight: kinoHud ? 0 : undefined,
              overflow: kinoHud ? 'hidden' : undefined,
            }}
          >
            {!apiKey ? (
              <div
                style={{
                  padding: '26px 20px',
                  textAlign: 'center',
                  background: 'rgba(15, 20, 28, 0.9)',
                  color: 'var(--text-secondary)',
                  fontSize: 13,
                }}
              >
                <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: 6 }}>
                  Google Maps API-Key noch nicht hinterlegt
                </strong>
                Hinterlege deinen Google Maps Key unter <strong>Einstellungen → Google Maps Platform</strong>.
              </div>
            ) : mapsError ? (
              <div
                style={{
                  padding: '22px 18px',
                  textAlign: 'center',
                  background: 'rgba(239, 68, 68, 0.08)',
                  color: '#fca5a5',
                  fontSize: 12.5,
                }}
              >
                {mapsError}
              </div>
            ) : (
              <div style={{ position: 'relative', height: stageHeight, background: '#0e1014' }}>
                {/* 2D Satellite Map Layer */}
                <div
                  ref={mapContainerRef}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    visibility: use3DActive ? 'hidden' : 'visible',
                  }}
                />
                {/* Photorealistic 3D Helicopter Map Layer (Google maps3d) */}
                <div
                  ref={map3dContainerRef}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    display: use3DActive ? 'block' : 'none',
                  }}
                />
                {fallback3dNote && (
                  <div
                    className="mono"
                    style={{
                      position: 'absolute',
                      bottom: 16,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      zIndex: 28,
                      maxWidth: 'min(520px, 88%)',
                      padding: '7px 14px',
                      borderRadius: 10,
                      background: 'rgba(14, 16, 20, 0.94)',
                      border: '1.5px solid rgba(252, 103, 25, 0.65)',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
                      color: '#ff9c63',
                      fontSize: 11.5,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <span>2D-Modus · {fallback3dNote}</span>
                    <button
                      type="button"
                      onClick={() => setFallback3dNote(null)}
                      style={{
                        color: 'var(--text-secondary)',
                        fontSize: 14,
                        lineHeight: 1,
                        padding: '0 2px',
                      }}
                      aria-label="Hinweis schliessen"
                    >
                      ×
                    </button>
                  </div>
                )}
                {!use3DActive && cameraPaused && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{
                      position: 'absolute',
                      bottom: 14,
                      right: 14,
                      zIndex: 18,
                      boxShadow: '0 6px 18px rgba(0,0,0,0.45)',
                    }}
                    onClick={() => {
                      manualPanUntilRef.current = 0;
                      setCameraPaused(false);
                      if (mapInstanceRef.current) {
                        const aheadPos = getEndlessRoutePosition(
                          activeRoute.points,
                          currentDistanceKm + 0.1
                        ).point;
                        mapInstanceRef.current.panTo({ lat: aheadPos.lat, lng: aheadPos.lng });
                      }
                    }}
                  >
                    Kamera zentrieren
                  </button>
                )}
              </div>
            )}

            {/* Floating Pro-HUD Top Telemetry & Controls Bar (in Kino-HUD) */}
            {kinoHud && hudTelemetry && (
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  left: 12,
                  right: 12,
                  zIndex: 20,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 8,
                  pointerEvents: 'none',
                }}
              >
                {/* Live Metrics Pills — Zwift Broadcast Telemetry Cluster */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', pointerEvents: 'auto' }}>
                  <div
                    style={{
                      padding: '7px 14px',
                      borderRadius: 12,
                      background: 'linear-gradient(145deg, rgba(252, 103, 25, 0.2), rgba(14, 16, 20, 0.9))',
                      backdropFilter: 'blur(12px)',
                      border: '1.5px solid rgba(252, 103, 25, 0.72)',
                      boxShadow: '0 8px 24px rgba(252, 103, 25, 0.22)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 10, color: '#ff9c63', fontWeight: 700, letterSpacing: '0.06em' }}>
                      LEISTUNG
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span
                        className="display"
                        style={{
                          fontSize: 32,
                          fontWeight: 800,
                          fontStyle: 'italic',
                          color: '#ffffff',
                          lineHeight: 0.98,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {hudTelemetry.powerWatts}
                      </span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: '#fc6719' }}>W</span>
                      {showStructuredHud && hudTelemetry.targetWatts > 0 && (
                        <span
                          className="mono"
                          style={{
                            fontSize: 11.5,
                            marginLeft: 4,
                            fontWeight: 700,
                            color:
                              Math.abs(hudTelemetry.powerWatts - hudTelemetry.targetWatts) <=
                              Math.max(10, hudTelemetry.targetWatts * 0.06)
                                ? '#4ade80'
                                : '#fbbf24',
                          }}
                        >
                          Ziel {hudTelemetry.targetWatts} W
                        </span>
                      )}
                      {showStructuredHud &&
                        hudTelemetry.ergBiasPct !== undefined &&
                        hudTelemetry.ergBiasPct !== 100 && (
                          <span
                            className="mono"
                            title={`Smart HF-Guard hat Ziel-Watt auf ${hudTelemetry.ergBiasPct} % angepasst${
                              hudTelemetry.plannedTargetWatts
                                ? ` (Plan: ${hudTelemetry.plannedTargetWatts} W)`
                                : ''
                            }`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: 10.5,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: 'rgba(245, 158, 11, 0.22)',
                              border: '1px solid rgba(245, 158, 11, 0.6)',
                              color: '#fcd34d',
                            }}
                          >
                            <ShieldCheck size={11} />
                            {hudTelemetry.ergBiasPct}%
                            {hudTelemetry.plannedTargetWatts &&
                            hudTelemetry.plannedTargetWatts !== hudTelemetry.targetWatts
                              ? ` (statt ${hudTelemetry.plannedTargetWatts})`
                              : ''}
                          </span>
                        )}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '7px 13px',
                      borderRadius: 12,
                      background: 'rgba(14, 16, 20, 0.88)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255,255,255,0.13)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 10, color: 'var(--text-tertiary)', letterSpacing: '0.06em' }}>KADENZ</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                      <span className="display" style={{ fontSize: 28, fontWeight: 800, fontStyle: 'italic', lineHeight: 1.0, fontVariantNumeric: 'tabular-nums' }}>
                        {hudTelemetry.cadenceRpm}
                      </span>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>rpm</span>
                      {showStructuredHud && hudWorkout && hudWorkout.targetCadenceRpm > 0 && (
                        <span
                          className="mono"
                          style={{
                            fontSize: 11,
                            marginLeft: 4,
                            fontWeight: 700,
                            color:
                              Math.abs(hudTelemetry.cadenceRpm - hudWorkout.targetCadenceRpm) <= 5
                                ? '#4ade80'
                                : '#fbbf24',
                          }}
                        >
                          Ziel {hudWorkout.targetCadenceRpm} ±5
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '7px 13px',
                      borderRadius: 12,
                      background: 'rgba(14, 16, 20, 0.88)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255,255,255,0.13)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 10, color: 'var(--text-tertiary)', letterSpacing: '0.06em' }}>TEMPO · STRECKE</div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span className="display" style={{ fontSize: 28, fontWeight: 800, fontStyle: 'italic', lineHeight: 1.0, color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                        {hudTelemetry.speedKmh.toFixed(1)}
                      </span>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>km/h</span>
                      <span className="mono" style={{ fontSize: 12, color: '#ff9c63', marginLeft: 4, fontWeight: 700 }}>
                        {(hudTelemetry.distanceKm ?? currentDistanceKm).toFixed(1)} km
                        {(hudTelemetry.elevationGainM ?? 0) > 0 ? ` · ${Math.round(hudTelemetry.elevationGainM!)} hm` : ''}
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '7px 13px',
                      borderRadius: 12,
                      background:
                        hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct < 100
                          ? 'linear-gradient(145deg, rgba(245, 158, 11, 0.16), rgba(14, 16, 20, 0.9))'
                          : 'rgba(14, 16, 20, 0.88)',
                      backdropFilter: 'blur(12px)',
                      border:
                        hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct < 100
                          ? '1.5px solid rgba(245, 158, 11, 0.65)'
                          : '1px solid rgba(255,255,255,0.13)',
                    }}
                  >
                    <div
                      className="mono"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 10,
                        color: 'var(--text-tertiary)',
                        letterSpacing: '0.06em',
                      }}
                    >
                      <span>PULS</span>
                      {showStructuredHud && hudTelemetry.hrGuardAuto && hudTelemetry.z2HrCeiling && (
                        <span
                          style={{
                            color:
                              hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct < 100
                                ? '#fcd34d'
                                : '#86efac',
                            fontWeight: 700,
                          }}
                        >
                          {hudTelemetry.ergBiasPct !== undefined && hudTelemetry.ergBiasPct < 100
                            ? `HF-GUARD ${hudTelemetry.ergBiasPct - 100}%`
                            : `Z2 ≤ ${hudTelemetry.z2HrCeiling}`}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                      <span className="display" style={{ fontSize: 28, fontWeight: 800, fontStyle: 'italic', color: '#f87171', lineHeight: 1.0, fontVariantNumeric: 'tabular-nums' }}>
                        {hudTelemetry.heartRateBpm || '–'}
                      </span>
                      <span className="mono" style={{ fontSize: 11.5, color: '#fca5a5' }}>bpm</span>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '7px 13px',
                      borderRadius: 12,
                      background: 'rgba(14, 16, 20, 0.88)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid rgba(255,255,255,0.13)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 10, color: 'var(--text-tertiary)', letterSpacing: '0.06em' }}>
                      {showStructuredHud ? 'ABSOLVIERT · RESTZEIT' : 'ZEIT · DISTANZ'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span className="display" style={{ fontSize: 28, fontWeight: 800, fontStyle: 'italic', lineHeight: 1.0, fontVariantNumeric: 'tabular-nums' }}>
                        {formatClock(hudTelemetry.elapsedSec)}
                      </span>
                      {showStructuredHud && hudWorkout ? (
                        <span className="mono" style={{ fontSize: 12.5, color: '#fbbf24', fontWeight: 700 }}>
                          -{formatClock(hudWorkout.remainingWorkoutSec)}
                        </span>
                      ) : (
                        <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {currentDistanceKm.toFixed(2)} km
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Action Buttons: Ask Coach (Voice) + Pause/Start + Audio + Finish */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', pointerEvents: 'auto' }}>
                  {hudTelemetry.onAskCoachVoice && hudTelemetry.speechSupported && (
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        hudTelemetry.coachListening
                          ? 'btn-danger'
                          : hudTelemetry.coachThinking
                          ? 'btn-accent'
                          : 'btn-secondary'
                      }`}
                      onClick={hudTelemetry.onAskCoachVoice}
                      disabled={hudTelemetry.coachThinking}
                      title="Sprich direkt während der Fahrt mit deinem Gemini Coach"
                    >
                      {hudTelemetry.coachListening ? <MicOff size={14} /> : <Mic size={14} color="#fc6719" />}
                      {hudTelemetry.coachListening
                        ? 'Höre zu...'
                        : hudTelemetry.coachThinking
                        ? 'Coach denkt...'
                        : 'Coach fragen'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={hudTelemetry.onTogglePlay}
                  >
                    {hudTelemetry.isRunning ? <Pause size={14} /> : <Play size={14} />}
                    {hudTelemetry.isRunning ? 'Pause' : 'Start'}
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${use3DActive ? 'btn-accent' : 'btn-secondary'}`}
                    onClick={toggle3DMode}
                    title={
                      fallback3dNote
                        ? fallback3dNote
                        : use3DActive
                        ? 'Auf 2D-Satellitenkarte wechseln'
                        : '3D-Helikopter-Ansicht aktivieren'
                    }
                  >
                    <Globe2 size={14} />
                    {use3DActive ? '3D' : '2D'}
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${hudTelemetry.audioEnabled ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={hudTelemetry.onToggleAudio}
                    title="Coach-Sprachausgabe stummschalten"
                  >
                    {hudTelemetry.audioEnabled ? <Volume2 size={14} color="#fc6719" /> : <VolumeX size={14} />}
                    {hudTelemetry.audioEnabled ? 'Ton AN' : 'Stumm'}
                  </button>

                  {hudTelemetry.onRequestFinish && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={hudTelemetry.onRequestFinish}
                      title="Fahrt beenden & speichern"
                    >
                      <Square size={12} />
                      Beenden
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Zwift-Style Left Phase Table + Active Interval Progress Card (Structured ERG Workouts in HUD) */}
            {kinoHud && showStructuredHud && hudWorkout && activeInterval && (
              <>
                {/* Left Sidebar: Tabular Workout Phases List (like Zwift!) */}
                <div
                  style={{
                    position: 'absolute',
                    top: 86,
                    left: 12,
                    bottom: 14,
                    width: 'min(265px, 34vw)',
                    zIndex: 18,
                    borderRadius: 12,
                    background: 'rgba(11, 13, 16, 0.80)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      padding: '8px 11px',
                      borderBottom: '1px solid rgba(255,255,255,0.1)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {hudWorkout.workoutTitle}
                    </span>
                    <span className="mono" style={{ color: '#38bdf8' }}>
                      {hudWorkout.workoutProgressPct}%
                    </span>
                  </div>

                  {/* Overall Workout Progress Bar */}
                  <div style={{ height: 4, background: 'rgba(255,255,255,0.08)', flexShrink: 0 }}>
                    <div
                      style={{
                        width: `${hudWorkout.workoutProgressPct}%`,
                        height: '100%',
                        background: 'linear-gradient(90deg, #38bdf8 0%, #4ade80 100%)',
                        transition: 'width 0.4s ease',
                      }}
                    />
                  </div>

                  {/* Phases Table */}
                  <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {hudWorkout.intervals.map((iv, idx) => {
                      const isDone = idx < hudWorkout.activeIntervalIndex;
                      const isActive = idx === hudWorkout.activeIntervalIndex;
                      const ivWatts = Math.round(hudWorkout.ftp * iv.targetFtpPct);
                      const hasRamp =
                        iv.startFtpPct !== undefined &&
                        iv.endFtpPct !== undefined &&
                        Math.abs(iv.startFtpPct - iv.endFtpPct) >= 0.03;
                      const ivStartWatts = hasRamp ? Math.round(hudWorkout.ftp * iv.startFtpPct!) : ivWatts;
                      const ivEndWatts = hasRamp ? Math.round(hudWorkout.ftp * iv.endFtpPct!) : ivWatts;
                      const zCol = getZoneColor(iv.zone);
                      const starVal = hudWorkout.intervalStars?.[idx];
                      return (
                        <div
                          key={iv.id}
                          className="mono"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            padding: '6px 8px',
                            borderRadius: 8,
                            fontSize: 11,
                            background: isActive
                              ? `${zCol}26`
                              : isDone
                              ? starVal && starVal >= 1
                                ? 'rgba(251, 191, 36, 0.12)'
                                : 'rgba(34, 197, 94, 0.08)'
                              : 'rgba(255,255,255,0.03)',
                            border: isActive
                              ? `1px solid ${zCol}`
                              : isDone && starVal && starVal >= 1
                              ? '1px solid rgba(251, 191, 36, 0.32)'
                              : '1px solid rgba(255,255,255,0.06)',
                            opacity: isDone ? 0.8 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span
                              style={{
                                width: 6,
                                height: 18,
                                borderRadius: 3,
                                background: isDone ? (starVal && starVal >= 1 ? '#fbbf24' : '#22c55e') : zCol,
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  color: isActive ? '#ffffff' : 'var(--text-primary)',
                                  fontWeight: isActive ? 700 : 500,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: 116,
                                }}
                              >
                                {isDone
                                  ? starVal === 1
                                    ? '★ '
                                    : starVal === 0.5
                                    ? '½★ '
                                    : '✓ '
                                  : isActive
                                  ? '▶ '
                                  : ''}
                                {iv.name}
                              </div>
                              <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>
                                {formatClock(iv.durationSec)}
                                {iv.cadenceTarget ? ` · ${iv.cadenceTarget} rpm` : ''}
                              </div>
                            </div>
                          </div>
                          <strong
                            style={{
                              color: isDone && starVal && starVal >= 0.5 ? '#fbbf24' : isActive ? zCol : 'var(--text-secondary)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {hasRamp ? `${ivStartWatts}→${ivEndWatts} W` : `${ivWatts} W`}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Gold Star Interval Award Banner (auto-dismissed after 5s) */}
                {hudWorkout.starBanner && (
                  <div
                    className="mono"
                    style={{
                      position: 'absolute',
                      top: 86,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      zIndex: 26,
                      padding: '8px 16px',
                      borderRadius: 999,
                      background: 'linear-gradient(135deg, rgba(251, 191, 36, 0.25), rgba(11, 13, 16, 0.92))',
                      border: '1.5px solid rgba(251, 191, 36, 0.65)',
                      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
                      backdropFilter: 'blur(10px)',
                      color: '#fef08a',
                      fontSize: 12.5,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      whiteSpace: 'nowrap',
                      pointerEvents: 'none',
                    }}
                  >
                    <span style={{ fontSize: 15, color: '#fbbf24' }}>
                      {hudWorkout.starBanner.stars >= 1 ? '★' : '½★'}
                    </span>
                    <span>
                      {hudWorkout.starBanner.stars >= 1 ? 'Perfektes Intervall!' : 'Starker Einsatz!'} · {hudWorkout.starBanner.title} ({hudWorkout.starBanner.accuracyPct} %)
                    </span>
                  </div>
                )}

                {/* Top-Right Active Phase Card (Target W, Target RPM, Phase Countdown & Progress Bar!) */}
                <div
                  style={{
                    position: 'absolute',
                    top: 86,
                    right: 12,
                    zIndex: 18,
                    width: 'min(340px, 42vw)',
                    padding: '11px 14px',
                    borderRadius: 12,
                    background: 'rgba(11, 13, 16, 0.86)',
                    border: `1.5px solid ${getZoneColor(activeInterval.zone)}`,
                    boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    pointerEvents: 'none',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <div className="mono" style={{ fontSize: 10, color: getZoneColor(activeInterval.zone), fontWeight: 700 }}>
                        PHASE {hudWorkout.activeIntervalIndex + 1}/{hudWorkout.intervals.length} · ZONE {activeInterval.zone}
                      </div>
                      <strong style={{ fontSize: 14, color: '#f8fafc' }}>{activeInterval.name}</strong>
                    </div>
                    <div className="zwift-hud-countdown">
                      {formatClock(hudWorkout.intervalRemainingSec)}
                    </div>
                  </div>

                  <div className="mono" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {(() => {
                      const isRamp =
                        activeInterval.startFtpPct !== undefined &&
                        activeInterval.endFtpPct !== undefined &&
                        Math.abs(activeInterval.startFtpPct - activeInterval.endFtpPct) >= 0.03;
                      const liveW = hudTelemetry?.targetWatts || Math.round(hudWorkout.ftp * activeInterval.targetFtpPct);
                      const startW = isRamp ? Math.round(hudWorkout.ftp * activeInterval.startFtpPct!) : liveW;
                      const endW = isRamp ? Math.round(hudWorkout.ftp * activeInterval.endFtpPct!) : liveW;
                      const hasBias =
                        hudTelemetry?.ergBiasPct !== undefined && hudTelemetry.ergBiasPct !== 100;
                      return (
                        <span>
                          Ziel <strong style={{ color: hasBias ? '#fcd34d' : '#ff9c63' }}>{liveW} W</strong>
                          {hasBias && hudTelemetry?.plannedTargetWatts && (
                            <span style={{ fontSize: 10.5, color: '#fcd34d', marginLeft: 4 }}>
                              (HF-Guard {hudTelemetry.ergBiasPct}% · Basis {hudTelemetry.plannedTargetWatts} W)
                            </span>
                          )}
                          {!hasBias && isRamp && (
                            <span style={{ fontSize: 10.5, color: 'var(--text-tertiary)', marginLeft: 4 }}>
                              ({startW}→{endW})
                            </span>
                          )}
                        </span>
                      );
                    })()}
                    {activeInterval.cadenceTarget && (
                      <span>
                        Kadenz <strong style={{ color: '#fbbf24' }}>{activeInterval.cadenceTarget} RPM</strong>
                      </span>
                    )}
                    {hudWorkout.activeIntervalAccuracyPct !== undefined && (
                      <span style={{ marginLeft: 'auto', fontSize: 11.5, color: hudWorkout.activeIntervalAccuracyPct >= 80 ? '#fbbf24' : 'var(--text-tertiary)' }}>
                        ★ {hudWorkout.activeIntervalAccuracyPct} %
                      </span>
                    )}
                  </div>

                  {/* Phase Progress Bar */}
                  <div style={{ height: 7, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${activeIntervalPct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: `linear-gradient(90deg, #fc6719 0%, ${getZoneColor(activeInterval.zone)} 100%)`,
                        transition: 'width 0.35s linear',
                      }}
                    />
                  </div>
                </div>
              </>
            )}

            {/* Live Coach Message Toast — Zwift Broadcast Floating Banner with Waveform */}
            {coachBannerText && (
              <div
                style={{
                  position: 'absolute',
                  top: kinoHud ? (showStructuredHud ? 196 : 82) : 12,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 25,
                  maxWidth: kinoHud ? 'min(580px, 64vw)' : '92%',
                  padding: '10px 18px',
                  borderRadius: 12,
                  background: 'rgba(14, 16, 20, 0.93)',
                  border: '1.5px solid rgba(252, 103, 25, 0.75)',
                  color: '#f8fafc',
                  fontSize: 13.5,
                  fontWeight: 600,
                  lineHeight: 1.45,
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.6), 0 0 24px rgba(252, 103, 25, 0.22)',
                  backdropFilter: 'blur(12px)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  textAlign: 'center',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 2.5, height: 18, flexShrink: 0 }} aria-hidden="true">
                  <span className="zwift-wave-bar" style={{ height: 10, animationDelay: '0ms' }} />
                  <span className="zwift-wave-bar" style={{ height: 18, animationDelay: '160ms' }} />
                  <span className="zwift-wave-bar" style={{ height: 13, animationDelay: '320ms' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <span
                    className="display"
                    style={{
                      color: '#ff9c63',
                      marginRight: 7,
                      fontSize: 14,
                      fontWeight: 800,
                      fontStyle: 'italic',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                    }}
                  >
                    GEMINI COACH
                  </span>
                  {coachBannerText}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2.5, height: 18, flexShrink: 0 }} aria-hidden="true">
                  <span className="zwift-wave-bar" style={{ height: 13, animationDelay: '220ms' }} />
                  <span className="zwift-wave-bar" style={{ height: 18, animationDelay: '80ms' }} />
                  <span className="zwift-wave-bar" style={{ height: 10, animationDelay: '360ms' }} />
                </div>
              </div>
            )}

            {/* Garmin ClimbPro x Strava Live Segment Gamification Overlay (Free Ride / SIM) */}
            {isFreeRide && liveSegmentHud && liveSegmentHud.mode === 'upcoming' && (
              <div
                className="mono"
                style={{
                  position: 'absolute',
                  top: kinoHud ? (coachBannerText ? 136 : 82) : coachBannerText ? 54 : 12,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 24,
                  maxWidth: '92%',
                  padding: '8px 16px',
                  borderRadius: 12,
                  background: 'rgba(11, 13, 16, 0.90)',
                  border: '1px solid rgba(251, 191, 36, 0.65)',
                  boxShadow: '0 10px 28px rgba(0,0,0,0.5)',
                  backdropFilter: 'blur(10px)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  fontSize: 12.5,
                  pointerEvents: 'none',
                }}
              >
                <span style={{ color: '#fbbf24', fontWeight: 800 }}>
                  ⛰️ In {liveSegmentHud.distanceToStartM ?? 300} m
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: getCategoryColors(liveSegmentHud.segment.category).bg,
                    color: getCategoryColors(liveSegmentHud.segment.category).fg,
                    border: `1px solid ${getCategoryColors(liveSegmentHud.segment.category).border}`,
                  }}
                >
                  {liveSegmentHud.segment.category}
                </span>
                <strong style={{ color: '#f8fafc' }}>{liveSegmentHud.segment.name}</strong>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {liveSegmentHud.segment.lengthKm} km · {liveSegmentHud.segment.elevationGainM} hm · Ø{' '}
                  {liveSegmentHud.segment.avgGradePct} %
                </span>
                {liveSegmentHud.prDurationSec != null && (
                  <span style={{ color: '#fbbf24', fontWeight: 700 }}>
                    PR {formatTimeClock(liveSegmentHud.prDurationSec)}
                  </span>
                )}
              </div>
            )}

            {isFreeRide && liveSegmentHud && liveSegmentHud.mode === 'active' && (() => {
              const seg = liveSegmentHud.segment;
              const catCol = getCategoryColors(seg.category);
              const rampSlices = getSegmentRampSlices(activeRoute.points, seg);
              return (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 12,
                    left: 12,
                    zIndex: 22,
                    width: kinoHud ? 'min(420px, calc(100% - 24px))' : 'min(360px, calc(100% - 24px))',
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'rgba(11, 13, 16, 0.88)',
                    border: `1px solid ${catCol.border}`,
                    boxShadow: '0 10px 30px rgba(0,0,0,0.52)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 7,
                    pointerEvents: 'none',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className="mono"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: catCol.bg,
                          color: catCol.fg,
                          border: `1px solid ${catCol.border}`,
                        }}
                      >
                        {seg.category}
                      </span>
                      <strong style={{ fontSize: 13, color: '#f8fafc' }}>{seg.name}</strong>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-tertiary)' }}>
                        {liveSegmentHud.segmentIndex}/{liveSegmentHud.totalSegments}
                      </span>
                    </div>

                    {liveSegmentHud.prDeltaSec != null && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background:
                            liveSegmentHud.prDeltaSec <= 0
                              ? 'rgba(34, 197, 94, 0.18)'
                              : 'rgba(249, 115, 22, 0.18)',
                          color: liveSegmentHud.prDeltaSec <= 0 ? '#4ade80' : '#fb923c',
                        }}
                      >
                        {liveSegmentHud.prDeltaSec <= 0
                          ? `${liveSegmentHud.prDeltaSec} s vor PR`
                          : `+${liveSegmentHud.prDeltaSec} s hinter PR`}
                      </span>
                    )}
                  </div>

                  <div>
                    <div
                      className="mono"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        marginBottom: 3,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>
                        <strong style={{ color: catCol.fg }}>{liveSegmentHud.progressPct} %</strong> geschafft
                      </span>
                      <span>
                        Noch <strong style={{ color: '#f8fafc' }}>{liveSegmentHud.remainingKm.toFixed(2)} km</strong> ·{' '}
                        {liveSegmentHud.remainingEleM} hm
                      </span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${liveSegmentHud.progressPct}%`,
                          height: '100%',
                          borderRadius: 999,
                          background: `linear-gradient(90deg, ${catCol.fg} 0%, #4ade80 100%)`,
                          transition: 'width 0.35s ease',
                        }}
                      />
                    </div>
                  </div>

                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>
                      Zeit <strong style={{ color: '#f8fafc' }}>{formatTimeClock(liveSegmentHud.elapsedSec)}</strong>
                    </span>
                    <span>
                      Ø <strong style={{ color: '#38bdf8' }}>{liveSegmentHud.avgPower} W</strong> ({liveSegmentHud.wkg} W/kg)
                    </span>
                    {liveSegmentHud.vam > 0 && (
                      <span>
                        VAM <strong style={{ color: '#4ade80' }}>{liveSegmentHud.vam}</strong>
                      </span>
                    )}
                  </div>

                  {rampSlices.length > 0 && (
                    <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', marginTop: 2 }}>
                      {rampSlices.map((sl, idx) => {
                        const isDone = endlessPos.routeDistKm >= sl.endKm;
                        const isNow =
                          endlessPos.routeDistKm >= sl.startKm && endlessPos.routeDistKm < sl.endKm;
                        const c = getGradeColor(sl.avgGradePct);
                        return (
                          <div
                            key={idx}
                            className="mono"
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: '3px 2px',
                              borderRadius: 5,
                              textAlign: 'center',
                              fontSize: 9.5,
                              fontWeight: 700,
                              background: isDone ? 'rgba(255,255,255,0.06)' : `${c}28`,
                              border: isNow ? '1.5px solid #ffffff' : `1px solid ${isDone ? 'rgba(255,255,255,0.1)' : `${c}80`}`,
                              color: isDone ? 'var(--text-tertiary)' : c,
                              opacity: isDone ? 0.55 : 1,
                            }}
                          >
                            {sl.avgGradePct}%
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {isFreeRide && liveSegmentHud && liveSegmentHud.mode === 'finished' && (
              <div
                className="mono"
                style={{
                  position: 'absolute',
                  top: kinoHud ? 84 : 16,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 28,
                  maxWidth: '92%',
                  padding: '12px 18px',
                  borderRadius: 14,
                  background: 'rgba(11, 13, 16, 0.94)',
                  border: liveSegmentHud.isNewPr
                    ? '1.5px solid rgba(251, 191, 36, 0.85)'
                    : '1.5px solid rgba(74, 222, 128, 0.7)',
                  boxShadow: '0 14px 36px rgba(0,0,0,0.6)',
                  backdropFilter: 'blur(12px)',
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 800,
                    color: liveSegmentHud.isNewPr ? '#fbbf24' : '#4ade80',
                    marginBottom: 4,
                  }}
                >
                  {liveSegmentHud.isNewPr
                    ? `🏆 NEUER SEGMENT-PR · ${liveSegmentHud.segment.name}!`
                    : `⛰️ BERGWERTUNG GESCHAFFT · ${liveSegmentHud.segment.name}`}
                </div>
                <div style={{ fontSize: 12.5, color: '#f8fafc', fontWeight: 700 }}>
                  {formatTimeClock(liveSegmentHud.elapsedSec)}
                  {liveSegmentHud.prDeltaSec != null && (
                    <span
                      style={{
                        marginLeft: 8,
                        color: liveSegmentHud.prDeltaSec <= 0 ? '#4ade80' : '#fb923c',
                      }}
                    >
                      ({liveSegmentHud.prDeltaSec <= 0 ? liveSegmentHud.prDeltaSec : `+${liveSegmentHud.prDeltaSec}`} s)
                    </span>
                  )}{' '}
                  · {liveSegmentHud.avgPower} W ({liveSegmentHud.wkg} W/kg) · Ø {liveSegmentHud.avgHr} bpm
                  {liveSegmentHud.vam > 0 ? ` · VAM ${liveSegmentHud.vam}` : ''}
                </div>
              </div>
            )}

            {/* Wait-for-Pedaling Overlay (Timer starts only when rider actually pedals!) */}
            {kinoHud && hudTelemetry?.waitingForPedal && !hudTelemetry.isRunning && (
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  zIndex: 32,
                  padding: '16px 22px',
                  borderRadius: 16,
                  background: 'rgba(11, 13, 16, 0.9)',
                  border: '1.5px solid rgba(56, 189, 248, 0.55)',
                  boxShadow: '0 16px 40px rgba(0, 0, 0, 0.6)',
                  backdropFilter: 'blur(12px)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                  textAlign: 'center',
                  maxWidth: 'min(420px, 88vw)',
                }}
              >
                <div className="mono" style={{ fontSize: 11, fontWeight: 700, color: '#38bdf8', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                  Bereit zum Start
                </div>
                <strong style={{ fontSize: 16, color: '#f8fafc' }}>
                  Tritt in die Pedale — Zeit &amp; Coach starten automatisch
                </strong>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Sobald dein Trainer Leistung (&ge; 15 W) oder Kadenz meldet, läuft die Uhr los.
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 4 }}
                  onClick={hudTelemetry.onTogglePlay}
                >
                  Oder manuell sofort starten
                </button>
              </div>
            )}

            {/* Zwift-Style Workout Complete Overlay (Rider keeps rolling freely in background!) */}
            {workoutCompleteOverlay && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 40,
                  background: 'rgba(7, 10, 15, 0.72)',
                  backdropFilter: 'blur(6px)',
                  display: 'grid',
                  placeItems: 'center',
                  padding: 16,
                }}
              >
                <div
                  className="surface-card"
                  style={{
                    width: '100%',
                    maxWidth: 520,
                    padding: 24,
                    borderColor: 'rgba(74, 222, 128, 0.55)',
                    background: 'rgba(13, 18, 28, 0.96)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                    boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 12,
                        background: 'rgba(34, 197, 94, 0.18)',
                        color: '#4ade80',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Check size={22} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#4ade80', textTransform: 'uppercase' }}>
                        Training abgeschlossen · Du rollst locker weiter
                      </div>
                      <h3 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>
                        {workoutCompleteOverlay.workoutTitle}
                      </h3>
                    </div>
                    {workoutCompleteOverlay.maxStars !== undefined && workoutCompleteOverlay.maxStars > 0 && (
                      <div
                        className="mono"
                        style={{
                          padding: '6px 12px',
                          borderRadius: 999,
                          background: 'rgba(251, 191, 36, 0.16)',
                          border: '1px solid rgba(251, 191, 36, 0.45)',
                          color: '#fde68a',
                          fontSize: 13,
                          fontWeight: 800,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        ★ {workoutCompleteOverlay.starsEarned ?? 0}/{workoutCompleteOverlay.maxStars}
                      </div>
                    )}
                  </div>

                  {/* Stats Grid */}
                  <div
                    className="mono"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 8,
                    }}
                  >
                    {[
                      { label: 'Dauer', value: `${workoutCompleteOverlay.durationMin} min` },
                      { label: 'Ø Leistung', value: `${workoutCompleteOverlay.avgPower} W` },
                      { label: 'NP', value: `${workoutCompleteOverlay.normalizedPower} W` },
                      { label: 'Ø Puls', value: workoutCompleteOverlay.avgHr > 0 ? `${workoutCompleteOverlay.avgHr} bpm` : '–' },
                      { label: 'TSS', value: `${workoutCompleteOverlay.tss}` },
                      { label: 'Distanz · hm', value: `${workoutCompleteOverlay.distanceKm.toFixed(1)} km · ${workoutCompleteOverlay.elevationM} m` },
                    ].map((st) => (
                      <div
                        key={st.label}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'rgba(255,255,255,0.04)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>{st.label}</div>
                        <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{st.value}</div>
                      </div>
                    ))}
                  </div>

                  {/* Smart HF-Guard Adjustment Log (when HF-Guard stepped in during the ride) */}
                  {workoutCompleteOverlay.hrGuardEvents && workoutCompleteOverlay.hrGuardEvents.length > 0 && (() => {
                    const events = workoutCompleteOverlay.hrGuardEvents;
                    const downCount = events.filter((e) => e.direction === 'down').length;
                    const upCount = events.filter((e) => e.direction === 'up').length;
                    const minPct = workoutCompleteOverlay.ergBiasMinPct ?? Math.min(...events.map((e) => e.toBiasPct));
                    return (
                      <div
                        style={{
                          padding: '10px 13px',
                          borderRadius: 12,
                          background: 'rgba(245, 158, 11, 0.1)',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                          fontSize: 12,
                          lineHeight: 1.45,
                          color: 'var(--text-primary)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#fcd34d', marginBottom: 4 }}>
                          <ShieldCheck size={13} />
                          Smart HF-Guard: {downCount}× gesenkt
                          {upCount > 0 ? ` · ${upCount}× wieder erhöht` : ''} (tiefster Stand: {minPct} %)
                        </div>
                        <div className="mono" style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11, color: 'var(--text-secondary)' }}>
                          {events.slice(-4).map((ev, idx) => (
                            <div key={`${ev.elapsedSec}-${idx}`}>
                              Min {Math.max(1, Math.round(ev.elapsedSec / 60))}
                              {ev.intervalName ? ` (${ev.intervalName})` : ''}:{' '}
                              <strong style={{ color: ev.direction === 'down' ? '#fcd34d' : '#86efac' }}>
                                {ev.fromWatts} W → {ev.toWatts} W ({ev.toBiasPct} %)
                              </strong>{' '}
                              bei {ev.hrBpm} bpm
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Gemini Coach Evaluation */}
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 12,
                      background: 'rgba(56, 189, 248, 0.08)',
                      border: '1px solid rgba(56, 189, 248, 0.28)',
                      fontSize: 13,
                      lineHeight: 1.5,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#38bdf8', marginBottom: 4 }}>
                      <Sparkles size={13} /> Gemini Coach Einschätzung
                    </div>
                    {workoutCompleteOverlay.coachLoading
                      ? 'Analysiere deine Leistungs- und Pulswerte...'
                      : workoutCompleteOverlay.coachSummary || 'Sauber durchgezogen!'}
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 2 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: '1 1 160px' }}
                      onClick={workoutCompleteOverlay.onContinueRiding}
                    >
                      <Play size={15} />
                      Locker weiterfahren
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: '1 1 180px' }}
                      onClick={workoutCompleteOverlay.onFinishAndSave}
                    >
                      <Check size={15} />
                      Training beenden &amp; speichern
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Dock: Pass Progress + (Free Ride ONLY: 10-km Grid WITHOUT scrollbar) + ClimbPro Profile / Workout Bars */}
          <div
            style={{
              padding: '9px 14px 11px',
              background: 'rgba(11, 13, 16, 0.96)',
              borderTop: '1px solid var(--border-subtle)',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            {/* In Free Ride / SIM: Pass Progress + Clean 10-KM Grid (NO scrollbar!) */}
            {isFreeRide && (
              <>
                <div>
                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11.5,
                      marginBottom: 4,
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    <span>
                      <strong style={{ color: '#38bdf8' }}>{routeProgressPct} %</strong>{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {endlessPos.isLoop ? 'der Runde' : 'des Passes / der Strecke'} abgeschlossen
                      </span>
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Noch <strong style={{ color: 'var(--text-primary)' }}>{remainingKm.toFixed(1)} km</strong>
                      {remainingEleM > 20 ? ` · ${remainingEleM} hm bis Gipfel` : ''}
                    </span>
                  </div>
                  <div style={{ height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${routeProgressPct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: 'linear-gradient(90deg, #38bdf8 0%, #4ade80 100%)',
                        transition: 'width 0.4s ease',
                      }}
                    />
                  </div>
                </div>

                {/* Clean 10-Kilometer Sliding Grid (NO horizontal scrollbar!) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${visibleKmWindow.length}, minmax(0, 1fr))`,
                    gap: 5,
                  }}
                >
                  {visibleKmWindow.map((seg) => {
                    const completed =
                      endlessPos.routeDistKm >= seg.km || (endlessPos.lapNumber > 1 && endlessPos.isLoop);
                    const isCurrent = seg.km === currentKmIndex && !completed;
                    const stat = kmStats?.[seg.km];
                    return (
                      <div
                        key={seg.km}
                        className="mono"
                        style={{
                          padding: '5px 6px',
                          borderRadius: 8,
                          background: completed
                            ? 'rgba(34, 197, 94, 0.12)'
                            : isCurrent
                            ? 'rgba(56, 189, 248, 0.18)'
                            : 'rgba(255,255,255,0.03)',
                          border: isCurrent
                            ? '1.5px solid rgba(56, 189, 248, 0.85)'
                            : completed
                            ? '1px solid rgba(34, 197, 94, 0.35)'
                            : '1px solid var(--border-subtle)',
                          fontSize: 10.5,
                          lineHeight: 1.3,
                          overflow: 'hidden',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 3 }}>
                          <span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>KM {seg.km}</span>
                          <span style={{ color: seg.color, fontWeight: 700 }}>
                            {seg.avgGradePct >= 0 ? `+${seg.avgGradePct}` : seg.avgGradePct}%
                          </span>
                        </div>
                        {stat ? (
                          <div style={{ color: '#4ade80', fontWeight: 700, marginTop: 2, fontSize: 9.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            ✓ {stat.avgPower}W · {stat.avgHr}
                          </div>
                        ) : completed ? (
                          <div style={{ color: '#4ade80', fontWeight: 600, marginTop: 2, fontSize: 9.5 }}>✓ Fertig</div>
                        ) : isCurrent ? (
                          <div style={{ color: '#38bdf8', fontWeight: 600, marginTop: 2, fontSize: 9.5 }}>▶ Aktiv</div>
                        ) : (
                          <div style={{ color: 'var(--text-tertiary)', marginTop: 2, fontSize: 9.5 }}>–</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* ClimbPro Elevation Profile (in Free Ride or Setup view) */}
            {(!kinoHud || isFreeRide) && (
              <div>
                <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, display: 'block' }}>
                  {coloredSegments.map((seg, idx) => (
                    <g key={idx}>
                      <path d={seg.poly} fill={seg.color} fillOpacity="0.28" />
                      <path d={seg.line} fill="none" stroke={seg.color} strokeWidth="2.4" />
                    </g>
                  ))}
                  {pacerSvg && (
                    <circle cx={pacerSvg.x} cy={pacerSvg.y} r="4.5" fill="#4ade80" stroke="#0b0d10" strokeWidth="1.5" />
                  )}
                  {lastSvg && (
                    <circle cx={lastSvg.x} cy={lastSvg.y} r="4.5" fill="#a78bfa" stroke="#0b0d10" strokeWidth="1.5" />
                  )}
                  {prSvg && (
                    <circle cx={prSvg.x} cy={prSvg.y} r="5" fill="#fbbf24" stroke="#0b0d10" strokeWidth="1.5" />
                  )}
                  <line
                    x1={riderSvg.x}
                    y1={0}
                    x2={riderSvg.x}
                    y2={H}
                    stroke="rgba(255,255,255,0.38)"
                    strokeDasharray="3 3"
                  />
                  <circle cx={riderSvg.x} cy={riderSvg.y} r="5.5" fill="#38bdf8" stroke="#ffffff" strokeWidth="2" />
                </svg>
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 10.5,
                    color: 'var(--text-tertiary)',
                    marginTop: 2,
                  }}
                >
                  <span>0 km · {activeRoute.points[0]?.eleM ?? minEle} m</span>
                  <span>
                    Strecke: {endlessPos.routeDistKm.toFixed(2)} / {activeRoute.distanceKm} km · Gesamt:{' '}
                    {currentDistanceKm.toFixed(2)} km
                  </span>
                  <span>
                    {activeRoute.distanceKm} km · {activeRoute.points[activeRoute.points.length - 1]?.eleM ?? maxEle} m
                  </span>
                </div>
              </div>
            )}

            {/* Structured Workout Power Profile Bars at Bottom of HUD */}
            {kinoHud && hudWorkoutSlot && <div>{hudWorkoutSlot}</div>}
          </div>
        </>
      )}
    </div>
  );
};
