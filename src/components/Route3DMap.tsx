import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Check, MapPin, RotateCcw, Search } from 'lucide-react';
import {
  buildCyclingRouteFromWaypoints,
  searchPlaces,
  type ClickedWaypoint,
  type PlaceSuggestion,
} from '../services/routes/routeBuilder';
import type { RoutePoint, VirtualRoute } from '../types/cycling';

interface Route3DMapProps {
  route: VirtualRoute;
  currentDistanceKm: number;
  currentGradePct: number;
  effectiveGradePct?: number;
  mapboxToken?: string;
  builderMode?: boolean;
  onRouteCreated?: (newRoute: VirtualRoute) => void;
  onExitBuilder?: () => void;
}

function getGradeColor(gradePct: number): string {
  if (gradePct >= 10) return '#ef4444';
  if (gradePct >= 7) return '#f97316';
  if (gradePct >= 4) return '#eab308';
  if (gradePct >= 1.5) return '#22c55e';
  return '#38bdf8';
}

export function getRoutePointAtDistance(points: RoutePoint[], distanceKm: number): RoutePoint {
  if (points.length === 0) {
    return { lat: 46.7, lng: 8.6, eleM: 1000, distKm: 0, gradePct: 0 };
  }
  const maxDist = points[points.length - 1].distKm;
  const clamped = Math.max(0, Math.min(maxDist, distanceKm));
  for (let i = 1; i < points.length; i++) {
    if (points[i].distKm >= clamped) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const span = Math.max(0.0001, p1.distKm - p0.distKm);
      const t = (clamped - p0.distKm) / span;
      return {
        lat: p0.lat + (p1.lat - p0.lat) * t,
        lng: p0.lng + (p1.lng - p0.lng) * t,
        eleM: Math.round(p0.eleM + (p1.eleM - p0.eleM) * t),
        distKm: clamped,
        gradePct: p1.gradePct,
      };
    }
  }
  return points[points.length - 1];
}

export const Route3DMap: React.FC<Route3DMapProps> = ({
  route,
  currentDistanceKm,
  currentGradePct,
  effectiveGradePct,
  mapboxToken,
  builderMode = false,
  onRouteCreated,
  onExitBuilder,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const waypointMarkersRef = useRef<maplibregl.Marker[]>([]);
  const builderModeRef = useRef(builderMode);
  builderModeRef.current = builderMode;

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [waypoints, setWaypoints] = useState<ClickedWaypoint[]>([]);
  const [customRouteName, setCustomRouteName] = useState('');
  const [buildingRoute, setBuildingRoute] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const currentPoint = useMemo(
    () => getRoutePointAtDistance(route.points, currentDistanceKm),
    [route.points, currentDistanceKm]
  );

  // Initialize MapLibre GL map
  useEffect(() => {
    if (!containerRef.current) return;

    const start = route.points[0] ?? { lat: 46.7073, lng: 8.6012 };
    const tileUrl = mapboxToken
      ? `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/256/{z}/{x}/{y}@2x?access_token=${mapboxToken}`
      : 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png';

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          basemap: {
            type: 'raster',
            tiles: [tileUrl],
            tileSize: 256,
            attribution: mapboxToken ? '© Mapbox' : '© OpenStreetMap · CARTO',
          },
        },
        layers: [
          {
            id: 'basemap-layer',
            type: 'raster',
            source: 'basemap',
          },
        ],
      },
      center: [start.lng, start.lat],
      zoom: builderMode ? 12.2 : 13.5,
      pitch: builderMode ? 0 : 58,
      bearing: builderMode ? 0 : -25,
      attributionControl: false,
    });

    map.on('load', () => {
      const coords = route.points.map((p) => [p.lng, p.lat]);
      map.addSource('route-line', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: coords,
          },
        },
      });

      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route-line',
        paint: {
          'line-color': '#0b0d10',
          'line-width': 8,
          'line-opacity': 0.85,
        },
      });

      map.addLayer({
        id: 'route-core',
        type: 'line',
        source: 'route-line',
        paint: {
          'line-color': '#38bdf8',
          'line-width': 4,
          'line-opacity': 0.95,
        },
      });
    });

    // Click handler for Route Builder mode
    map.on('click', (e) => {
      if (!builderModeRef.current) return;
      setBuilderError(null);
      setWaypoints((prev) => [...prev, { lat: e.lngLat.lat, lng: e.lngLat.lng }]);
    });

    const el = document.createElement('div');
    el.style.width = '18px';
    el.style.height = '18px';
    el.style.borderRadius = '50%';
    el.style.background = '#38bdf8';
    el.style.border = '3px solid #ffffff';
    el.style.boxShadow = '0 0 16px rgba(56, 189, 248, 0.9)';

    const marker = new maplibregl.Marker({ element: el })
      .setLngLat([start.lng, start.lat])
      .addTo(map);

    mapRef.current = map;
    riderMarkerRef.current = marker;

    return () => {
      waypointMarkersRef.current.forEach((m) => m.remove());
      waypointMarkersRef.current = [];
      marker.remove();
      map.remove();
      mapRef.current = null;
      riderMarkerRef.current = null;
    };
  }, [route, mapboxToken]);

  // Adjust pitch/cursor cleanly when toggling builderMode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = builderMode ? 'crosshair' : '';
    map.easeTo({
      pitch: builderMode ? 0 : 58,
      bearing: builderMode ? 0 : -25,
      zoom: builderMode ? 12 : 13.5,
      duration: 500,
    });
    if (!builderMode) {
      setWaypoints([]);
      setSuggestions([]);
      setBuilderError(null);
    }
  }, [builderMode]);

  // Render numbered waypoint pins when clicking in Builder Mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    waypointMarkersRef.current.forEach((m) => m.remove());
    waypointMarkersRef.current = waypoints.map((wp, idx) => {
      const pin = document.createElement('div');
      pin.style.width = '24px';
      pin.style.height = '24px';
      pin.style.borderRadius = '50%';
      pin.style.background = idx === 0 ? '#22c55e' : idx === waypoints.length - 1 ? '#ef4444' : '#38bdf8';
      pin.style.color = '#0b0d10';
      pin.style.fontWeight = '700';
      pin.style.fontSize = '11px';
      pin.style.display = 'grid';
      pin.style.placeItems = 'center';
      pin.style.border = '2px solid #ffffff';
      pin.textContent = idx === 0 ? 'S' : idx === waypoints.length - 1 && waypoints.length > 1 ? 'Z' : String(idx + 1);
      return new maplibregl.Marker({ element: pin }).setLngLat([wp.lng, wp.lat]).addTo(map);
    });
  }, [waypoints]);

  // Follow rider smoothly in Ride Mode
  useEffect(() => {
    if (builderMode || !mapRef.current || !riderMarkerRef.current) return;
    riderMarkerRef.current.setLngLat([currentPoint.lng, currentPoint.lat]);
    mapRef.current.easeTo({
      center: [currentPoint.lng, currentPoint.lat],
      duration: 600,
    });
  }, [currentPoint.lat, currentPoint.lng, builderMode]);

  const handlePlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setBuilderError(null);
    try {
      const results = await searchPlaces(searchQuery);
      setSuggestions(results);
      if (results.length === 0) {
        setBuilderError('Kein Ort gefunden — probiere z. B. "Airolo", "Andermatt" oder "Interlaken".');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSelectPlace = (place: PlaceSuggestion) => {
    setSuggestions([]);
    setSearchQuery(place.label.split(',')[0]);
    mapRef.current?.flyTo({ center: [place.lng, place.lat], zoom: 12.6, duration: 800 });
  };

  const handleBuildRoute = async () => {
    if (waypoints.length < 2) return;
    setBuildingRoute(true);
    setBuilderError(null);
    try {
      const created = await buildCyclingRouteFromWaypoints(waypoints, customRouteName);
      setWaypoints([]);
      setCustomRouteName('');
      onRouteCreated?.(created);
      onExitBuilder?.();
    } catch (err: any) {
      setBuilderError(err?.message || 'Route konnte nicht berechnet werden.');
    } finally {
      setBuildingRoute(false);
    }
  };

  // ClimbPro SVG Elevation Profile
  const profileSvg = useMemo(() => {
    const pts = route.points;
    if (pts.length < 2) return null;
    const minEle = Math.min(...pts.map((p) => p.eleM)) - 40;
    const maxEle = Math.max(...pts.map((p) => p.eleM)) + 40;
    const maxDist = Math.max(0.1, pts[pts.length - 1].distKm);
    const W = 600;
    const H = 96;

    const toX = (d: number) => (d / maxDist) * W;
    const toY = (e: number) => H - ((e - minEle) / Math.max(1, maxEle - minEle)) * (H - 14) - 6;

    const segments = pts.slice(1).map((p, idx) => {
      const prev = pts[idx];
      const x1 = toX(prev.distKm);
      const y1 = toY(prev.eleM);
      const x2 = toX(p.distKm);
      const y2 = toY(p.eleM);
      return {
        key: idx,
        d: `M ${x1} ${H} L ${x1} ${y1} L ${x2} ${y2} L ${x2} ${H} Z`,
        color: getGradeColor(p.gradePct),
      };
    });

    const riderX = toX(currentPoint.distKm);
    const riderY = toY(currentPoint.eleM);

    return { W, H, segments, riderX, riderY };
  }, [route.points, currentPoint.distKm, currentPoint.eleM]);

  const remainingKm = Math.max(0, route.distanceKm - currentDistanceKm);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Inline Route Builder Controls when active */}
      {builderMode && (
        <div className="surface-card surface-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MapPin size={16} color="#22c55e" />
              <strong style={{ fontSize: 13.5 }}>Eigene Strecke auf der Karte klicken</strong>
              <span className="tag tag-blue">{waypoints.length} Punkte gesetzt</span>
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              1. Ort suchen → 2. Start (S) & Ziel (Z) auf der Karte klicken → 3. Route berechnen
            </span>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <form onSubmit={handlePlaceSearch} style={{ display: 'flex', gap: 6, flex: '1 1 220px' }}>
              <input
                type="text"
                className="text-input"
                placeholder="Ort oder Pass suchen (z.B. Airolo, Andermatt, Zürich)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={searching}>
                <Search size={14} />
                {searching ? '...' : 'Suchen'}
              </button>
            </form>

            <input
              type="text"
              className="text-input"
              style={{ flex: '1 1 180px' }}
              placeholder="Routenname (optional)"
              value={customRouteName}
              onChange={(e) => setCustomRouteName(e.target.value)}
            />

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setWaypoints([])}
              disabled={waypoints.length === 0}
            >
              <RotateCcw size={14} />
              Leeren
            </button>

            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={handleBuildRoute}
              disabled={waypoints.length < 2 || buildingRoute}
            >
              <Check size={14} />
              {buildingRoute ? 'Berechne Höhenprofil...' : 'Rennrad-Route berechnen'}
            </button>
          </div>

          {suggestions.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {suggestions.map((s) => (
                <button
                  key={`${s.lat}-${s.lng}`}
                  type="button"
                  className="prompt-chip"
                  onClick={() => handleSelectPlace(s)}
                >
                  {s.label.split(',').slice(0, 2).join(',')}
                </button>
              ))}
            </div>
          )}

          {builderError && <div style={{ fontSize: 12.5, color: '#fca5a5' }}>{builderError}</div>}
        </div>
      )}

      <div className="map-stage" style={{ height: builderMode ? 410 : 360 }}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        {!builderMode && (
          <div className="map-hud-overlay">
            <div className="map-hud-pill">
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{route.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {route.region} · {currentPoint.eleM} m ü. M. · noch {remainingKm.toFixed(1)} km
                </div>
              </div>
            </div>

            <div className="map-hud-pill">
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 10.5, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                  Strecken-Steigung
                </div>
                <div className="grade-badge" style={{ color: getGradeColor(currentGradePct) }}>
                  {currentGradePct >= 0 ? `+${currentGradePct.toFixed(1)}` : currentGradePct.toFixed(1)} %
                </div>
                {effectiveGradePct !== undefined && (
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Rolle: {effectiveGradePct >= 0 ? `+${effectiveGradePct.toFixed(1)}` : effectiveGradePct.toFixed(1)} %
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ClimbPro-style Live Elevation Profile */}
      {!builderMode && profileSvg && (
        <div className="surface-card surface-card-tight">
          <div className="card-header" style={{ marginBottom: 8 }}>
            <span className="card-title">Live-Höhenprofil (ClimbPro)</span>
            <span className="card-meta mono">
              {currentPoint.distKm.toFixed(2)} / {route.distanceKm.toFixed(1)} km · Ø {route.avgGradePct} % · Max{' '}
              {route.maxGradePct} %
            </span>
          </div>
          <svg
            viewBox={`0 0 ${profileSvg.W} ${profileSvg.H}`}
            style={{ width: '100%', height: 92, display: 'block', borderRadius: 8 }}
            preserveAspectRatio="none"
          >
            {profileSvg.segments.map((seg) => (
              <path key={seg.key} d={seg.d} fill={seg.color} fillOpacity={0.42} stroke={seg.color} strokeWidth={1.2} />
            ))}
            <line
              x1={profileSvg.riderX}
              y1={0}
              x2={profileSvg.riderX}
              y2={profileSvg.H}
              stroke="#ffffff"
              strokeWidth={2}
              strokeDasharray="3 3"
            />
            <circle
              cx={profileSvg.riderX}
              cy={profileSvg.riderY}
              r={5.5}
              fill="#ffffff"
              stroke="#0b0d10"
              strokeWidth={2}
            />
          </svg>
        </div>
      )}
    </div>
  );
};
