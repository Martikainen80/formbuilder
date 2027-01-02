import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Calendar,
  Flame,
  Gauge,
  LayoutDashboard,
  Map,
  Settings,
  Shield,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_RIDER_PROFILE,
  INITIAL_ACTIVITIES,
  INITIAL_COACH_MESSAGES,
  INITIAL_SEASON_EVENTS,
  INITIAL_SEASON_PLAN,
  INITIAL_WHOOP_HISTORY,
  INITIAL_WORKOUTS,
} from './data/mockData';
import type { LiveRideSummary } from './components/CockpitPage';
import { isChunkLoadError, tryOneTimeChunkReload } from './components/AppErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OverviewPage } from './components/OverviewPage';
import { isFirebaseConfigured } from './services/firebase/client';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(() =>
    factory().catch((err) => {
      if (isChunkLoadError(err) && tryOneTimeChunkReload()) {
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    })
  );
}

const AnalyticsPage = lazyWithRetry(() =>
  import('./components/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const CoachPage = lazyWithRetry(() =>
  import('./components/CoachPage').then((m) => ({ default: m.CoachPage }))
);
const CockpitPage = lazyWithRetry(() =>
  import('./components/CockpitPage').then((m) => ({ default: m.CockpitPage }))
);
const PlanPage = lazyWithRetry(() =>
  import('./components/PlanPage').then((m) => ({ default: m.PlanPage }))
);
const RoutesPage = lazyWithRetry(() =>
  import('./components/RoutesPage').then((m) => ({ default: m.RoutesPage }))
);
const SettingsPage = lazyWithRetry(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
import { calculatePmcAndForm } from './services/fitness/pmcEngine';
import {
  DEFAULT_WEEKLY_AVAILABILITY,
  generateMultiWeekPlan,
  getIsoWeekKeyForDate,
  sanitizeCalendarPauseWeeks,
  sanitizeCalendarWeekOverrides,
} from './services/fitness/planGenerator';
import {
  buildCoachGamificationHint,
  computeGamificationSummary,
  dedupeFormBuilderActivities,
  enrichPlannedWeeksWithCompletion,
  getLocalIsoDate,
} from './services/gamification/gamificationEngine';
import {
  completeGoogleRedirectIfPending,
  formatFirebaseAuthError,
  hasPasswordProvider,
  linkPasswordToCurrentUser,
  loadCloudUserState,
  registerWithEmailPassword,
  saveCloudUserState,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
} from './services/firebase/syncService';
import {
  deriveDefaultWeeklyFocus,
  generateActivityCoachFeedback,
  getCurrentIsoWeekKey,
  type CoachActionPayload,
  type CoachDraft,
  type CoachProposalEntry,
} from './services/coach/geminiService';
import {
  loadCachedWhoopData,
  startWhoopOAuth,
  syncWhoopLive,
  type WhoopWorkoutItem,
} from './services/whoop/whoopService';
import {
  buildStravaTcx,
  buildSummaryStravaTcx,
  downloadTcxFile,
  loadActivityTrackpoints,
  loadCachedStravaActivities,
  loadStravaStatus,
  saveActivityTrackpoints,
  startStravaOAuth,
  syncStravaLive,
  uploadActivityToStrava,
  type RecordedTrackpoint,
  type StravaActivityItem,
} from './services/strava/activityExport';
import {
  buildMonthlyRiderSnapshot,
  computeRiderCardStats,
  upsertMonthlyRiderSnapshot,
} from './services/fitness/riderCardEngine';
import { computeAiFtpAndDailyReadiness } from './services/fitness/aiFtpEngine';
import { SWISS_CLASSIC_ROUTES } from './data/swissClassicRoutes';
import type { User } from 'firebase/auth';
import type {
  CoachActionSummary,
  CoachMemoryNote,
  CoachMessage,
  FtpHistoryEntry,
  IntegrationState,
  NavTab,
  RebalanceSuggestion,
  RideActivity,
  RiderCardMonthlySnapshot,
  RiderProfile,
  RouteAttempt,
  RouteSegment,
  SeasonEvent,
  SeasonPlan,
  SegmentAttempt,
  StructuredWorkout,
  VirtualRoute,
  WeekdayKey,
  WeeklyAvailability,
  WeeklyFocusGoal,
  WeightHistoryEntry,
  WhoopDayMetric,
} from './types/cycling';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Übersicht', shortLabel: 'Heute', icon: <LayoutDashboard size={18} /> },
  { id: 'cockpit', label: 'Live-Ride', shortLabel: 'Fahren', icon: <Gauge size={18} /> },
  { id: 'routes', label: 'Strecken', shortLabel: 'Strecken', icon: <Map size={18} /> },
  { id: 'coach', label: 'Gemini Coach', shortLabel: 'Coach', icon: <Sparkles size={18} /> },
  { id: 'plan', label: 'Saison & Plan', shortLabel: 'Plan', icon: <Calendar size={18} /> },
  { id: 'analytics', label: 'Statistiken', shortLabel: 'Stats', icon: <BarChart3 size={18} /> },
  { id: 'settings', label: 'Einstellungen', shortLabel: 'Setup', icon: <Settings size={18} /> },
];

function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const DEMO_ACTIVITY_IDS = new Set(['act-1', 'act-2', 'act-3', 'act-4']);
const DEMO_EVENT_IDS = new Set(['evt-alpenbrevet', 'evt-susten-test']);
const DEMO_MESSAGE_IDS = new Set(['msg-welcome']);

function stripDemoActivities(list: RideActivity[]): RideActivity[] {
  return list.filter((a) => !DEMO_ACTIVITY_IDS.has(a.id));
}

function stripDemoEvents(list: SeasonEvent[]): SeasonEvent[] {
  return list.filter((e) => !DEMO_EVENT_IDS.has(e.id));
}

function stripDemoMessages(list: CoachMessage[]): CoachMessage[] {
  const cleaned = list.filter((m) => !DEMO_MESSAGE_IDS.has(m.id)).slice(-30);
  return cleaned.length > 0 ? cleaned : INITIAL_COACH_MESSAGES;
}

const FREE_RIDE_WORKOUT: StructuredWorkout = {
  id: 'wo-free-ride-z2',
  title: 'Freies Fahren',
  subtitle: 'Offenes Fahren ohne Zeit- und Wattbegrenzung',
  category: 'Endurance',
  durationMin: 0,
  tss: 0,
  intensityFactor: 0,
  rationale: 'Komplett freies Fahren entlang deiner gewählten Strecke — ohne Zeitlimit, ohne Wattvorgabe.',
  intervals: [
    { id: 'free-main', name: 'Freies Fahren', durationSec: 36000, targetFtpPct: 0, zone: 2, cadenceTarget: 88, coachCue: 'Fahr komplett nach Gefühl — ohne Zeit- oder Wattlimit.' },
  ],
};

function mergeAllActivities(
  fbActivities: RideActivity[],
  stravaItems: StravaActivityItem[],
  whoopItems: WhoopWorkoutItem[]
): RideActivity[] {
  const parseDateMs = (a: { isoDate?: string; date: string }) => {
    if (a.isoDate) {
      const ms = Date.parse(`${a.isoDate}T12:00:00`);
      if (!Number.isNaN(ms)) return ms;
    }
    const p = a.date.split('.');
    if (p.length === 3) {
      const ms = Date.parse(`${p[2]}-${p[1]}-${p[0]}T12:00:00`);
      if (!Number.isNaN(ms)) return ms;
    }
    return 0;
  };

  const fbRides: RideActivity[] = fbActivities.map((a) => ({
    ...a,
    source: a.source ?? 'formbuilder',
  }));

  const extraStravaRides: RideActivity[] = [];
  stravaItems.forEach((s) => {
    // Check if this Strava activity corresponds to an already-recorded FormBuilder ride
    const matchingFb = fbRides.find((fb) => {
      if (fb.stravaActivityId && String(fb.stravaActivityId) === String(s.stravaActivityId)) {
        return true;
      }
      if (s.externalId && fb.id && s.externalId.includes(fb.id)) {
        return true;
      }
      const sameDate = fb.isoDate === s.isoDate || fb.date === s.date;
      if (!sameDate) return false;
      const closeDur = Math.abs(fb.durationMin - s.durationMin) <= 15;
      if (!closeDur) return false;
      if (s.avgPower > 0 && fb.avgPower > 0) {
        return Math.abs(fb.avgPower - s.avgPower) <= 20;
      }
      return s.isCycling;
    });

    if (matchingFb) {
      matchingFb.stravaSynced = true;
      matchingFb.stravaActivityId = s.stravaActivityId;
    } else {
      extraStravaRides.push({
        id: s.id,
        date: s.date,
        isoDate: s.isoDate,
        title: s.title,
        source: 'strava',
        sportName: s.sportName,
        mode: 'sim',
        durationMin: s.durationMin,
        distanceKm: s.distanceKm,
        elevationM: s.elevationM,
        avgPower: s.avgPower,
        normalizedPower: s.normalizedPower,
        avgHr: s.avgHr,
        maxHr: s.maxHr,
        tss: s.tss,
        efficiencyFactor: s.efficiencyFactor,
        stravaSynced: true,
        stravaActivityId: s.stravaActivityId,
      });
    }
  });

  const baseRides = [...fbRides, ...extraStravaRides];
  const extraWhoopRides: RideActivity[] = [];

  whoopItems.forEach((w) => {
    // Match against ANY existing FormBuilder or Strava ride on the same date (±25 min)
    const matchingRide = baseRides.find(
      (r) =>
        (r.isoDate === w.isoDate || r.date === w.date) &&
        Math.abs(r.durationMin - w.durationMin) <= 25
    );
    if (matchingRide) {
      matchingRide.whoopStrain = w.strain;
      if (!matchingRide.avgHr && w.avgHr > 0) matchingRide.avgHr = w.avgHr;
      if (!matchingRide.maxHr && w.maxHr > 0) matchingRide.maxHr = w.maxHr;
    } else {
      extraWhoopRides.push({
        id: w.id,
        date: w.date,
        isoDate: w.isoDate,
        title: w.title,
        source: 'whoop',
        sportName: w.sportName,
        mode: 'sim',
        durationMin: w.durationMin,
        distanceKm: w.distanceKm,
        elevationM: w.elevationM,
        avgPower: 0,
        normalizedPower: 0,
        avgHr: w.avgHr,
        maxHr: w.maxHr,
        whoopStrain: w.strain,
        tss: w.tss,
        stravaSynced: false,
      });
    }
  });

  return [...baseRides, ...extraWhoopRides].sort((a, b) => parseDateMs(b) - parseDateMs(a));
}

function mergeWhoopHistory(
  existing: WhoopDayMetric[],
  incoming: WhoopDayMetric[]
): WhoopDayMetric[] {
  const byKey: Record<string, WhoopDayMetric> = {};

  const addEntry = (item: WhoopDayMetric) => {
    if (!item || (!item.isoDate && !item.date)) return;
    if (item.isoDate) {
      // Remove any legacy dd.MM entry without isoDate that represents the same day
      const legacyKey = `ddmm:${item.date}`;
      if (legacyKey in byKey) {
        delete byKey[legacyKey];
      }
      byKey[item.isoDate] = item;
    } else {
      // Only add legacy dd.MM entry if no ISO entry already covers this dd.MM
      const alreadyCoveredByIso = Object.values(byKey).some(
        (v) => Boolean(v.isoDate) && v.date === item.date
      );
      if (!alreadyCoveredByIso) {
        byKey[`ddmm:${item.date}`] = item;
      }
    }
  };

  existing.forEach(addEntry);
  incoming.forEach(addEntry);

  const merged = Object.values(byKey);
  merged.sort((a, b) => {
    if (a.isoDate && b.isoDate) return a.isoDate.localeCompare(b.isoDate);
    if (a.isoDate && !b.isoDate) return 1;
    if (!a.isoDate && b.isoDate) return -1;
    return 0;
  });
  return merged.slice(-365);
}

function resolveActivityIsoDate(activity: RideActivity): string {
  if (activity.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(activity.isoDate)) {
    return activity.isoDate;
  }
  const parts = (activity.date || '').split('.');
  if (parts.length === 3) {
    const [dd, mm, yyyy] = parts;
    if (yyyy?.length === 4) {
      return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
  }
  return '';
}

function findWhoopForActivityDate(
  history: WhoopDayMetric[],
  activity: RideActivity,
  todayIso: string
): { whoopOnRideDay: WhoopDayMetric | null; isRideFromToday: boolean } {
  const actIso = resolveActivityIsoDate(activity);
  const isRideFromToday = actIso === todayIso;

  if (!actIso || history.length === 0) {
    return { whoopOnRideDay: null, isRideFromToday };
  }

  // 1. Exact ISO date match (YYYY-MM-DD)
  const exactIso = history.find((w) => w.isoDate === actIso);
  if (exactIso) {
    return { whoopOnRideDay: exactIso, isRideFromToday };
  }

  // 2. Fallback for legacy WHOOP entries without isoDate (dd.MM format) if ride is within 60 days
  const actMs = Date.parse(`${actIso}T12:00:00`);
  const todayMs = Date.parse(`${todayIso}T12:00:00`);
  const ageDays =
    !Number.isNaN(actMs) && !Number.isNaN(todayMs)
      ? Math.round((todayMs - actMs) / 86_400_000)
      : 999;

  if (ageDays >= -1 && ageDays <= 60) {
    const ddMm = `${actIso.slice(8, 10)}.${actIso.slice(5, 7)}`;
    const legacyMatch = history.find((w) => !w.isoDate && w.date === ddMm);
    if (legacyMatch) {
      return { whoopOnRideDay: legacyMatch, isRideFromToday };
    }
  }

  // Never fall back to today's WHOOP recovery for past trainings!
  return { whoopOnRideDay: null, isRideFromToday };
}

function formatChDateFromIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}.${m}.${y}` : isoDate;
}

function appendFtpHistory(
  prevProfile: RiderProfile,
  nextFtp: number,
  nextWeightKg: number,
  source: FtpHistoryEntry['source'],
  isoDate: string
): FtpHistoryEntry[] {
  const existing = Array.isArray(prevProfile.ftpHistory) ? [...prevProfile.ftpHistory] : [];
  const getPrevIso = () => {
    const dt = new Date(`${isoDate}T12:00:00`);
    dt.setDate(dt.getDate() - 1);
    return getLocalIsoDate(dt);
  };

  if (existing.length === 0 && prevProfile.ftp > 0 && prevProfile.ftp !== nextFtp) {
    // Seed prior baseline 1 day before so user immediately sees the step change
    const prevIso = getPrevIso();
    existing.push({
      isoDate: prevIso,
      date: formatChDateFromIso(prevIso),
      ftp: prevProfile.ftp,
      wkg: Number((prevProfile.ftp / Math.max(40, prevProfile.weightKg)).toFixed(2)),
      source: 'initial',
    });
  } else if (
    existing.length === 1 &&
    existing[0].isoDate === isoDate &&
    existing[0].source === 'initial' &&
    existing[0].ftp !== nextFtp
  ) {
    // Shift same-day initial seed to 1 day earlier instead of overwriting it
    const prevIso = getPrevIso();
    existing[0] = {
      ...existing[0],
      isoDate: prevIso,
      date: formatChDateFromIso(prevIso),
    };
  }

  const idx = existing.findIndex((e) => e.isoDate === isoDate);
  const entry: FtpHistoryEntry = {
    isoDate,
    date: formatChDateFromIso(isoDate),
    ftp: nextFtp,
    wkg: Number((nextFtp / Math.max(40, nextWeightKg)).toFixed(2)),
    source,
  };
  if (idx >= 0) {
    existing[idx] = entry;
  } else {
    existing.push(entry);
  }
  existing.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  return existing.slice(-120);
}

function appendWeightHistory(
  prevProfile: RiderProfile,
  nextWeightKg: number,
  nextFtp: number,
  source: WeightHistoryEntry['source'],
  isoDate: string
): WeightHistoryEntry[] {
  const existing = Array.isArray(prevProfile.weightHistory) ? [...prevProfile.weightHistory] : [];
  const roundedNext = Number(nextWeightKg.toFixed(1));
  const roundedPrev = Number(prevProfile.weightKg.toFixed(1));
  const getPrevIso = () => {
    const dt = new Date(`${isoDate}T12:00:00`);
    dt.setDate(dt.getDate() - 1);
    return getLocalIsoDate(dt);
  };

  if (existing.length === 0 && roundedPrev > 30 && Math.abs(roundedPrev - roundedNext) >= 0.05) {
    // Seed prior baseline 1 day before so historical W/kg stays intact before today's change
    const prevIso = getPrevIso();
    existing.push({
      isoDate: prevIso,
      date: formatChDateFromIso(prevIso),
      weightKg: roundedPrev,
      ftp: prevProfile.ftp,
      wkg: Number((prevProfile.ftp / Math.max(40, roundedPrev)).toFixed(2)),
      source: 'initial',
    });
  } else if (
    existing.length === 1 &&
    existing[0].isoDate === isoDate &&
    existing[0].source === 'initial' &&
    Math.abs(existing[0].weightKg - roundedNext) >= 0.05
  ) {
    // Shift same-day initial seed to 1 day earlier instead of overwriting it
    const prevIso = getPrevIso();
    existing[0] = {
      ...existing[0],
      isoDate: prevIso,
      date: formatChDateFromIso(prevIso),
    };
  }

  const idx = existing.findIndex((e) => e.isoDate === isoDate);
  const entry: WeightHistoryEntry = {
    isoDate,
    date: formatChDateFromIso(isoDate),
    weightKg: roundedNext,
    ftp: nextFtp,
    wkg: Number((nextFtp / Math.max(40, roundedNext)).toFixed(2)),
    source,
  };
  if (idx >= 0) {
    existing[idx] = entry;
  } else {
    existing.push(entry);
  }
  existing.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  return existing.slice(-365);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [liveRideSummary, setLiveRideSummary] = useState<LiveRideSummary>({
    active: false,
    running: false,
    elapsedSec: 0,
    powerWatts: 0,
    distanceKm: 0,
    title: '',
  });
  const [profile, setProfile] = useState<RiderProfile>(() => ({
    ...DEFAULT_RIDER_PROFILE,
    ...loadSaved<Partial<RiderProfile>>('fb_profile', {}),
    powerBests: {
      ...DEFAULT_RIDER_PROFILE.powerBests,
      ...(loadSaved<Partial<RiderProfile>>('fb_profile', {}).powerBests ?? {}),
    },
  }));
  const [seasonPlan, setSeasonPlan] = useState<SeasonPlan>(() =>
    loadSaved('fb_season_plan', INITIAL_SEASON_PLAN)
  );
  const [seasonEvents, setSeasonEvents] = useState<SeasonEvent[]>(() =>
    stripDemoEvents(loadSaved('fb_season_events', INITIAL_SEASON_EVENTS))
  );
  const [defaultAvailability, setDefaultAvailability] = useState<WeeklyAvailability>(() =>
    loadSaved('fb_default_avail', DEFAULT_WEEKLY_AVAILABILITY)
  );
  const [weekOverrides, setWeekOverrides] = useState<Record<string, WeeklyAvailability>>(() =>
    sanitizeCalendarWeekOverrides(loadSaved('fb_week_overrides', {}))
  );
  const [pauseWeeks, setPauseWeeks] = useState<string[]>(() =>
    sanitizeCalendarPauseWeeks(loadSaved('fb_pause_weeks', []))
  );
  const [workoutVariantOverrides, setWorkoutVariantOverrides] = useState<Record<string, number>>(() =>
    loadSaved<Record<string, number>>('fb_workout_variants', {})
  );
  const [workoutIntensityOverrides, setWorkoutIntensityOverrides] = useState<Record<string, number>>(() =>
    loadSaved<Record<string, number>>('fb_workout_intensity', {})
  );
  const [rebalanceCurrentWeekEasy, setRebalanceCurrentWeekEasy] = useState(false);
  const [rebalanceSuggestion, setRebalanceSuggestion] = useState<RebalanceSuggestion | null>(null);
  const [ftpUpdateNotice, setFtpUpdateNotice] = useState<string | null>(null);

  const [customWorkouts, setCustomWorkouts] = useState<StructuredWorkout[]>([]);
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string | null>(null);
  const [todayIso, setTodayIso] = useState<string>(() => getLocalIsoDate());
  useEffect(() => {
    const syncDate = () => {
      const next = getLocalIsoDate();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDate, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncDate();
    };
    window.addEventListener('focus', syncDate);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDate);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  const todayKey: WeekdayKey = useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    const dt = y && m && d ? new Date(y, m - 1, d) : new Date();
    return (['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const)[dt.getDay()];
  }, [todayIso]);
  const [activities, setActivities] = useState<RideActivity[]>(() =>
    dedupeFormBuilderActivities(stripDemoActivities(loadSaved('fb_activities', INITIAL_ACTIVITIES)))
  );
  const [openGamificationPanel, setOpenGamificationPanel] = useState(false);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>(INITIAL_COACH_MESSAGES);
  const [coachDraft, setCoachDraft] = useState<CoachDraft | null>(null);
  const [coachProposals, setCoachProposals] = useState<Record<string, CoachProposalEntry>>({});
  const handleClearCoachDraft = useCallback(() => setCoachDraft(null), []);
  const [coachMemory, setCoachMemory] = useState<CoachMemoryNote[]>(() =>
    loadSaved<CoachMemoryNote[]>('fb_coach_memory', [])
  );
  const [savedWeeklyFocus, setSavedWeeklyFocus] = useState<WeeklyFocusGoal | null>(() =>
    loadSaved<WeeklyFocusGoal | null>('fb_weekly_focus', null)
  );
  const [activityFeedback, setActivityFeedback] = useState<Record<string, string>>(() =>
    loadSaved<Record<string, string>>('fb_activity_feedback', {})
  );
  const [customRoutes, setCustomRoutes] = useState<VirtualRoute[]>(() =>
    loadSaved<VirtualRoute[]>('fb_custom_routes', [])
  );
  const [routeAttempts, setRouteAttempts] = useState<RouteAttempt[]>(() =>
    loadSaved<RouteAttempt[]>('fb_route_attempts', [])
  );
  const [routeProgress, setRouteProgress] = useState<Record<string, number>>(() =>
    loadSaved<Record<string, number>>('fb_route_progress', {})
  );
  const [customSegments, setCustomSegments] = useState<RouteSegment[]>(() =>
    loadSaved<RouteSegment[]>('fb_custom_segments', [])
  );
  const [segmentAttempts, setSegmentAttempts] = useState<SegmentAttempt[]>(() =>
    loadSaved<SegmentAttempt[]>('fb_segment_attempts', [])
  );
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [trainerLabel, setTrainerLabel] = useState<string>('Nicht verbunden');
  const [trainerConnected, setTrainerConnected] = useState<boolean>(false);
  const [integrations, setIntegrations] = useState<IntegrationState>({
    firebaseConnected: false,
    vertexAiConnected: false,
    whoopConnected: true,
    stravaConnected: true,
    googleMapsApiKey:
      (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string) ||
      loadSaved<string>('fb_google_maps_key', ''),
    mapboxToken: (import.meta.env.VITE_MAPBOX_TOKEN as string) || '',
  });

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(isFirebaseConfigured);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudHydrated, setCloudHydrated] = useState(false);

  const [whoopHistory, setWhoopHistory] = useState<WhoopDayMetric[]>(() =>
    loadSaved<WhoopDayMetric[]>('fb_whoop_history', INITIAL_WHOOP_HISTORY)
  );
  const [whoopWorkouts, setWhoopWorkouts] = useState<WhoopWorkoutItem[]>([]);
  const [whoopLiveConnected, setWhoopLiveConnected] = useState(false);
  const [whoopSyncing, setWhoopSyncing] = useState(false);
  const [whoopStatusMsg, setWhoopStatusMsg] = useState<string | null>(null);

  const [stravaLiveConnected, setStravaLiveConnected] = useState(false);
  const [stravaSyncing, setStravaSyncing] = useState(false);
  const [stravaActivities, setStravaActivities] = useState<StravaActivityItem[]>([]);
  const [stravaAthleteName, setStravaAthleteName] = useState<string | null>(null);
  const [stravaStatusMsg, setStravaStatusMsg] = useState<string | null>(null);

  const lastExternalSyncMsRef = useRef<number>(0);
  const externalSyncInFlightRef = useRef<Promise<RideActivity[] | null> | null>(null);
  const latestStateForSyncRef = useRef({
    activities,
    stravaActivities,
    whoopWorkouts,
    ftp: profile.ftp,
    whoopConnected: whoopLiveConnected,
    stravaConnected: stravaLiveConnected,
    uid: authUser?.uid ?? null,
  });

  useEffect(() => {
    latestStateForSyncRef.current = {
      activities,
      stravaActivities,
      whoopWorkouts,
      ftp: profile.ftp,
      whoopConnected: whoopLiveConnected,
      stravaConnected: stravaLiveConnected,
      uid: authUser?.uid ?? null,
    };
  }, [
    activities,
    stravaActivities,
    whoopWorkouts,
    profile.ftp,
    whoopLiveConnected,
    stravaLiveConnected,
    authUser?.uid,
  ]);

  const applyWhoopResult = useCallback(
    (
      history: WhoopDayMetric[],
      body?: { heightCm?: number; weightKg?: number; maxHr?: number } | null,
      connected = true,
      workouts?: WhoopWorkoutItem[]
    ) => {
      if (connected) {
        setWhoopLiveConnected(true);
      }
      if (Array.isArray(workouts)) {
        setWhoopWorkouts(workouts);
      }
      const mergeBodyIntoProfile = (
        prev: RiderProfile,
        latestRhr?: number
      ): RiderProfile => {
        const incomingWhoopW = body?.weightKg;
        const whoopWeightIsFreshChange =
          typeof incomingWhoopW === 'number' &&
          prev.lastWhoopWeightKg !== undefined &&
          Math.abs(incomingWhoopW - prev.lastWhoopWeightKg) >= 0.1;
        const shouldAdoptWhoopWeight =
          typeof incomingWhoopW === 'number' &&
          incomingWhoopW > 30 &&
          (!prev.weightManuallySet || whoopWeightIsFreshChange);

        const nextWeightKg = shouldAdoptWhoopWeight ? incomingWhoopW : prev.weightKg;
        const weightActuallyChanged = Math.abs(nextWeightKg - prev.weightKg) >= 0.05;
        let nextWeightHistory = prev.weightHistory;
        if (weightActuallyChanged) {
          nextWeightHistory = appendWeightHistory(
            prev,
            nextWeightKg,
            prev.ftp,
            'whoop',
            getLocalIsoDate()
          );
        } else if (
          prev.weightHistory &&
          prev.weightHistory.length === 1 &&
          prev.weightHistory[0].source === 'manual' &&
          typeof incomingWhoopW === 'number' &&
          incomingWhoopW > 30 &&
          Math.abs(incomingWhoopW - prev.weightHistory[0].weightKg) >= 0.1
        ) {
          // Recover prior WHOOP baseline 1 day before an isolated manual entry
          const only = prev.weightHistory[0];
          const dt = new Date(`${only.isoDate}T12:00:00`);
          dt.setDate(dt.getDate() - 1);
          const prevIso = getLocalIsoDate(dt);
          nextWeightHistory = [
            {
              isoDate: prevIso,
              date: formatChDateFromIso(prevIso),
              weightKg: Number(incomingWhoopW.toFixed(1)),
              ftp: prev.ftp,
              wkg: Number((prev.ftp / Math.max(40, incomingWhoopW)).toFixed(2)),
              source: 'whoop',
            },
            only,
          ];
        }

        return {
          ...prev,
          restingHrBaseline: latestRhr && latestRhr > 30 ? latestRhr : prev.restingHrBaseline,
          heightCm: body?.heightCm ?? prev.heightCm,
          weightKg: nextWeightKg,
          weightHistory: nextWeightHistory,
          ...(typeof incomingWhoopW === 'number' && incomingWhoopW > 30
            ? { lastWhoopWeightKg: incomingWhoopW }
            : {}),
          maxHr: body?.maxHr ?? prev.maxHr,
        };
      };

      if (history.length > 0) {
        setWhoopHistory((prev) => mergeWhoopHistory(prev, history));
        setWhoopLiveConnected(true);
        const latestRhr = history[history.length - 1]?.restingHr;
        setProfile((prev) => mergeBodyIntoProfile(prev, latestRhr));
      } else if (body) {
        setProfile((prev) => mergeBodyIntoProfile(prev));
      }
    },
    []
  );

  const handleSyncWhoopLive = async () => {
    setWhoopSyncing(true);
    setWhoopStatusMsg(null);
    try {
      const res = await syncWhoopLive();
      applyWhoopResult(res.history ?? [], res.body, res.connected, res.workouts);
      lastExternalSyncMsRef.current = Date.now();
      const wCount = res.workouts?.length ?? 0;
      if (res.history && res.history.length > 0) {
        const latest = res.history[res.history.length - 1];
        setWhoopStatusMsg(
          `WHOOP synchronisiert (${res.history.length} Tage & ${wCount} Workouts · Stand ${
            latest?.date ?? '–'
          }.: ${latest?.recoveryPct ?? '–'} % Recovery).`
        );
      } else if (res.debugErrors && res.debugErrors.length > 0) {
        setWhoopStatusMsg(`WHOOP verbunden, aber API-Hinweis: ${res.debugErrors[0]}`);
      } else {
        setWhoopStatusMsg('WHOOP verbunden — aktuell noch keine bewerteten Recovery-Tage gefunden.');
      }
    } catch (err: any) {
      setWhoopStatusMsg(err?.message || 'WHOOP Sync fehlgeschlagen.');
    } finally {
      setWhoopSyncing(false);
    }
  };

  const handleSyncStravaActivities = async () => {
    setStravaSyncing(true);
    setStravaStatusMsg(null);
    try {
      const res = await syncStravaLive(profile.ftp);
      setStravaLiveConnected(Boolean(res.connected));
      setStravaActivities(res.activities ?? []);
      lastExternalSyncMsRef.current = Date.now();
      const withPower = (res.activities ?? []).filter((a) => a.hasRealPower).length;
      setStravaStatusMsg(
        `Strava synchronisiert (${res.activities.length} Aktivitäten aus den letzten 35 Tagen · ${withPower} mit echten Wattdaten).`
      );
    } catch (err: any) {
      setStravaStatusMsg(err?.message || 'Strava Aktivitäten-Sync fehlgeschlagen.');
    } finally {
      setStravaSyncing(false);
    }
  };

  // Silent background refresh for WHOOP + Strava so same-day Langlauf/Zwift workouts appear immediately for the Coach
  const refreshExternalActivitiesIfStale = useCallback(
    async (force = false): Promise<RideActivity[] | null> => {
      const snap = latestStateForSyncRef.current;
      if (!snap.uid) return null;
      const now = Date.now();
      if (!force && now - lastExternalSyncMsRef.current < 90_000) {
        return mergeAllActivities(snap.activities, snap.stravaActivities, snap.whoopWorkouts);
      }
      if (externalSyncInFlightRef.current) {
        return externalSyncInFlightRef.current;
      }

      const task = (async (): Promise<RideActivity[] | null> => {
        let nextWhoop = snap.whoopWorkouts;
        let nextStrava = snap.stravaActivities;
        const jobs: Promise<void>[] = [];

        if (snap.whoopConnected || force) {
          jobs.push(
            syncWhoopLive()
              .then((res) => {
                if (res.connected || (res.history && res.history.length > 0)) {
                  applyWhoopResult(res.history ?? [], res.body, res.connected, res.workouts);
                  if (Array.isArray(res.workouts)) {
                    nextWhoop = res.workouts;
                  }
                }
              })
              .catch(() => {
                // Silent background sync failure
              })
          );
        }

        if (snap.stravaConnected || force) {
          jobs.push(
            syncStravaLive(snap.ftp)
              .then((res) => {
                if (Array.isArray(res.activities)) {
                  setStravaActivities(res.activities);
                  setStravaLiveConnected(true);
                  nextStrava = res.activities;
                }
              })
              .catch((err: any) => {
                if (err?.needsReconnect) {
                  setStravaStatusMsg(err.message);
                }
              })
          );
        }

        if (jobs.length === 0) {
          return mergeAllActivities(snap.activities, nextStrava, nextWhoop);
        }

        // Guard with 3.8s timeout so Coach prompts never stall on slow external APIs
        await Promise.race([
          Promise.allSettled(jobs),
          new Promise<void>((resolve) => window.setTimeout(resolve, 3800)),
        ]);
        lastExternalSyncMsRef.current = Date.now();
        return mergeAllActivities(latestStateForSyncRef.current.activities, nextStrava, nextWhoop);
      })();

      externalSyncInFlightRef.current = task;
      try {
        return await task;
      } finally {
        externalSyncInFlightRef.current = null;
      }
    },
    [applyWhoopResult]
  );

  // Auto-refresh WHOOP + Strava when returning to the app on smartphone/browser or opening key tabs
  useEffect(() => {
    if (!authUser) return;
    if (activeTab === 'coach' || activeTab === 'overview' || activeTab === 'analytics' || activeTab === 'plan') {
      void refreshExternalActivitiesIfStale(false);
    }
  }, [activeTab, authUser, refreshExternalActivitiesIfStale]);

  useEffect(() => {
    if (!authUser) return;
    const onForeground = () => {
      if (document.visibilityState === 'visible') {
        void refreshExternalActivitiesIfStale(false);
      }
    };
    window.addEventListener('focus', onForeground);
    document.addEventListener('visibilitychange', onForeground);
    return () => {
      window.removeEventListener('focus', onForeground);
      document.removeEventListener('visibilitychange', onForeground);
    };
  }, [authUser, refreshExternalActivitiesIfStale]);

  // Subscribe to Firebase Auth & hydrate state + cached WHOOP/Strava data from Firestore on sign-in
  useEffect(() => {
    const unsub = subscribeToAuth(async (user) => {
      setAuthUser(user);
      setAuthChecking(false);
      setAuthError(null);
      if (!user) {
        setCloudHydrated(false);
        setCloudSyncStatus('idle');
        setStravaLiveConnected(false);
        setStravaActivities([]);
        setStravaAthleteName(null);
        return;
      }
      setCloudSyncStatus('syncing');
      try {
        const [remote, cachedWhoop, stravaStatus, cachedStrava] = await Promise.all([
          loadCloudUserState(user.uid).catch((err) => {
            setAuthError(err?.message || 'Cloud-Daten konnten nicht geladen werden.');
            return null;
          }),
          loadCachedWhoopData(user.uid).catch(() => null),
          loadStravaStatus(user.uid).catch(() => null),
          loadCachedStravaActivities(user.uid).catch(() => []),
        ]);
        if (remote) {
          if (remote.profile) setProfile((prev) => ({ ...prev, ...remote.profile }));
          if (remote.seasonPlan) setSeasonPlan(remote.seasonPlan);
          if (remote.seasonEvents) setSeasonEvents(stripDemoEvents(remote.seasonEvents));
          if (remote.defaultAvailability) setDefaultAvailability(remote.defaultAvailability);
          if (remote.weekOverrides) setWeekOverrides(sanitizeCalendarWeekOverrides(remote.weekOverrides));
          if (Array.isArray(remote.pauseWeeks)) setPauseWeeks(sanitizeCalendarPauseWeeks(remote.pauseWeeks));
          if (remote.workoutVariantOverrides) setWorkoutVariantOverrides(remote.workoutVariantOverrides);
          if (remote.workoutIntensityOverrides) setWorkoutIntensityOverrides(remote.workoutIntensityOverrides);
          if (Array.isArray(remote.customRoutes)) setCustomRoutes(remote.customRoutes);
          if (Array.isArray(remote.routeAttempts)) setRouteAttempts(remote.routeAttempts);
          if (remote.routeProgress) setRouteProgress(remote.routeProgress);
          if (Array.isArray(remote.customSegments)) setCustomSegments(remote.customSegments);
          if (Array.isArray(remote.segmentAttempts)) setSegmentAttempts(remote.segmentAttempts);
          if (remote.activities) setActivities(dedupeFormBuilderActivities(stripDemoActivities(remote.activities)));
          if (remote.coachMessages) setCoachMessages(stripDemoMessages(remote.coachMessages));
          if (Array.isArray(remote.coachMemory)) setCoachMemory(remote.coachMemory);
          if (remote.weeklyFocus) setSavedWeeklyFocus(remote.weeklyFocus);
          if (remote.activityFeedback) setActivityFeedback((prev) => ({ ...prev, ...remote.activityFeedback }));
        }
        if (cachedWhoop && (cachedWhoop.connected || cachedWhoop.history.length > 0)) {
          applyWhoopResult(cachedWhoop.history, cachedWhoop.body, cachedWhoop.connected, cachedWhoop.workouts);
        }
        if (stravaStatus?.connected) {
          setStravaLiveConnected(true);
          setStravaAthleteName(stravaStatus.athleteName ?? null);
        }
        if (Array.isArray(cachedStrava) && cachedStrava.length > 0) {
          setStravaActivities(cachedStrava);
        }
        setCloudHydrated(true);
        setCloudSyncStatus('synced');
        setLastSyncedAt(new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }));
      } catch (err: any) {
        setCloudSyncStatus('error');
        setAuthError(err?.message || 'Cloud-Daten konnten nicht geladen werden.');
      }

      // Handle WHOOP & Strava OAuth callbacks + trigger automatic live WHOOP & Strava refresh on app launch
      const params = new URLSearchParams(window.location.search);
      const whoopParam = params.get('whoop');
      const stravaParam = params.get('strava');
      const oauthReason = params.get('reason');
      if (stravaParam === 'connected') {
        window.history.replaceState({}, '', window.location.pathname);
        setActiveTab('settings');
        loadStravaStatus(user.uid)
          .then((st) => {
            setStravaLiveConnected(Boolean(st?.connected ?? true));
            setStravaAthleteName(st?.athleteName ?? null);
            setStravaStatusMsg(
              `Strava erfolgreich verbunden${st?.athleteName ? ` (${st.athleteName})` : ''}! Synchronisiere jetzt deine letzten Aktivitäten...`
            );
            return syncStravaLive(latestStateForSyncRef.current.ftp).then((syncRes) => {
              setStravaActivities(syncRes.activities ?? []);
              lastExternalSyncMsRef.current = Date.now();
              const withPower = (syncRes.activities ?? []).filter((a) => a.hasRealPower).length;
              setStravaStatusMsg(
                `Strava verbunden${st?.athleteName ? ` (${st.athleteName})` : ''} — ${
                  syncRes.activities.length
                } Aktivitäten importiert (${withPower} mit echten Wattdaten).`
              );
            });
          })
          .catch(() => {
            setStravaLiveConnected(true);
            setStravaStatusMsg('Strava erfolgreich verbunden!');
          });
      } else if (stravaParam === 'error') {
        window.history.replaceState({}, '', window.location.pathname);
        setActiveTab('settings');
        setStravaStatusMsg(
          oauthReason
            ? `Strava-Anmeldung fehlgeschlagen: ${oauthReason}`
            : 'Strava-Anmeldung wurde abgebrochen oder ist fehlgeschlagen.'
        );
      }
      if (whoopParam === 'connected') {
        window.history.replaceState({}, '', window.location.pathname);
        setActiveTab('settings');
        handleSyncWhoopLive();
      } else if (whoopParam === 'error') {
        window.history.replaceState({}, '', window.location.pathname);
        setActiveTab('settings');
        setWhoopStatusMsg(
          oauthReason
            ? `WHOOP-Anmeldung fehlgeschlagen: ${oauthReason}`
            : 'WHOOP-Anmeldung wurde abgebrochen oder ist fehlgeschlagen.'
        );
      } else {
        // Silent background live sync so today's fresh WHOOP & Strava workouts load automatically on startup
        syncWhoopLive()
          .then((res) => {
            if (res.connected || (res.history && res.history.length > 0)) {
              applyWhoopResult(res.history ?? [], res.body, res.connected, res.workouts);
              lastExternalSyncMsRef.current = Date.now();
            }
          })
          .catch(() => {
            // User hasn't connected WHOOP yet — keep default metrics silently
          });

        if (stravaParam !== 'connected') {
          syncStravaLive(latestStateForSyncRef.current.ftp)
            .then((res) => {
              if (Array.isArray(res.activities)) {
                setStravaActivities(res.activities);
                setStravaLiveConnected(true);
                lastExternalSyncMsRef.current = Date.now();
              }
            })
            .catch((err: any) => {
              if (err?.needsReconnect) {
                setStravaStatusMsg(err.message);
              }
            });
        }
      }
    });
    return unsub;
  }, [applyWhoopResult]);

  // Persist custom routes, attempts, Etappen progress & optional manual Google Maps API key locally
  useEffect(() => {
    try {
      localStorage.setItem('fb_custom_routes', JSON.stringify(customRoutes));
    } catch {
      // ignore storage quota errors
    }
  }, [customRoutes]);

  useEffect(() => {
    try {
      localStorage.setItem('fb_route_attempts', JSON.stringify(routeAttempts));
    } catch {
      // ignore
    }
  }, [routeAttempts]);

  useEffect(() => {
    try {
      localStorage.setItem('fb_route_progress', JSON.stringify(routeProgress));
    } catch {
      // ignore
    }
  }, [routeProgress]);

  useEffect(() => {
    try {
      localStorage.setItem('fb_custom_segments', JSON.stringify(customSegments));
    } catch {
      // ignore
    }
  }, [customSegments]);

  useEffect(() => {
    try {
      localStorage.setItem('fb_segment_attempts', JSON.stringify(segmentAttempts));
    } catch {
      // ignore
    }
  }, [segmentAttempts]);

  useEffect(() => {
    try {
      if (integrations.googleMapsApiKey) {
        localStorage.setItem('fb_google_maps_key', JSON.stringify(integrations.googleMapsApiKey));
      }
    } catch {
      // ignore
    }
  }, [integrations.googleMapsApiKey]);

  // Debounced auto-save to Firestore when signed in
  useEffect(() => {
    if (!authUser || !cloudHydrated) return;
    const handle = window.setTimeout(async () => {
      setCloudSyncStatus('syncing');
      try {
        await saveCloudUserState(authUser.uid, {
          profile,
          seasonPlan,
          seasonEvents,
          defaultAvailability,
          weekOverrides,
          pauseWeeks,
          workoutVariantOverrides,
          workoutIntensityOverrides,
          completedWorkouts: {},
          customRoutes,
          routeAttempts,
          routeProgress,
          customSegments,
          segmentAttempts,
          activities,
          coachMessages,
          coachMemory,
          weeklyFocus: savedWeeklyFocus,
          activityFeedback,
        });
        setCloudSyncStatus('synced');
        setLastSyncedAt(new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }));
      } catch {
        setCloudSyncStatus('error');
      }
    }, 1200);
    return () => window.clearTimeout(handle);
  }, [
    authUser,
    cloudHydrated,
    profile,
    seasonPlan,
    seasonEvents,
    defaultAvailability,
    weekOverrides,
    pauseWeeks,
    workoutVariantOverrides,
    workoutIntensityOverrides,
    customRoutes,
    routeAttempts,
    routeProgress,
    customSegments,
    segmentAttempts,
    activities,
    coachMessages,
    coachMemory,
    savedWeeklyFocus,
    activityFeedback,
  ]);

  // Persist user customizations locally across sessions
  useEffect(() => {
    try {
      localStorage.setItem('fb_profile', JSON.stringify(profile));
      localStorage.setItem('fb_season_plan', JSON.stringify(seasonPlan));
      localStorage.setItem('fb_season_events', JSON.stringify(seasonEvents));
      localStorage.setItem('fb_default_avail', JSON.stringify(defaultAvailability));
      localStorage.setItem('fb_week_overrides', JSON.stringify(weekOverrides));
      localStorage.setItem('fb_pause_weeks', JSON.stringify(pauseWeeks));
      localStorage.setItem('fb_workout_variants', JSON.stringify(workoutVariantOverrides));
      localStorage.setItem('fb_workout_intensity', JSON.stringify(workoutIntensityOverrides));
      localStorage.removeItem('fb_completed_workouts');
      localStorage.setItem('fb_activities', JSON.stringify(activities));
      localStorage.setItem('fb_coach_memory', JSON.stringify(coachMemory));
      localStorage.setItem('fb_activity_feedback', JSON.stringify(activityFeedback));
      if (whoopHistory.length > 0) {
        localStorage.setItem('fb_whoop_history', JSON.stringify(whoopHistory));
      }
      if (savedWeeklyFocus) {
        localStorage.setItem('fb_weekly_focus', JSON.stringify(savedWeeklyFocus));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    profile,
    seasonPlan,
    seasonEvents,
    defaultAvailability,
    weekOverrides,
    pauseWeeks,
    workoutVariantOverrides,
    workoutIntensityOverrides,
    activities,
    coachMemory,
    savedWeeklyFocus,
    activityFeedback,
    whoopHistory,
  ]);

  // Merge FormBuilder + Strava (Zwift/Outdoor/Langlauf with real watts) + WHOOP workouts without duplicates
  const mergedActivities = useMemo<RideActivity[]>(
    () => mergeAllActivities(activities, stravaActivities, whoopWorkouts),
    [activities, stravaActivities, whoopWorkouts]
  );

  // Live PMC Form & Reverse Periodization computation
  const latestWhoop: WhoopDayMetric = useMemo(
    () =>
      whoopHistory[whoopHistory.length - 1] ?? {
        date: '–',
        recoveryPct: 0,
        hrvMs: 0,
        restingHr: profile.restingHrBaseline,
        sleepPerfPct: 0,
        strain: 0,
      },
    [whoopHistory, profile.restingHrBaseline]
  );
  const todayDate = useMemo(() => new Date(`${todayIso}T12:00:00`), [todayIso]);

  const { series: pmcSeries, summary: formSummary, timeline } = useMemo(
    () => calculatePmcAndForm(seasonPlan, seasonEvents, mergedActivities, latestWhoop, todayDate),
    [seasonPlan, seasonEvents, mergedActivities, latestWhoop, todayDate]
  );

  // Live Multi-Week Adaptive Schedule up to Next A-Highlight (enriched with Golden Star completion)
  const rawPlannedWeeks = useMemo(
    () =>
      generateMultiWeekPlan(
        seasonPlan,
        timeline,
        defaultAvailability,
        weekOverrides,
        rebalanceCurrentWeekEasy,
        pauseWeeks,
        workoutVariantOverrides,
        todayDate
      ),
    [
      seasonPlan,
      timeline,
      defaultAvailability,
      weekOverrides,
      rebalanceCurrentWeekEasy,
      pauseWeeks,
      workoutVariantOverrides,
      todayDate,
    ]
  );

  const plannedWeeks = useMemo(() => {
    const withCompletion = enrichPlannedWeeksWithCompletion(
      rawPlannedWeeks,
      mergedActivities
    );
    if (Object.keys(workoutIntensityOverrides).length === 0) return withCompletion;
    return withCompletion.map((week) => {
      const scaledWorkouts = week.workouts.map((wo) => {
        const scalePct = workoutIntensityOverrides[wo.id];
        if (!scalePct || scalePct === 100) return wo;
        const factor = scalePct / 100;
        const delta = scalePct - 100;
        const sign = delta > 0 ? `+${delta}` : `${delta}`;
        return {
          ...wo,
          subtitle: `${wo.subtitle} · Coach angepasst (${sign} %)`,
          tss: Math.max(10, Math.round(wo.tss * factor * factor)),
          intensityFactor: Number((wo.intensityFactor * factor).toFixed(2)),
          intervals: wo.intervals.map((iv) => ({
            ...iv,
            targetFtpPct: Number(Math.max(0.4, Math.min(1.5, iv.targetFtpPct * factor)).toFixed(3)),
            ...(iv.startFtpPct !== undefined
              ? { startFtpPct: Number(Math.max(0.35, Math.min(1.5, iv.startFtpPct * factor)).toFixed(3)) }
              : {}),
            ...(iv.endFtpPct !== undefined
              ? { endFtpPct: Number(Math.max(0.35, Math.min(1.5, iv.endFtpPct * factor)).toFixed(3)) }
              : {}),
          })),
        };
      });
      return {
        ...week,
        workouts: scaledWorkouts,
        totalTss: scaledWorkouts.reduce((s, w) => s + w.tss, 0),
      };
    });
  }, [rawPlannedWeeks, mergedActivities, workoutIntensityOverrides]);

  const gamificationSummary = useMemo(
    () =>
      computeGamificationSummary({
        activities: mergedActivities,
        seasonPlan: plannedWeeks,
        whoopHistory,
        profile,
      }),
    [mergedActivities, plannedWeeks, whoopHistory, profile]
  );

  const coachGamificationHint = useMemo(
    () => buildCoachGamificationHint(gamificationSummary),
    [gamificationSummary]
  );

  const aiFtpEstimate = useMemo(
    () =>
      computeAiFtpAndDailyReadiness({
        profile,
        activities: mergedActivities,
        whoopHistory,
        formSummary,
        todayIso,
      }),
    [profile, mergedActivities, whoopHistory, formSummary, todayIso]
  );

  const handleSaveMonthlyRiderSnapshot = useCallback((snapshot: RiderCardMonthlySnapshot) => {
    setProfile((prev) => ({
      ...prev,
      riderCardArchive: upsertMonthlyRiderSnapshot(prev.riderCardArchive, snapshot),
    }));
  }, []);

  // Automatically archive the monthly FIFA rider card snapshot whenever the current month's values change
  useEffect(() => {
    if (isFirebaseConfigured && authUser && !cloudHydrated) return;
    const liveCard = computeRiderCardStats({
      profile,
      formSummary,
      whoopHistory,
      activities: mergedActivities,
      gamification: gamificationSummary,
    });
    const nextSnap = buildMonthlyRiderSnapshot(profile, liveCard, todayIso);
    const existing = profile.riderCardArchive?.find((s) => s.monthKey === nextSnap.monthKey);
    const unchanged =
      existing &&
      existing.ovr === nextSnap.ovr &&
      existing.ftp === nextSnap.ftp &&
      existing.weightKg === nextSnap.weightKg &&
      existing.ftpWkg === nextSnap.ftpWkg &&
      existing.positionCode === nextSnap.positionCode &&
      existing.tierKey === nextSnap.tierKey &&
      existing.stats.FTP === nextSnap.stats.FTP &&
      existing.stats.BRG === nextSnap.stats.BRG &&
      existing.stats.EFF === nextSnap.stats.EFF &&
      existing.stats.ANA === nextSnap.stats.ANA &&
      existing.stats.SPR === nextSnap.stats.SPR &&
      existing.stats.REG === nextSnap.stats.REG;
    if (unchanged) return;
    const timer = window.setTimeout(() => {
      handleSaveMonthlyRiderSnapshot(nextSnap);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    authUser,
    cloudHydrated,
    profile,
    formSummary,
    whoopHistory,
    mergedActivities,
    gamificationSummary,
    todayIso,
    handleSaveMonthlyRiderSnapshot,
  ]);

  const currentWeekIsoKey = plannedWeeks[0]?.isoWeekKey ?? getIsoWeekKeyForDate(todayDate);
  const currentWeekAvailability = weekOverrides[currentWeekIsoKey] ?? defaultAvailability;

  // Locked Weekly Focus for the current ISO week — stays consistent even when training days shift
  const activeWeeklyFocus = useMemo<WeeklyFocusGoal>(() => {
    const currentKey = getCurrentIsoWeekKey();
    const derived = deriveDefaultWeeklyFocus(plannedWeeks[0], seasonPlan, formSummary, latestWhoop);
    if (savedWeeklyFocus && savedWeeklyFocus.weekKey === currentKey) {
      return {
        ...savedWeeklyFocus,
        keySessions: derived.keySessions,
        targetTss: plannedWeeks[0]?.totalTss ?? savedWeeklyFocus.targetTss,
      };
    }
    return derived;
  }, [savedWeeklyFocus, plannedWeeks, seasonPlan, formSummary, latestWhoop]);

  const handleAddMemoryNote = (
    text: string,
    category: CoachMemoryNote['category'],
    source: 'coach' | 'user' = 'user'
  ) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    setCoachMemory((prev) => {
      if (prev.some((n) => n.text.toLowerCase() === cleaned.toLowerCase())) return prev;
      const next: CoachMemoryNote = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: cleaned,
        category,
        createdAt: new Date().toLocaleDateString('de-CH'),
        source,
      };
      return [next, ...prev].slice(0, 30);
    });
  };

  const handleDeleteMemoryNote = (id: string) => {
    setCoachMemory((prev) => prev.filter((n) => n.id !== id));
  };

  const handleUpdateCurrentWeekDay = (day: WeekdayKey, minutes: number) => {
    setWeekOverrides((prev) => {
      const base = prev[currentWeekIsoKey] ?? defaultAvailability;
      return {
        ...prev,
        [currentWeekIsoKey]: { ...base, [day]: Math.max(0, Math.min(360, minutes)) },
      };
    });
  };

  const handleExecuteCoachActions = (actions: CoachActionPayload[]): CoachActionSummary[] => {
    const applied: CoachActionSummary[] = [];
    const validDays: WeekdayKey[] = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

    actions.forEach((act) => {
      if (act.type === 'update_week_availability' && act.changes) {
        const wIdx = typeof act.weekIndex === 'number' && act.weekIndex >= 0 ? act.weekIndex : 0;
        const targetWeekKey = plannedWeeks[wIdx]?.isoWeekKey ?? currentWeekIsoKey;
        const sanitized: Partial<WeeklyAvailability> = {};
        const dayParts: string[] = [];
        const dayOrder: Record<WeekdayKey, number> = { Mo: 0, Di: 1, Mi: 2, Do: 3, Fr: 4, Sa: 5, So: 6 };
        const todayOrder = (new Date().getDay() + 6) % 7;
        const completedDaysWeek0 = new Set(
          (plannedWeeks[0]?.workouts ?? [])
            .filter((w) => w.completed && w.scheduledDay)
            .map((w) => w.scheduledDay as WeekdayKey)
        );
        validDays.forEach((d) => {
          const val = act.changes?.[d];
          if (typeof val === 'number' && !Number.isNaN(val)) {
            // Never overwrite past days or already-completed trainings in current week (Week 0)!
            if (wIdx === 0 && (dayOrder[d] < todayOrder || completedDaysWeek0.has(d))) {
              return;
            }
            const clamped = Math.max(0, Math.min(360, Math.round(val)));
            sanitized[d] = clamped;
            dayParts.push(`${d} ${clamped === 0 ? 'Ruhe' : `${clamped}m`}`);
          }
        });
        if (dayParts.length > 0) {
          setWeekOverrides((prev) => {
            const base = prev[targetWeekKey] ?? defaultAvailability;
            return { ...prev, [targetWeekKey]: { ...base, ...sanitized } };
          });
          applied.push({
            type: 'update_week_availability',
            label: `${wIdx === 0 ? 'Diese Woche' : `Woche ${wIdx + 1}`} angepasst (${dayParts.join(', ')})`,
          });
        }
      } else if (act.type === 'update_default_availability' && act.changes) {
        const sanitized: Partial<WeeklyAvailability> = {};
        const dayParts: string[] = [];
        validDays.forEach((d) => {
          const val = act.changes?.[d];
          if (typeof val === 'number' && !Number.isNaN(val)) {
            const clamped = Math.max(0, Math.min(360, Math.round(val)));
            sanitized[d] = clamped;
            dayParts.push(`${d} ${clamped === 0 ? 'Ruhe' : `${clamped}m`}`);
          }
        });
        if (dayParts.length > 0) {
          setDefaultAvailability((prev) => ({ ...prev, ...sanitized }));
          applied.push({
            type: 'update_default_availability',
            label: `Standard-Woche aktualisiert (${dayParts.join(', ')})`,
          });
        }
      } else if (act.type === 'add_memory' && act.noteText && act.noteText.trim().length > 0) {
        handleAddMemoryNote(act.noteText, act.noteCategory ?? 'preference', 'coach');
        applied.push({
          type: 'add_memory',
          label: 'Im Coach-Gedächtnis gespeichert',
        });
      } else if (act.type === 'update_weekly_focus' && act.focusTitle) {
        setSavedWeeklyFocus({
          ...activeWeeklyFocus,
          weekKey: getCurrentIsoWeekKey(),
          title: act.focusTitle,
          objective: act.focusObjective || activeWeeklyFocus.objective,
          targetTss: typeof act.targetTss === 'number' ? act.targetTss : activeWeeklyFocus.targetTss,
          updatedAt: new Date().toLocaleDateString('de-CH'),
        });
        applied.push({
          type: 'update_weekly_focus',
          label: `Wochenfokus aktualisiert: ${act.focusTitle}`,
        });
      } else if (act.type === 'adjust_workout_intensity' && typeof act.deltaPct === 'number' && !Number.isNaN(act.deltaPct)) {
        const clampedDelta = Math.max(-30, Math.min(15, Math.round(act.deltaPct)));
        const targetDay = act.day && validDays.includes(act.day) ? act.day : todayKey;
        const week0 = plannedWeeks[0];
        const targetWo =
          week0?.workouts.find((w) => w.scheduledDay === targetDay) ??
          week0?.workouts.find((w) => !w.completed) ??
          week0?.workouts[0];
        if (targetWo) {
          const prevScale = workoutIntensityOverrides[targetWo.id] ?? 100;
          const nextScale = Math.max(70, Math.min(115, Math.round(prevScale * (1 + clampedDelta / 100))));
          setWorkoutIntensityOverrides((prev) => ({
            ...prev,
            [targetWo.id]: nextScale,
          }));
          setSelectedWorkoutId(targetWo.id);
          const sign = clampedDelta > 0 ? `+${clampedDelta}` : `${clampedDelta}`;
          applied.push({
            type: 'adjust_workout_intensity',
            label: `${targetWo.scheduledDay ?? 'Heute'}: «${targetWo.title}» angepasst (${sign} % Ziel-Watt → ${nextScale} %)`,
          });
        }
      } else if (act.type === 'set_workout_duration' && typeof act.durationMin === 'number' && !Number.isNaN(act.durationMin)) {
        const targetDay = act.day && validDays.includes(act.day) ? act.day : todayKey;
        const dayOrder: Record<WeekdayKey, number> = { Mo: 0, Di: 1, Mi: 2, Do: 3, Fr: 4, Sa: 5, So: 6 };
        const todayOrder = (new Date().getDay() + 6) % 7;
        const completedDaysWeek0 = new Set(
          (plannedWeeks[0]?.workouts ?? [])
            .filter((w) => w.completed && w.scheduledDay)
            .map((w) => w.scheduledDay as WeekdayKey)
        );
        if (dayOrder[targetDay] >= todayOrder && !completedDaysWeek0.has(targetDay)) {
          const clampedMin = Math.max(20, Math.min(240, Math.round(act.durationMin / 5) * 5));
          setWeekOverrides((prev) => {
            const base = prev[currentWeekIsoKey] ?? defaultAvailability;
            return { ...prev, [currentWeekIsoKey]: { ...base, [targetDay]: clampedMin } };
          });
          applied.push({
            type: 'set_workout_duration',
            label: `${targetDay}: Trainingsdauer auf ${clampedMin} min angepasst`,
          });
        }
      } else if (act.type === 'update_ftp') {
        const nextFtp =
          typeof act.newFtpWatts === 'number' && !Number.isNaN(act.newFtpWatts)
            ? Math.max(100, Math.min(500, Math.round(act.newFtpWatts)))
            : typeof act.deltaPct === 'number' && !Number.isNaN(act.deltaPct)
            ? Math.max(100, Math.min(500, Math.round(profile.ftp * (1 + act.deltaPct / 100))))
            : null;
        if (nextFtp && nextFtp !== profile.ftp) {
          const oldFtp = profile.ftp;
          setProfile((prev) => ({
            ...prev,
            ftp: nextFtp,
            powerBests: { ...prev.powerBests, ftp: nextFtp },
            ftpHistory: appendFtpHistory(prev, nextFtp, prev.weightKg, 'coach', todayIso),
          }));
          applied.push({
            type: 'update_ftp',
            label: `Profil-FTP angepasst: ${oldFtp} W → ${nextFtp} W`,
          });
        }
      }
    });

    return applied;
  };

  // Combine current week's rideable adaptive workouts with Free Ride, Ramp-Test & any coach-created workouts
  // (Never include imported external WHOOP/Strava activities with empty intervals as rideable ERG workouts!)
  const allAvailableWorkouts = useMemo(() => {
    const currentWeekWorkouts = (plannedWeeks[0]?.workouts ?? []).filter(
      (w) => !w.isExternalActivity && w.intervals.length > 0
    );
    const rampTest = INITIAL_WORKOUTS.find((w) => w.id === 'wo-ftp-ramp-test');
    const merged = [...currentWeekWorkouts];
    if (!merged.some((w) => w.id === FREE_RIDE_WORKOUT.id)) {
      merged.push(FREE_RIDE_WORKOUT);
    }
    if (rampTest && !merged.some((w) => w.id === rampTest.id)) {
      merged.push(rampTest);
    }
    customWorkouts.forEach((cw) => {
      if (
        !cw.isExternalActivity &&
        cw.intervals.length > 0 &&
        !merged.some((m) => m.id === cw.id) &&
        !INITIAL_WORKOUTS.some((iw) => iw.id === cw.id)
      ) {
        merged.unshift(cw);
      }
    });
    return merged.length > 0 ? merged : [FREE_RIDE_WORKOUT];
  }, [plannedWeeks, customWorkouts]);

  // Smart default workout: today's planned session -> next upcoming session this week -> Free Ride
  const { activeWorkout, isTodayRestDay } = useMemo(() => {
    const currentWeekWorkouts = (plannedWeeks[0]?.workouts ?? []).filter(
      (w) => !w.isExternalActivity && w.intervals.length > 0
    );
    const weekOrder: WeekdayKey[] = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    const todayIdx = weekOrder.indexOf(todayKey);

    const scheduledToday = currentWeekWorkouts.find(
      (w) =>
        w.scheduledIsoDate === todayIso ||
        (!w.scheduledIsoDate && (w.scheduledDay === todayKey || w.scheduledDay === 'Heute'))
    );
    const nextUpcoming =
      currentWeekWorkouts.find((w) => {
        if (!w.scheduledDay) return false;
        const idx = weekOrder.indexOf(w.scheduledDay as WeekdayKey);
        return idx > todayIdx;
      }) ?? currentWeekWorkouts[0];

    const defaultWo = scheduledToday ?? nextUpcoming ?? allAvailableWorkouts[0] ?? FREE_RIDE_WORKOUT;
    const resolved =
      (selectedWorkoutId ? allAvailableWorkouts.find((w) => w.id === selectedWorkoutId) : undefined) ??
      defaultWo;

    return {
      activeWorkout: resolved,
      isTodayRestDay: !scheduledToday,
    };
  }, [plannedWeeks, todayIso, todayKey, allAvailableWorkouts, selectedWorkoutId]);

  const handleProfileUpdate = (
    next: RiderProfile,
    ftpSource: FtpHistoryEntry['source'] = 'manual'
  ) => {
    const ftpChanged = next.ftp !== profile.ftp;
    const weightChanged = Math.abs(next.weightKg - profile.weightKg) >= 0.05;
    if (ftpChanged) {
      const wkg = (next.ftp / next.weightKg).toFixed(2);
      setFtpUpdateNotice(
        `FTP auf ${next.ftp} W (${wkg} W/kg) aktualisiert — alle geplanten Trainings & Ziel-Watt wurden automatisch angepasst.`
      );
      window.setTimeout(() => setFtpUpdateNotice(null), 5000);
    } else if (weightChanged) {
      const wkg = (next.ftp / next.weightKg).toFixed(2);
      setFtpUpdateNotice(
        `Gewicht auf ${next.weightKg.toFixed(1)} kg (${wkg} W/kg) aktualisiert — bisherige Werte bleiben erhalten, ab heute gilt das neue Gewicht.`
      );
      window.setTimeout(() => setFtpUpdateNotice(null), 5000);
    }
    setProfile((prev) => {
      const prevFtpChanged = next.ftp !== prev.ftp;
      const prevWeightChanged = Math.abs(next.weightKg - prev.weightKg) >= 0.05;
      const nextFtpHistory =
        prevFtpChanged || !prev.ftpHistory || prev.ftpHistory.length === 0
          ? appendFtpHistory(prev, next.ftp, next.weightKg, prevFtpChanged ? ftpSource : 'initial', todayIso)
          : next.ftpHistory ?? prev.ftpHistory;
      const nextWeightHistory =
        prevWeightChanged || !prev.weightHistory || prev.weightHistory.length === 0
          ? appendWeightHistory(
              prev,
              next.weightKg,
              next.ftp,
              prevWeightChanged ? 'manual' : 'initial',
              todayIso
            )
          : next.weightHistory ?? prev.weightHistory;
      return {
        ...next,
        weightKg: Number(next.weightKg.toFixed(1)),
        weightManuallySet: prevWeightChanged ? true : next.weightManuallySet ?? prev.weightManuallySet,
        powerBests: { ...next.powerBests, ftp: next.ftp },
        ftpHistory: nextFtpHistory,
        weightHistory: nextWeightHistory,
      };
    });
  };

  const handleUpdatePowerBests = (peaks: { s5?: number; m1?: number; m5?: number }) => {
    setProfile((prev) => {
      const cur = prev.powerBests ?? { s5: 0, m1: 0, m5: 0, ftp: prev.ftp };
      const s5Beat = Boolean(peaks.s5 && peaks.s5 > cur.s5);
      const m1Beat = Boolean(peaks.m1 && peaks.m1 > cur.m1);
      const m5Beat = Boolean(peaks.m5 && peaks.m5 > cur.m5);
      if (!s5Beat && !m1Beat && !m5Beat) {
        return prev;
      }
      return {
        ...prev,
        powerBests: {
          ...cur,
          s5: s5Beat ? peaks.s5! : cur.s5,
          s5WeightKg: s5Beat ? prev.weightKg : cur.s5WeightKg,
          m1: m1Beat ? peaks.m1! : cur.m1,
          m1WeightKg: m1Beat ? prev.weightKg : cur.m1WeightKg,
          m5: m5Beat ? peaks.m5! : cur.m5,
          m5WeightKg: m5Beat ? prev.weightKg : cur.m5WeightKg,
          ftp: prev.ftp,
        },
      };
    });
  };

  const handleStartWorkout = (workout: StructuredWorkout) => {
    if (!allAvailableWorkouts.some((w) => w.id === workout.id)) {
      setCustomWorkouts((prev) => [workout, ...prev.filter((w) => w.id !== workout.id)]);
    }
    setSelectedWorkoutId(workout.id);
    setActiveTab('cockpit');
  };

  const handleApplyCoachWorkout = (workout: StructuredWorkout, startImmediately?: boolean) => {
    setCustomWorkouts((prev) => [workout, ...prev.filter((w) => w.id !== workout.id)]);
    setSelectedWorkoutId(workout.id);
    if (startImmediately) {
      setActiveTab('cockpit');
    }
  };

  const handleGenerateActivityFeedback = async (activity: RideActivity) => {
    const { whoopOnRideDay, isRideFromToday } = findWhoopForActivityDate(
      whoopHistory,
      activity,
      todayIso
    );
    const feedback = await generateActivityCoachFeedback(activity, {
      profile,
      formSummary,
      whoopOnRideDay,
      isRideFromToday,
      weeklyFocus: activeWeeklyFocus,
    });
    setActivityFeedback((prev) => ({ ...prev, [activity.id]: feedback }));
  };

  const handleSaveActivity = (activity: RideActivity) => {
    const enriched: RideActivity = {
      ...activity,
      isoDate: activity.isoDate ?? getLocalIsoDate(),
    };
    const isNew = !activities.some((a) => a.id === enriched.id);

    setActivities((prev) => {
      const exists = prev.some((a) => a.id === enriched.id);
      const nextList = exists
        ? prev.map((a) => (a.id === enriched.id ? enriched : a))
        : [enriched, ...prev];
      return dedupeFormBuilderActivities(nextList);
    });

    // Automatically generate & store a concise Coach assessment for newly saved rides
    if (isNew) {
      void handleGenerateActivityFeedback(enriched);
    }

    // Detect spontaneous long/heavy ride -> offer 1-click weekly rebalance
    if (isNew && (enriched.tss >= 85 || enriched.durationMin >= 90)) {
      setRebalanceSuggestion({
        id: `reb-${Date.now()}`,
        triggerTitle: enriched.title,
        extraTss: enriched.tss,
        message: `Starke Einheit "${enriched.title}" (${enriched.tss} TSS / ${enriched.durationMin} min) erfasst! Soll ich deine nächste intensive Einheit dieser Woche in eine lockere Erholungsfahrt umwandeln?`,
        applied: false,
      });
    }
  };

  const handleDeleteActivity = (activityId: string) => {
    setActivities((prev) => prev.filter((a) => a.id !== activityId));
    setActivityFeedback((prev) => {
      if (!(activityId in prev)) return prev;
      const next = { ...prev };
      delete next[activityId];
      return next;
    });
  };

  const handleSaveActivityTrackpoints = (activityId: string, trackpoints: RecordedTrackpoint[]) => {
    if (!authUser) return;
    saveActivityTrackpoints(authUser.uid, activityId, trackpoints).catch(() => {
      // Non-critical background persistence — summary TCX fallback still works
    });
  };

  const resolveActivityTcx = async (act: RideActivity): Promise<string> => {
    if (authUser) {
      const storedPoints = await loadActivityTrackpoints(authUser.uid, act.id).catch(() => null);
      if (storedPoints && storedPoints.length > 0) {
        return buildStravaTcx(act.title, storedPoints);
      }
    }
    const allRoutes = [...SWISS_CLASSIC_ROUTES, ...customRoutes];
    const matchingRoute = allRoutes.find(
      (r) => r.name.toLowerCase() === act.title.toLowerCase()
    );
    return buildSummaryStravaTcx(act, matchingRoute?.points);
  };

  const handleSyncStrava = async (activityId: string): Promise<string> => {
    const act = activities.find((a) => a.id === activityId);
    if (!act) throw new Error('Aktivität nicht gefunden.');
    const tcxXml = await resolveActivityTcx(act);
    const res = await uploadActivityToStrava(act, tcxXml);
    setActivities((prev) =>
      prev.map((a) =>
        a.id === activityId
          ? { ...a, stravaSynced: true, stravaActivityId: res.stravaActivityId }
          : a
      )
    );
    if (res.duplicate) {
      return `"${act.title}" war bereits auf Strava vorhanden und wurde verknüpft.`;
    }
    if (res.processing) {
      return `"${act.title}" an Strava gesendet — Strava verarbeitet die Datei gerade im Hintergrund.`;
    }
    return `"${act.title}" erfolgreich auf Strava hochgeladen!`;
  };

  const handleDownloadActivityTcx = async (activityId: string): Promise<void> => {
    const act = activities.find((a) => a.id === activityId);
    if (!act) return;
    const tcxXml = await resolveActivityTcx(act);
    downloadTcxFile(`${act.isoDate || act.date}_${act.title}`, tcxXml);
  };

  const wkg = (profile.ftp / profile.weightKg).toFixed(2);

  const [passwordLinked, setPasswordLinked] = useState(false);

  useEffect(() => {
    completeGoogleRedirectIfPending();
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailLogin = async (email: string, password: string, register: boolean) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      if (register) {
        await registerWithEmailPassword(email, password);
      } else {
        await signInWithEmailPassword(email, password);
      }
    } catch (err: any) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleLinkPassword = async (password: string) => {
    try {
      await linkPasswordToCurrentUser(password);
      setPasswordLinked(true);
    } catch (err: any) {
      throw new Error(formatFirebaseAuthError(err));
    }
  };

  if (isFirebaseConfigured && authChecking) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--bg-canvas)',
          color: 'var(--text-secondary)',
          fontSize: 13.5,
        }}
      >
        Lade FormBuilder...
      </div>
    );
  }

  if (isFirebaseConfigured && !authUser) {
    return (
      <LoginScreen
        loading={signingIn}
        error={authError}
        onGoogleSignIn={handleGoogleLogin}
        onEmailSignIn={handleEmailLogin}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Desktop / iPad Landscape Sidebar */}
      <aside className="sidebar" aria-label="Hauptnavigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M5 6L11 12L5 18" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12.5 6L18.5 12L12.5 18" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-name">
              FORM<span className="brand-name-accent">BUILDER</span>
            </span>
            <span className="brand-sub">Alpine Indoor Cycling</span>
          </div>
        </div>

        {/* Always-Visible Prominent FTP & W/kg Card */}
        <button
          id="btn-sidebar-ftp-badge"
          onClick={() => setActiveTab('analytics')}
          title="Aktuelle FTP — klicken für Fitnessvergleich & Anpassung"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 12px',
            marginBottom: 14,
            borderRadius: 11,
            background: 'linear-gradient(145deg, rgba(252, 103, 25, 0.16), rgba(23, 27, 35, 0.92))',
            border: '1px solid rgba(252, 103, 25, 0.34)',
            textAlign: 'left',
          }}
        >
          <div>
            <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#ff9c63', fontWeight: 700 }}>
              Aktuelle FTP
            </div>
            <div className="mono" style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.15, marginTop: 2 }}>
              {profile.ftp} W{' '}
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>· {wkg} W/kg</span>
            </div>
          </div>
          <Flame size={18} color="#fc6719" />
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenGamificationPanel(true);
            setActiveTab('analytics');
          }}
          title={`Level ${gamificationSummary.level} · ${gamificationSummary.title} (${gamificationSummary.xp.toLocaleString('de-CH')} XP) — Details in Statistiken öffnen`}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            padding: '7px 11px',
            marginTop: -6,
            marginBottom: 12,
            borderRadius: 10,
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(251, 191, 36, 0.22)',
            cursor: 'pointer',
            color: 'var(--text-primary)',
            fontSize: 11.5,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Award size={13} color="#fbbf24" />
            <span>Lvl {gamificationSummary.level}</span>
            <span style={{ color: 'var(--text-tertiary)', fontWeight: 500 }}>· {gamificationSummary.title}</span>
          </span>
          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#fbbf24', fontWeight: 700, fontSize: 11 }}>
            {gamificationSummary.whoopShieldActive && <Shield size={11} color="#4ade80" />}
            {gamificationSummary.weekStreak}W
          </span>
        </button>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              id={`nav-${item.id}`}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="trainer-pill">
            <div className="trainer-pill-left">
              <span className={`status-dot ${trainerConnected ? 'connected' : 'sim'}`} />
              <div style={{ minWidth: 0 }}>
                <div className="trainer-pill-name">{trainerLabel}</div>
                <div className="trainer-pill-sub">
                  Form {formSummary.formScore}/100 · CTL {formSummary.ctl}
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-area">
        {/* Mobile Header (iPhone / iPad Portrait) with Subtle Level/Streak & FTP Pill */}
        <header className="mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="brand-mark" style={{ width: 28, height: 28 }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <path d="M5 6L11 12L5 18" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M12.5 6L18.5 12L12.5 18" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <span className="brand-name" style={{ fontSize: 19 }}>
              FORM<span className="brand-name-accent">BUILDER</span>
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className="btn btn-secondary btn-sm mono"
              style={{ borderColor: 'rgba(251, 191, 36, 0.28)', color: '#fde68a', padding: '4px 8px', fontSize: 11 }}
              onClick={() => {
                setOpenGamificationPanel(true);
                setActiveTab('analytics');
              }}
              aria-label="Fahrer-Level und Wochen-Streak"
            >
              <Award size={12} color="#fbbf24" />
              L{gamificationSummary.level} · {gamificationSummary.weekStreak}W
            </button>
            <button
              className="btn btn-secondary btn-sm mono"
              style={{ borderColor: 'rgba(245, 158, 11, 0.35)', color: '#fbbf24', padding: '4px 8px', fontSize: 11 }}
              onClick={() => setActiveTab('analytics')}
              aria-label="Aktuelle FTP und Fitnessvergleich"
            >
              <Flame size={12} color="#f59e0b" />
              {profile.ftp} W
            </button>
          </div>
        </header>

        <main className="page-content">
          {liveRideSummary.active && activeTab !== 'cockpit' && (
            <div
              className="notice-banner"
              style={{
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                background: 'rgba(34, 197, 94, 0.12)',
                borderColor: 'rgba(34, 197, 94, 0.35)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="status-dot" style={{ background: liveRideSummary.running ? '#22c55e' : '#f59e0b' }} />
                <strong>
                  {liveRideSummary.running ? 'Live-Ride läuft im Hintergrund:' : 'Fahrt pausiert:'}
                </strong>
                <span>{liveRideSummary.title}</span>
                <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                  {Math.floor(liveRideSummary.elapsedSec / 60)}:
                  {String(liveRideSummary.elapsedSec % 60).padStart(2, '0')} · {liveRideSummary.powerWatts} W ·{' '}
                  {liveRideSummary.distanceKm.toFixed(1)} km
                </span>
              </div>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={() => setActiveTab('cockpit')}
              >
                Zurück ins Cockpit
              </button>
            </div>
          )}

          {ftpUpdateNotice && (
            <div className="notice-banner" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <span>{ftpUpdateNotice}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => setFtpUpdateNotice(null)}>
                OK
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPage
              profile={profile}
              seasonPlan={seasonPlan}
              formSummary={formSummary}
              whoopHistory={whoopHistory}
              whoopSyncing={whoopSyncing}
              onSyncWhoop={handleSyncWhoopLive}
              workouts={allAvailableWorkouts}
              plannedWeeks={plannedWeeks}
              activities={mergedActivities}
              gamification={gamificationSummary}
              aiFtp={aiFtpEstimate}
              rebalanceSuggestion={rebalanceSuggestion}
              onAcceptRebalance={() => {
                setRebalanceCurrentWeekEasy(true);
                setRebalanceSuggestion((prev) => (prev ? { ...prev, applied: true } : null));
              }}
              onDismissRebalance={() => setRebalanceSuggestion(null)}
              onAdjustTodayWorkout={(deltaPct) => {
                handleExecuteCoachActions([
                  { type: 'adjust_workout_intensity', day: todayKey, deltaPct, reason: 'WHOOP Morgen-Briefing' },
                ]);
              }}
              onAdoptAiFtp={(nextFtp) => handleProfileUpdate({ ...profile, ftp: nextFtp }, 'coach')}
              onSaveMonthlySnapshot={handleSaveMonthlyRiderSnapshot}
              onStartWorkout={handleStartWorkout}
              onNavigate={setActiveTab}
              onOpenCoachWithPrompt={(text, autoSend) => {
                setCoachDraft({ text, autoSend });
                setActiveTab('coach');
              }}
            />
          )}

          <Suspense
            fallback={
              <section className="surface-card" style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                Ansicht wird geladen...
              </section>
            }
          >
            {(activeTab === 'cockpit' || liveRideSummary.active) && (
              <div style={{ display: activeTab === 'cockpit' ? 'contents' : 'none' }}>
                <CockpitPage
                  profile={profile}
                  latestWhoop={latestWhoop}
                  activeWorkout={activeWorkout}
                  workouts={allAvailableWorkouts}
                  isTodayRestDay={isTodayRestDay}
                  todayKey={todayKey}
                  googleMapsApiKey={integrations.googleMapsApiKey}
                  customRoutes={customRoutes}
                  routeAttempts={routeAttempts}
                  routeProgress={routeProgress}
                  customSegments={customSegments}
                  segmentAttempts={segmentAttempts}
                  selectedRouteId={selectedRouteId}
                  onSelectRouteId={setSelectedRouteId}
                  onSaveRouteAttempt={(attempt) =>
                    setRouteAttempts((prev) => [attempt, ...prev])
                  }
                  onSaveSegmentAttempt={(attempt) =>
                    setSegmentAttempts((prev) => [attempt, ...prev])
                  }
                  onSaveRouteProgress={(routeId, km) =>
                    setRouteProgress((prev) => {
                      const next = { ...prev };
                      if (km <= 0.1) delete next[routeId];
                      else next[routeId] = Number(km.toFixed(2));
                      return next;
                    })
                  }
                  onOpenRoutesPage={() => setActiveTab('routes')}
                  trainerLabel={trainerLabel}
                  trainerConnected={trainerConnected}
                  onTrainerStateChange={(label, connected) => {
                    setTrainerLabel(label);
                    setTrainerConnected(connected);
                  }}
                  onSelectWorkout={(w) => setSelectedWorkoutId(w.id)}
                  onSaveActivity={handleSaveActivity}
                  onSaveActivityTrackpoints={handleSaveActivityTrackpoints}
                  stravaLiveConnected={stravaLiveConnected}
                  onOpenSettings={() => setActiveTab('settings')}
                  onUpdateFtp={(newFtp, source) =>
                    handleProfileUpdate(
                      {
                        ...profile,
                        ftp: newFtp,
                        powerBests: { ...profile.powerBests, ftp: newFtp },
                      },
                      source ?? '20min'
                    )
                  }
                  onUpdatePowerBests={handleUpdatePowerBests}
                  onRideActiveChange={setLiveRideSummary}
                />
              </div>
            )}

            {activeTab === 'routes' && (
              <RoutesPage
                googleMapsApiKey={integrations.googleMapsApiKey}
                customRoutes={customRoutes}
                routeAttempts={routeAttempts}
                routeProgress={routeProgress}
                customSegments={customSegments}
                segmentAttempts={segmentAttempts}
                selectedRouteId={selectedRouteId}
                onAddCustomRoute={(route) => {
                  setCustomRoutes((prev) => [route, ...prev]);
                  setSelectedRouteId(route.id);
                }}
                onDeleteCustomRoute={(routeId) => {
                  setCustomRoutes((prev) => prev.filter((r) => r.id !== routeId));
                  if (selectedRouteId === routeId) setSelectedRouteId(null);
                }}
                onAddCustomSegment={(seg) =>
                  setCustomSegments((prev) => [seg, ...prev])
                }
                onDeleteCustomSegment={(segId) =>
                  setCustomSegments((prev) => prev.filter((s) => s.id !== segId))
                }
                onRideRoute={(routeId) => {
                  setSelectedRouteId(routeId);
                  setActiveTab('cockpit');
                }}
              />
            )}

            {activeTab === 'coach' && (
              <CoachPage
                profile={profile}
                seasonPlan={seasonPlan}
                events={seasonEvents}
                formSummary={formSummary}
                aiFtp={aiFtpEstimate}
                weeklyAvailability={currentWeekAvailability}
                defaultAvailability={defaultAvailability}
                plannedWeeks={plannedWeeks}
                weeklyFocus={activeWeeklyFocus}
                coachMemory={coachMemory}
                whoopHistory={whoopHistory}
                activities={mergedActivities}
                messages={coachMessages}
                gamificationHint={coachGamificationHint}
                initialDraft={coachDraft}
                onClearInitialDraft={handleClearCoachDraft}
                pendingProposals={coachProposals}
                onSetPendingProposals={setCoachProposals}
                onAddMessage={(msg) => setCoachMessages((prev) => [...prev, msg].slice(-30))}
                onResetChat={() => {
                  setCoachMessages(INITIAL_COACH_MESSAGES);
                  setCoachProposals({});
                }}
                onApplyWorkout={handleApplyCoachWorkout}
                onExecuteCoachActions={handleExecuteCoachActions}
                onUpdateCurrentWeekDay={handleUpdateCurrentWeekDay}
                onAddMemoryNote={handleAddMemoryNote}
                onDeleteMemoryNote={handleDeleteMemoryNote}
                onRefreshExternalActivities={refreshExternalActivitiesIfStale}
              />
            )}

            {activeTab === 'plan' && (
              <PlanPage
                profile={profile}
                seasonPlan={seasonPlan}
                events={seasonEvents}
                timeline={timeline}
                plannedWeeks={plannedWeeks}
                defaultAvailability={defaultAvailability}
                weekOverrides={weekOverrides}
                pauseWeeks={pauseWeeks}
                rebalanceSuggestion={rebalanceSuggestion}
                pmcSeries={pmcSeries}
                formSummary={formSummary}
                gamification={gamificationSummary}
                onUpdateSeasonPlan={setSeasonPlan}
                onUpdateDefaultAvailability={setDefaultAvailability}
                onUpdateWeekOverride={(isoWeekKey, next) =>
                  setWeekOverrides((prev) => {
                    const copy = { ...prev };
                    if (next === null) {
                      delete copy[isoWeekKey];
                    } else {
                      copy[isoWeekKey] = next;
                    }
                    return copy;
                  })
                }
                onTogglePauseWeek={(isoWeekKey) =>
                  setPauseWeeks((prev) =>
                    prev.includes(isoWeekKey) ? prev.filter((w) => w !== isoWeekKey) : [...prev, isoWeekKey]
                  )
                }
                onSelectWorkoutVariant={(workoutId, optionIndex) =>
                  setWorkoutVariantOverrides((prev) => ({
                    ...prev,
                    [workoutId]: optionIndex,
                  }))
                }
                onResetPlan={() => {
                  setSeasonPlan({
                    ...INITIAL_SEASON_PLAN,
                    planSeed: 0,
                  });
                  setSeasonEvents([]);
                  setWeekOverrides({});
                  setPauseWeeks([]);
                  setWorkoutVariantOverrides({});
                  setDefaultAvailability(DEFAULT_WEEKLY_AVAILABILITY);
                  setRebalanceCurrentWeekEasy(false);
                  setSavedWeeklyFocus(null);
                }}
                onAcceptRebalance={() => {
                  setRebalanceCurrentWeekEasy(true);
                  setRebalanceSuggestion((prev) => (prev ? { ...prev, applied: true } : null));
                }}
                onDismissRebalance={() => setRebalanceSuggestion(null)}
                onAddEvent={(evt) => setSeasonEvents((prev) => [...prev, evt])}
                onDeleteEvent={(id) => setSeasonEvents((prev) => prev.filter((e) => e.id !== id))}
                onStartWorkout={handleStartWorkout}
                onNavigate={setActiveTab}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsPage
                profile={profile}
                pmcSeries={pmcSeries}
                formSummary={formSummary}
                whoopHistory={whoopHistory}
                activities={mergedActivities}
                activityFeedback={activityFeedback}
                gamification={gamificationSummary}
                aiFtp={aiFtpEstimate}
                openGamificationOnMount={openGamificationPanel}
                onConsumedOpenGamification={() => setOpenGamificationPanel(false)}
                onGenerateActivityFeedback={handleGenerateActivityFeedback}
                onDeleteActivity={handleDeleteActivity}
                onUpdateProfile={handleProfileUpdate}
                onAdoptAiFtp={(nextFtp) => handleProfileUpdate({ ...profile, ftp: nextFtp }, 'coach')}
                onSaveMonthlySnapshot={handleSaveMonthlyRiderSnapshot}
                onAdoptTierGoal={(goalStatement, targetFtp) =>
                  setSeasonPlan((prev) => ({
                    ...prev,
                    focus: 'ftp',
                    goalStatement,
                    targetFtp,
                  }))
                }
                stravaLiveConnected={stravaLiveConnected}
                onSyncStrava={handleSyncStrava}
                onDownloadTcx={handleDownloadActivityTcx}
                onOpenSettings={() => setActiveTab('settings')}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsPage
                profile={profile}
                integrations={integrations}
                authEmail={authUser?.email ?? null}
                hasPasswordLogin={passwordLinked || hasPasswordProvider(authUser)}
                cloudSyncStatus={cloudSyncStatus}
                lastSyncedAt={lastSyncedAt}
                authError={authError}
                whoopLiveConnected={whoopLiveConnected}
                whoopSyncing={whoopSyncing}
                whoopStatusMsg={whoopStatusMsg}
                stravaLiveConnected={stravaLiveConnected}
                stravaSyncing={stravaSyncing}
                stravaAthleteName={stravaAthleteName}
                stravaStatusMsg={stravaStatusMsg}
                onGoogleSignIn={handleGoogleLogin}
                onLinkPassword={handleLinkPassword}
                onSignOut={async () => {
                  setPasswordLinked(false);
                  await signOutUser();
                }}
                onConnectWhoop={() => {
                  if (!authUser) {
                    setWhoopStatusMsg('Bitte zuerst mit Google anmelden.');
                    return;
                  }
                  startWhoopOAuth(authUser.uid);
                }}
                onSyncWhoop={handleSyncWhoopLive}
                onConnectStrava={() => {
                  if (!authUser) {
                    setStravaStatusMsg('Bitte zuerst mit Google anmelden.');
                    return;
                  }
                  startStravaOAuth(authUser.uid);
                }}
                onSyncStravaActivities={handleSyncStravaActivities}
                onUpdateProfile={handleProfileUpdate}
                onUpdateIntegrations={setIntegrations}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="bottom-nav" aria-label="Mobile Navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-btn ${activeTab === item.id ? 'active' : ''}`}
            aria-current={activeTab === item.id ? 'page' : undefined}
            aria-label={item.label}
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
