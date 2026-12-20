import type {
  FormSummary,
  PlannedWeek,
  RideActivity,
  RiderProfile,
  StructuredWorkout,
  WhoopDayMetric,
} from '../../types/cycling';
import { getActivityIsoDate, getLocalIsoDate } from '../gamification/gamificationEngine';

export const RPE_OPTIONS: Array<{
  value: 1 | 2 | 3 | 4;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { value: 1, label: 'Leicht', shortLabel: 'Leicht', color: '#4ade80' },
  { value: 2, label: 'Genau richtig', shortLabel: 'Optimal', color: '#38bdf8' },
  { value: 3, label: 'Hart', shortLabel: 'Hart', color: '#fbbf24' },
  { value: 4, label: 'Beine leer', shortLabel: 'Leer', color: '#f87171' },
];

export function getRpeLabel(rpe?: 1 | 2 | 3 | 4): string | null {
  if (!rpe) return null;
  return RPE_OPTIONS.find((o) => o.value === rpe)?.label ?? null;
}

export interface MorningBriefing {
  greeting: string;
  headline: string;
  message: string;
  verdict: 'push' | 'steady' | 'recover';
  recommendedDeltaPct: number | null; // e.g. -10 if WHOOP is red/low and today has a hard workout
}

export function buildMorningCoachBriefing(params: {
  profile: RiderProfile;
  latestWhoop: WhoopDayMetric;
  whoopHistory: WhoopDayMetric[];
  formSummary: FormSummary;
  todayWorkout: StructuredWorkout | undefined;
  activities: RideActivity[];
}): MorningBriefing {
  const { latestWhoop, whoopHistory, formSummary, todayWorkout, activities } = params;
  const hour = new Date().getHours();
  const greeting =
    hour < 11 ? 'Guten Morgen' : hour < 17 ? 'Hallo' : 'Guten Abend';

  const hasWhoop = latestWhoop.recoveryPct > 0;
  const rec = latestWhoop.recoveryPct;
  const recent7 = whoopHistory.slice(-7);
  const avgHrv =
    recent7.length > 0
      ? Math.round(recent7.reduce((s, d) => s + d.hrvMs, 0) / recent7.length)
      : latestWhoop.hrvMs;
  const hrvDelta = latestWhoop.hrvMs - avgHrv;

  const recentRpes = activities
    .slice(0, 3)
    .map((a) => a.rpe)
    .filter((r): r is 1 | 2 | 3 | 4 => Boolean(r));
  const heavyLegs = recentRpes.length >= 2 && recentRpes[0] >= 3 && recentRpes[1] >= 3;
  const freshLegs = recentRpes.length >= 2 && recentRpes[0] <= 2 && recentRpes[1] <= 2;

  const isHardToday =
    Boolean(todayWorkout) &&
    (todayWorkout!.category === 'Threshold' ||
      todayWorkout!.category === 'VO2 Max' ||
      todayWorkout!.category === 'Sweet Spot');

  // Red WHOOP or fatigued + heavy legs -> protect rider & offer 1-click -10% adjustment
  if ((hasWhoop && rec < 34) || (formSummary.tsb < -24 && heavyLegs)) {
    return {
      greeting,
      headline: hasWhoop ? `WHOOP Rot (${rec} %) — heute klug dosieren` : 'Hohe Vorbelastung — heute dosieren',
      message: todayWorkout
        ? isHardToday
          ? `Dein Körper meldet Erholungsbedarf (${hasWhoop ? `Recovery ${rec} %, HRV ${latestWhoop.hrvMs} ms` : `Form TSB ${formSummary.tsb}`}). Ich empfehle dir für «${todayWorkout.title}» heute −10 % Ziel-Watt oder lockeres Ausrollen — dein Wochen-Streak bleibt per WHOOP-Schutzschild sicher.`
          : `Dein Körper braucht heute Ruhe (${hasWhoop ? `Recovery ${rec} %` : `TSB ${formSummary.tsb}`}). Fahr «${todayWorkout.title}» ganz entspannt ohne Druck — Qualität kommt über Erholung.`
        : `Perfekt, dass heute Ruhetag ist (${hasWhoop ? `WHOOP ${rec} %` : `TSB ${formSummary.tsb}`}). Schlaf, Flüssigkeit und lockeres Dehnen machen dich morgen wieder stark.`,
      verdict: 'recover',
      recommendedDeltaPct: todayWorkout && isHardToday && !todayWorkout.completed ? -10 : null,
    };
  }

  // Green WHOOP -> push cleanly
  if (hasWhoop && rec >= 67) {
    const hrvNote = hrvDelta >= 3 ? ` (HRV +${hrvDelta} ms über Schnitt)` : '';
    return {
      greeting,
      headline: `WHOOP Grün (${rec} %)${hrvNote} — grünes Licht!`,
      message: todayWorkout
        ? todayWorkout.completed
          ? `Stark — «${todayWorkout.title}» ist heute schon im Kasten (★). Jetzt sauber regenerieren und Eiweiss + Kohlenhydrate auffüllen.`
          : `Starke Ausgangslage mit ${rec} % Recovery${freshLegs ? ' und frischen Beinen aus den letzten Einheiten' : ''}. «${todayWorkout.title}» (${todayWorkout.durationMin} min) passt heute punktgenau — sauber im Zielbereich bleiben!`
        : `Deine Erholung ist mit ${rec} % top. Heute steht Ruhetag im Plan — perfekt für Superkompensation oder eine lockere 45-min-Z2-Spontanrunde, falls es in den Beinen kribbelt.`,
      verdict: 'push',
      recommendedDeltaPct: null,
    };
  }

  // Amber / Steady
  return {
    greeting,
    headline: hasWhoop ? `WHOOP Gelb (${rec} %) — stabil auf Kurs` : 'Stabil auf Kurs',
    message: todayWorkout
      ? todayWorkout.completed
        ? `Heute schon erledigt (★ «${todayWorkout.title}») — genau so baut man beständig Form auf.`
        : heavyLegs
        ? `Deine letzten Einheiten fühlten sich hart an${hasWhoop ? ` und WHOOP liegt bei ${rec} %` : ''}. Starte «${todayWorkout.title}» kontrolliert und achte auf den Puls — bei Bedarf einfach −7 % senken.`
        : `Solide Ausgangslage${hasWhoop ? ` (${rec} % Recovery)` : ''}. «${todayWorkout.title}» (${todayWorkout.durationMin} min · ${todayWorkout.tss} TSS) zahlt direkt auf deinen Wochenfokus ein.`
      : `Heute ist geplanter Ruhetag — genau richtig, um die letzten Reize zu verarbeiten und frisch in die nächste Einheit zu gehen.`,
    verdict: 'steady',
    recommendedDeltaPct: todayWorkout && isHardToday && heavyLegs && !todayWorkout.completed ? -7 : null,
  };
}

export interface FuelingAdvice {
  carbsPerHourG: number;
  totalCarbsG: number;
  bidons: string;
  headline: string;
  tip: string;
}

export function computeRideFuelingAdvice(
  durationMin: number,
  category: StructuredWorkout['category'] | 'Free',
  tss: number
): FuelingAdvice {
  const hrs = Math.max(0.5, durationMin / 60);
  const isIntense = category === 'Threshold' || category === 'VO2 Max' || category === 'Sweet Spot' || tss >= 65;

  if (durationMin < 45 && !isIntense) {
    return {
      carbsPerHourG: 0,
      totalCarbsG: 0,
      bidons: '1 Bidon Wasser / Elektrolyte',
      headline: 'Wasser & Elektrolyte genügen',
      tip: 'Unter 45 min locker braucht es keine Extra-Carbs — regelmässig trinken reicht.',
    };
  }
  if (durationMin <= 65) {
    const carbs = isIntense ? 45 : 30;
    const total = Math.round(carbs * hrs);
    return {
      carbsPerHourG: carbs,
      totalCarbsG: total,
      bidons: '1 Bidon (600–750 ml)',
      headline: `~${total} g Carbs · 1 Bidon`,
      tip: isIntense
        ? 'Vor dem Start 1 Banane oder Drink-Mix im Bidon — hält die Watt in den letzten Intervallen stabil.'
        : '1 Bidon mit leichtem Drink-Mix oder Wasser + Prise Salz hält den Puls-Drift tief.',
    };
  }
  const carbsPerHourG = isIntense ? 75 : 60;
  const totalCarbsG = Math.round(carbsPerHourG * hrs);
  const bidonCount = (hrs * 1.1).toFixed(1).replace('.0', '');
  return {
    carbsPerHourG,
    totalCarbsG,
    bidons: `${bidonCount} Bidons`,
    headline: `${carbsPerHourG} g Carbs/h (~${totalCarbsG} g total) · ${bidonCount} Bidons`,
    tip: 'Alle 20 min trinken & verpflegen — WorldTour-Fueling verhindert Einbrüche und beschleunigt die Erholung.',
  };
}

export interface WeeklyBudgetSummary {
  doneMin: number;
  plannedMin: number;
  doneTss: number;
  plannedTss: number;
  pctMin: number;
  pctTss: number;
  doneRidesCount: number;
  plannedRidesCount: number;
  avgEf: number | null;
  avgWhoopRecovery: number | null;
  rampWarning: string | null;
  reviewHeadline: string;
  reviewText: string;
}

function getIsoWeekKey(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '0000-W00';
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function computeWeeklyBudgetAndReview(params: {
  plannedWeeks: PlannedWeek[];
  activities: RideActivity[];
  whoopHistory: WhoopDayMetric[];
}): WeeklyBudgetSummary {
  const { plannedWeeks, activities, whoopHistory } = params;
  const currentWeek = plannedWeeks[0];
  const now = new Date();
  const currentIsoWeek = getIsoWeekKey(getLocalIsoDate(now));

  const thisWeekRides = activities.filter(
    (a) => getIsoWeekKey(getActivityIsoDate(a)) === currentIsoWeek
  );
  const doneMin = thisWeekRides.reduce((s, a) => s + (a.durationMin || 0), 0);
  const doneTss = thisWeekRides.reduce((s, a) => s + (a.tss || 0), 0);
  const plannedMin = currentWeek?.totalMin ?? 0;
  const plannedTss = currentWeek?.totalTss ?? 0;

  const pctMin = plannedMin > 0 ? Math.min(100, Math.round((doneMin / plannedMin) * 100)) : 0;
  const pctTss = plannedTss > 0 ? Math.min(100, Math.round((doneTss / plannedTss) * 100)) : 0;

  const plannedRidesCount = currentWeek?.workouts.length ?? 0;
  const doneRidesCount = currentWeek?.workouts.filter((w) => w.completed).length ?? thisWeekRides.length;

  // Efficiency Factor average this week
  const efs = thisWeekRides
    .map((a) =>
      a.efficiencyFactor ?? (a.normalizedPower > 40 && a.avgHr > 60 ? a.normalizedPower / a.avgHr : 0)
    )
    .filter((v) => v > 0);
  const avgEf = efs.length > 0 ? Number((efs.reduce((s, v) => s + v, 0) / efs.length).toFixed(2)) : null;

  const recent7Whoop = whoopHistory.slice(-7).filter((d) => d.recoveryPct > 0);
  const avgWhoopRecovery =
    recent7Whoop.length > 0
      ? Math.round(recent7Whoop.reduce((s, d) => s + d.recoveryPct, 0) / recent7Whoop.length)
      : null;

  // Ramp-rate check: compare current plannedMin against prior 3 weeks actual average
  let priorMinTotal = 0;
  let priorWeeksWithData = 0;
  for (let offset = 1; offset <= 3; offset++) {
    const probe = new Date(now.getTime() - offset * 7 * 86400000);
    const wkKey = getIsoWeekKey(getLocalIsoDate(probe));
    const wkMin = activities
      .filter((a) => getIsoWeekKey(getActivityIsoDate(a)) === wkKey)
      .reduce((s, a) => s + (a.durationMin || 0), 0);
    if (wkMin > 0) {
      priorMinTotal += wkMin;
      priorWeeksWithData += 1;
    }
  }

  let rampWarning: string | null = null;
  if (priorWeeksWithData >= 2 && plannedMin > 0) {
    const priorAvgMin = priorMinTotal / priorWeeksWithData;
    const jumpPct = Math.round(((plannedMin - priorAvgMin) / Math.max(60, priorAvgMin)) * 100);
    if (jumpPct > 22) {
      rampWarning = `Umfang +${jumpPct} % über deinem 3-Wochen-Schnitt (${(priorAvgMin / 60).toFixed(1)} h → ${(plannedMin / 60).toFixed(1)} h). Halte die zusätzlichen Minuten locker in Z2, um Überlastung zu vermeiden.`;
    }
  }

  const nextWeek = plannedWeeks[1];
  const reviewHeadline =
    doneRidesCount >= plannedRidesCount && plannedRidesCount > 0
      ? `Wochen-Rückblick: Perfekte Woche (${doneRidesCount}/${plannedRidesCount} ★)`
      : `Wochen-Stand: ${(doneMin / 60).toFixed(1)} h von ${(plannedMin / 60).toFixed(1)} h (${pctMin} %)`;

  const reviewText = [
    `Du hast diese Woche ${thisWeekRides.length} Einheiten (${(doneMin / 60).toFixed(1)} h · ${doneTss} TSS) absolviert`,
    avgEf ? `bei einer Motor-Effizienz von Ø ${avgEf} W/bpm` : '',
    avgWhoopRecovery ? `und Ø ${avgWhoopRecovery} % WHOOP-Erholung.` : '.',
    nextWeek
      ? `Nächste Woche (${nextWeek.dateRange}): ${nextWeek.isDeload ? 'Entlastungswoche (Deload)' : `Phase ${nextWeek.phase}`} mit ${(nextWeek.totalMin / 60).toFixed(1)} h (${nextWeek.totalTss} TSS).`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    doneMin,
    plannedMin,
    doneTss,
    plannedTss,
    pctMin,
    pctTss,
    doneRidesCount,
    plannedRidesCount,
    avgEf,
    avgWhoopRecovery,
    rampWarning,
    reviewHeadline,
    reviewText,
  };
}
