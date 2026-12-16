import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Eye, EyeOff, Globe2 } from 'lucide-react';
import {
  computeBearingDeg,
  loadGoogleMapsApi,
} from '../services/maps/googleMapsLoader';
import { getEndlessRoutePosition } from '../services/routes/routeMath';
import type { VirtualRoute } from '../types/cycling';

export type MapVisualMode = 'satellite' | 'streetview' | 'split' | 'off';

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
}

function getGradeColor(gradePct: number): string {
  if (gradePct >= 10) return '#ef4444';
  if (gradePct >= 7) return '#f97316';
  if (gradePct >= 4) return '#eab308';
  if (gradePct >= 1.5) return '#22c55e';
  return '#38bdf8';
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
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const svContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const svInstanceRef = useRef<any>(null);
  const svServiceRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);
  const lastSvDistRef = useRef<number>(-999);

  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [svAvailable, setSvAvailable] = useState(true);

  // Endless Zwift-style progression (loops seamlessly or reverses smoothly at summit)
  const endlessPos = useMemo(
    () => getEndlessRoutePosition(route.points, currentDistanceKm),
    [route.points, currentDistanceKm]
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

  const showMap = viewMode === 'satellite' || viewMode === 'split';
  const showStreetView = viewMode === 'streetview' || viewMode === 'split';

  // Load Google Maps JavaScript API once
  useEffect(() => {
    if (!apiKey || viewMode === 'off') return;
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
  }, [apiKey, viewMode]);

  // Initialize / update Google Map instance when route or visibility changes
  useEffect(() => {
    if (!mapsReady || !showMap || !mapContainerRef.current) return;
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    const start = route.points[0] ?? { lat: 46.556, lng: 8.567 };

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = new gmaps.Map(mapContainerRef.current, {
        center: { lat: start.lat, lng: start.lng },
        zoom: 15,
        mapTypeId: 'hybrid',
        tilt: 45,
        heading: 0,
        disableDefaultUI: false,
        streetViewControl: false,
        fullscreenControl: false,
        mapTypeControl: true,
        mapTypeControlOptions: {
          position: gmaps.ControlPosition.TOP_LEFT,
        },
      });
    }

    const map = mapInstanceRef.current;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
    }
    polylineRef.current = new gmaps.Polyline({
      path: route.points.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: '#38bdf8',
      strokeOpacity: 0.92,
      strokeWeight: 5,
      map,
    });

    if (!riderMarkerRef.current) {
      riderMarkerRef.current = new gmaps.Marker({
        position: { lat: start.lat, lng: start.lng },
        map,
        title: 'Aktuelle Position',
        icon: {
          path: gmaps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: '#38bdf8',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 3,
        },
      });
    } else {
      riderMarkerRef.current.setMap(map);
    }

    map.setCenter({ lat: start.lat, lng: start.lng });
    map.setTilt(45);
  }, [mapsReady, showMap, route]);

  // Clean up map instance when container unmounts
  useEffect(() => {
    if (!showMap) {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      if (riderMarkerRef.current) {
        riderMarkerRef.current.setMap(null);
        riderMarkerRef.current = null;
      }
      mapInstanceRef.current = null;
    }
  }, [showMap]);

  // Move live rider marker smoothly along the endless route
  useEffect(() => {
    if (!showMap || !mapInstanceRef.current || !riderMarkerRef.current) return;
    const pos = { lat: currentPoint.lat, lng: currentPoint.lng };
    riderMarkerRef.current.setPosition(pos);
    mapInstanceRef.current.panTo(pos);
    if (typeof mapInstanceRef.current.setHeading === 'function') {
      mapInstanceRef.current.setHeading(currentHeading);
    }
  }, [showMap, currentPoint.lat, currentPoint.lng, currentHeading]);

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
    }
  }, [mapsReady, showStreetView, currentPoint.lat, currentPoint.lng, currentHeading]);

  useEffect(() => {
    if (!showStreetView) {
      svInstanceRef.current = null;
      lastSvDistRef.current = -999;
    }
  }, [showStreetView]);

  // Advance Street View position every ~30m along the endless route
  useEffect(() => {
    if (!mapsReady || !showStreetView || !svInstanceRef.current || !svServiceRef.current) return;
    const distDeltaKm = Math.abs(currentDistanceKm - lastSvDistRef.current);
    if (distDeltaKm < 0.03 && lastSvDistRef.current >= 0) return;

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
          svInstanceRef.current.setPano(data.location.pano);
          svInstanceRef.current.setPov({
            heading: currentHeading,
            pitch: Math.max(-5, Math.min(10, Math.round(currentGradePct * 0.6))),
          });
        } else {
          setSvAvailable(false);
        }
      }
    );
  }, [mapsReady, showStreetView, currentDistanceKm, currentPoint.lat, currentPoint.lng, currentHeading, currentGradePct]);

  // Elevation profile SVG
  const minEle = Math.min(...route.points.map((p) => p.eleM));
  const maxEle = Math.max(...route.points.map((p) => p.eleM));
  const eleSpan = Math.max(40, maxEle - minEle);
  const maxDist = Math.max(1, route.points[route.points.length - 1]?.distKm ?? 1);
  const W = 600;
  const H = compact ? 50 : 66;

  const profileCoords = route.points.map((p) => {
    const x = (p.distKm / maxDist) * W;
    const y = H - 6 - ((p.eleM - minEle) / eleSpan) * (H - 14);
    return { x, y };
  });
  const profileLine = profileCoords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const profileArea = `${profileLine} L ${W} ${H} L 0 ${H} Z`;
  const riderX = Math.min(W, Math.max(0, (endlessPos.routeDistKm / maxDist) * W));
  const riderY = H - 6 - ((currentPoint.eleM - minEle) / eleSpan) * (H - 14);
  const gradeColor = getGradeColor(currentGradePct);

  const stageHeight = compact ? 245 : 320;

  return (
    <div className="route-stage-shell">
      {/* Top Route Info & View Switcher */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '10px 14px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'rgba(13, 16, 22, 0.85)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5 }}>{route.name}</strong>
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
              ? `⇄ Rückweg (Runde ${endlessPos.lapNumber})`
              : `⇄ Hinweg (Runde ${endlessPos.lapNumber})`}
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
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'satellite' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('satellite')}
            title="Google Maps 3D-Satellit"
          >
            <Globe2 size={13} />
            3D-Satellit
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'streetview' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('streetview')}
            title="Google Street View Ego-Perspektive"
          >
            <Eye size={13} />
            Street View
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'split' ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => onChangeViewMode('split')}
            title="Split-Screen: Street View & 3D-Satellit"
          >
            <Columns2 size={13} />
            Split
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'off' ? 'btn-accent' : 'btn-ghost'}`}
            onClick={() => onChangeViewMode(viewMode === 'off' ? 'satellite' : 'off')}
            title="Karte ein-/ausblenden"
          >
            <EyeOff size={13} />
            {viewMode === 'off' ? 'Einblenden' : 'Aus'}
          </button>
        </div>
      </div>

      {/* Map / Street View Canvas Area */}
      {viewMode !== 'off' && (
        <>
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
                  viewMode === 'split' ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr',
                gap: 2,
                background: 'var(--border-subtle)',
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
                      {viewMode === 'streetview' && (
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
                </div>
              )}
            </div>
          )}

          {/* Elevation Profile Bar */}
          <div style={{ padding: '8px 14px 10px', background: 'rgba(11, 13, 16, 0.92)' }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, display: 'block' }}>
              <defs>
                <linearGradient id="gmapsEleGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <path d={profileArea} fill="url(#gmapsEleGrad)" />
              <path d={profileLine} fill="none" stroke="#38bdf8" strokeWidth="2.2" />
              <line
                x1={riderX}
                y1={0}
                x2={riderX}
                y2={H}
                stroke="rgba(255,255,255,0.28)"
                strokeDasharray="3 3"
              />
              <circle cx={riderX} cy={riderY} r="4.5" fill="#38bdf8" stroke="#ffffff" strokeWidth="2" />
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
              <span>0 km · {route.points[0]?.eleM ?? minEle} m</span>
              <span>
                Strecke: {endlessPos.routeDistKm.toFixed(2)} / {route.distanceKm} km · Gesamt:{' '}
                {currentDistanceKm.toFixed(2)} km
              </span>
              <span>
                {route.distanceKm} km · {route.points[route.points.length - 1]?.eleM ?? maxEle} m
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
