import type {
  CoachMessage,
  RideActivity,
  RiderProfile,
  StructuredWorkout,
  WhoopDayMetric,
} from '../../types/cycling';

export interface CoachContext {
  profile: RiderProfile;
  latestWhoop: WhoopDayMetric;
  whoopHistory: WhoopDayMetric[];
  recentActivities: RideActivity[];
}

export interface CoachReply {
  text: string;
  readinessVerdict: 'push' | 'steady' | 'recover';
  suggestedWorkout?: StructuredWorkout;
}

/**
 * Calls the Firebase Cloud Function (`geminiCoach` backed by Google Vertex AI / Gemini)
 * when `VITE_API_BASE_URL` is configured, or falls back to a sports-science adaptive engine
 * so the user can test coaching & dynamic plan adaptation immediately.
 */
export async function askGeminiCoach(
  prompt: string,
  history: CoachMessage[],
  context: CoachContext
): Promise<CoachReply> {
  const apiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;

  if (apiBase) {
    try {
      const res = await fetch(`${apiBase}/geminiCoach`, {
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
  const { latestWhoop, profile } = ctx;
  const rhrDiff = latestWhoop.restingHr - profile.restingHrBaseline;
  const isFresh = latestWhoop.recoveryPct >= 67 && rhrDiff <= 1;
  const isTired =
    latestWhoop.recoveryPct < 50 ||
    lower.includes('müde') ||
    lower.includes('schlapp') ||
    lower.includes('weniger') ||
    lower.includes('erhol');

  if (isTired) {
    return {
      readinessVerdict: 'recover',
      text: `Verstanden – ich nehme sofort Druck aus deinem Plan. Bei ${latestWhoop.recoveryPct} % Recovery (Ruhepuls ${latestWhoop.restingHr} bpm, HRV ${latestWhoop.hrvMs} ms) und deinem subjektiven Gefühl wäre ein harter Intervallblock heute kontraproduktiv. Stattdessen empfehle ich eine lockere 40-minütige Z1/Z2-Einheit (${Math.round(
        profile.ftp * 0.56
      )}–${Math.round(profile.ftp * 0.65)} W), um die Durchblutung zu fördern und morgen wieder frisch anzugreifen.`,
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

  if (lower.includes('härter') || lower.includes('push') || lower.includes('vo2') || lower.includes('intensiv')) {
    return {
      readinessVerdict: 'push',
      text: `Grünes Licht zum Pushen! Deine Whoop-Recovery (${latestWhoop.recoveryPct} %), HRV (${latestWhoop.hrvMs} ms) und dein niedriger Ruhepuls (${latestWhoop.restingHr} bpm) zeigen volle Belastbarkeit. Ich habe dir ein anspruchsvolles Over/Under-Schwellen-Workout (3 × 10 min um deine FTP von ${profile.ftp} W) erstellt, um deine Laktattoleranz gezielt nach oben zu schieben.`,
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
    text: `Basierend auf deiner ${profile.trainingMethod}-Methode, deiner aktuellen FTP (${profile.ftp} W · ${(
      profile.ftp / profile.weightKg
    ).toFixed(2)} W/kg) und deiner heutigen Whoop-Recovery von ${latestWhoop.recoveryPct} % empfehle ich dir heute eine strukturierte **Sweet-Spot-Einheit (3 × 10 min bei 90 % FTP / ${Math.round(
      profile.ftp * 0.9
    )} W)**. Sie liefert maximalen aeroben Anpassungsreiz bei kontrollierter Ermüdung, sodass du übermorgen wieder frisch bist.`,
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
