import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  MapPin,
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
  snapClassicRouteToRoads,
  type GooglePlaceSuggestion,
  type MapWaypoint,
} from '../services/maps/googleMapsLoader';
import { formatTimeClock, getPrAndLastAttempts } from '../services/routes/ghostEngine';
import { isLoopRoute } from '../services/routes/routeMath';
import type { RouteAttempt, RoutePoint, VirtualRoute } from '../types/cycling';

interface RoutesPageProps {
  googleMapsApiKey: string;
  customRoutes: VirtualRoute[];
  routeAttempts: RouteAttempt[];
  routeProgress: Record<string, number>;
  selectedRouteId: string | null;
  onAddCustomRoute: (route: VirtualRoute) => void;
  onDeleteCustomRoute: (routeId: string) => void;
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

    const step = Math.max(1, Math.floor(trkpts.length / 90));
    const sampled = trkpts.filter((_, idx) => idx % step === 0 || idx === trkpts.length - 1);
    const points: RoutePoint[] = [];
    let totalKm = 0;
    let elevGain = 0;
    let maxGrade = 0;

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

    sampled.forEach((el, idx) => {
      const lat = parseFloat(el.getAttribute('lat') || '0');
      const lng = parseFloat(el.getAttribute('lon') || '0');
      const eleM = Math.round(parseFloat(el.querySelector('ele')?.textContent || '500'));
      if (idx === 0) {
        points.push({ lat, lng, eleM, distKm: 0, gradePct: 0 });
      } else {
        const prev = points[points.length - 1];
        const segKm = Math.max(0.02, haversine(prev.lat, prev.lng, lat, lng));
        totalKm += segKm;
        const dEle = eleM - prev.eleM;
        if (dEle > 0) elevGain += dEle;
        const gradePct = Number(Math.max(-12, Math.min(18, (dEle / (segKm * 1000)) * 100)).toFixed(1));
        if (gradePct > maxGrade) maxGrade = gradePct;
        points.push({ lat, lng, eleM, distKm: Number(totalKm.toFixed(2)), gradePct });
      }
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

export const RoutesPage: React.FC<RoutesPageProps> = ({
  googleMapsApiKey,
  customRoutes,
  routeAttempts,
  routeProgress,
  selectedRouteId,
  onAddCustomRoute,
  onDeleteCustomRoute,
  onRideRoute,
}) => {
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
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
  const previewPolyRef = useRef<any>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GooglePlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [waypoints, setWaypoints] = useState<MapWaypoint[]>([]);
  const [routeName, setRouteName] = useState('');
  const [building, setBuilding] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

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

  // Initialize interactive planner map
  useEffect(() => {
    if (!plannerOpen || !mapsReady || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    if (!mapInstanceRef.current) {
      const map = new gmaps.Map(mapContainerRef.current, {
        center: { lat: 46.8182, lng: 8.2275 },
        zoom: 9,
        mapTypeId: 'hybrid',
        tilt: 0,
        draggableCursor: 'crosshair',
        streetViewControl: false,
        fullscreenControl: true,
      });

      map.addListener('click', (e: any) => {
        if (!e?.latLng) return;
        setWaypoints((prev) => [...prev, { lat: e.latLng.lat(), lng: e.latLng.lng() }]);
        setBuilderError(null);
      });

      mapInstanceRef.current = map;
    }

    return () => {
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current = [];
      if (previewPolyRef.current) {
        previewPolyRef.current.setMap(null);
        previewPolyRef.current = null;
      }
      mapInstanceRef.current = null;
    };
  }, [plannerOpen, mapsReady]);

  // Render waypoint markers in planner
  useEffect(() => {
    const gmaps = (window as any).google?.maps;
    const map = mapInstanceRef.current;
    if (!gmaps || !map) return;

    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = waypoints.map((wp, idx) => {
      const isLast = idx === waypoints.length - 1 && waypoints.length > 1;
      const label = idx === 0 ? 'S' : isLast ? 'Z' : String(idx + 1);
      return new gmaps.Marker({
        position: { lat: wp.lat, lng: wp.lng },
        map,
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
          strokeWeight: 2,
        },
      });
    });

    if (previewPolyRef.current) {
      previewPolyRef.current.setMap(null);
      previewPolyRef.current = null;
    }
    if (waypoints.length >= 2) {
      previewPolyRef.current = new gmaps.Polyline({
        path: waypoints.map((w) => ({ lat: w.lat, lng: w.lng })),
        geodesic: true,
        strokeColor: '#38bdf8',
        strokeOpacity: 0.7,
        strokeWeight: 3,
        map,
      });
    }
  }, [waypoints]);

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
    setWaypoints((prev) => [...prev, { lat: s.lat, lng: s.lng, label: s.label }]);
    setSuggestions([]);
    setSearchQuery('');
  };

  const handleCloseLoop = () => {
    if (waypoints.length < 2) return;
    setWaypoints((prev) => [...prev, { lat: prev[0].lat, lng: prev[0].lng, label: prev[0].label }]);
  };

  const handleBuildRoute = async () => {
    if (waypoints.length < 2) {
      setBuilderError('Bitte mindestens Start und Ziel auf der Karte anklicken.');
      return;
    }
    setBuilding(true);
    setBuilderError(null);
    try {
      const created = await buildGoogleCyclingRoute(waypoints, routeName, googleMapsApiKey);
      onAddCustomRoute(created);
      setWaypoints([]);
      setRouteName('');
      setPlannerOpen(false);
      setStatusMessage(
        `Strecke "${created.name}" (${created.distanceKm} km · ${created.elevationGainM} hm) in der Cloud gespeichert!`
      );
    } catch (err: any) {
      setBuilderError(err?.message || 'Route konnte nicht berechnet werden.');
    } finally {
      setBuilding(false);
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

      {/* Interactive Full-Size Google Maps Route Planner */}
      {plannerOpen && (
        <section className="surface-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div
            style={{
              padding: '14px 16px',
              background: 'rgba(56, 189, 248, 0.08)',
              borderBottom: '1px solid rgba(56, 189, 248, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 700, color: '#38bdf8' }}>
              Google Maps Velorouten-Planer
            </div>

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
                style={{ flex: '0 1 230px', padding: '8px 12px', fontSize: 13 }}
                placeholder="Routenname (z. B. Hausrunde)"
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

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {waypoints.length === 0
                  ? '1. Klicke auf der Karte deinen Startpunkt an (oder suche oben einen Ort).'
                  : waypoints.length === 1
                  ? 'Startpunkt gesetzt — klicke jetzt Zwischenpunkte & dein Ziel an.'
                  : `${waypoints.length} Wegpunkte gesetzt — bereit zum Berechnen!`}
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {waypoints.length >= 2 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleCloseLoop}
                    title="Verbindet das Ende wieder mit dem Startpunkt für einen echten Rundkurs"
                  >
                    <Repeat size={13} />
                    Als Rundkurs schliessen
                  </button>
                )}
                {waypoints.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setWaypoints((prev) => prev.slice(0, -1))}
                  >
                    <RotateCcw size={13} />
                    Rückgängig
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  disabled={waypoints.length < 2 || building}
                  onClick={handleBuildRoute}
                >
                  <Check size={14} />
                  {building ? 'Berechne Veloroute & Höhen...' : 'Route berechnen & speichern'}
                </button>
              </div>
            </div>

            {builderError && <div style={{ fontSize: 12.5, color: '#f59e0b' }}>{builderError}</div>}
          </div>

          {!googleMapsApiKey ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
              Bitte zuerst deinen Google Maps API-Key in den Einstellungen hinterlegen.
            </div>
          ) : mapsError ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#fca5a5', fontSize: 13 }}>{mapsError}</div>
          ) : (
            <div ref={mapContainerRef} style={{ width: '100%', height: 420, background: '#0b0d10' }} />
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
              gridTemplateColumns: 'repeat(auto-fill, minmax(295px, 1fr))',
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
            gridTemplateColumns: 'repeat(auto-fill, minmax(295px, 1fr))',
            gap: 14,
          }}
        >
          {resolvedClassics.map((r) => renderRouteCard(r, false))}
        </div>
      </section>
    </>
  );
};
