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
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Mountain,
  Pause,
  Play,
  Plus,
  Share2,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Square,
  Upload,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { getPowerZone, VIRTUAL_ROUTES, ZONE_META } from '../data/mockData';
import { ftmsController, getBluetoothSupport } from '../services/bluetooth/ftms';
import {
  computeVirtualShiftEffectiveGrade,
  DEFAULT_VIRTUAL_GEAR,
  getVirtualGear,
  VIRTUAL_GEARS,
} from '../services/bluetooth/virtualShifting';
import {
  computeRidePhysiology,
  getKarvonenHrZones,
  getKarvonenZoneForBpm,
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
} from '../services/voice/voiceService';
import type { RecordedTrackpoint } from '../services/strava/activityExport';
import type {
  LiveTelemetry,
  RideActivity,
  RiderProfile,
  RoutePoint,
  StructuredWorkout,
  TrainerControlMode,
  VirtualRoute,
} from '../types/cycling';
import { getRoutePointAtDistance } from '../services/routes/routeMath';
import { GoogleRouteStage, type MapVisualMode } from './GoogleRouteStage';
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
  activeWorkout: StructuredWorkout;
  workouts: StructuredWorkout[];
  isTodayRestDay?: boolean;
  todayKey?: string;
  googleMapsApiKey: string;
  customRoutes: VirtualRoute[];
  onUpdateCustomRoutes: (updater: (prev: VirtualRoute[]) => VirtualRoute[]) => void;
  trainerLabel: string;
  trainerConnected: boolean;
  onTrainerStateChange: (label: string, connected: boolean) => void;
  onSelectWorkout: (workout: StructuredWorkout) => void;
  onSaveActivity: (activity: RideActivity) => void;
  onUpdateFtp?: (newFtp: number) => void;
  onRideActiveChange?: (summary: LiveRideSummary) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseSimpleGpx(xmlText: string, fileName: string): VirtualRoute | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const trkpts = Array.from(doc.querySelectorAll('trkpt'));
    if (trkpts.length < 2) return null;

    const step = Math.max(1, Math.floor(trkpts.length / 90));
    const sampled = trkpts.filter((_, idx) => idx % step === 0 || idx === trkpts.length - 1);
    const points: RoutePoint[] = [];
    let totalKm = 0;
    let elevGain = 0;
    let maxGrade = 0;

    const haversine = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const R = 6371;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLng = ((lng2 - lng1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    sampled.forEach((el, idx) => {
      const lat = parseFloat(el.getAttribute('lat') || '0');
      const lng = parseFloat(el.getAttribute('lon') || '0');
      const eleM = Math.round(parseFloat(el.querySelector('ele')?.textContent || '500'));
      if (idx === 0) {
        points.push({ lat, lng, eleM, distKm: 0, gradePct: 0 });
      } else {
        const prev = points[points.length - 1];
        const segKm = Math.max(0.02, haversine(prev.lat, prev.lng, lat, lng));
        totalKm += segKm;
        const dEle = eleM - prev.eleM;
        if (dEle > 0) elevGain += dEle;
        const gradePct = Number(Math.max(-12, Math.min(18, (dEle / (segKm * 1000)) * 100)).toFixed(1));
        if (gradePct > maxGrade) maxGrade = gradePct;
        points.push({ lat, lng, eleM, distKm: Number(totalKm.toFixed(2)), gradePct });
      }
    });

    const avgGradePct = Number(((elevGain / Math.max(100, totalKm * 1000)) * 100).toFixed(1));
    return {
      id: `gpx-${Date.now()}`,
      name: fileName.replace(/\.gpx$/i, ''),
      region: 'Importierte GPX-Strecke',
      distanceKm: Number(totalKm.toFixed(1)),
      elevationGainM: Math.round(elevGain),
      avgGradePct,
      maxGradePct: maxGrade,
      difficulty: avgGradePct > 6.5 ? 'HC-Pass' : avgGradePct > 3.5 ? 'Anspruchsvoll' : 'Moderat',
      points,
    };
  } catch {
    return null;
  }
}

export const CockpitPage: React.FC<CockpitPageProps> = ({
  profile,
  activeWorkout,
  workouts,
  isTodayRestDay = false,
  todayKey,
  googleMapsApiKey,
  customRoutes,
  onUpdateCustomRoutes,
  trainerLabel,
  trainerConnected,
  onTrainerStateChange,
  onSelectWorkout,
  onSaveActivity,
  onUpdateFtp,
  onRideActiveChange,
}) => {
  const btSupport = useMemo(() => getBluetoothSupport(), []);
  const [mode, setMode] = useState<TrainerControlMode>('erg');
  const [mapViewMode, setMapViewMode] = useState<MapVisualMode>('satellite');
  const routes = useMemo(() => [...customRoutes, ...VIRTUAL_ROUTES], [customRoutes]);
  const [userSelectedRouteId, setUserSelectedRouteId] = useState<string | null>(null);

  const autoRouteId = useMemo(() => {
    if (activeWorkout.category === 'Recovery' || activeWorkout.category === 'Endurance') {
      return 'route-zuerichsee';
    }
    if (activeWorkout.category === 'VO2 Max') {
      return 'route-furka';
    }
    return 'route-gotthard';
  }, [activeWorkout.category]);

  const selectedRoute = useMemo(() => {
    const targetId = userSelectedRouteId ?? autoRouteId;
    return routes.find((r) => r.id === targetId) ?? routes[0];
  }, [routes, userSelectedRouteId, autoRouteId]);

  const [focusMode, setFocusMode] = useState(false);
  const [audioCoachEnabled, setAudioCoachEnabled] = useState(true);
  const [autoPauseEnabled, setAutoPauseEnabled] = useState(true);
  const autoPausedRef = useRef(false);
  const zeroPowerSecRef = useRef(0);
  const [recoverableRide, setRecoverableRide] = useState<RideAutosaveSnapshot | null>(() => loadRideAutosave());
  const [voiceListening, setVoiceListening] = useState(false);
  const stopCockpitVoiceRef = useRef<(() => void) | null>(null);
  const speechSupported = isSpeechRecognitionSupported();
  const [builderMode, setBuilderMode] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isSimulator, setIsSimulator] = useState(false);
  const [hrSensorName, setHrSensorName] = useState<string | null>(null);
  const [zwiftCtrlName, setZwiftCtrlName] = useState<string | null>(null);
  const [ergBiasPct, setErgBiasPct] = useState(100);
  const [hrGuardAuto, setHrGuardAuto] = useState(true);
  const [virtualGear, setVirtualGear] = useState<number>(DEFAULT_VIRTUAL_GEAR);
  const [trainerDifficultyPct, setTrainerDifficultyPct] = useState<number>(75);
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

  const [liveStats, setLiveStats] = useState({
    power3s: 0,
    avgPower: 0,
    maxPower: 0,
    normalizedPower: 0,
    intensityFactor: 0,
    liveTss: 0,
    avgHr: 0,
    maxHr: 0,
    workKj: 0,
    efficiencyFactor: 0,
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
    if (mode !== 'sim' || builderMode) return;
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
  }, [mode, builderMode, handleShiftGear]);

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

  const targetWatts = Math.round(
    profile.ftp * (currentInterval?.targetFtpPct ?? 0.6) * (ergBiasPct / 100)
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

  const currentGearMeta = useMemo(() => getVirtualGear(virtualGear), [virtualGear]);

  // Push ERG target power or SIM virtual-shifted grade to real FTMS smart trainer
  useEffect(() => {
    if (!trainerConnected || isSimulator || !isRunning) return;
    if (mode === 'erg') {
      ftmsController.setTargetPower(targetWatts);
    } else {
      ftmsController.setSimulationGrade(effectiveGradePct);
    }
  }, [trainerConnected, isSimulator, isRunning, mode, targetWatts, effectiveGradePct]);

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

        let currentAltitudeM = 500;
        if (mode === 'sim') {
          const currentRp = getRoutePointAtDistance(selectedRoute.points, prev.distanceKm);
          grade = currentRp.gradePct;
          currentAltitudeM = currentRp.eleM;
        }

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

        // Realistic road-cycling physics (Martin et al. / Zwift-equivalent model)
        const speedKmh = calculateRealisticSpeedKmh({
          powerWatts: power,
          gradePct: mode === 'sim' ? grade : 0,
          riderWeightKg: profile.weightKg,
          riderHeightCm: profile.heightCm,
          altitudeM: currentAltitudeM,
        });
        const deltaKm = speedKmh / 3600;
        const nextDistKm = Number((prev.distanceKm + deltaKm).toFixed(3));
        const deltaEleM = mode === 'sim' && grade > 0 ? deltaKm * 1000 * (grade / 100) : 0;

        // Record trackpoint for Strava TCX export
        const rp =
          mode === 'sim' ? getRoutePointAtDistance(selectedRoute.points, nextDistKm) : undefined;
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
        const slice3 = recentPower30Ref.current.slice(-3);
        const power3s = Math.round(slice3.reduce((s, v) => s + v, 0) / Math.max(1, slice3.length));
        const avg30 =
          recentPower30Ref.current.reduce((s, v) => s + v, 0) /
          Math.max(1, recentPower30Ref.current.length);
        rolling30Pow4SumRef.current += Math.pow(avg30, 4);
        rolling30CountRef.current += 1;

        const avgPower = Math.round(powerSumRef.current / sampleCountRef.current);
        const avgHr = Math.round(hrSumRef.current / sampleCountRef.current);
        const np = Math.round(Math.pow(rolling30Pow4SumRef.current / rolling30CountRef.current, 0.25));
        const intensityFactor = Number((np / Math.max(1, profile.ftp)).toFixed(2));
        const liveTss = Math.round(
          ((nextElapsed * np * intensityFactor) / (Math.max(1, profile.ftp) * 3600)) * 100
        );
        const workKj = Math.round(powerSumRef.current / 1000);
        const ef = avgHr > 0 ? Number((np / avgHr).toFixed(2)) : 0;

        setLiveStats({
          power3s,
          avgPower,
          maxPower: maxPowerRef.current,
          normalizedPower: np,
          intensityFactor,
          liveTss,
          avgHr,
          maxHr: maxHrRef.current,
          workKj,
          efficiencyFactor: ef,
        });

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
          if (autoPausedRef.current && (sample.powerWatts ?? 0) >= 20) {
            autoPausedRef.current = false;
            zeroPowerSecRef.current = 0;
            setIsRunning(true);
            setStatusMessage('Auto-Pause beendet — Fahrt läuft weiter.');
          }
          setTelemetry((prev) => ({
            ...prev,
            powerWatts: sample.powerWatts ?? prev.powerWatts,
            cadenceRpm: sample.cadenceRpm ?? prev.cadenceRpm,
            speedKmh: sample.speedKmh ?? prev.speedKmh,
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

  const handleRestoreRide = () => {
    if (!recoverableRide) return;
    setMode(recoverableRide.mode);
    const matchingWo = workouts.find((w) => w.id === recoverableRide.workoutId);
    if (matchingWo) onSelectWorkout(matchingWo);
    if (routes.some((r) => r.id === recoverableRide.routeId)) {
      setUserSelectedRouteId(recoverableRide.routeId);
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

  const handleSkipInterval = () => {
    let acc = 0;
    for (let i = 0; i <= currentIntervalIndex; i++) {
      acc += activeWorkout.intervals[i].durationSec;
    }
    setTelemetry((prev) => ({ ...prev, elapsedSec: acc }));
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
      stopCockpitVoiceRef.current?.();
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

  // Hands-free Voice Commands directly inside the Live Ride Cockpit
  const handleToggleCockpitVoice = () => {
    if (voiceListening) {
      stopCockpitVoiceRef.current?.();
      setVoiceListening(false);
      return;
    }
    stopCoachSpeech();
    setVoiceListening(true);
    stopCockpitVoiceRef.current = startVoiceListening({
      onFinal: (spoken) => {
        setVoiceListening(false);
        const lower = spoken.toLowerCase();
        if (lower.includes('leichter') || lower.includes('weniger') || lower.includes('runter')) {
          if (mode === 'erg') {
            setErgBiasPct((b) => Math.max(70, b - 5));
            const msg = 'Verstanden, ich senke den ERG-Widerstand um 5 Prozent.';
            setStatusMessage(`Sprachbefehl ("${spoken}"): ${msg}`);
            if (audioCoachEnabled) speakCoachText(msg);
          } else {
            handleShiftGear(-1);
            if (audioCoachEnabled) speakCoachText('Einen Gang leichter geschaltet.');
          }
        } else if (lower.includes('härter') || lower.includes('mehr') || lower.includes('schwerer') || lower.includes('hoch')) {
          if (mode === 'erg') {
            setErgBiasPct((b) => Math.min(130, b + 5));
            const msg = 'Stark! Ich erhöhe den ERG-Widerstand um 5 Prozent.';
            setStatusMessage(`Sprachbefehl ("${spoken}"): ${msg}`);
            if (audioCoachEnabled) speakCoachText(msg);
          } else {
            handleShiftGear(1);
            if (audioCoachEnabled) speakCoachText('Einen Gang schwerer geschaltet.');
          }
        } else if (lower.includes('nächstes') || lower.includes('überspring')) {
          handleSkipInterval();
          const msg = 'Springe zum nächsten Intervall.';
          setStatusMessage(`Sprachbefehl ("${spoken}"): ${msg}`);
          if (audioCoachEnabled) speakCoachText(msg);
        } else if (lower.includes('pause') || lower.includes('stopp')) {
          setIsRunning(false);
          const msg = 'Fahrt pausiert. Trink einen Schluck!';
          setStatusMessage(`Sprachbefehl ("${spoken}"): ${msg}`);
          if (audioCoachEnabled) speakCoachText(msg);
        } else if (lower.includes('weiter') || lower.includes('start')) {
          setIsRunning(true);
          const msg = 'Weiter geht es, sauber treten!';
          setStatusMessage(`Sprachbefehl ("${spoken}"): ${msg}`);
          if (audioCoachEnabled) speakCoachText(msg);
        } else {
          const summaryMsg = `Aktuell ${telemetry.powerWatts} Watt bei ${telemetry.heartRateBpm} Puls und ${telemetry.cadenceRpm} Trittfrequenz. Noch ${formatDuration(
            intervalRemainingSec
          )} in diesem Intervall.`;
          setStatusMessage(`Coach-Antwort auf "${spoken}": ${summaryMsg}`);
          if (audioCoachEnabled) speakCoachText(summaryMsg);
        }
      },
      onEnd: () => setVoiceListening(false),
      onError: (err) => {
        setStatusMessage(err);
        setVoiceListening(false);
      },
    });
  };

  // Smart Z2 HF-Guard 2.0:
  // 1) 120s HR-Recovery cooldown after any hard interval (zone >= 3)
  // 2) Uses 30s smoothed HR; waits 60s above (z2HrCeiling + 3) before stepping down -3%
  // 3) Gently steps back up +3% (max 100%) after 90s at least 5 bpm below z2HrCeiling
  const currentZoneNum = currentInterval?.zone ?? 3;
  const [hrRecoveryRemainingSec, setHrRecoveryRemainingSec] = useState(0);
  const [highHrCountdownSec, setHighHrCountdownSec] = useState(60);

  const isZ2HrHigh =
    mode === 'erg' &&
    isRunning &&
    currentZoneNum <= 2 &&
    hrRecoveryRemainingSec === 0 &&
    hr30sAvg > z2HrCeiling + 3;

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
      const t = window.setTimeout(() => setHrRecoveryRemainingSec(0), 0);
      return () => window.clearTimeout(t);
    }

    const secSinceHard = telemetry.elapsedSec - lastHardIntervalEndSecRef.current;
    const recoveryRem =
      lastHardIntervalEndSecRef.current > 0 && secSinceHard >= 0 && secSinceHard < 120
        ? 120 - secSinceHard
        : 0;

    if (recoveryRem > 0) {
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
      const t = window.setTimeout(() => setHrRecoveryRemainingSec(recoveryRem), 0);
      return () => window.clearTimeout(t);
    }

    if (hr30sAvg > z2HrCeiling + 3) {
      highHrSecondsRef.current += 1;
      lowHrSecondsRef.current = 0;
      const remaining = Math.max(1, 60 - highHrSecondsRef.current);
      if (hrGuardAuto && highHrSecondsRef.current >= 60 && ergBiasPct > 79) {
        highHrSecondsRef.current = 0;
        const nextBias = Math.max(79, ergBiasPct - 3);
        const t = window.setTimeout(() => {
          setHrRecoveryRemainingSec(0);
          setHighHrCountdownSec(60);
          setErgBiasPct(nextBias);
          setStatusMessage(
            `Smart HF-Guard: 30s-Ø-Puls 60s über Z2-Limit (${z2HrCeiling} bpm) — ERG sanft auf ${nextBias} % (−3 %) gesenkt.`
          );
        }, 0);
        return () => window.clearTimeout(t);
      }
      const t = window.setTimeout(() => {
        setHrRecoveryRemainingSec(0);
        setHighHrCountdownSec(remaining);
      }, 0);
      return () => window.clearTimeout(t);
    } else if (ergBiasPct < 100 && hr30sAvg <= z2HrCeiling - 5) {
      lowHrSecondsRef.current += 1;
      highHrSecondsRef.current = 0;
      if (hrGuardAuto && lowHrSecondsRef.current >= 90) {
        lowHrSecondsRef.current = 0;
        const nextBias = Math.min(100, ergBiasPct + 3);
        const t = window.setTimeout(() => {
          setHrRecoveryRemainingSec(0);
          setHighHrCountdownSec(60);
          setErgBiasPct(nextBias);
          setStatusMessage(
            `Smart HF-Guard: Puls stabil unter Z2-Limit — ERG sanft wieder auf ${nextBias} % (+3 %) erhöht.`
          );
        }, 0);
        return () => window.clearTimeout(t);
      }
    } else {
      highHrSecondsRef.current = 0;
      lowHrSecondsRef.current = 0;
    }

    const t = window.setTimeout(() => {
      setHrRecoveryRemainingSec(0);
      setHighHrCountdownSec(60);
    }, 0);
    return () => window.clearTimeout(t);
  }, [
    telemetry.elapsedSec,
    mode,
    isRunning,
    currentZoneNum,
    hr30sAvg,
    hrGuardAuto,
    ergBiasPct,
    z2HrCeiling,
  ]);

  const handleFinishRide = () => {
    setIsRunning(false);
    autoPausedRef.current = false;
    zeroPowerSecRef.current = 0;
    localStorage.removeItem(RIDE_AUTOSAVE_KEY);
    setRecoverableRide(null);

    const count = Math.max(1, sampleCountRef.current);
    const avgPower = Math.round(powerSumRef.current / count);
    const avgHr = Math.round(hrSumRef.current / count);
    const durationMin = Math.max(1, Math.round(telemetry.elapsedSec / 60));
    const intensity = avgPower / Math.max(1, profile.ftp);
    const tss = Math.max(1, Math.round(((telemetry.elapsedSec * avgPower * intensity) / (profile.ftp * 3600)) * 100));

    const isRampTest =
      mode === 'erg' &&
      (activeWorkout.id.toLowerCase().includes('ramp') || /ramp/i.test(activeWorkout.title));
    const phys = computeRidePhysiology(trackpointsRef.current, profile.ftp, isRampTest);

    const title = mode === 'erg' ? activeWorkout.title : selectedRoute.name;
    const activity: RideActivity = {
      id: `act-${Date.now()}`,
      date: new Date().toLocaleDateString('de-CH'),
      isoDate: new Date().toISOString().slice(0, 10),
      title,
      mode,
      durationMin,
      distanceKm: Number(telemetry.distanceKm.toFixed(1)),
      elevationM: Math.round(telemetry.elevationGainM),
      avgPower,
      normalizedPower: Math.round(avgPower * 1.04),
      avgHr,
      tss,
      efficiencyFactor: phys.efficiencyFactor,
      aerobicDecouplingPct: phys.aerobicDecouplingPct,
      stravaSynced: false,
    };

    const tcx = buildStravaTcx(
      title,
      trackpointsRef.current,
      mode === 'sim' ? selectedRoute.points : undefined
    );
    onSaveActivity(activity);
    setLastSavedRide({
      activity,
      tcx,
      detectedNewFtp: phys.detectedNewFtp,
      detectionSource: phys.detectionSource,
      ftpAccepted: false,
    });
    setStatusMessage(
      `Fahrt "${title}" gespeichert (${durationMin} min · Ø ${avgPower} W · EF ${phys.efficiencyFactor} · Drift ${phys.aerobicDecouplingPct} %).`
    );
  };

  const handleSendToStrava = async () => {
    if (!lastSavedRide) return;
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
        res.mode === 'live'
          ? 'Erfolgreich direkt an Strava übertragen!'
          : 'Strava-Sync im Demo-Modus bestätigt (für Live-Upload einfach Strava OAuth in den Einstellungen verbinden).'
      );
    } catch (err: any) {
      setStatusMessage(err?.message || 'Strava-Upload fehlgeschlagen.');
    } finally {
      setStravaUploading(false);
    }
  };

  const handleGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseSimpleGpx(text, file.name);
    if (parsed) {
      onUpdateCustomRoutes((prev) => [parsed, ...prev]);
      setUserSelectedRouteId(parsed.id);
      setBuilderMode(false);
      setStatusMessage(`GPX-Route "${parsed.name}" (${parsed.distanceKm} km, ${parsed.elevationGainM} hm) geladen & in der Cloud gespeichert.`);
    } else {
      setStatusMessage('Konnte GPX-Datei nicht lesen. Bitte gültige GPX-Track-Datei wählen.');
    }
    e.target.value = '';
  };

  const handleRouteCreated = (newRoute: VirtualRoute) => {
    onUpdateCustomRoutes((prev) => [newRoute, ...prev]);
    setUserSelectedRouteId(newRoute.id);
    setTelemetry((p) => ({
      ...p,
      distanceKm: 0,
      elevationGainM: 0,
      currentGradePct: newRoute.points[0]?.gradePct ?? 0,
    }));
    setStatusMessage(
      `Eigene Google-Route "${newRoute.name}" berechnet (${newRoute.distanceKm} km · ${newRoute.elevationGainM} hm · Ø ${newRoute.avgGradePct} %) und in der Cloud gespeichert!`
    );
  };

  const currentZone = getPowerZone(telemetry.powerWatts, profile.ftp);
  const zoneInfo = ZONE_META[currentZone];

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">Live-Ride Cockpit</h1>
          <p className="page-subtitle">
            KICKR CORE & Tacx NEO (FTMS), Zwift Ride Virtual Shifting (24 Gänge) und 3D-Steigungsrouten.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="btn-toggle-focus-mode"
            className={`btn btn-sm ${focusMode ? 'btn-accent' : 'btn-secondary'}`}
            onClick={() => setFocusMode((v) => !v)}
            title="Blendet Verbindungsleisten aus, damit alle Live-Werte auf einen Bildschirm passen"
          >
            {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {focusMode ? 'Normalansicht' : 'Fokus-Modus'}
          </button>

          <div className="cockpit-mode-tabs" role="tablist">
            <button
              id="tab-mode-erg"
              role="tab"
              aria-selected={mode === 'erg'}
              className={`cockpit-mode-tab ${mode === 'erg' ? 'active' : ''}`}
              onClick={() => {
                setMode('erg');
                setBuilderMode(false);
              }}
            >
              <Zap size={14} />
              ERG Workout
            </button>
            <button
              id="tab-mode-sim"
              role="tab"
              aria-selected={mode === 'sim'}
              className={`cockpit-mode-tab ${mode === 'sim' ? 'active' : ''}`}
              onClick={() => setMode('sim')}
            >
              <Mountain size={14} />
              3D-Strecke (SIM)
            </button>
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
            <button type="button" className="btn btn-accent btn-sm" onClick={handleRestoreRide}>
              Fahrt fortsetzen
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDiscardRecovery}>
              Verwerfen
            </button>
          </div>
        </div>
      )}

      {/* iOS / Web Bluetooth Info Banner */}
      {!focusMode && !btSupport.supported && (
        <div className="notice-banner warn">
          <AlertTriangle size={18} color="#f59e0b" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Hinweis für iPhone / iPad & Browser:</strong> {btSupport.reason}
          </div>
        </div>
      )}

      {/* Trainer & Sensor Connection Bar */}
      {!focusMode && (
        <section className="cockpit-controls">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              id="btn-connect-trainer"
              className="btn btn-secondary btn-sm"
              onClick={handleConnectTrainer}
              disabled={!btSupport.supported}
            >
              {trainerConnected ? <BluetoothConnected size={15} color="#22c55e" /> : <Bluetooth size={15} />}
              {trainerConnected ? trainerLabel : 'KICKR / Tacx verbinden'}
            </button>

            <button
              id="btn-connect-zwift"
              className="btn btn-secondary btn-sm"
              onClick={handleConnectZwiftController}
              disabled={!btSupport.supported}
              title="Zwift Ride Lenker-Schalthebel oder Zwift Click per Bluetooth verbinden"
            >
              <Gamepad2 size={15} color={zwiftCtrlName ? '#22c55e' : undefined} />
              {zwiftCtrlName ? zwiftCtrlName : 'Zwift Ride Schaltung'}
            </button>

            <button
              id="btn-connect-hr"
              className="btn btn-secondary btn-sm"
              onClick={handleConnectHr}
              disabled={!btSupport.supported}
            >
              <Heart size={14} color={hrSensorName ? '#ef4444' : undefined} />
              {hrSensorName ? hrSensorName : 'Whoop / HF-Gurt'}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {mode === 'erg' && (
              <select
                aria-label="Workout wählen"
                className="text-input"
                style={{ width: 'auto', maxWidth: 260, padding: '7px 10px', fontSize: 12.5 }}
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
                      {prefix}
                      {w.title} ({w.durationMin}m)
                    </option>
                  );
                })}
              </select>
            )}

            <select
              aria-label="Google Maps Strecke wählen"
              className="text-input"
              style={{ width: 'auto', maxWidth: 250, padding: '7px 10px', fontSize: 12.5 }}
              value={selectedRoute.id}
              onChange={(e) => {
                setUserSelectedRouteId(e.target.value);
                setBuilderMode(false);
                if (mode === 'sim') {
                  setTelemetry((p) => ({ ...p, distanceKm: 0, elevationGainM: 0 }));
                }
              }}
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.distanceKm} km · {r.avgGradePct} %)
                </option>
              ))}
            </select>

            <button
              id="btn-toggle-route-builder"
              className={`btn btn-sm ${builderMode ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => {
                setBuilderMode((b) => !b);
                if (mapViewMode === 'off') setMapViewMode('satellite');
              }}
            >
              <MapPin size={14} />
              {builderMode ? 'Planer schliessen' : 'Route planen'}
            </button>

            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} />
              GPX
              <input type="file" accept=".gpx" onChange={handleGpxUpload} style={{ display: 'none' }} />
            </label>
          </div>
        </section>
      )}

      {statusMessage && <div className="notice-banner">{statusMessage}</div>}

      {!focusMode && isTodayRestDay && mode === 'erg' && telemetry.elapsedSec === 0 && activeWorkout.id !== 'wo-free-ride-z2' && (
        <div
          className="notice-banner"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 12.5,
          }}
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

      {/* Primary Live Telemetry (4 Large High-Contrast Tiles) */}
      <section className="telemetry-grid" aria-label="Live-Telemetrie">
        <div className="telemetry-tile primary">
          <div className="telemetry-label">
            <span>Leistung (3s: {liveStats.power3s || telemetry.powerWatts} W)</span>
            <span className="tag" style={{ color: zoneInfo.color, borderColor: `${zoneInfo.color}44` }}>
              {zoneInfo.short} · {Math.round((telemetry.powerWatts / Math.max(1, profile.ftp)) * 100)} %
            </span>
          </div>
          <div className="telemetry-value">
            {telemetry.powerWatts}
            <span className="kpi-unit">W</span>
          </div>
          <div className="telemetry-sub">
            <span className="mono">{(telemetry.powerWatts / profile.weightKg).toFixed(2)} W/kg</span>
            <span className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {mode === 'erg' ? `Ziel ${targetWatts} W` : `Gang ${virtualGear} (${currentGearMeta.label})`}
            </span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>Herzfrequenz</span>
            {(() => {
              const kz = getKarvonenZoneForBpm(telemetry.heartRateBpm, profile.maxHr, profile.restingHrBaseline);
              return (
                <span className="tag" style={{ color: kz.color, borderColor: `${kz.color}44` }}>
                  HF-Z{kz.zone} · {Math.round((telemetry.heartRateBpm / Math.max(1, profile.maxHr)) * 100)} %
                </span>
              );
            })()}
          </div>
          <div className="telemetry-value">
            {telemetry.heartRateBpm}
            <span className="kpi-unit">bpm</span>
          </div>
          <div className="telemetry-sub">
            <span>Z2-Limit {z2HrCeiling} bpm</span>
            <span className="mono">Ø {liveStats.avgHr || telemetry.heartRateBpm} · Max {liveStats.maxHr || telemetry.heartRateBpm}</span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>Trittfrequenz</span>
            {mode === 'erg' ? (
              <span
                className="mono"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '1px 7px',
                  borderRadius: 999,
                  background:
                    telemetry.cadenceRpm > 0 &&
                    Math.abs(telemetry.cadenceRpm - (currentInterval?.cadenceTarget ?? 90)) <= 6
                      ? 'rgba(34, 197, 94, 0.18)'
                      : 'rgba(56, 189, 248, 0.16)',
                  color:
                    telemetry.cadenceRpm > 0 &&
                    Math.abs(telemetry.cadenceRpm - (currentInterval?.cadenceTarget ?? 90)) <= 6
                      ? '#4ade80'
                      : '#38bdf8',
                }}
              >
                Ziel {currentInterval?.cadenceTarget ?? 90} rpm
              </span>
            ) : (
              <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                {telemetry.speedKmh.toFixed(1)} km/h
              </span>
            )}
          </div>
          <div className="telemetry-value">
            {telemetry.cadenceRpm}
            <span className="kpi-unit">rpm</span>
          </div>
          <div className="telemetry-sub">
            <span>
              {mode === 'erg'
                ? telemetry.cadenceRpm === 0
                  ? 'Bereit zum Antreten'
                  : telemetry.cadenceRpm < (currentInterval?.cadenceTarget ?? 90) - 6
                  ? '↑ Etwas schneller treten'
                  : telemetry.cadenceRpm > (currentInterval?.cadenceTarget ?? 90) + 6
                  ? '↓ Etwas ruhiger / kraftvoller'
                  : '✓ Perfekte Kadenz'
                : `Steigung ${telemetry.currentGradePct.toFixed(1)} %`}
            </span>
            <span>{mode === 'sim' ? `Rolle ${effectiveGradePct.toFixed(1)} %` : `${telemetry.speedKmh.toFixed(1)} km/h`}</span>
          </div>
        </div>

        <div className="telemetry-tile">
          <div className="telemetry-label">
            <span>{mode === 'erg' ? 'Intervall-Restzeit' : 'Fahrtzeit'}</span>
            <span className="mono" style={{ color: 'var(--text-secondary)' }}>
              {mode === 'erg' ? `Gesamt ${formatDuration(telemetry.elapsedSec)}` : `${telemetry.distanceKm.toFixed(2)} km`}
            </span>
          </div>
          <div className="telemetry-value">
            {mode === 'erg' ? formatDuration(intervalRemainingSec) : formatDuration(telemetry.elapsedSec)}
          </div>
          <div className="telemetry-sub">
            <span className="mono">
              {mode === 'erg' ? `Noch ${formatDuration(workoutRemainingSec)}` : `${Math.round(telemetry.elevationGainM)} hm`}
            </span>
            <span className="mono">{telemetry.distanceKm.toFixed(2)} km</span>
          </div>
        </div>
      </section>

      {/* Pro 8-Cell Live Metrics Strip (All Cycling KPIs Visible at Once) */}
      <section className="pro-metrics-strip" aria-label="Erweiterte Live-Kennzahlen">
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Ø Watt</span>
          <span className="pro-metric-val">{liveStats.avgPower} W</span>
          <span className="pro-metric-sub">Max {liveStats.maxPower} W</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">NP (30s)</span>
          <span className="pro-metric-val" style={{ color: '#38bdf8' }}>{liveStats.normalizedPower} W</span>
          <span className="pro-metric-sub">FTP {profile.ftp} W</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">IF</span>
          <span className="pro-metric-val">{liveStats.intensityFactor.toFixed(2)}</span>
          <span className="pro-metric-sub">Intensität</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Live TSS</span>
          <span className="pro-metric-val" style={{ color: '#fbbf24' }}>{liveStats.liveTss}</span>
          <span className="pro-metric-sub">Ziel {activeWorkout.tss}</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Arbeit</span>
          <span className="pro-metric-val">{liveStats.workKj} kJ</span>
          <span className="pro-metric-sub">≈ {liveStats.workKj} kcal</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Live EF</span>
          <span className="pro-metric-val">{liveStats.efficiencyFactor.toFixed(2)}</span>
          <span className="pro-metric-sub">NP / Ø HF</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Distanz</span>
          <span className="pro-metric-val">{telemetry.distanceKm.toFixed(1)} km</span>
          <span className="pro-metric-sub">{telemetry.speedKmh.toFixed(1)} km/h</span>
        </div>
        <div className="pro-metric-cell">
          <span className="pro-metric-label">Höhenmeter</span>
          <span className="pro-metric-val">{Math.round(telemetry.elevationGainM)} m</span>
          <span className="pro-metric-sub">
            {mode === 'sim' ? `${telemetry.currentGradePct.toFixed(1)} %` : `ERG ${ergBiasPct} %`}
          </span>
        </div>
      </section>

      {/* Virtual 24-Speed Shifting + Grade Realism Bar (SIM Mode for Zwift Ride / Cog) */}
      {mode === 'sim' && !builderMode && (
        <section
          className="surface-card surface-card-tight"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 18,
            flexWrap: 'wrap',
          }}
        >
          {/* 24-Gear Virtual Shifter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                Virtuelle Schaltung (Zwift Ride / Cog)
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Übersetzung <span className="mono">{currentGearMeta.label}</span> · Tasten ↑/↓ oder Zwift-Hebel
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                id="btn-gear-down"
                className="btn btn-secondary btn-lg"
                onClick={() => handleShiftGear(-1)}
                disabled={virtualGear <= 1}
                aria-label="Runterschalten (leichterer Gang)"
                style={{ minWidth: 52 }}
              >
                <Minus size={18} />
              </button>

              <div
                style={{
                  minWidth: 84,
                  textAlign: 'center',
                  padding: '6px 12px',
                  borderRadius: 10,
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <div className="mono" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.1 }}>
                  {virtualGear}
                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontWeight: 500 }}>/24</span>
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Gang</div>
              </div>

              <button
                id="btn-gear-up"
                className="btn btn-secondary btn-lg"
                onClick={() => handleShiftGear(1)}
                disabled={virtualGear >= VIRTUAL_GEARS.length}
                aria-label="Hochschalten (schwererer Gang)"
                style={{ minWidth: 52 }}
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          {/* Trainer Difficulty / Grade Realism Slider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 240px', maxWidth: 360 }}>
            <SlidersHorizontal size={16} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Steigungs-Realismus</span>
                <strong className="mono" style={{ color: 'var(--accent-brand)' }}>
                  {trainerDifficultyPct} %
                </strong>
              </div>
              <input
                id="slider-trainer-difficulty"
                type="range"
                min={25}
                max={100}
                step={5}
                value={trainerDifficultyPct}
                onChange={(e) => setTrainerDifficultyPct(Number(e.target.value))}
                style={{ width: '100%', accentColor: '#38bdf8' }}
              />
            </div>
          </div>
        </section>
      )}

      {/* Smart Z2 HF-Guard 2.0 Status / Alert */}
      {hrRecoveryRemainingSec > 0 && (
        <div className="notice-banner" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span>
            <strong>HR-Recovery-Fenster aktiv ({hrRecoveryRemainingSec}s):</strong> Nach deinem harten Intervall
            pausiert der Z2 HF-Guard automatisch, damit dein Puls in Ruhe absinken kann.
          </span>
        </div>
      )}

      {isZ2HrHigh && (
        <div className="notice-banner warn" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={18} color="#f59e0b" />
            <span>
              <strong>30s-Ø-Puls über Z2-Limit ({hr30sAvg} bpm · Limit {z2HrCeiling} bpm):</strong>{' '}
              {hrGuardAuto
                ? `Auto-Senkung (−3 %) in ${highHrCountdownSec}s, falls Puls oben bleibt.`
                : 'Kühlung/Trinken prüfen oder ERG sanft absenken.'}
            </span>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setErgBiasPct((b) => Math.max(75, b - 3))}
          >
            ERG sofort −3 %
          </button>
        </div>
      )}

      {/* Google Maps 3D-Satellit / Street View / Route Planner (active in BOTH ERG & SIM) */}
      <GoogleRouteStage
        route={selectedRoute}
        currentDistanceKm={telemetry.distanceKm}
        currentGradePct={telemetry.currentGradePct}
        effectiveGradePct={effectiveGradePct}
        controlMode={mode}
        apiKey={googleMapsApiKey}
        viewMode={mapViewMode}
        onChangeViewMode={setMapViewMode}
        builderMode={builderMode}
        onRouteCreated={handleRouteCreated}
        onExitBuilder={() => setBuilderMode(false)}
        compact={mode === 'erg'}
      />

      {/* ERG Workout Interval Bars (right below Google Maps/Street View) */}
      {mode === 'erg' && (
        <section className="surface-card">
          <div className="card-header">
            <div>
              <div className="card-title">
                {activeWorkout.title} — {currentInterval?.name}
              </div>
              <div className="card-meta">
                {currentInterval?.coachCue || 'Gleichmässige Leistung halten – Rolle regelt Widerstand automatisch.'}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>
                {formatDuration(intervalRemainingSec)}
              </div>
              <div className="card-meta">
                {nextInterval
                  ? `Danach: ${nextInterval.name} · ${Math.round(profile.ftp * nextInterval.targetFtpPct * (ergBiasPct / 100))} W (${formatDuration(nextInterval.durationSec)})`
                  : 'Letztes Intervall'}
              </div>
            </div>
          </div>

          <WorkoutBars
            intervals={activeWorkout.intervals}
            height={108}
            elapsedSec={telemetry.elapsedSec}
            activeIntervalIndex={currentIntervalIndex}
          />
        </section>
      )}

      {/* Playback & Strava Export Controls */}
      <section className="cockpit-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            id="btn-ride-play-pause"
            className="btn btn-primary btn-lg"
            onClick={() => {
              autoPausedRef.current = false;
              zeroPowerSecRef.current = 0;
              setIsRunning((r) => !r);
            }}
          >
            {isRunning ? <Pause size={16} /> : <Play size={16} />}
            {isRunning ? 'Pause' : telemetry.elapsedSec > 0 ? 'Fortsetzen' : 'Fahrt starten'}
          </button>

          {mode === 'erg' && (
            <button className="btn btn-secondary" onClick={handleSkipInterval}>
              <SkipForward size={15} />
              Nächstes Intervall
            </button>
          )}

          {telemetry.elapsedSec > 0 && (
            <button id="btn-ride-finish" className="btn btn-danger" onClick={handleFinishRide}>
              <Square size={14} />
              Beenden & Speichern
            </button>
          )}

          <button
            id="btn-toggle-autopause"
            className={`btn btn-sm ${autoPauseEnabled ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setAutoPauseEnabled((v) => !v)}
            title="Pausiert die Fahrt automatisch nach 5 Sek. bei 0 Watt und startet wieder, sobald du antrittst"
          >
            <Pause size={14} color={autoPauseEnabled ? '#4ade80' : undefined} />
            Auto-Pause: {autoPauseEnabled ? 'AN' : 'AUS'}
          </button>

          <button
            id="btn-toggle-audio-coach"
            className={`btn btn-sm ${audioCoachEnabled ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => {
              if (audioCoachEnabled) stopCoachSpeech();
              setAudioCoachEnabled((v) => !v);
            }}
            title="3-2-1 Intervall-Signaltöne & gesprochene Coach-Ansagen"
          >
            {audioCoachEnabled ? <Volume2 size={14} color="#38bdf8" /> : <VolumeX size={14} />}
            Audio: {audioCoachEnabled ? 'AN' : 'AUS'}
          </button>

          {speechSupported && (
            <button
              id="btn-cockpit-voice"
              className={`btn btn-sm ${voiceListening ? 'btn-danger' : 'btn-secondary'}`}
              onClick={handleToggleCockpitVoice}
              title="Sag z.B. 'leichter', 'härter', 'nächstes Intervall', 'Pause' oder 'Status'"
            >
              {voiceListening ? <MicOff size={14} /> : <Mic size={14} />}
              {voiceListening ? 'Höre zu...' : 'Coach sprechen'}
            </button>
          )}
        </div>

        {mode === 'erg' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              id="btn-toggle-hr-guard"
              className={`btn btn-sm ${hrGuardAuto ? 'btn-accent' : 'btn-secondary'}`}
              onClick={() => setHrGuardAuto((v) => !v)}
              title="Senkt im Z1/Z2-Training die ERG-Watt sanft ab, falls dein Puls zu hoch steigt"
            >
              <ShieldCheck size={14} />
              Z2 HF-Guard: {hrGuardAuto ? 'AUTO' : 'AUS'}
            </button>

            <div className="bias-group">
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginRight: 4 }}>ERG:</span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setErgBiasPct((b) => Math.max(70, b - 5))}
                aria-label="Intensität minus 5 Prozent"
              >
                <Minus size={14} />
              </button>
              <span className="mono" style={{ minWidth: 46, textAlign: 'center', fontWeight: 700 }}>
                {ergBiasPct} %
              </span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setErgBiasPct((b) => Math.min(130, b + 5))}
                aria-label="Intensität plus 5 Prozent"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        )}
      </section>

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
                  : 'Direkt an Strava senden'}
              </button>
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
                  onUpdateFtp(lastSavedRide.detectedNewFtp!);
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
    </>
  );
};
