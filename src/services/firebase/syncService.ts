import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './client';
import type {
  CoachMemoryNote,
  CoachMessage,
  RideActivity,
  RiderProfile,
  RouteAttempt,
  RouteSegment,
  SeasonEvent,
  SeasonPlan,
  SegmentAttempt,
  VirtualRoute,
  WeeklyAvailability,
  WeeklyFocusGoal,
} from '../../types/cycling';

export interface CloudUserState {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  seasonEvents: SeasonEvent[];
  defaultAvailability: WeeklyAvailability;
  weekOverrides: Record<number, WeeklyAvailability>;
  pauseWeeks?: number[];
  workoutVariantOverrides?: Record<string, number>;
  customRoutes?: VirtualRoute[];
  routeAttempts?: RouteAttempt[];
  routeProgress?: Record<string, number>;
  customSegments?: RouteSegment[];
  segmentAttempts?: SegmentAttempt[];
  activities: RideActivity[];
  coachMessages: CoachMessage[];
  coachMemory?: CoachMemoryNote[];
  weeklyFocus?: WeeklyFocusGoal | null;
  activityFeedback?: Record<string, string>;
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error(
      'Firebase ist noch nicht konfiguriert. Hinterlege deine Firebase Web-Config in den GitHub/Env-Variablen.'
    );
  }
  const provider = new GoogleAuthProvider();
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export async function loadCloudUserState(uid: string): Promise<Partial<CloudUserState> | null> {
  if (!isFirebaseConfigured || !db) return null;
  const ref = doc(db, 'users', uid, 'state', 'main');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return snap.data() as Partial<CloudUserState>;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function saveCloudUserState(uid: string, state: CloudUserState): Promise<void> {
  if (!isFirebaseConfigured || !db) return;
  const ref = doc(db, 'users', uid, 'state', 'main');
  const sanitized = stripUndefinedDeep(state);
  await setDoc(
    ref,
    {
      ...sanitized,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
