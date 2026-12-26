import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase/client';
import type { RideActivity, RoutePoint } from '../../types/cycling';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'formbuilder-caa85';
const FUNCTIONS_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  `https://europe-west6-${PROJECT_ID}.cloudfunctions.net`;

export interface RecordedTrackpoint {
  timestampIso: string;
  powerWatts: number;
  cadenceRpm: number;
  heartRateBpm: number;
  distanceM: number;
  altitudeM: number;
  lat?: number;
  lng?: number;
}

export interface StravaConnectionStatus {
  connected: boolean;
  athleteId?: number | null;
  athleteName?: string | null;
  hasReadScope?: boolean;
}

export interface StravaActivityItem {
  id: string;
  stravaActivityId: string;
  date: string;
  isoDate: string;
  startMs: number;
  title: string;
  sportType: string;
  sportName: string;
  isCycling: boolean;
  hasRealPower: boolean;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgPower: number;
  normalizedPower: number;
  avgHr: number;
  maxHr: number;
  tss: number;
  efficiencyFactor?: number;
  externalId?: string | null;
}

export interface StravaSyncResult {
  connected: boolean;
  activities: StravaActivityItem[];
  needsReconnect?: boolean;
}

export interface StravaUploadResult {
  synced: boolean;
  stravaActivityId: string;
  uploadId?: string;
  duplicate?: boolean;
  processing?: boolean;
  status?: string;
  mode: 'live';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 80);
  return cleaned || 'formbuilder-ride';
}

/**
 * Redirects the signed-in user to the Strava OAuth 2.0 consent screen.
 */
export function startStravaOAuth(uid: string): void {
  const url = `${FUNCTIONS_BASE}/stravaOAuthStart?uid=${encodeURIComponent(uid)}`;
  window.location.href = url;
}

/**
 * Reads Strava OAuth connection status directly from Firestore (`users/{uid}/strava/status`).
 */
export async function loadStravaStatus(uid: string): Promise<StravaConnectionStatus | null> {
  if (!isFirebaseConfigured || !db) return null;
  const snap = await getDoc(doc(db, 'users', uid, 'strava', 'status'));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<StravaConnectionStatus>;
  return {
    connected: Boolean(data.connected),
    athleteId: data.athleteId ?? null,
    athleteName: data.athleteName ?? null,
    hasReadScope: Boolean(data.hasReadScope),
  };
}

/**
 * Reads cached Strava activities directly from Firestore (`users/{uid}/strava/latest`).
 */
export async function loadCachedStravaActivities(uid: string): Promise<StravaActivityItem[]> {
  if (!isFirebaseConfigured || !db) return [];
  const snap = await getDoc(doc(db, 'users', uid, 'strava', 'latest'));
  if (!snap.exists()) return [];
  const data = snap.data() as { activities?: StravaActivityItem[] };
  return Array.isArray(data.activities) ? data.activities : [];
}

/**
 * Calls the authenticated `stravaSync` Cloud Function to import recent Strava activities (Zwift, Outdoor, Langlauf etc.).
 */
export async function syncStravaLive(ftpHint?: number): Promise<StravaSyncResult> {
  if (!auth?.currentUser) {
    throw new Error('Bitte zuerst mit Google anmelden.');
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/stravaSync`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ftp: ftpHint ?? 265 }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    connected?: boolean;
    activities?: StravaActivityItem[];
    needsReconnect?: boolean;
    error?: string;
  };

  if (res.status === 403 && data.needsReconnect) {
    const err = new Error(
      data.error ||
        'Bitte in den Einstellungen einmal auf «Strava neu verbinden» klicken, damit Aktivitäten importiert werden können.'
    );
    (err as any).needsReconnect = true;
    throw err;
  }

  if (!res.ok) {
    throw new Error(data?.error || `Strava Sync fehlgeschlagen (${res.status})`);
  }

  return {
    connected: Boolean(data.connected ?? true),
    activities: Array.isArray(data.activities) ? data.activities : [],
  };
}

/**
 * Saves compact trackpoints to Firestore (`users/{uid}/activityTcx/{activityId}`)
 * so rides can be downloaded as TCX or uploaded to Strava anytime later from Analytics.
 */
export async function saveActivityTrackpoints(
  uid: string,
  activityId: string,
  trackpoints: RecordedTrackpoint[]
): Promise<void> {
  if (!isFirebaseConfigured || !db || trackpoints.length === 0) return;

  // Keep payload compact (under ~350 KB even for 4h rides, well below Firestore 1 MiB doc limit)
  const step = trackpoints.length > 3600 ? Math.ceil(trackpoints.length / 3600) : 1;
  const startMs = new Date(trackpoints[0].timestampIso).getTime();
  const baseMs = Number.isNaN(startMs) ? Date.now() - trackpoints.length * 1000 : startMs;

  const compact: string[] = [];
  for (let i = 0; i < trackpoints.length; i += step) {
    const tp = trackpoints[i];
    const tMs = new Date(tp.timestampIso).getTime();
    const dt = Number.isNaN(tMs) ? i : Math.max(0, Math.round((tMs - baseMs) / 1000));
    const latStr = tp.lat !== undefined ? tp.lat.toFixed(5) : '';
    const lngStr = tp.lng !== undefined ? tp.lng.toFixed(5) : '';
    compact.push(
      `${dt},${Math.round(tp.powerWatts)},${Math.round(tp.cadenceRpm)},${Math.round(tp.heartRateBpm)},${tp.distanceM.toFixed(1)},${tp.altitudeM.toFixed(1)},${latStr},${lngStr}`
    );
  }

  await setDoc(doc(db, 'users', uid, 'activityTcx', activityId), {
    startIso: new Date(baseMs).toISOString(),
    rows: compact,
    savedAt: Date.now(),
  });
}

/**
 * Loads previously stored trackpoints for a FormBuilder activity from Firestore.
 */
export async function loadActivityTrackpoints(
  uid: string,
  activityId: string
): Promise<RecordedTrackpoint[] | null> {
  if (!isFirebaseConfigured || !db) return null;
  const snap = await getDoc(doc(db, 'users', uid, 'activityTcx', activityId));
  if (!snap.exists()) return null;

  const data = snap.data() as { startIso?: string; rows?: string[] };
  if (!data.startIso || !Array.isArray(data.rows) || data.rows.length === 0) return null;

  const baseMs = new Date(data.startIso).getTime();
  if (Number.isNaN(baseMs)) return null;

  return data.rows.map((row) => {
    const [dt, w, cad, hr, distM, altM, lat, lng] = row.split(',');
    const dtSec = Number(dt) || 0;
    return {
      timestampIso: new Date(baseMs + dtSec * 1000).toISOString(),
      powerWatts: Number(w) || 0,
      cadenceRpm: Number(cad) || 0,
      heartRateBpm: Number(hr) || 0,
      distanceM: Number(distM) || 0,
      altitudeM: Number(altM) || 500,
      lat: lat ? Number(lat) : undefined,
      lng: lng ? Number(lng) : undefined,
    };
  });
}

/**
 * Generates a Strava-compatible TCX XML activity file (includes Power, HR, Cadence, Altitude & GPS).
 */
export function buildStravaTcx(
  title: string,
  trackpoints: RecordedTrackpoint[],
  fallbackRoute?: RoutePoint[]
): string {
  const safePoints =
    trackpoints.length > 0
      ? trackpoints
      : [
          {
            timestampIso: new Date().toISOString(),
            powerWatts: 0,
            cadenceRpm: 0,
            heartRateBpm: 0,
            distanceM: 0,
            altitudeM: 500,
          },
        ];

  const startIso = safePoints[0].timestampIso;
  const endIso = safePoints[safePoints.length - 1].timestampIso;
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  const totalSec =
    !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs
      ? Math.round((endMs - startMs) / 1000)
      : Math.max(1, safePoints.length);
  const totalDistM = safePoints[safePoints.length - 1]?.distanceM ?? 0;

  const tpXml = safePoints
    .map((tp, idx) => {
      const rp =
        fallbackRoute && fallbackRoute.length > 0
          ? fallbackRoute[idx % fallbackRoute.length]
          : undefined;
      const lat = tp.lat ?? rp?.lat;
      const lng = tp.lng ?? rp?.lng;
      const posBlock =
        lat !== undefined && lng !== undefined && Number.isFinite(lat) && Number.isFinite(lng)
          ? `\n            <Position><LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${lng.toFixed(
              6
            )}</LongitudeDegrees></Position>`
          : '';
      const hrVal = Math.round(tp.heartRateBpm);
      const hrBlock =
        hrVal > 20 && hrVal < 240
          ? `\n            <HeartRateBpm><Value>${hrVal}</Value></HeartRateBpm>`
          : '';
      const cadVal = Math.max(0, Math.min(254, Math.round(tp.cadenceRpm)));
      const cadBlock = cadVal > 0 ? `\n            <Cadence>${cadVal}</Cadence>` : '';

      return `          <Trackpoint>
            <Time>${escapeXml(tp.timestampIso)}</Time>${posBlock}
            <AltitudeMeters>${tp.altitudeM.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${tp.distanceM.toFixed(1)}</DistanceMeters>${hrBlock}${cadBlock}
            <Extensions>
              <ns3:TPX>
                <ns3:Watts>${Math.max(0, Math.round(tp.powerWatts))}</ns3:Watts>
              </ns3:TPX>
            </Extensions>
          </Trackpoint>`;
    })
    .join('\n');

  const safeTitle = escapeXml(title);

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase
  xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"
  xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${escapeXml(startIso)}</Id>
      <Notes>${safeTitle} — Recorded with FormBuilder</Notes>
      <Lap StartTime="${escapeXml(startIso)}">
        <TotalTimeSeconds>${totalSec}</TotalTimeSeconds>
        <DistanceMeters>${totalDistM.toFixed(1)}</DistanceMeters>
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${tpXml}
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;
}

/**
 * Reconstructs a clean Strava-compatible TCX file for an already-saved RideActivity
 * when raw 1s trackpoints were not persisted (e.g. rides recorded before TCX storage was enabled).
 */
export function buildSummaryStravaTcx(
  activity: RideActivity,
  routePoints?: RoutePoint[]
): string {
  const durationSec = Math.max(60, Math.round((activity.durationMin || 1) * 60));
  const stepSec = durationSec > 7200 ? 10 : 5;
  const steps = Math.max(2, Math.floor(durationSec / stepSec));
  const totalDistM = Math.max(0, (activity.distanceKm || 0) * 1000);
  const totalEleM = Math.max(0, activity.elevationM || 0);

  // Determine realistic start timestamp from activity.id (`act-<ms>`), isoDate, or de-CH date
  let startMs = Date.now() - durationSec * 1000;
  const actTsMatch = activity.id.match(/^act-(\d{13})$/);
  if (actTsMatch) {
    const endMs = Number(actTsMatch[1]);
    if (Number.isFinite(endMs) && endMs > 1_600_000_000_000) {
      startMs = endMs - durationSec * 1000;
    }
  } else if (activity.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(activity.isoDate)) {
    const parsed = new Date(`${activity.isoDate}T17:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      startMs = parsed.getTime();
    }
  } else if (activity.date && /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(activity.date)) {
    const [d, m, y] = activity.date.split('.').map(Number);
    const parsed = new Date(y, m - 1, d, 17, 0, 0);
    if (!Number.isNaN(parsed.getTime())) {
      startMs = parsed.getTime();
    }
  }

  const points: RecordedTrackpoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const sec = Math.min(durationSec, i * stepSec);
    const distM = totalDistM * frac;
    const rp =
      routePoints && routePoints.length > 0
        ? routePoints[Math.min(routePoints.length - 1, Math.floor(frac * (routePoints.length - 1)))]
        : undefined;

    points.push({
      timestampIso: new Date(startMs + sec * 1000).toISOString(),
      powerWatts: Math.max(0, Math.round(activity.avgPower || 0)),
      cadenceRpm: activity.avgPower > 0 ? 85 : 0,
      heartRateBpm: Math.max(0, Math.round(activity.avgHr || 0)),
      distanceM: distM,
      altitudeM: rp ? rp.eleM : 500 + totalEleM * frac,
      lat: rp?.lat,
      lng: rp?.lng,
    });
  }

  return buildStravaTcx(activity.title, points);
}

export function downloadTcxFile(filename: string, tcxXml: string): void {
  const blob = new Blob([tcxXml], { type: 'application/vnd.garmin.tcx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = sanitizeFilename(filename);
  a.download = safeName.endsWith('.tcx') ? safeName : `${safeName}.tcx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Uploads a TCX activity directly to Strava via the authenticated `stravaUpload` Cloud Function.
 */
export async function uploadActivityToStrava(
  activity: RideActivity,
  tcxXml: string
): Promise<StravaUploadResult> {
  if (!auth?.currentUser) {
    throw new Error('Bitte zuerst mit Google anmelden.');
  }

  const idToken = await auth.currentUser.getIdToken();
  const descriptionParts = [
    'Aufgezeichnet mit FormBuilder',
    activity.avgPower > 0 ? `Ø ${activity.avgPower} W` : null,
    activity.normalizedPower > 0 ? `NP ${activity.normalizedPower} W` : null,
    activity.tss > 0 ? `${activity.tss} TSS` : null,
    activity.efficiencyFactor ? `EF ${activity.efficiencyFactor}` : null,
  ].filter(Boolean);

  const res = await fetch(`${FUNCTIONS_BASE}/stravaUpload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: activity.title,
      description: descriptionParts.join(' · '),
      tcxXml,
      externalId: activity.id,
      sportType: 'VirtualRide',
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    synced?: boolean;
    stravaActivityId?: string;
    uploadId?: string;
    duplicate?: boolean;
    processing?: boolean;
    status?: string;
  };

  if (!res.ok) {
    throw new Error(data?.error || `Strava Upload fehlgeschlagen (${res.status})`);
  }

  return {
    synced: true,
    stravaActivityId: String(data.stravaActivityId || data.uploadId || `strava-${Date.now()}`),
    uploadId: data.uploadId,
    duplicate: data.duplicate,
    processing: data.processing,
    status: data.status,
    mode: 'live',
  };
}
