import { getGenerativeModel } from 'firebase/ai';
import { ai, isFirebaseConfigured } from '../firebase/client';
import { PHASE_META, SEASON_FOCUS_META } from '../fitness/pmcEngine';
import type {
  CoachMessage,
  FormSummary,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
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
}

export interface CoachReply {
  text: string;
  readinessVerdict: 'push' | 'steady' | 'recover';
  suggestedWorkout?: StructuredWorkout;
}

const COACH_SYSTEM_INSTRUCTION = `Du bist ein moderner Radsport-Leistungsdiagnostiker und KI-Coach (Trainingslehre: Polarized 80/20, Pyramidal, Sweet Spot, Seiler, Coggan).
Schreibe immer in Schweizer Hochdeutsch (ss statt ß), präzise, motivierend und datenbasiert.
Berücksichtige immer Whoop Recovery, HRV, Ruhepuls (RHR), FTP, W/kg, PMC (CTL/ATL/TSB), Jahresfokus, Saisonhighlight und Trainingsphase.
Gib immer eine klare Empfehlung, ob der Athlet heute härter trainieren ("push"), konstant bleiben ("steady") oder regenerieren ("recover") soll.
Antworte ausschliesslich als gültiges JSON mit den Feldern:
{
  "text": "Deine Coaching-Antwort auf Deutsch (ss statt ß)",
  "readinessVerdict": "push" | "steady" | "recover",
  "suggestedWorkout": optionales Workout-Objekt mit id, title, subtitle, category ("Recovery"|"Endurance"|"Sweet Spot"|"Threshold"|"VO2 Max"), durationMin, tss, intensityFactor, scheduledDay, intervals[] (jedes Intervall mit id, name, durationSec, targetFtpPct, cadenceTarget, zone 1..6, coachCue)
}`;

/**
 * Calls Firebase AI Logic (Gemini 2.5 Flash) directly when Firebase is configured,
 * falls back to Cloud Function `/api/geminiCoach` if set, and finally to the local adaptive engine.
 */
export async function askGeminiCoach(
  prompt: string,
  history: CoachMessage[],
  context: CoachContext
): Promise<CoachReply> {
  // 1. Direct Firebase AI Logic SDK (active as soon as VITE_FIREBASE_* is configured)
  if (isFirebaseConfigured && ai) {
    try {
      const model = getGenerativeModel(ai, {
        model: 'gemini-2.5-flash',
        systemInstruction: COACH_SYSTEM_INSTRUCTION,
        generationConfig: {
          responseMimeType: 'application/json',
        },
      });

      const userPayload = `Athleten-Kontext:\n${JSON.stringify(
        context
      )}\n\nBisheriger Verlauf:\n${JSON.stringify(
        history.slice(-6).map((m) => ({ role: m.role, text: m.text }))
      )}\n\nAktuelle Frage:\n${prompt}`;

      const result = await model.generateContent(userPayload);
      const rawText = result.response.text();
      if (rawText) {
        const parsed = JSON.parse(rawText) as Partial<CoachReply>;
        if (parsed.text) {
          return {
            text: parsed.text,
            readinessVerdict: parsed.readinessVerdict ?? 'steady',
            suggestedWorkout: parsed.suggestedWorkout,
          };
        }
      }
    } catch {
      // Fall through to Cloud Function or local adaptive engine
    }
  }

  // 2. Optional Cloud Function endpoint
  const apiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
  const isFirebaseHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.web.app') ||
      window.location.hostname.endsWith('.firebaseapp.com'));

  const endpoint = apiBase
    ? `${apiBase}/geminiCoach`
    : isFirebaseHost
    ? '/api/geminiCoach'
    : null;

  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          history: history.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          context,
        }),
      });
      if (res.ok) {
        return (await res.json()) as CoachReply;
      }
    } catch {
      // Fall back to local adaptive coaching if backend is unreachable
    }
  }

  await new Promise((r) => setTimeout(r, 550));
  return buildLocalAdaptiveReply(prompt, context);
}

function buildLocalAdaptiveReply(prompt: string, ctx: CoachContext): CoachReply {
  const lower = prompt.toLowerCase();
  const { latestWhoop, profile, seasonPlan, formSummary } = ctx;
  const rhrDiff = latestWhoop.restingHr - profile.restingHrBaseline;
  const isFresh = latestWhoop.recoveryPct >= 67 && rhrDiff <= 1;
  const phaseLabel = PHASE_META[formSummary.currentPhase].label;
  const focusLabel = SEASON_FOCUS_META[seasonPlan.focus].short;

  const isTired =
    latestWhoop.recoveryPct < 50 ||
    formSummary.tsb < -24 ||
    lower.includes('müde') ||
    lower.includes('schlapp') ||
    lower.includes('weniger') ||
    lower.includes('erhol');

  if (isTired) {
    return {
      readinessVerdict: 'recover',
      text: `Verstanden – ich nehme sofort Druck aus deinem Plan. Bei ${latestWhoop.recoveryPct} % Whoop-Recovery (Ruhepuls ${latestWhoop.restingHr} bpm, HRV ${latestWhoop.hrvMs} ms) und deiner aktuellen Form (TSB ${formSummary.tsb}) wäre ein harter Intervallblock heute kontraproduktiv. Stattdessen empfehle ich eine lockere 40-minütige Z1/Z2-Einheit (${Math.round(
        profile.ftp * 0.56
      )}–${Math.round(profile.ftp * 0.65)} W), um morgen wieder frisch in deiner ${phaseLabel}-Phase anzugreifen.`,
      suggestedWorkout: {
        id: `wo-adapt-rec-${Date.now()}`,
        title: 'Adaptierte Erholungsfahrt Z1/Z2',
        subtitle: 'Von Gemini angepasst für schnelle Regeneration',
        category: 'Recovery',
        durationMin: 40,
        tss: 24,
        intensityFactor: 0.58,
        scheduledDay: 'Heute',
        intervals: [
          { id: 'ar1', name: 'Sanftes Einrollen', durationSec: 360, targetFtpPct: 0.48, cadenceTarget: 86, zone: 1 },
          { id: 'ar2', name: 'Lockeres Grundlagentempo', durationSec: 1680, targetFtpPct: 0.6, cadenceTarget: 90, zone: 2, coachCue: 'Herzfrequenz unter 132 bpm halten.' },
          { id: 'ar3', name: 'Ausrollen', durationSec: 360, targetFtpPct: 0.45, cadenceTarget: 84, zone: 1 },
        ],
      },
    };
  }

  if (lower.includes('saison') || lower.includes('highlight') || lower.includes('form') || lower.includes('berg')) {
    const eventText = formSummary.nextAEvent
      ? `Bis zu deinem A-Highlight **${formSummary.nextAEvent.name}** sind es noch **${formSummary.daysToNextAEvent} Tage**. Aktuell bist du in der Phase **${phaseLabel}**.`
      : `Du trainierst aktuell nach deinem Jahresfokus **${focusLabel}** im strukturierten 3:1-Zyklus.`;

    return {
      readinessVerdict: isFresh ? 'push' : 'steady',
      text: `${eventText} Deine live berechnete Form liegt bei **${formSummary.formScore}/100 (${formSummary.statusLabel})** — Fitness CTL ${formSummary.ctl}, Ermüdung ATL ${formSummary.atl}, Form TSB ${
        formSummary.tsb >= 0 ? `+${formSummary.tsb}` : formSummary.tsb
      }. Passend zu deinem Ziel „${seasonPlan.goalStatement}“ empfehle ich dir heute einen bergspezifischen **Kraftausdauer-Sweet-Spot-Block (3 × 10 min bei 90 % FTP / ${Math.round(
        profile.ftp * 0.9
      )} W mit 72 rpm)** — ideal um deine W/kg am Anstieg systematisch zu pushen.`,
      suggestedWorkout: {
        id: `wo-climb-ss-${Date.now()}`,
        title: 'Berg-Kraftausdauer 3 × 10 min',
        subtitle: `Fokus ${focusLabel} · 90 % FTP bei 72 rpm (Anstiegs-Simulation)`,
        category: 'Sweet Spot',
        durationMin: 50,
        tss: 65,
        intensityFactor: 0.86,
        scheduledDay: 'Heute',
        intervals: [
          { id: 'c1', name: 'Warm-up', durationSec: 480, targetFtpPct: 0.56, cadenceTarget: 88, zone: 1 },
          { id: 'c2', name: 'Bergblock 1 (72 rpm)', durationSec: 600, targetFtpPct: 0.9, cadenceTarget: 72, zone: 4, coachCue: 'Ruhiger Oberkörper, sauberer Zug über den Totpunkt.' },
          { id: 'c3', name: 'Locker kurbeln', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 90, zone: 1 },
          { id: 'c4', name: 'Bergblock 2 (72 rpm)', durationSec: 600, targetFtpPct: 0.91, cadenceTarget: 72, zone: 4 },
          { id: 'c5', name: 'Locker kurbeln', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 90, zone: 1 },
          { id: 'c6', name: 'Bergblock 3 (75 rpm)', durationSec: 600, targetFtpPct: 0.92, cadenceTarget: 75, zone: 4, coachCue: 'Letzter Anstieg — sauber durchziehen!' },
          { id: 'c7', name: 'Cool-down', durationSec: 240, targetFtpPct: 0.48, cadenceTarget: 86, zone: 1 },
        ],
      },
    };
  }

  if (lower.includes('härter') || lower.includes('push') || lower.includes('vo2') || lower.includes('intensiv')) {
    return {
      readinessVerdict: 'push',
      text: `Grünes Licht zum Pushen! Deine Whoop-Recovery (${latestWhoop.recoveryPct} %), HRV (${latestWhoop.hrvMs} ms) und dein Form-Score (${formSummary.formScore}/100, TSB ${formSummary.tsb}) zeigen volle Belastbarkeit in der **${phaseLabel}**-Phase. Ich habe dir ein anspruchsvolles Over/Under-Schwellen-Workout (3 × 10 min um deine FTP von ${profile.ftp} W) erstellt.`,
      suggestedWorkout: {
        id: `wo-adapt-ou-${Date.now()}`,
        title: 'Threshold Over/Unders 3 × 10 min',
        subtitle: 'Wechsel zwischen 95 % & 105 % FTP für Laktat-Clearance',
        category: 'Threshold',
        durationMin: 52,
        tss: 74,
        intensityFactor: 0.9,
        scheduledDay: 'Heute',
        intervals: [
          { id: 'ou1', name: 'Warm-up', durationSec: 480, targetFtpPct: 0.58, cadenceTarget: 88, zone: 2 },
          { id: 'ou2', name: 'Under 95 %', durationSec: 180, targetFtpPct: 0.95, cadenceTarget: 90, zone: 4 },
          { id: 'ou3', name: 'Over 105 %', durationSec: 120, targetFtpPct: 1.05, cadenceTarget: 94, zone: 5, coachCue: 'Kurz über Schwelle drücken!' },
          { id: 'ou4', name: 'Under 95 %', durationSec: 180, targetFtpPct: 0.95, cadenceTarget: 90, zone: 4 },
          { id: 'ou5', name: 'Over 105 %', durationSec: 120, targetFtpPct: 1.05, cadenceTarget: 94, zone: 5 },
          { id: 'ou6', name: 'Pause 1', durationSec: 300, targetFtpPct: 0.52, cadenceTarget: 84, zone: 1 },
          { id: 'ou7', name: 'Block 2 Over/Under', durationSec: 600, targetFtpPct: 0.99, cadenceTarget: 92, zone: 4 },
          { id: 'ou8', name: 'Pause 2', durationSec: 300, targetFtpPct: 0.52, cadenceTarget: 84, zone: 1 },
          { id: 'ou9', name: 'Block 3 Over/Under', durationSec: 600, targetFtpPct: 1.01, cadenceTarget: 92, zone: 4 },
          { id: 'ou10', name: 'Cool-down', durationSec: 240, targetFtpPct: 0.48, cadenceTarget: 84, zone: 1 },
        ],
      },
    };
  }

  return {
    readinessVerdict: isFresh ? 'push' : 'steady',
    text: `Basierend auf deinem Jahresfokus (${focusLabel}), deiner aktuellen Phase (${phaseLabel}), Form-Score ${formSummary.formScore}/100 (CTL ${formSummary.ctl} / TSB ${formSummary.tsb}) und Whoop-Recovery (${latestWhoop.recoveryPct} %) empfehle ich heute eine strukturierte **Sweet-Spot-Einheit (3 × 10 min bei 90 % FTP / ${Math.round(
      profile.ftp * 0.9
    )} W)**.`,
    suggestedWorkout: {
      id: `wo-adapt-ss-${Date.now()}`,
      title: 'Gemini Sweet Spot 3 × 10 min',
      subtitle: `Ziel: ${Math.round(profile.ftp * 0.9)} W (90 % FTP) · Effizienter Formaufbau`,
      category: 'Sweet Spot',
      durationMin: 48,
      tss: 62,
      intensityFactor: 0.85,
      scheduledDay: 'Heute',
      intervals: [
        { id: 'gs1', name: 'Warm-up', durationSec: 420, targetFtpPct: 0.56, cadenceTarget: 88, zone: 1 },
        { id: 'gs2', name: 'Sweet Spot 1', durationSec: 600, targetFtpPct: 0.9, cadenceTarget: 90, zone: 4, coachCue: 'Runder Tritt, stabiler Core.' },
        { id: 'gs3', name: 'Pause 1', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 84, zone: 1 },
        { id: 'gs4', name: 'Sweet Spot 2', durationSec: 600, targetFtpPct: 0.9, cadenceTarget: 90, zone: 4 },
        { id: 'gs5', name: 'Pause 2', durationSec: 240, targetFtpPct: 0.54, cadenceTarget: 84, zone: 1 },
        { id: 'gs6', name: 'Sweet Spot 3', durationSec: 600, targetFtpPct: 0.91, cadenceTarget: 92, zone: 4 },
        { id: 'gs7', name: 'Cool-down', durationSec: 180, targetFtpPct: 0.48, cadenceTarget: 84, zone: 1 },
      ],
    },
  };
}
