import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './client';
import type {
  CoachMemoryNote,
  CoachMessage,
  CompletedWorkoutRecord,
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
  workoutIntensityOverrides?: Record<string, number>;
  completedWorkouts?: Record<string, CompletedWorkoutRecord>;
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

export function formatFirebaseAuthError(err: any): string {
  const code = err?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'E-Mail/Passwort-Login ist in Firebase noch nicht eingeschaltet. Bitte kurz in der Firebase Console unter Authentication → Anmeldemethode «E-Mail/Passwort» aktivieren.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'E-Mail oder Passwort stimmt nicht. Tipp: Falls du bisher nur Google Login genutzt hast, setze zuerst in Chrome unter Einstellungen ein Bluefy-Passwort.';
  }
  if (code === 'auth/email-already-in-use' || code === 'auth/provider-already-linked') {
    return 'Für diese E-Mail existiert bereits ein Passwort-Login — du kannst dich direkt anmelden.';
  }
  if (code === 'auth/weak-password') {
    return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Bitte melde dich in Chrome kurz ab und wieder mit Google an, um das Passwort zu verknüpfen.';
  }
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return 'Dieser Browser (z. B. Bluefy) blockiert Google-Popups. Nutze unten einfach den E-Mail & Passwort-Login.';
  }
  return err?.message || 'Anmeldung fehlgeschlagen.';
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  if (!isFirebaseConfigured || !auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function completeGoogleRedirectIfPending(): Promise<void> {
  if (!isFirebaseConfigured || !auth) return;
  try {
    await getRedirectResult(auth);
  } catch {
    // Ignore benign redirect check errors
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error(
      'Firebase ist noch nicht konfiguriert. Hinterlege deine Firebase Web-Config in den GitHub/Env-Variablen.'
    );
  }
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: any) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/cancelled-popup-request'
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase ist noch nicht konfiguriert.');
  }
  const res = await signInWithEmailAndPassword(auth, email.trim(), password);
  return res.user;
}

export async function registerWithEmailPassword(email: string, password: string): Promise<User> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase ist noch nicht konfiguriert.');
  }
  const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
  return res.user;
}

export async function linkPasswordToCurrentUser(password: string): Promise<void> {
  if (!isFirebaseConfigured || !auth?.currentUser || !auth.currentUser.email) {
    throw new Error('Bitte zuerst mit deinem Google-Konto anmelden.');
  }
  const cred = EmailAuthProvider.credential(auth.currentUser.email, password);
  await linkWithCredential(auth.currentUser, cred);
}

export function hasPasswordProvider(user: User | null): boolean {
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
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
