import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  Download,
  Gamepad2,
  Heart,
  MapPin,
  Maximize2,
  Mountain,
  Pause,
  Play,
  Share2,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { VIRTUAL_ROUTES } from '../data/mockData';
import { ftmsController, getBluetoothSupport } from '../services/bluetooth/ftms';
import {
  computeVirtualShiftEffectiveGrade,
  DEFAULT_VIRTUAL_GEAR,
  VIRTUAL_GEARS,
} from '../services/bluetooth/virtualShifting';
import {
  computeRidePhysiology,
  getKarvonenHrZones,
} from '../services/fitness/physiologyEngine';
import { calculateRealisticSpeedKmh } from '../services/fitness/cyclingPhysics';
import {
  buildStravaTcx,
  downloadTcxFile,
  uploadActivityToStrava,
} from '../services/strava/activityExport';
import {
  acquireWakeLock,
  isSpeechRecognitionSupported,
  playCountdownBeep,
  releaseWakeLock,
  speakCoachText,
  startVoiceListening,
  stopCoachSpeech,
  unlockCoachAudio,
} from '../services/voice/voiceService';
import type { RecordedTrackpoint } from '../services/strava/activityExport';
import type {
  HrGuardAdjustmentEvent,
  LiveTelemetry,
  RideActivity,
  RiderProfile,
  RouteAttempt,
  RouteSplit,
  StructuredWorkout,
  TrainerControlMode,
  VirtualRoute,
} from '../types/cycling';
import {
  buildPacerSplits,
  computeGhostDelta,
  formatTimeClock,
  getPrAndLastAttempts,
  interpolateSplitsDistanceKm,
} from '../services/routes/ghostEngine';
import { getEndlessRoutePosition } from '../services/routes/routeMath';
import {
  GoogleRouteStage,
  type HudWorkoutProgress,
  type LiveSegmentHudState,
  type MapVisualMode,
  type WorkoutCompleteOverlayState,
} from './GoogleRouteStage';
import {
  askLiveRideGemini,
  generateLiveRideCoachCue,
  generateWorkoutCompleteSummary,
  type LiveCoachEventType,
  type LiveRideCoachSnapshot,
} from '../services/coach/liveRideCoach';
import { computeRideFuelingAdvice, RPE_OPTIONS } from '../services/coach/coachInsights';
import {
  getLiveSegmentMatch,
  getRouteSegments,
  getSegmentPrAttempt,
} from '../services/routes/segmentEngine';
import type { RouteSegment, SegmentAttempt, WhoopDayMetric } from '../types/cycling';
import { WorkoutBars } from './WorkoutBars';

export interface LiveRideSummary {
  active: boolean;
  running: boolean;
  elapsedSec: number;
  powerWatts: number;
  distanceKm: number;
  title: string;
}

interface RideAutosaveSnapshot {
  savedAt: number;
  mode: TrainerControlMode;
  workoutId: string;
  routeId: string;
  title: string;
  elapsedSec: number;
  distanceKm: number;
  elevationGainM: number;
  powerSum: number;
  hrSum: number;
  sampleCount: number;
  maxPower: number;
  maxHr: number;
  trackpoints: RecordedTrackpoint[];
}

const RIDE_AUTOSAVE_KEY = 'fb_ride_autosave_v1';

function loadRideAutosave(): RideAutosaveSnapshot | null {
  try {
    const raw = localStorage.getItem(RIDE_AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RideAutosaveSnapshot;
    const ageMs = Date.now() - (parsed.savedAt || 0);
    if (!parsed.elapsedSec || parsed.elapsedSec < 30 || ageMs > 12 * 3600 * 1000) {
      localStorage.removeItem(RIDE_AUTOSAVE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface CockpitPageProps {
  profile: RiderProfile;
  latestWhoop?: WhoopDayMetric;
  activeWorkout: StructuredWorkout;
  workouts: StructuredWorkout[];
  isTodayRestDay?: boolean;
  todayKey?: string;
  googleMapsApiKey: string;
  customRoutes: VirtualRoute[];
  routeAttempts: RouteAttempt[];
  routeProgress: Record<string, number>;
  customSegments: RouteSegment[];
  segmentAttempts: SegmentAttempt[];
  selectedRouteId: string | null;
  onSelectRouteId: (routeId: string | null) => void;
  onSaveRouteAttempt: (attempt: RouteAttempt) => void;
  onSaveSegmentAttempt: (attempt: SegmentAttempt) => void;
  onSaveRouteProgress: (routeId: string, km: number) => void;
  onOpenRoutesPage?: () => void;
  trainerLabel: string;
  trainerConnected: boolean;
  onTrainerStateChange: (label: string, connected: boolean) => void;
  onSelectWorkout: (workout: StructuredWorkout) => void;
  onSaveActivity: (activity: RideActivity) => void;
  onSaveActivityTrackpoints?: (activityId: string, trackpoints: RecordedTrackpoint[]) => void;
  stravaLiveConnected?: boolean;
  onOpenSettings?: () => void;
  onUpdateFtp?: (newFtp: number, source?: 'ramp' | '20min') => void;
  onUpdatePowerBests?: (peaks: { s5?: number; m1?: number; m5?: number }) => void;
  onRideActiveChange?: (summary: LiveRideSummary) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CockpitPage: React.FC<CockpitPageProps> = ({
  profile,
  latestWhoop,
  activeWorkout,
  workouts,
  isTodayRestDay = false,
  todayKey,
  googleMapsApiKey,
  customRoutes,
  routeAttempts,
  routeProgress,
  customSegments,
  segmentAttempts,
  selectedRouteId,
  onSelectRouteId,
  onSaveRouteAttempt,
  onSaveSegmentAttempt,
  onSaveRouteProgress,
  onOpenRoutesPage,
  trainerLabel,
  trainerConnected,
  onTrainerStateChange,
  onSelectWorkout,
  onSaveActivity,
  onSaveActivityTrackpoints,
  stravaLiveConnected = false,
  onOpenSettings,
  onUpdateFtp,
  onUpdatePowerBests,
  onRideActiveChange,
}) => {
  const btSupport = useMemo(() => getBluetoothSupport(), []);
  const [mode, setMode] = useState<TrainerControlMode>(() =>
    activeWorkout.id === 'wo-free-ride-z2' ? 'sim' : 'erg'
  );
  const [mapViewMode, setMapViewMode] = useState<MapVisualMode>('satellite');
  const [pacerWkg, setPacerWkg] = useState<number | null>(null);
  const [coachBannerText, setCoachBannerText] = useState<string | null>(null);
  const [snappedRouteMap, setSnappedRouteMap] = useState<Record<string, VirtualRoute>>({});
  const routes = useMemo(() => [...customRoutes, ...VIRTUAL_ROUTES], [customRoutes]);

  const autoRouteId = useMemo(() => {
    if (activeWorkout.category === 'Recovery' || activeWorkout.category === 'Endurance') {
      return 'route-zuerichsee';
    }
    if (activeWorkout.category === 'VO2 Max') {
      return 'route-furka';
    }
    return 'route-gotthard';
  }, [activeWorkout.category]);

  const baseSelectedRoute = useMemo(() => {
    const targetId = selectedRouteId ?? autoRouteId;
    return routes.find((r) => r.id === targetId) ?? routes[0];
  }, [routes, selectedRouteId, autoRouteId]);

  const selectedRoute = snappedRouteMap[baseSelectedRoute.id] ?? baseSelectedRoute;

  const { pr: routePrAttempt, last: routeLastAttempt } = useMemo(
    () => getPrAndLastAttempts(routeAttempts, selectedRoute.id),
    [routeAttempts, selectedRoute.id]
  );

  const pacerData = useMemo(
    () =>
      pacerWkg
        ? buildPacerSplits(selectedRoute, pacerWkg, profile.weightKg, profile.heightCm)
        : null,
    [pacerWkg, selectedRoute, profile.weightKg, profile.heightCm]
  );

  const isFreeRide = activeWorkout.id === 'wo-free-ride-z2';
  const hasStructuredWorkout = mode === 'erg' && !isFreeRide;

  // Auto-switch SIM for Freies Fahren and ERG for structured workouts
  useEffect(() => {
    setMode(activeWorkout.id === 'wo-free-ride-z2' ? 'sim' : 'erg');
  }, [activeWorkout.id]);
  const [kmStats, setKmStats] = useState<Record<number, { avgPower: number; avgHr: number }>>({});
  const kmAccumRef = useRef<{ km: number; powerSum: number; hrSum: number; count: number }>({
    km: 1,
    powerSum: 0,
    hrSum: 0,
    count: 0,
  });

  const savedEtappeKm = routeProgress[selectedRoute.id] ?? 0;
  const routeSplitsRef = useRef<RouteSplit[]>([{ distKm: 0, sec: 0 }]);
  const completedAttemptRef = useRef(false);
  const resumedFromKmRef = useRef(0);
  const announcedMilestonesRef = useRef<Set<string>>(new Set());

  const [kinoHud, setKinoHud] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [audioCoachEnabled, setAudioCoachEnabled] = useState(true);
  const [autoPauseEnabled, setAutoPauseEnabled] = useState(true);
  const autoPausedRef = useRef(false);
  const [coachVoiceListening, setCoachVoiceListening] = useState(false);
  const [coachVoiceThinking, setCoachVoiceThinking] = useState(false);
  const stopHudVoiceRef = useRef<(() => void) | null>(null);
  const [workoutCompleteOverlay, setWorkoutCompleteOverlay] = useState<WorkoutCompleteOverlayState | null>(null);
  const workoutCompletedShownRef = useRef(false);
  const completedWorkoutSnapshotRef = useRef<{
    id: string;
    title: string;
    intervalsLength: number;
    starsEarned: number;
    isRampTest: boolean;
  } | null>(null);
  const [intervalStars, setIntervalStars] = useState<Record<number, number>>({});
  const [activeIntervalAccuracyPct, setActiveIntervalAccuracyPct] = useState<number>(100);
  const [starBanner, setStarBanner] = useState<{ title: string; stars: number; accuracyPct: number } | null>(null);
  const intervalAccuracyRef = useRef<{ idx: number; hitSec: number; totalSec: number }>({
    idx: -1,
    hitSec: 0,
    totalSec: 0,
  });
  const lastCoachIntervalRef = useRef<number>(-1);
  const lastHalfwayIntervalRef = useRef<number>(-1);
  const lastOneMinIntervalRef = useRef<number>(-1);
  const lastTelemetryCueSecRef = useRef<number>(0);
  const zeroPowerSecRef = useRef(0);
  const [recoverableRide, setRecoverableRide] = useState<RideAutosaveSnapshot | null>(() => loadRideAutosave());
  const [isRunning, setIsRunning] = useState(false);
  const [waitingForPedal, setWaitingForPedal] = useState(false);
  const waitingForPedalRef = useRef(false);
  const [isSimulator, setIsSimulator] = useState(false);
  const [hrSensorName, setHrSensorName] = useState<string | null>(null);
  const [zwiftCtrlName, setZwiftCtrlName] = useState<string | null>(null);
  const [ergBiasPct, setErgBiasPct] = useState(100);
  const [hrGuardAuto, setHrGuardAuto] = useState(true);
  const [virtualGear, setVirtualGear] = useState<number>(DEFAULT_VIRTUAL_GEAR);
  const trainerDifficultyPct = 75;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [stravaUploading, setStravaUploading] = useState(false);
  const [lastSavedRide, setLastSavedRide] = useState<{
    activity: RideActivity;
    tcx: string;
    detectedNewFtp: number | null;
    detectionSource?: string;
    ftpAccepted?: boolean;
  } | null>(null);

  const karvonenZones = useMemo(
    () => getKarvonenHrZones(profile.maxHr, profile.restingHrBaseline),
    [profile.maxHr, profile.restingHrBaseline]
  );
  const z2HrCeiling = karvonenZones[1]?.maxBpm ?? 148;
  const highHrSecondsRef = useRef(0);
  const lowHrSecondsRef = useRef(0);
  const recentHr30Ref = useRef<number[]>([]);
  const lastHardIntervalEndSecRef = useRef<number>(-999);
  const hrGuardEventsRef = useRef<HrGuardAdjustmentEvent[]>([]);
  const ergBiasMinPctRef = useRef<number>(100);
  const [hrGuardDownCount, setHrGuardDownCount] = useState(0);
  const [hr30sAvg, setHr30sAvg] = useState<number>(profile.restingHrBaseline + 38);

  const [telemetry, setTelemetry] = useState<LiveTelemetry>({
    powerWatts: 0,
    cadenceRpm: 0,
    speedKmh: 0,
    heartRateBpm: profile.restingHrBaseline + 38,
    distanceKm: 0,
    elevationGainM: 0,
    elapsedSec: 0,
    targetPowerWatts: Math.round(profile.ftp * (activeWorkout.intervals[0]?.targetFtpPct ?? 0.6)),
    currentGradePct: selectedRoute.points[0]?.gradePct ?? 5.0,
  });

  const trackpointsRef = useRef<RecordedTrackpoint[]>([]);
  const powerSumRef = useRef(0);
  const hrSumRef = useRef(0);
  const maxPowerRef = useRef(0);
  const maxHrRef = useRef(0);
  const recentPower30Ref = useRef<number[]>([]);
  const rolling30Pow4SumRef = useRef(0);
  const rolling30CountRef = useRef(0);
  const sampleCountRef = useRef(0);

  // Custom routes are persisted & synced via App.tsx (localStorage + Firestore)

  const handleShiftGear = useCallback((delta: 1 | -1) => {
    setVirtualGear((g) => Math.max(1, Math.min(VIRTUAL_GEARS.length, g + delta)));
  }, []);

  // Keyboard shortcuts for virtual shifting in SIM mode (ArrowUp / ArrowDown)
  useEffect(() => {
    if (mode !== 'sim') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowUp' || e.key === '+') {
        e.preventDefault();
        handleShiftGear(1);
      } else if (e.key === 'ArrowDown' || e.key === '-') {
        e.preventDefault();
        handleShiftGear(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, handleShiftGear]);

  // Resolve current & next interval from elapsedSec
  const workoutIntervals = activeWorkout.intervals;
  const elapsedSec = telemetry.elapsedSec;
  const { currentIntervalIndex, currentInterval, nextInterval, intervalRemainingSec, workoutRemainingSec } = useMemo(() => {
    const totalSec = workoutIntervals.reduce((s, iv) => s + iv.durationSec, 0);
    let acc = 0;
    for (let i = 0; i < workoutIntervals.length; i++) {
      const iv = workoutIntervals[i];
      if (elapsedSec < acc + iv.durationSec) {
        return {
          currentIntervalIndex: i,
          currentInterval: iv,
          nextInterval: workoutIntervals[i + 1] ?? null,
          intervalRemainingSec: acc + iv.durationSec - elapsedSec,
          workoutRemainingSec: Math.max(0, totalSec - elapsedSec),
        };
      }
      acc += iv.durationSec;
    }
    const last = workoutIntervals[workoutIntervals.length - 1];
    return {
      currentIntervalIndex: workoutIntervals.length - 1,
      currentInterval: last,
      nextInterval: null,
      intervalRemainingSec: 0,
      workoutRemainingSec: 0,
    };
  }, [workoutIntervals, elapsedSec]);

  const plannedTargetWatts = useMemo(() => {
    if (!currentInterval) return Math.round(profile.ftp * 0.6);
    const hasRamp =
      currentInterval.startFtpPct !== undefined &&
      currentInterval.endFtpPct !== undefined;
    let liveFtpPct = currentInterval.targetFtpPct;
    if (hasRamp) {
      const progress = Math.min(
        1,
        Math.max(
          0,
          (currentInterval.durationSec - intervalRemainingSec) /
            Math.max(1, currentInterval.durationSec)
        )
      );
      liveFtpPct =
        currentInterval.startFtpPct! +
        (currentInterval.endFtpPct! - currentInterval.startFtpPct!) * progress;
    }
    return Math.round(profile.ftp * liveFtpPct);
  }, [currentInterval, intervalRemainingSec, profile.ftp]);

  const targetWatts = useMemo(
    () => Math.round(plannedTargetWatts * (ergBiasPct / 100)),
    [plannedTargetWatts, ergBiasPct]
  );

  const effectiveGradePct = useMemo(
    () =>
      computeVirtualShiftEffectiveGrade(
        telemetry.currentGradePct,
        trainerDifficultyPct,
        virtualGear
      ),
    [telemetry.currentGradePct, trainerDifficultyPct, virtualGear]
  );

  // Push ERG target power (structured workouts only) or free/SIM road grade to real FTMS smart trainer
  useEffect(() => {
    if (!trainerConnected || isSimulator || !isRunning) return;
    if (hasStructuredWorkout) {
      ftmsController.setTargetPower(targetWatts);
    } else {
      ftmsController.setSimulationGrade(effectiveGradePct);
    }
  }, [trainerConnected, isSimulator, isRunning, hasStructuredWorkout, targetWatts, effectiveGradePct]);

  // 1-second ride timer & realistic simulator physics
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setTelemetry((prev) => {
        const nextElapsed = prev.elapsedSec + 1;
        let power = prev.powerWatts;
        let cadence = prev.cadenceRpm;
        let hr = prev.heartRateBpm;
        let grade = prev.currentGradePct;

        const endlessNow = getEndlessRoutePosition(selectedRoute.points, prev.distanceKm);
        const currentAltitudeM = endlessNow.point.eleM;
        grade = endlessNow.point.gradePct;

        if (isSimulator) {
          const gearFactor = 0.8 + (virtualGear / VIRTUAL_GEARS.length) * 0.45;
          const desiredPower =
            mode === 'erg'
              ? targetWatts
              : Math.round(profile.ftp * (0.64 + Math.max(0, grade) * 0.025) * gearFactor);
          const jitter = Math.round((Math.random() - 0.5) * 8);
          power = Math.max(60, Math.round(prev.powerWatts * 0.65 + (desiredPower + jitter) * 0.35));
          cadence = Math.round(
            (mode === 'erg'
              ? currentInterval?.cadenceTarget ?? 90
              : Math.max(64, Math.min(102, 96 - grade * 1.4 - (virtualGear - 12) * 1.1))) +
              (Math.random() - 0.5) * 4
          );
          const targetHr = Math.min(
            profile.maxHr - 4,
            Math.round(profile.restingHrBaseline + 55 + (power / profile.ftp) * 78)
          );
          hr = Math.round(prev.heartRateBpm * 0.92 + targetHr * 0.08);
        }

        // Realistic road-cycling physics (Martin et al. / Zwift-equivalent model) — ALWAYS follows real route gradient!
        const targetSpeedKmh = calculateRealisticSpeedKmh({
          powerWatts: power,
          gradePct: grade,
          riderWeightKg: profile.weightKg,
          riderHeightCm: profile.heightCm,
          altitudeM: currentAltitudeM,
        });
        // Smooth speed with light bike/rider inertia (EMA) so brief power or grade jitter feels natural
        const rawSmoothedSpeed =
          prev.elapsedSec === 0 && prev.speedKmh === 0
            ? targetSpeedKmh
            : prev.speedKmh * 0.65 + targetSpeedKmh * 0.35;
        const speedKmh =
          targetSpeedKmh === 0 && rawSmoothedSpeed < 0.8
            ? 0
            : Number(rawSmoothedSpeed.toFixed(1));
        const deltaKm = speedKmh / 3600;
        const nextDistKm = Number((prev.distanceKm + deltaKm).toFixed(3));
        const deltaEleM = grade > 0 ? deltaKm * 1000 * (grade / 100) : 0;

        // Record trackpoint for Strava TCX export
        const rp = getEndlessRoutePosition(selectedRoute.points, nextDistKm).point;
        trackpointsRef.current.push({
          timestampIso: new Date().toISOString(),
          powerWatts: power,
          cadenceRpm: cadence,
          heartRateBpm: hr,
          distanceM: nextDistKm * 1000,
          altitudeM: rp?.eleM ?? 500 + prev.elevationGainM,
          lat: rp?.lat,
          lng: rp?.lng,
        });
        powerSumRef.current += power;
        hrSumRef.current += hr;
        sampleCountRef.current += 1;
        if (power > maxPowerRef.current) maxPowerRef.current = power;
        if (hr > maxHrRef.current) maxHrRef.current = hr;

        recentPower30Ref.current.push(power);
        if (recentPower30Ref.current.length > 30) {
          recentPower30Ref.current.shift();
        }
        recentHr30Ref.current.push(hr);
        if (recentHr30Ref.current.length > 30) {
          recentHr30Ref.current.shift();
        }
        setHr30sAvg(
          Math.round(
            recentHr30Ref.current.reduce((s, v) => s + v, 0) /
              Math.max(1, recentHr30Ref.current.length)
          )
        );
        const avg30 =
          recentPower30Ref.current.reduce((s, v) => s + v, 0) /
          Math.max(1, recentPower30Ref.current.length);
        rolling30Pow4SumRef.current += Math.pow(avg30, 4);
        rolling30CountRef.current += 1;

        return {
          powerWatts: power,
          cadenceRpm: cadence,
          speedKmh,
          heartRateBpm: hr,
          distanceKm: nextDistKm,
          elevationGainM: Number((prev.elevationGainM + deltaEleM).toFixed(1)),
          elapsedSec: nextElapsed,
          targetPowerWatts: targetWatts,
          currentGradePct: grade,
        };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isRunning, isSimulator, mode, targetWatts, currentInterval, profile, selectedRoute.points, virtualGear]);

  const handleConnectTrainer = async () => {
    setStatusMessage(null);
    try {
      const { name, protocol } = await ftmsController.connectTrainer(
        (sample) => {
          const isPedaling = (sample.powerWatts ?? 0) >= 15 || (sample.cadenceRpm ?? 0) >= 15;
          if (waitingForPedalRef.current && isPedaling) {
            waitingForPedalRef.current = false;
            setWaitingForPedal(false);
            autoPausedRef.current = false;
            zeroPowerSecRef.current = 0;
            setIsRunning(true);
            setStatusMessage('Tritt erkannt — Zeit läuft!');
          } else if (autoPausedRef.current && (sample.powerWatts ?? 0) >= 20) {
            autoPausedRef.current = false;
            zeroPowerSecRef.current = 0;
            setIsRunning(true);
            setStatusMessage('Auto-Pause beendet — Fahrt läuft weiter.');
          }
          // Intentionally ignore raw trainer flywheel speed (sample.speedKmh):
          // road speed is computed exclusively via calculateRealisticSpeedKmh from power & route grade.
          setTelemetry((prev) => ({
            ...prev,
            powerWatts: sample.powerWatts ?? prev.powerWatts,
            cadenceRpm: sample.cadenceRpm ?? prev.cadenceRpm,
            heartRateBpm: sample.heartRateBpm ?? prev.heartRateBpm,
          }));
        },
        () => {
          onTrainerStateChange('Getrennt', false);
          setStatusMessage('Bluetooth-Verbindung zur Rolle wurde getrennt.');
        },
        (reconnectMsg) => {
          if (reconnectMsg) {
            setStatusMessage(reconnectMsg);
          } else {
            setStatusMessage('Bluetooth-Verbindung zur Rolle automatisch wiederhergestellt.');
          }
        }
      );
      setIsSimulator(false);
      onTrainerStateChange(name, true);
      const protoLabel =
        protocol === 'tacx-fec'
          ? 'Tacx FE-C (ERG & SIM)'
          : protocol === 'ftms'
          ? 'FTMS (ERG & SIM)'
          : 'Powermeter (nur Lesen)';
      setStatusMessage(`Verbunden mit ${name} via ${protoLabel}.`);
    } catch (err: any) {
      const detail = err?.name && err?.message ? `${err.name}: ${err.message}` : err?.message || 'Bluetooth-Kopplung abgebrochen.';
      setStatusMessage(`Bluetooth-Fehler — ${detail}`);
    }
  };

  // Report live ride state to App so tab switches never unmount an active ride
  useEffect(() => {
    onRideActiveChange?.({
      active: isRunning || telemetry.elapsedSec > 0,
      running: isRunning,
      elapsedSec: telemetry.elapsedSec,
      powerWatts: telemetry.powerWatts,
      distanceKm: telemetry.distanceKm,
      title: mode === 'erg' ? activeWorkout.title : selectedRoute.name,
    });
  }, [
    onRideActiveChange,
    isRunning,
    telemetry.elapsedSec,
    telemetry.powerWatts,
    telemetry.distanceKm,
    mode,
    activeWorkout.title,
    selectedRoute.name,
  ]);

  // Warn before closing or reloading the browser tab during an active ride
  useEffect(() => {
    if (!isRunning && telemetry.elapsedSec === 0) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isRunning, telemetry.elapsedSec]);

  // Auto-save ride snapshot every 30s for crash/reload recovery
  useEffect(() => {
    if (telemetry.elapsedSec < 30 || telemetry.elapsedSec % 30 !== 0) return;
    try {
      const snapshot: RideAutosaveSnapshot = {
        savedAt: Date.now(),
        mode,
        workoutId: activeWorkout.id,
        routeId: selectedRoute.id,
        title: mode === 'erg' ? activeWorkout.title : selectedRoute.name,
        elapsedSec: telemetry.elapsedSec,
        distanceKm: telemetry.distanceKm,
        elevationGainM: telemetry.elevationGainM,
        powerSum: powerSumRef.current,
        hrSum: hrSumRef.current,
        sampleCount: sampleCountRef.current,
        maxPower: maxPowerRef.current,
        maxHr: maxHrRef.current,
        trackpoints: trackpointsRef.current.slice(-3600),
      };
      localStorage.setItem(RIDE_AUTOSAVE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  }, [telemetry.elapsedSec, telemetry.distanceKm, telemetry.elevationGainM, mode, activeWorkout.id, activeWorkout.title, selectedRoute.id, selectedRoute.name]);

  // Auto-pause after 5s of 0 W when riding on a real Bluetooth trainer
  useEffect(() => {
    if (!isRunning || !autoPauseEnabled || !trainerConnected || isSimulator) {
      zeroPowerSecRef.current = 0;
      return;
    }
    if (telemetry.powerWatts < 10 && telemetry.elapsedSec > 10) {
      zeroPowerSecRef.current += 1;
      if (zeroPowerSecRef.current >= 5) {
        zeroPowerSecRef.current = 0;
        autoPausedRef.current = true;
        setIsRunning(false);
        setStatusMessage('Auto-Pause aktiv (0 W erkannt) — tritt einfach wieder an, um fortzusetzen.');
      }
    } else {
      zeroPowerSecRef.current = 0;
    }
  }, [telemetry.elapsedSec, telemetry.powerWatts, isRunning, autoPauseEnabled, trainerConnected, isSimulator]);

  // Show a Coach text toast (always visible!) and speak aloud ONLY when audioCoachEnabled is true
  const triggerCoachMilestone = useCallback(
    (text: string) => {
      setCoachBannerText(text);
      if (audioCoachEnabled) {
        speakCoachText(text);
      }
      window.setTimeout(() => {
        setCoachBannerText((prev) => (prev === text ? null : prev));
      }, 9000);
    },
    [audioCoachEnabled]
  );

  // Record 0.5 km splits, fire mountain/PR Coach milestones, and auto-save Pass/Lap Best Time
  useEffect(() => {
    if (!isRunning || telemetry.elapsedSec <= 0) return;

    const totalLen = selectedRoute.distanceKm;
    const dist = telemetry.distanceKm;
    const currentKmBucket = Math.max(1, Math.floor(dist) + 1);

    // 0. Accumulate live Watt & HR per kilometer and record completed KM splits
    const acc = kmAccumRef.current;
    if (currentKmBucket > acc.km) {
      if (acc.count > 0) {
        const finishedKm = acc.km;
        const avgP = Math.round(acc.powerSum / acc.count);
        const avgH = Math.round(acc.hrSum / acc.count);
        setKmStats((prev) => ({ ...prev, [finishedKm]: { avgPower: avgP, avgHr: avgH } }));
      }
      kmAccumRef.current = {
        km: currentKmBucket,
        powerSum: telemetry.powerWatts,
        hrSum: telemetry.heartRateBpm,
        count: 1,
      };
    } else {
      acc.powerSum += telemetry.powerWatts;
      acc.hrSum += telemetry.heartRateBpm;
      acc.count += 1;
    }

    // 1. Record split every 0.5 km for accurate Ghost replay
    const lastSplit = routeSplitsRef.current[routeSplitsRef.current.length - 1];
    if (dist <= totalLen + 0.1 && dist - (lastSplit?.distKm ?? 0) >= 0.5) {
      routeSplitsRef.current.push({
        distKm: Number(Math.min(totalLen, dist).toFixed(2)),
        sec: telemetry.elapsedSec,
      });
    }

    // 2. Mountain / Summit countdown Coach milestones (5 km, 3 km, 1 km remaining)
    const remainingKm = totalLen - dist;
    if (remainingKm > 0) {
      for (const mk of [5, 3, 1]) {
        const key = `${selectedRoute.id}-rem-${mk}`;
        if (totalLen > mk + 0.5 && remainingKm <= mk && !announcedMilestonesRef.current.has(key)) {
          announcedMilestonesRef.current.add(key);
          let prNote = '';
          if (routePrAttempt && resumedFromKmRef.current === 0) {
            const prDist = interpolateSplitsDistanceKm(
              routePrAttempt.splits,
              routePrAttempt.distanceKm,
              routePrAttempt.durationSec,
              telemetry.elapsedSec
            );
            const delta = computeGhostDelta(dist, prDist, telemetry.speedKmh);
            prNote = delta.ahead
              ? ` — du liegst ${Math.abs(delta.secDiff)} Sekunden vor deiner Bestzeit!`
              : ` — noch ${Math.abs(delta.secDiff)} Sekunden bis zur Bestzeit, bleib dran!`;
          }
          triggerCoachMilestone(
            `Noch ${mk} Kilometer bis zum Ziel auf ${selectedRoute.name}${prNote}`
          );
        }
      }
    }

    // 3. Summit / Lap completion -> automatically save Pass/Lap RouteAttempt with Watt, Puls, Gewicht & VAM!
    if (dist >= totalLen && !completedAttemptRef.current && resumedFromKmRef.current === 0 && telemetry.elapsedSec >= 60) {
      completedAttemptRef.current = true;
      const count = Math.max(1, sampleCountRef.current);
      const avgPower = Math.round(powerSumRef.current / count);
      const avgHr = Math.round(hrSumRef.current / count);
      const wkg = Number((avgPower / Math.max(40, profile.weightKg)).toFixed(2));
      const vam = Math.round((selectedRoute.elevationGainM / Math.max(1, telemetry.elapsedSec)) * 3600);
      const finalSplits: RouteSplit[] = [
        ...routeSplitsRef.current,
        { distKm: totalLen, sec: telemetry.elapsedSec },
      ];

      const attempt: RouteAttempt = {
        id: `att-${Date.now()}`,
        routeId: selectedRoute.id,
        routeName: selectedRoute.name,
        date: new Date().toLocaleDateString('de-CH'),
        isoDate: (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        })(),
        durationSec: telemetry.elapsedSec,
        distanceKm: totalLen,
        elevationGainM: selectedRoute.elevationGainM,
        avgPower,
        wkg,
        avgHr,
        weightKg: profile.weightKg,
        vam,
        splits: finalSplits,
      };
      onSaveRouteAttempt(attempt);
      onSaveRouteProgress(selectedRoute.id, 0);

      const isNewPr = !routePrAttempt || telemetry.elapsedSec < routePrAttempt.durationSec;
      const clockStr = formatTimeClock(telemetry.elapsedSec);
      triggerCoachMilestone(
        isNewPr
          ? `🏆 Ziel erreicht auf ${selectedRoute.name} in ${clockStr} — neuer persönlicher Rekord! (${avgPower} W · ${wkg} W/kg · VAM ${vam})`
          : `Ziel erreicht auf ${selectedRoute.name} in ${clockStr}! (${avgPower} W · ${wkg} W/kg · Ø ${avgHr} bpm)`
      );
    }
  }, [
    isRunning,
    telemetry.elapsedSec,
    telemetry.distanceKm,
    telemetry.speedKmh,
    selectedRoute,
    routePrAttempt,
    profile.weightKg,
    onSaveRouteAttempt,
    onSaveRouteProgress,
    triggerCoachMilestone,
  ]);

  // Automatic & Manual Climb Segments (ClimbPro x Strava Live Segments)
  const routeSegments = useMemo(
    () => getRouteSegments(selectedRoute, customSegments),
    [selectedRoute, customSegments]
  );

  const segTrackerRef = useRef<{
    segmentId: string;
    startSec: number;
    powerSum: number;
    hrSum: number;
    samples: number;
    announcedUpcomingId: string | null;
    completedIds: Set<string>;
  }>({
    segmentId: '',
    startSec: 0,
    powerSum: 0,
    hrSum: 0,
    samples: 0,
    announcedUpcomingId: null,
    completedIds: new Set<string>(),
  });
  const [finishedSegmentBanner, setFinishedSegmentBanner] = useState<LiveSegmentHudState | null>(null);
  const finishedSegTimerRef = useRef<number | null>(null);

  // Reset segment completion tracker when route changes or ride resets
  useEffect(() => {
    if (telemetry.elapsedSec === 0) {
      segTrackerRef.current = {
        segmentId: '',
        startSec: 0,
        powerSum: 0,
        hrSum: 0,
        samples: 0,
        announcedUpcomingId: null,
        completedIds: new Set<string>(),
      };
      setFinishedSegmentBanner(null);
    }
  }, [selectedRoute.id, telemetry.elapsedSec]);

  // Live Climb Segment Detection & Summit PR Recording
  const liveSegmentHud: LiveSegmentHudState | null = useMemo(() => {
    if (finishedSegmentBanner) return finishedSegmentBanner;
    if (routeSegments.length === 0) return null;

    const endless = getEndlessRoutePosition(selectedRoute.points, telemetry.distanceKm);
    const match = getLiveSegmentMatch(routeSegments, endless.routeDistKm, endless.direction);

    if (match.upcoming) {
      const seg = match.upcoming.segment;
      const { pr } = getSegmentPrAttempt(segmentAttempts, seg.id);
      return {
        mode: 'upcoming',
        segment: seg,
        segmentIndex: match.segmentIndex,
        totalSegments: match.totalSegments,
        distanceToStartM: match.upcoming.distanceToStartM,
        progressPct: 0,
        remainingKm: seg.lengthKm,
        remainingEleM: seg.elevationGainM,
        elapsedSec: 0,
        avgPower: 0,
        avgHr: 0,
        wkg: 0,
        vam: 0,
        prDurationSec: pr?.durationSec ?? null,
        prDeltaSec: null,
      };
    }

    if (match.active) {
      const seg = match.active;
      const { pr } = getSegmentPrAttempt(segmentAttempts, seg.id);
      const progressRatio = Math.max(
        0,
        Math.min(1, (endless.routeDistKm - seg.startKm) / Math.max(0.1, seg.lengthKm))
      );
      const progressPct = Math.round(progressRatio * 100);
      const remainingKm = Math.max(0, seg.endKm - endless.routeDistKm);
      const remainingEleM = Math.max(0, Math.round(seg.elevationGainM * (1 - progressRatio)));

      const tr = segTrackerRef.current;
      const elapsedInSeg =
        tr.segmentId === seg.id ? Math.max(1, telemetry.elapsedSec - tr.startSec) : 0;
      const samples = tr.segmentId === seg.id ? Math.max(1, tr.samples) : 1;
      const avgPower =
        tr.segmentId === seg.id && tr.samples > 0
          ? Math.round(tr.powerSum / samples)
          : Math.round(telemetry.powerWatts);
      const avgHr =
        tr.segmentId === seg.id && tr.samples > 0
          ? Math.round(tr.hrSum / samples)
          : Math.round(telemetry.heartRateBpm);
      const wkg = Number((avgPower / Math.max(40, profile.weightKg)).toFixed(2));
      const gainedEleM = seg.elevationGainM * progressRatio;
      const vam = elapsedInSeg >= 15 ? Math.round((gainedEleM / elapsedInSeg) * 3600) : 0;

      const prDeltaSec =
        pr && progressRatio >= 0.05 && elapsedInSeg > 0
          ? Math.round(elapsedInSeg - pr.durationSec * progressRatio)
          : null;

      return {
        mode: 'active',
        segment: seg,
        segmentIndex: match.segmentIndex,
        totalSegments: match.totalSegments,
        progressPct,
        remainingKm,
        remainingEleM,
        elapsedSec: elapsedInSeg,
        avgPower,
        avgHr,
        wkg,
        vam,
        prDurationSec: pr?.durationSec ?? null,
        prDeltaSec,
      };
    }

    return null;
  }, [
    finishedSegmentBanner,
    routeSegments,
    selectedRoute.points,
    telemetry.distanceKm,
    telemetry.elapsedSec,
    telemetry.powerWatts,
    telemetry.heartRateBpm,
    segmentAttempts,
    profile.weightKg,
  ]);

  // Accumulate live segment samples & trigger upcoming / summit gamification events
  useEffect(() => {
    if (!isRunning || routeSegments.length === 0 || telemetry.elapsedSec <= 0) return;

    const endless = getEndlessRoutePosition(selectedRoute.points, telemetry.distanceKm);
    const match = getLiveSegmentMatch(routeSegments, endless.routeDistKm, endless.direction);
    const tr = segTrackerRef.current;

    // 1. Announce upcoming climb 300 m before start
    if (match.upcoming && tr.announcedUpcomingId !== match.upcoming.segment.id) {
      tr.announcedUpcomingId = match.upcoming.segment.id;
      const seg = match.upcoming.segment;
      const { pr } = getSegmentPrAttempt(segmentAttempts, seg.id);
      triggerCoachMilestone(
        `In ${match.upcoming.distanceToStartM} m beginnt ${seg.name} (${seg.category} · ${seg.lengthKm} km · Ø ${seg.avgGradePct} %)${
          pr ? ` · PR ${formatTimeClock(pr.durationSec)}` : ''
        }.`
      );
    }

    // 2. Enter or accumulate active segment
    if (match.active) {
      const seg = match.active;
      if (tr.segmentId !== seg.id && !tr.completedIds.has(seg.id)) {
        tr.segmentId = seg.id;
        tr.startSec = telemetry.elapsedSec;
        tr.powerSum = telemetry.powerWatts;
        tr.hrSum = telemetry.heartRateBpm;
        tr.samples = 1;
      } else if (tr.segmentId === seg.id) {
        tr.powerSum += telemetry.powerWatts;
        tr.hrSum += telemetry.heartRateBpm;
        tr.samples += 1;
      }

      // Check summit crossing
      if (
        tr.segmentId === seg.id &&
        !tr.completedIds.has(seg.id) &&
        endless.routeDistKm >= seg.endKm - 0.03 &&
        telemetry.elapsedSec - tr.startSec >= 20
      ) {
        tr.completedIds.add(seg.id);
        const durationSec = Math.max(20, telemetry.elapsedSec - tr.startSec);
        const avgPower = Math.round(tr.powerSum / Math.max(1, tr.samples));
        const avgHr = Math.round(tr.hrSum / Math.max(1, tr.samples));
        const wkg = Number((avgPower / Math.max(40, profile.weightKg)).toFixed(2));
        const vam = Math.round((seg.elevationGainM / durationSec) * 3600);
        const { pr } = getSegmentPrAttempt(segmentAttempts, seg.id);
        const isNewPr = !pr || durationSec < pr.durationSec;
        const prDeltaSec = pr ? durationSec - pr.durationSec : null;

        const attempt: SegmentAttempt = {
          id: `segatt-${Date.now()}`,
          segmentId: seg.id,
          routeId: selectedRoute.id,
          segmentName: seg.name,
          date: new Date().toLocaleDateString('de-CH'),
          isoDate: (() => {
            const d = new Date();
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          })(),
          durationSec,
          avgPower,
          wkg,
          avgHr,
          weightKg: profile.weightKg,
          vam,
        };
        onSaveSegmentAttempt(attempt);

        setFinishedSegmentBanner({
          mode: 'finished',
          segment: seg,
          segmentIndex: match.segmentIndex,
          totalSegments: match.totalSegments,
          progressPct: 100,
          remainingKm: 0,
          remainingEleM: 0,
          elapsedSec: durationSec,
          avgPower,
          avgHr,
          wkg,
          vam,
          prDurationSec: pr?.durationSec ?? null,
          prDeltaSec,
          isNewPr,
        });
        if (finishedSegTimerRef.current) window.clearTimeout(finishedSegTimerRef.current);
        finishedSegTimerRef.current = window.setTimeout(() => setFinishedSegmentBanner(null), 10000);

        triggerCoachMilestone(
          isNewPr
            ? `🏆 Neuer PR auf ${seg.name} in ${formatTimeClock(durationSec)}! (${avgPower} W · ${wkg} W/kg · VAM ${vam})`
            : `Bergwertung ${seg.name} geschafft in ${formatTimeClock(durationSec)}! (${avgPower} W · ${wkg} W/kg)`
        );
        tr.segmentId = '';
      }
    }
  }, [
    isRunning,
    routeSegments,
    selectedRoute.id,
    selectedRoute.points,
    telemetry.distanceKm,
    telemetry.elapsedSec,
    telemetry.powerWatts,
    telemetry.heartRateBpm,
    segmentAttempts,
    profile.weightKg,
    onSaveSegmentAttempt,
    triggerCoachMilestone,
  ]);

  // Live Ghost positions (PR, Last Ride, Ziel-Pacer) for Google Maps & ClimbPro
  const liveGhosts = useMemo(() => {
    if (resumedFromKmRef.current > 0) {
      return undefined;
    }
    const prDistKm = routePrAttempt
      ? interpolateSplitsDistanceKm(
          routePrAttempt.splits,
          routePrAttempt.distanceKm,
          routePrAttempt.durationSec,
          telemetry.elapsedSec
        )
      : null;
    const lastDistKm = routeLastAttempt
      ? interpolateSplitsDistanceKm(
          routeLastAttempt.splits,
          routeLastAttempt.distanceKm,
          routeLastAttempt.durationSec,
          telemetry.elapsedSec
        )
      : null;
    const pacerDistKm = pacerData
      ? interpolateSplitsDistanceKm(
          pacerData.splits,
          selectedRoute.distanceKm,
          pacerData.totalSec,
          telemetry.elapsedSec
        )
      : null;

    if (prDistKm == null && lastDistKm == null && pacerDistKm == null) return undefined;
    return {
      prDistKm,
      lastDistKm,
      pacerDistKm,
      pacerWkg,
    };
  }, [routePrAttempt, routeLastAttempt, pacerData, pacerWkg, selectedRoute.distanceKm, telemetry.elapsedSec]);

  const handleRestoreRide = () => {
    if (!recoverableRide) return;
    setMode(recoverableRide.mode);
    const matchingWo = workouts.find((w) => w.id === recoverableRide.workoutId);
    if (matchingWo) onSelectWorkout(matchingWo);
    if (routes.some((r) => r.id === recoverableRide.routeId)) {
      onSelectRouteId(recoverableRide.routeId);
    }
    powerSumRef.current = recoverableRide.powerSum;
    hrSumRef.current = recoverableRide.hrSum;
    sampleCountRef.current = recoverableRide.sampleCount;
    maxPowerRef.current = recoverableRide.maxPower;
    maxHrRef.current = recoverableRide.maxHr;
    trackpointsRef.current = recoverableRide.trackpoints;
    setTelemetry((prev) => ({
      ...prev,
      elapsedSec: recoverableRide.elapsedSec,
      distanceKm: recoverableRide.distanceKm,
      elevationGainM: recoverableRide.elevationGainM,
    }));
    setRecoverableRide(null);
    setStatusMessage(
      `Unterbrochene Fahrt "${recoverableRide.title}" (${formatDuration(recoverableRide.elapsedSec)} · ${recoverableRide.distanceKm.toFixed(1)} km) wiederhergestellt — drücke Start zum Fortsetzen.`
    );
  };

  const handleDiscardRecovery = () => {
    localStorage.removeItem(RIDE_AUTOSAVE_KEY);
    setRecoverableRide(null);
  };

  const handleConnectHr = async () => {
    try {
      const name = await ftmsController.connectHeartRate((bpm) => {
        setTelemetry((prev) => ({ ...prev, heartRateBpm: bpm }));
      });
      setHrSensorName(name);
      setStatusMessage(`Herzfrequenz-Sensor verbunden: ${name}`);
    } catch (err: any) {
      setStatusMessage(err?.message || 'Herzfrequenz-Kopplung abgebrochen.');
    }
  };

  const handleConnectZwiftController = async () => {
    try {
      const name = await ftmsController.connectZwiftController(
        (delta) => handleShiftGear(delta),
        () => {
          setZwiftCtrlName(null);
          setStatusMessage('Zwift Ride / Click Controller wurde getrennt.');
        }
      );
      setZwiftCtrlName(name);
      setStatusMessage(`Zwift Schaltung verbunden: ${name} — Schalthebel steuern jetzt Gang 1–24.`);
    } catch (err: any) {
      setStatusMessage(err?.message || 'Zwift-Controller-Kopplung abgebrochen.');
    }
  };

  // Keep screen awake on iPhone/iPad/Desktop during active rides
  useEffect(() => {
    if (isRunning) {
      acquireWakeLock();
    } else {
      releaseWakeLock();
    }
    return () => {
      releaseWakeLock();
      stopCoachSpeech();
    };
  }, [isRunning]);

  // Proactive 3-2-1 interval beeps & 10-second spoken next-interval preview
  useEffect(() => {
    if (!audioCoachEnabled || !isRunning || mode !== 'erg') return;
    if (intervalRemainingSec === 3 || intervalRemainingSec === 2) {
      playCountdownBeep(false);
    } else if (intervalRemainingSec === 1) {
      playCountdownBeep(true);
    } else if (intervalRemainingSec === 10 && nextInterval) {
      const nextW = Math.round(profile.ftp * nextInterval.targetFtpPct * (ergBiasPct / 100));
      speakCoachText(`In 10 Sekunden startet ${nextInterval.name} mit ${nextW} Watt.`);
    }
  }, [audioCoachEnabled, isRunning, mode, intervalRemainingSec, nextInterval, profile.ftp, ergBiasPct]);

  // Smart Z2 HF-Guard 2.0:
  // 1) 120s HR-Recovery cooldown after any hard interval (zone >= 3)
  // 2) Uses 30s smoothed HR; waits 60s above (z2HrCeiling + 3) before stepping down -3%
  // 3) Gently steps back up +3% (max 100%) after 90s at least 5 bpm below z2HrCeiling
  const currentZoneNum = currentInterval?.zone ?? 3;

  useEffect(() => {
    if (mode !== 'erg' || !isRunning) {
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
      return;
    }

    if (currentZoneNum >= 3 && telemetry.elapsedSec > 0) {
      lastHardIntervalEndSecRef.current = telemetry.elapsedSec;
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
      return;
    }

    const secSinceHard = telemetry.elapsedSec - lastHardIntervalEndSecRef.current;
    const recoveryRem =
      lastHardIntervalEndSecRef.current > 0 && secSinceHard >= 0 && secSinceHard < 120
        ? 120 - secSinceHard
        : 0;

    if (recoveryRem > 0) {
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
      return;
    }

    if (hr30sAvg > z2HrCeiling + 3) {
      highHrSecondsRef.current += 1;
      lowHrSecondsRef.current = 0;
      if (hrGuardAuto && highHrSecondsRef.current >= 60 && ergBiasPct > 79) {
        highHrSecondsRef.current = 0;
        const prevBias = ergBiasPct;
        const nextBias = Math.max(79, ergBiasPct - 3);
        const fromW = Math.round(plannedTargetWatts * (prevBias / 100));
        const toW = Math.round(plannedTargetWatts * (nextBias / 100));
        const hrNow = Math.round(hr30sAvg);
        const ev: HrGuardAdjustmentEvent = {
          elapsedSec: telemetry.elapsedSec,
          direction: 'down',
          fromBiasPct: prevBias,
          toBiasPct: nextBias,
          fromWatts: fromW,
          toWatts: toW,
          hrBpm: hrNow,
          hrCeilingBpm: z2HrCeiling,
          intervalName: currentInterval?.name,
        };
        hrGuardEventsRef.current = [...hrGuardEventsRef.current, ev];
        ergBiasMinPctRef.current = Math.min(ergBiasMinPctRef.current, nextBias);
        const msg = `Smart HF-Guard: Puls ${hrNow} bpm über Z2-Limit (${z2HrCeiling}) — Ziel-Watt auf ${toW} W (${nextBias} %, −3 %) gesenkt.`;
        const t = window.setTimeout(() => {
          setErgBiasPct(nextBias);
          setHrGuardDownCount((c) => c + 1);
          setStatusMessage(msg);
          if (audioCoachEnabled) playCountdownBeep(false);
          triggerCoachMilestone(msg);
        }, 0);
        return () => window.clearTimeout(t);
      }
      return;
    } else if (ergBiasPct < 100 && hr30sAvg <= z2HrCeiling - 5) {
      lowHrSecondsRef.current += 1;
      highHrSecondsRef.current = 0;
      if (hrGuardAuto && lowHrSecondsRef.current >= 90) {
        lowHrSecondsRef.current = 0;
        const prevBias = ergBiasPct;
        const nextBias = Math.min(100, ergBiasPct + 3);
        const fromW = Math.round(plannedTargetWatts * (prevBias / 100));
        const toW = Math.round(plannedTargetWatts * (nextBias / 100));
        const hrNow = Math.round(hr30sAvg);
        const ev: HrGuardAdjustmentEvent = {
          elapsedSec: telemetry.elapsedSec,
          direction: 'up',
          fromBiasPct: prevBias,
          toBiasPct: nextBias,
          fromWatts: fromW,
          toWatts: toW,
          hrBpm: hrNow,
          hrCeilingBpm: z2HrCeiling,
          intervalName: currentInterval?.name,
        };
        hrGuardEventsRef.current = [...hrGuardEventsRef.current, ev];
        const msg = `Smart HF-Guard: Puls stabil (${hrNow} bpm) — Ziel-Watt wieder auf ${toW} W (${nextBias} %, +3 %) erhöht.`;
        const t = window.setTimeout(() => {
          setErgBiasPct(nextBias);
          setStatusMessage(msg);
          if (audioCoachEnabled) playCountdownBeep(false);
          triggerCoachMilestone(msg);
        }, 0);
        return () => window.clearTimeout(t);
      }
    } else {
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
    }
  }, [
    telemetry.elapsedSec,
    mode,
    isRunning,
    currentZoneNum,
    currentInterval?.name,
    plannedTargetWatts,
    hr30sAvg,
    hrGuardAuto,
    ergBiasPct,
    z2HrCeiling,
    audioCoachEnabled,
    triggerCoachMilestone,
  ]);

  const handleFinishRide = () => {
    if (telemetry.elapsedSec < 5) {
      setIsRunning(false);
      setShowFinishConfirm(false);
      setWorkoutCompleteOverlay(null);
      setKinoHud(false);
      return;
    }
    setIsRunning(false);
    autoPausedRef.current = false;
    zeroPowerSecRef.current = 0;
    localStorage.removeItem(RIDE_AUTOSAVE_KEY);
    setRecoverableRide(null);

    const count = Math.max(1, sampleCountRef.current);
    const avgPower = Math.round(powerSumRef.current / count);
    const avgHr = Math.round(hrSumRef.current / count);
    const durationMin = Math.max(1, Math.round(telemetry.elapsedSec / 60));

    // Real Coggan 30-second Normalized Power (4th power mean) + NP-based TSS
    const rawRollingNp =
      rolling30CountRef.current > 0
        ? Math.round(Math.pow(rolling30Pow4SumRef.current / rolling30CountRef.current, 0.25))
        : avgPower;
    const normalizedPower = Math.max(avgPower, rawRollingNp);
    const safeFtp = Math.max(1, profile.ftp);
    const intensity = normalizedPower / safeFtp;
    const tss = Math.max(
      1,
      Math.round(((telemetry.elapsedSec * normalizedPower * intensity) / (safeFtp * 3600)) * 100)
    );

    const completedSnap = completedWorkoutSnapshotRef.current;
    const wasStructuredWorkout = hasStructuredWorkout || completedSnap !== null;
    const savedMode: TrainerControlMode = wasStructuredWorkout ? 'erg' : mode;
    const isRampTest =
      completedSnap?.isRampTest ??
      (wasStructuredWorkout &&
        (activeWorkout.id.toLowerCase().includes('ramp') || /ramp/i.test(activeWorkout.title)));
    const phys = computeRidePhysiology(trackpointsRef.current, profile.ftp, isRampTest);

    const finalStarsMap = { ...intervalStars };
    const acc = intervalAccuracyRef.current;
    if (hasStructuredWorkout && acc.idx >= 0 && acc.totalSec >= 10 && finalStarsMap[acc.idx] === undefined) {
      const pct = Math.round((acc.hitSec / acc.totalSec) * 100);
      finalStarsMap[acc.idx] = pct >= 80 ? 1 : pct >= 55 ? 0.5 : 0;
    }
    const starsEarned = wasStructuredWorkout
      ? completedSnap?.starsEarned ??
        Number(
          Object.values(finalStarsMap)
            .reduce((s, v) => s + v, 0)
            .toFixed(1)
        )
      : undefined;

    const nowDate = new Date();
    const localIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    const title = wasStructuredWorkout
      ? completedSnap?.title ?? activeWorkout.title
      : selectedRoute.name;
    const recordedHrGuardEvents = [...hrGuardEventsRef.current];
    const minErgBias = Math.min(ergBiasMinPctRef.current, ergBiasPct);
    const hasHrGuardActivity = recordedHrGuardEvents.length > 0 || minErgBias < 100;

    const activity: RideActivity = {
      id: `act-${Date.now()}`,
      date: nowDate.toLocaleDateString('de-CH'),
      isoDate: localIso,
      title,
      mode: savedMode,
      durationMin,
      distanceKm: Number(telemetry.distanceKm.toFixed(1)),
      elevationM: Math.round(telemetry.elevationGainM),
      avgPower,
      normalizedPower,
      avgHr,
      tss,
      efficiencyFactor: phys.efficiencyFactor,
      aerobicDecouplingPct: phys.aerobicDecouplingPct,
      workoutId: wasStructuredWorkout ? completedSnap?.id ?? activeWorkout.id : undefined,
      intervalStars: starsEarned,
      intervalMaxStars: wasStructuredWorkout
        ? completedSnap?.intervalsLength ?? activeWorkout.intervals.length
        : undefined,
      ...(hasHrGuardActivity
        ? {
            hrGuardEvents: recordedHrGuardEvents,
            ergBiasMinPct: minErgBias,
            ergBiasFinalPct: ergBiasPct,
          }
        : {}),
      weightKg: profile.weightKg,
      avgWkg: avgPower > 0 ? Number((avgPower / Math.max(40, profile.weightKg)).toFixed(2)) : undefined,
      stravaSynced: false,
    };

    const recordedPoints = [...trackpointsRef.current];
    const tcx = buildStravaTcx(
      title,
      recordedPoints,
      selectedRoute.points
    );
    onSaveActivity(activity);
    if (recordedPoints.length > 0) {
      onSaveActivityTrackpoints?.(activity.id, recordedPoints);
    }

    // Automatically update 5s / 1m / 5m Power Bests whenever real ride trackpoints set a new PR
    const newPowerPrLabels: string[] = [];
    if (onUpdatePowerBests && recordedPoints.length >= 5) {
      const curBests = profile.powerBests ?? { s5: 0, m1: 0, m5: 0, ftp: profile.ftp };
      const peaks: { s5?: number; m1?: number; m5?: number } = {};
      if (phys.best5sWatts > 0 && phys.best5sWatts > curBests.s5) {
        peaks.s5 = phys.best5sWatts;
        newPowerPrLabels.push(`5s: ${phys.best5sWatts} W`);
      }
      if (phys.best1mWatts > 0 && phys.best1mWatts > curBests.m1) {
        peaks.m1 = phys.best1mWatts;
        newPowerPrLabels.push(`1m: ${phys.best1mWatts} W`);
      }
      if (phys.best5mWatts > 0 && phys.best5mWatts > curBests.m5) {
        peaks.m5 = phys.best5mWatts;
        newPowerPrLabels.push(`5m: ${phys.best5mWatts} W`);
      }
      if (newPowerPrLabels.length > 0) {
        onUpdatePowerBests(peaks);
      }
    }

    if (telemetry.distanceKm > 0.5 && telemetry.distanceKm < selectedRoute.distanceKm - 0.3) {
      onSaveRouteProgress(selectedRoute.id, telemetry.distanceKm);
    } else if (telemetry.distanceKm >= selectedRoute.distanceKm - 0.3) {
      onSaveRouteProgress(selectedRoute.id, 0);
    }
    setLastSavedRide({
      activity,
      tcx,
      detectedNewFtp: phys.detectedNewFtp,
      detectionSource: phys.detectionSource,
      ftpAccepted: false,
    });
    setShowFinishConfirm(false);
    setWorkoutCompleteOverlay(null);
    setKinoHud(false);
    workoutCompletedShownRef.current = false;
    completedWorkoutSnapshotRef.current = null;
    lastCoachIntervalRef.current = -1;
    lastHalfwayIntervalRef.current = -1;
    lastOneMinIntervalRef.current = -1;
    lastTelemetryCueSecRef.current = 0;
    recentCoachCuesRef.current = [];
    lastAnyCueSecRef.current = -999;
    phaseStartHrRef.current = 0;
    setIntervalStars({});
    setActiveIntervalAccuracyPct(100);
    setStarBanner(null);
    intervalAccuracyRef.current = { idx: -1, hitSec: 0, totalSec: 0 };

    // Reset live telemetry, HF-Guard log & ERG bias cleanly so nothing carries over into the next ride
    hrGuardEventsRef.current = [];
    ergBiasMinPctRef.current = 100;
    setHrGuardDownCount(0);
    setErgBiasPct(100);
    highHrSecondsRef.current = 0;
    lowHrSecondsRef.current = 0;
    lastHardIntervalEndSecRef.current = -999;
    trackpointsRef.current = [];
    routeSplitsRef.current = [{ distKm: 0, sec: 0 }];
    setKmStats({});
    kmAccumRef.current = { km: 1, powerSum: 0, hrSum: 0, count: 0 };
    completedAttemptRef.current = false;
    resumedFromKmRef.current = 0;
    announcedMilestonesRef.current.clear();
    powerSumRef.current = 0;
    hrSumRef.current = 0;
    sampleCountRef.current = 0;
    maxPowerRef.current = 0;
    maxHrRef.current = 0;
    recentPower30Ref.current = [];
    rolling30Pow4SumRef.current = 0;
    rolling30CountRef.current = 0;
    recentHr30Ref.current = [];
    setTelemetry((prev) => ({
      ...prev,
      speedKmh: 0,
      elapsedSec: 0,
      distanceKm: 0,
      elevationGainM: 0,
    }));

    const hrGuardDowns = recordedHrGuardEvents.filter((e) => e.direction === 'down').length;
    const hrGuardSuffix =
      hrGuardDowns > 0 ? ` · 🛡 HF-Guard: ${hrGuardDowns}× gesenkt (bis ${minErgBias} %)` : '';
    const prSuffix =
      newPowerPrLabels.length > 0 ? ` · 🏆 Neue Bestwerte: ${newPowerPrLabels.join(', ')}!` : '';
    setStatusMessage(
      `Fahrt "${title}" gespeichert (${durationMin} min · Ø ${avgPower} W · NP ${normalizedPower} W · EF ${phys.efficiencyFactor} · Drift ${phys.aerobicDecouplingPct} %)${hrGuardSuffix}${prSuffix}`
    );
  };

  const handleRequestFinish = () => {
    const isShortRide = telemetry.elapsedSec < 300; // < 5 min
    const isUnfinishedWorkout = hasStructuredWorkout && workoutRemainingSec > 30;
    if (isShortRide || isUnfinishedWorkout) {
      setIsRunning(false);
      setShowFinishConfirm(true);
    } else {
      handleFinishRide();
    }
  };

  const handleDiscardRide = () => {
    setIsRunning(false);
    setShowFinishConfirm(false);
    setWorkoutCompleteOverlay(null);
    setKinoHud(false);
    autoPausedRef.current = false;
    workoutCompletedShownRef.current = false;
    completedWorkoutSnapshotRef.current = null;
    lastCoachIntervalRef.current = -1;
    lastHalfwayIntervalRef.current = -1;
    lastOneMinIntervalRef.current = -1;
    lastTelemetryCueSecRef.current = 0;
    setIntervalStars({});
    setActiveIntervalAccuracyPct(100);
    setStarBanner(null);
    intervalAccuracyRef.current = { idx: -1, hitSec: 0, totalSec: 0 };
    hrGuardEventsRef.current = [];
    ergBiasMinPctRef.current = 100;
    setHrGuardDownCount(0);
    setErgBiasPct(100);
    highHrSecondsRef.current = 0;
    lowHrSecondsRef.current = 0;
    lastHardIntervalEndSecRef.current = -999;
    zeroPowerSecRef.current = 0;
    localStorage.removeItem(RIDE_AUTOSAVE_KEY);
    setRecoverableRide(null);
    trackpointsRef.current = [];
    routeSplitsRef.current = [{ distKm: 0, sec: 0 }];
    setKmStats({});
    kmAccumRef.current = { km: 1, powerSum: 0, hrSum: 0, count: 0 };
    completedAttemptRef.current = false;
    resumedFromKmRef.current = 0;
    announcedMilestonesRef.current.clear();
    powerSumRef.current = 0;
    hrSumRef.current = 0;
    sampleCountRef.current = 0;
    maxPowerRef.current = 0;
    maxHrRef.current = 0;
    recentPower30Ref.current = [];
    rolling30Pow4SumRef.current = 0;
    rolling30CountRef.current = 0;
    recentHr30Ref.current = [];
    setTelemetry((prev) => ({
      ...prev,
      speedKmh: 0,
      elapsedSec: 0,
      distanceKm: 0,
      elevationGainM: 0,
    }));
    setStatusMessage('Fahrt verworfen und nicht gespeichert.');
  };

  const totalWorkoutSec = useMemo(
    () => activeWorkout.intervals.reduce((acc, iv) => acc + iv.durationSec, 0),
    [activeWorkout.intervals]
  );

  const buildLiveCoachSnapshot = (): LiveRideCoachSnapshot => ({
    workoutTitle: activeWorkout.title,
    isFreeRide,
    controlMode: mode,
    routeName: selectedRoute.name,
    elapsedSec: telemetry.elapsedSec,
    remainingWorkoutSec: hasStructuredWorkout ? workoutRemainingSec : 0,
    powerWatts: telemetry.powerWatts,
    targetWatts: hasStructuredWorkout ? targetWatts : 0,
    cadenceRpm: telemetry.cadenceRpm,
    targetCadenceRpm: hasStructuredWorkout ? currentInterval?.cadenceTarget ?? 0 : 0,
    heartRateBpm: telemetry.heartRateBpm,
    maxHr: profile.maxHr,
    ftp: profile.ftp,
    weightKg: profile.weightKg,
    distanceKm: telemetry.distanceKm,
    elevationGainM: Math.round(telemetry.elevationGainM),
    currentGradePct: telemetry.currentGradePct,
    intervalName: hasStructuredWorkout ? currentInterval?.name : undefined,
    intervalIndex: hasStructuredWorkout ? currentIntervalIndex : undefined,
    totalIntervals: hasStructuredWorkout ? activeWorkout.intervals.length : undefined,
    intervalRemainingSec: hasStructuredWorkout ? intervalRemainingSec : undefined,
    intervalDurationSec: hasStructuredWorkout ? currentInterval?.durationSec : undefined,
    intervalZone: hasStructuredWorkout ? currentInterval?.zone : undefined,
    whoopRecoveryPct: latestWhoop && latestWhoop.recoveryPct > 0 ? latestWhoop.recoveryPct : undefined,
    whoopHrvMs: latestWhoop && latestWhoop.hrvMs > 0 ? latestWhoop.hrvMs : undefined,
    ergBiasPct,
    hrGuardDownCount,
    z2HrCeiling: hrGuardAuto ? z2HrCeiling : undefined,
  });

  const recentCoachCuesRef = useRef<string[]>([]);
  const lastAnyCueSecRef = useRef<number>(-999);
  const phaseStartHrRef = useRef<number>(0);
  const coachCueInFlightRef = useRef<boolean>(false);

  const fireGeminiLiveCue = useCallback(
    (
      eventType: LiveCoachEventType,
      snap: LiveRideCoachSnapshot,
      extra?: {
        nextIntervalName?: string;
        nextIntervalWatts?: number;
        starAccuracyPct?: number;
        finishedIntervalName?: string;
      }
    ) => {
      if (coachCueInFlightRef.current) return;
      coachCueInFlightRef.current = true;

      let hrTrendNote: string | undefined;
      if (snap.heartRateBpm > 0 && phaseStartHrRef.current > 0) {
        const diff = snap.heartRateBpm - phaseStartHrRef.current;
        if (Math.abs(diff) <= 3) {
          hrTrendNote = `sehr stabil seit Phasenstart (${phaseStartHrRef.current} → ${snap.heartRateBpm} bpm)`;
        } else if (diff > 3) {
          hrTrendNote = `um +${diff} bpm gestiegen seit Phasenstart`;
        } else {
          hrTrendNote = `um ${diff} bpm gesunken seit Phasenstart`;
        }
      }

      void generateLiveRideCoachCue({
        eventType,
        snap,
        recentCues: recentCoachCuesRef.current,
        hrTrendNote,
        ...extra,
      })
        .then((cue) => {
          if (!cue) return;
          recentCoachCuesRef.current = [...recentCoachCuesRef.current.slice(-9), cue];
          lastAnyCueSecRef.current = snap.elapsedSec;
          triggerCoachMilestone(cue);
        })
        .finally(() => {
          coachCueInFlightRef.current = false;
        });
    },
    [triggerCoachMilestone]
  );

  // Intelligent Live Gemini Coach: fresh, non-repetitive phase cues, halftime, final min & telemetry insights!
  useEffect(() => {
    if (!isRunning || telemetry.elapsedSec < 3) return;

    const snap = buildLiveCoachSnapshot();

    if (hasStructuredWorkout && currentInterval) {
      if (lastCoachIntervalRef.current !== currentIntervalIndex) {
        lastCoachIntervalRef.current = currentIntervalIndex;
        phaseStartHrRef.current = telemetry.heartRateBpm;
        lastTelemetryCueSecRef.current = telemetry.elapsedSec;
        fireGeminiLiveCue('phase_start', snap);
        return;
      }

      const dur = currentInterval.durationSec;
      const elapsedInIv = dur - intervalRemainingSec;

      if (
        dur >= 180 &&
        currentInterval.zone >= 3 &&
        Math.abs(elapsedInIv - Math.round(dur / 2)) <= 1 &&
        lastHalfwayIntervalRef.current !== currentIntervalIndex
      ) {
        lastHalfwayIntervalRef.current = currentIntervalIndex;
        lastTelemetryCueSecRef.current = telemetry.elapsedSec;
        fireGeminiLiveCue('phase_halfway', snap);
        return;
      }

      if (
        dur >= 180 &&
        currentInterval.zone >= 3 &&
        intervalRemainingSec === 60 &&
        lastOneMinIntervalRef.current !== currentIntervalIndex
      ) {
        lastOneMinIntervalRef.current = currentIntervalIndex;
        lastTelemetryCueSecRef.current = telemetry.elapsedSec;
        const nextW = nextInterval
          ? Math.round(profile.ftp * nextInterval.targetFtpPct * (ergBiasPct / 100))
          : undefined;
        fireGeminiLiveCue('phase_one_min', snap, {
          nextIntervalName: nextInterval?.name,
          nextIntervalWatts: nextW,
        });
        return;
      }
    }

    // Conversational telemetry insight every ~3.5 minutes (never right after a phase change or other cue)
    if (
      telemetry.elapsedSec >= 120 &&
      telemetry.elapsedSec - lastTelemetryCueSecRef.current >= 210 &&
      telemetry.elapsedSec - lastAnyCueSecRef.current >= 60 &&
      telemetry.powerWatts >= 40
    ) {
      lastTelemetryCueSecRef.current = telemetry.elapsedSec;
      const nextW = nextInterval
        ? Math.round(profile.ftp * nextInterval.targetFtpPct * (ergBiasPct / 100))
        : undefined;
      fireGeminiLiveCue('telemetry_check', snap, {
        nextIntervalName: nextInterval?.name,
        nextIntervalWatts: nextW,
      });
    }
  }, [
    isRunning,
    telemetry.elapsedSec,
    telemetry.heartRateBpm,
    telemetry.powerWatts,
    hasStructuredWorkout,
    currentIntervalIndex,
    currentInterval,
    nextInterval,
    intervalRemainingSec,
    targetWatts,
    profile.ftp,
    ergBiasPct,
    activeWorkout.intervals.length,
    fireGeminiLiveCue,
  ]);

  // Live Zwift-Style Interval Stars: track Watt & RPM accuracy per interval -> award ★ / ½★
  useEffect(() => {
    if (!hasStructuredWorkout || !isRunning || telemetry.elapsedSec <= 0 || !currentInterval) return;

    const acc = intervalAccuracyRef.current;
    if (acc.idx !== currentIntervalIndex) {
      if (acc.idx >= 0 && acc.totalSec >= 10) {
        const finishedIv = activeWorkout.intervals[acc.idx];
        const pct = Math.round((acc.hitSec / acc.totalSec) * 100);
        const stars = pct >= 80 ? 1 : pct >= 55 ? 0.5 : 0;
        setIntervalStars((prev) => ({ ...prev, [acc.idx]: stars }));
        if (stars >= 0.5 && finishedIv) {
          setStarBanner({ title: finishedIv.name, stars, accuracyPct: pct });
          window.setTimeout(() => {
            setStarBanner((curr) => (curr?.title === finishedIv.name ? null : curr));
          }, 5000);
        }
      }
      intervalAccuracyRef.current = { idx: currentIntervalIndex, hitSec: 0, totalSec: 0 };
      setActiveIntervalAccuracyPct(100);
    }

    const powerTol = Math.max(12, Math.round(targetWatts * 0.1));
    const powerOk = Math.abs(telemetry.powerWatts - targetWatts) <= powerTol;
    const cadenceTarget = currentInterval.cadenceTarget;
    const cadenceOk =
      !cadenceTarget || telemetry.cadenceRpm <= 0
        ? true
        : Math.abs(telemetry.cadenceRpm - cadenceTarget) <= 10;

    intervalAccuracyRef.current.totalSec += 1;
    if (powerOk && cadenceOk) {
      intervalAccuracyRef.current.hitSec += 1;
    }
    const livePct = Math.round(
      (intervalAccuracyRef.current.hitSec / Math.max(1, intervalAccuracyRef.current.totalSec)) * 100
    );
    setActiveIntervalAccuracyPct(livePct);
  }, [
    hasStructuredWorkout,
    isRunning,
    telemetry.elapsedSec,
    telemetry.powerWatts,
    telemetry.cadenceRpm,
    currentIntervalIndex,
    currentInterval,
    targetWatts,
    activeWorkout.intervals,
    audioCoachEnabled,
    triggerCoachMilestone,
  ]);

  // Zwift-Style Workout Completion: keep rolling softly in background + show Gemini Coach summary!
  useEffect(() => {
    if (
      !hasStructuredWorkout ||
      !isRunning ||
      workoutRemainingSec > 0 ||
      telemetry.elapsedSec < 30 ||
      workoutCompletedShownRef.current
    ) {
      return;
    }

    workoutCompletedShownRef.current = true;

    const count = Math.max(1, sampleCountRef.current);
    const avgPower = Math.round(powerSumRef.current / count);
    const avgHr = Math.round(hrSumRef.current / count);
    const durationMin = Math.max(1, Math.round(telemetry.elapsedSec / 60));
    const rawRollingNp =
      rolling30CountRef.current > 0
        ? Math.round(Math.pow(rolling30Pow4SumRef.current / rolling30CountRef.current, 0.25))
        : avgPower;
    const normalizedPower = Math.max(avgPower, rawRollingNp);
    const safeFtp = Math.max(1, profile.ftp);
    const intensity = normalizedPower / safeFtp;
    const tss = Math.max(
      1,
      Math.round(((telemetry.elapsedSec * normalizedPower * intensity) / (safeFtp * 3600)) * 100)
    );

    // Finalize the last interval's star score
    const finalStarsMap = { ...intervalStars };
    const acc = intervalAccuracyRef.current;
    if (acc.idx >= 0 && acc.totalSec >= 10 && finalStarsMap[acc.idx] === undefined) {
      const pct = Math.round((acc.hitSec / acc.totalSec) * 100);
      finalStarsMap[acc.idx] = pct >= 80 ? 1 : pct >= 55 ? 0.5 : 0;
      setIntervalStars(finalStarsMap);
    }
    const starsEarned = Number(
      Object.values(finalStarsMap)
        .reduce((s, v) => s + v, 0)
        .toFixed(1)
    );
    const maxStars = activeWorkout.intervals.length;

    // Preserve completed ERG workout metadata before switching live trainer to SIM cooldown
    completedWorkoutSnapshotRef.current = {
      id: activeWorkout.id,
      title: activeWorkout.title,
      intervalsLength: maxStars,
      starsEarned,
      isRampTest: activeWorkout.id.toLowerCase().includes('ramp') || /ramp/i.test(activeWorkout.title),
    };
    setMode('sim');

    setWorkoutCompleteOverlay({
      workoutTitle: activeWorkout.title,
      durationMin,
      distanceKm: Number(telemetry.distanceKm.toFixed(1)),
      elevationM: Math.round(telemetry.elevationGainM),
      avgPower,
      normalizedPower,
      avgHr,
      tss,
      starsEarned,
      maxStars,
      hrGuardEvents: hrGuardEventsRef.current.length > 0 ? [...hrGuardEventsRef.current] : undefined,
      ergBiasMinPct: ergBiasMinPctRef.current < 100 ? ergBiasMinPctRef.current : undefined,
      coachSummary: null,
      coachLoading: true,
      onContinueRiding: () => {
        setWorkoutCompleteOverlay(null);
      },
      onFinishAndSave: () => {
        handleFinishRide();
      },
    });

    generateWorkoutCompleteSummary({
      workout: activeWorkout,
      profile,
      routeName: selectedRoute.name,
      durationMin,
      distanceKm: telemetry.distanceKm,
      elevationM: Math.round(telemetry.elevationGainM),
      avgPower,
      normalizedPower,
      avgHr,
      tss,
    }).then((summary) => {
      setWorkoutCompleteOverlay((prev) =>
        prev ? { ...prev, coachSummary: summary, coachLoading: false } : null
      );
      if (audioCoachEnabled) {
        speakCoachText(summary);
      }
    });
  }, [
    hasStructuredWorkout,
    isRunning,
    workoutRemainingSec,
    telemetry.elapsedSec,
    telemetry.distanceKm,
    telemetry.elevationGainM,
    activeWorkout,
    profile,
    selectedRoute.name,
    audioCoachEnabled,
  ]);

  // Interactive In-HUD Voice Q&A ("Coach fragen" button!)
  const handleAskCoachVoice = () => {
    if (coachVoiceListening) {
      stopHudVoiceRef.current?.();
      setCoachVoiceListening(false);
      return;
    }
    stopCoachSpeech();
    setCoachVoiceListening(true);
    setCoachBannerText('Höre zu — stell deinem Coach deine Frage...');

    stopHudVoiceRef.current = startVoiceListening({
      onInterim: (partial) => {
        setCoachBannerText(`«${partial}»`);
      },
      onFinal: async (question) => {
        setCoachVoiceListening(false);
        setCoachVoiceThinking(true);
        setCoachBannerText(`Du: «${question}» — Coach analysiert deine Live-Werte...`);
        try {
          const answer = await askLiveRideGemini(question, buildLiveCoachSnapshot());
          triggerCoachMilestone(answer);
        } finally {
          setCoachVoiceThinking(false);
        }
      },
      onEnd: () => {
        setCoachVoiceListening(false);
      },
      onError: (msg) => {
        setCoachVoiceListening(false);
        setCoachBannerText(msg);
      },
    });
  };

  const hudWorkoutProgress: HudWorkoutProgress | null = useMemo(() => {
    if (!hasStructuredWorkout || !currentInterval) return null;
    const intervalElapsedSec = Math.max(0, currentInterval.durationSec - intervalRemainingSec);
    const workoutProgressPct =
      totalWorkoutSec > 0
        ? Math.min(100, Math.round((telemetry.elapsedSec / totalWorkoutSec) * 100))
        : 0;
    return {
      workoutTitle: activeWorkout.title,
      intervals: activeWorkout.intervals,
      ftp: profile.ftp,
      activeIntervalIndex: currentIntervalIndex,
      intervalElapsedSec,
      intervalRemainingSec,
      intervalDurationSec: currentInterval.durationSec,
      totalWorkoutSec,
      remainingWorkoutSec: workoutRemainingSec,
      workoutProgressPct,
      targetCadenceRpm: currentInterval.cadenceTarget ?? 0,
      intervalStars,
      activeIntervalAccuracyPct,
      starBanner,
    };
  }, [
    hasStructuredWorkout,
    currentInterval,
    intervalRemainingSec,
    totalWorkoutSec,
    telemetry.elapsedSec,
    activeWorkout.title,
    activeWorkout.intervals,
    profile.ftp,
    currentIntervalIndex,
    workoutRemainingSec,
    intervalStars,
    activeIntervalAccuracyPct,
    starBanner,
  ]);

  const handleSendToStrava = async () => {
    if (!lastSavedRide) return;
    if (!stravaLiveConnected) {
      setStatusMessage('Bitte zuerst unter Einstellungen mit Strava verbinden — danach klappt der 1-Klick-Upload.');
      onOpenSettings?.();
      return;
    }
    setStravaUploading(true);
    try {
      const res = await uploadActivityToStrava(lastSavedRide.activity, lastSavedRide.tcx);
      const updated = {
        ...lastSavedRide.activity,
        stravaSynced: true,
        stravaActivityId: res.stravaActivityId,
      };
      onSaveActivity(updated);
      setLastSavedRide({ ...lastSavedRide, activity: updated });
      setStatusMessage(
        res.duplicate
          ? 'Diese Fahrt war bereits auf Strava vorhanden und wurde verknüpft.'
          : res.processing
          ? 'An Strava gesendet — Strava verarbeitet die Datei gerade im Hintergrund.'
          : 'Erfolgreich direkt an Strava übertragen!'
      );
    } catch (err: any) {
      setStatusMessage(err?.message || 'Strava-Upload fehlgeschlagen.');
    } finally {
      setStravaUploading(false);
    }
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Live-Ride</h1>
          <p className="page-subtitle">
            Geräte verbinden, Training &amp; Strecke wählen und direkt ins Vollbild-Profi-HUD starten.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {(isRunning || telemetry.elapsedSec > 0) && (
            <>
              <button
                type="button"
                className="btn btn-accent btn-sm"
                onClick={() => setKinoHud(true)}
              >
                <Maximize2 size={14} />
                Zurück ins Profi-HUD
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleRequestFinish}
              >
                <Square size={13} />
                Beenden
              </button>
            </>
          )}

          <div
            className="tag mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 999,
              fontSize: 12,
              background: isFreeRide ? 'rgba(34, 197, 94, 0.14)' : 'rgba(56, 189, 248, 0.14)',
              border: isFreeRide
                ? '1px solid rgba(34, 197, 94, 0.35)'
                : '1px solid rgba(56, 189, 248, 0.35)',
              color: isFreeRide ? '#86efac' : '#7dd3fc',
            }}
            title={
              isFreeRide
                ? 'Freies Fahren: Rolle simuliert automatisch die echte Steigung der Strecke.'
                : 'Strukturiertes Training: Rolle hält deine Ziel-Watt, Geschwindigkeit & Höhenmeter folgen der echten Strecke.'
            }
          >
            {isFreeRide ? <Mountain size={14} /> : <Zap size={14} />}
            {isFreeRide ? 'Freie Fahrt · Echte Steigung' : 'Training · Ziel-Watt auf echter Strecke'}
          </div>
        </div>
      </header>

      {/* Crash-Recovery Banner for interrupted rides */}
      {recoverableRide && telemetry.elapsedSec === 0 && (
        <div
          className="notice-banner"
          style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
        >
          <div>
            <strong>Unterbrochene Fahrt gefunden:</strong> {recoverableRide.title} (
            <span className="mono">
              {formatDuration(recoverableRide.elapsedSec)} · {recoverableRide.distanceKm.toFixed(1)} km
            </span>
            )
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => {
                handleRestoreRide();
                setKinoHud(true);
              }}
            >
              Fahrt im HUD fortsetzen
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDiscardRecovery}>
              Verwerfen
            </button>
          </div>
        </div>
      )}

      {/* iOS / Web Bluetooth Info Banner */}
      {!btSupport.supported && (
        <div className="notice-banner warn">
          <AlertTriangle size={18} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Hinweis für iPhone / iPad &amp; Browser:</strong> {btSupport.reason}
          </div>
        </div>
      )}

      {statusMessage && <div className="notice-banner">{statusMessage}</div>}

      {/* Multi-Day Etappen-Tour Resume Banner */}
      {savedEtappeKm > 0.5 && telemetry.elapsedSec === 0 && (
        <div
          className="notice-banner"
          style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12.5 }}
        >
          <span>
            <strong>Etappen-Fortschritt auf {selectedRoute.name}:</strong> Du hast beim letzten Mal bei{' '}
            <span className="mono">{savedEtappeKm.toFixed(1)} km</span> (von {selectedRoute.distanceKm} km) pausiert.
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={() => {
                resumedFromKmRef.current = savedEtappeKm;
                setTelemetry((p) => ({ ...p, distanceKm: savedEtappeKm }));
                setStatusMessage(`Etappe ab km ${savedEtappeKm.toFixed(1)} geladen — drücke Start zum Weiterfahren!`);
              }}
            >
              Ab km {savedEtappeKm.toFixed(1)} weiterfahren
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                resumedFromKmRef.current = 0;
                onSaveRouteProgress(selectedRoute.id, 0);
              }}
            >
              Neu bei 0 km
            </button>
          </div>
        </div>
      )}

      {/* Rest-day hint */}
      {isTodayRestDay && mode === 'erg' && telemetry.elapsedSec === 0 && !isFreeRide && (
        <div
          className="notice-banner"
          style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12.5 }}
        >
          <span>
            <strong>Heute ({todayKey}) ist Ruhetag im Plan</strong> — dein nächstes geplantes Training (
            {activeWorkout.scheduledDay ? `${activeWorkout.scheduledDay} · ` : ''}
            {activeWorkout.title}) ist vorausgewählt.
          </span>
          {workouts.some((w) => w.id === 'wo-free-ride-z2') && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const freeRide = workouts.find((w) => w.id === 'wo-free-ride-z2');
                if (freeRide) onSelectWorkout(freeRide);
              }}
            >
              Stattdessen Freies Fahren wählen
            </button>
          )}
        </div>
      )}

      {/* Clean 1-Screen Launchpad (Startrampe) */}
      <section className="grid-2" style={{ alignItems: 'stretch' }}>
        {/* Step 1: Devices & Preferences */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <span className="card-title">1. Rolle &amp; Sensoren</span>
              <div className="card-meta">Wahoo KICKR CORE, Tacx NEO, Zwift Ride &amp; Pulsgurt</div>
            </div>
            <span className={`tag ${trainerConnected ? 'tag-green' : 'tag-blue'}`}>
              {trainerConnected ? 'Verbunden' : 'Bereit'}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              id="btn-connect-trainer"
              type="button"
              className={`btn ${trainerConnected ? 'btn-accent' : 'btn-secondary'}`}
              style={{ justifyContent: 'space-between' }}
              onClick={handleConnectTrainer}
              disabled={!btSupport.supported}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {trainerConnected ? <BluetoothConnected size={16} /> : <Bluetooth size={16} />}
                {trainerConnected ? trainerLabel : 'Smart Trainer verbinden (KICKR / Tacx)'}
              </span>
              <span className="mono" style={{ fontSize: 11.5 }}>
                {trainerConnected ? `${telemetry.powerWatts} W` : 'BLE'}
              </span>
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
              <button
                id="btn-connect-hr"
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minWidth: 0 }}
                onClick={handleConnectHr}
                disabled={!btSupport.supported}
              >
                <Heart size={14} color={hrSensorName ? '#ef4444' : undefined} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {hrSensorName ? `${hrSensorName} (${telemetry.heartRateBpm || '–'})` : 'Whoop / HF-Gurt'}
                </span>
              </button>

              <button
                id="btn-connect-zwift"
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minWidth: 0 }}
                onClick={handleConnectZwiftController}
                disabled={!btSupport.supported}
                title="Zwift Ride Lenker-Schalthebel oder Zwift Click per Bluetooth verbinden"
              >
                <Gamepad2 size={14} color={zwiftCtrlName ? '#22c55e' : undefined} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {zwiftCtrlName ? zwiftCtrlName : 'Zwift Schaltung'}
                </span>
              </button>
            </div>
          </div>

          {/* Compact Ride Options */}
          <div
            style={{
              display: 'flex',
              gap: 6,
              flexWrap: 'wrap',
              paddingTop: 10,
              borderTop: '1px solid var(--border-subtle)',
              marginTop: 'auto',
            }}
          >
            <button
              id="btn-toggle-autopause"
              type="button"
              className={`btn btn-sm ${autoPauseEnabled ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setAutoPauseEnabled((v) => !v)}
            >
              <Pause size={13} color={autoPauseEnabled ? '#4ade80' : undefined} />
              Auto-Pause: {autoPauseEnabled ? 'AN' : 'AUS'}
            </button>

            <button
              id="btn-toggle-audio-coach"
              type="button"
              className={`btn btn-sm ${audioCoachEnabled ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => {
                if (audioCoachEnabled) stopCoachSpeech();
                setAudioCoachEnabled((v) => !v);
              }}
            >
              {audioCoachEnabled ? <Volume2 size={13} color="#38bdf8" /> : <VolumeX size={13} />}
              Coach-Stimme: {audioCoachEnabled ? 'AN' : 'AUS'}
            </button>

            {mode === 'erg' && (
              <button
                id="btn-toggle-hr-guard"
                type="button"
                className={`btn btn-sm ${hrGuardAuto ? 'btn-secondary' : 'btn-ghost'}`}
                onClick={() => setHrGuardAuto((v) => !v)}
                title="Senkt im Z1/Z2-Training die ERG-Watt sanft ab, falls dein Puls zu hoch steigt"
              >
                <ShieldCheck size={13} color={hrGuardAuto ? '#4ade80' : undefined} />
                Z2 HF-Guard: {hrGuardAuto ? 'AUTO' : 'AUS'}
              </button>
            )}
          </div>
        </div>

        {/* Step 2: Training & Route */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <span className="card-title">2. Training &amp; Strecke</span>
              <div className="card-meta">
                {isFreeRide
                  ? 'SIM-Modus · Echte Steigungs-Simulation ohne Zeit- & Wattlimit'
                  : `ERG-Modus · ${activeWorkout.durationMin} min · ${activeWorkout.tss} TSS`}
              </div>
            </div>
            {onOpenRoutesPage && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenRoutesPage}>
                <MapPin size={13} />
                Strecken
              </button>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <select
              aria-label="Workout wählen"
              className="text-input"
              style={{ padding: '9px 12px', fontSize: 13 }}
              value={activeWorkout.id}
              onChange={(e) => {
                const found = workouts.find((w) => w.id === e.target.value);
                if (found) onSelectWorkout(found);
              }}
            >
              {workouts.map((w) => {
                const prefix =
                  w.id === 'wo-free-ride-z2'
                    ? 'Frei · '
                    : w.id === 'wo-ftp-ramp-test'
                    ? 'Test · '
                    : w.scheduledDay && todayKey && w.scheduledDay === todayKey
                    ? `Heute (${w.scheduledDay}) · `
                    : w.scheduledDay
                    ? `${w.scheduledDay} · `
                    : '';
                return (
                  <option key={w.id} value={w.id}>
                    {w.id === 'wo-free-ride-z2'
                      ? 'Freies Fahren (SIM · ohne Zeit- & Wattlimit)'
                      : `${prefix}${w.title} (${w.durationMin} min)`}
                  </option>
                );
              })}
            </select>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <select
                aria-label="Strecke wählen"
                className="text-input"
                style={{ flex: '1 1 200px', minWidth: 0, padding: '9px 12px', fontSize: 13 }}
                value={selectedRoute.id}
                onChange={(e) => {
                  onSelectRouteId(e.target.value);
                  if (mode === 'sim') {
                    setTelemetry((p) => ({ ...p, distanceKm: 0, elevationGainM: 0 }));
                  }
                }}
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.distanceKm} km · {r.elevationGainM} hm)
                  </option>
                ))}
              </select>

              <select
                aria-label="Ziel-Pacer-Bot wählen"
                className="text-input"
                style={{ flex: '0 1 135px', width: 'auto', padding: '9px 10px', fontSize: 12.5 }}
                value={pacerWkg ?? ''}
                onChange={(e) => setPacerWkg(e.target.value ? Number(e.target.value) : null)}
                title="Optionaler Ziel-Pacer-Ghost"
              >
                <option value="">Pacer: Aus</option>
                <option value="2.5">2.5 W/kg</option>
                <option value="3.0">3.0 W/kg</option>
                <option value="3.5">3.5 W/kg</option>
                <option value="4.0">4.0 W/kg</option>
                <option value="4.5">4.5 W/kg</option>
              </select>
            </div>
          </div>

          {/* Compact Workout Profile Preview OR Route Info */}
          {hasStructuredWorkout ? (
            <div style={{ marginTop: 2 }}>
              <WorkoutBars
                intervals={activeWorkout.intervals}
                height={58}
                elapsedSec={telemetry.elapsedSec}
                activeIntervalIndex={currentIntervalIndex}
              />
            </div>
          ) : (
            <div
              className="mono"
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                fontSize: 12,
                color: 'var(--text-secondary)',
                marginTop: 'auto',
              }}
            >
              <span>
                <strong style={{ color: '#38bdf8' }}>{selectedRoute.distanceKm} km</strong> Distanz
              </span>
              <span>
                <strong style={{ color: '#4ade80' }}>{selectedRoute.elevationGainM} hm</strong> Aufstieg
              </span>
              <span>
                Ø <strong>{selectedRoute.avgGradePct} %</strong> · Max {selectedRoute.maxGradePct} %
              </span>
            </div>
          )}

          {(() => {
            const fuel = computeRideFuelingAdvice(
              isFreeRide ? 60 : activeWorkout.durationMin,
              isFreeRide ? 'Free' : activeWorkout.category,
              isFreeRide ? 45 : activeWorkout.tss
            );
            return (
              <div
                style={{
                  padding: '8px 11px',
                  borderRadius: 9,
                  background: 'rgba(56, 189, 248, 0.06)',
                  border: '1px solid rgba(56, 189, 248, 0.2)',
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.4,
                }}
              >
                <strong style={{ color: '#38bdf8' }}>Fueling:</strong>{' '}
                <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                  {fuel.headline}
                </span>{' '}
                — {fuel.tip}
              </div>
            );
          })()}
        </div>
      </section>

      {/* Primary Launch Bar -> Opens Fullscreen Pro HUD directly! */}
      <section
        className="surface-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          padding: '16px 20px',
          borderColor: 'rgba(56, 189, 248, 0.38)',
          background: 'linear-gradient(135deg, rgba(14, 165, 233, 0.12), rgba(15, 23, 42, 0.85))',
        }}
      >
        <div>
          <strong style={{ fontSize: 15.5, display: 'block' }}>
            {isFreeRide ? `Freie Fahrt · ${selectedRoute.name}` : `${activeWorkout.title} · ${selectedRoute.name}`}
          </strong>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {isRunning
              ? `Fahrt läuft (${formatDuration(telemetry.elapsedSec)}) — klicke zum Zurückkehren ins Profi-HUD.`
              : telemetry.elapsedSec > 0
              ? `Fahrt pausiert bei ${formatDuration(telemetry.elapsedSec)} — im Profi-HUD fortsetzen oder beenden.`
              : 'Startet direkt im Vollbild-Profi-HUD mit 3D-Satellitenkarte, Zwift-Phasen & Live-Voice-Coach.'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="btn-ride-play-pause"
            type="button"
            className="btn btn-primary btn-lg"
            style={{ padding: '12px 24px', fontSize: 15 }}
            onClick={() => {
              unlockCoachAudio();
              autoPausedRef.current = false;
              zeroPowerSecRef.current = 0;
              if (!isRunning) {
                const shouldWaitForPedal =
                  !isSimulator &&
                  telemetry.elapsedSec === 0 &&
                  telemetry.powerWatts < 15 &&
                  telemetry.cadenceRpm < 15;
                if (shouldWaitForPedal) {
                  waitingForPedalRef.current = true;
                  setWaitingForPedal(true);
                } else {
                  waitingForPedalRef.current = false;
                  setWaitingForPedal(false);
                  setIsRunning(true);
                }
              }
              setKinoHud(true);
            }}
          >
            <Play size={17} />
            {isRunning
              ? 'Profi-HUD öffnen'
              : telemetry.elapsedSec > 0
              ? 'Fortsetzen (Profi-HUD)'
              : 'Fahrt starten (Profi-HUD)'}
          </button>

          {telemetry.elapsedSec > 0 && (
            <button id="btn-ride-finish" type="button" className="btn btn-danger" onClick={handleRequestFinish}>
              <Square size={14} />
              Beenden
            </button>
          )}
        </div>
      </section>

      {/* Fullscreen Zwift-Grade Pro HUD (mounted only when HUD is active!) */}
      {kinoHud && (
        <GoogleRouteStage
          route={selectedRoute}
          currentDistanceKm={telemetry.distanceKm}
          currentGradePct={telemetry.currentGradePct}
          effectiveGradePct={effectiveGradePct}
          controlMode={mode}
          isFreeRide={isFreeRide}
          apiKey={googleMapsApiKey}
          viewMode={mapViewMode}
          onChangeViewMode={setMapViewMode}
          kinoHud={kinoHud}
          onChangeKinoHud={setKinoHud}
          compact={hasStructuredWorkout}
          ghosts={liveGhosts}
          kmStats={kmStats}
          coachBannerText={coachBannerText}
          liveSegmentHud={liveSegmentHud}
          hudWorkout={hudWorkoutProgress}
          workoutCompleteOverlay={workoutCompleteOverlay}
          onResolvedRoute={(snapped) =>
            setSnappedRouteMap((prev) => ({ ...prev, [snapped.id]: snapped }))
          }
          hudTelemetry={{
            powerWatts: telemetry.powerWatts,
            targetWatts: hasStructuredWorkout ? targetWatts : 0,
            plannedTargetWatts: hasStructuredWorkout ? plannedTargetWatts : 0,
            ergBiasPct,
            hrGuardAuto,
            z2HrCeiling,
            hrGuardDownCount,
            heartRateBpm: telemetry.heartRateBpm,
            cadenceRpm: telemetry.cadenceRpm,
            speedKmh: telemetry.speedKmh,
            distanceKm: telemetry.distanceKm,
            elevationGainM: Math.round(telemetry.elevationGainM),
            elapsedSec: telemetry.elapsedSec,
            isRunning,
            waitingForPedal,
            audioEnabled: audioCoachEnabled,
            coachListening: coachVoiceListening,
            coachThinking: coachVoiceThinking,
            speechSupported: isSpeechRecognitionSupported(),
            onTogglePlay: () => {
              unlockCoachAudio();
              waitingForPedalRef.current = false;
              setWaitingForPedal(false);
              autoPausedRef.current = false;
              zeroPowerSecRef.current = 0;
              setIsRunning((r) => !r);
            },
            onToggleAudio: () => {
              if (audioCoachEnabled) {
                stopCoachSpeech();
              } else {
                unlockCoachAudio();
              }
              setAudioCoachEnabled((v) => !v);
            },
            onAskCoachVoice: () => {
              unlockCoachAudio();
              handleAskCoachVoice();
            },
            onRequestFinish: handleRequestFinish,
          }}
          hudWorkoutSlot={
            hasStructuredWorkout ? (
              <WorkoutBars
                intervals={activeWorkout.intervals}
                height={46}
                elapsedSec={telemetry.elapsedSec}
                activeIntervalIndex={currentIntervalIndex}
              />
            ) : undefined
          }
        />
      )}

      {/* Post-Ride Physiology, Auto-eFTP & Strava Export Bar */}
      {lastSavedRide && (
        <section
          className="surface-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="card-title">Abgeschlossene Einheit: {lastSavedRide.activity.title}</div>
              <div className="card-meta mono">
                {lastSavedRide.activity.durationMin} min · Ø {lastSavedRide.activity.avgPower} W ·{' '}
                {lastSavedRide.activity.tss} TSS · EF {lastSavedRide.activity.efficiencyFactor ?? '–'} · Pulsdrift{' '}
                {lastSavedRide.activity.aerobicDecouplingPct ?? 0} %
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => downloadTcxFile(lastSavedRide.activity.title, lastSavedRide.tcx)}
              >
                <Download size={14} />
                TCX herunterladen
              </button>
              {lastSavedRide.activity.stravaSynced &&
              /^\d+$/.test(lastSavedRide.activity.stravaActivityId || '') ? (
                <a
                  href={`https://www.strava.com/activities/${lastSavedRide.activity.stravaActivityId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-strava btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <Share2 size={14} />
                  Auf Strava öffnen ↗
                </a>
              ) : (
                <button
                  id="btn-send-strava"
                  className="btn btn-strava btn-sm"
                  onClick={handleSendToStrava}
                  disabled={stravaUploading || lastSavedRide.activity.stravaSynced}
                >
                  <Share2 size={14} />
                  {lastSavedRide.activity.stravaSynced
                    ? 'Auf Strava gesendet ✓'
                    : stravaUploading
                    ? 'Sende an Strava...'
                    : stravaLiveConnected
                    ? 'Direkt an Strava senden'
                    : 'Strava verbinden'}
                </button>
              )}
            </div>
          </div>

          {/* Smart HF-Guard Adjustment Log (if HF-Guard stepped in during the ride) */}
          {lastSavedRide.activity.hrGuardEvents &&
            lastSavedRide.activity.hrGuardEvents.length > 0 &&
            (() => {
              const events = lastSavedRide.activity.hrGuardEvents;
              const downCount = events.filter((e) => e.direction === 'down').length;
              const upCount = events.filter((e) => e.direction === 'up').length;
              const minPct =
                lastSavedRide.activity.ergBiasMinPct ?? Math.min(...events.map((e) => e.toBiasPct));
              return (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    fontSize: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontWeight: 700,
                      color: '#fcd34d',
                    }}
                  >
                    <ShieldCheck size={14} />
                    Smart HF-Guard aktiv: {downCount}× Watt gesenkt
                    {upCount > 0 ? ` · ${upCount}× wieder erhöht` : ''} (tiefster Stand: {minPct} %)
                  </div>
                  <div className="mono" style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    {events.map((ev, idx) => (
                      <div key={`${ev.elapsedSec}-${idx}`}>
                        Min {Math.max(1, Math.round(ev.elapsedSec / 60))}
                        {ev.intervalName ? ` · ${ev.intervalName}` : ''}:{' '}
                        <strong style={{ color: ev.direction === 'down' ? '#fcd34d' : '#86efac' }}>
                          {ev.fromWatts} W → {ev.toWatts} W ({ev.toBiasPct} %)
                        </strong>{' '}
                        bei {ev.hrBpm} bpm (Z2-Limit {ev.hrCeilingBpm})
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

          {/* 1-Click Subjective Feel (RPE) -> feeds Gemini Coach & FTP readiness */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontSize: 12.5 }}>
              <strong>Wie haben sich die Beine angefühlt?</strong>{' '}
              <span style={{ color: 'var(--text-tertiary)' }}>(hilft deinem Coach bei der Steuerung)</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {RPE_OPTIONS.map((opt) => {
                const active = lastSavedRide.activity.rpe === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`btn btn-sm ${active ? 'btn-accent' : 'btn-secondary'}`}
                    style={
                      active
                        ? { borderColor: opt.color, color: opt.color, background: `${opt.color}22` }
                        : undefined
                    }
                    onClick={() => {
                      const updated: RideActivity = { ...lastSavedRide.activity, rpe: opt.value };
                      onSaveActivity(updated);
                      setLastSavedRide({ ...lastSavedRide, activity: updated });
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {lastSavedRide.detectedNewFtp && onUpdateFtp && (
            <div className="notice-banner" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
              <div>
                <strong>Neue eFTP erkannt: {lastSavedRide.detectedNewFtp} W</strong>{' '}
                <span style={{ color: 'var(--text-secondary)' }}>
                  ({lastSavedRide.detectionSource} · bisher {profile.ftp} W)
                </span>
              </div>
              <button
                className="btn btn-accent btn-sm"
                disabled={lastSavedRide.ftpAccepted}
                onClick={() => {
                  const ftpSource = lastSavedRide.detectionSource?.toLowerCase().includes('ramp')
                    ? 'ramp'
                    : '20min';
                  onUpdateFtp(lastSavedRide.detectedNewFtp!, ftpSource);
                  setLastSavedRide({ ...lastSavedRide, ftpAccepted: true });
                  setStatusMessage(`Neue FTP (${lastSavedRide.detectedNewFtp} W) erfolgreich übernommen!`);
                }}
              >
                {lastSavedRide.ftpAccepted ? 'Neue FTP übernommen ✓' : `FTP auf ${lastSavedRide.detectedNewFtp} W aktualisieren`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Confirmation Modal for Early or Short Ride Termination */}
      {showFinishConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Training beenden bestätigen"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'rgba(6, 8, 12, 0.78)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            className="surface-card"
            style={{
              maxWidth: 440,
              width: '100%',
              maxHeight: 'calc(100dvh - 24px)',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              borderColor: 'rgba(245, 158, 11, 0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <AlertTriangle size={20} color="#f59e0b" />
              <strong style={{ fontSize: 16 }}>Training wirklich beenden?</strong>
            </div>

            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {telemetry.elapsedSec < 300 ? (
                <>
                  Diese Fahrt ist erst <strong className="mono">{formatDuration(telemetry.elapsedSec)}</strong> lang (
                  <span className="mono">{telemetry.distanceKm.toFixed(1)} km</span>). Möchtest du so eine kurze Einheit
                  überhaupt in deiner Trainings-Historie speichern oder lieber verwerfen?
                </>
              ) : (
                <>
                  Dein Workout ist noch nicht fertig (noch{' '}
                  <strong className="mono">{formatDuration(workoutRemainingSec)}</strong> übrig · bisher{' '}
                  <span className="mono">{formatDuration(telemetry.elapsedSec)}</span> /{' '}
                  <span className="mono">{telemetry.distanceKm.toFixed(1)} km</span>). Was möchtest du tun?
                </>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShowFinishConfirm(false);
                  setIsRunning(true);
                }}
              >
                <Play size={15} />
                Weiterfahren
              </button>

              <button
                type="button"
                className="btn btn-accent"
                onClick={handleFinishRide}
              >
                <Square size={14} />
                Trotzdem beenden & speichern
              </button>

              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDiscardRide}
              >
                Verwerfen (nicht speichern)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
