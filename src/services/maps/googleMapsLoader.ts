import type { RoutePoint, VirtualRoute } from '../../types/cycling';

export interface GooglePlaceSuggestion {
  label: string;
  placeId: string;
  lat: number;
  lng: number;
}

export interface MapWaypoint {
  lat: number;
  lng: number;
  label?: string;
}

let loadPromise: Promise<any> | null = null;
let loadedApiKey: string | null = null;

/**
 * Dynamically loads the Google Maps JavaScript API (with Places & Geometry libraries) once.
 */
export function loadGoogleMapsApi(apiKey: string): Promise<any> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return Promise.reject(new Error('Kein Google Maps API-Key konfiguriert.'));
  }

  const win = window as any;
  if (win.google?.maps && loadedApiKey === cleanKey) {
    return Promise.resolve(win.google.maps);
  }

  if (loadPromise && loadedApiKey === cleanKey) {
    return loadPromise;
  }

  loadedApiKey = cleanKey;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('fb-google-maps-script');
    if (existing) existing.remove();

    const callbackName = '__fbInitGoogleMaps';
    win[callbackName] = () => {
      delete win[callbackName];
      if (win.google?.maps) {
        resolve(win.google.maps);
      } else {
        loadPromise = null;
        reject(new Error('Google Maps API konnte nicht initialisiert werden.'));
      }
    };

    const script = document.createElement('script');
    script.id = 'fb-google-maps-script';
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      cleanKey
    )}&v=weekly&libraries=places,geometry&language=de&region=CH&callback=${callbackName}`;
    script.onerror = () => {
      delete win[callbackName];
      loadPromise = null;
      reject(new Error('Google Maps Script konnte nicht geladen werden (Netzwerk oder ungültiger API-Key).'));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/**
 * Searches Swiss & global places/passes via Google Geocoder (works cleanly with Maps JS API).
 */
export async function searchGooglePlaces(query: string): Promise<GooglePlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const gmaps = (window as any).google?.maps;
  if (!gmaps) return [];

  // Prefer Places AutocompleteService when enabled, fall back to Geocoder
  try {
    if (gmaps.places?.AutocompleteService) {
      const ac = new gmaps.places.AutocompleteService();
      const predictions: any[] = await new Promise((resolve) => {
        ac.getPlacePredictions(
          {
            input: q,
            componentRestrictions: { country: ['ch', 'it', 'at', 'de', 'fr'] },
          },
          (res: any[], status: string) => {
            if (status === 'OK' && Array.isArray(res)) resolve(res.slice(0, 5));
            else resolve([]);
          }
        );
      });

      if (predictions.length > 0) {
        const geocoder = new gmaps.Geocoder();
        const resolved = await Promise.all(
          predictions.slice(0, 4).map(
            (p) =>
              new Promise<GooglePlaceSuggestion | null>((resolve) => {
                geocoder.geocode({ placeId: p.place_id }, (results: any[], status: string) => {
                  if (status === 'OK' && results?.[0]?.geometry?.location) {
                    const loc = results[0].geometry.location;
                    resolve({
                      label: p.description,
                      placeId: p.place_id,
                      lat: loc.lat(),
                      lng: loc.lng(),
                    });
                  } else {
                    resolve(null);
                  }
                });
              })
          )
        );
        const filtered = resolved.filter((x): x is GooglePlaceSuggestion => x !== null);
        if (filtered.length > 0) return filtered;
      }
    }
  } catch {
    // Fall back to Geocoder below
  }

  return new Promise((resolve) => {
    const geocoder = new gmaps.Geocoder();
    geocoder.geocode({ address: q, region: 'CH' }, (results: any[], status: string) => {
      if (status === 'OK' && Array.isArray(results)) {
        resolve(
          results.slice(0, 5).map((r: any) => ({
            label: r.formatted_address,
            placeId: r.place_id || String(Math.random()),
            lat: r.geometry.location.lat(),
            lng: r.geometry.location.lng(),
          }))
        );
      } else {
        resolve([]);
      }
    });
  });
}

/**
 * Computes a real road/cycling route via Google DirectionsService + ElevationService.
 * Uses BICYCLING mode first and gracefully falls back to DRIVING for Alpine passes where
 * Google Maps lacks explicit bicycle routing data.
 */
export async function buildGoogleCyclingRoute(
  waypoints: MapWaypoint[],
  customName?: string
): Promise<VirtualRoute> {
  if (waypoints.length < 2) {
    throw new Error('Bitte mindestens Start und Ziel auf der Karte wählen.');
  }

  const gmaps = (window as any).google?.maps;
  if (!gmaps) {
    throw new Error('Google Maps ist noch nicht geladen.');
  }

  const directionsService = new gmaps.DirectionsService();
  const origin = { lat: waypoints[0].lat, lng: waypoints[0].lng };
  const destination = {
    lat: waypoints[waypoints.length - 1].lat,
    lng: waypoints[waypoints.length - 1].lng,
  };
  const intermediates = waypoints.slice(1, -1).map((wp) => ({
    location: { lat: wp.lat, lng: wp.lng },
    stopover: true,
  }));

  const requestRoute = (travelMode: string) =>
    new Promise<any>((resolve, reject) => {
      directionsService.route(
        {
          origin,
          destination,
          waypoints: intermediates,
          travelMode,
          avoidHighways: true,
        },
        (result: any, status: string) => {
          if (status === 'OK' && result?.routes?.[0]) {
            resolve(result);
          } else {
            reject(new Error(`DirectionsService ${travelMode}: ${status}`));
          }
        }
      );
    });

  let directionsResult: any;
  try {
    directionsResult = await requestRoute(gmaps.TravelMode.BICYCLING);
  } catch {
    directionsResult = await requestRoute(gmaps.TravelMode.DRIVING);
  }

  const routeObj = directionsResult.routes[0];
  const overviewPath: any[] = routeObj.overview_path || [];
  if (overviewPath.length < 2) {
    throw new Error('Keine gültige Strassenverbindung zwischen den gewählten Punkten gefunden.');
  }

  // Downsample path to <= 120 vertices for ElevationService
  const step = Math.max(1, Math.floor(overviewPath.length / 110));
  const pathForElevation = overviewPath.filter(
    (_, idx) => idx % step === 0 || idx === overviewPath.length - 1
  );

  let sampledCoords: Array<{ lat: number; lng: number; eleM: number }> = [];

  try {
    const elevator = new gmaps.ElevationService();
    const elevResults: any[] = await new Promise((resolve, reject) => {
      elevator.getElevationAlongPath(
        {
          path: pathForElevation,
          samples: Math.min(96, Math.max(35, pathForElevation.length)),
        },
        (results: any[], status: string) => {
          if (status === 'OK' && Array.isArray(results) && results.length >= 2) {
            resolve(results);
          } else {
            reject(new Error(`ElevationService: ${status}`));
          }
        }
      );
    });
    sampledCoords = elevResults.map((r: any) => ({
      lat: r.location.lat(),
      lng: r.location.lng(),
      eleM: Math.round(r.elevation),
    }));
  } catch {
    // Fallback without elevation if Elevation API wasn't enabled yet
    sampledCoords = pathForElevation.map((pt: any) => ({
      lat: pt.lat(),
      lng: pt.lng(),
      eleM: 500,
    }));
  }

  // Compute cumulative distance & smoothed grade %
  const points: RoutePoint[] = [];
  let totalKm = 0;
  let elevGain = 0;
  let maxGrade = 0;

  sampledCoords.forEach((pt, idx) => {
    if (idx === 0) {
      points.push({
        lat: pt.lat,
        lng: pt.lng,
        eleM: pt.eleM,
        distKm: 0,
        gradePct: 0,
      });
      return;
    }
    const prev = points[idx - 1];
    const segKm = Math.max(0.015, haversineKm(prev.lat, prev.lng, pt.lat, pt.lng));
    totalKm += segKm;
    const dEle = pt.eleM - prev.eleM;
    if (dEle > 0) elevGain += dEle;
    const rawGrade = (dEle / (segKm * 1000)) * 100;
    const clampedGrade = Number(Math.max(-14, Math.min(20, rawGrade)).toFixed(1));
    if (clampedGrade > maxGrade) maxGrade = clampedGrade;

    points.push({
      lat: pt.lat,
      lng: pt.lng,
      eleM: pt.eleM,
      distKm: Number(totalKm.toFixed(2)),
      gradePct: clampedGrade,
    });
  });

  // Smooth grades over 3-point moving window so trainer resistance feels silky smooth
  const smoothedPoints: RoutePoint[] = points.map((p, idx) => {
    const prevG = points[Math.max(0, idx - 1)].gradePct;
    const nextG = points[Math.min(points.length - 1, idx + 1)].gradePct;
    return {
      ...p,
      gradePct: Number(((prevG + p.gradePct * 2 + nextG) / 4).toFixed(1)),
    };
  });

  const avgGradePct = Number(((elevGain / Math.max(100, totalKm * 1000)) * 100).toFixed(1));
  const summaryName =
    customName?.trim() ||
    routeObj.summary ||
    `Google Route (${totalKm.toFixed(1)} km)`;

  return {
    id: `gmaps-${Date.now()}`,
    name: summaryName,
    region: 'Google Maps Veloroute',
    distanceKm: Number(totalKm.toFixed(1)),
    elevationGainM: Math.round(elevGain),
    avgGradePct,
    maxGradePct: Number(maxGrade.toFixed(1)),
    difficulty:
      elevGain > 900 || avgGradePct > 6.5
        ? 'HC-Pass'
        : elevGain > 400 || avgGradePct > 3.5
        ? 'Anspruchsvoll'
        : 'Moderat',
    points: smoothedPoints,
  };
}
