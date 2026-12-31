import type {
  FormSummary,
  PeriodizationBlock,
  PmcPoint,
  RideActivity,
  SeasonEvent,
  SeasonFocus,
  SeasonPlan,
  TrainingPhaseName,
  WhoopDayMetric,
} from '../../types/cycling';

export const SEASON_FOCUS_META: Record<
  SeasonFocus,
  { label: string; short: string; description: string; keyWorkouts: string }
> = {
  climbing: {
    label: 'Besser am Berg (W/kg & Kletterkraft)',
    short: 'Bergspezialist',
    description: 'Steigert Leistungsgewicht (W/kg), Schwellen-Ausdauer an langen Anstiegen und Kraftausdauer.',
    keyWorkouts: 'Sweet Spot 3×12m, Over/Unders, 3D-Alpenpässe (Susten/Gotthard)',
  },
  ftp: {
    label: 'FTP & Schwellenleistung maximieren',
    short: 'FTP-Boost',
    description: 'Hebt deine Stundenleistung gezielt durch polarisierte VO2-Max- und Schwellenblöcke.',
    keyWorkouts: 'VO2 Max 4×4m, Threshold 2×20m, Sweet Spot',
  },
  endurance: {
    label: 'Langstrecke & Ermüdungsresistenz',
    short: 'Langstrecke',
    description: 'Optimiert Fettstoffwechsel und Konstanz für 120–200+ km Touren & Radmarathons.',
    keyWorkouts: 'Lange Z2-Blöcke, Tempo-Intervalle, progressive Ausdauer',
  },
  allround: {
    label: 'Allround-Fitness & Konstanz',
    short: 'Allround',
    description: 'Ausgewogener Mix aus Grundlage, Tempo und kurzen Spitzen für ganzjährige Topform.',
    keyWorkouts: 'Polarized 80/20 Mix, abwechslungsreiche 3D-Routen',
  },
};

export const PHASE_META: Record<
  TrainingPhaseName,
  { color: string; bg: string; label: string; description: string }
> = {
  Base: {
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
    label: 'Base (Grundlage)',
    description: 'Aerobe Kapazität, Z2-Volumen & ökonomischer Tritt.',
  },
  Build: {
    color: '#eab308',
    bg: 'rgba(234, 179, 8, 0.16)',
    label: 'Build (Aufbau)',
    description: 'FTP, Sweet Spot & bergspezifische Schwellen-Intervalle.',
  },
  Peak: {
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.16)',
    label: 'Peak (Zuspitzung)',
    description: 'Rennspezifische VO2-Max-Härten bei leicht reduziertem Umfang.',
  },
  Taper: {
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.18)',
    label: 'Taper (Frische-Peak)',
    description: 'Volumen −45 %, kurze spritzige Reize → maximale Form am Event-Tag.',
  },
  Recovery: {
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.16)',
    label: 'Transition / Erholung',
    description: 'Aktive Regeneration & Superkompensation nach dem Block.',
  },
};

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDe(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function parseActivityIsoDate(act: RideActivity): string | null {
  if (act.isoDate) return act.isoDate;
  const parts = act.date.split('.');
  if (parts.length === 3) {
    const [dd, mm, yyyy] = parts;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return null;
}

export function getNextAEvent(events: SeasonEvent[], today = new Date()): SeasonEvent | undefined {
  const todayIso = toIsoDate(today);
  const upcomingA = events
    .filter((e) => e.priority === 'A' && e.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date));
  return upcomingA[0];
}

export function daysBetweenIso(startIso: string, endIso: string): number {
  const a = new Date(`${startIso}T12:00:00`);
  const b = new Date(`${endIso}T12:00:00`);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Generates reverse-engineered periodization blocks leading into the next A-Highlight,
 * OR structured 3:1 progressive blocks when only a general annual focus is active.
 */
export function generatePeriodizationTimeline(
  plan: SeasonPlan,
  events: SeasonEvent[],
  today = new Date()
): PeriodizationBlock[] {
  const todayIso = toIsoDate(today);
  const nextA = getNextAEvent(events, today);
  const baseWeeklyTss = Math.round(plan.baselineWeeklyHours * 58);

  if (!nextA) {
    // 12-week 3:1 progressive macrocycle aligned to annual focus
    const blocks: Array<{ phase: TrainingPhaseName; weeks: number; mult: number; desc: string }> = [
      {
        phase: 'Base',
        weeks: 3,
        mult: 0.95,
        desc: `3-Wochen-Grundlagenblock (${SEASON_FOCUS_META[plan.focus].short})`,
      },
      {
        phase: 'Recovery',
        weeks: 1,
        mult: 0.65,
        desc: 'Entlastungswoche (3:1 Prinzip) für Anpassung & frische Beine',
      },
      {
        phase: 'Build',
        weeks: 3,
        mult: 1.15,
        desc: `3-Wochen-Aufbaublock: ${SEASON_FOCUS_META[plan.focus].keyWorkouts}`,
      },
      {
        phase: 'Recovery',
        weeks: 1,
        mult: 0.68,
        desc: 'Entlastungswoche & FTP-Check',
      },
      {
        phase: 'Peak',
        weeks: 3,
        mult: 1.2,
        desc: 'Qualitätsblock zur gezielten Steigerung deines Leistungsniveaus',
      },
      {
        phase: 'Recovery',
        weeks: 1,
        mult: 0.62,
        desc: 'Regeneration vor dem nächsten 12-Wochen-Zyklus',
      },
    ];

    let cursor = new Date(today);
    return blocks.map((b, idx) => {
      const start = toIsoDate(cursor);
      const endDateObj = addDays(cursor, b.weeks * 7 - 1);
      const end = toIsoDate(endDateObj);
      cursor = addDays(endDateObj, 1);
      return {
        phase: b.phase,
        label: PHASE_META[b.phase].label,
        weeks: b.weeks,
        startDate: start,
        endDate: end,
        focusDescription: b.desc,
        targetWeeklyTss: Math.round(baseWeeklyTss * b.mult),
        isCurrent: idx === 0,
      };
    });
  }

  // Reverse periodization toward the A-Highlight
  const daysLeft = Math.max(7, daysBetweenIso(todayIso, nextA.date));
  const totalWeeks = Math.max(2, Math.round(daysLeft / 7));

  let taperWeeks = totalWeeks >= 4 ? 2 : 1;
  let peakWeeks = totalWeeks >= 8 ? 3 : totalWeeks >= 5 ? 2 : 1;
  let remaining = Math.max(0, totalWeeks - taperWeeks - peakWeeks);
  let buildWeeks = Math.min(remaining, Math.max(2, Math.round(remaining * 0.55)));
  let baseWeeks = Math.max(0, remaining - buildWeeks);

  if (totalWeeks <= 3) {
    baseWeeks = 0;
    buildWeeks = Math.max(0, totalWeeks - 2);
    peakWeeks = Math.min(1, totalWeeks - 1);
    taperWeeks = 1;
  }

  const rawBlocks: Array<{ phase: TrainingPhaseName; weeks: number; mult: number; desc: string }> = [];
  if (baseWeeks > 0) {
    rawBlocks.push({
      phase: 'Base',
      weeks: baseWeeks,
      mult: 0.96,
      desc: `Aerobe Grundlage & Z2-Umfang für ${nextA.name} (${nextA.distanceKm} km / ${nextA.elevationM} hm)`,
    });
  }
  if (buildWeeks > 0) {
    rawBlocks.push({
      phase: 'Build',
      weeks: buildWeeks,
      mult: 1.16,
      desc: `Schwellen- & Bergkraft-Aufbau (${SEASON_FOCUS_META[plan.focus].keyWorkouts})`,
    });
  }
  if (peakWeeks > 0) {
    rawBlocks.push({
      phase: 'Peak',
      weeks: peakWeeks,
      mult: 1.12,
      desc: `Rennspezifische VO2-Max- & Tempohärten für ${nextA.discipline}`,
    });
  }
  rawBlocks.push({
    phase: 'Taper',
    weeks: taperWeeks,
    mult: 0.55,
    desc: `Volumen −45 % bei kurzen Opener-Reizen → maximaler Form-Peak am ${formatShortDe(
      new Date(`${nextA.date}T12:00:00`)
    )}`,
  });

  // If a second A-Event follows later in the season, add Recovery Transition + Build 2 + Taper 2!
  const upcomingAEvents = events
    .filter((e) => e.priority === 'A' && e.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date));
  const secondA = upcomingAEvents[1];
  if (secondA) {
    const gapDays = daysBetweenIso(nextA.date, secondA.date);
    const gapWeeks = Math.max(0, Math.round(gapDays / 7));
    if (gapWeeks >= 3) {
      const recW = gapWeeks >= 6 ? 2 : 1;
      const tap2W = gapWeeks >= 5 ? 2 : 1;
      const build2W = Math.max(1, gapWeeks - recW - tap2W);
      rawBlocks.push({
        phase: 'Recovery',
        weeks: recW,
        mult: 0.55,
        desc: `Übergangs- & Erholungsblock nach ${nextA.name} vor dem Aufbau zu ${secondA.name}`,
      });
      rawBlocks.push({
        phase: 'Build',
        weeks: build2W,
        mult: 1.12,
        desc: `Zwischen-Aufbaublock Richtung ${secondA.name} (${secondA.distanceKm} km / ${secondA.elevationM} hm)`,
      });
      rawBlocks.push({
        phase: 'Taper',
        weeks: tap2W,
        mult: 0.55,
        desc: `Zweiter Form-Peak für ${secondA.name} am ${formatShortDe(new Date(`${secondA.date}T12:00:00`))}`,
      });
    }
  }

  let cursor = new Date(today);
  return rawBlocks.map((b, idx) => {
    const start = toIsoDate(cursor);
    const endDateObj = addDays(cursor, b.weeks * 7 - 1);
    const end = idx === rawBlocks.length - 1 ? nextA.date : toIsoDate(endDateObj);
    cursor = addDays(endDateObj, 1);
    return {
      phase: b.phase,
      label: PHASE_META[b.phase].label,
      weeks: b.weeks,
      startDate: start,
      endDate: end,
      focusDescription: b.desc,
      targetWeeklyTss: Math.round(baseWeeklyTss * b.mult),
      isCurrent: idx === 0,
    };
  });
}

/**
 * Computes real Banister PMC (CTL 42d, ATL 7d, TSB = CTL - ATL) from past rides + baseline,
 * and projects forward up to the next A-Highlight (max 120 days) so the rider sees their peak trajectory.
 */
export function calculatePmcAndForm(
  plan: SeasonPlan,
  events: SeasonEvent[],
  activities: RideActivity[],
  latestWhoop: WhoopDayMetric,
  today = new Date()
): { series: PmcPoint[]; summary: FormSummary; timeline: PeriodizationBlock[] } {
  const timeline = generatePeriodizationTimeline(plan, events, today);
  const nextA = getNextAEvent(events, today);
  const todayIso = toIsoDate(today);

  // Map recorded activities by ISO date
  const tssByDate = new Map<string, number>();
  activities.forEach((act) => {
    const iso = parseActivityIsoDate(act);
    if (iso && iso <= todayIso) {
      tssByDate.set(iso, (tssByDate.get(iso) ?? 0) + act.tss);
    }
  });
  const recordedDates = Array.from(tssByDate.keys()).sort();
  const earliestRecordedIso = recordedDates[0] ?? null;

  // Seed initial CTL/ATL from rider's baseline weekly hours (~58 TSS per hour) for cold-start before history begins
  const baselineDailyTss = (plan.baselineWeeklyHours * 58) / 7;
  let ctl = earliestRecordedIso ? baselineDailyTss * 0.78 : baselineDailyTss * 0.85;
  let atl = earliestRecordedIso ? baselineDailyTss * 0.78 : baselineDailyTss * 0.85;

  const series: PmcPoint[] = [];

  // 1. Past 42 days up to today — real rest days are ALWAYS 0 TSS (never phantom TSS!)
  for (let offset = -41; offset <= 0; offset++) {
    const d = addDays(today, offset);
    const iso = toIsoDate(d);
    const recorded = tssByDate.get(iso);

    let tss: number;
    if (recorded !== undefined) {
      tss = recorded;
    } else if (earliestRecordedIso !== null) {
      // Once real tracking has begun, any day without a ride is a real rest day (0 TSS).
      // Only bootstrap gently strictly before the earliest recorded activity so CTL doesn't drop to 0 on day 1.
      if (iso >= earliestRecordedIso) {
        tss = 0;
      } else {
        const dow = d.getDay();
        tss = dow === 1 || dow === 5 ? 0 : dow === 0 ? baselineDailyTss * 1.5 : baselineDailyTss * 0.9;
      }
    } else {
      // Brand-new account with zero logged rides yet: gentle historical baseline prior to last 7 days
      const dow = d.getDay();
      tss = offset < -7 ? (dow === 1 || dow === 5 ? 0 : baselineDailyTss * 0.85) : 0;
    }

    ctl = ctl + (tss - ctl) / 42;
    atl = atl + (tss - atl) / 7;
    const tsb = ctl - atl;

    series.push({
      isoDate: iso,
      label: formatShortDe(d),
      tss: Math.round(tss),
      ctl: Number(ctl.toFixed(1)),
      atl: Number(atl.toFixed(1)),
      tsb: Number(tsb.toFixed(1)),
      isProjection: false,
      phase: timeline[0]?.phase ?? 'Base',
    });
  }

  const todayPoint = series[series.length - 1];

  // 2. Future projection up to next A-Highlight (clamped between 28 and 112 days for chart clarity)
  const daysToA = nextA ? Math.max(7, daysBetweenIso(todayIso, nextA.date)) : undefined;
  const projectionDays = daysToA ? Math.min(112, Math.max(21, daysToA)) : 56;

  let projCtl = todayPoint.ctl;
  let projAtl = todayPoint.atl;

  for (let step = 1; step <= projectionDays; step++) {
    const d = addDays(today, step);
    const iso = toIsoDate(d);
    const block =
      timeline.find((b) => iso >= b.startDate && iso <= b.endDate) ?? timeline[timeline.length - 1];

    // Apply 3:1 deload week inside long Base/Build blocks
    const weekNum = Math.floor(step / 7);
    const isDeloadWeek = block.phase !== 'Taper' && weekNum > 0 && weekNum % 4 === 3;
    const dailyPlannedTss = (block.targetWeeklyTss / 7) * (isDeloadWeek ? 0.68 : 1);

    // Smooth taper ramp in final 10 days before A-Event
    const daysRemaining = daysToA ? daysToA - step : 99;
    let dayTss = dailyPlannedTss;
    if (daysRemaining <= 10 && daysRemaining >= 0) {
      dayTss = dailyPlannedTss * (0.42 + (daysRemaining / 10) * 0.35);
    }

    projCtl = projCtl + (dayTss - projCtl) / 42;
    projAtl = projAtl + (dayTss - projAtl) / 7;
    const projTsb = projCtl - projAtl;

    series.push({
      isoDate: iso,
      label: formatShortDe(d),
      tss: Math.round(dayTss),
      ctl: Number(projCtl.toFixed(1)),
      atl: Number(projAtl.toFixed(1)),
      tsb: Number(projTsb.toFixed(1)),
      isProjection: true,
      phase: block.phase,
    });
  }

  // Classify current form (PMC TSB + Whoop Readiness synergy)
  const tsb = todayPoint.tsb;
  let statusLabel: FormSummary['statusLabel'] = 'Frisch';
  let statusTier: FormSummary['statusTier'] = 'blue';
  let explanation = 'Ausgewogenes Verhältnis zwischen Fitness und Ermüdung.';

  if (tsb >= 6 && tsb <= 22) {
    statusLabel = 'Wettkampf-Peak';
    statusTier = 'green';
    explanation = 'Optimale Frische bei hoher Fitness — ideal für dein Saisonhighlight oder einen FTP-Test.';
  } else if (tsb > -8 && tsb < 6) {
    statusLabel = 'Frisch';
    statusTier = 'green';
    explanation = 'Sehr gute Belastbarkeit für intensive Intervalle (VO2 Max / Schwelle).';
  } else if (tsb >= -24 && tsb <= -8) {
    statusLabel = 'Optimaler Aufbau';
    statusTier = 'blue';
    explanation = 'Produktive Trainingsbelastung — dein Fitness-Level (CTL) steigt gezielt an.';
  } else if (tsb < -24) {
    statusLabel = 'Überlastungsrisiko';
    statusTier = 'red';
    explanation = 'Hohe akute Ermüdung — plane 2–3 ruhige Tage oder eine Entlastungswoche ein.';
  } else {
    statusLabel = 'Frisch';
    statusTier = 'amber';
    explanation = 'Sehr hohe Frische — mit regelmässigen Reizen hältst du deine Fitness (CTL) oben.';
  }

  // Combined FormBuilder Form-Score (0-100): 55% PMC fitness/balance + 45% Whoop recovery
  const tsbFactor = Math.max(0, Math.min(100, 75 + tsb * 1.4));
  const ctlBonus = Math.min(20, todayPoint.ctl * 0.25);
  const formScore = Math.round(
    Math.max(15, Math.min(99, tsbFactor * 0.45 + latestWhoop.recoveryPct * 0.45 + ctlBonus * 0.5))
  );

  const eventPoint = nextA ? series[series.length - 1] : undefined;

  return {
    series,
    timeline,
    summary: {
      ctl: todayPoint.ctl,
      atl: todayPoint.atl,
      tsb: todayPoint.tsb,
      formScore,
      statusLabel,
      statusTier,
      explanation,
      projectedEventCtl: eventPoint?.ctl,
      projectedEventTsb: eventPoint?.tsb,
      daysToNextAEvent: daysToA,
      nextAEvent: nextA,
      currentPhase: timeline[0]?.phase ?? 'Base',
    },
  };
}
