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
    )}&v=beta&libraries=places,geometry&language=de&region=CH&callback=${callbackName}`;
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

/**
 * Curve-preserving Douglas-Peucker path simplification (Komoot-style):
 * keeps straightaways compact while preserving every hairpin, roundabout, and road bend.
 */
export function simplifyPathDouglasPeucker<T extends { lat: number; lng: number }>(
  points: T[],
  toleranceMeters = 3.5
): T[] {
  if (points.length <= 2) return points;
  const cosLat = Math.cos((points[Math.floor(points.length / 2)].lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.max(0.2, cosLat);

  const perpDistM = (p: T, a: T, b: T): number => {
    const px = (p.lng - a.lng) * metersPerDegLng;
    const py = (p.lat - a.lat) * metersPerDegLat;
    const bx = (b.lng - a.lng) * metersPerDegLng;
    const by = (b.lat - a.lat) * metersPerDegLat;
    const lenSq = bx * bx + by * by;
    if (lenSq < 1e-6) return Math.hypot(px, py);
    const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
    return Math.hypot(px - t * bx, py - t * by);
  };

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDistM(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceMeters && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  return points.filter((_, idx) => keep[idx] === 1);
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
 * Searches Swiss & global places/passes via modern Places API (New),
 * falling back to legacy AutocompleteService and Geocoder.
 */
export async function searchGooglePlaces(
  query: string,
  apiKey?: string
): Promise<GooglePlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const key = (apiKey || loadedApiKey || '').trim();

  // 1. Modern Places API (New) — works on all new Google Cloud projects
  if (key) {
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: q,
          languageCode: 'de',
          regionCode: 'CH',
          maxResultCount: 5,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.places) && data.places.length > 0) {
          return data.places
            .filter((p: any) => p.location?.latitude != null && p.location?.longitude != null)
            .map((p: any) => ({
              label: p.displayName?.text
                ? `${p.displayName.text} — ${p.formattedAddress || ''}`
                : p.formattedAddress || q,
              placeId: p.id || String(Math.random()),
              lat: Number(p.location.latitude),
              lng: Number(p.location.longitude),
            }));
        }
      }
    } catch {
      // Fall through to JS SDK fallbacks
    }
  }

  const gmaps = (window as any).google?.maps;
  if (!gmaps) return [];

  // 2. Legacy Places AutocompleteService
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

  // 3. Geocoder fallback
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

export type RoutingProfile = 'road_bike' | 'bike_paths';

async function computeViaModernRoutesApi(
  waypoints: MapWaypoint[],
  apiKey: string,
  gmaps: any,
  profile: RoutingProfile = 'road_bike'
): Promise<{ path: Array<{ lat: number; lng: number }>; summary?: string }> {
  const origin = {
    location: { latLng: { latitude: waypoints[0].lat, longitude: waypoints[0].lng } },
  };
  const destination = {
    location: {
      latLng: {
        latitude: waypoints[waypoints.length - 1].lat,
        longitude: waypoints[waypoints.length - 1].lng,
      },
    },
  };
  const intermediates = waypoints.slice(1, -1).map((wp) => ({
    location: { latLng: { latitude: wp.lat, longitude: wp.lng } },
  }));

  const callRoutes = async (travelMode: 'BICYCLE' | 'DRIVE') => {
    const body: Record<string, any> = {
      origin,
      destination,
      travelMode,
      polylineQuality: 'HIGH_QUALITY',
    };
    if (intermediates.length > 0) body.intermediates = intermediates;
    if (travelMode === 'DRIVE') {
      // Road-bike mode: paved roads like cars, strictly avoiding motorways/expressways & ferries
      body.routeModifiers = { avoidHighways: true, avoidFerries: true };
    }

    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.description,routes.distanceMeters',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const msg = errJson?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Routes API (${travelMode}): ${msg}`);
    }

    const data = await res.json();
    const route = data?.routes?.[0];
    const encoded = route?.polyline?.encodedPolyline;
    if (!encoded) {
      throw new Error(`Routes API (${travelMode}): Keine Route gefunden`);
    }

    const decoded: any[] = gmaps.geometry.encoding.decodePath(encoded);
    return {
      path: decoded.map((pt: any) => ({ lat: pt.lat(), lng: pt.lng() })),
      summary: route.description || undefined,
    };
  };

  if (profile === 'road_bike') {
    try {
      return await callRoutes('DRIVE');
    } catch {
      return await callRoutes('BICYCLE');
    }
  }

  try {
    return await callRoutes('BICYCLE');
  } catch {
    return await callRoutes('DRIVE');
  }
}

/**
 * Computes a real road/cycling route via modern Google Routes API v2
 * (default: Rennvelo Asphalt = DRIVE avoiding highways/ferries, or Velowege = BICYCLE),
 * with legacy DirectionsService + OSRM fallback + Google ElevationService.
 */
export async function buildGoogleCyclingRoute(
  waypoints: MapWaypoint[],
  customName?: string,
  apiKey?: string,
  profile: RoutingProfile = 'road_bike'
): Promise<VirtualRoute> {
  if (waypoints.length < 2) {
    throw new Error('Bitte mindestens Start und Ziel auf der Karte wählen.');
  }

  const gmaps = (window as any).google?.maps;
  if (!gmaps) {
    throw new Error('Google Maps ist noch nicht geladen.');
  }

  const key = (apiKey || loadedApiKey || '').trim();
  let rawPath: Array<{ lat: number; lng: number }> = [];
  let routeSummary: string | undefined;
  let lastErrorMsg = '';

  // 1. Try modern Google Routes API v2 first (recommended for all current Google Cloud projects)
  if (key && gmaps.geometry?.encoding?.decodePath) {
    try {
      const res = await computeViaModernRoutesApi(waypoints, key, gmaps, profile);
      rawPath = res.path;
      routeSummary = res.summary;
    } catch (err: any) {
      lastErrorMsg = err?.message || '';
    }
  }

  // 2. Fall back to legacy DirectionsService if Routes API was not enabled
  if (rawPath.length < 2) {
    try {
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

      const requestLegacy = (travelMode: string) =>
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
              if (status === 'OK' && result?.routes?.[0]) resolve(result);
              else reject(new Error(`DirectionsService ${travelMode}: ${status}`));
            }
          );
        });

      let directionsResult: any;
      try {
        directionsResult = await requestLegacy(gmaps.TravelMode.BICYCLING);
      } catch {
        directionsResult = await requestLegacy(gmaps.TravelMode.DRIVING);
      }
      const routeObj = directionsResult.routes[0];
      const stepPath: Array<{ lat: number; lng: number }> = [];
      (routeObj.legs || []).forEach((leg: any) => {
        (leg.steps || []).forEach((st: any) => {
          (st.path || []).forEach((pt: any) => {
            stepPath.push({ lat: pt.lat(), lng: pt.lng() });
          });
        });
      });
      rawPath =
        stepPath.length >= 2
          ? stepPath
          : (routeObj.overview_path || []).map((pt: any) => ({
              lat: pt.lat(),
              lng: pt.lng(),
            }));
      routeSummary = routeObj.summary;
    } catch (legacyErr: any) {
      // 3. Year-round OSRM road-geometry fallback (essential for Swiss Alpine passes closed in winter!)
      try {
        const coordStr = waypoints.map((w) => `${w.lng.toFixed(5)},${w.lat.toFixed(5)}`).join(';');
        const osrmRes = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`
        );
        if (osrmRes.ok) {
          const osrmJson = await osrmRes.json();
          const coords: [number, number][] = osrmJson?.routes?.[0]?.geometry?.coordinates ?? [];
          if (coords.length >= 2) {
            rawPath = coords.map(([lng, lat]) => ({ lat, lng }));
            routeSummary = customName?.trim() || 'Alpenpass-Route';
          }
        }
      } catch {
        // ignore and surface original error below
      }

      if (rawPath.length < 2) {
        const combined = lastErrorMsg || legacyErr?.message || 'REQUEST_DENIED';
        throw new Error(
          `Routing abgelehnt (${combined}). Bitte aktiviere in der Google Cloud Console die "Routes API" (und ggf. bei API-Schlüssel-Einschränkungen freigeben).`
        );
      }
    }
  }

  if (rawPath.length < 2) {
    throw new Error('Keine gültige Strassenverbindung zwischen den gewählten Punkten gefunden.');
  }

  // Komoot-style curve-preserving geometry: keep EVERY hairpin, roundabout & bend intact!
  let exactPath = simplifyPathDouglasPeucker(rawPath, 3.5);
  if (exactPath.length > 1600) {
    exactPath = simplifyPathDouglasPeucker(rawPath, 6.0);
  }
  if (exactPath.length > 2200) {
    exactPath = simplifyPathDouglasPeucker(rawPath, 10.0);
  }

  // Compute cumulative distance along the exact road geometry
  const cumDistKm: number[] = [0];
  let totalKm = 0;
  for (let i = 1; i < exactPath.length; i++) {
    totalKm += haversineKm(
      exactPath[i - 1].lat,
      exactPath[i - 1].lng,
      exactPath[i].lat,
      exactPath[i].lng
    );
    cumDistKm.push(totalKm);
  }

  // Separate elevation lookup (~180 samples along distance) — NEVER overwrites road coordinates!
  const elevQueryStep = Math.max(1, Math.floor(exactPath.length / 176));
  const elevQueryPath = exactPath.filter(
    (_, idx) => idx % elevQueryStep === 0 || idx === exactPath.length - 1
  );
  const elevQueryDists = cumDistKm.filter(
    (_, idx) => idx % elevQueryStep === 0 || idx === exactPath.length - 1
  );

  let elevProfile: Array<{ distKm: number; eleM: number }> = [];

  // 1. Try Google ElevationService (supports up to 512 samples)
  try {
    const elevator = new gmaps.ElevationService();
    const sampleCount = Math.min(200, Math.max(60, elevQueryPath.length));
    const elevResults: any[] = await new Promise((resolve, reject) => {
      elevator.getElevationAlongPath(
        {
          path: elevQueryPath,
          samples: sampleCount,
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
    const maxD = Math.max(0.01, totalKm);
    elevProfile = elevResults.map((r: any, i: number) => ({
      distKm: (i / Math.max(1, elevResults.length - 1)) * maxD,
      eleM: Number(r.elevation) || 500,
    }));
  } catch {
    // 2. Seamless Open-Meteo Elevation fallback (chunked <= 95 coords per request)
    try {
      const chunkSize = 95;
      const fetchedElevations: number[] = [];
      for (let start = 0; start < elevQueryPath.length; start += chunkSize) {
        const chunk = elevQueryPath.slice(start, start + chunkSize);
        const lats = chunk.map((p) => p.lat.toFixed(5)).join(',');
        const lngs = chunk.map((p) => p.lng.toFixed(5)).join(',');
        const eleRes = await fetch(
          `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`
        );
        const eleJson = await eleRes.json();
        if (Array.isArray(eleJson?.elevation) && eleJson.elevation.length === chunk.length) {
          fetchedElevations.push(...eleJson.elevation.map((v: any) => Number(v) || 500));
        } else {
          throw new Error('Open-Meteo mismatch');
        }
      }
      if (fetchedElevations.length === elevQueryPath.length) {
        elevProfile = elevQueryDists.map((d, i) => ({
          distKm: d,
          eleM: fetchedElevations[i],
        }));
      }
    } catch {
      // ignore and fall back to flat 500 m below
    }
  }

  // Helper: linearly interpolate elevation at any distance along the exact road geometry
  const interpolateEleAtDist = (dKm: number): number => {
    if (elevProfile.length === 0) return 500;
    if (dKm <= elevProfile[0].distKm) return elevProfile[0].eleM;
    const last = elevProfile[elevProfile.length - 1];
    if (dKm >= last.distKm) return last.eleM;
    let lo = 0;
    let hi = elevProfile.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (elevProfile[mid].distKm <= dKm) lo = mid;
      else hi = mid;
    }
    const a = elevProfile[lo];
    const b = elevProfile[hi];
    const span = Math.max(1e-6, b.distKm - a.distKm);
    const t = (dKm - a.distKm) / span;
    return a.eleM + (b.eleM - a.eleM) * t;
  };

  // Compute exact road RoutePoints with interpolated elevation & rolling ~80 m smoothed grade %
  const rawElems = exactPath.map((pt, idx) => ({
    lat: pt.lat,
    lng: pt.lng,
    distKm: cumDistKm[idx],
    eleM: interpolateEleAtDist(cumDistKm[idx]),
  }));

  const points: RoutePoint[] = [];
  let elevGain = 0;
  let maxGrade = 0;

  rawElems.forEach((pt, idx) => {
    if (idx === 0) {
      points.push({
        lat: pt.lat,
        lng: pt.lng,
        eleM: Math.round(pt.eleM),
        distKm: 0,
        gradePct: 0,
      });
      return;
    }
    const dEleStep = pt.eleM - rawElems[idx - 1].eleM;
    if (dEleStep > 0) elevGain += dEleStep;

    // Rolling ~80 m window so closely spaced hairpin vertices have silky-smooth grade %
    let backIdx = idx - 1;
    while (backIdx > 0 && pt.distKm - rawElems[backIdx].distKm < 0.08) {
      backIdx--;
    }
    const winDistM = Math.max(20, (pt.distKm - rawElems[backIdx].distKm) * 1000);
    const winEleM = pt.eleM - rawElems[backIdx].eleM;
    const rawGrade = (winEleM / winDistM) * 100;
    const clampedGrade = Number(Math.max(-14, Math.min(20, rawGrade)).toFixed(1));
    if (clampedGrade > maxGrade) maxGrade = clampedGrade;

    points.push({
      lat: pt.lat,
      lng: pt.lng,
      eleM: Math.round(pt.eleM),
      distKm: Number(pt.distKm.toFixed(3)),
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
    routeSummary ||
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

const SNAPPED_CACHE_KEY = 'fb_snapped_classics_v4';

/**
 * Snaps a classic Swiss pass (id starting with 'route-') onto the exact real road geometry
 * (Google Routes API HIGH_QUALITY or OSRM fallback for winter-closed Alpine passes) and caches locally.
 */
export async function snapClassicRouteToRoads(
  route: VirtualRoute,
  apiKey: string
): Promise<VirtualRoute> {
  if (!route.id.startsWith('route-') || route.points.length < 2 || route.points.length >= 100) {
    return route;
  }

  try {
    const raw = localStorage.getItem(SNAPPED_CACHE_KEY);
    const cache = raw ? (JSON.parse(raw) as Record<string, VirtualRoute>) : {};
    if (cache[route.id]?.points?.length >= 40) {
      return cache[route.id];
    }

    if (apiKey) {
      await loadGoogleMapsApi(apiKey);
    }

    // Sample up to 7 evenly spaced anchor waypoints (start -> midpoints -> summit)
    const maxAnchors = 7;
    const step = Math.max(1, Math.floor((route.points.length - 1) / (maxAnchors - 1)));
    const anchorPts = route.points.filter(
      (_, idx) => idx % step === 0 || idx === route.points.length - 1
    );
    const waypoints: MapWaypoint[] = anchorPts.map((p) => ({ lat: p.lat, lng: p.lng }));

    const snapped = await buildGoogleCyclingRoute(waypoints, route.name, apiKey);
    const merged: VirtualRoute = {
      ...snapped,
      id: route.id,
      name: route.name,
      region: route.region,
      difficulty: route.difficulty,
    };

    cache[route.id] = merged;
    localStorage.setItem(SNAPPED_CACHE_KEY, JSON.stringify(cache));
    return merged;
  } catch {
    return route;
  }
}

export interface LiveLocationWeather {
  tempC: number;
  label: string;
  icon: string;
}

const weatherCache = new Map<string, { ts: number; data: LiveLocationWeather }>();

function decodeWmoWeather(code: number): { label: string; icon: string } {
  if (code === 0) return { label: 'Sonnig', icon: '☀️' };
  if (code <= 3) return { label: 'Leicht bewölkt', icon: '⛅' };
  if (code === 45 || code === 48) return { label: 'Nebel', icon: '🌫️' };
  if (code >= 51 && code <= 67) return { label: 'Regen', icon: '🌧️' };
  if (code >= 71 && code <= 77) return { label: 'Schnee', icon: '❄️' };
  if (code >= 80 && code <= 82) return { label: 'Schauer', icon: '🌦️' };
  if (code >= 95) return { label: 'Gewitter', icon: '⛈️' };
  return { label: 'Bewölkt', icon: '☁️' };
}

/**
 * Purely informational live weather at the pass/route location (Open-Meteo, free, no API key).
 * Intentionally does NOT affect cycling physics or resistance.
 */
export async function fetchLiveLocationWeather(
  lat: number,
  lng: number
): Promise<LiveLocationWeather | null> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.ts < 20 * 60 * 1000) {
    return cached.data;
  }
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,weather_code`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const tempC = Math.round(Number(json?.current?.temperature_2m));
    const code = Number(json?.current?.weather_code ?? 1);
    if (Number.isNaN(tempC)) return null;
    const decoded = decodeWmoWeather(code);
    const data: LiveLocationWeather = { tempC, label: decoded.label, icon: decoded.icon };
    weatherCache.set(key, { ts: Date.now(), data });
    return data;
  } catch {
    return null;
  }
}

