import React, { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { RoutePoint, VirtualRoute } from '../types/cycling';

interface Route3DMapProps {
  route: VirtualRoute;
  currentDistanceKm: number;
  currentGradePct: number;
  mapboxToken?: string;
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
  mapboxToken,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);

  const currentPoint = useMemo(
    () => getRoutePointAtDistance(route.points, currentDistanceKm),
    [route.points, currentDistanceKm]
  );

  // Initialize MapLibre GL map (supports dark basemap out-of-the-box + optional Mapbox satellite/3D)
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
      zoom: 13.5,
      pitch: 58,
      bearing: -25,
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
    markerRef.current = marker;

    return () => {
      marker.remove();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [route, mapboxToken]);

  // Follow rider smoothly as distance increases
  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    markerRef.current.setLngLat([currentPoint.lng, currentPoint.lat]);
    mapRef.current.easeTo({
      center: [currentPoint.lng, currentPoint.lat],
      duration: 600,
    });
  }, [currentPoint.lat, currentPoint.lng]);

  // Build ClimbPro SVG Elevation Profile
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
      <div className="map-stage">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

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
                Aktuelle Steigung (FTMS SIM)
              </div>
              <div className="grade-badge" style={{ color: getGradeColor(currentGradePct) }}>
                {currentGradePct >= 0 ? `+${currentGradePct.toFixed(1)}` : currentGradePct.toFixed(1)} %
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ClimbPro-style Live Elevation Profile */}
      {profileSvg && (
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
