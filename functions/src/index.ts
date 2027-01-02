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

const STRAVA_AUTH_URL = 'https://www.strava.com/oauth/authorize';
const STRAVA_TOKEN_URL = 'https://www.strava.com/oauth/token';
const STRAVA_UPLOADS_URL = 'https://www.strava.com/api/v3/uploads';
const STRAVA_ACTIVITIES_URL = 'https://www.strava.com/api/v3/athlete/activities';
const STRAVA_REDIRECT_URI = `https://${REGION}-formbuilder-caa85.cloudfunctions.net/stravaOAuthCallback`;
const STRAVA_SCOPES = 'activity:read_all,activity:write,read';

interface WhoopTokenDoc {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
}

interface WhoopDayMetric {
  date: string;
  isoDate?: string;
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

function getZurichDateParts(d: Date): { day: string; month: string; year: string } {
  const parts = new Intl.DateTimeFormat('de-CH', {
    timeZone: 'Europe/Zurich',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  return {
    day: parts.find((p) => p.type === 'day')?.value ?? '01',
    month: parts.find((p) => p.type === 'month')?.value ?? '01',
    year: parts.find((p) => p.type === 'year')?.value ?? String(d.getUTCFullYear()),
  };
}

function formatFullDateDe(iso?: string): string {
  if (!iso) return '01.01.2026';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '01.01.2026';
  const { day, month, year } = getZurichDateParts(d);
  return `${day}.${month}.${year}`;
}

function formatIsoDate(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = getZurichDateParts(new Date());
    return `${now.year}-${now.month}-${now.day}`;
  }
  const { day, month, year } = getZurichDateParts(d);
  return `${year}-${month}-${day}`;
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
    'cross country skiing': 'Langlauf',
    'nordic skiing': 'Langlauf',
    'backcountry skiing': 'Skitour',
    rowing: 'Rudern',
    yoga: 'Yoga / Mobility',
    tennis: 'Tennis',
    soccer: 'Fussball',
  };
  if (map[key]) return map[key];
  if (!key) return 'Training';
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function localizeStravaSport(raw?: string): string {
  const key = String(raw || '').trim();
  const map: Record<string, string> = {
    VirtualRide: 'Indoor Cycling',
    Ride: 'Radfahren',
    GravelRide: 'Gravel',
    MountainBikeRide: 'Mountainbike',
    EBikeRide: 'E-Bike',
    EMountainBikeRide: 'E-MTB',
    NordicSki: 'Langlauf',
    BackcountrySki: 'Skitour',
    AlpineSki: 'Ski Alpin',
    RollerSki: 'Rollski',
    Run: 'Laufen',
    VirtualRun: 'Laufband',
    TrailRun: 'Trailrunning',
    Hike: 'Wandern',
    Walk: 'Gehen',
    Swim: 'Schwimmen',
    WeightTraining: 'Krafttraining',
    Workout: 'Training',
    Rowing: 'Rudern',
    Yoga: 'Yoga / Mobility',
  };
  return map[key] || key || 'Training';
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

  const freshHistory: WhoopDayMetric[] = recoveries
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
          isoDate: formatIsoDate(dateIso),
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

  // Merge with existing archived daily WHOOP history in Firestore (up to 365 days)
  // so historical training days ALWAYS retain their true WHOOP recovery!
  const whoopDocRef = db.doc(`users/${uid}/whoop/latest`);
  const existingSnap = await whoopDocRef.get().catch(() => null);
  const existingHistory: WhoopDayMetric[] =
    existingSnap?.exists && Array.isArray(existingSnap.data()?.history)
      ? (existingSnap.data()!.history as WhoopDayMetric[])
      : [];

  const mergedByKey = new Map<string, WhoopDayMetric>();
  for (const item of existingHistory) {
    if (!item || !item.date) continue;
    const key = item.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(item.isoDate) ? item.isoDate : item.date;
    mergedByKey.set(key, item);
  }
  for (const item of freshHistory) {
    const key = item.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(item.isoDate) ? item.isoDate : item.date;
    // Remove legacy dd.MM-only duplicate if we now have an exact YYYY-MM-DD key
    if (item.isoDate && mergedByKey.has(item.date)) {
      mergedByKey.delete(item.date);
    }
    mergedByKey.set(key, item);
  }

  const history: WhoopDayMetric[] = Array.from(mergedByKey.values())
    .sort((a, b) => {
      if (a.isoDate && b.isoDate) return a.isoDate.localeCompare(b.isoDate);
      if (a.isoDate) return 1;
      if (b.isoDate) return -1;
      return 0;
    })
    .slice(-365);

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

  await whoopDocRef.set(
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
    const text = rawText.slice(0, 950);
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

/**
 * Authenticated server-side Gemini Coach proxy using the Cloud Function's GCP Service Account.
 * Guarantees the Coach keeps working seamlessly even if client-side Firebase AI Logic App Check blocks requests.
 */
export const coachGenerate = onRequest({ region: REGION, cors: true }, async (req, res) => {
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

    const requestedModel = typeof req.body?.model === 'string' ? req.body.model : 'gemini-3.8-flash';
    const allowedModels = new Set(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']);
    const primaryModel = allowedModels.has(requestedModel) ? requestedModel : 'gemini-3.8-flash';
    const modelCandidates = Array.from(new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-2.5-flash']));

    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : '';
    const contents = Array.isArray(req.body?.contents) ? req.body.contents : [];
    if (contents.length === 0) {
      res.status(400).json({ error: 'Keine Nachrichten übergeben.' });
      return;
    }

    const accessToken = await getGcpMetadataAccessToken();
    const projectId = process.env.GCLOUD_PROJECT || 'formbuilder-caa85';

    const payload: Record<string, unknown> = { contents };
    if (systemInstruction) {
      payload.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

    let lastStatus = 500;
    let lastErr = '';
    for (const modelName of modelCandidates) {
      const endpoint = `https://aiplatform.googleapis.com/v1/projects/${projectId}/locations/global/publishers/google/models/${modelName}:generateContent`;
      const aiRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (aiRes.ok) {
        const aiJson = (await aiRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text =
          aiJson.candidates?.[0]?.content?.parts
            ?.map((p) => p.text || '')
            .join('')
            .trim() || '';
        if (text) {
          res.status(200).json({ text, model: modelName });
          return;
        }
      } else {
        lastStatus = aiRes.status;
        lastErr = await aiRes.text().catch(() => '');
      }
    }

    res.status(lastStatus).json({ error: `Coach AI Fehler (${lastStatus}): ${lastErr.slice(0, 180)}` });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Coach AI Proxy Fehler' });
  }
});

// ============================================================================
// Strava OAuth 2.0 & Direct TCX Activity Upload
// ============================================================================

interface StravaTokenDoc {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  athleteId?: number;
  athleteName?: string;
}

async function getValidStravaAccessToken(uid: string): Promise<string> {
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('STRAVA_CLIENT_ID oder STRAVA_CLIENT_SECRET fehlt im Backend.');
  }

  const tokenRef = db.doc(`users/${uid}/private/strava`);
  const snap = await tokenRef.get();
  if (!snap.exists) {
    throw new Error('Strava ist noch nicht verbunden — bitte zuerst in den Einstellungen mit Strava verbinden.');
  }

  const data = snap.data() as StravaTokenDoc;
  if (data.accessToken && data.expiresAtMs > Date.now() + 60_000) {
    return data.accessToken;
  }

  if (!data.refreshToken) {
    throw new Error('Strava-Sitzung abgelaufen — bitte in den Einstellungen neu verbinden.');
  }

  const refreshRes = await fetch(STRAVA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: data.refreshToken,
    }),
  });

  if (!refreshRes.ok) {
    const errTxt = await refreshRes.text().catch(() => '');
    throw new Error(`Strava Token-Refresh fehlgeschlagen (${refreshRes.status}): ${errTxt.slice(0, 140)}`);
  }

  const tokenJson = (await refreshRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_at?: number;
    expires_in?: number;
  };

  const expiresAtMs = tokenJson.expires_at
    ? tokenJson.expires_at * 1000
    : Date.now() + (tokenJson.expires_in || 21600) * 1000;

  await tokenRef.set(
    {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || data.refreshToken,
      expiresAtMs,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return tokenJson.access_token;
}

const CYCLING_STRAVA_TYPES = new Set([
  'Ride',
  'VirtualRide',
  'GravelRide',
  'MountainBikeRide',
  'EBikeRide',
  'EMountainBikeRide',
  'Handcycle',
  'Velomobile',
]);

async function pullAndStoreStravaActivities(uid: string, accessToken: string, ftpHint = 265) {
  const afterSec = Math.floor((Date.now() - 35 * 86400_000) / 1000);
  const res = await fetch(`${STRAVA_ACTIVITIES_URL}?after=${afterSec}&per_page=50`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Cache-Control': 'no-cache',
    },
  });

  if (res.status === 401 || res.status === 403) {
    const err = new Error(
      'Strava-Leseberechtigung fehlt — bitte in den Einstellungen einmal auf «Strava neu verbinden» klicken, damit Zwift- & Outdoor-Aktivitäten inkl. Watt importiert werden.'
    );
    (err as any).code = 'NEEDS_RECONNECT';
    throw err;
  }

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Strava API Aktivitäten-Fehler (${res.status}): ${txt.slice(0, 140)}`);
  }

  const rawList = (await res.json()) as any[];
  const safeFtp = Math.max(100, Math.min(550, Math.round(ftpHint || 265)));

  const activities = (Array.isArray(rawList) ? rawList : [])
    .filter((a) => a && a.id && (a.start_date || a.start_date_local))
    .map((a) => {
      const startIso = String(a.start_date || a.start_date_local);
      const movingSec = Math.max(60, Number(a.moving_time || a.elapsed_time || 60));
      const durationMin = Math.max(1, Math.round(movingSec / 60));
      const sportType = String(a.sport_type || a.type || 'Workout');
      const sportName = localizeStravaSport(sportType);
      const isCycling = CYCLING_STRAVA_TYPES.has(sportType);
      const distanceKm =
        typeof a.distance === 'number' && a.distance > 0 ? Number((a.distance / 1000).toFixed(1)) : 0;
      const elevationM =
        typeof a.total_elevation_gain === 'number' && a.total_elevation_gain > 0
          ? Math.round(a.total_elevation_gain)
          : 0;

      // ONLY trust real power meter / smart trainer watts (device_watts === true), NEVER Strava estimates!
      const hasRealPower = Boolean(a.device_watts) && typeof a.average_watts === 'number' && a.average_watts > 0;
      const avgPower = hasRealPower ? Math.round(a.average_watts) : 0;
      const normalizedPower = hasRealPower
        ? Math.round(
            typeof a.weighted_average_watts === 'number' && a.weighted_average_watts > 0
              ? a.weighted_average_watts
              : a.average_watts
          )
        : 0;

      const avgHr = typeof a.average_heartrate === 'number' ? Math.round(a.average_heartrate) : 0;
      const maxHr = typeof a.max_heartrate === 'number' ? Math.round(a.max_heartrate) : 0;
      const sufferScore = typeof a.suffer_score === 'number' ? Math.round(a.suffer_score) : 0;

      let tss: number;
      if (hasRealPower && normalizedPower > 0) {
        const intensity = normalizedPower / safeFtp;
        tss = Math.max(1, Math.round(((movingSec * normalizedPower * intensity) / (safeFtp * 3600)) * 100));
      } else if (sufferScore > 0) {
        tss = Math.min(320, Math.max(8, Math.round(sufferScore * 0.9)));
      } else {
        // Honest duration/HR fallback when neither power meter nor Strava relative effort is present
        tss = Math.min(260, Math.max(8, Math.round(durationMin * (avgHr >= 145 ? 0.85 : 0.6))));
      }

      const startMs = Date.parse(startIso);
      const efficiencyFactor =
        hasRealPower && normalizedPower > 40 && avgHr > 60
          ? Number((normalizedPower / avgHr).toFixed(2))
          : undefined;

      return {
        id: `strava-${String(a.id)}`,
        stravaActivityId: String(a.id),
        date: formatFullDateDe(startIso),
        isoDate: formatIsoDate(startIso),
        startMs: Number.isNaN(startMs) ? 0 : startMs,
        title: String(a.name || sportName).trim().slice(0, 140),
        sportType,
        sportName,
        isCycling,
        hasRealPower,
        durationMin,
        distanceKm,
        elevationM,
        avgPower,
        normalizedPower,
        avgHr,
        maxHr,
        tss,
        ...(efficiencyFactor !== undefined ? { efficiencyFactor } : {}),
        externalId: typeof a.external_id === 'string' ? a.external_id : null,
      };
    });

  await db.doc(`users/${uid}/strava/latest`).set(
    {
      connected: true,
      activities,
      syncedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { activities };
}

/**
 * Step 1: Starts Strava OAuth 2.0 flow by storing a short-lived state and redirecting to Strava.
 */
export const stravaOAuthStart = onRequest({ region: REGION, cors: true }, async (req, res) => {
  try {
    const uid = String(req.query.uid || '').trim();
    const clientId = process.env.STRAVA_CLIENT_ID;
    if (!uid || !clientId) {
      res.status(400).send('Fehlende uid oder STRAVA_CLIENT_ID Konfiguration.');
      return;
    }

    const state = randomBytes(16).toString('hex');
    await db.doc(`oauthStates/${state}`).set({
      uid,
      provider: 'strava',
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: STRAVA_REDIRECT_URI,
      response_type: 'code',
      approval_prompt: 'force',
      scope: STRAVA_SCOPES,
      state,
    });

    res.redirect(`${STRAVA_AUTH_URL}?${params.toString()}`);
  } catch (err: any) {
    res.status(500).send(err?.message || 'Strava OAuth Start Fehler');
  }
});

/**
 * Step 2: Strava OAuth 2.0 callback — exchanges code for tokens, stores status, pulls activities, redirects back to app.
 */
export const stravaOAuthCallback = onRequest({ region: REGION }, async (req, res) => {
  try {
    const oauthError = String(req.query.error || '');
    if (oauthError) {
      res.redirect(`${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent(oauthError)}`);
      return;
    }

    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const clientId = process.env.STRAVA_CLIENT_ID;
    const clientSecret = process.env.STRAVA_CLIENT_SECRET;

    if (!code || !state || !clientId || !clientSecret) {
      res.redirect(`${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent('Fehlende OAuth-Parameter')}`);
      return;
    }

    const stateRef = db.doc(`oauthStates/${state}`);
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) {
      res.redirect(`${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent('Ungültiger OAuth-State')}`);
      return;
    }

    const stateData = stateSnap.data() as { uid?: string; provider?: string };
    await stateRef.delete();

    if (!stateData.uid || stateData.provider !== 'strava') {
      res.redirect(`${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent('Ungültiger OAuth-Provider')}`);
      return;
    }

    const tokenRes = await fetch(STRAVA_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      const errTxt = await tokenRes.text().catch(() => '');
      res.redirect(
        `${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent(`Token (${tokenRes.status}) ${errTxt.slice(0, 80)}`)}`
      );
      return;
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
      expires_at?: number;
      expires_in?: number;
      athlete?: { id?: number; firstname?: string; lastname?: string; username?: string };
    };

    const expiresAtMs = tokenJson.expires_at
      ? tokenJson.expires_at * 1000
      : Date.now() + (tokenJson.expires_in || 21600) * 1000;

    const athleteName =
      [tokenJson.athlete?.firstname, tokenJson.athlete?.lastname].filter(Boolean).join(' ').trim() ||
      tokenJson.athlete?.username ||
      'Strava Athlet';
    const athleteId = tokenJson.athlete?.id ?? null;

    await db.doc(`users/${stateData.uid}/private/strava`).set({
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      expiresAtMs,
      athleteId,
      athleteName,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await db.doc(`users/${stateData.uid}/strava/status`).set({
      connected: true,
      athleteId,
      athleteName,
      hasReadScope: true,
      updatedAt: FieldValue.serverTimestamp(),
    });

    try {
      await pullAndStoreStravaActivities(stateData.uid, tokenJson.access_token);
    } catch {
      // Do not block OAuth redirect if initial activity pull fails
    }

    res.redirect(`${APP_BASE_URL}/?strava=connected`);
  } catch (err: any) {
    res.redirect(
      `${APP_BASE_URL}/?strava=error&reason=${encodeURIComponent(String(err?.message || 'Callback Fehler').slice(0, 100))}`
    );
  }
});

/**
 * Step 3: Authenticated TCX upload endpoint called from FormBuilder frontend.
 */
export const stravaUpload = onRequest({ region: REGION, cors: true }, async (req, res) => {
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
    const tcxXml = typeof req.body?.tcxXml === 'string' ? req.body.tcxXml.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : 'FormBuilder Ride';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
    const externalId =
      typeof req.body?.externalId === 'string' ? req.body.externalId.trim().slice(0, 80) : `fb-${Date.now()}`;
    const sportType =
      typeof req.body?.sportType === 'string' && req.body.sportType.trim()
        ? req.body.sportType.trim()
        : 'VirtualRide';

    if (!tcxXml || !tcxXml.includes('<TrainingCenterDatabase')) {
      res.status(400).json({ error: 'Ungültige oder leere TCX-Datei.' });
      return;
    }

    const accessToken = await getValidStravaAccessToken(decoded.uid);

    const form = new FormData();
    form.append('file', new Blob([tcxXml], { type: 'application/xml' }), `${externalId}.tcx`);
    form.append('data_type', 'tcx');
    form.append('name', name);
    if (description) form.append('description', description);
    form.append('sport_type', sportType);
    form.append('trainer', '1');
    form.append('external_id', `${externalId}.tcx`);

    const uploadRes = await fetch(STRAVA_UPLOADS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    });

    const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
      id?: number;
      id_str?: string;
      status?: string;
      error?: string | null;
      activity_id?: number | null;
      message?: string;
    };

    if (!uploadRes.ok) {
      const detail = uploadJson.error || uploadJson.message || `HTTP ${uploadRes.status}`;
      res.status(uploadRes.status).json({ error: `Strava Upload fehlgeschlagen: ${detail}` });
      return;
    }

    const uploadId = uploadJson.id_str || (uploadJson.id ? String(uploadJson.id) : '');
    let activityId: string | null = uploadJson.activity_id ? String(uploadJson.activity_id) : null;
    let statusText = uploadJson.status || '';
    let errorText = uploadJson.error || null;

    // Poll briefly (max ~5s) so Strava finishes processing the TCX and returns the real activity_id
    if (uploadId && !activityId && !errorText) {
      for (let attempt = 0; attempt < 5; attempt++) {
        await new Promise((r) => setTimeout(r, 1000));
        const pollRes = await fetch(`${STRAVA_UPLOADS_URL}/${uploadId}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!pollRes.ok) break;
        const pollJson = (await pollRes.json().catch(() => ({}))) as {
          status?: string;
          error?: string | null;
          activity_id?: number | null;
        };
        statusText = pollJson.status || statusText;
        errorText = pollJson.error || null;
        if (pollJson.activity_id) {
          activityId = String(pollJson.activity_id);
          break;
        }
        if (errorText) break;
      }
    }

    if (errorText) {
      const dupMatch = errorText.match(/duplicate of activity\s+(\d+)/i);
      if (dupMatch) {
        res.status(200).json({
          synced: true,
          duplicate: true,
          uploadId,
          stravaActivityId: dupMatch[1],
          status: 'Bereits auf Strava vorhanden.',
        });
        return;
      }
      res.status(400).json({ error: `Strava Verarbeitungsfehler: ${errorText}` });
      return;
    }

    res.status(200).json({
      synced: true,
      uploadId,
      stravaActivityId: activityId || uploadId || `strava-${Date.now()}`,
      processing: !activityId,
      status: statusText || 'Erfolgreich an Strava übertragen.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Strava Upload Fehler' });
  }
});

/**
 * Step 4: Authenticated live activity import endpoint (Zwift, Outdoor, Langlauf etc. with real watts).
 */
export const stravaSync = onRequest({ region: REGION, cors: true }, async (req, res) => {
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
    const ftpHint = typeof req.body?.ftp === 'number' ? req.body.ftp : 265;
    const accessToken = await getValidStravaAccessToken(decoded.uid);
    const result = await pullAndStoreStravaActivities(decoded.uid, accessToken, ftpHint);

    res.status(200).json({
      connected: true,
      activities: result.activities,
    });
  } catch (err: any) {
    if (err?.code === 'NEEDS_RECONNECT') {
      res.status(403).json({
        needsReconnect: true,
        error: err.message,
      });
      return;
    }
    res.status(500).json({ error: err?.message || 'Strava Sync Fehler' });
  }
});
