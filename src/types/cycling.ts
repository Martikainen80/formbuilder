export type NavTab = 'overview' | 'cockpit' | 'coach' | 'plan' | 'analytics' | 'settings';

export type TrainerModel = 'Wahoo KICKR CORE' | 'Tacx NEO' | 'Virtueller Simulator';

export type TrainerControlMode = 'erg' | 'sim';

export interface RiderProfile {
  name: string;
  ftp: number; // Functional Threshold Power in Watts
  weightKg: number;
  maxHr: number;
  restingHrBaseline: number;
  preferredTrainer: TrainerModel;
  weeklyGoalHours: number;
  trainingMethod: 'Polarized (80/20)' | 'Pyramidal' | 'Sweet Spot';
}

export interface WorkoutInterval {
  id: string;
  name: string;
  durationSec: number;
  targetFtpPct: number; // e.g., 0.88 = 88% FTP
  cadenceTarget?: number;
  zone: 1 | 2 | 3 | 4 | 5 | 6;
  coachCue?: string;
}

export interface StructuredWorkout {
  id: string;
  title: string;
  subtitle: string;
  category: 'Recovery' | 'Endurance' | 'Sweet Spot' | 'Threshold' | 'VO2 Max';
  durationMin: number;
  tss: number;
  intensityFactor: number;
  scheduledDay?: string; // e.g. 'Heute', 'Di', 'Do'
  completed?: boolean;
  intervals: WorkoutInterval[];
  rationale?: string;
}

export interface RoutePoint {
  lat: number;
  lng: number;
  eleM: number; // Elevation in meters
  distKm: number; // Cumulative distance in km
  gradePct: number; // Slope in %
}

export interface VirtualRoute {
  id: string;
  name: string;
  region: string;
  distanceKm: number;
  elevationGainM: number;
  avgGradePct: number;
  maxGradePct: number;
  difficulty: 'Moderat' | 'Anspruchsvoll' | 'HC-Pass';
  points: RoutePoint[];
}

export interface WhoopDayMetric {
  date: string; // e.g., '01.12'
  recoveryPct: number; // 0-100
  hrvMs: number;
  restingHr: number;
  sleepPerfPct: number;
  strain: number; // 0-21
}

export interface RideActivity {
  id: string;
  date: string;
  title: string;
  mode: TrainerControlMode;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgPower: number;
  normalizedPower: number;
  avgHr: number;
  tss: number;
  stravaSynced: boolean;
  stravaActivityId?: string;
}

export interface LiveTelemetry {
  powerWatts: number;
  cadenceRpm: number;
  speedKmh: number;
  heartRateBpm: number;
  distanceKm: number;
  elevationGainM: number;
  elapsedSec: number;
  targetPowerWatts: number;
  currentGradePct: number;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  text: string;
  suggestedWorkout?: StructuredWorkout;
  readinessVerdict?: 'push' | 'steady' | 'recover';
}

export interface IntegrationState {
  firebaseConnected: boolean;
  vertexAiConnected: boolean;
  whoopConnected: boolean;
  stravaConnected: boolean;
  mapboxToken: string;
}
