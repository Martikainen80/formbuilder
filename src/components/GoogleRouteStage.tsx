import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Columns2,
  Eye,
  EyeOff,
  Globe2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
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
import type { RouteSegment, VirtualRoute } from '../types/cycling';

export type MapVisualMode = 'satellite' | 'streetview' | 'split' | 'off';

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

export interface LiveHudTelemetry {
  powerWatts: number;
  targetWatts: number;
  heartRateBpm: number;
  cadenceRpm: number;
  speedKmh: number;
  elapsedSec: number;
  isRunning: boolean;
  audioEnabled: boolean;
  onTogglePlay: () => void;
  onToggleAudio: () => void;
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
  apiKey: string;
  viewMode: MapVisualMode;
  onChangeViewMode: (mode: MapVisualMode) => void;
  compact?: boolean;
  ghosts?: ActiveGhostState;
  kmStats?: Record<number, KmSplitStat>;
  coachBannerText?: string | null;
  liveSegmentHud?: LiveSegmentHudState | null;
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

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GoogleRouteStage: React.FC<GoogleRouteStageProps> = ({
  route,
  currentDistanceKm,
  currentGradePct,
  effectiveGradePct,
  controlMode,
  apiKey,
  viewMode,
  onChangeViewMode,
  compact = false,
  ghosts,
  kmStats,
  coachBannerText,
  liveSegmentHud,
  hudTelemetry,
  hudWorkoutSlot,
  onResolvedRoute,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const svContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const svInstanceRef = useRef<any>(null);
  const svServiceRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const completedPolylineRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);
  const prMarkerRef = useRef<any>(null);
  const lastMarkerRef = useRef<any>(null);
  const pacerMarkerRef = useRef<any>(null);
  const lastSvDistRef = useRef<number>(-999);
  const lastPanoIdRef = useRef<string | null>(null);
  const lastSmartZoomRef = useRef<number | null>(null);
  const manualPanUntilRef = useRef<number>(0);
  const kmCardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [svAvailable, setSvAvailable] = useState(true);
  const [kinoHud, setKinoHud] = useState(false);
  const [showKmStrip, setShowKmStrip] = useState(true);
  const [snappedRoute, setSnappedRoute] = useState<VirtualRoute>(route);
  const [weather, setWeather] = useState<LiveLocationWeather | null>(null);
  const [cameraPaused, setCameraPaused] = useState(false);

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

  // Garmin ClimbPro upcoming steep ramp radar
  const climbAlert = useMemo(
    () =>
      endlessPos.direction === 'forward'
        ? scanUpcomingClimb(activeRoute.points, endlessPos.routeDistKm)
        : null,
    [activeRoute.points, endlessPos.direction, endlessPos.routeDistKm]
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
  const showMap = effectiveView === 'satellite' || effectiveView === 'split';
  const showStreetView = effectiveView === 'streetview' || effectiveView === 'split';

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

  // Initialize / update Google Map instance (without resetting center on kinoHud toggle)
  useEffect(() => {
    if (!mapsReady || !showMap || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    const start = activeRoute.points[0] ?? { lat: 46.556, lng: 8.567 };

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapContainerRef.current, {
        center: { lat: start.lat, lng: start.lng },
        zoom: 16,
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
      lastSmartZoomRef.current = 16;

      // If user manually drags the map, pause auto-follow for 8s then smoothly resume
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
      strokeColor: '#38bdf8',
      strokeOpacity: 0.85,
      strokeWeight: 5,
      zIndex: 2,
      map,
    });

    if (completedPolylineRef.current) {
      completedPolylineRef.current.setMap(null);
    }
    completedPolylineRef.current = new gmaps.Polyline({
      path: [],
      geodesic: true,
      strokeColor: '#22c55e',
      strokeOpacity: 0.96,
      strokeWeight: 6,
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
          scale: 6.5,
          rotation: 0,
          fillColor: '#38bdf8',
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
  }, [mapsReady, showMap, activeRoute]);

  // Toggle clean distraction-free UI when entering/leaving Kino-HUD without resetting camera position
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setOptions({
      disableDefaultUI: kinoHud,
      mapTypeControl: !kinoHud,
      zoomControl: !kinoHud,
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
      lastSmartZoomRef.current = null;
    }
  }, [showMap]);

  // Hands-free Navi camera: directional arrow, completed green track, look-ahead pan & dynamic smart zoom
  useEffect(() => {
    if (!showMap || !mapInstanceRef.current || !riderMarkerRef.current) return;
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    const pos = { lat: currentPoint.lat, lng: currentPoint.lng };

    riderMarkerRef.current.setPosition(pos);
    if (gmaps) {
      riderMarkerRef.current.setIcon({
        path: gmaps.SymbolPath.FORWARD_CLOSED_ARROW,
        scale: 6.5,
        rotation: currentHeading,
        fillColor: '#38bdf8',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2.5,
      });
    }

    // Update emerald green conquered-road polyline behind the rider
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

    // Look-ahead Navi target: look ~90m ahead on climbs, ~180m ahead on fast flats
    const lookAheadKm = currentGradePct >= 5 || riderSpeed < 18 ? 0.09 : riderSpeed >= 32 ? 0.18 : 0.13;
    const aheadPos = getEndlessRoutePosition(activeRoute.points, currentDistanceKm + lookAheadKm).point;
    map.panTo({ lat: aheadPos.lat, lng: aheadPos.lng });

    // Dynamic smart zoom: closer on Alpine climbs/hairpins, wider on fast flats
    const targetZoom =
      currentGradePct >= 6 || riderSpeed < 16 ? 17 : riderSpeed >= 32 && currentGradePct < 2 ? 15 : 16;
    if (lastSmartZoomRef.current !== targetZoom) {
      lastSmartZoomRef.current = targetZoom;
      map.setZoom(targetZoom);
    }

    if (typeof map.setHeading === 'function') {
      map.setHeading(currentHeading);
    }
  }, [
    showMap,
    activeRoute.points,
    currentDistanceKm,
    endlessPos.routeDistKm,
    currentPoint.lat,
    currentPoint.lng,
    currentHeading,
    currentGradePct,
    riderSpeed,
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

  // Initialize single StreetViewPanorama instance (stays in Google Maps free tier!)
  useEffect(() => {
    if (!mapsReady || !showStreetView || !svContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    if (!svServiceRef.current) {
      svServiceRef.current = new gmaps.StreetViewService();
    }

    if (!svInstanceRef.current) {
      svInstanceRef.current = new gmaps.StreetViewPanorama(svContainerRef.current, {
        position: { lat: currentPoint.lat, lng: currentPoint.lng },
        pov: { heading: currentHeading, pitch: 2 },
        zoom: 1,
        addressControl: false,
        linksControl: false,
        panControl: false,
        enableCloseButton: false,
        fullscreenControl: false,
        motionTracking: false,
        motionTrackingControl: false,
      });
      lastSvDistRef.current = -999;
      lastPanoIdRef.current = null;
    }
  }, [mapsReady, showStreetView, currentPoint.lat, currentPoint.lng, currentHeading]);

  useEffect(() => {
    if (!showStreetView) {
      svInstanceRef.current = null;
      lastSvDistRef.current = -999;
      lastPanoIdRef.current = null;
    }
  }, [showStreetView]);

  // Smoothly turn Street View camera into hairpins even between panorama steps
  useEffect(() => {
    if (!mapsReady || !showStreetView || !svInstanceRef.current || !svAvailable) return;
    svInstanceRef.current.setPov({
      heading: currentHeading,
      pitch: Math.max(-5, Math.min(10, Math.round(currentGradePct * 0.65))),
    });
  }, [mapsReady, showStreetView, svAvailable, currentHeading, currentGradePct]);

  // Advance Street View position every ~20m along the route (zero-flicker pano deduplication)
  useEffect(() => {
    if (!mapsReady || !showStreetView || !svInstanceRef.current || !svServiceRef.current) return;
    const distDeltaKm = Math.abs(currentDistanceKm - lastSvDistRef.current);
    if (distDeltaKm < 0.02 && lastSvDistRef.current >= 0) return;

    lastSvDistRef.current = currentDistanceKm;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    svServiceRef.current.getPanorama(
      {
        location: { lat: currentPoint.lat, lng: currentPoint.lng },
        radius: 120,
        source: gmaps.StreetViewSource?.OUTDOOR,
      },
      (data: any, status: string) => {
        if (!svInstanceRef.current) return;
        if (status === 'OK' && data?.location?.pano) {
          setSvAvailable(true);
          const panoId = data.location.pano;
          if (lastPanoIdRef.current !== panoId) {
            lastPanoIdRef.current = panoId;
            svInstanceRef.current.setPano(panoId);
          }
          svInstanceRef.current.setPov({
            heading: currentHeading,
            pitch: Math.max(-5, Math.min(10, Math.round(currentGradePct * 0.65))),
          });
        } else {
          setSvAvailable(false);
        }
      }
    );
  }, [mapsReady, showStreetView, currentDistanceKm, currentPoint.lat, currentPoint.lng, currentHeading, currentGradePct]);

  // ClimbPro Grade-Colored Elevation Profile SVG
  const minEle = Math.min(...activeRoute.points.map((p) => p.eleM));
  const maxEle = Math.max(...activeRoute.points.map((p) => p.eleM));
  const eleSpan = Math.max(40, maxEle - minEle);
  const maxDist = Math.max(1, activeRoute.points[activeRoute.points.length - 1]?.distKm ?? 1);
  const W = 600;
  const H = kinoHud ? 92 : compact ? 62 : 76;

  // Per-kilometer Tour-de-France breakdown (km 1, km 2, ..., km N with avg grade %)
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

  // Hands-free auto-scroll of the active KM-Split card into center view
  useEffect(() => {
    if (!showKmStrip) return;
    const card = kmCardRefs.current[currentKmIndex];
    if (card && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentKmIndex, showKmStrip, kinoHud]);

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
  const gradeColor = getGradeColor(currentGradePct);

  const stageHeight = kinoHud ? '100%' : compact ? 255 : 330;

  return (
    <div
      className="route-stage-shell"
      style={
        kinoHud
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 950,
              borderRadius: 0,
              display: 'flex',
              flexDirection: 'column',
              background: '#0b0d10',
            }
          : undefined
      }
    >
      {/* Top Route Info, Live Weather, ClimbPro Radar & View Switcher */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '10px 14px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(13, 16, 22, 0.92)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5 }}>{activeRoute.name}</strong>
          <span
            className="mono"
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: 999,
              background: endlessPos.isLoop ? 'rgba(34, 197, 94, 0.14)' : 'rgba(56, 189, 248, 0.14)',
              color: endlessPos.isLoop ? '#4ade80' : '#38bdf8',
            }}
          >
            {endlessPos.isLoop
              ? `∞ Runde ${endlessPos.lapNumber}`
              : endlessPos.direction === 'return'
              ? `⇄ Rückweg (R${endlessPos.lapNumber})`
              : `⇄ Hinweg (R${endlessPos.lapNumber})`}
          </span>
          <span
            className="mono"
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: 999,
              background: `${gradeColor}22`,
              color: gradeColor,
            }}
          >
            {currentGradePct >= 0 ? `+${currentGradePct.toFixed(1)}` : currentGradePct.toFixed(1)} %
            {controlMode === 'sim' &&
            effectiveGradePct !== undefined &&
            Math.abs(effectiveGradePct - currentGradePct) >= 0.3
              ? ` (Rolle ${effectiveGradePct.toFixed(1)} %)`
              : ''}
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
            {currentPoint.eleM} m ü. M.
          </span>
          {weather && (
            <span
              style={{
                fontSize: 11,
                color: 'var(--text-secondary)',
                padding: '2px 7px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.05)',
              }}
              title="Aktuelles Wetter vor Ort (rein informativ, kein Einfluss auf Widerstand)"
            >
              {weather.icon} {weather.tempC} °C · {weather.label}
            </span>
          )}
          {climbAlert && (
            <span
              className="mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(249, 115, 22, 0.16)',
                color: '#fb923c',
              }}
            >
              <AlertTriangle size={11} />
              {climbAlert.label}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${effectiveView === 'satellite' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('satellite')}
          >
            <Globe2 size={13} />
            3D-Satellit
          </button>
          <button
            type="button"
            className={`btn btn-sm ${effectiveView === 'streetview' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('streetview')}
          >
            <Eye size={13} />
            Street View
          </button>
          <button
            type="button"
            className={`btn btn-sm ${effectiveView === 'split' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('split')}
          >
            <Columns2 size={13} />
            Split
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showKmStrip ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => setShowKmStrip((s) => !s)}
            title="Kilometer-Übersicht mit Steigung %, Watt & Puls ein-/ausblenden"
          >
            KM-Splits
          </button>
          <button
            type="button"
            className={`btn btn-sm ${kinoHud ? 'btn-danger' : 'btn-secondary'}`}
            onClick={() => setKinoHud((k) => !k)}
            title="Vollbild Kino-HUD mit transparenten Live-Werten"
          >
            {kinoHud ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {kinoHud ? 'HUD schliessen' : 'Kino-HUD'}
          </button>
          {!kinoHud && (
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'off' ? 'btn-accent' : 'btn-ghost'}`}
              onClick={() => onChangeViewMode(viewMode === 'off' ? 'satellite' : 'off')}
            >
              <EyeOff size={13} />
              {viewMode === 'off' ? 'Einblenden' : 'Aus'}
            </button>
          )}
        </div>
      </div>

      {/* Live Ghost Delta Strip (Gold = PR, Purple = Last Ride, Green = Pacer) */}
      {(prDelta || lastDelta || pacerDelta) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            padding: '6px 14px',
            background: 'rgba(11, 13, 16, 0.9)',
            borderBottom: '1px solid var(--border-subtle)',
            fontSize: 11.5,
            flexShrink: 0,
          }}
        >
          {prDelta && (
            <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#fbbf24' }} />
              <strong style={{ color: '#fbbf24' }}>PR:</strong>
              <span style={{ color: prDelta.ahead ? '#4ade80' : '#fb923c', fontWeight: 700 }}>
                {prDelta.label}
              </span>
            </span>
          )}
          {lastDelta && (
            <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#a78bfa' }} />
              <strong style={{ color: '#a78bfa' }}>Letzte:</strong>
              <span style={{ color: lastDelta.ahead ? '#4ade80' : '#fb923c', fontWeight: 600 }}>
                {lastDelta.label}
              </span>
            </span>
          )}
          {pacerDelta && ghosts?.pacerWkg && (
            <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: '#4ade80' }} />
              <strong style={{ color: '#4ade80' }}>Pacer ({ghosts.pacerWkg.toFixed(1)} W/kg):</strong>
              <span style={{ color: pacerDelta.ahead ? '#4ade80' : '#fb923c', fontWeight: 600 }}>
                {pacerDelta.label}
              </span>
            </span>
          )}
        </div>
      )}

      {/* Map / Street View Canvas Area + Floating Kino-HUD Overlays */}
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
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    effectiveView === 'split' ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr',
                  gap: 2,
                  background: 'var(--border-subtle)',
                  height: kinoHud ? '100%' : undefined,
                }}
              >
                {showStreetView && (
                  <div style={{ position: 'relative', height: stageHeight, background: '#0b0d10' }}>
                    <div ref={svContainerRef} style={{ width: '100%', height: '100%' }} />
                    {!svAvailable && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                          background: 'rgba(11, 13, 16, 0.82)',
                          color: 'var(--text-secondary)',
                          fontSize: 12.5,
                          padding: 16,
                          textAlign: 'center',
                        }}
                      >
                        <span>Auf diesem kurzen Streckenabschnitt gibt es kein Google Street View.</span>
                        {effectiveView === 'streetview' && (
                          <button
                            type="button"
                            className="btn btn-accent btn-sm"
                            onClick={() => onChangeViewMode('satellite')}
                          >
                            Auf 3D-Satellit wechseln
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {showMap && (
                  <div style={{ position: 'relative', height: stageHeight, background: '#0b0d10' }}>
                    <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
                    {cameraPaused && (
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
                            const lookAheadKm =
                              currentGradePct >= 5 || riderSpeed < 18 ? 0.09 : riderSpeed >= 32 ? 0.18 : 0.13;
                            const aheadPos = getEndlessRoutePosition(
                              activeRoute.points,
                              currentDistanceKm + lookAheadKm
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
              </div>
            )}

            {/* Coach Milestone Text Toast (ALWAYS visible as text, even when audio is muted!) */}
            {coachBannerText && (
              <div
                style={{
                  position: 'absolute',
                  top: kinoHud ? 78 : 12,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 25,
                  maxWidth: '90%',
                  padding: '8px 16px',
                  borderRadius: 999,
                  background: 'rgba(11, 13, 16, 0.88)',
                  border: '1px solid rgba(56, 189, 248, 0.5)',
                  color: '#f8fafc',
                  fontSize: 13,
                  fontWeight: 600,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                  backdropFilter: 'blur(8px)',
                  textAlign: 'center',
                }}
              >
                {coachBannerText}
              </div>
            )}

            {/* Garmin ClimbPro x Strava Live Segment Gamification Overlay */}
            {liveSegmentHud && liveSegmentHud.mode === 'upcoming' && (
              <div
                className="mono"
                style={{
                  position: 'absolute',
                  top: kinoHud ? (coachBannerText ? 122 : 82) : coachBannerText ? 54 : 12,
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

            {liveSegmentHud && liveSegmentHud.mode === 'active' && (() => {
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

                  {/* Segment Progress Bar */}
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

                  {/* Live Segment Metrics */}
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

                  {/* ClimbPro Upcoming Ramp Grade Blocks */}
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
                              border: isNow ? `1.5px solid #ffffff` : `1px solid ${isDone ? 'rgba(255,255,255,0.1)' : `${c}80`}`,
                              color: isDone ? 'var(--text-tertiary)' : c,
                              opacity: isDone ? 0.55 : 1,
                            }}
                          >
                            {sl.avgGradePct >= 0 ? `${sl.avgGradePct}%` : `${sl.avgGradePct}%`}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {liveSegmentHud && liveSegmentHud.mode === 'finished' && (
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

            {/* Floating Pro-HUD Telemetry Bar in Kino-HUD Fullscreen Mode */}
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
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  pointerEvents: 'none',
                }}
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', pointerEvents: 'auto' }}>
                  <div
                    className="mono"
                    style={{
                      padding: '8px 14px',
                      borderRadius: 12,
                      background: 'rgba(11, 13, 16, 0.78)',
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(56, 189, 248, 0.4)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>LEISTUNG</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#38bdf8' }}>
                      {hudTelemetry.powerWatts} <span style={{ fontSize: 12 }}>W</span>
                      {controlMode === 'erg' && hudTelemetry.targetWatts > 0 && (
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)', marginLeft: 6 }}>
                          Ziel {hudTelemetry.targetWatts} W
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      padding: '8px 14px',
                      borderRadius: 12,
                      background: 'rgba(11, 13, 16, 0.78)',
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255,255,255,0.12)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>PULS</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: '#f87171' }}>
                      {hudTelemetry.heartRateBpm} <span style={{ fontSize: 12 }}>bpm</span>
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      padding: '8px 14px',
                      borderRadius: 12,
                      background: 'rgba(11, 13, 16, 0.78)',
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255,255,255,0.12)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>KADENZ · TEMPO</div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>
                      {hudTelemetry.cadenceRpm} <span style={{ fontSize: 12 }}>rpm</span>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 8 }}>
                        {hudTelemetry.speedKmh.toFixed(1)} km/h
                      </span>
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      padding: '8px 14px',
                      borderRadius: 12,
                      background: 'rgba(11, 13, 16, 0.78)',
                      backdropFilter: 'blur(10px)',
                      border: '1px solid rgba(255,255,255,0.12)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>ZEIT · DISTANZ</div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>
                      {formatClock(hudTelemetry.elapsedSec)}
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 8 }}>
                        {currentDistanceKm.toFixed(2)} km
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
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
                    className={`btn btn-sm ${hudTelemetry.audioEnabled ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={hudTelemetry.onToggleAudio}
                    title="Coach-Sprachausgabe stummschalten"
                  >
                    {hudTelemetry.audioEnabled ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} />}
                    {hudTelemetry.audioEnabled ? 'Ton AN' : 'Stumm'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Dock: Pass Progress Bar + Tour-de-France KM-Splits + Large ClimbPro Profile */}
          <div
            style={{
              padding: '10px 14px 12px',
              background: 'rgba(11, 13, 16, 0.96)',
              borderTop: '1px solid var(--border-subtle)',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {/* Pass / Route Progress Bar */}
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
              <div
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)',
                  overflow: 'hidden',
                }}
              >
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

            {/* Tour-de-France Kilometer-Übersicht (Steigung % + erledigte KM mit Watt & Puls) */}
            {showKmStrip && (
              <div
                style={{
                  display: 'flex',
                  gap: 6,
                  overflowX: 'auto',
                  paddingBottom: 2,
                }}
              >
                {kmSegments.map((seg) => {
                  const completed = endlessPos.routeDistKm >= seg.km || (endlessPos.lapNumber > 1 && endlessPos.isLoop);
                  const isCurrent = seg.km === currentKmIndex && !completed;
                  const stat = kmStats?.[seg.km];
                  return (
                    <div
                      key={seg.km}
                      ref={(el) => {
                        kmCardRefs.current[seg.km] = el;
                      }}
                      className="mono"
                      style={{
                        flex: '0 0 auto',
                        minWidth: stat ? 94 : 62,
                        padding: '5px 8px',
                        borderRadius: 8,
                        background: completed
                          ? 'rgba(34, 197, 94, 0.12)'
                          : isCurrent
                          ? 'rgba(56, 189, 248, 0.16)'
                          : 'rgba(255,255,255,0.03)',
                        border: isCurrent
                          ? '1px solid rgba(56, 189, 248, 0.7)'
                          : completed
                          ? '1px solid rgba(34, 197, 94, 0.35)'
                          : '1px solid var(--border-subtle)',
                        fontSize: 10.5,
                        lineHeight: 1.35,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ color: 'var(--text-tertiary)', fontWeight: 600 }}>KM {seg.km}</span>
                        <span style={{ color: seg.color, fontWeight: 700 }}>
                          {seg.avgGradePct >= 0 ? `+${seg.avgGradePct}` : seg.avgGradePct}%
                        </span>
                      </div>
                      {stat ? (
                        <div style={{ color: '#4ade80', fontWeight: 700, marginTop: 2, fontSize: 10 }}>
                          ✓ {stat.avgPower}W · {stat.avgHr}bpm
                        </div>
                      ) : completed ? (
                        <div style={{ color: '#4ade80', fontWeight: 600, marginTop: 2, fontSize: 10 }}>✓ Fertig</div>
                      ) : isCurrent ? (
                        <div style={{ color: '#38bdf8', fontWeight: 600, marginTop: 2, fontSize: 10 }}>▶ Aktiv</div>
                      ) : (
                        <div style={{ color: 'var(--text-tertiary)', marginTop: 2, fontSize: 10 }}>–</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Large ClimbPro Grade-Colored Elevation Profile */}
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

            {kinoHud && hudWorkoutSlot && <div>{hudWorkoutSlot}</div>}
          </div>
        </>
      )}
    </div>
  );
};
