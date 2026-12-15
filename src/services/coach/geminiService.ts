import { getGenerativeModel } from 'firebase/ai';
import { ai, isFirebaseConfigured } from '../firebase/client';
import { PHASE_META, SEASON_FOCUS_META } from '../fitness/pmcEngine';
import { evaluateFitnessProfile } from '../fitness/physiologyEngine';
import type {
  CoachMessage,
  FormSummary,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
  WeeklyAvailability,
  WhoopDayMetric,
} from '../../types/cycling';

export interface CoachContext {
  profile: RiderProfile;
  seasonPlan: SeasonPlan;
  events: SeasonEvent[];
  formSummary: FormSummary;
  latestWhoop: WhoopDayMetric;
  whoopHistory: WhoopDayMetric[];
  recentActivities: RideActivity[];
  weeklyAvailability?: WeeklyAvailability;
}

export interface CoachReply {
  text: string;
  readinessVerdict?: 'push' | 'steady' | 'recover';
  suggestedWorkout?: StructuredWorkout;
  source: 'gemini-live' | 'fallback';
  errorDetail?: string;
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

  const eventsStr =
    ctx.events.length > 0
      ? ctx.events
          .map((e) => `- ${e.priority}-Event: ${e.name} am ${e.date} (${e.distanceKm} km, ${e.elevationM} hm, ${e.discipline})`)
          .join('\n')
      : 'Kein konkretes Rennen eingetragen (3:1 Makrozyklus aktiv).';

  const ridesStr = ctx.recentActivities
    .slice(0, 6)
    .map(
      (r) =>
        `- ${r.date}: ${r.title} (${r.durationMin}m, Ø ${r.avgPower} W, NP ${r.normalizedPower} W, HF ${r.avgHr}, ${r.tss} TSS${
          r.efficiencyFactor ? `, EF ${r.efficiencyFactor}` : ''
        })`
    )
    .join('\n');

  return `Du bist der persönliche Radsport-Coach des Athleten in der App "FormBuilder".
Sprich mit ihm wie ein echter, erfahrener, sympathischer Profi-Trainer (WorldTour-Wissen: Polarized 80/20, Pyramidal, Sweet Spot, Seiler, Coggan, San Millán, Ernährung, Pacing, Regeneration, Mental-Coaching).

DEIN STIL:
- Schreibe und sprich in natürlichem Schweizer Hochdeutsch (immer "ss" statt "ß", du-Form).
- Antworte wie ein Mensch im echten Gespräch: direkt, verständlich, konkret, motivierend – kein Roboter-Deutsch, keine unnötigen Listenwüsten.
- Da deine Antworten oft auch laut vorgelesen werden (Voice-Coach), halte dich prägnant (meist 3–6 klare Sätze, ausser der Athlet fragt nach einer ausführlichen Analyse oder einem kompletten Plan).
- Du darfst ALLES beantworten: aktuelle Form, Strategie fürs Saisonhighlight, wie man am Berg stärker wird, Pacing am Gotthard/Alpenbrevet, Ernährung/Carbs, Schlaf/Whoop, Schmerzen/Müdigkeit, Material oder Motivation.
- Stelle gelegentlich eine kurze, smarte Rückfrage wie ein echter Trainer (z. B. wie sich die Beine anfühlen oder wie viel Zeit am Wochenende ist).

AKTUELLE ECHTZEIT-DATEN DEINES ATHLETEN:
- Profil: FTP ${ctx.profile.ftp} W, Gewicht ${ctx.profile.weightKg} kg (${fitEval.ftpWkg} W/kg), Grösse ${ctx.profile.heightCm} cm, Max-HF ${ctx.profile.maxHr} bpm, Ruhepuls-Baseline ${ctx.profile.restingHrBaseline} bpm.
- Leistungsstufe (Coggan): ${fitEval.currentTier.name} (Stufe ${fitEval.currentTier.level}/7), Fahrertyp: ${fitEval.riderType}. Nächste Stufe: ${
    fitEval.nextTier ? `${fitEval.nextTier.name} (+${fitEval.wattsNeededForNext} W FTP oder -${fitEval.kgLossNeededForNext} kg)` : 'Top-Stufe'
  }.
- Trainingsmethodik: ${ctx.profile.trainingMethod} · Rolle: ${ctx.profile.preferredTrainer}.
- Verfügbarkeit (Mo–So): ${availStr}.
- Jahresfokus ${ctx.seasonPlan.year}: ${SEASON_FOCUS_META[ctx.seasonPlan.focus].label} — Ziel: "${ctx.seasonPlan.goalStatement}".
- Saisonhighlights:
${eventsStr}
- Live-Form (PMC Banister): Form-Score ${ctx.formSummary.formScore}/100 (${ctx.formSummary.statusLabel}) · Fitness CTL ${ctx.formSummary.ctl} · Ermüdung ATL ${ctx.formSummary.atl} · Form TSB ${ctx.formSummary.tsb} · Aktuelle Phase: ${PHASE_META[ctx.formSummary.currentPhase].label}${
    ctx.formSummary.daysToNextAEvent !== undefined ? ` · Noch ${ctx.formSummary.daysToNextAEvent} Tage bis ${ctx.formSummary.nextAEvent?.name}` : ''
  }.
- Whoop heute: Recovery ${ctx.latestWhoop.recoveryPct} %, HRV ${ctx.latestWhoop.hrvMs} ms, Ruhepuls ${ctx.latestWhoop.restingHr} bpm, Schlaf ${ctx.latestWhoop.sleepPerfPct} %, Strain ${ctx.latestWhoop.strain}.
- Letzte Fahrten:
${ridesStr}

OPTIONALER WORKOUT-ANHANG:
Hänge NUR DANN, wenn der Athlet explizit nach einem konkreten neuen Training, einer Plan-Anpassung oder einem Ersatz-Workout fragt, ganz am Ende deiner Antwort einen JSON-Block in genau diesem Format an (sonst antworte einfach als reiner, natürlicher Text!):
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

function extractOptionalWorkout(rawText: string): { cleanText: string; workout?: StructuredWorkout } {
  const match = rawText.match(/```workout_json\s*([\s\S]*?)```/i);
  if (!match) {
    return { cleanText: rawText.trim() };
  }
  const cleanText = rawText.replace(match[0], '').trim();
  try {
    const parsed = JSON.parse(match[1]) as StructuredWorkout;
    if (parsed && parsed.title && Array.isArray(parsed.intervals) && parsed.intervals.length > 0) {
      return {
        cleanText,
        workout: { ...parsed, id: `wo-gemini-${Date.now()}` },
      };
    }
  } catch {
    // Ignore malformed optional workout block, keep natural text intact
  }
  return { cleanText };
}

/**
 * Multi-turn natural human coaching via Firebase AI Logic (Gemini 2.5 Flash).
 * Transparently reports whether Gemini answered live or if an error occurred.
 */
export async function askGeminiCoach(
  prompt: string,
  history: CoachMessage[],
  context: CoachContext
): Promise<CoachReply> {
  let liveError: string | undefined;

  if (isFirebaseConfigured && ai) {
    try {
      const model = getGenerativeModel(ai, {
        model: 'gemini-2.5-flash',
        systemInstruction: buildHumanCoachSystemPrompt(context),
      });

      // Build genuine multi-turn conversation history (last 16 messages, excluding the current user message)
      const priorMessages = history.slice(0, -1).slice(-16);
      const chatHistory = priorMessages
        .filter((m) => m.text && m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
          parts: [{ type: 'text' as const, text: m.text }],
        }));

      // Gemini requires history to start with a 'user' turn if non-empty
      while (chatHistory.length > 0 && chatHistory[0].role !== 'user') {
        chatHistory.shift();
      }

      const chat = model.startChat({ history: chatHistory });
      const result = await chat.sendMessage(prompt);
      const rawText = result.response.text();

      if (rawText && rawText.trim().length > 0) {
        const { cleanText, workout } = extractOptionalWorkout(rawText);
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
          source: 'gemini-live',
        };
      }
    } catch (err: any) {
      liveError = err?.message || String(err);
    }
  } else {
    liveError = 'Firebase AI Logic ist in dieser Umgebung nicht konfiguriert.';
  }

  // Fallback with transparent error detail so we immediately see if Firebase AI Logic had an issue
  await new Promise((r) => setTimeout(r, 350));
  const fallback = buildLocalAdaptiveReply(prompt, context);
  return {
    ...fallback,
    source: 'fallback',
    errorDetail: liveError,
  };
}

function buildLocalAdaptiveReply(
  prompt: string,
  ctx: CoachContext
): Omit<CoachReply, 'source' | 'errorDetail'> {
  const lower = prompt.toLowerCase();
  const { latestWhoop, profile, seasonPlan, formSummary } = ctx;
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
      text: `Verstanden – ich nehme Druck aus deinem Plan. Bei ${latestWhoop.recoveryPct} % Recovery und Form TSB ${formSummary.tsb} wäre ein harter Intervallblock heute kontraproduktiv. Fahre lieber 40 Minuten locker in Z1/Z2 (${Math.round(
        profile.ftp * 0.56
      )}–${Math.round(profile.ftp * 0.65)} W), damit du morgen wieder frisch in deiner ${phaseLabel}-Phase angreifen kannst.`,
    };
  }

  return {
    readinessVerdict: latestWhoop.recoveryPct >= 67 ? 'push' : 'steady',
    text: `Deine Form liegt aktuell bei ${formSummary.formScore}/100 (${formSummary.statusLabel}, CTL ${formSummary.ctl}, TSB ${formSummary.tsb}) und deine Whoop-Recovery bei ${latestWhoop.recoveryPct} %. Für dein Ziel „${seasonPlan.goalStatement}“ (Fokus ${focusLabel}, Phase ${phaseLabel}) bist du gut auf Kurs.`,
  };
}
