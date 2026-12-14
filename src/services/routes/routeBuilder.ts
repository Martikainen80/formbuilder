import type { RoutePoint, VirtualRoute } from '../../types/cycling';

export interface PlaceSuggestion {
  label: string;
  lat: number;
  lng: number;
}

export interface ClickedWaypoint {
  lat: number;
  lng: number;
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
 * Searches any Swiss/global place, village, or alpine pass via OpenStreetMap Nominatim.
 */
export async function searchPlaces(query: string): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=0&q=${encodeURIComponent(
    q
  )}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
  return data.map((d) => ({
    label: d.display_name,
    lat: parseFloat(d.lat),
    lng: parseFloat(d.lon),
  }));
}

/**
 * Converts an array of [lng, lat, eleM] coordinates into a smooth VirtualRoute with realistic grades.
 */
function coordsToVirtualRoute(
  coords: Array<[number, number, number]>,
  name: string,
  region: string
): VirtualRoute {
  // Downsample to ~120 points for smooth MapLibre rendering & realistic trainer grade updates
  const step = Math.max(1, Math.floor(coords.length / 120));
  const sampled = coords.filter((_, idx) => idx % step === 0 || idx === coords.length - 1);

  // Light 3-point elevation smoothing to prevent sudden GPS/SRTM grade spikes on the trainer
  const smoothedEle = sampled.map((c, idx) => {
    const prev = sampled[Math.max(0, idx - 1)][2];
    const next = sampled[Math.min(sampled.length - 1, idx + 1)][2];
    return Math.round((prev + c[2] * 2 + next) / 4);
  });

  const points: RoutePoint[] = [];
  let totalDistKm = 0;
  let elevationGainM = 0;
  let maxGradePct = 0;

  sampled.forEach(([lng, lat], idx) => {
    const eleM = smoothedEle[idx];
    if (idx === 0) {
      points.push({ lat, lng, eleM, distKm: 0, gradePct: 0 });
      return;
    }
    const prev = points[points.length - 1];
    const segKm = Math.max(0.025, haversineKm(prev.lat, prev.lng, lat, lng));
    totalDistKm += segKm;
    const dEle = eleM - prev.eleM;
    if (dEle > 0) elevationGainM += dEle;
    const rawGrade = (dEle / (segKm * 1000)) * 100;
    const gradePct = Number(Math.max(-12, Math.min(18, rawGrade)).toFixed(1));
    if (gradePct > maxGradePct) maxGradePct = gradePct;
    points.push({
      lat,
      lng,
      eleM,
      distKm: Number(totalDistKm.toFixed(2)),
      gradePct,
    });
  });

  if (points.length > 1) {
    points[0].gradePct = points[1].gradePct;
  }

  const avgGradePct = Number(
    ((elevationGainM / Math.max(150, totalDistKm * 1000)) * 100).toFixed(1)
  );

  return {
    id: `custom-${Date.now()}`,
    name,
    region,
    distanceKm: Number(totalDistKm.toFixed(1)),
    elevationGainM: Math.round(elevationGainM),
    avgGradePct,
    maxGradePct: Number(maxGradePct.toFixed(1)),
    difficulty: avgGradePct >= 6.5 ? 'HC-Pass' : avgGradePct >= 3.5 ? 'Anspruchsvoll' : 'Moderat',
    points,
  };
}

/**
 * Computes a real road-cycling route with elevation data from clicked map waypoints.
 * Primary: BRouter public cycling API (includes SRTM elevation per coordinate).
 * Fallback: OSRM public cycling router + Open-Meteo Elevation API.
 */
export async function buildCyclingRouteFromWaypoints(
  waypoints: ClickedWaypoint[],
  customName?: string
): Promise<VirtualRoute> {
  if (waypoints.length < 2) {
    throw new Error('Bitte mindestens Start- und Zielpunkt auf der Karte anklicken.');
  }

  const routeName = customName?.trim() || `Eigene Route (${new Date().toLocaleDateString('de-CH')})`;

  // 1. Try BRouter fastbike (road cycling + built-in 3D elevation)
  try {
    const lonlats = waypoints.map((w) => `${w.lng.toFixed(5)},${w.lat.toFixed(5)}`).join('|');
    const url = `https://brouter.de/brouter?lonlats=${encodeURIComponent(
      lonlats
    )}&profile=fastbike&alternativeidx=0&format=geojson`;
    const res = await fetch(url);
    if (res.ok) {
      const geojson = await res.json();
      const rawCoords = geojson?.features?.[0]?.geometry?.coordinates as Array<number[]> | undefined;
      if (rawCoords && rawCoords.length >= 2) {
        const coords3d: Array<[number, number, number]> = rawCoords.map((c) => [
          c[0],
          c[1],
          typeof c[2] === 'number' ? c[2] : 600,
        ]);
        return coordsToVirtualRoute(coords3d, routeName, 'Eigene Karten-Route (Rennrad)');
      }
    }
  } catch {
    // Fall through to OSRM + Open-Meteo
  }

  // 2. Fallback: OSRM + Open-Meteo Elevation API
  const osrmCoords = waypoints.map((w) => `${w.lng.toFixed(5)},${w.lat.toFixed(5)}`).join(';');
  const osrmRes = await fetch(
    `https://router.project-osrm.org/route/v1/cycling/${osrmCoords}?overview=full&geometries=geojson`
  );
  if (!osrmRes.ok) {
    throw new Error('Route konnte gerade nicht berechnet werden. Bitte erneut versuchen.');
  }
  const osrmData = await osrmRes.json();
  const line = osrmData?.routes?.[0]?.geometry?.coordinates as Array<[number, number]> | undefined;
  if (!line || line.length < 2) {
    throw new Error('Keine befahrbare Strassenroute zwischen den gewählten Punkten gefunden.');
  }

  // Sample up to 80 points for Open-Meteo batch elevation query
  const step = Math.max(1, Math.floor(line.length / 80));
  const sub = line.filter((_, idx) => idx % step === 0 || idx === line.length - 1);
  const lats = sub.map((c) => c[1].toFixed(4)).join(',');
  const lngs = sub.map((c) => c[0].toFixed(4)).join(',');

  let elevations: number[] = sub.map(() => 600);
  try {
    const eleRes = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`
    );
    if (eleRes.ok) {
      const eleJson = await eleRes.json();
      if (Array.isArray(eleJson?.elevation)) {
        elevations = eleJson.elevation;
      }
    }
  } catch {
    // Keep default elevation if Open-Meteo is temporarily unavailable
  }

  const coords3d: Array<[number, number, number]> = sub.map((c, idx) => [
    c[0],
    c[1],
    Math.round(elevations[idx] ?? 600),
  ]);

  return coordsToVirtualRoute(coords3d, routeName, 'Eigene Karten-Route');
}
