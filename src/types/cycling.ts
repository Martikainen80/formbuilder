export type NavTab = 'overview' | 'cockpit' | 'routes' | 'coach' | 'plan' | 'analytics' | 'settings';

export type TrainerModel = 'Wahoo KICKR CORE' | 'Tacx NEO' | 'Virtueller Simulator';

export type TrainerControlMode = 'erg' | 'sim';

export type SeasonFocus = 'climbing' | 'ftp' | 'endurance' | 'allround';

export type EventPriority = 'A' | 'B' | 'C';

export type TrainingPhaseName = 'Base' | 'Build' | 'Peak' | 'Taper' | 'Recovery';

export interface SeasonPlan {
  year: number;
  focus: SeasonFocus;
  goalMode?: 'event' | 'tier_upgrade';
  goalStatement: string;
  targetFtp?: number;
  baselineWeeklyHours: number; // Used to seed realistic initial 42-day CTL
  planSeed?: number; // Incremented on "Plan neu generieren" to rotate fresh workout variations
}

export interface SeasonEvent {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  priority: EventPriority;
  discipline: 'Bergpass / Gran Fondo' | 'Bergzeitfahren' | 'Radmarathon' | 'Kriterium' | 'Alpen-Tour';
  distanceKm: number;
  elevationM: number;
}

export interface PeriodizationBlock {
  phase: TrainingPhaseName;
  label: string;
  weeks: number;
  startDate: string;
  endDate: string;
  focusDescription: string;
  targetWeeklyTss: number;
  isCurrent: boolean;
}

export interface PmcPoint {
  isoDate: string;
  label: string;
  tss: number;
  ctl: number; // Fitness (42d EMA)
  atl: number; // Fatigue (7d EMA)
  tsb: number; // Form (CTL - ATL)
  isProjection: boolean;
  phase?: TrainingPhaseName;
}

export type WeekdayKey = 'Mo' | 'Di' | 'Mi' | 'Do' | 'Fr' | 'Sa' | 'So';

export type WeeklyAvailability = Record<WeekdayKey, number>; // Minutes per day (0 = rest day)

export interface PlannedWeek {
  weekIndex: number; // 0 = current week, 1 = next week, ...
  isoWeekKey?: string; // e.g. "2026-W53" (real ISO calendar week key)
  label: string; // e.g. "Woche 1 (Aktuell)"
  dateRange: string; // e.g. "14.12 – 20.12"
  phase: TrainingPhaseName;
  isDeload: boolean;
  isPause?: boolean;
  hasFtpTest?: boolean;
  totalMin: number;
  totalTss: number;
  availability: WeeklyAvailability;
  workouts: StructuredWorkout[];
}

export interface RebalanceSuggestion {
  id: string;
  triggerTitle: string;
  extraTss: number;
  message: string;
  applied: boolean;
}

export interface FormSummary {
  ctl: number;
  atl: number;
  tsb: number;
  formScore: number; // 0-100 combined PMC + Whoop readiness score
  statusLabel: 'Wettkampf-Peak' | 'Frisch' | 'Optimaler Aufbau' | 'Hohe Belastung' | 'Überlastungsrisiko';
  statusTier: 'green' | 'blue' | 'amber' | 'red';
  explanation: string;
  projectedEventCtl?: number;
  projectedEventTsb?: number;
  daysToNextAEvent?: number;
  nextAEvent?: SeasonEvent;
  currentPhase: TrainingPhaseName;
}

export interface PowerBests {
  s5: number;
  m1: number;
  m5: number;
  ftp: number;
  s5WeightKg?: number;
  m1WeightKg?: number;
  m5WeightKg?: number;
}

export interface FtpHistoryEntry {
  isoDate: string; // YYYY-MM-DD
  date: string; // DD.MM.YYYY
  ftp: number;
  wkg: number;
  source: 'initial' | 'manual' | 'ramp' | '20min' | 'coach';
}

export interface WeightHistoryEntry {
  isoDate: string; // YYYY-MM-DD
  date: string; // DD.MM.YYYY
  weightKg: number;
  ftp: number;
  wkg: number;
  source: 'initial' | 'manual' | 'whoop';
}

export interface RiderCardMonthlySnapshot {
  monthKey: string; // YYYY-MM e.g. "2027-01"
  monthLabel: string; // e.g. "Jan 27"
  savedAtIso: string; // YYYY-MM-DD
  ovr: number;
  positionCode: 'CLM' | 'ALL' | 'PUN' | 'SPR' | 'TT';
  positionLabel: string;
  tierKey: 'bronze' | 'silver' | 'gold' | 'worldtour' | 'icon';
  tierLabel: string;
  ftp: number;
  weightKg: number;
  ftpWkg: number;
  stats: {
    FTP: number;
    BRG: number;
    EFF: number;
    ANA: number;
    SPR: number;
    REG: number;
  };
}

export interface RiderProfile {
  name: string;
  ftp: number; // Functional Threshold Power in Watts
  weightKg: number;
  heightCm: number;
  sex: 'male' | 'female';
  maxHr: number;
  restingHrBaseline: number;
  preferredTrainer: TrainerModel;
  weeklyGoalHours: number;
  trainingMethod: 'Polarized (80/20)' | 'Pyramidal' | 'Sweet Spot';
  powerBests: PowerBests;
  ftpHistory?: FtpHistoryEntry[];
  weightHistory?: WeightHistoryEntry[];
  riderCardArchive?: RiderCardMonthlySnapshot[];
  weightManuallySet?: boolean;
  lastWhoopWeightKg?: number;
}

export interface WorkoutInterval {
  id: string;
  name: string;
  durationSec: number;
  targetFtpPct: number; // e.g., 0.88 = 88% FTP (or midpoint for ramps)
  startFtpPct?: number; // optional ramp start % FTP (e.g. 0.45 for smooth Warm-up)
  endFtpPct?: number; // optional ramp end % FTP (e.g. 0.72 for smooth Warm-up)
  cadenceTarget?: number;
  zone: 1 | 2 | 3 | 4 | 5 | 6;
  coachCue?: string;
}

export interface WorkoutOptionPreview {
  optionIndex: number; // 0, 1, 2
  title: string;
  focusTag: string;
  durationMin: number;
  tss: number;
  selected: boolean;
  isCoachFavorite?: boolean;
  favoriteReason?: string;
}

export interface ExternalActivityMeta {
  source: 'whoop' | 'strava';
  sportName?: string;
  avgPower?: number;
  normalizedPower?: number;
  avgHr?: number;
  maxHr?: number;
  whoopStrain?: number;
  distanceKm?: number;
  elevationM?: number;
  stravaActivityId?: string;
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
  scheduledIsoDate?: string; // e.g. '2026-12-31' (real calendar date)
  completed?: boolean;
  completedAt?: string; // YYYY-MM-DD
  completedSource?: 'formbuilder' | 'whoop' | 'strava' | 'manual';
  completedActivityTitle?: string;
  completedStars?: number;
  completedMaxStars?: number;
  isExternalActivity?: boolean;
  externalActivityMeta?: ExternalActivityMeta;
  intervals: WorkoutInterval[];
  rationale?: string;
  options?: WorkoutOptionPreview[];
}

export interface CompletedWorkoutRecord {
  completed: boolean;
  completedAt: string; // YYYY-MM-DD
  source: 'formbuilder' | 'whoop' | 'strava' | 'manual';
  stars?: number;
  maxStars?: number;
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

export interface RouteSplit {
  distKm: number;
  sec: number;
}

export type ClimbCategory = 'HC' | 'Kat. 1' | 'Kat. 2' | 'Kat. 3' | 'Kat. 4' | 'Sprint';

export interface RouteSegment {
  id: string;
  routeId: string;
  name: string;
  startKm: number;
  endKm: number;
  lengthKm: number;
  elevationGainM: number;
  avgGradePct: number;
  maxGradePct: number;
  category: ClimbCategory;
  source: 'auto' | 'manual';
}

export interface SegmentAttempt {
  id: string;
  segmentId: string;
  routeId: string;
  segmentName: string;
  date: string; // DD.MM.YYYY
  isoDate: string; // YYYY-MM-DD
  durationSec: number;
  avgPower: number;
  wkg: number;
  avgHr: number;
  weightKg: number;
  vam: number;
}

export interface RouteAttempt {
  id: string;
  routeId: string;
  routeName: string;
  date: string; // DD.MM.YYYY
  isoDate: string; // YYYY-MM-DD
  durationSec: number;
  distanceKm: number;
  elevationGainM: number;
  avgPower: number;
  wkg: number;
  avgHr: number;
  weightKg: number;
  vam: number; // Vertical Ascent Meters per hour
  splits: RouteSplit[];
}

export interface WhoopDayMetric {
  date: string; // e.g., '01.12'
  isoDate?: string; // e.g., '2026-12-01'
  recoveryPct: number; // 0-100
  hrvMs: number;
  restingHr: number;
  sleepPerfPct: number;
  strain: number; // 0-21
}

export interface HrGuardAdjustmentEvent {
  elapsedSec: number;
  direction: 'down' | 'up';
  fromBiasPct: number;
  toBiasPct: number;
  fromWatts: number;
  toWatts: number;
  hrBpm: number;
  hrCeilingBpm: number;
  intervalName?: string;
}

export interface RideActivity {
  id: string;
  date: string; // DD.MM.YYYY
  isoDate?: string; // YYYY-MM-DD
  title: string;
  source?: 'formbuilder' | 'whoop' | 'strava';
  sportName?: string;
  mode: TrainerControlMode;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgPower: number;
  normalizedPower: number;
  avgHr: number;
  maxHr?: number;
  whoopStrain?: number;
  tss: number;
  efficiencyFactor?: number; // NP / avgHr
  aerobicDecouplingPct?: number; // Pw:Hr drift %
  workoutId?: string;
  intervalStars?: number;
  intervalMaxStars?: number;
  hrGuardEvents?: HrGuardAdjustmentEvent[];
  ergBiasMinPct?: number;
  ergBiasFinalPct?: number;
  weightKg?: number;
  avgWkg?: number;
  rpe?: 1 | 2 | 3 | 4; // 1=Leicht, 2=Genau richtig, 3=Hart, 4=Beine leer
  rpeNote?: string;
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

export interface CoachMemoryNote {
  id: string;
  text: string;
  category: 'preference' | 'health' | 'goal' | 'feedback' | 'schedule';
  createdAt: string;
  source: 'coach' | 'user';
}

export interface WeeklyFocusGoal {
  weekKey: string; // ISO week e.g. "2026-W51"
  title: string;
  objective: string;
  keySessions: string[];
  targetTss: number;
  phase: TrainingPhaseName;
  locked: boolean;
  updatedAt: string;
}

export interface CoachActionSummary {
  type:
    | 'update_week_availability'
    | 'update_default_availability'
    | 'add_memory'
    | 'update_weekly_focus'
    | 'adjust_workout_intensity'
    | 'set_workout_duration'
    | 'update_ftp';
  label: string;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  text: string;
  suggestedWorkout?: StructuredWorkout;
  readinessVerdict?: 'push' | 'steady' | 'recover';
  appliedActions?: CoachActionSummary[];
}

export interface IntegrationState {
  firebaseConnected: boolean;
  vertexAiConnected: boolean;
  whoopConnected: boolean;
  stravaConnected: boolean;
  googleMapsApiKey: string;
  mapboxToken: string;
}
