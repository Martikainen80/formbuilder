import type {
  PlannedWeek,
  RideActivity,
  RiderProfile,
  StructuredWorkout,
  WhoopDayMetric,
} from '../../types/cycling';

export interface MonthlyChallenge {
  id: string;
  title: string;
  description: string;
  current: number;
  target: number;
  unit: string;
  pct: number;
  completed: boolean;
}

export interface GamificationBadge {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  tier: 'gold' | 'silver' | 'emerald' | 'sky';
  meta?: string;
}

export interface GamificationSummary {
  xp: number;
  level: number;
  title: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelProgressPct: number;
  weekStreak: number;
  perfectWeeksCount: number;
  completedPlanWorkouts: number;
  currentWeekCompleted: number;
  currentWeekTotal: number;
  isCurrentWeekPerfect: boolean;
  whoopShieldActive: boolean;
  whoopShieldReason: string | null;
  totalStarsEarned: number;
  monthlyChallenges: MonthlyChallenge[];
  badges: GamificationBadge[];
  unlockedBadgesCount: number;
  monthLabel: string;
}

const LEVEL_TIERS: Array<{ minXp: number; title: string }> = [
  { minXp: 0, title: 'Rookie' },
  { minXp: 300, title: 'Tempomacher' },
  { minXp: 750, title: 'Ausdauer-Motor' },
  { minXp: 1400, title: 'Alpen-Kletterer' },
  { minXp: 2300, title: 'Schwellen-Jäger' },
  { minXp: 3500, title: 'Norwegen-Maschine' },
  { minXp: 5000, title: 'Pass-Kapitän' },
  { minXp: 7000, title: 'Grand-Tour-Motor' },
  { minXp: 9500, title: 'Berg-Domestik' },
  { minXp: 12500, title: 'Alpen-Profi' },
  { minXp: 16000, title: 'GC-Leader' },
  { minXp: 20000, title: 'FormBuilder-Legende' },
];

export function getLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getActivityIsoDate(act: Pick<RideActivity, 'isoDate' | 'date'>): string {
  if (act.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(act.isoDate)) {
    return act.isoDate;
  }
  const parts = act.date.split('.');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return getLocalIsoDate();
}

/**
 * Removes accidental duplicate FormBuilder rides saved on the same day with identical
 * title and near-identical duration/power (e.g. from double-clicking Finish).
 */
export function dedupeFormBuilderActivities(activities: RideActivity[]): RideActivity[] {
  const result: RideActivity[] = [];
  for (const act of activities) {
    const isFb = (act.source ?? 'formbuilder') === 'formbuilder';
    if (!isFb) {
      result.push(act);
      continue;
    }
    const actIso = getActivityIsoDate(act);
    const normTitle = act.title.trim().toLowerCase();
    const existingIdx = result.findIndex((other) => {
      if ((other.source ?? 'formbuilder') !== 'formbuilder') return false;
      const otherIso = getActivityIsoDate(other);
      if (otherIso !== actIso) return false;
      if (other.title.trim().toLowerCase() !== normTitle) return false;
      return (
        Math.abs(other.durationMin - act.durationMin) <= 2 &&
        Math.abs(other.avgPower - act.avgPower) <= 5
      );
    });

    if (existingIdx === -1) {
      result.push(act);
    } else {
      // Keep the richer entry (e.g. Strava synced or with interval stars / higher distance)
      const existing = result[existingIdx];
      const actScore =
        (act.stravaSynced ? 4 : 0) +
        (act.intervalStars !== undefined ? 2 : 0) +
        (act.distanceKm > existing.distanceKm ? 1 : 0);
      const existingScore =
        (existing.stravaSynced ? 4 : 0) +
        (existing.intervalStars !== undefined ? 2 : 0) +
        (existing.distanceKm > act.distanceKm ? 1 : 0);
      if (actScore > existingScore) {
        result[existingIdx] = act;
      }
    }
  }
  return result;
}

/**
 * Returns the weekday label in German (Mo..So) for a YYYY-MM-DD date string.
 */
export function getGermanWeekdayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 'Heute';
  const dt = new Date(y, m - 1, d);
  const map = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  return map[dt.getDay()] ?? 'Heute';
}

function getIsoWeekKeyForDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '0000-W00';
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Enriches dynamically generated PlannedWeek[] strictly from REAL recorded activities
 * (FormBuilder, Strava, WHOOP) matching the exact calendar date (YYYY-MM-DD) <= today:
 * - Never marks future days (e.g. Saturday when today is Thursday) as completed.
 * - Never carries over stale completion flags from previous weeks.
 * - Deleting an activity automatically removes its completion status.
 */
export function enrichPlannedWeeksWithCompletion(
  weeks: PlannedWeek[],
  activities: RideActivity[]
): PlannedWeek[] {
  const todayIso = getLocalIsoDate();
  const currentIsoWeek = getIsoWeekKeyForDate(todayIso);
  const validActivities = activities.filter((a) => {
    const iso = getActivityIsoDate(a);
    return a.durationMin >= 10 && iso <= todayIso;
  });
  const currentWeekActivities = validActivities.filter(
    (a) => getIsoWeekKeyForDate(getActivityIsoDate(a)) === currentIsoWeek
  );
  const dayOrder: Record<string, number> = { Mo: 0, Di: 1, Mi: 2, Do: 3, Fr: 4, Sa: 5, So: 6 };

  return weeks.map((week, wIdx) => {
    const matchedActivityIds = new Set<string>();
    const enrichedWorkouts: StructuredWorkout[] = week.workouts.map((wo) => {
      const woIso = wo.scheduledIsoDate;
      // Future days (or missing date) can NEVER be marked completed!
      if (!woIso || woIso > todayIso) {
        return {
          ...wo,
          completed: false,
          completedAt: undefined,
          completedSource: undefined,
          completedActivityTitle: undefined,
          completedStars: undefined,
          completedMaxStars: undefined,
        };
      }

      // Match ONLY a real activity recorded on this exact calendar date (YYYY-MM-DD)
      const sameDateActivities = validActivities.filter(
        (a) => getActivityIsoDate(a) === woIso && !matchedActivityIds.has(a.id)
      );
      const dayMatch =
        sameDateActivities.find((a) => a.workoutId === wo.id) ??
        sameDateActivities.find((a) => (a.source ?? 'formbuilder') === 'formbuilder') ??
        sameDateActivities[0];

      if (dayMatch) {
        matchedActivityIds.add(dayMatch.id);
        const src =
          dayMatch.source === 'strava'
            ? ('strava' as const)
            : dayMatch.source === 'whoop'
            ? ('whoop' as const)
            : ('formbuilder' as const);
        return {
          ...wo,
          completed: true,
          completedAt: getActivityIsoDate(dayMatch),
          completedSource: src,
          completedActivityTitle: src !== 'formbuilder' ? dayMatch.title : undefined,
          completedStars: dayMatch.intervalStars,
          completedMaxStars: dayMatch.intervalMaxStars,
        };
      }

      return {
        ...wo,
        completed: false,
        completedAt: undefined,
        completedSource: undefined,
        completedActivityTitle: undefined,
        completedStars: undefined,
        completedMaxStars: undefined,
      };
    });

    // IRONCLAD PROTECTION FOR WEEK 0: Show real completed external or unplanned trainings honestly — NEVER invent fake FTP intervals!
    if (wIdx === 0 && currentWeekActivities.length > 0) {
      const coveredDays = new Set(
        enrichedWorkouts.filter((w) => w.completed && w.scheduledDay).map((w) => w.scheduledDay!)
      );

      currentWeekActivities.forEach((act) => {
        if (matchedActivityIds.has(act.id)) return;
        const actDay = getGermanWeekdayShort(getActivityIsoDate(act));
        if (coveredDays.has(actDay)) return;

        coveredDays.add(actDay);
        const src: 'formbuilder' | 'whoop' | 'strava' =
          act.source === 'strava' ? 'strava' : act.source === 'whoop' ? 'whoop' : 'formbuilder';
        const isExternal = src === 'whoop' || src === 'strava';

        const metaParts: string[] = [act.date];
        if (act.sportName) metaParts.push(act.sportName);
        if (act.avgPower > 0) {
          metaParts.push(`Ø ${act.avgPower} W${act.normalizedPower > 0 ? ` (NP ${act.normalizedPower} W)` : ''}`);
        }
        if (act.avgHr > 0) metaParts.push(`Ø ${act.avgHr} bpm`);
        if (act.whoopStrain && act.whoopStrain > 0) metaParts.push(`Strain ${act.whoopStrain}`);
        if (act.distanceKm > 0) metaParts.push(`${act.distanceKm} km`);
        if (act.elevationM > 0) metaParts.push(`${act.elevationM} hm`);

        enrichedWorkouts.push({
          id: `completed-${act.id}`,
          title: act.title,
          subtitle: metaParts.join(' · '),
          category: act.tss >= 75 ? 'Threshold' : act.tss >= 50 ? 'Sweet Spot' : 'Endurance',
          durationMin: act.durationMin,
          tss: act.tss,
          intensityFactor: 0,
          scheduledDay: actDay,
          completed: true,
          completedAt: getActivityIsoDate(act),
          completedSource: src,
          completedStars: act.intervalStars,
          completedMaxStars: act.intervalMaxStars,
          isExternalActivity: isExternal,
          externalActivityMeta: isExternal
            ? {
                source: src,
                sportName: act.sportName,
                avgPower: act.avgPower,
                normalizedPower: act.normalizedPower,
                avgHr: act.avgHr,
                maxHr: act.maxHr,
                whoopStrain: act.whoopStrain,
                distanceKm: act.distanceKm,
                elevationM: act.elevationM,
                stravaActivityId: act.stravaActivityId,
              }
            : undefined,
          // Never invent synthetic watt/FTP blocks for external WHOOP/Strava or unplanned rides!
          intervals: [],
        });
      });

      enrichedWorkouts.sort(
        (a, b) => (dayOrder[a.scheduledDay ?? 'So'] ?? 7) - (dayOrder[b.scheduledDay ?? 'So'] ?? 7)
      );
    }

    return {
      ...week,
      workouts: enrichedWorkouts,
      totalMin: enrichedWorkouts.reduce((s, w) => s + w.durationMin, 0),
      totalTss: enrichedWorkouts.reduce((s, w) => s + w.tss, 0),
    };
  });
}

/**
 * Computes the complete Pro-Athlete Gamification summary deterministically
 * from real training data, season plan progress, and WHOOP recovery.
 */
export function computeGamificationSummary(params: {
  activities: RideActivity[];
  seasonPlan: PlannedWeek[];
  whoopHistory: WhoopDayMetric[];
  profile: RiderProfile;
}): GamificationSummary {
  const { activities, seasonPlan, whoopHistory, profile } = params;

  const getIsoWeekKey = (isoDate: string): string => {
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return '0000-W00';
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  };

  const now = new Date();
  const currentWeekIsoKey = getIsoWeekKey(getLocalIsoDate(now));

  // Group all recorded activities by ISO week (used for persistent Perfect Weeks, XP & Streaks)
  const activitiesByIsoWeek = new Map<string, RideActivity[]>();
  activities.forEach((a) => {
    const iso = getActivityIsoDate(a);
    if (!iso) return;
    const wk = getIsoWeekKey(iso);
    const list = activitiesByIsoWeek.get(wk);
    if (list) list.push(a);
    else activitiesByIsoWeek.set(wk, [a]);
  });

  // 1. Current week plan progress + persistent historical Perfect Weeks & completed sessions
  const currentWeek = seasonPlan[0];
  const currentWeekPlanned = currentWeek?.workouts ?? [];
  const currentWeekDoneWorkouts = currentWeekPlanned.filter((w) => w.completed);
  const currentWeekCompleted = currentWeekDoneWorkouts.length;
  const currentWeekTotal = currentWeekPlanned.length;
  const isCurrentWeekPerfect = currentWeekTotal > 0 && currentWeekCompleted === currentWeekTotal;

  let planIntervalStars = 0;
  currentWeekDoneWorkouts.forEach((w) => {
    if (w.completedStars) planIntervalStars += w.completedStars;
  });

  // Derive past ISO weeks deterministically from real activities so XP & Perfect Weeks NEVER reset on Monday
  const weeklyTargetSessions = Math.max(
    3,
    Math.min(6, currentWeekTotal > 0 ? currentWeekTotal : Math.round((profile.weeklyGoalHours || 6) / 1.5))
  );
  const weeklyTargetMinutes = Math.max(120, Math.round((profile.weeklyGoalHours || 6) * 60 * 0.8));

  let pastCompletedWorkouts = 0;
  let pastPerfectWeeksCount = 0;
  activitiesByIsoWeek.forEach((weekActs, wkKey) => {
    if (wkKey === '0000-W00' || wkKey >= currentWeekIsoKey) return;
    const qualifying = weekActs.filter((a) => (a.durationMin || 0) >= 20);
    if (qualifying.length === 0) return;
    const distinctDays = new Set(qualifying.map((a) => getActivityIsoDate(a))).size;
    const weekMinutes = qualifying.reduce((s, a) => s + (a.durationMin || 0), 0);
    pastCompletedWorkouts += Math.min(weeklyTargetSessions, distinctDays);
    if (distinctDays >= weeklyTargetSessions || weekMinutes >= weeklyTargetMinutes) {
      pastPerfectWeeksCount += 1;
    }
  });

  const completedPlanWorkouts = pastCompletedWorkouts + currentWeekCompleted;
  const perfectWeeksCount = pastPerfectWeeksCount + (isCurrentWeekPerfect ? 1 : 0);

  // 2. WHOOP Shield (Protects streak when WHOOP Recovery is Red < 34%)
  const recentWhoop = whoopHistory.slice(-7);
  const latestWhoop = whoopHistory[whoopHistory.length - 1];
  const redRecoveryDay = recentWhoop.find((d) => d.recoveryPct > 0 && d.recoveryPct < 34);
  const whoopShieldActive = Boolean(
    (latestWhoop && latestWhoop.recoveryPct > 0 && latestWhoop.recoveryPct < 34) || redRecoveryDay
  );
  const whoopShieldReason =
    latestWhoop && latestWhoop.recoveryPct > 0 && latestWhoop.recoveryPct < 34
      ? `WHOOP Recovery ${latestWhoop.recoveryPct} % (Rot) — deine Wochen-Streak ist geschützt.`
      : redRecoveryDay
      ? `WHOOP Recovery war am ${redRecoveryDay.date} tief (${redRecoveryDay.recoveryPct} %) — Schutzschild aktiv.`
      : null;

  // 3. Weekly Streak (consecutive ISO weeks with >= 2 rides OR a perfect plan week OR WHOOP shield)
  let weekStreak = 0;
  for (let offset = 0; offset < 52; offset++) {
    const probe = new Date(now.getTime() - offset * 7 * 86400000);
    const wkKey = getIsoWeekKey(getLocalIsoDate(probe));
    const count = activitiesByIsoWeek.get(wkKey)?.length ?? 0;
    const qualifyingCurrentWeek =
      offset === 0 && (count >= 1 || currentWeekCompleted >= 1 || whoopShieldActive);
    if (qualifyingCurrentWeek || count >= 2) {
      weekStreak += 1;
    } else if (offset === 0) {
      // Current week still in progress — don't break prior streak yet
      continue;
    } else {
      break;
    }
  }
  if (perfectWeeksCount > weekStreak) {
    weekStreak = perfectWeeksCount;
  }

  // 4. Activity Aggregates & Interval Stars
  const totalMinutes = activities.reduce((s, a) => s + (a.durationMin || 0), 0);
  const totalElevationM = activities.reduce((s, a) => s + (a.elevationM || 0), 0);
  const activityIntervalStars = activities.reduce((s, a) => s + (a.intervalStars || 0), 0);
  const totalStarsEarned = Math.max(planIntervalStars, activityIntervalStars) + completedPlanWorkouts;

  // 5. Current Calendar Month Challenges
  const currentMonthPrefix = getLocalIsoDate(now).slice(0, 7); // YYYY-MM
  const monthLabel = now.toLocaleDateString('de-CH', { month: 'long', year: 'numeric' });
  const monthActivities = activities.filter((a) => getActivityIsoDate(a).startsWith(currentMonthPrefix));
  const monthElevationM = monthActivities.reduce((s, a) => s + (a.elevationM || 0), 0);
  const z2WattCeiling = profile.ftp > 0 ? profile.ftp * 0.77 : 0;
  const monthZ2Count = monthActivities.filter((a) => {
    if (a.durationMin < 40) return false;
    const lowerTitle = a.title.toLowerCase();
    const titleMatchesZ2 =
      lowerTitle.includes('z2') ||
      lowerTitle.includes('grundlage') ||
      lowerTitle.includes('endurance') ||
      lowerTitle.includes('ga1') ||
      lowerTitle.includes('ausdauer') ||
      lowerTitle.includes('locker');
    const powerMatchesZ2 =
      z2WattCeiling > 0 &&
      a.avgPower > 0 &&
      (a.normalizedPower > 0 ? a.normalizedPower : a.avgPower) <= z2WattCeiling;
    return (
      titleMatchesZ2 ||
      powerMatchesZ2 ||
      a.source === 'whoop' ||
      (a.aerobicDecouplingPct !== undefined && a.aerobicDecouplingPct <= 6)
    );
  }).length;
  const monthPlanTarget = Math.max(4, Math.min(12, currentWeekTotal * 3 || 8));
  const monthPlanDone = Math.max(
    currentWeekCompleted,
    monthActivities.filter((a) => (a.durationMin || 0) >= 20).length
  );

  const monthlyChallenges: MonthlyChallenge[] = [
    {
      id: 'month_plan',
      title: 'Plan-Treue',
      description: 'Trainingseinheiten (≥ 20 min) in diesem Monat meistern',
      current: monthPlanDone,
      target: monthPlanTarget,
      unit: 'Einheiten',
      pct: Math.min(100, Math.round((monthPlanDone / Math.max(1, monthPlanTarget)) * 100)),
      completed: monthPlanDone >= monthPlanTarget,
    },
    {
      id: 'month_elevation',
      title: 'Alpen-Höhenmeter',
      description: 'Vertikale Meter in diesem Monat sammeln',
      current: monthElevationM,
      target: 3000,
      unit: 'hm',
      pct: Math.min(100, Math.round((monthElevationM / 3000) * 100)),
      completed: monthElevationM >= 3000,
    },
    {
      id: 'month_z2',
      title: 'Grundlagen-Motor',
      description: 'Ruhige Z2-Watt-, Ausdauer- oder WHOOP-Einheiten ≥ 40 min',
      current: monthZ2Count,
      target: 4,
      unit: 'Fahrten',
      pct: Math.min(100, Math.round((monthZ2Count / 4) * 100)),
      completed: monthZ2Count >= 4,
    },
  ];

  // 6. Pro-Athlete Performance Badges
  const bestEf = activities.reduce((best, a) => {
    const ef =
      a.efficiencyFactor ?? (a.normalizedPower > 40 && a.avgHr > 60 ? a.normalizedPower / a.avgHr : 0);
    return Math.max(best, ef);
  }, 0);

  const hasZ2Discipline = activities.some(
    (a) =>
      a.durationMin >= 45 &&
      a.aerobicDecouplingPct !== undefined &&
      a.aerobicDecouplingPct > 0 &&
      a.aerobicDecouplingPct <= 5.0
  );

  const hasNorwegianBlock = activities.some(
    (a) =>
      a.tss >= 60 ||
      /norweg|4x8|vo2|schwelle|threshold|sweet spot/i.test(a.title)
  );

  const hasIntervalSniper = activities.some(
    (a) =>
      a.intervalMaxStars !== undefined &&
      a.intervalMaxStars >= 3 &&
      a.intervalStars !== undefined &&
      a.intervalStars / a.intervalMaxStars >= 0.8
  );

  const badges: GamificationBadge[] = [
    {
      id: 'first_star',
      title: 'Erster Gold-Stern',
      description: 'Erstes geplantes Training aus dem Saisonplan absolviert',
      unlocked: completedPlanWorkouts >= 1,
      tier: 'gold',
      meta: completedPlanWorkouts >= 1 ? `${completedPlanWorkouts} ★ gesammelt` : 'Noch offen',
    },
    {
      id: 'perfect_week',
      title: 'Perfekte Woche',
      description: 'Alle geplanten Einheiten einer Woche komplett gemeistert',
      unlocked: perfectWeeksCount >= 1,
      tier: 'gold',
      meta: perfectWeeksCount >= 1 ? `${perfectWeeksCount}× erreicht` : `${currentWeekCompleted}/${currentWeekTotal || 1} diese Woche`,
    },
    {
      id: 'interval_sniper',
      title: 'Intervall-Präzision',
      description: 'Strukturiertes Training mit ≥ 80 % Intervall-Sternen gefahren',
      unlocked: hasIntervalSniper,
      tier: 'gold',
      meta: hasIntervalSniper ? 'Saubere Ausführung' : 'Im Profi-HUD freischaltbar',
    },
    {
      id: 'z2_discipline',
      title: 'Z2-Disziplin',
      description: 'Einheit ≥ 45 min mit geringem Puls-Drift (≤ 5 %)',
      unlocked: hasZ2Discipline,
      tier: 'emerald',
      meta: hasZ2Discipline ? 'Starker Grundlagen-Motor' : 'Drift ≤ 5 % bei ≥ 45 min',
    },
    {
      id: 'norwegian_block',
      title: 'Norwegen-Maschine',
      description: 'Intensives Schwellen-, Sweet-Spot- oder VO2-Max-Training absolviert',
      unlocked: hasNorwegianBlock,
      tier: 'sky',
      meta: hasNorwegianBlock ? 'Qualitätsreiz gesetzt' : 'TSS ≥ 60 oder Schwellen-Block',
    },
    {
      id: 'motor_efficiency',
      title: 'Effizienz-Profi',
      description: 'Motor-Effizienz von ≥ 1.40 W/bpm in einer Fahrt erreicht',
      unlocked: bestEf >= 1.4,
      tier: 'sky',
      meta: bestEf > 0 ? `Bestwert: ${bestEf.toFixed(2)} W/bpm` : 'Noch keine Watt-Fahrt',
    },
    {
      id: 'climbing_3000',
      title: 'Alpen-Motor',
      description: '3\'000 Höhenmeter insgesamt gesammelt',
      unlocked: totalElevationM >= 3000,
      tier: 'silver',
      meta: `${totalElevationM.toLocaleString('de-CH')} / 3'000 hm`,
    },
    {
      id: 'whoop_shield',
      title: 'WHOOP-Schutzschild',
      description: 'Bei roter WHOOP-Erholung (< 34 %) klug regeneriert & Streak geschützt',
      unlocked: whoopShieldActive,
      tier: 'emerald',
      meta: whoopShieldActive ? 'Aktiv' : 'Schützt bei Recovery < 34 %',
    },
  ];

  const unlockedBadgesCount = badges.filter((b) => b.unlocked).length;

  // 7. Total Form-XP & Level
  const xp = Math.round(
    totalMinutes * 2 +
      Math.floor(totalElevationM / 100) * 15 +
      completedPlanWorkouts * 120 +
      Math.max(planIntervalStars, activityIntervalStars) * 25 +
      perfectWeeksCount * 250 +
      unlockedBadgesCount * 150
  );

  let levelIdx = 0;
  for (let i = 0; i < LEVEL_TIERS.length; i++) {
    if (xp >= LEVEL_TIERS[i].minXp) {
      levelIdx = i;
    }
  }
  const currentTier = LEVEL_TIERS[levelIdx];
  const nextTier = LEVEL_TIERS[levelIdx + 1];
  const xpIntoLevel = xp - currentTier.minXp;
  const xpForNextLevel = nextTier ? nextTier.minXp - currentTier.minXp : 3000;
  const levelProgressPct = nextTier
    ? Math.min(100, Math.round((xpIntoLevel / Math.max(1, xpForNextLevel)) * 100))
    : 100;

  return {
    xp,
    level: levelIdx + 1,
    title: currentTier.title,
    xpIntoLevel,
    xpForNextLevel,
    levelProgressPct,
    weekStreak,
    perfectWeeksCount,
    completedPlanWorkouts,
    currentWeekCompleted,
    currentWeekTotal,
    isCurrentWeekPerfect,
    whoopShieldActive,
    whoopShieldReason,
    totalStarsEarned,
    monthlyChallenges,
    badges,
    unlockedBadgesCount,
    monthLabel,
  };
}

/**
 * Builds a concise, strictly situational Gamification note for the Gemini Coach
 * so the Coach only mentions milestones when something meaningful happens.
 */
export function buildCoachGamificationHint(g: GamificationSummary): string | null {
  const highlights: string[] = [];
  if (g.isCurrentWeekPerfect) {
    highlights.push(`Perfekte Woche erreicht (${g.currentWeekCompleted}/${g.currentWeekTotal} Plan-Trainings mit Gold-Stern)`);
  } else if (g.currentWeekTotal > 0 && g.currentWeekTotal - g.currentWeekCompleted === 1) {
    highlights.push(`Nur noch 1 Training bis zur Perfekten Woche (${g.currentWeekCompleted}/${g.currentWeekTotal})`);
  }
  if (g.whoopShieldActive && g.whoopShieldReason) {
    highlights.push(`WHOOP-Schutzschild aktiv (${g.whoopShieldReason})`);
  }
  const doneChallenges = g.monthlyChallenges.filter((c) => c.completed);
  if (doneChallenges.length > 0) {
    highlights.push(`Monats-Challenge erfüllt: ${doneChallenges.map((c) => c.title).join(', ')}`);
  }
  if (highlights.length === 0) return null;
  return `GAMIFICATION-MEILENSTEINE (nur dezent & situativ erwähnen, falls es gerade passt — sonst 100 % Fokus auf Training): Level ${g.level} (${g.title}), Wochen-Streak ${g.weekStreak}W. Aktuell: ${highlights.join(' | ')}.`;
}
