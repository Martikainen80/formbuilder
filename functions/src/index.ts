import { onRequest } from 'firebase-functions/v2/https';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { randomBytes } from 'crypto';

if (getApps().length === 0) {
  initializeApp();
}

const db = getFirestore();
const adminAuth = getAuth();

const REGION = 'europe-west6';
const WHOOP_AUTH_URL = 'https://api.prod.whoop.com/oauth/oauth2/auth';
const WHOOP_TOKEN_URL = 'https://api.prod.whoop.com/oauth/oauth2/token';
const WHOOP_API_BASE = 'https://api.prod.whoop.com/developer/v2';

const APP_BASE_URL = 'https://formbuilder-caa85.web.app';
const REDIRECT_URI = `https://${REGION}-formbuilder-caa85.cloudfunctions.net/whoopOAuthCallback`;
const WHOOP_SCOPES =
  'read:recovery read:cycles read:sleep read:workout read:profile read:body_measurement offline';

interface WhoopTokenDoc {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
}

interface WhoopDayMetric {
  date: string;
  recoveryPct: number;
  hrvMs: number;
  restingHr: number;
  sleepPerfPct: number;
  strain: number;
}

function formatDayMonth(iso?: string): string {
  if (!iso) return '01.01';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '01.01';
  const parts = new Intl.DateTimeFormat('de-CH', {
    timeZone: 'Europe/Zurich',
    day: '2-digit',
    month: '2-digit',
  }).formatToParts(d);
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${day}.${month}`;
}

async function fetchWhoopJson(path: string, accessToken: string, baseUrl = WHOOP_API_BASE): Promise<any> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Cache-Control': 'no-cache',
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`WHOOP API ${path} Fehler (${res.status}): ${txt.slice(0, 140)}`);
  }
  return res.json();
}

async function getValidWhoopAccessToken(uid: string): Promise<string> {
  const clientId = process.env.WHOOP_CLIENT_ID;
  const clientSecret = process.env.WHOOP_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('WHOOP_CLIENT_ID oder WHOOP_CLIENT_SECRET fehlt im Backend.');
  }

  const tokenRef = db.doc(`users/${uid}/private/whoop`);
  const snap = await tokenRef.get();
  if (!snap.exists) {
    throw new Error('WHOOP ist für dieses Konto noch nicht verbunden.');
  }

  const data = snap.data() as WhoopTokenDoc;
  if (data.accessToken && data.expiresAtMs > Date.now() + 60_000) {
    return data.accessToken;
  }

  if (!data.refreshToken) {
    throw new Error('WHOOP-Sitzung abgelaufen — bitte erneut verbinden.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: data.refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    scope: WHOOP_SCOPES,
  });

  const refreshRes = await fetch(WHOOP_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!refreshRes.ok) {
    throw new Error('WHOOP Token-Refresh fehlgeschlagen — bitte Whoop erneut verbinden.');
  }

  const tokenJson = (await refreshRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  await tokenRef.set(
    {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || data.refreshToken,
      expiresAtMs: Date.now() + (tokenJson.expires_in || 3600) * 1000,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return tokenJson.access_token;
}

function formatFullDateDe(iso?: string): string {
  if (!iso) return '01.01.2026';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '01.01.2026';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

function formatIsoDate(iso?: string): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function localizeWhoopSport(raw?: string): string {
  const key = String(raw || '').toLowerCase().trim();
  const map: Record<string, string> = {
    cycling: 'Radsport',
    'indoor cycling': 'Indoor Cycling',
    spin: 'Spinning',
    'mountain biking': 'Mountainbike',
    running: 'Laufen',
    'trail running': 'Trailrunning',
    walking: 'Gehen',
    hiking: 'Wandern',
    weightlifting: 'Krafttraining',
    'functional fitness': 'Functional Training',
    swimming: 'Schwimmen',
    skiing: 'Skifahren',
    'cross-country skiing': 'Langlauf',
    rowing: 'Rudern',
    yoga: 'Yoga / Mobility',
    tennis: 'Tennis',
    soccer: 'Fussball',
  };
  if (map[key]) return map[key];
  if (!key) return 'Training';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

async function pullAndStoreWhoopData(uid: string, accessToken: string) {
  const [recRes, sleepRes, cycleRes, bodyRes, workoutRes] = await Promise.allSettled([
    fetchWhoopJson('/recovery?limit=14', accessToken),
    fetchWhoopJson('/activity/sleep?limit=14', accessToken),
    fetchWhoopJson('/cycle?limit=14', accessToken),
    fetchWhoopJson('/user/measurement/body', accessToken),
    fetchWhoopJson('/activity/workout?limit=25', accessToken),
  ]);

  const debugErrors: string[] = [];
  if (recRes.status === 'rejected') debugErrors.push(String(recRes.reason?.message || recRes.reason));
  if (sleepRes.status === 'rejected') debugErrors.push(String(sleepRes.reason?.message || sleepRes.reason));
  if (cycleRes.status === 'rejected') debugErrors.push(String(cycleRes.reason?.message || cycleRes.reason));
  if (workoutRes.status === 'rejected') debugErrors.push(String(workoutRes.reason?.message || workoutRes.reason));

  const recoveries: any[] =
    recRes.status === 'fulfilled' && Array.isArray(recRes.value?.records)
      ? recRes.value.records
      : [];
  const sleeps: any[] =
    sleepRes.status === 'fulfilled' && Array.isArray(sleepRes.value?.records)
      ? sleepRes.value.records
      : [];
  const cycles: any[] =
    cycleRes.status === 'fulfilled' && Array.isArray(cycleRes.value?.records)
      ? cycleRes.value.records
      : [];
  const rawWorkouts: any[] =
    workoutRes.status === 'fulfilled' && Array.isArray(workoutRes.value?.records)
      ? workoutRes.value.records
      : [];

  // WHOOP API v2 uses UUID strings for sleep.id and recovery.sleep_id
  const sleepById = new Map<string, number>();
  sleeps.forEach((s) => {
    const perf = s?.score?.sleep_performance_percentage;
    if (s?.id != null && typeof perf === 'number') {
      sleepById.set(String(s.id), Math.round(perf));
    }
  });

  const strainByCycle = new Map<string, number>();
  const cycleDateById = new Map<string, string>();
  cycles.forEach((c) => {
    if (c?.id == null) return;
    const key = String(c.id);
    const strain = c?.score?.strain;
    if (typeof strain === 'number') {
      strainByCycle.set(key, Number(strain.toFixed(1)));
    }
    if (c?.start) {
      cycleDateById.set(key, c.start);
    }
  });

  const history: WhoopDayMetric[] = recoveries
    .filter((r) => r?.score && (r.score_state === 'SCORED' || r.score.recovery_score != null))
    .map((r) => {
      const cycleKey = r.cycle_id != null ? String(r.cycle_id) : '';
      const sleepKey = r.sleep_id != null ? String(r.sleep_id) : '';
      const dateIso = r.created_at || r.updated_at || cycleDateById.get(cycleKey);
      const ts = dateIso ? Date.parse(dateIso) : 0;
      return {
        ts: Number.isNaN(ts) ? 0 : ts,
        metric: {
          date: formatDayMonth(dateIso),
          recoveryPct: Math.round(r.score.recovery_score ?? 0),
          hrvMs: Math.round(r.score.hrv_rmssd_milli ?? 0),
          restingHr: Math.round(r.score.resting_heart_rate ?? 50),
          sleepPerfPct: sleepById.get(sleepKey) ?? 85,
          strain: strainByCycle.get(cycleKey) ?? 10.0,
        } as WhoopDayMetric,
      };
    })
    .sort((a, b) => a.ts - b.ts)
    .map((item) => item.metric);

  const workouts = rawWorkouts
    .filter((w) => w?.start)
    .map((w) => {
      const startMs = Date.parse(w.start);
      const endMs = w.end ? Date.parse(w.end) : startMs + 30 * 60_000;
      const durationMin = Math.max(1, Math.round((endMs - startMs) / 60_000));
      const score = w.score || {};
      const strain = typeof score.strain === 'number' ? Number(score.strain.toFixed(1)) : 0;
      const avgHr = typeof score.average_heart_rate === 'number' ? Math.round(score.average_heart_rate) : 0;
      const maxHr = typeof score.max_heart_rate === 'number' ? Math.round(score.max_heart_rate) : 0;
      const distanceKm =
        typeof score.distance_meter === 'number' && score.distance_meter > 0
          ? Number((score.distance_meter / 1000).toFixed(1))
          : 0;
      const elevationM =
        typeof score.altitude_gain_meter === 'number' && score.altitude_gain_meter > 0
          ? Math.round(score.altitude_gain_meter)
          : 0;
      const sportLabel = localizeWhoopSport(w.sport_name);
      const estimatedTss = Math.round(Math.min(280, Math.max(8, strain * 6.2 + durationMin * 0.28)));

      return {
        id: `whoop-${String(w.id)}`,
        date: formatFullDateDe(w.start),
        isoDate: formatIsoDate(w.start),
        sportName: sportLabel,
        title: `${sportLabel} (WHOOP)`,
        durationMin,
        distanceKm,
        elevationM,
        avgHr,
        maxHr,
        strain,
        tss: estimatedTss,
      };
    });

  let body: { heightCm?: number; weightKg?: number; maxHr?: number } | undefined;
  if (bodyRes.status === 'fulfilled' && bodyRes.value) {
    const b = bodyRes.value;
    body = {
      heightCm: typeof b.height_meter === 'number' ? Math.round(b.height_meter * 100) : undefined,
      weightKg: typeof b.weight_kilogram === 'number' ? Number(b.weight_kilogram.toFixed(1)) : undefined,
      maxHr: typeof b.max_heart_rate === 'number' ? Math.round(b.max_heart_rate) : undefined,
    };
  }

  await db.doc(`users/${uid}/whoop/latest`).set(
    {
      connected: true,
      history,
      workouts,
      body: body ?? null,
      debugErrors,
      syncedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { history, workouts, body, debugErrors };
}

/**
 * Step 1: Starts WHOOP OAuth 2.0 flow by storing a short-lived state and redirecting to WHOOP.
 */
export const whoopOAuthStart = onRequest({ region: REGION, cors: true }, async (req, res) => {
  try {
    const uid = String(req.query.uid || '').trim();
    const clientId = process.env.WHOOP_CLIENT_ID;
    if (!uid || !clientId) {
      res.status(400).send('Fehlende uid oder WHOOP_CLIENT_ID Konfiguration.');
      return;
    }

    const state = randomBytes(16).toString('hex');
    await db.doc(`oauthStates/${state}`).set({
      uid,
      provider: 'whoop',
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: WHOOP_SCOPES,
      state,
    });

    res.redirect(`${WHOOP_AUTH_URL}?${params.toString()}`);
  } catch (err: any) {
    res.status(500).send(err?.message || 'Whoop OAuth Start Fehler');
  }
});

/**
 * Step 2: WHOOP OAuth 2.0 callback — exchanges code for tokens, pulls 14-day data, redirects back to app.
 */
export const whoopOAuthCallback = onRequest({ region: REGION }, async (req, res) => {
  try {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const clientId = process.env.WHOOP_CLIENT_ID;
    const clientSecret = process.env.WHOOP_CLIENT_SECRET;

    if (!code || !state || !clientId || !clientSecret) {
      res.redirect(`${APP_BASE_URL}/?whoop=error`);
      return;
    }

    const stateRef = db.doc(`oauthStates/${state}`);
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) {
      res.redirect(`${APP_BASE_URL}/?whoop=error`);
      return;
    }

    const { uid } = stateSnap.data() as { uid: string };
    await stateRef.delete();

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
    });

    const tokenRes = await fetch(WHOOP_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!tokenRes.ok) {
      const errTxt = await tokenRes.text().catch(() => '');
      res.redirect(`${APP_BASE_URL}/?whoop=error&reason=${encodeURIComponent(`Token (${tokenRes.status}) ${errTxt.slice(0, 80)}`)}`);
      return;
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    await db.doc(`users/${uid}/private/whoop`).set({
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || null,
      expiresAtMs: Date.now() + (tokenJson.expires_in || 3600) * 1000,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await pullAndStoreWhoopData(uid, tokenJson.access_token);
    res.redirect(`${APP_BASE_URL}/?whoop=connected`);
  } catch (err: any) {
    res.redirect(`${APP_BASE_URL}/?whoop=error&reason=${encodeURIComponent(String(err?.message || 'Callback Fehler').slice(0, 100))}`);
  }
});

/**
 * Step 3: Authenticated live sync endpoint called from FormBuilder frontend.
 */
export const whoopSync = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!idToken) {
      res.status(401).json({ error: 'Nicht angemeldet (Firebase ID Token fehlt).' });
      return;
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const accessToken = await getValidWhoopAccessToken(decoded.uid);
    const result = await pullAndStoreWhoopData(decoded.uid, accessToken);

    res.status(200).json({
      connected: true,
      history: result.history,
      workouts: result.workouts,
      body: result.body ?? null,
      debugErrors: result.debugErrors,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Whoop Sync Fehler' });
  }
});

/**
 * Natural German Neural2 / Studio Voice Synthesis via Google Cloud Text-to-Speech API.
 * Uses the Cloud Function's built-in GCP service account token (no extra API key needed!).
 */
async function getGcpMetadataAccessToken(): Promise<string> {
  const res = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } }
  );
  if (!res.ok) {
    throw new Error(`GCP Metadata Token Fehler (${res.status})`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('Kein GCP Access Token erhalten.');
  return data.access_token;
}

export const coachSpeak = onRequest({ region: REGION, cors: true }, async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!idToken) {
      res.status(401).json({ error: 'Nicht angemeldet.' });
      return;
    }
    await adminAuth.verifyIdToken(idToken);

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Kein Text übergeben.' });
      return;
    }
    const text = rawText.slice(0, 600);
    const accessToken = await getGcpMetadataAccessToken();

    const voiceCandidates: Array<{ name: string; supportsPitch: boolean }> = [
      { name: 'de-DE-Chirp3-HD-Orus', supportsPitch: false },
      { name: 'de-DE-Studio-B', supportsPitch: false },
      { name: 'de-DE-Neural2-B', supportsPitch: true },
    ];

    let lastStatus = 500;
    let lastErr = '';
    for (const candidate of voiceCandidates) {
      const audioConfig: Record<string, unknown> = {
        audioEncoding: 'MP3',
        speakingRate: 1.02,
      };
      if (candidate.supportsPitch) {
        audioConfig.pitch = -0.4;
      }

      const ttsRes = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'x-goog-user-project': 'formbuilder-caa85',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          input: { text },
          voice: {
            languageCode: 'de-DE',
            name: candidate.name,
          },
          audioConfig,
        }),
      });

      if (ttsRes.ok) {
        const ttsJson = (await ttsRes.json()) as { audioContent?: string };
        if (ttsJson.audioContent) {
          res.status(200).json({ audioContent: ttsJson.audioContent, voice: candidate.name });
          return;
        }
      } else {
        lastStatus = ttsRes.status;
        lastErr = await ttsRes.text().catch(() => '');
      }
    }

    res.status(lastStatus).json({ error: `TTS Fehler (${lastStatus}): ${lastErr.slice(0, 180)}` });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Coach TTS Fehler' });
  }
});
