import { doc, getDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../firebase/client';
import type { WhoopDayMetric } from '../../types/cycling';

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'formbuilder-caa85';
const FUNCTIONS_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  `https://europe-west6-${PROJECT_ID}.cloudfunctions.net`;

export interface WhoopWorkoutItem {
  id: string;
  date: string;
  isoDate: string;
  sportName: string;
  title: string;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgHr: number;
  maxHr: number;
  strain: number;
  tss: number;
}

export interface WhoopSyncResult {
  connected: boolean;
  history: WhoopDayMetric[];
  workouts?: WhoopWorkoutItem[];
  body?: {
    heightCm?: number;
    weightKg?: number;
    maxHr?: number;
  } | null;
  debugErrors?: string[];
}

/**
 * Redirects the signed-in user to the WHOOP OAuth 2.0 consent screen.
 */
export function startWhoopOAuth(uid: string): void {
  const url = `${FUNCTIONS_BASE}/whoopOAuthStart?uid=${encodeURIComponent(uid)}`;
  window.location.href = url;
}

/**
 * Reads cached WHOOP 14-day data directly from Firestore (`users/{uid}/whoop/latest`).
 */
export async function loadCachedWhoopData(uid: string): Promise<WhoopSyncResult | null> {
  if (!isFirebaseConfigured || !db) return null;
  const snap = await getDoc(doc(db, 'users', uid, 'whoop', 'latest'));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<WhoopSyncResult>;
  if (!data.connected && (!Array.isArray(data.history) || data.history.length === 0)) {
    return null;
  }
  return {
    connected: Boolean(data.connected),
    history: Array.isArray(data.history) ? data.history : [],
    workouts: Array.isArray(data.workouts) ? data.workouts : [],
    body: data.body ?? null,
    debugErrors: Array.isArray(data.debugErrors) ? data.debugErrors : [],
  };
}

/**
 * Calls the authenticated `whoopSync` Cloud Function to fetch fresh 14-day WHOOP data.
 */
export async function syncWhoopLive(): Promise<WhoopSyncResult> {
  if (!auth?.currentUser) {
    throw new Error('Bitte zuerst mit Google anmelden.');
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`${FUNCTIONS_BASE}/whoopSync`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `WHOOP Sync fehlgeschlagen (${res.status})`);
  }
  return data as WhoopSyncResult;
}
