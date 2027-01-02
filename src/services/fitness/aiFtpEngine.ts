import type {
  FormSummary,
  RideActivity,
  RiderProfile,
  WhoopDayMetric,
} from '../../types/cycling';

export type AiFtpConfidence = 'low' | 'medium' | 'high';
export type DailyReadinessStatus = 'push' | 'normal' | 'moderate' | 'recover';

export interface AiFtpEstimate {
  /** Current anchor FTP from rider profile */
  profileFtp: number;
  /** Smoothed 4-6 week estimated physiological FTP */
  estimatedFtp: number;
  /** estimatedFtp - profileFtp */
  deltaWatts: number;
  /** Confidence level based on qualifying Watt+HR rides & consistency */
  confidence: AiFtpConfidence;
  confidenceLabel: string;
  /** Number of qualifying Watt+HR rides in the 42-day window */
  qualifyingRidesCount: number;
  /** Minimum rides required before recommending an FTP update */
  minRidesRequired: number;
  /** True only when confidence is medium/high and |deltaWatts| is meaningful */
  shouldRecommendUpdate: boolean;
  /** Human-readable explanation of why the AI-eFTP is higher, lower, or on target */
  trendReason: string;
  /** Average Efficiency Factor (W/bpm) of the qualifying rides */
  avgEf: number | null;
  /** Total Smart HF-Guard downward cuts across the last 28 days */
  recentHrGuardCuts: number;
  /** Days since last Ramp/20-min test or FTP change (null if unknown) */
  daysSinceLastCalibration: number | null;
  /** True when >= 49 days (7 weeks) since last full test calibration */
  calibrationDue: boolean;
  calibrationNote: string;

  /** Today's callable performance factor (88% .. 103%) from WHOOP + TSB */
  dailyReadinessPct: number;
  /** Today's callable daily FTP (profileFtp * dailyReadinessPct) */
  dailyFtpWatts: number;
  dailyStatus: DailyReadinessStatus;
  dailyLabel: string;
  dailyReason: string;
  /** Suggested one-tap today workout intensity delta (e.g. -6, 0, +2) */
  suggestedTodayDeltaPct: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function resolveIsoDate(act: RideActivity): string {
  if (act.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(act.isoDate)) return act.isoDate;
  const parts = (act.date || '').split('.');
  if (parts.length === 3 && parts[2]?.length === 4) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return '';
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T12:00:00`);
  const b = Date.parse(`${toIso}T12:00:00`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round((b - a) / 86400000);
}

/**
 * Computes two distinct, sports-science-grounded metrics from FormBuilder's collected data:
 * 1. AI-eFTP Trend (42-day smoothed physiological threshold estimate from Power/HRR%, drift, RPE, HF-Guard)
 * 2. Daily Callable FTP ("Tages-Abrufbarkeit", 88-103% of profile FTP based on WHOOP + PMC TSB)
 */
export function computeAiFtpAndDailyReadiness(params: {
  profile: RiderProfile;
  activities: RideActivity[];
  whoopHistory: WhoopDayMetric[];
  formSummary: FormSummary;
  todayIso: string;
}): AiFtpEstimate {
  const { profile, activities, whoopHistory, formSummary, todayIso } = params;
  const profileFtp = Math.max(80, Math.round(profile.ftp));
  const minRidesRequired = 4;

  // Baseline resting HR: prefer 7-day WHOOP median/average if available, fallback to profile
  const recentWhoop = whoopHistory.filter((d) => d.recoveryPct > 0 || d.restingHr > 30);
  const recent7Whoop = recentWhoop.slice(-7);
  const whoopRhrDays = recent7Whoop.filter((d) => d.restingHr >= 32 && d.restingHr <= 95);
  const restingHr =
    whoopRhrDays.length >= 3
      ? Math.round(whoopRhrDays.reduce((s, d) => s + d.restingHr, 0) / whoopRhrDays.length)
      : Math.max(35, profile.restingHrBaseline || 50);
  const maxHr = Math.max(restingHr + 50, profile.maxHr || 186);
  const hrrSpan = Math.max(45, maxHr - restingHr);

  // ==================== 1. AI-eFTP TREND (42-DAY WINDOW) ====================
  interface WeightedSample {
    estFtp: number;
    weight: number;
    ef: number;
    isQualityZone: boolean;
  }

  const samples: WeightedSample[] = [];
  let recentHrGuardCuts = 0;

  activities.forEach((act) => {
    const iso = resolveIsoDate(act);
    if (!iso) return;
    const ageDays = diffDaysIso(iso, todayIso);
    if (ageDays < 0 || ageDays > 42) return;

    const hrGuardDowns = (act.hrGuardEvents ?? []).filter((e) => e.direction === 'down').length;
    if (ageDays <= 28) {
      recentHrGuardCuts += hrGuardDowns;
    }

    // Only use genuine cycling rides with real power AND real HR and >= 20 min duration
    const power = act.normalizedPower > 50 ? act.normalizedPower : act.avgPower;
    if (!power || power < 60) return;
    if (!act.avgHr || act.avgHr < restingHr + 25 || act.avgHr > maxHr) return;
    if ((act.durationMin || 0) < 20) return;

    const hrrPct = clamp((act.avgHr - restingHr) / hrrSpan, 0.42, 0.96);
    // Steady-state physiological mapping: 87.5% HRR ≈ 100% FTP, slope 1.42 (%FTP per %HRR)
    const expectedFtpFrac = clamp(1.0 + (hrrPct - 0.875) * 1.42, 0.46, 1.12);
    let rideEst = power / expectedFtpFrac;

    // Modulate conservatively using aerobic decoupling (HR drift)
    if (act.aerobicDecouplingPct !== undefined && act.aerobicDecouplingPct > 0) {
      if (act.aerobicDecouplingPct <= 3.5 && act.durationMin >= 45) {
        rideEst *= 1.015;
      } else if (act.aerobicDecouplingPct >= 8.0) {
        rideEst *= 0.97;
      }
    }

    // Modulate if Smart HF-Guard had to reduce ERG watts due to elevated HR
    if (hrGuardDowns > 0) {
      rideEst *= Math.max(0.94, 1 - hrGuardDowns * 0.015);
    }

    // Modulate slightly with subjective RPE if recorded (1=Leicht .. 4=Beine leer)
    if (act.rpe === 1 && hrrPct >= 0.72) {
      rideEst *= 1.02;
    } else if (act.rpe === 4 && hrrPct <= 0.72) {
      rideEst *= 0.97;
    }

    // Hard outlier protection per ride so a hot room or HR glitch cannot distort the trend
    const clampedEst = clamp(rideEst, profileFtp * 0.78, profileFtp * 1.22);

    const recencyWeight = Math.exp(-ageDays / 24);
    const durationWeight = clamp(act.durationMin / 50, 0.55, 1.35);
    const zoneWeight = hrrPct >= 0.72 ? 1.3 : hrrPct >= 0.62 ? 1.0 : 0.65;
    const totalWeight = recencyWeight * durationWeight * zoneWeight;

    const ef = act.efficiencyFactor && act.efficiencyFactor > 0 ? act.efficiencyFactor : power / act.avgHr;

    samples.push({
      estFtp: clampedEst,
      weight: totalWeight,
      ef,
      isQualityZone: hrrPct >= 0.72,
    });
  });

  const qualifyingRidesCount = samples.length;
  const avgEf =
    qualifyingRidesCount > 0
      ? Number((samples.reduce((s, x) => s + x.ef, 0) / qualifyingRidesCount).toFixed(2))
      : null;

  let estimatedFtp = profileFtp;
  let confidence: AiFtpConfidence = 'low';
  let confidenceLabel = 'Aufbau';
  let trendReason = `Noch zu wenige Watt+Puls-Fahrten (${qualifyingRidesCount}/${minRidesRequired}) in den letzten 6 Wochen für eine verlässliche Trend-Schätzung.`;

  if (qualifyingRidesCount > 0) {
    const sumW = samples.reduce((s, x) => s + x.weight, 0);
    const weightedMean = samples.reduce((s, x) => s + x.estFtp * x.weight, 0) / Math.max(0.001, sumW);

    // Weighted standard deviation to measure consistency across rides
    const variance =
      samples.reduce((s, x) => s + x.weight * Math.pow(x.estFtp - weightedMean, 2), 0) /
      Math.max(0.001, sumW);
    const stdDevPct = (Math.sqrt(variance) / Math.max(80, weightedMean)) * 100;
    const hasQualityRide = samples.some((s) => s.isQualityZone);

    if (qualifyingRidesCount >= 5 || (qualifyingRidesCount >= 4 && hasQualityRide && stdDevPct <= 7.5)) {
      confidence = 'high';
      confidenceLabel = 'Hohe Sicherheit';
    } else if (qualifyingRidesCount >= 3) {
      confidence = 'medium';
      confidenceLabel = 'Mittlere Sicherheit';
    } else {
      confidence = 'low';
      confidenceLabel = 'Noch im Aufbau';
    }

    // Gentle shrinkage toward anchor FTP so the trend stays smooth & never oscillates nervously
    const blendFactor = confidence === 'high' ? 0.88 : confidence === 'medium' ? 0.72 : 0.45;
    let blended = weightedMean * blendFactor + profileFtp * (1 - blendFactor);

    // Sanity check against 5-min peak power if recorded (FTP rarely exceeds 88% of 5-min best)
    if (profile.powerBests?.m5 && profile.powerBests.m5 > 120) {
      const physiologicalCeiling = Math.round(profile.powerBests.m5 * 0.88);
      if (blended > physiologicalCeiling && blended > profileFtp) {
        blended = Math.max(profileFtp, physiologicalCeiling);
      }
    }

    estimatedFtp = Math.round(blended);
  }

  const deltaWatts = estimatedFtp - profileFtp;
  const shouldRecommendUpdate =
    (confidence === 'high' && Math.abs(deltaWatts) >= 5) ||
    (confidence === 'medium' && qualifyingRidesCount >= minRidesRequired && Math.abs(deltaWatts) >= 7);

  if (qualifyingRidesCount >= 3) {
    if (deltaWatts >= 5) {
      trendReason = `Dein Motor zieht über die letzten ${qualifyingRidesCount} Watt+Puls-Fahrten spürbar mehr Leistung pro Herzschlag (Ø EF ${avgEf ?? '–'} W/bpm) — geschätzt +${deltaWatts} W über deiner aktuellen Profil-FTP.`;
    } else if (deltaWatts <= -5) {
      trendReason =
        recentHrGuardCuts >= 2
          ? `Der Smart HF-Guard musste in den letzten 4 Wochen ${recentHrGuardCuts}× reduzieren und dein Puls liegt relativ zur Leistung höher — deine aktuelle FTP wirkt ca. ${Math.abs(deltaWatts)} W zu hoch.`
          : `Über die letzten ${qualifyingRidesCount} Fahrten liegt dein Puls relativ zu den Watt etwas höher — eine sanfte Anpassung um ${deltaWatts} W lässt Z2 und Intervalle wieder sauber treffen.`;
    } else {
      trendReason = `Deine Profil-FTP (${profileFtp} W) passt über die letzten ${qualifyingRidesCount} Watt+Puls-Fahrten (Ø EF ${avgEf ?? '–'} W/bpm) sehr präzise zu deiner aktuellen Physiologie.`;
    }
  }

  // Last calibration / test check (Ramp or 20-min or manual history)
  const ftpHistory = Array.isArray(profile.ftpHistory) ? profile.ftpHistory : [];
  const lastTestEntry = [...ftpHistory]
    .reverse()
    .find((h) => h.source === 'ramp' || h.source === '20min');
  const lastAnyEntry = ftpHistory[ftpHistory.length - 1];
  const refCalibrationIso = lastTestEntry?.isoDate ?? lastAnyEntry?.isoDate ?? null;
  const daysSinceLastCalibration = refCalibrationIso ? diffDaysIso(refCalibrationIso, todayIso) : null;
  const calibrationDue = daysSinceLastCalibration === null || daysSinceLastCalibration >= 49;

  const calibrationNote =
    lastTestEntry && daysSinceLastCalibration !== null
      ? daysSinceLastCalibration >= 49
        ? `Letzter FTP-Test vor ${Math.round(daysSinceLastCalibration / 7)} Wochen (${lastTestEntry.ftp} W) — alle 6–8 Wochen ein Ramp-Test oder 20-Min-Anstieg eicht deine Kurve messerscharf.`
        : `Gut geeicht: letzter FTP-Test vor ${daysSinceLastCalibration} Tagen (${lastTestEntry.ftp} W).`
      : 'Tipp: Alle 6–8 Wochen einmal einen Ramp-Test oder 20-Min-Anstieg fahren, um die KI-Schätzung messerscharf zu eichen.';

  // ==================== 2. DAILY READINESS / TAGES-FTP (TODAY ONLY) ====================
  const latestWhoop = recentWhoop[recentWhoop.length - 1] ?? null;
  const hasWhoop = Boolean(latestWhoop && latestWhoop.recoveryPct > 0);
  const hrvBaselineDays = recentWhoop.slice(-14).filter((d) => d.hrvMs > 10);
  const avgHrv14 =
    hrvBaselineDays.length >= 4
      ? hrvBaselineDays.reduce((s, d) => s + d.hrvMs, 0) / hrvBaselineDays.length
      : null;

  let readinessFactor = 1.0;
  const reasons: string[] = [];

  if (hasWhoop && latestWhoop) {
    const rec = latestWhoop.recoveryPct;
    if (rec >= 80) {
      readinessFactor += 0.025;
      reasons.push(`WHOOP ${rec} % (Top-Erholung)`);
    } else if (rec >= 67) {
      readinessFactor += 0.01;
      reasons.push(`WHOOP ${rec} % (grün)`);
    } else if (rec >= 50) {
      readinessFactor -= 0.02;
      reasons.push(`WHOOP ${rec} % (gelb)`);
    } else if (rec >= 34) {
      readinessFactor -= 0.05;
      reasons.push(`WHOOP ${rec} % (tief-gelb)`);
    } else {
      readinessFactor -= 0.085;
      reasons.push(`WHOOP ${rec} % (rot)`);
    }

    if (avgHrv14 && latestWhoop.hrvMs > 0) {
      const hrvDiffPct = ((latestWhoop.hrvMs - avgHrv14) / avgHrv14) * 100;
      if (hrvDiffPct >= 10) {
        readinessFactor += 0.01;
        reasons.push(`HRV +${Math.round(hrvDiffPct)} %`);
      } else if (hrvDiffPct <= -12) {
        readinessFactor -= 0.02;
        reasons.push(`HRV ${Math.round(hrvDiffPct)} %`);
      }
    }

    if (latestWhoop.sleepPerfPct > 0 && latestWhoop.sleepPerfPct < 65) {
      readinessFactor -= 0.02;
      reasons.push(`Schlaf ${latestWhoop.sleepPerfPct} %`);
    } else if (latestWhoop.sleepPerfPct >= 88) {
      readinessFactor += 0.005;
    }
  } else {
    reasons.push('Ohne heutigen WHOOP-Wert (PMC-Basis)');
  }

  // PMC Fatigue (TSB)
  if (formSummary.tsb >= 5) {
    readinessFactor += 0.01;
    reasons.push(`frische Beine (TSB +${formSummary.tsb})`);
  } else if (formSummary.tsb <= -18) {
    readinessFactor -= 0.03;
    reasons.push(`hohe Ermüdung (TSB ${formSummary.tsb})`);
  } else if (formSummary.tsb <= -10) {
    readinessFactor -= 0.015;
    reasons.push(`Vorbelastung (TSB ${formSummary.tsb})`);
  }

  const dailyReadinessPct = clamp(Math.round(readinessFactor * 100), 88, 103);
  const dailyFtpWatts = Math.round(profileFtp * (dailyReadinessPct / 100));

  let dailyStatus: DailyReadinessStatus = 'normal';
  let dailyLabel = 'Normal (100 %)';
  let suggestedTodayDeltaPct = 0;

  if (dailyReadinessPct >= 102) {
    dailyStatus = 'push';
    dailyLabel = `Grünes Licht (+${dailyReadinessPct - 100} %)`;
    suggestedTodayDeltaPct = dailyReadinessPct - 100;
  } else if (dailyReadinessPct >= 98) {
    dailyStatus = 'normal';
    dailyLabel = `Volle Power (${dailyReadinessPct} %)`;
    suggestedTodayDeltaPct = 0;
  } else if (dailyReadinessPct >= 93) {
    dailyStatus = 'moderate';
    dailyLabel = `Leicht gedrosselt (${dailyReadinessPct - 100} %)`;
    suggestedTodayDeltaPct = dailyReadinessPct - 100;
  } else {
    dailyStatus = 'recover';
    dailyLabel = `Schongang (${dailyReadinessPct - 100} %)`;
    suggestedTodayDeltaPct = dailyReadinessPct - 100;
  }

  const dailyReason =
    dailyStatus === 'push'
      ? `${reasons.join(' · ')} — heute darfst du bei Schlüssel-Intervallen voll drücken.`
      : dailyStatus === 'normal'
      ? `${reasons.join(' · ')} — sauber im Plan bei 100 % deiner Basis-FTP.`
      : dailyStatus === 'moderate'
      ? `${reasons.join(' · ')} — Ziel-Watt nur für heute leicht senken, Basis-FTP bleibt stabil.`
      : `${reasons.join(' · ')} — heute bewusst locker bleiben, damit du nicht ins Übertraining fährst.`;

  return {
    profileFtp,
    estimatedFtp,
    deltaWatts,
    confidence,
    confidenceLabel,
    qualifyingRidesCount,
    minRidesRequired,
    shouldRecommendUpdate,
    trendReason,
    avgEf,
    recentHrGuardCuts,
    daysSinceLastCalibration,
    calibrationDue,
    calibrationNote,
    dailyReadinessPct,
    dailyFtpWatts,
    dailyStatus,
    dailyLabel,
    dailyReason,
    suggestedTodayDeltaPct,
  };
}
