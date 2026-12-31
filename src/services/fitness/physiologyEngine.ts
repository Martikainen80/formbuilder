import type { PowerBests } from '../../types/cycling';

export interface FitnessTier {
  level: number; // 1..7
  name: string;
  shortName: string;
  minFtpWkgMale: number;
  minFtpWkgFemale: number;
  color: string;
  description: string;
}

export const COGGAN_TIERS: FitnessTier[] = [
  {
    level: 1,
    name: 'Einsteiger / Untrainiert',
    shortName: 'Einsteiger',
    minFtpWkgMale: 0,
    minFtpWkgFemale: 0,
    color: '#64748b',
    description: 'Perfekte Ausgangslage – mit strukturiertem Z2-Aufbau kommen die ersten Sprünge sehr schnell.',
  },
  {
    level: 2,
    name: 'Freizeit-Rennvelofahrer',
    shortName: 'Freizeit',
    minFtpWkgMale: 2.0,
    minFtpWkgFemale: 1.7,
    color: '#38bdf8',
    description: 'Solide Grundfitness für schöne Ausfahrten und erste längere Anstiege.',
  },
  {
    level: 3,
    name: 'Ambitionierter Hobby-Rennvelofahrer',
    shortName: 'Hobby-Racer',
    minFtpWkgMale: 2.6,
    minFtpWkgFemale: 2.2,
    color: '#22c55e',
    description: 'Fitte Vereins- & Gruppenausfahrten, erste Alpenpässe souverän machbar.',
  },
  {
    level: 4,
    name: 'Starker Gran-Fondo- & Clubfahrer',
    shortName: 'Gran Fondo',
    minFtpWkgMale: 3.3,
    minFtpWkgFemale: 2.8,
    color: '#84cc16',
    description: 'Oberes Drittel bei Alpenbrevets & Radmarathons — hohes aerobes Niveau.',
  },
  {
    level: 5,
    name: 'Top-Amateur / Lizenzfahrer',
    shortName: 'Top-Amateur',
    minFtpWkgMale: 4.0,
    minFtpWkgFemale: 3.5,
    color: '#eab308',
    description: 'Sehr starkes Leistungsgewicht — konkurrenzfähig bei Amateur-Rennen & schnellen Pässen.',
  },
  {
    level: 6,
    name: 'Halbprofi / Elite-Amateur',
    shortName: 'Halbprofi',
    minFtpWkgMale: 4.6,
    minFtpWkgFemale: 4.1,
    color: '#f97316',
    description: 'Elite-Amateurniveau — fährt grosse Alpenpässe in beeindruckendem Tempo.',
  },
  {
    level: 7,
    name: 'Profi / WorldTour',
    shortName: 'Profi',
    minFtpWkgMale: 5.4,
    minFtpWkgFemale: 4.8,
    color: '#ef4444',
    description: 'Weltklasse-Leistungsniveau (Tour de France / Profi-Peloton).',
  },
];

export interface FitnessProfileEvaluation {
  ftpWkg: number;
  s5Wkg: number;
  m1Wkg: number;
  m5Wkg: number;
  bmi: number;
  flatAeroScore: number; // W / frontal area proxy (height + weight)
  currentTier: FitnessTier;
  nextTier: FitnessTier | null;
  progressToNextPct: number;
  wattsNeededForNext: number;
  kgLossNeededForNext: number;
  targetFtpForNext: number;
  riderType: 'Bergspezialist (Climber)' | 'Puncheur' | 'Rouleur / Zeitfahrer' | 'Sprinter' | 'Allrounder';
  riderTypeNote: string;
  passEstimates: Array<{
    name: string;
    distanceKm: number;
    elevationM: number;
    estimatedMin: number;
  }>;
}

export function evaluateFitnessProfile(
  weightKg: number,
  heightCm: number,
  sex: 'male' | 'female',
  bests: PowerBests
): FitnessProfileEvaluation {
  const safeWeight = Math.max(40, weightKg);
  const safeHeightM = Math.max(1.4, heightCm / 100);

  const ftpWkg = Number((bests.ftp / safeWeight).toFixed(2));
  const s5Wkg = Number((bests.s5 / safeWeight).toFixed(2));
  const m1Wkg = Number((bests.m1 / safeWeight).toFixed(2));
  const m5Wkg = Number((bests.m5 / safeWeight).toFixed(2));
  const bmi = Number((safeWeight / (safeHeightM * safeHeightM)).toFixed(1));

  // Approximate frontal area proxy (Mosteller BSA * aero factor) for flatland speed strength
  const bsa = Math.sqrt((heightCm * safeWeight) / 3600);
  const flatAeroScore = Math.round(bests.ftp / Math.max(1.2, bsa));

  const getMin = (t: FitnessTier) => (sex === 'male' ? t.minFtpWkgMale : t.minFtpWkgFemale);

  let currentIdx = 0;
  for (let i = 0; i < COGGAN_TIERS.length; i++) {
    if (ftpWkg >= getMin(COGGAN_TIERS[i])) {
      currentIdx = i;
    }
  }

  const currentTier = COGGAN_TIERS[currentIdx];
  const nextTier = currentIdx < COGGAN_TIERS.length - 1 ? COGGAN_TIERS[currentIdx + 1] : null;

  let progressToNextPct = 100;
  let wattsNeededForNext = 0;
  let kgLossNeededForNext = 0;
  let targetFtpForNext = bests.ftp;

  if (nextTier) {
    const curMin = getMin(currentTier);
    const nxtMin = getMin(nextTier);
    progressToNextPct = Math.round(
      Math.max(0, Math.min(100, ((ftpWkg - curMin) / Math.max(0.1, nxtMin - curMin)) * 100))
    );
    targetFtpForNext = Math.ceil(nxtMin * safeWeight);
    wattsNeededForNext = Math.max(1, targetFtpForNext - bests.ftp);
    const targetWeight = bests.ftp / nxtMin;
    kgLossNeededForNext = Number(Math.max(0.5, safeWeight - targetWeight).toFixed(1));
  }

  // Rider Type classification by comparing normalized 5s, 1m, 5m vs FTP ratios
  const sprintIndex = s5Wkg / Math.max(1.5, ftpWkg * 3.4);
  const punchIndex = m1Wkg / Math.max(1.5, ftpWkg * 1.75);
  const vo2Index = m5Wkg / Math.max(1.5, ftpWkg * 1.22);

  let riderType: FitnessProfileEvaluation['riderType'] = 'Allrounder';
  let riderTypeNote = 'Ausgewogenes Profil über Sprint, VO2 Max und Schwelle.';

  if (sprintIndex > 1.12 && sprintIndex >= punchIndex) {
    riderType = 'Sprinter';
    riderTypeNote = 'Explosive Spitzenleistung — stark bei Ortsschildsprints und kurzen Antritten.';
  } else if (punchIndex > 1.08 && punchIndex > vo2Index) {
    riderType = 'Puncheur';
    riderTypeNote = 'Stark an steilen, kurzen Rampen (1–3 Min.) und welligem Terrain.';
  } else if (ftpWkg >= 3.4 && bmi <= 22.8) {
    riderType = 'Bergspezialist (Climber)';
    riderTypeNote = 'Starkes Leistungsgewicht — ideal für lange Schweizer Alpenpässe.';
  } else if (flatAeroScore >= 145 && bests.ftp >= 270) {
    riderType = 'Rouleur / Zeitfahrer';
    riderTypeNote = 'Hohe absolute Druckleistung — stark im Flachen, Gegenwind und Tempobolzen.';
  }

  // Realistic climb time estimator (physics: P_climb = m_total * g * v_climb + rolling + aero)
  const estimateClimbMin = (distanceKm: number, elevationM: number) => {
    const totalMassKg = safeWeight + 8.5; // rider + bike + bottles
    const climbPower = bests.ftp * 0.92; // sustainable 45-70m climb effort
    const avgGrade = elevationM / (distanceKm * 1000);
    // Approximate speed m/s solving gravity + rolling resistance
    const speedMs = Math.max(1.4, climbPower / (totalMassKg * 9.81 * (avgGrade + 0.0055)));
    return Math.round((distanceKm * 1000) / speedMs / 60);
  };

  const passEstimates = [
    {
      name: 'Gotthardpass (Tremola)',
      distanceKm: 12.8,
      elevationM: 928,
      estimatedMin: estimateClimbMin(12.8, 928),
    },
    {
      name: "Alpe d'Huez (21 Kehren)",
      distanceKm: 13.8,
      elevationM: 1120,
      estimatedMin: estimateClimbMin(13.8, 1120),
    },
    {
      name: 'Sustenpass (Ost)',
      distanceKm: 17.6,
      elevationM: 1298,
      estimatedMin: estimateClimbMin(17.6, 1298),
    },
  ];

  return {
    ftpWkg,
    s5Wkg,
    m1Wkg,
    m5Wkg,
    bmi,
    flatAeroScore,
    currentTier,
    nextTier,
    progressToNextPct,
    wattsNeededForNext,
    kgLossNeededForNext,
    targetFtpForNext,
    riderType,
    riderTypeNote,
    passEstimates,
  };
}

export interface KarvonenZone {
  zone: 1 | 2 | 3 | 4 | 5;
  label: string;
  minBpm: number;
  maxBpm: number;
  color: string;
}

/**
 * Karvonen Heart Rate Zones using Heart Rate Reserve (Max HR - Whoop Resting HR).
 */
export function getKarvonenHrZones(maxHr: number, restingHr: number): KarvonenZone[] {
  const hrr = Math.max(40, maxHr - restingHr);
  const at = (pct: number) => Math.round(restingHr + hrr * pct);

  return [
    { zone: 1, label: 'Z1 Erholung', minBpm: restingHr, maxBpm: at(0.6), color: '#64748b' },
    { zone: 2, label: 'Z2 Grundlage', minBpm: at(0.6) + 1, maxBpm: at(0.72), color: '#38bdf8' },
    { zone: 3, label: 'Z3 Tempo', minBpm: at(0.72) + 1, maxBpm: at(0.82), color: '#22c55e' },
    { zone: 4, label: 'Z4 Schwelle', minBpm: at(0.82) + 1, maxBpm: at(0.91), color: '#eab308' },
    { zone: 5, label: 'Z5 VO2 Max', minBpm: at(0.91) + 1, maxBpm: maxHr, color: '#ef4444' },
  ];
}

export function getKarvonenZoneForBpm(
  bpm: number,
  maxHr: number,
  restingHr: number
): KarvonenZone {
  const zones = getKarvonenHrZones(maxHr, restingHr);
  for (const z of zones) {
    if (bpm <= z.maxBpm) return z;
  }
  return zones[zones.length - 1];
}

/**
 * Computes Efficiency Factor (EF = Power / HR) and Aerobic Decoupling (Pw:Hr %)
 * comparing first half vs second half of recorded ride samples.
 */
export function computeRidePhysiology(
  samples: Array<{ powerWatts: number; heartRateBpm: number }>,
  currentFtp: number,
  isRampTest = false
): {
  efficiencyFactor: number;
  aerobicDecouplingPct: number;
  detectedNewFtp: number | null;
  detectionSource?: string;
  best5sWatts: number;
  best1mWatts: number;
  best5mWatts: number;
} {
  if (samples.length < 4) {
    return {
      efficiencyFactor: 0,
      aerobicDecouplingPct: 0,
      detectedNewFtp: null,
      best5sWatts: 0,
      best1mWatts: 0,
      best5mWatts: 0,
    };
  }

  const avgPower = samples.reduce((s, x) => s + x.powerWatts, 0) / samples.length;
  const avgHr = Math.max(1, samples.reduce((s, x) => s + x.heartRateBpm, 0) / samples.length);
  const efficiencyFactor = Number((avgPower / avgHr).toFixed(2));

  const mid = Math.floor(samples.length / 2);
  const firstHalf = samples.slice(0, mid);
  const secondHalf = samples.slice(mid);

  const ef1 =
    firstHalf.reduce((s, x) => s + x.powerWatts, 0) /
    Math.max(1, firstHalf.reduce((s, x) => s + x.heartRateBpm, 0));
  const ef2 =
    secondHalf.reduce((s, x) => s + x.powerWatts, 0) /
    Math.max(1, secondHalf.reduce((s, x) => s + x.heartRateBpm, 0));

  const aerobicDecouplingPct =
    ef1 > 0 ? Number((((ef1 - ef2) / ef1) * 100).toFixed(1)) : 0;

  // Rolling window best average power helper (1 sample = 1 second)
  const bestWindowAvg = (windowSec: number) => {
    if (samples.length < windowSec) return 0;
    let sum = 0;
    for (let i = 0; i < windowSec; i++) sum += samples[i].powerWatts;
    let best = sum;
    for (let i = windowSec; i < samples.length; i++) {
      sum += samples[i].powerWatts - samples[i - windowSec].powerWatts;
      if (sum > best) best = sum;
    }
    return best / windowSec;
  };

  const best5sWatts = Math.round(bestWindowAvg(5));
  const best1mWatts = Math.round(bestWindowAvg(60));
  const best5mWatts = Math.round(bestWindowAvg(300));

  let detectedNewFtp: number | null = null;
  let detectionSource: string | undefined;

  if (isRampTest && samples.length >= 60) {
    const best1m = bestWindowAvg(60);
    const est = Math.round(best1m * 0.75);
    if (est > 80 && est !== currentFtp) {
      detectedNewFtp = est;
      detectionSource = `Ramp-Test (75 % von ${Math.round(best1m)} W 1-Min-Peak)`;
    }
  } else if (samples.length >= 1200) {
    const best20m = bestWindowAvg(1200);
    const est = Math.round(best20m * 0.95);
    if (est > currentFtp) {
      detectedNewFtp = est;
      detectionSource = `20-Min-Bestwert (95 % von ${Math.round(best20m)} W)`;
    }
  }

  return {
    efficiencyFactor,
    aerobicDecouplingPct,
    detectedNewFtp,
    detectionSource,
    best5sWatts,
    best1mWatts,
    best5mWatts,
  };
}
