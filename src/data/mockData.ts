import type {
  CoachMessage,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  VirtualRoute,
  WhoopDayMetric,
} from '../types/cycling';
import { SWISS_CLASSIC_ROUTES } from './swissClassicRoutes';

export const DEFAULT_RIDER_PROFILE: RiderProfile = {
  name: 'Athlete',
  ftp: 265,
  weightKg: 74,
  heightCm: 179,
  sex: 'male',
  maxHr: 188,
  restingHrBaseline: 48,
  preferredTrainer: 'Wahoo KICKR CORE',
  weeklyGoalHours: 7.5,
  trainingMethod: 'Polarized (80/20)',
  powerBests: {
    s5: 945,
    m1: 465,
    m5: 328,
    ftp: 265,
  },
};

export const INITIAL_SEASON_PLAN: SeasonPlan = {
  year: new Date().getFullYear(),
  focus: 'climbing',
  goalMode: 'tier_upgrade',
  goalStatement: 'Konstant stärker werden & Form systematisch aufbauen',
  baselineWeeklyHours: 6.5,
};

export const INITIAL_SEASON_EVENTS: SeasonEvent[] = [];

export const ZONE_META: Record<
  1 | 2 | 3 | 4 | 5 | 6,
  { label: string; short: string; color: string; range: string }
> = {
  1: { label: 'Aktive Erholung', short: 'Z1', color: '#64748b', range: '< 55 % FTP' },
  2: { label: 'Grundlage (GA1)', short: 'Z2', color: '#38bdf8', range: '56–75 % FTP' },
  3: { label: 'Tempo (GA2)', short: 'Z3', color: '#22c55e', range: '76–90 % FTP' },
  4: { label: 'Schwelle / Sweet Spot', short: 'Z4', color: '#eab308', range: '91–105 % FTP' },
  5: { label: 'VO2 Max', short: 'Z5', color: '#f97316', range: '106–120 % FTP' },
  6: { label: 'Anaerob', short: 'Z6', color: '#ef4444', range: '> 120 % FTP' },
};

export function getPowerZone(watts: number, ftp: number): 1 | 2 | 3 | 4 | 5 | 6 {
  const ratio = watts / Math.max(1, ftp);
  if (ratio < 0.56) return 1;
  if (ratio < 0.76) return 2;
  if (ratio < 0.91) return 3;
  if (ratio < 1.06) return 4;
  if (ratio < 1.21) return 5;
  return 6;
}

export function getRecoveryTier(pct: number): 'green' | 'amber' | 'red' {
  if (pct >= 67) return 'green';
  if (pct >= 34) return 'amber';
  return 'red';
}

export const INITIAL_WHOOP_HISTORY: WhoopDayMetric[] = [];

export const INITIAL_WORKOUTS: StructuredWorkout[] = [
  {
    id: 'wo-vo2-polarized',
    title: 'Polarized VO2 Max 4 × 4 min',
    subtitle: 'Klassischer Seiler-Intervallblock bei 108 % FTP',
    category: 'VO2 Max',
    durationMin: 48,
    tss: 68,
    intensityFactor: 0.91,
    scheduledDay: 'Heute',
    rationale:
      'Deine Whoop-Recovery liegt bei 88 % (HRV 85 ms, Ruhepuls 46 bpm — 2 bpm unter Baseline). Ideal für einen gezielten VO2-Max-Reiz.',
    intervals: [
      { id: 'i1', name: 'Warm-up Locker', durationSec: 480, targetFtpPct: 0.55, cadenceTarget: 88, zone: 1, coachCue: 'Ruhig einrollen, Beine öffnen.' },
      { id: 'i2', name: 'Aufwärm-Ramp', durationSec: 180, targetFtpPct: 0.78, cadenceTarget: 92, zone: 3, coachCue: 'Trittfrequenz hochhalten.' },
      { id: 'i3', name: 'VO2 Intervall 1', durationSec: 240, targetFtpPct: 1.08, cadenceTarget: 95, zone: 5, coachCue: 'Gleichmässig anfahren, sauber atmen.' },
      { id: 'i4', name: 'Erholung 1', durationSec: 240, targetFtpPct: 0.52, cadenceTarget: 82, zone: 1, coachCue: 'Puls aktiv senken, trinken.' },
      { id: 'i5', name: 'VO2 Intervall 2', durationSec: 240, targetFtpPct: 1.08, cadenceTarget: 95, zone: 5, coachCue: 'Druck konstant auf dem Pedal halten.' },
      { id: 'i6', name: 'Erholung 2', durationSec: 240, targetFtpPct: 0.52, cadenceTarget: 82, zone: 1, coachCue: 'Oberkörper locker lassen.' },
      { id: 'i7', name: 'VO2 Intervall 3', durationSec: 240, targetFtpPct: 1.08, cadenceTarget: 94, zone: 5, coachCue: 'Schlüsselintervall – mental fokussiert bleiben.' },
      { id: 'i8', name: 'Erholung 3', durationSec: 240, targetFtpPct: 0.52, cadenceTarget: 82, zone: 1, coachCue: 'Noch ein letzter Block.' },
      { id: 'i9', name: 'VO2 Intervall 4', durationSec: 240, targetFtpPct: 1.1, cadenceTarget: 95, zone: 5, coachCue: 'Letzte 4 Minuten sauber durchziehen!' },
      { id: 'i10', name: 'Cool-down', durationSec: 540, targetFtpPct: 0.48, cadenceTarget: 85, zone: 1, coachCue: 'Laktat locker ausfahren.' },
    ],
  },
  {
    id: 'wo-z2-endurance',
    title: 'Aerobe Grundlage Z2',
    subtitle: 'Mitochondrien- & Fettstoffwechsel-Einheit',
    category: 'Endurance',
    durationMin: 60,
    tss: 48,
    intensityFactor: 0.69,
    scheduledDay: 'Di',
    intervals: [
      { id: 'e1', name: 'Warm-up', durationSec: 420, targetFtpPct: 0.55, cadenceTarget: 88, zone: 1 },
      { id: 'e2', name: 'Z2 Steady Block 1', durationSec: 1200, targetFtpPct: 0.68, cadenceTarget: 90, zone: 2, coachCue: 'Nasenatmung / Gesprächs-Tempo halten.' },
      { id: 'e3', name: 'Trittfrequenz-Fokus', durationSec: 300, targetFtpPct: 0.72, cadenceTarget: 98, zone: 2 },
      { id: 'e4', name: 'Z2 Steady Block 2', durationSec: 1260, targetFtpPct: 0.69, cadenceTarget: 88, zone: 2 },
      { id: 'e5', name: 'Cool-down', durationSec: 420, targetFtpPct: 0.5, cadenceTarget: 84, zone: 1 },
    ],
  },
  {
    id: 'wo-sweetspot',
    title: 'Sweet Spot 3 × 12 min',
    subtitle: 'Effizienter Schwellenaufbau bei 88–92 % FTP',
    category: 'Sweet Spot',
    durationMin: 56,
    tss: 66,
    intensityFactor: 0.84,
    scheduledDay: 'Do',
    intervals: [
      { id: 's1', name: 'Warm-up', durationSec: 480, targetFtpPct: 0.56, cadenceTarget: 88, zone: 1 },
      { id: 's2', name: 'Sweet Spot 1', durationSec: 720, targetFtpPct: 0.89, cadenceTarget: 90, zone: 4 },
      { id: 's3', name: 'Pause 1', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 84, zone: 1 },
      { id: 's4', name: 'Sweet Spot 2', durationSec: 720, targetFtpPct: 0.9, cadenceTarget: 90, zone: 4 },
      { id: 's5', name: 'Pause 2', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 84, zone: 1 },
      { id: 's6', name: 'Sweet Spot 3', durationSec: 720, targetFtpPct: 0.92, cadenceTarget: 92, zone: 4 },
      { id: 's7', name: 'Cool-down', durationSec: 360, targetFtpPct: 0.48, cadenceTarget: 84, zone: 1 },
    ],
  },
  {
    id: 'wo-recovery-spin',
    title: 'Active Recovery Spin',
    subtitle: 'Lockeres Durchbewegen bei niedriger Whoop-Recovery',
    category: 'Recovery',
    durationMin: 35,
    tss: 19,
    intensityFactor: 0.52,
    scheduledDay: 'Fr',
    intervals: [
      { id: 'r1', name: 'Einrollen', durationSec: 300, targetFtpPct: 0.45, cadenceTarget: 86, zone: 1 },
      { id: 'r2', name: 'Lockeres Z1 Rollen', durationSec: 1500, targetFtpPct: 0.52, cadenceTarget: 90, zone: 1, coachCue: 'Wirklich locker bleiben – Erholung ist Training.' },
      { id: 'r3', name: 'Ausrollen', durationSec: 300, targetFtpPct: 0.44, cadenceTarget: 84, zone: 1 },
    ],
  },
  {
    id: 'wo-ftp-ramp-test',
    title: 'FTP Ramp-Test (Auto-eFTP)',
    subtitle: 'Jede Minute +8 % bis Abbruch — FormBuilder berechnet deine neue FTP automatisch (75 % Peak 1-Min)',
    category: 'Threshold',
    durationMin: 20,
    tss: 36,
    intensityFactor: 0.92,
    scheduledDay: 'Test',
    intervals: [
      { id: 'rt0', name: 'Warm-up', durationSec: 300, targetFtpPct: 0.5, cadenceTarget: 88, zone: 1, coachCue: 'Locker einrollen — gleich steigt der Widerstand jede Minute.' },
      { id: 'rt1', name: 'Stufe 1 (65 %)', durationSec: 60, targetFtpPct: 0.65, cadenceTarget: 90, zone: 2 },
      { id: 'rt2', name: 'Stufe 2 (75 %)', durationSec: 60, targetFtpPct: 0.75, cadenceTarget: 90, zone: 2 },
      { id: 'rt3', name: 'Stufe 3 (85 %)', durationSec: 60, targetFtpPct: 0.85, cadenceTarget: 90, zone: 3 },
      { id: 'rt4', name: 'Stufe 4 (95 %)', durationSec: 60, targetFtpPct: 0.95, cadenceTarget: 92, zone: 4 },
      { id: 'rt5', name: 'Stufe 5 (105 %)', durationSec: 60, targetFtpPct: 1.05, cadenceTarget: 92, zone: 4 },
      { id: 'rt6', name: 'Stufe 6 (115 %)', durationSec: 60, targetFtpPct: 1.15, cadenceTarget: 94, zone: 5 },
      { id: 'rt7', name: 'Stufe 7 (125 %)', durationSec: 60, targetFtpPct: 1.25, cadenceTarget: 94, zone: 6 },
      { id: 'rt8', name: 'Stufe 8 (135 %)', durationSec: 60, targetFtpPct: 1.35, cadenceTarget: 95, zone: 6, coachCue: 'Alles geben bis nichts mehr geht, dann Beenden drücken!' },
      { id: 'rt9', name: 'Stufe 9 (145 %)', durationSec: 60, targetFtpPct: 1.45, cadenceTarget: 95, zone: 6 },
      { id: 'rt10', name: 'Cool-down', durationSec: 360, targetFtpPct: 0.45, cadenceTarget: 84, zone: 1 },
    ],
  },
];

export const VIRTUAL_ROUTES: VirtualRoute[] = SWISS_CLASSIC_ROUTES;

export const INITIAL_ACTIVITIES: RideActivity[] = [];

export const INITIAL_COACH_MESSAGES: CoachMessage[] = [
  {
    id: 'msg-welcome-live',
    role: 'assistant',
    timestamp: 'Bereit',
    text: 'Willkommen in FormBuilder! Ich bin dein Radsport-Coach. Sobald deine WHOOP-Daten synchronisiert sind und deine ersten Trainings laufen, steuere ich deinen Wochenfokus, deine Einheiten und deinen Formaufbau. Frag mich jederzeit — oder sag mir, wann du diese Woche trainieren kannst.',
  },
];
