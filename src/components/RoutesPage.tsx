import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  MapPin,
  Mountain,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { VIRTUAL_ROUTES } from '../data/mockData';
import {
  buildGoogleCyclingRoute,
  loadGoogleMapsApi,
  searchGooglePlaces,
  type GooglePlaceSuggestion,
  type MapWaypoint,
} from '../services/maps/googleMapsLoader';
import { isLoopRoute } from '../services/routes/routeMath';
import type { RoutePoint, VirtualRoute } from '../types/cycling';

interface RoutesPageProps {
  googleMapsApiKey: string;
  customRoutes: VirtualRoute[];
  selectedRouteId: string | null;
  onAddCustomRoute: (route: VirtualRoute) => void;
  onDeleteCustomRoute: (routeId: string) => void;
  onRideRoute: (routeId: string) => void;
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

const MiniElevationSvg: React.FC<{ points: RoutePoint[] }> = ({ points }) => {
  if (points.length < 2) return null;
  const minEle = Math.min(...points.map((p) => p.eleM));
  const maxEle = Math.max(...points.map((p) => p.eleM));
  const span = Math.max(30, maxEle - minEle);
  const maxDist = Math.max(0.5, points[points.length - 1]?.distKm ?? 1);
  const W = 260;
  const H = 46;
  const line = points
    .map((p, i) => {
      const x = (p.distKm / maxDist) * W;
      const y = H - 4 - ((p.eleM - minEle) / span) * (H - 10);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const area = `${line} L ${W} ${H} L 0 ${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, display: 'block', marginTop: 8 }}>
      <path d={area} fill="rgba(56, 189, 248, 0.14)" />
      <path d={line} fill="none" stroke="#38bdf8" strokeWidth="1.8" />
    </svg>
  );
};

export const RoutesPage: React.FC<RoutesPageProps> = ({
  googleMapsApiKey,
  customRoutes,
  selectedRouteId,
  onAddCustomRoute,
  onDeleteCustomRoute,
  onRideRoute,
}) => {
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

  // Load Google Maps when planner opens
  useEffect(() => {
    if (!plannerOpen || !googleMapsApiKey) return;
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
  }, [plannerOpen, googleMapsApiKey]);

  // Initialize interactive planner map
  useEffect(() => {
    if (!plannerOpen || !mapsReady || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    if (!mapInstanceRef.current) {
      const map = new gmaps.Map(mapContainerRef.current, {
        center: { lat: 46.8182, lng: 8.2275 }, // Switzerland center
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

  // Render waypoint markers & dashed connecting line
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
    return (
      <div
        key={route.id}
        className="surface-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 10,
          borderColor: isSelected ? 'rgba(56, 189, 248, 0.55)' : undefined,
        }}
      >
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{route.name}</div>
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
              title={
                loop
                  ? 'Rundkurs: fährt nahtlos unendlich im Kreis (Runde 1, 2, 3...)'
                  : 'Punkt-zu-Punkt: dreht am Ziel automatisch um (Hin & Zurück)'
              }
            >
              {loop ? '∞ Rundkurs' : '⇄ Hin & Zurück'}
            </span>
          </div>

          <MiniElevationSvg points={route.points} />

          <div
            className="mono"
            style={{
              display: 'flex',
              gap: 14,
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
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-accent btn-sm"
            style={{ flex: 1 }}
            onClick={() => onRideRoute(route.id)}
          >
            <Play size={13} />
            Auf dieser Strecke fahren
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
          <h1 className="page-title">Strecken & Routenplaner</h1>
          <p className="page-subtitle">
            Plane eigene Velorouten mit Google Maps & Höhenprofil, importiere GPX oder wähle Schweizer Klassiker — alle
            Strecken laufen endlos (Rundkurs oder Hin & Zurück).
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

      {/* User's Saved Cloud Routes */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <MapPin size={16} color="#38bdf8" />
            Deine gespeicherten Strecken ({customRoutes.length})
          </h2>
        </div>

        {customRoutes.length === 0 ? (
          <div className="surface-card" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Noch keine eigenen Strecken gespeichert. Klicke oben auf <strong>«Neue Route planen»</strong> oder importiere
            eine <strong>GPX-Datei</strong> — deine Routen werden automatisch auf all deinen Geräten synchronisiert.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))',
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
            gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))',
            gap: 14,
          }}
        >
          {VIRTUAL_ROUTES.map((r) => renderRouteCard(r, false))}
        </div>
      </section>
    </>
  );
};
