import type {
  PeriodizationBlock,
  PlannedWeek,
  SeasonFocus,
  SeasonPlan,
  StructuredWorkout,
  TrainingPhaseName,
  WeekdayKey,
  WeeklyAvailability,
  WorkoutInterval,
} from '../../types/cycling';

export const WEEKDAYS: WeekdayKey[] = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export const DEFAULT_WEEKLY_AVAILABILITY: WeeklyAvailability = {
  Mo: 0,
  Di: 60,
  Mi: 45,
  Do: 60,
  Fr: 0,
  Sa: 120,
  So: 90,
};

export const AVAILABILITY_PRESETS: Array<{ label: string; hours: string; values: WeeklyAvailability }> = [
  {
    label: 'Wenig Zeit',
    hours: '4.0 h',
    values: { Mo: 0, Di: 45, Mi: 0, Do: 45, Fr: 0, Sa: 90, So: 60 },
  },
  {
    label: 'Standard',
    hours: '6.3 h',
    values: { Mo: 0, Di: 60, Mi: 45, Do: 60, Fr: 0, Sa: 120, So: 90 },
  },
  {
    label: 'Ambitioniert',
    hours: '9.5 h',
    values: { Mo: 0, Di: 60, Mi: 75, Do: 60, Fr: 45, Sa: 180, So: 150 },
  },
];

function formatShortDe(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addDays(base: Date, days: number): Date {
  const n = new Date(base);
  n.setDate(n.getDate() + days);
  return n;
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(12, 0, 0, 0);
  return d;
}

/**
 * Builds a structured workout scaled accurately to `durationMin` (all targets in % FTP,
 * so changing FTP automatically recalculates every Watt target!).
 */
function buildAdaptiveWorkout(
  id: string,
  day: WeekdayKey,
  slotType: 'key_vo2' | 'key_sweetspot' | 'key_climb' | 'endurance' | 'recovery' | 'taper_opener',
  durationMin: number,
  phase: TrainingPhaseName
): StructuredWorkout {
  const totalSec = Math.max(25, durationMin) * 60;
  const wuSec = Math.min(480, Math.round(totalSec * 0.16));
  const cdSec = Math.min(360, Math.round(totalSec * 0.12));
  const mainSec = Math.max(600, totalSec - wuSec - cdSec);

  const intervals: WorkoutInterval[] = [
    { id: `${id}-wu`, name: 'Warm-up', durationSec: wuSec, targetFtpPct: 0.56, cadenceTarget: 88, zone: 1, coachCue: 'Ruhig einrollen, Beine öffnen.' },
  ];

  let title = 'Aerobe Grundlage Z2';
  let subtitle = `${durationMin} min · Fettstoffwechsel & aerobe Basis`;
  let category: StructuredWorkout['category'] = 'Endurance';
  let intensityFactor = 0.69;

  if (slotType === 'recovery') {
    title = 'Active Recovery Spin';
    subtitle = `${durationMin} min · Aktive Regeneration & Durchblutung`;
    category = 'Recovery';
    intensityFactor = 0.54;
    intervals.push({
      id: `${id}-rec`,
      name: 'Lockeres Z1 Rollen',
      durationSec: mainSec,
      targetFtpPct: 0.54,
      cadenceTarget: 90,
      zone: 1,
      coachCue: 'Wirklich locker bleiben – Erholung schafft Form.',
    });
  } else if (slotType === 'taper_opener') {
    title = 'Taper Opener (Spritzigkeit)';
    subtitle = `${durationMin} min · Kurze 105-%-Antritte bei geringem Volumen`;
    category = 'Threshold';
    intensityFactor = 0.76;
    const reps = durationMin >= 50 ? 4 : 3;
    const z2Lead = Math.max(300, mainSec - reps * 240);
    intervals.push({
      id: `${id}-lead`,
      name: 'Z2 Einrollen',
      durationSec: z2Lead,
      targetFtpPct: 0.66,
      cadenceTarget: 90,
      zone: 2,
    });
    for (let r = 0; r < reps; r++) {
      intervals.push({
        id: `${id}-op-${r}`,
        name: `Opener ${r + 1}`,
        durationSec: 90,
        targetFtpPct: 1.05,
        cadenceTarget: 96,
        zone: 5,
        coachCue: 'Kurz & spritzig, nicht ausbelasten.',
      });
      intervals.push({
        id: `${id}-opr-${r}`,
        name: 'Locker',
        durationSec: 150,
        targetFtpPct: 0.52,
        cadenceTarget: 85,
        zone: 1,
      });
    }
  } else if (slotType === 'key_vo2') {
    const reps = durationMin >= 55 ? 4 : 3;
    title = `Polarized VO2 Max ${reps} × 4 min`;
    subtitle = `${durationMin} min · Phase ${phase} · 108 % FTP Schlüsselreiz`;
    category = 'VO2 Max';
    intensityFactor = 0.89;
    const blockSec = reps * 420;
    const extraZ2 = Math.max(0, mainSec - blockSec);
    for (let r = 0; r < reps; r++) {
      intervals.push({
        id: `${id}-v-${r}`,
        name: `VO2 Intervall ${r + 1}`,
        durationSec: 240,
        targetFtpPct: 1.08,
        cadenceTarget: 95,
        zone: 5,
        coachCue: 'Gleichmässig anfahren, kontrolliert atmen.',
      });
      intervals.push({
        id: `${id}-vr-${r}`,
        name: `Erholung ${r + 1}`,
        durationSec: 180,
        targetFtpPct: 0.52,
        cadenceTarget: 84,
        zone: 1,
      });
    }
    if (extraZ2 >= 240) {
      intervals.push({
        id: `${id}-z2tail`,
        name: 'Z2 Ausdauer-Verlängerung',
        durationSec: extraZ2,
        targetFtpPct: 0.68,
        cadenceTarget: 88,
        zone: 2,
      });
    }
  } else if (slotType === 'key_climb') {
    const reps = durationMin >= 60 ? 3 : 2;
    const workSec = Math.min(720, Math.max(420, Math.floor((mainSec - reps * 180) / reps)));
    title = `Berg-Kraftausdauer ${reps} × ${Math.round(workSec / 60)} min`;
    subtitle = `${durationMin} min · 90 % FTP bei 72–75 rpm (Anstiegs-Fokus)`;
    category = 'Sweet Spot';
    intensityFactor = 0.85;
    for (let r = 0; r < reps; r++) {
      intervals.push({
        id: `${id}-cl-${r}`,
        name: `Bergblock ${r + 1}`,
        durationSec: workSec,
        targetFtpPct: 0.9,
        cadenceTarget: 74,
        zone: 4,
        coachCue: 'Ruhiger Oberkörper, runder Druck am Berg.',
      });
      intervals.push({
        id: `${id}-clr-${r}`,
        name: `Pause ${r + 1}`,
        durationSec: 180,
        targetFtpPct: 0.54,
        cadenceTarget: 90,
        zone: 1,
      });
    }
  } else if (slotType === 'key_sweetspot') {
    const reps = durationMin >= 55 ? 3 : 2;
    const workSec = Math.min(720, Math.max(420, Math.floor((mainSec - reps * 180) / reps)));
    title = `Sweet Spot ${reps} × ${Math.round(workSec / 60)} min`;
    subtitle = `${durationMin} min · Phase ${phase} · 89–92 % FTP`;
    category = 'Sweet Spot';
    intensityFactor = 0.84;
    for (let r = 0; r < reps; r++) {
      intervals.push({
        id: `${id}-ss-${r}`,
        name: `Sweet Spot ${r + 1}`,
        durationSec: workSec,
        targetFtpPct: 0.89 + r * 0.01,
        cadenceTarget: 90,
        zone: 4,
        coachCue: 'Stabiler Druck knapp unter der Schwelle.',
      });
      intervals.push({
        id: `${id}-ssr-${r}`,
        name: `Erholung ${r + 1}`,
        durationSec: 180,
        targetFtpPct: 0.54,
        cadenceTarget: 85,
        zone: 1,
      });
    }
  } else {
    // Endurance Z2 (scales cleanly up to 180+ min!)
    title = durationMin >= 110 ? `Lange Ausdauerfahrt Z2 (${durationMin}m)` : 'Aerobe Grundlage Z2';
    subtitle = `${durationMin} min · Konstant 66–70 % FTP (Z2 HF-Guard empfohlen)`;
    category = 'Endurance';
    intensityFactor = 0.68;
    intervals.push({
      id: `${id}-z2`,
      name: 'Z2 Grundlagenblock',
      durationSec: mainSec,
      targetFtpPct: 0.68,
      cadenceTarget: 89,
      zone: 2,
      coachCue: 'Lockeres Grundlagentempo — Puls im Karvonen-Z2 halten.',
    });
  }

  intervals.push({
    id: `${id}-cd`,
    name: 'Cool-down',
    durationSec: cdSec,
    targetFtpPct: 0.48,
    cadenceTarget: 85,
    zone: 1,
  });

  const tss = Math.max(12, Math.round((durationMin / 60) * intensityFactor * intensityFactor * 100));

  return {
    id,
    title,
    subtitle,
    category,
    durationMin,
    tss,
    intensityFactor,
    scheduledDay: day,
    intervals,
  };
}

/**
 * Generates a full multi-week adaptive schedule from this week up to the A-Highlight
 * (up to 14 weeks), respecting each week's Mo–So availability, season focus, phase & 3:1 deloads.
 */
export function generateMultiWeekPlan(
  seasonPlan: SeasonPlan,
  timeline: PeriodizationBlock[],
  defaultAvailability: WeeklyAvailability,
  weekOverrides: Record<number, WeeklyAvailability>,
  rebalanceCurrentWeekEasy = false,
  today = new Date()
): PlannedWeek[] {
  const totalWeeksFromTimeline = timeline.reduce((s, b) => s + b.weeks, 0);
  const weekCount = Math.max(4, Math.min(14, totalWeeksFromTimeline));
  const monday0 = getMondayOfWeek(today);

  const pickKeyTypes = (
    focus: SeasonFocus,
    phase: TrainingPhaseName,
    isDeload: boolean
  ): Array<'key_vo2' | 'key_sweetspot' | 'key_climb' | 'endurance' | 'recovery' | 'taper_opener'> => {
    if (phase === 'Taper') return ['taper_opener', 'endurance', 'recovery'];
    if (phase === 'Recovery' || isDeload) return ['endurance', 'recovery'];
    if (focus === 'climbing') {
      return phase === 'Base' ? ['key_climb', 'endurance'] : ['key_climb', 'key_vo2'];
    }
    if (focus === 'ftp') {
      return phase === 'Base' ? ['key_sweetspot', 'endurance'] : ['key_vo2', 'key_sweetspot'];
    }
    if (focus === 'endurance') {
      return ['key_sweetspot', 'endurance'];
    }
    return ['key_vo2', 'key_sweetspot'];
  };

  const weeks: PlannedWeek[] = [];
  let blockCursorWeek = 0;

  for (let w = 0; w < weekCount; w++) {
    // Resolve which PeriodizationBlock week `w` belongs to
    let phase: TrainingPhaseName = timeline[timeline.length - 1]?.phase ?? 'Base';
    let acc = 0;
    for (const blk of timeline) {
      if (w < acc + blk.weeks) {
        phase = blk.phase;
        break;
      }
      acc += blk.weeks;
    }

    const isDeload = phase !== 'Taper' && phase !== 'Recovery' && w > 0 && w % 4 === 3;
    const avail = weekOverrides[w] ?? defaultAvailability;

    const weekStart = addDays(monday0, w * 7);
    const weekEnd = addDays(weekStart, 6);
    const activeDays = WEEKDAYS.filter((d) => (avail[d] ?? 0) >= 25);

    const keySlots = pickKeyTypes(seasonPlan.focus, phase, isDeload);
    let keyAssigned = 0;
    let lastDayWasHard = false;

    const workouts: StructuredWorkout[] = activeDays.map((day, idx) => {
      let mins = avail[day];
      if (phase === 'Taper') {
        mins = Math.max(30, Math.round(mins * 0.65));
      } else if (isDeload) {
        mins = Math.max(30, Math.round(mins * 0.78));
      }

      // If current week was rebalanced after a spontaneous heavy ride, convert first key session to recovery/Z2
      if (w === 0 && rebalanceCurrentWeekEasy && idx === 0) {
        lastDayWasHard = false;
        return buildAdaptiveWorkout(`w${w}-${day}`, day, 'recovery', Math.min(45, mins), phase);
      }

      // Long weekend rides (>= 105 min) default to Z2 Endurance
      if (mins >= 105) {
        lastDayWasHard = false;
        return buildAdaptiveWorkout(`w${w}-${day}`, day, 'endurance', mins, phase);
      }

      // Assign up to 2 key sessions per week, avoiding back-to-back hard days
      if (!lastDayWasHard && keyAssigned < keySlots.length) {
        const slot = keySlots[keyAssigned];
        keyAssigned += 1;
        lastDayWasHard = slot === 'key_vo2' || slot === 'key_sweetspot' || slot === 'key_climb';
        return buildAdaptiveWorkout(`w${w}-${day}`, day, slot, mins, phase);
      }

      lastDayWasHard = false;
      return buildAdaptiveWorkout(`w${w}-${day}`, day, 'endurance', mins, phase);
    });

    const totalMin = workouts.reduce((s, wo) => s + wo.durationMin, 0);
    const totalTss = workouts.reduce((s, wo) => s + wo.tss, 0);

    weeks.push({
      weekIndex: w,
      label:
        w === 0
          ? 'Diese Woche'
          : w === 1
          ? 'Nächste Woche'
          : w === weekCount - 1 && phase === 'Taper'
          ? `Woche ${w + 1} · Event-Woche`
          : `Woche ${w + 1}`,
      dateRange: `${formatShortDe(weekStart)} – ${formatShortDe(weekEnd)}`,
      phase: isDeload ? 'Recovery' : phase,
      isDeload,
      totalMin,
      totalTss,
      availability: avail,
      workouts,
    });
    blockCursorWeek += 1;
  }

  void blockCursorWeek;
  return weeks;
}

/**
 * Extends any workout spontaneously when the athlete suddenly has more time (e.g. 90, 120, 150 min).
 * Keeps the quality intervals unchanged and appends aerobic Z2 volume before Cool-down.
 */
export function buildSpontaneousExtendedWorkout(
  base: StructuredWorkout,
  targetMinutes: number
): StructuredWorkout {
  const extraMin = Math.max(15, targetMinutes - base.durationMin);
  const extraSec = extraMin * 60;

  const intervals = [...base.intervals];
  const insertIdx = Math.max(1, intervals.length - 1);
  intervals.splice(insertIdx, 0, {
    id: `spont-z2-${Date.now()}`,
    name: `Spontane Z2-Verlängerung (+${extraMin}m)`,
    durationSec: extraSec,
    targetFtpPct: 0.67,
    cadenceTarget: 89,
    zone: 2,
    coachCue: 'Saubere aerobe Grundlage anhängen — nicht überpacen!',
  });

  const newDuration = base.durationMin + extraMin;
  const addedTss = Math.round((extraMin / 60) * 0.67 * 0.67 * 100);

  return {
    ...base,
    id: `${base.id}-ext-${newDuration}`,
    title: `${base.title} (+${extraMin}m Z2)`,
    subtitle: `Spontan verlängert auf ${newDuration} min · Qualitätsreiz + aerobes Volumen`,
    durationMin: newDuration,
    tss: base.tss + addedTss,
    intervals,
  };
}
