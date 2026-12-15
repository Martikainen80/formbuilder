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
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function fetchWhoopJson(path: string, accessToken: string, baseUrl = WHOOP_API_BASE): Promise<any> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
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

async function pullAndStoreWhoopData(uid: string, accessToken: string) {
  const [recRes, sleepRes, cycleRes, bodyRes] = await Promise.allSettled([
    fetchWhoopJson('/recovery?limit=14', accessToken),
    fetchWhoopJson('/activity/sleep?limit=14', accessToken),
    fetchWhoopJson('/cycle?limit=14', accessToken),
    fetchWhoopJson('/user/measurement/body', accessToken),
  ]);

  const debugErrors: string[] = [];
  if (recRes.status === 'rejected') debugErrors.push(String(recRes.reason?.message || recRes.reason));
  if (sleepRes.status === 'rejected') debugErrors.push(String(sleepRes.reason?.message || sleepRes.reason));
  if (cycleRes.status === 'rejected') debugErrors.push(String(cycleRes.reason?.message || cycleRes.reason));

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
      const dateIso = cycleDateById.get(cycleKey) || r.created_at || r.updated_at;
      return {
        date: formatDayMonth(dateIso),
        recoveryPct: Math.round(r.score.recovery_score ?? 0),
        hrvMs: Math.round(r.score.hrv_rmssd_milli ?? 0),
        restingHr: Math.round(r.score.resting_heart_rate ?? 50),
        sleepPerfPct: sleepById.get(sleepKey) ?? 85,
        strain: strainByCycle.get(cycleKey) ?? 10.0,
      };
    })
    .reverse();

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
      body: body ?? null,
      debugErrors,
      syncedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { history, body, debugErrors };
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
      body: result.body ?? null,
      debugErrors: result.debugErrors,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Whoop Sync Fehler' });
  }
});
