import type { RideActivity, RoutePoint } from '../../types/cycling';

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

/**
 * Generates a Strava-compatible TCX XML activity file (includes Power, HR, Cadence, Altitude & GPS).
 */
export function buildStravaTcx(
  title: string,
  trackpoints: RecordedTrackpoint[],
  fallbackRoute?: RoutePoint[]
): string {
  const startIso = trackpoints[0]?.timestampIso ?? new Date().toISOString();
  const totalSec = Math.max(1, trackpoints.length);
  const totalDistM = trackpoints[trackpoints.length - 1]?.distanceM ?? 0;

  const tpXml = trackpoints
    .map((tp, idx) => {
      const rp = fallbackRoute && fallbackRoute.length > 0 ? fallbackRoute[idx % fallbackRoute.length] : undefined;
      const lat = tp.lat ?? rp?.lat;
      const lng = tp.lng ?? rp?.lng;
      const posBlock =
        lat !== undefined && lng !== undefined
          ? `<Position><LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${lng.toFixed(
              6
            )}</LongitudeDegrees></Position>`
          : '';
      return `          <Trackpoint>
            <Time>${tp.timestampIso}</Time>
            ${posBlock}
            <AltitudeMeters>${tp.altitudeM.toFixed(1)}</AltitudeMeters>
            <DistanceMeters>${tp.distanceM.toFixed(1)}</DistanceMeters>
            <HeartRateBpm><Value>${Math.round(tp.heartRateBpm)}</Value></HeartRateBpm>
            <Cadence>${Math.round(tp.cadenceRpm)}</Cadence>
            <Extensions>
              <ns3:TPX xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
                <ns3:Watts>${Math.round(tp.powerWatts)}</ns3:Watts>
              </ns3:TPX>
            </Extensions>
          </Trackpoint>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${startIso}</Id>
      <Notes>${title} — Recorded with FormBuilder</Notes>
      <Lap StartTime="${startIso}">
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

export function downloadTcxFile(filename: string, tcxXml: string): void {
  const blob = new Blob([tcxXml], { type: 'application/vnd.garmin.tcx+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.tcx') ? filename : `${filename}.tcx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Uploads the TCX activity to the Firebase Cloud Function `/api/strava/upload` when configured,
 * otherwise simulates a successful sync in local demo mode.
 */
export async function uploadActivityToStrava(
  activity: RideActivity,
  tcxXml: string
): Promise<{ synced: boolean; stravaActivityId: string; mode: 'live' | 'demo' }> {
  const apiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
  const isFirebaseHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.web.app') ||
      window.location.hostname.endsWith('.firebaseapp.com'));

  const endpoint = apiBase
    ? `${apiBase}/stravaUpload`
    : isFirebaseHost
    ? '/api/stravaUpload'
    : null;

  if (endpoint) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: activity.title,
        description: `Aufgezeichnet mit FormBuilder (${activity.avgPower} W Ø · TSS ${activity.tss})`,
        tcxXml,
      }),
    });
    if (!res.ok) {
      throw new Error(`Strava Upload fehlgeschlagen (${res.status})`);
    }
    const data = await res.json();
    return { synced: true, stravaActivityId: String(data.id ?? 'strava-live'), mode: 'live' };
  }

  // Demo mode simulation
  await new Promise((r) => setTimeout(r, 650));
  return {
    synced: true,
    stravaActivityId: `demo-${Date.now().toString().slice(-6)}`,
    mode: 'demo',
  };
}
