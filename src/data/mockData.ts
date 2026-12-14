import type {
  CoachMessage,
  RideActivity,
  RiderProfile,
  RoutePoint,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  VirtualRoute,
  WhoopDayMetric,
} from '../types/cycling';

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
  year: 2027,
  focus: 'climbing',
  goalStatement: '2027 deutlich stärker am Berg werden (Ziel: 4.0 W/kg)',
  targetFtp: 295,
  baselineWeeklyHours: 7.5,
};

export const INITIAL_SEASON_EVENTS: SeasonEvent[] = [
  {
    id: 'evt-alpenbrevet',
    name: 'Alpenbrevet Gold-Tour',
    date: '2027-08-28',
    priority: 'A',
    discipline: 'Bergpass / Gran Fondo',
    distanceKm: 172,
    elevationM: 5290,
  },
  {
    id: 'evt-susten-test',
    name: 'Sustenpass Frühjahrs-Test',
    date: '2027-06-12',
    priority: 'B',
    discipline: 'Alpen-Tour',
    distanceKm: 86,
    elevationM: 2150,
  },
];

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

export const INITIAL_WHOOP_HISTORY: WhoopDayMetric[] = [
  { date: '01.12', recoveryPct: 68, hrvMs: 69, restingHr: 50, sleepPerfPct: 81, strain: 14.2 },
  { date: '02.12', recoveryPct: 54, hrvMs: 62, restingHr: 51, sleepPerfPct: 74, strain: 16.5 },
  { date: '03.12', recoveryPct: 49, hrvMs: 58, restingHr: 52, sleepPerfPct: 72, strain: 8.1 },
  { date: '04.12', recoveryPct: 77, hrvMs: 74, restingHr: 49, sleepPerfPct: 88, strain: 13.8 },
  { date: '05.12', recoveryPct: 82, hrvMs: 79, restingHr: 48, sleepPerfPct: 90, strain: 15.4 },
  { date: '06.12', recoveryPct: 61, hrvMs: 66, restingHr: 50, sleepPerfPct: 79, strain: 17.1 },
  { date: '07.12', recoveryPct: 44, hrvMs: 55, restingHr: 52, sleepPerfPct: 70, strain: 6.8 },
  { date: '08.12', recoveryPct: 74, hrvMs: 73, restingHr: 49, sleepPerfPct: 86, strain: 12.9 },
  { date: '09.12', recoveryPct: 80, hrvMs: 77, restingHr: 48, sleepPerfPct: 89, strain: 15.2 },
  { date: '10.12', recoveryPct: 72, hrvMs: 72, restingHr: 48, sleepPerfPct: 84, strain: 14.6 },
  { date: '11.12', recoveryPct: 65, hrvMs: 68, restingHr: 49, sleepPerfPct: 80, strain: 16.0 },
  { date: '12.12', recoveryPct: 78, hrvMs: 76, restingHr: 47, sleepPerfPct: 91, strain: 9.4 },
  { date: '13.12', recoveryPct: 85, hrvMs: 82, restingHr: 46, sleepPerfPct: 93, strain: 12.1 },
  { date: '14.12', recoveryPct: 88, hrvMs: 85, restingHr: 46, sleepPerfPct: 94, strain: 5.2 },
];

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

function buildRoutePoints(
  waypoints: Array<[number, number, number]>,
  segmentsPerLeg = 14
): RoutePoint[] {
  const pts: RoutePoint[] = [];
  let totalDistKm = 0;

  const haversineKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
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

  for (let i = 0; i < waypoints.length - 1; i++) {
    const [lat1, lng1, ele1] = waypoints[i];
    const [lat2, lng2, ele2] = waypoints[i + 1];
    for (let s = 0; s < segmentsPerLeg; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / segmentsPerLeg;
      const lat = lat1 + (lat2 - lat1) * t;
      const lng = lng1 + (lng2 - lng1) * t;
      const eleM = ele1 + (ele2 - ele1) * t;
      if (pts.length > 0) {
        const prev = pts[pts.length - 1];
        const segKm = Math.max(0.02, haversineKm(prev.lat, prev.lng, lat, lng));
        totalDistKm += segKm;
        const gradePct = Number((((eleM - prev.eleM) / (segKm * 1000)) * 100).toFixed(1));
        pts.push({
          lat,
          lng,
          eleM: Math.round(eleM),
          distKm: Number(totalDistKm.toFixed(2)),
          gradePct: Math.max(-10, Math.min(18, gradePct)),
        });
      } else {
        pts.push({ lat, lng, eleM: Math.round(eleM), distKm: 0, gradePct: 4.5 });
      }
    }
  }
  const last = waypoints[waypoints.length - 1];
  const prev = pts[pts.length - 1];
  const segKm = Math.max(0.02, haversineKm(prev.lat, prev.lng, last[0], last[1]));
  totalDistKm += segKm;
  pts.push({
    lat: last[0],
    lng: last[1],
    eleM: Math.round(last[2]),
    distKm: Number(totalDistKm.toFixed(2)),
    gradePct: Number((((last[2] - prev.eleM) / (segKm * 1000)) * 100).toFixed(1)),
  });
  return pts;
}

export const VIRTUAL_ROUTES: VirtualRoute[] = [
  {
    id: 'route-susten',
    name: 'Sustenpass — Ostseite (Wassen)',
    region: 'Uri, Schweiz',
    distanceKm: 17.6,
    elevationGainM: 1298,
    avgGradePct: 7.4,
    maxGradePct: 10.6,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [46.7073, 8.6012, 926],
      [46.7165, 8.5845, 1110],
      [46.7248, 8.5592, 1320],
      [46.7279, 8.5321, 1510],
      [46.7312, 8.5015, 1745],
      [46.7294, 8.4735, 1980],
      [46.7298, 8.4488, 2224],
    ]),
  },
  {
    id: 'route-gotthard',
    name: 'Gotthardpass — Alte Tremola',
    region: 'Tessin, Schweiz',
    distanceKm: 12.8,
    elevationGainM: 928,
    avgGradePct: 7.3,
    maxGradePct: 11.4,
    difficulty: 'Anspruchsvoll',
    points: buildRoutePoints([
      [46.5284, 8.6097, 1175],
      [46.5356, 8.5924, 1340],
      [46.5419, 8.5801, 1525],
      [46.5482, 8.5734, 1715],
      [46.5535, 8.5676, 1910],
      [46.5567, 8.5614, 2103],
    ]),
  },
  {
    id: 'route-furka',
    name: 'Furkapass — Ostseite (Realp)',
    region: 'Uri / Wallis, Schweiz',
    distanceKm: 12.6,
    elevationGainM: 891,
    avgGradePct: 7.1,
    maxGradePct: 10.8,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [46.5992, 8.5028, 1538],
      [46.5931, 8.4812, 1710],
      [46.5884, 8.4631, 1895],
      [46.5812, 8.4458, 2075],
      [46.5764, 8.4302, 2245],
      [46.5726, 8.4151, 2429],
    ]),
  },
  {
    id: 'route-grimsel',
    name: 'Grimselpass — Südseite (Gletsch)',
    region: 'Wallis / Bern, Schweiz',
    distanceKm: 6.1,
    elevationGainM: 407,
    avgGradePct: 6.7,
    maxGradePct: 9.8,
    difficulty: 'Anspruchsvoll',
    points: buildRoutePoints([
      [46.5612, 8.3612, 1757],
      [46.5635, 8.3525, 1855],
      [46.5618, 8.3442, 1955],
      [46.5624, 8.3388, 2060],
      [46.5614, 8.3375, 2164],
    ]),
  },
  {
    id: 'route-nufenen',
    name: 'Nufenenpass — Ostseite (Airolo)',
    region: 'Tessin / Wallis, Schweiz',
    distanceKm: 13.4,
    elevationGainM: 1126,
    avgGradePct: 8.4,
    maxGradePct: 12.1,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [46.5226, 8.5655, 1352],
      [46.5125, 8.5322, 1580],
      [46.5048, 8.4945, 1815],
      [46.4942, 8.4581, 2045],
      [46.4841, 8.4215, 2265],
      [46.4779, 8.3872, 2478],
    ]),
  },
  {
    id: 'route-klausen',
    name: 'Klausenpass — Westseite (Bürglen)',
    region: 'Uri / Glarus, Schweiz',
    distanceKm: 21.8,
    elevationGainM: 1416,
    avgGradePct: 6.5,
    maxGradePct: 9.9,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [46.8752, 8.6634, 532],
      [46.8731, 8.7042, 810],
      [46.8712, 8.7518, 1105],
      [46.8664, 8.8012, 1410],
      [46.8685, 8.8384, 1695],
      [46.8684, 8.8554, 1948],
    ]),
  },
  {
    id: 'route-albula',
    name: 'Albulapass — Westseite (Bergün)',
    region: 'Graubünden, Schweiz',
    distanceKm: 14.3,
    elevationGainM: 942,
    avgGradePct: 6.6,
    maxGradePct: 11.2,
    difficulty: 'Anspruchsvoll',
    points: buildRoutePoints([
      [46.6305, 9.7462, 1370],
      [46.6122, 9.7685, 1550],
      [46.5945, 9.7854, 1785],
      [46.5872, 9.8072, 2045],
      [46.5825, 9.8378, 2312],
    ]),
  },
  {
    id: 'route-stelvio',
    name: 'Stilfser Joch / Stelvio (Prad)',
    region: 'Südtirol, Italien',
    distanceKm: 24.3,
    elevationGainM: 1843,
    avgGradePct: 7.6,
    maxGradePct: 12.8,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [46.6181, 10.5912, 915],
      [46.5785, 10.5562, 1255],
      [46.5492, 10.5084, 1585],
      [46.5364, 10.4812, 1965],
      [46.5308, 10.4648, 2380],
      [46.5286, 10.4531, 2758],
    ]),
  },
  {
    id: 'route-alpe',
    name: "Alpe d'Huez — 21 Kehren",
    region: 'Isère, Frankreich',
    distanceKm: 13.8,
    elevationGainM: 1120,
    avgGradePct: 8.1,
    maxGradePct: 12.2,
    difficulty: 'HC-Pass',
    points: buildRoutePoints([
      [45.0554, 6.0308, 720],
      [45.0631, 6.0402, 945],
      [45.0702, 6.0468, 1160],
      [45.0778, 6.0545, 1390],
      [45.0846, 6.0621, 1615],
      [45.0919, 6.0686, 1840],
    ]),
  },
];

export const INITIAL_ACTIVITIES: RideActivity[] = [
  {
    id: 'act-1',
    date: '13.12.2026',
    title: 'Aerobe Grundlage Z2',
    mode: 'erg',
    durationMin: 60,
    distanceKm: 31.4,
    elevationM: 210,
    avgPower: 184,
    normalizedPower: 187,
    avgHr: 136,
    tss: 49,
    stravaSynced: true,
    stravaActivityId: 'strava-994210',
  },
  {
    id: 'act-2',
    date: '11.12.2026',
    title: 'Gotthardpass — Alte Tremola',
    mode: 'sim',
    durationMin: 54,
    distanceKm: 12.8,
    elevationM: 928,
    avgPower: 238,
    normalizedPower: 247,
    avgHr: 162,
    tss: 78,
    stravaSynced: true,
    stravaActivityId: 'strava-991042',
  },
  {
    id: 'act-3',
    date: '09.12.2026',
    title: 'Sweet Spot 3 × 12 min',
    mode: 'erg',
    durationMin: 56,
    distanceKm: 33.2,
    elevationM: 280,
    avgPower: 218,
    normalizedPower: 231,
    avgHr: 154,
    tss: 69,
    stravaSynced: true,
    stravaActivityId: 'strava-988310',
  },
  {
    id: 'act-4',
    date: '07.12.2026',
    title: 'Active Recovery Spin',
    mode: 'erg',
    durationMin: 35,
    distanceKm: 17.5,
    elevationM: 85,
    avgPower: 134,
    normalizedPower: 136,
    avgHr: 118,
    tss: 19,
    stravaSynced: false,
  },
];

export const POWER_CURVE_BESTS = [
  { label: '5s', watts: 945, wkg: 12.8 },
  { label: '1m', watts: 465, wkg: 6.3 },
  { label: '5m', watts: 328, wkg: 4.4 },
  { label: '20m', watts: 279, wkg: 3.8 },
  { label: '60m', watts: 256, wkg: 3.5 },
];

export const INITIAL_COACH_MESSAGES: CoachMessage[] = [
  {
    id: 'msg-welcome',
    role: 'assistant',
    timestamp: 'Heute, 08:15',
    readinessVerdict: 'push',
    text: 'Guten Morgen! Deine Whoop-Daten zeigen heute 88 % Recovery, eine starke HRV von 85 ms (+11 ms über 14-Tage-Schnitt) und einen Ruhepuls von 46 bpm. Deine Form (TSB +4) ist ideal für einen hochwertigen Qualitätsreiz. Ich empfehle heute den Polarized VO2-Max-Block (4 × 4 min bei 108 % FTP). Willst du ihn direkt starten oder lieber auf eine 3D-Passfahrt anpassen?',
    suggestedWorkout: INITIAL_WORKOUTS[0],
  },
];
