import { getGenerativeModel } from 'firebase/ai';
import { ai, auth, isFirebaseConfigured } from '../firebase/client';
import { PHASE_META, SEASON_FOCUS_META } from '../fitness/pmcEngine';
import { computeAiFtpAndDailyReadiness } from '../fitness/aiFtpEngine';
import { evaluateFitnessProfile } from '../fitness/physiologyEngine';
import type {
  CoachMemoryNote,
  CoachMessage,
  FormSummary,
  PlannedWeek,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  WeekdayKey,
  WeeklyAvailability,
  WeeklyFocusGoal,
  WhoopDayMetric,
} from '../../types/cycling';

export interface CoachActionPayload {
  type:
    | 'update_week_availability'
    | 'update_default_availability'
    | 'add_memory'
    | 'update_weekly_focus'
    | 'adjust_workout_intensity'
    | 'set_workout_duration'
    | 'update_ftp';
  weekIndex?: number; // 0 = current week, 1 = next week
  changes?: Partial<Record<WeekdayKey, number>>;
  noteText?: string;
  noteCategory?: CoachMemoryNote['category'];
  focusTitle?: string;
  focusObjective?: string;
  targetTss?: number;
  day?: WeekdayKey; // e.g. 'Sa' (omitted = today)
  deltaPct?: number; // e.g. -7 for -7% intensity or FTP
  durationMin?: number; // e.g. 75 for extending/shortening a workout to 75 min
  newFtpWatts?: number; // exact FTP target in watts
  reason?: string;
}

export interface CoachProposalEntry {
  actions: CoachActionPayload[];
  previews: string[];
  status: 'pending' | 'applied' | 'dismissed';
  appliedLabels?: string[];
}

export interface CoachDraft {
  text: string;
  autoSend?: boolean;
}

export interface CoachContext {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  formSummary: FormSummary;
  latestWhoop: WhoopDayMetric;
  whoopHistory: WhoopDayMetric[];
  recentActivities: RideActivity[];
  weeklyAvailability?: WeeklyAvailability;
  defaultAvailability?: WeeklyAvailability;
  plannedWeeks?: PlannedWeek[];
  weeklyFocus?: WeeklyFocusGoal | null;
  coachMemory?: CoachMemoryNote[];
  gamificationHint?: string | null;
}

export interface CoachReply {
  text: string;
  readinessVerdict?: 'push' | 'steady' | 'recover';
  suggestedWorkout?: StructuredWorkout;
  actions?: CoachActionPayload[];
  source: 'gemini-live' | 'fallback';
  errorDetail?: string;
}

/**
 * Returns the ISO calendar week identifier, e.g. "2026-W51".
 */
export function getCurrentIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Derives a clear, confident, sport-science weekly focus goal that stays consistent
 * throughout the week even when the athlete moves training days around.
 */
export function deriveDefaultWeeklyFocus(
  currentWeek: PlannedWeek | undefined,
  seasonPlan: SeasonPlan,
  formSummary: FormSummary,
  latestWhoop: WhoopDayMetric
): WeeklyFocusGoal {
  const weekKey = getCurrentIsoWeekKey();
  const phase = currentWeek?.phase ?? formSummary.currentPhase;
  const isDeload = Boolean(currentWeek?.isDeload) || phase === 'Recovery' || latestWhoop.recoveryPct < 40;
  const targetTss = currentWeek?.totalTss ?? Math.round(seasonPlan.baselineWeeklyHours * 55);

  const keySessions =
    currentWeek?.workouts
      .filter((w) => w.category === 'VO2 Max' || w.category === 'Threshold' || w.category === 'Sweet Spot')
      .map((w) => `${w.scheduledDay ?? 'Tag'}: ${w.title} (${w.durationMin}m)`) ?? [];

  if (isDeload) {
    return {
      weekKey,
      title: 'Superkompensation & Frische aufbauen',
      objective:
        'Diese Woche holen wir uns gezielt Frische zurück. Volumen und Intensität bleiben kontrolliert, damit dein Körper die letzten Wochen in echte Leistungssteigerung umwandelt.',
      keySessions: keySessions.length > 0 ? keySessions.slice(0, 1) : ['Lockere Z1/Z2-Einheiten zur Durchblutung'],
      targetTss,
      phase,
      locked: true,
      updatedAt: new Date().toLocaleDateString('de-CH'),
    };
  }

  const focusMap: Record<SeasonPlan['focus'], { title: string; objective: string }> = {
    climbing: {
      title:
        phase === 'Base'
          ? 'Aerobe Basis & Kraftausdauer am Berg'
          : phase === 'Build'
          ? 'Schwellen-Power & Ermüdungsresistenz am Berg'
          : phase === 'Peak'
          ? 'Rennspezifische Berg-Schärfe (W/kg Peak)'
          : 'Taper & Spritzigkeit für den Pass',
      objective:
        phase === 'Base'
          ? 'Wir legen diese Woche ein sauberes aerobes Fundament in Z2 und setzen gezielte Sweet-Spot-Reize für lange Anstiege.'
          : phase === 'Build'
          ? 'Unser Fokus diese Woche sind zwei hochwertige Berg-/Schwellen-Key-Sessions. Alles drum herum bleibt strikt locker in Z2, damit du die Intervalle sauber triffst.'
          : phase === 'Peak'
          ? 'Wir schärfen deine VO2max und Berg-Schwelle auf Wettkampfniveau — Qualität vor Quantität.'
          : 'Kurze, knackige Opener bei reduziertem Volumen — wir bauen maximale Frische fürs Highlight auf.',
    },
    ftp: {
      title: `FTP-Ausbau (${PHASE_META[phase].label})`,
      objective:
        'Wir heben diese Woche deine funktionelle Schwellenleistung mit klaren, strukturierten Sweet-Spot-/Threshold-Blöcken und sauberer Z2-Erholung dazwischen.',
    },
    endurance: {
      title: `Langdistanz-Ausdauer & Fettstoffwechsel (${PHASE_META[phase].label})`,
      objective:
        'Fokus auf hohe aerobe Effizienz (niedriger Puls bei stabilen Watt) und eine lange Schlüsseleinheit am Wochenende.',
    },
    allround: {
      title: `Allround-Formaufbau (${PHASE_META[phase].label})`,
      objective:
        'Polarisierte Woche mit 80 % sauberer Grundlage und 1–2 gezielten Intensitätsimpulsen für konstanten CTL-Aufbau.',
    },
  };

  const chosen = focusMap[seasonPlan.focus];
  return {
    weekKey,
    title: chosen.title,
    objective: chosen.objective,
    keySessions: keySessions.length > 0 ? keySessions : ['1–2 strukturierte Schlüsseleinheiten + Z2-Basis'],
    targetTss,
    phase,
    locked: true,
    updatedAt: new Date().toLocaleDateString('de-CH'),
  };
}

function summarizeWhoop14Days(history: WhoopDayMetric[]): string {
  if (!history || history.length === 0) {
    return 'Keine WHOOP-Verlaufsdaten vorhanden.';
  }
  const recent7 = history.slice(-7);
  const prev7 = history.slice(-14, -7);

  const avg = (arr: WhoopDayMetric[], fn: (d: WhoopDayMetric) => number) =>
    arr.length > 0 ? arr.reduce((s, d) => s + fn(d), 0) / arr.length : 0;

  const r7Rec = Math.round(avg(recent7, (d) => d.recoveryPct));
  const r7Hrv = Math.round(avg(recent7, (d) => d.hrvMs));
  const r7Rhr = Math.round(avg(recent7, (d) => d.restingHr));
  const r7Sleep = Math.round(avg(recent7, (d) => d.sleepPerfPct));
  const r7Strain = avg(recent7, (d) => d.strain).toFixed(1);

  const latest = history[history.length - 1];
  let trendNote = '';
  if (prev7.length >= 3) {
    const p7Hrv = avg(prev7, (d) => d.hrvMs);
    const p7Rhr = avg(prev7, (d) => d.restingHr);
    const hrvDiff = Math.round(r7Hrv - p7Hrv);
    const rhrDiff = Number((r7Rhr - p7Rhr).toFixed(1));
    trendNote = ` · 7-Tage-Trend vs. Vorwoche: HRV ${hrvDiff >= 0 ? '+' : ''}${hrvDiff} ms, Ruhepuls ${
      rhrDiff >= 0 ? '+' : ''
    }${rhrDiff} bpm`;
    if (rhrDiff >= 2.5 && hrvDiff <= -6) {
      trendNote += ' [ACHTUNG: Ermüdungs-/Infekt-Signal!]';
    }
  }

  const last5Str = history
    .slice(-5)
    .map((d) => `${d.date}: Rec ${d.recoveryPct}%, HRV ${d.hrvMs}ms, RHR ${d.restingHr}`)
    .join(' | ');

  return `Heute (${latest.date}): Recovery ${latest.recoveryPct} %, HRV ${latest.hrvMs} ms, Ruhepuls ${latest.restingHr} bpm, Schlaf ${latest.sleepPerfPct} %, Strain ${latest.strain}.
- 7-Tage-Schnitt: Recovery ${r7Rec} %, HRV ${r7Hrv} ms, Ruhepuls ${r7Rhr} bpm, Schlaf ${r7Sleep} %, Strain ${r7Strain}${trendNote}.
- Letzte 5 Tage: ${last5Str}`;
}

function formatActivityLineForCoach(r: RideActivity): string {
  const rpeMap: Record<number, string> = {
    1: 'Gefühl: Leicht',
    2: 'Gefühl: Genau richtig',
    3: 'Gefühl: Hart',
    4: 'Gefühl: Beine leer',
  };
  const srcLabel =
    r.source === 'strava'
      ? `Strava${r.sportName ? ` · ${r.sportName}` : ''}`
      : r.source === 'whoop'
      ? `WHOOP${r.sportName ? ` · ${r.sportName}` : ''}`
      : 'FormBuilder';

  const metrics: string[] = [`${r.durationMin}m`];
  if (r.distanceKm > 0) metrics.push(`${r.distanceKm} km`);
  if (r.elevationM > 0) metrics.push(`${r.elevationM} hm`);
  if (r.avgPower > 0) {
    metrics.push(`Ø ${r.avgPower} W`);
    if (r.normalizedPower > 0 && r.normalizedPower !== r.avgPower) {
      metrics.push(`NP ${r.normalizedPower} W`);
    }
  } else {
    metrics.push('ohne Wattdaten');
  }
  if (r.avgHr > 0) metrics.push(`HF ${r.avgHr}${r.maxHr ? `/${r.maxHr}` : ''} bpm`);
  if (r.whoopStrain && r.whoopStrain > 0) metrics.push(`WHOOP Strain ${r.whoopStrain}`);
  metrics.push(r.avgPower > 0 ? `${r.tss} TSS` : `~${r.tss} TSS`);
  if (r.efficiencyFactor) metrics.push(`EF ${r.efficiencyFactor}`);
  if (r.rpe && rpeMap[r.rpe]) metrics.push(rpeMap[r.rpe]);

  return `  * ${r.date} [${srcLabel}]: ${r.title} (${metrics.join(', ')})`;
}

function getActivityIso(a: { isoDate?: string; date: string }): string {
  if (a.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(a.isoDate)) return a.isoDate;
  const parts = a.date.split('.');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return '';
}

function summarizeTodayActivities(activities: RideActivity[], todayIso: string): string {
  const todays = (activities || []).filter((a) => getActivityIso(a) === todayIso);
  if (todays.length === 0) {
    return 'Heute wurden bisher noch keine abgeschlossenen Trainings über FormBuilder, Strava oder WHOOP erfasst.';
  }
  return todays.map(formatActivityLineForCoach).join('\n');
}

function summarizeFourWeeksTraining(activities: RideActivity[]): string {
  if (!activities || activities.length === 0) {
    return 'Noch keine abgeschlossenen Fahrten in den letzten 4 Wochen erfasst.';
  }
  const now = Date.now();
  const msPerWeek = 7 * 86400000;
  const buckets = [
    { label: 'Letzte 7 Tage', rides: 0, min: 0, tss: 0, hardRides: 0 },
    { label: 'Vor 1–2 Wochen', rides: 0, min: 0, tss: 0, hardRides: 0 },
    { label: 'Vor 2–3 Wochen', rides: 0, min: 0, tss: 0, hardRides: 0 },
    { label: 'Vor 3–4 Wochen', rides: 0, min: 0, tss: 0, hardRides: 0 },
  ];

  activities.forEach((a) => {
    const iso = getActivityIso(a);
    const parsed = iso ? Date.parse(`${iso}T12:00:00`) : NaN;
    if (Number.isNaN(parsed)) return;
    const ageWeeks = Math.floor((now - parsed) / msPerWeek);
    if (ageWeeks >= 0 && ageWeeks < 4) {
      buckets[ageWeeks].rides += 1;
      buckets[ageWeeks].min += a.durationMin;
      buckets[ageWeeks].tss += a.tss;
      if (a.tss >= 70 || (a.avgPower > 0 && a.normalizedPower > a.avgPower * 1.07)) {
        buckets[ageWeeks].hardRides += 1;
      }
    }
  });

  const bucketLines = buckets
    .map(
      (b) =>
        `  * ${b.label}: ${b.rides} Einheiten, ${(b.min / 60).toFixed(1)} h, ${b.tss} TSS (${b.hardRides} intensive)`
    )
    .join('\n');

  const recentList = activities.slice(0, 10).map(formatActivityLineForCoach).join('\n');

  return `4-Wochen-Trainingsbilanz:\n${bucketLines}\nLetzte Einheiten (inkl. FormBuilder, Strava/Zwift, Langlauf & WHOOP):\n${recentList}`;
}

function summarizePlannedWeeks(plannedWeeks?: PlannedWeek[]): string {
  if (!plannedWeeks || plannedWeeks.length === 0) return 'Kein Wochenplan geladen.';
  return plannedWeeks
    .slice(0, 4)
    .map((w) => {
      if (w.isPause) {
        return `- ${w.label} (${w.dateRange}): BEWUSSTE TRAININGSPAUSE / FERIEN (0 h, 0 TSS — Folgewoche sanfter Wiedereinstieg).`;
      }
      const sessions =
        w.workouts.length > 0
          ? w.workouts
              .map((s) => {
                const doneTag = s.completed
                  ? ` [ABSOLVIERT${s.completedSource ? ` via ${s.completedSource}` : ''}${
                      s.completedActivityTitle ? `: ${s.completedActivityTitle}` : ''
                    }]`
                  : '';
                return `${s.scheduledDay}: ${s.title} (${s.durationMin}m, ${s.category}, ${s.tss} TSS)${doneTag}`;
              })
              .join(' | ')
          : 'Ruhewoche / keine Tage geplant';
      return `- ${w.label} (${w.dateRange}, Phase ${w.phase}${w.isDeload ? ' · Deload' : ''}${
        w.hasFtpTest ? ' · FTP-Test geplant' : ''
      }, Gesamt ${(w.totalMin / 60).toFixed(1)} h / ${w.totalTss} TSS): ${sessions}`;
    })
    .join('\n');
}

function buildHumanCoachSystemPrompt(ctx: CoachContext): string {
  const fitEval = evaluateFitnessProfile(
    ctx.profile.weightKg,
    ctx.profile.heightCm || 179,
    ctx.profile.sex || 'male',
    ctx.profile.powerBests ?? { s5: 945, m1: 465, m5: 328, ftp: ctx.profile.ftp }
  );

  const availStr = ctx.weeklyAvailability
    ? Object.entries(ctx.weeklyAvailability)
        .map(([d, m]) => `${d}: ${m > 0 ? `${m}m` : 'Ruhe'}`)
        .join(', ')
    : `${ctx.seasonPlan.baselineWeeklyHours} h/Woche`;

  const defaultAvailStr = ctx.defaultAvailability
    ? Object.entries(ctx.defaultAvailability)
        .map(([d, m]) => `${d}: ${m > 0 ? `${m}m` : 'Ruhe'}`)
        .join(', ')
    : availStr;

  const eventsStr =
    ctx.events.length > 0
      ? ctx.events
          .map((e) => `- ${e.priority}-Event: ${e.name} am ${e.date} (${e.distanceKm} km, ${e.elevationM} hm, ${e.discipline})`)
          .join('\n')
      : 'Kein konkretes Rennen eingetragen (3:1 Makrozyklus aktiv).';

  const memoryStr =
    ctx.coachMemory && ctx.coachMemory.length > 0
      ? ctx.coachMemory.map((m) => `- [${m.category}] (${m.createdAt}): ${m.text}`).join('\n')
      : 'Noch keine Langzeit-Notizen gespeichert.';

  const focusStr = ctx.weeklyFocus
    ? `${ctx.weeklyFocus.weekKey} — "${ctx.weeklyFocus.title}" (Phase: ${ctx.weeklyFocus.phase}, Ziel: ${ctx.weeklyFocus.targetTss} TSS)\n  Leitlinie: ${ctx.weeklyFocus.objective}\n  Key-Sessions: ${ctx.weeklyFocus.keySessions.join(' · ')}`
    : 'Noch kein Wochenfokus gesetzt.';

  const now = new Date();
  const weekdayLong = now.toLocaleDateString('de-CH', { weekday: 'long' });
  const weekdayShort = (['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const)[now.getDay()];
  const todayDateDe = now.toLocaleDateString('de-CH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const nowTimeDe = now.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  const aiFtp = computeAiFtpAndDailyReadiness({
    profile: ctx.profile,
    activities: ctx.recentActivities,
    whoopHistory: ctx.whoopHistory,
    formSummary: ctx.formSummary,
    todayIso,
  });

  return `Du bist der persönliche WorldTour-Radsport-Coach des Athleten in der App "FormBuilder".

DEINE PERSÖNLICHKEIT & HALTUNG:
- Du bist erfahren, klar, beständig und trittst mit gesundem Selbstvertrauen auf — wie ein echter Profi-Trainer, dem man vertraut.
- Du flatterst NICHT bei jeder Frage hin und her und bist kein unterwürfiger Jasager ("Gerne, wie du möchtest!"). Du hast einen klaren Plan, stehst dahinter und erklärst knapp & überzeugend das *Warum*.
- **BESTÄNDIGKEIT DES WOCHENFOKUS:** Der aktuelle Wochenfokus ist dein roter Faden! Wenn der Athlet seine Trainingstage diese Woche verschiebt (z. B. Mittwoch keine Zeit, dafür Sonntag länger), hältst du am selben Wochenfokus fest, rettest die Key-Sessions auf die besten verbleibenden Tage und bestätigst selbstbewusst, dass wir auf Kurs bleiben.
- **NORWEGISCHE TRAININGSLEHRE & ABWECHSLUNG:** Du beherrschst moderne norwegische Ausdauer-Methodik (Stephen Seiler 80/20 & 4×8 min, Bent Rønnestad 30/15s & Hard-Start VO2, norwegische Sub-Threshold-/Laktatkontrolle knapp unter LT2) und gestaltest Workout-Vorschläge bewusst abwechslungsreich (Over-Unders, Alpenpass-Rampen, Sitzend/Wiegetritt-Wechsel, Z2 mit Kadenz-Drills oder kurzen 15s-Sprints), damit Indoor-Training motivierend bleibt — ohne je den Wochenfokus zu verwässern!
- Du weichst NUR vom Wochenfokus ab, wenn ein harter physiologischer Grund vorliegt (z. B. WHOOP-Trend stark negativ über mehrere Tage, Krankheit, Schmerzen oder extremer Zeitmangel) — und sagst das dann direkt und bestimmt.
- **EHRLICHE DATEN & CROSS-TRAINING:** Beziehe dich bei Fragen nach heutigen oder kürzlichen Trainings EXAKT auf die Abschnitte "HEUTE BEREITS ABSOLVIERTE TRAININGS" und "Letzte Einheiten" (inkl. Langlauf, Zwift, Outdoor via Strava & WHOOP). Erfinde NIEMALS Wattwerte, wenn dort "ohne Wattdaten" steht!
- Schreibe und sprich in natürlichem Schweizer Hochdeutsch (immer "ss" statt "ß", du-Form).
- Halte Antworten prägnant und natürlich (meist 3–6 Sätze, ideal auch zum Vorlesen im Voice-Coach; nur bei expliziten Detail-Fragen länger). Verzichte auf Markdown-Sterne oder Listenwüsten, wenn Fliesstext natürlicher klingt.

AKTUELLER WOCHENFOKUS (DEIN ROTER FADEN):
${focusStr}

DEIN LANGZEIT-GEDÄCHTNIS (WAS DU DIR ÜBER DEN ATHLETEN GEMERKT HAST):
${memoryStr}${ctx.gamificationHint ? `\n\n${ctx.gamificationHint}` : ''}

AKTUELLE ECHTZEIT-DATEN DEINES ATHLETEN:
- HEUTIGES DATUM & UHRZEIT: ${weekdayLong} (${weekdayShort}), ${todayDateDe}, ${nowTimeDe} Uhr (Schweizer Zeit). Nutze immer exakt dieses heutige Datum und diesen Wochentag!
- Profil: FTP ${ctx.profile.ftp} W, Gewicht ${ctx.profile.weightKg} kg (${fitEval.ftpWkg} W/kg), Grösse ${ctx.profile.heightCm} cm, Max-HF ${ctx.profile.maxHr} bpm, Ruhepuls-Baseline ${ctx.profile.restingHrBaseline} bpm.
- AI-eFTP-Trend (42 Tage): ~${aiFtp.estimatedFtp} W (${aiFtp.deltaWatts >= 0 ? `+${aiFtp.deltaWatts}` : aiFtp.deltaWatts} W vs. Profil, Konfidenz: ${aiFtp.confidenceLabel}, ${aiFtp.qualifyingRidesCount} Watt+Puls-Fahrten${aiFtp.avgEf ? `, Ø EF ${aiFtp.avgEf} W/bpm` : ''}). ${aiFtp.trendReason} ${aiFtp.calibrationNote}
- Heutige Tages-Abrufbarkeit (nur für heute): ~${aiFtp.dailyFtpWatts} W (${aiFtp.dailyReadinessPct} % — ${aiFtp.dailyLabel}). ${aiFtp.dailyReason}
- Leistungsstufe (Coggan): ${fitEval.currentTier.name} (Stufe ${fitEval.currentTier.level}/7), Fahrertyp: ${fitEval.riderType}. Nächste Stufe: ${
    fitEval.nextTier ? `${fitEval.nextTier.name} (+${fitEval.wattsNeededForNext} W FTP oder -${fitEval.kgLossNeededForNext} kg)` : 'Top-Stufe'
  }.
- Trainingsmethodik: ${ctx.profile.trainingMethod} · Rolle: ${ctx.profile.preferredTrainer}.
- Standard-Woche: ${defaultAvailStr}.
- Verfügbarkeit DIESE Woche: ${availStr}.
- Jahresfokus ${ctx.seasonPlan.year}: ${SEASON_FOCUS_META[ctx.seasonPlan.focus].label} — Ziel: "${ctx.seasonPlan.goalStatement}".
- Saisonhighlights:
${eventsStr}
- Live-Form (PMC Banister): Form-Score ${ctx.formSummary.formScore}/100 (${ctx.formSummary.statusLabel}) · Fitness CTL ${ctx.formSummary.ctl} · Ermüdung ATL ${ctx.formSummary.atl} · Form TSB ${ctx.formSummary.tsb} · Aktuelle Phase: ${PHASE_META[ctx.formSummary.currentPhase].label}${
    ctx.formSummary.daysToNextAEvent !== undefined ? ` · Noch ${ctx.formSummary.daysToNextAEvent} Tage bis ${ctx.formSummary.nextAEvent?.name}` : ''
  }.

HEUTE BEREITS ABSOLVIERTE TRAININGS (${todayDateDe} — FORMBUILDER, STRAVA/ZWIFT & WHOOP):
${summarizeTodayActivities(ctx.recentActivities, todayIso)}

WHOOP 14-TAGE-VERLAUF & TREND:
${summarizeWhoop14Days(ctx.whoopHistory)}

GEPLANTER WOCHENPLAN (AKTUELL & NÄCHSTE WOCHE):
${summarizePlannedWeeks(ctx.plannedWeeks)}

${summarizeFourWeeksTraining(ctx.recentActivities)}

DIREKTE COACH-AKTIONEN (OPTIONAL):
Wenn du im Gespräch direkt etwas ausführen willst — z. B.:
1) Die Trainingstage/Minuten für diese Woche ("weekIndex": 0) oder nächste Woche ("weekIndex": 1) anpassen ("update_week_availability"),
2) Die wiederkehrende Standard-Woche dauerhaft ändern ("update_default_availability"),
3) Dir eine wichtige Information dauerhaft im Coach-Gedächtnis merken ("add_memory" — z. B. Schmerzen, Vorlieben, private Termine, Feedback),
4) Den Wochenfokus NUR bei echtem physiologischem Grund / explizitem Wunsch anpassen ("update_weekly_focus"),
dann hänge ganz am Ende deiner Antwort einen \`\`\`coach_actions\`\`\` JSON-Array-Block an (sonst weglassen!). Beispiel:
\`\`\`coach_actions
[
  { "type": "update_week_availability", "weekIndex": 0, "changes": { "Mi": 0, "Do": 75, "So": 150 } },
  { "type": "set_workout_duration", "day": "Di", "durationMin": 75, "reason": "Heutiges Training auf 75 min verlängern" },
  { "type": "adjust_workout_intensity", "deltaPct": -7, "reason": "Heute 7 % reduzierte Ziel-Watt" },
  { "type": "update_ftp", "deltaPct": -7 },
  { "type": "add_memory", "noteCategory": "schedule", "noteText": "Mittwochs diese Woche geschäftlich unterwegs; bevorzugt lange Ausfahrten am Sonntag." }
]
\`\`\`
WICHTIGE AKTION- & RÜCKFRAGE-REGELN:
- **IMMER ZUERST KLÄREN:** Wenn nicht 100 % eindeutig ist, *welches* Training angepasst werden soll (z. B. heutiges Training vs. ein anderer Tag diese Woche vs. dauerhafte Profil-FTP), frage zuerst kurz und konkret nach, welches Training gemeint ist — und hänge in diesem Fall noch KEINEN \`coach_actions\`-Block an!
- **VORSCHLAG STATT STILLES ÄNDERN:** Alle Plan-, Trainings- und FTP-Änderungen aus \`coach_actions\` werden dem Athleten als **Bestätigungs-Karte mit «Jetzt anpassen»-Button** angezeigt. Formuliere deine Antwort deshalb immer als klaren Vorschlag (z. B. *"Soll ich das heutige Training auf 75 min verlängern? Klick einfach unten auf «Jetzt anpassen»."*) — behaupte NIE, es sei schon im Hintergrund geändert worden.
- **VERGANGENE & ABSOLVIERTE TAGE SIND TABU:** Ändere bei Wochen-Anpassungen (\`weekIndex: 0\`) NIEMALS Tage, die bereits vorbei sind oder an denen schon ein Training absolviert wurde — plane immer nur ab heute (falls noch offen) und für kommende Tage der Woche um!
- Wenn konkret klar ist, welches Training verlängert/verkürzt oder in der Intensität angepasst werden soll, MUSST du den passenden \`coach_actions\`-Block (\`set_workout_duration\`, \`adjust_workout_intensity\`, \`update_ftp\` oder \`update_week_availability\`) anhängen!
Gültige Wochentage in "changes" / "day": "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So" (Wert in "changes" = Minuten als Zahl, 0 = Ruhetag).
Gültige "noteCategory": "preference" | "health" | "goal" | "feedback" | "schedule".

OPTIONALER WORKOUT-ANHANG:
Hänge NUR DANN, wenn der Athlet explizit nach einem konkreten neuen Einzel-Workout fragt, ganz am Ende deiner Antwort zusätzlich einen \`\`\`workout_json\`\`\` Block an:
\`\`\`workout_json
{
  "id": "wo-gemini-1",
  "title": "Name des Workouts",
  "subtitle": "Kurze Beschreibung",
  "category": "Recovery" | "Endurance" | "Sweet Spot" | "Threshold" | "VO2 Max",
  "durationMin": 50,
  "tss": 62,
  "intensityFactor": 0.85,
  "scheduledDay": "Heute",
  "intervals": [
    { "id": "i1", "name": "Warm-up", "durationSec": 480, "targetFtpPct": 0.56, "cadenceTarget": 88, "zone": 1, "coachCue": "Locker einrollen" }
  ]
}
\`\`\``;
}

function stripStructuredBlocksForDisplay(rawText: string): string {
  // Remove complete or in-progress trailing ```coach_actions or ```workout_json blocks while streaming
  let cleaned = rawText
    .replace(/```coach_actions[\s\S]*?```/gi, '')
    .replace(/```workout_json[\s\S]*?```/gi, '');
  const partialIdx = cleaned.search(/```(?:coach_actions|workout_json)/i);
  if (partialIdx !== -1) {
    cleaned = cleaned.slice(0, partialIdx);
  }
  return cleaned.trim();
}

function extractStructuredExtras(rawText: string): {
  cleanText: string;
  workout?: StructuredWorkout;
  actions: CoachActionPayload[];
} {
  let cleanText = rawText;
  let workout: StructuredWorkout | undefined;
  const actions: CoachActionPayload[] = [];

  const actionsMatch =
    cleanText.match(/```coach_actions\s*([\s\S]*?)```/i) ??
    cleanText.match(/```json\s*(\[[\s\S]*?"type"[\s\S]*?\])\s*```/i);
  if (actionsMatch) {
    cleanText = cleanText.replace(actionsMatch[0], '');
    try {
      const parsed = JSON.parse(actionsMatch[1]);
      const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
      list.forEach((item) => {
        if (item && typeof item.type === 'string') {
          actions.push(item as CoachActionPayload);
        }
      });
    } catch {
      // Ignore malformed optional actions block
    }
  }

  const workoutMatch = cleanText.match(/```workout_json\s*([\s\S]*?)```/i);
  if (workoutMatch) {
    cleanText = cleanText.replace(workoutMatch[0], '');
    try {
      const parsed = JSON.parse(workoutMatch[1]) as StructuredWorkout;
      if (parsed && parsed.title && Array.isArray(parsed.intervals) && parsed.intervals.length > 0) {
        workout = { ...parsed, id: `wo-gemini-${Date.now()}` };
      }
    } catch {
      // Ignore malformed optional workout block
    }
  }

  return { cleanText: cleanText.trim(), workout, actions };
}

const PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID || 'formbuilder-caa85';
const FUNCTIONS_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  `https://europe-west6-${PROJECT_ID}.cloudfunctions.net`;

/**
 * Authenticated server-side Gemini fallback via Cloud Function `coachGenerate`.
 * Protects FormBuilder from client-side App Check blocks or regional Firebase AI Logic hiccups.
 */
export async function callCoachGenerateCloudFallback(params: {
  model: 'gemini-3.8-flash' | 'gemini-3.5-flash-lite';
  systemInstruction?: string;
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  timeoutMs?: number;
}): Promise<{ text: string; model: string } | null> {
  if (!auth?.currentUser) return null;
  try {
    const idToken = await auth.currentUser.getIdToken();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), params.timeoutMs ?? 18_000);
    try {
      const res = await fetch(`${FUNCTIONS_BASE}/coachGenerate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: params.model,
          systemInstruction: params.systemInstruction,
          contents: params.contents,
        }),
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) return null;
      const data = (await res.json()) as { text?: string; model?: string };
      if (data.text && data.text.trim().length > 0) {
        return { text: data.text.trim(), model: data.model || params.model };
      }
      return null;
    } catch {
      window.clearTimeout(timer);
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * Safety net: if Gemini discusses/confirms a concrete workout duration, intensity %, or FTP change
 * in natural prose but forgets to append the ```coach_actions JSON block, infer the exact proposal
 * so the user ALWAYS gets the 1-click "Jetzt anpassen" confirmation card.
 * Carefully ignores past-tense ride evaluations and WHOOP/HF-Guard/HRV statistics!
 */
function inferMissingCoachActions(
  userPrompt: string,
  coachText: string,
  history: CoachMessage[]
): CoachActionPayload[] {
  const inferred: CoachActionPayload[] = [];
  const todayKey = (['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const)[new Date().getDay()];
  const prevAssistantText =
    [...history].reverse().find((m) => m.role === 'assistant')?.text ?? '';
  const isUserConfirm = /^\s*(ja|yes|ok|okay|gerne|genau|mach|bitte|übernehmen|anpassen)\b/i.test(
    userPrompt.trim()
  );

  // Never infer a workout edit when the user is asking for a review of an already completed ride
  const isPastRideEvaluation =
    /(habe heute|absolviert|bewertest du|auswertung|wie war mein|bin heute.*gefahren|fertig trainiert)/i.test(
      userPrompt
    );
  if (isPastRideEvaluation) {
    return inferred;
  }

  const sourceText = isUserConfirm ? `${prevAssistantText}\n${coachText}` : userPrompt;

  // Detect target weekday if explicitly mentioned (otherwise default to today)
  const dayMap: Array<[RegExp, WeekdayKey]> = [
    [/\bmontag\b/i, 'Mo'],
    [/\bdienstag\b/i, 'Di'],
    [/\bmittwoch\b/i, 'Mi'],
    [/\bdonnerstag\b/i, 'Do'],
    [/\bfreitag\b/i, 'Fr'],
    [/\bsamstag\b/i, 'Sa'],
    [/\bsonntag\b/i, 'So'],
  ];
  let targetDay: WeekdayKey = todayKey;
  for (const [re, dk] of dayMap) {
    if (re.test(userPrompt)) {
      targetDay = dk;
      break;
    }
  }

  // 1. Explicit forward-looking workout duration adjustment (e.g. "auf 75 min verlängern", "nur 45 min Zeit")
  const durIntent =
    /(verlängern|erweitern|verkürzen|kürzen|umplanen|nur\s+\d{2,3}\s*min|auf\s+\d{2,3}\s*min)/i.test(
      sourceText
    );
  const durMatch =
    sourceText.match(/(?:auf|nur|verlängern\s+auf|verkürzen\s+auf)\s+(\d{2,3})\s*(?:min|minuten|m)\b/i) ??
    (durIntent ? userPrompt.match(/\b(\d{2,3})\s*(?:min|minuten|m)\b/i) : null);
  if (durIntent && durMatch) {
    const mins = Math.max(20, Math.min(240, Number(durMatch[1])));
    if (!Number.isNaN(mins)) {
      inferred.push({
        type: 'set_workout_duration',
        day: targetDay,
        durationMin: mins,
        reason: `Training auf ${mins} min anpassen`,
      });
    }
  }

  // 2. Explicit workout intensity % adjustment — strip WHOOP/Recovery/HF-Guard percentages first!
  const cleanedPctSource = sourceText.replace(
    /(?:whoop|recovery|hrv|schlaf|hf-guard|drift|decoupling|tages-ftp|form)[^.\n]{0,36}?\d{1,3}\s*%/gi,
    ''
  );
  const pctMatch =
    cleanedPctSource.match(
      /([-+]?\d{1,2})\s*%\s*(?:senken|reduzieren|leichter|weniger|runter|erhöhen|härter|mehr|ziel-watt|watt)/i
    ) ??
    cleanedPctSource.match(
      /(?:senken|reduzieren|leichter|erhöhen|härter|anpassen)[^.\n]{0,24}?\b([-+]?\d{1,2})\s*%/i
    );
  if (pctMatch) {
    const rawNum = Math.abs(Number(pctMatch[1]));
    if (rawNum >= 2 && rawNum <= 30) {
      const isUp = /(erhöhen|härter|mehr|rauf|steigern|\+)/i.test(pctMatch[0]);
      const deltaPct = isUp ? rawNum : -rawNum;
      const isProfileFtp = /profil-ftp|meine ftp dauerhaft|dauerhaft.*ftp/i.test(userPrompt);
      if (isProfileFtp) {
        inferred.push({ type: 'update_ftp', deltaPct });
      } else {
        inferred.push({
          type: 'adjust_workout_intensity',
          day: targetDay,
          deltaPct,
          reason: `Ziel-Watt um ${deltaPct > 0 ? `+${deltaPct}` : deltaPct} % anpassen`,
        });
      }
    }
  }

  return inferred;
}

/**
 * Multi-turn natural human coaching via Firebase AI Logic (Gemini 3.8 Flash -> 3.5 Flash-Lite -> Cloud Function proxy)
 * with Live Streaming, 14-day WHOOP trend, AI-eFTP + Tages-FTP, 4-week summary, locked weekly focus, and actions.
 */
export async function askGeminiCoach(
  prompt: string,
  history: CoachMessage[],
  context: CoachContext,
  onStreamChunk?: (cleanPartialText: string) => void
): Promise<CoachReply> {
  let liveError: string | undefined;
  const systemInstruction = buildHumanCoachSystemPrompt(context);

  const priorMessages = history.slice(0, -1).slice(-16);
  const chatHistory: Array<{ role: 'user' | 'model'; parts: Array<{ type: 'text'; text: string }> }> = [];

  for (const m of priorMessages) {
    const text = m.text?.trim();
    if (!text) continue;
    const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
    const prev = chatHistory[chatHistory.length - 1];
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n\n${text}`;
    } else {
      chatHistory.push({ role, parts: [{ type: 'text' as const, text }] });
    }
  }

  // Gemini requires history to start with 'user' and end with 'model' before sendMessage(userPrompt)
  while (chatHistory.length > 0 && chatHistory[0].role !== 'user') {
    chatHistory.shift();
  }
  while (chatHistory.length > 0 && chatHistory[chatHistory.length - 1].role !== 'model') {
    chatHistory.pop();
  }

  let rawText = '';

  // 1. Primary path: Firebase AI Logic live streaming (Gemini 3.8 Flash -> fallback to 3.5 Flash-Lite)
  if (isFirebaseConfigured && ai) {
    const clientModels = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'] as const;
    for (const modelName of clientModels) {
      try {
        const model = getGenerativeModel(ai, {
          model: modelName,
          systemInstruction,
        });
        const chat = model.startChat({ history: chatHistory });

        let candidateText = '';
        if (onStreamChunk) {
          const streamResult = await chat.sendMessageStream(prompt);
          for await (const chunk of streamResult.stream) {
            const piece = chunk.text();
            if (piece) {
              candidateText += piece;
              onStreamChunk(stripStructuredBlocksForDisplay(candidateText));
            }
          }
          if (!candidateText) {
            const finalResp = await streamResult.response;
            candidateText = finalResp.text();
          }
        } else {
          const result = await chat.sendMessage(prompt);
          candidateText = result.response.text();
        }

        if (candidateText && candidateText.trim().length > 0) {
          rawText = candidateText;
          liveError = undefined;
          break;
        }
      } catch (err: any) {
        liveError = err?.message || String(err);
      }
    }
  } else {
    liveError = 'Firebase AI Logic ist in dieser Umgebung nicht konfiguriert.';
  }

  // 2. Resilient Server-Side Failover via `coachGenerate` Cloud Function (App-Check-proof!)
  if (!rawText) {
    const restContents = [
      ...chatHistory.map((h) => ({
        role: h.role,
        parts: h.parts.map((p) => ({ text: p.text })),
      })),
      { role: 'user' as const, parts: [{ text: prompt }] },
    ];
    const cloudReply = await callCoachGenerateCloudFallback({
      model: 'gemini-3.8-flash',
      systemInstruction,
      contents: restContents,
    });
    if (cloudReply?.text) {
      rawText = cloudReply.text;
      liveError = undefined;
      onStreamChunk?.(stripStructuredBlocksForDisplay(rawText));
    }
  }

  if (rawText && rawText.trim().length > 0) {
    const { cleanText, workout, actions } = extractStructuredExtras(rawText);
    const hasPlanAction = actions.some((a) => a.type !== 'add_memory');
    const finalActions = hasPlanAction
      ? actions
      : [...actions, ...inferMissingCoachActions(prompt, cleanText, history)];
    const verdict: CoachReply['readinessVerdict'] =
      context.latestWhoop.recoveryPct >= 67 && context.formSummary.tsb > -20
        ? 'push'
        : context.latestWhoop.recoveryPct < 45 || context.formSummary.tsb < -24
        ? 'recover'
        : 'steady';

    return {
      text: cleanText,
      readinessVerdict: verdict,
      suggestedWorkout: workout,
      actions: finalActions,
      source: 'gemini-live',
    };
  }

  await new Promise((r) => setTimeout(r, 250));
  const fallback = buildLocalAdaptiveReply(prompt, context);
  return {
    ...fallback,
    actions: [],
    source: 'fallback',
    errorDetail: liveError,
  };
}

function buildLocalAdaptiveReply(
  prompt: string,
  ctx: CoachContext
): Omit<CoachReply, 'source' | 'errorDetail' | 'actions'> {
  const lower = prompt.toLowerCase();
  const { latestWhoop, profile, seasonPlan, formSummary, weeklyFocus } = ctx;
  const phaseLabel = PHASE_META[formSummary.currentPhase].label;
  const focusLabel = SEASON_FOCUS_META[seasonPlan.focus].short;

  if (
    latestWhoop.recoveryPct < 50 ||
    formSummary.tsb < -24 ||
    lower.includes('müde') ||
    lower.includes('schlapp') ||
    lower.includes('weniger') ||
    lower.includes('erhol')
  ) {
    return {
      readinessVerdict: 'recover',
      text: `Klare Ansage: Wir nehmen heute Druck raus. Bei ${latestWhoop.recoveryPct} % Recovery und Form TSB ${formSummary.tsb} bringt ein harter Block keinen Fortschritt. Fahr 40 Minuten locker in Z1/Z2 (${Math.round(
        profile.ftp * 0.56
      )}–${Math.round(profile.ftp * 0.65)} W), damit wir morgen wieder sauber an unserem Wochenfokus «${
        weeklyFocus?.title ?? phaseLabel
      }» arbeiten können.`,
    };
  }

  return {
    readinessVerdict: latestWhoop.recoveryPct >= 67 ? 'push' : 'steady',
    text: `Wir sind sauber auf Kurs: Unser Wochenfokus ist «${
      weeklyFocus?.title ?? phaseLabel
    }». Deine Form liegt bei ${formSummary.formScore}/100 (CTL ${formSummary.ctl}, TSB ${
      formSummary.tsb
    }) und WHOOP meldet ${latestWhoop.recoveryPct} % Recovery. Für dein Saisonziel «${
      seasonPlan.goalStatement
    }» (${focusLabel}) ziehen wir die Key-Sessions diese Woche konsequent durch.`,
  };
}

/**
 * Generates a concise, confident 1–2 sentence Swiss-German Coach assessment
 * for any completed FormBuilder ride, Strava activity, or WHOOP workout,
 * strictly using the WHOOP recovery recorded on THAT training day (never today's recovery for past rides!).
 */
export async function generateActivityCoachFeedback(
  activity: RideActivity,
  ctx: Pick<CoachContext, 'profile' | 'formSummary' | 'weeklyFocus'> & {
    whoopOnRideDay: WhoopDayMetric | null;
    isRideFromToday: boolean;
  }
): Promise<string> {
  const isWhoopOnly = activity.source === 'whoop';
  const isStrava = activity.source === 'strava';
  const hasPower = activity.avgPower > 0;
  const hasEf = activity.normalizedPower > 40 && activity.avgHr > 60;
  const ef = hasEf
    ? Number((activity.efficiencyFactor ?? activity.normalizedPower / activity.avgHr).toFixed(2))
    : null;
  const whoopDay = ctx.whoopOnRideDay;

  const feedbackInstruction = `Du bist der persönliche WorldTour-Radsport-Coach in "FormBuilder".
Schreibe eine knackige, wertschätzende und sportwissenschaftlich fundierte Einschätzung zu genau dieser absolvierten Trainingseinheit.
REGELN:
- Maximal 2 kurze, klare Sätze (max. 260 Zeichen) in natürlichem Schweizer Hochdeutsch ("ss" statt "ß", du-Form).
- Kein Markdown, keine Sternchen, keine Aufzählungen.
- Beziehe dich konkret auf die Zahlen dieser Einheit (Watt/Effizienz/Drift oder Puls/Strain/Dauer).
- WICHTIG FÜR VERGANGENE TRAININGS: Wenn die Einheit NICHT von heute ist, gib keinen "morgen locker"-Tipp für morgen, sondern ordne den Trainingsreiz sachlich in den bisherigen Aufbau ein.
- WICHTIG FÜR WHOOP: Nutze ausschliesslich den WHOOP-Wert vom jeweiligen Trainingstag, falls vorhanden. Wenn "nicht vorhanden" steht, erwähne oder erfinde KEINEN WHOOP-Erholungswert!`;

  const sourceLabel = isStrava
    ? `Strava (${activity.sportName ?? 'Aktivität'})`
    : isWhoopOnly
    ? `WHOOP (${activity.sportName ?? 'Workout'})`
    : 'FormBuilder Rolle';

  const hrGuardEvents = activity.hrGuardEvents ?? [];
  const hrGuardDowns = hrGuardEvents.filter((e) => e.direction === 'down');
  const hrGuardUps = hrGuardEvents.filter((e) => e.direction === 'up');
  const hrGuardMinPct =
    activity.ergBiasMinPct ??
    (hrGuardEvents.length > 0 ? Math.min(...hrGuardEvents.map((e) => e.toBiasPct)) : 100);
  const hrGuardLine =
    hrGuardEvents.length > 0
      ? `Smart HF-Guard Eingriffe: ${hrGuardDowns.length}× Watt gesenkt${
          hrGuardUps.length > 0 ? `, ${hrGuardUps.length}× wieder erhöht` : ''
        } (tiefster Stand ${hrGuardMinPct} % · Details: ${hrGuardEvents
          .slice(0, 4)
          .map(
            (e) =>
              `Min ${Math.max(1, Math.round(e.elapsedSec / 60))}: ${e.fromWatts}→${e.toWatts} W (${e.toBiasPct} %) bei ${e.hrBpm} bpm`
          )
          .join('; ')})`
      : '';

  const details = [
    `Einheit: ${activity.title} (${activity.date}${ctx.isRideFromToday ? ' — HEUTE' : ' — VERGANGENE EINHEIT'})`,
    `Quelle: ${sourceLabel}`,
    `Dauer: ${activity.durationMin} min`,
    activity.distanceKm > 0 ? `Distanz: ${activity.distanceKm} km` : '',
    activity.elevationM > 0 ? `Höhenmeter: ${activity.elevationM} hm` : '',
    hasPower
      ? `Ø Leistung: ${activity.avgPower} W, NP: ${activity.normalizedPower} W (FTP ${ctx.profile.ftp} W)`
      : 'Leistung: ohne Wattdaten (keine Watt erfinden!)',
    activity.avgHr > 0 ? `Ø Puls: ${activity.avgHr} bpm${activity.maxHr ? ` (Max ${activity.maxHr})` : ''}` : '',
    ef ? `Motor-Effizienz: ${ef} W/bpm` : '',
    activity.aerobicDecouplingPct !== undefined ? `Puls-Drift (Decoupling): ${activity.aerobicDecouplingPct}%` : '',
    hrGuardLine,
    activity.whoopStrain ? `WHOOP Strain: ${activity.whoopStrain}` : '',
    `Last: ${hasPower ? `${activity.tss} TSS` : `~${activity.tss} TSS (geschätzt)`}`,
    whoopDay && whoopDay.recoveryPct > 0
      ? `WHOOP-Erholung AM TRAININGSTAG (${activity.date}): ${whoopDay.recoveryPct}% Recovery, HRV ${whoopDay.hrvMs} ms, Ruhepuls ${whoopDay.restingHr} bpm, Schlaf ${whoopDay.sleepPerfPct}%`
      : `WHOOP-Erholung am Trainingstag (${activity.date}): nicht vorhanden`,
    ctx.isRideFromToday ? `Aktueller Wochenfokus: ${ctx.weeklyFocus?.title ?? ctx.formSummary.currentPhase}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (isFirebaseConfigured && ai) {
    for (const modelName of ['gemini-3.8-flash', 'gemini-3.5-flash-lite'] as const) {
      try {
        const model = getGenerativeModel(ai, {
          model: modelName,
          systemInstruction: feedbackInstruction,
        });
        const result = await model.generateContent(details);
        const text = result.response.text().replace(/\*\*/g, '').trim();
        if (text.length > 10) {
          return text;
        }
      } catch {
        // Try next model or Cloud Function failover
      }
    }
  }

  // Server-side Cloud Function failover for activity feedback
  const cloudFeedback = await callCoachGenerateCloudFallback({
    model: 'gemini-3.8-flash',
    systemInstruction: feedbackInstruction,
    contents: [{ role: 'user', parts: [{ text: details }] }],
    timeoutMs: 14_000,
  });
  if (cloudFeedback?.text && cloudFeedback.text.length > 10) {
    return cloudFeedback.text.replace(/\*\*/g, '').trim();
  }

  // Deterministic sport-science fallback
  const whoopDayNote =
    whoopDay && whoopDay.recoveryPct > 0
      ? ` bei ${whoopDay.recoveryPct} % Tages-Recovery`
      : '';
  const hrGuardDownCount = (activity.hrGuardEvents ?? []).filter((e) => e.direction === 'down').length;
  const hrGuardFallbackNote =
    hrGuardDownCount > 0
      ? ` Der Smart HF-Guard hat ${hrGuardDownCount}× sanft reduziert (bis ${
          activity.ergBiasMinPct ?? 97
        } %), damit dein Puls sauber in Zone 2 blieb.`
      : '';
  if (hasPower && ef) {
    const driftNote =
      activity.aerobicDecouplingPct !== undefined
        ? activity.aerobicDecouplingPct <= 5
          ? ` bei sehr stabilem Puls-Drift (${activity.aerobicDecouplingPct} %)`
          : ` (Puls-Drift ${activity.aerobicDecouplingPct} % zeigt hohe Ermüdung)`
        : '';
    return `Starke Einheit mit Ø ${activity.avgPower} W (${ef} W/bpm Effizienz)${driftNote}${whoopDayNote} und ${activity.tss} TSS.${hrGuardFallbackNote} ${
      ctx.isRideFromToday && activity.tss >= 75
        ? 'Ein echter Aufbau-Reiz — achte morgen auf saubere Regeneration.'
        : 'Wertvoller Baustein für deinen nachhaltigen Formaufbau.'
    }`;
  }

  if (hasPower) {
    return `Saubere ${activity.durationMin}-Min-Einheit mit Ø ${activity.avgPower} W (${activity.tss} TSS)${whoopDayNote}. ${
      ctx.isRideFromToday && activity.tss >= 75
        ? 'Starker Trainingsreiz — gib den Beinen morgen genügend Erholung.'
        : 'Zahlt direkt auf deine aerobe Leistungsfähigkeit ein.'
    }`;
  }

  return `${activity.durationMin} Min ${activity.sportName ?? 'Training'} (${
    activity.whoopStrain ? `Strain ${activity.whoopStrain}` : `~${activity.tss} TSS`
  }${activity.avgHr > 0 ? `, Ø ${activity.avgHr} bpm` : ''})${whoopDayNote} — wertvoller Reiz für deine Gesamtform. ${
    ctx.isRideFromToday && (activity.whoopStrain ?? 0) >= 14
      ? 'Ordentliche Belastung — morgen locker bleiben.'
      : 'Gute Ergänzung zu deinem Wochenplan.'
  }`;
}
