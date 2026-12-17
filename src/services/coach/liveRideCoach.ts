import { getGenerativeModel } from 'firebase/ai';
import { ai, isFirebaseConfigured } from '../firebase/client';
import type { RiderProfile, StructuredWorkout, WorkoutInterval } from '../../types/cycling';

export interface LiveRideCoachSnapshot {
  workoutTitle: string;
  isFreeRide: boolean;
  controlMode: 'erg' | 'sim';
  routeName: string;
  elapsedSec: number;
  remainingWorkoutSec: number;
  powerWatts: number;
  targetWatts: number;
  cadenceRpm: number;
  targetCadenceRpm: number;
  heartRateBpm: number;
  maxHr: number;
  ftp: number;
  weightKg: number;
  distanceKm: number;
  elevationGainM: number;
  currentGradePct: number;
  intervalName?: string;
  intervalIndex?: number;
  totalIntervals?: number;
  intervalRemainingSec?: number;
  intervalDurationSec?: number;
  intervalZone?: number;
}

export interface WorkoutFinishSummaryInput {
  workout: StructuredWorkout;
  profile: RiderProfile;
  routeName: string;
  durationMin: number;
  distanceKm: number;
  elevationM: number;
  avgPower: number;
  normalizedPower: number;
  avgHr: number;
  tss: number;
}

function formatMinSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s} Sekunden`;
  if (s === 0) return m === 1 ? '1 Minute' : `${m} Minuten`;
  return `${m} Min. ${s} Sek.`;
}

/**
 * Generates a charismatic, lightly witty, and fact-grounded coaching cue for interval start,
 * halftime, final minute, or live cadence/HR/power feedback during a ride.
 */
export function buildIntervalStartCue(
  interval: WorkoutInterval,
  targetWatts: number,
  idx: number,
  total: number
): string {
  const dur = formatMinSec(interval.durationSec);
  const rpmPart = interval.cadenceTarget ? ` bei ${interval.cadenceTarget} RPM` : '';
  const isWarmup = idx === 0 && interval.zone <= 2;
  const isCooldown = idx === total - 1 && interval.zone <= 2 && total > 1;

  if (isWarmup) {
    return `Los geht's mit ${interval.name}: ${dur} locker bei ${targetWatts} Watt${rpmPart}. Beine wecken, Kette ölen — der Spass fängt erst an!`;
  }
  if (isCooldown) {
    return `Ausrollen! ${dur} bei ${targetWatts} Watt${rpmPart}. Du hast dir das Grinsen redlich verdient — jetzt Puls runterfahren und Beine lockern.`;
  }
  if (interval.zone >= 5) {
    return `Achtung, Lungen-Test! Phase ${idx + 1} von ${total}: ${interval.name}, ${dur} bei ${targetWatts} Watt${rpmPart}. Die Beine meckern gleich, aber dein Motor liebt diesen Reiz!`;
  }
  if (interval.zone === 4) {
    return `Jetzt gilt's: ${interval.name} — ${dur} an der Schwelle mit ${targetWatts} Watt${rpmPart}. Genau da, wo das Lächeln kleiner wird, aber die Form am schnellsten wächst.`;
  }
  if (interval.zone === 3) {
    return `Sweet-Spot-Zeit! ${interval.name}, ${dur} bei ${targetWatts} Watt${rpmPart}. Zügig, ehrlich und extrem effektiv — Schultern locker und sauber durchziehen.`;
  }
  if (interval.zone === 1) {
    return `Kurz durchatmen: ${dur} Erholung bei ${targetWatts} Watt${rpmPart}. Zeit für einen Schluck aus der Bidon und kurz so tun, als wäre das alles ganz entspannt.`;
  }
  if (interval.coachCue) {
    return `${interval.name} (${dur}, ${targetWatts} Watt${rpmPart}). ${interval.coachCue}`;
  }
  return `Nächster Abschnitt: ${interval.name} — ${dur} bei ${targetWatts} Watt${rpmPart}. Schön rund treten, der Grundlagen-Motor schnurrt!`;
}

export function buildIntervalHalfwayCue(snap: LiveRideCoachSnapshot): string {
  const hrPct = snap.maxHr > 0 && snap.heartRateBpm > 0 ? Math.round((snap.heartRateBpm / snap.maxHr) * 100) : 0;
  const hrNote =
    snap.heartRateBpm > 0
      ? hrPct <= 86
        ? `Dein Puls bleibt mit ${snap.heartRateBpm} bpm erstaunlich cool.`
        : `Puls bei ${snap.heartRateBpm} bpm — ruhig tief ausatmen, du hast das im Griff.`
      : '';
  const rpmNote =
    snap.targetCadenceRpm > 0 && snap.cadenceRpm > 0
      ? Math.abs(snap.cadenceRpm - snap.targetCadenceRpm) <= 6
        ? `Und ${snap.cadenceRpm} RPM wie ein Schweizer Uhrwerk!`
        : snap.cadenceRpm < snap.targetCadenceRpm - 8
        ? `Dreh die Kurbel ruhig etwas flotter von ${snap.cadenceRpm} Richtung ${snap.targetCadenceRpm} RPM.`
        : `Saubere ${snap.cadenceRpm} RPM.`
      : '';

  return `Halbzeit in ${snap.intervalName || 'diesem Block'} — bergab geht's im Kopf ab jetzt! Aktuell ${snap.powerWatts} Watt. ${hrNote} ${rpmNote}`.trim();
}

export function buildIntervalOneMinLeftCue(snap: LiveRideCoachSnapshot): string {
  const hrPart = snap.heartRateBpm > 0 ? ` bei ${snap.heartRateBpm} bpm` : '';
  if (snap.powerWatts >= snap.targetWatts * 0.96) {
    return `Noch 60 Sekunden! Punktlandung auf ${snap.targetWatts} Watt${hrPart} — jetzt nicht nachlassen, der goldene Stern winkt!`;
  }
  return `Letzte Minute in ${snap.intervalName || 'dieser Phase'}! Zieh nochmal sauber Richtung ${snap.targetWatts} Watt — gleich gibt's wieder Luft!`;
}

export function buildLiveTelemetryCoachingCue(snap: LiveRideCoachSnapshot): string | null {
  if (snap.powerWatts < 40) return null;
  const hrPct = snap.maxHr > 0 && snap.heartRateBpm > 0 ? (snap.heartRateBpm / snap.maxHr) * 100 : 0;

  // 1. High HR awareness
  if (hrPct >= 92 && snap.heartRateBpm > 0) {
    return `Der Puls klettert auf ${snap.heartRateBpm} bpm — Lenker nicht erwürgen, Kiefer lockern und tief ausatmen.`;
  }

  // 2. Cadence coaching during structured ERG work
  if (!snap.isFreeRide && snap.targetCadenceRpm > 0 && snap.cadenceRpm > 30) {
    if (snap.cadenceRpm < snap.targetCadenceRpm - 10) {
      return `Mit ${snap.cadenceRpm} RPM drückst du ziemlich dicke Gänge — dreh etwas flüssiger Richtung ${snap.targetCadenceRpm} RPM, deine Knie danken es dir.`;
    }
  }

  // 3. Positive reinforcement grounded in real numbers
  if (!snap.isFreeRide && snap.targetWatts > 0 && Math.abs(snap.powerWatts - snap.targetWatts) <= Math.max(8, snap.targetWatts * 0.05)) {
    const hrTxt = snap.heartRateBpm > 0 ? ` bei ${snap.heartRateBpm} bpm` : '';
    return `Wie am Schnürchen! Exakt ${snap.powerWatts} Watt${hrTxt} — der Trainer könnte ein Metronom nach dir stellen.`;
  }

  if (snap.isFreeRide && snap.currentGradePct >= 6) {
    const wkg = (snap.powerWatts / Math.max(40, snap.weightKg)).toFixed(2);
    return `Schöne Rampe mit ${snap.currentGradePct.toFixed(1)} Prozent! Du kletterst mit ${snap.powerWatts} Watt (${wkg} W/kg)${
      snap.heartRateBpm > 0 ? ` und ${snap.heartRateBpm} bpm` : ''
    } — Bergziegen-Modus läuft.`;
  }

  return null;
}

/**
 * Interactive in-HUD Voice Q&A: answers the rider's spoken question live with real telemetry.
 */
export async function askLiveRideGemini(
  question: string,
  snap: LiveRideCoachSnapshot
): Promise<string> {
  const wkg = (snap.powerWatts / Math.max(40, snap.weightKg)).toFixed(2);
  const prompt = `Du bist ein lockerer, charismatischer Schweizer Radsport-Coach mit feinem Radsport-Humor im Ohr deines Athleten WÄHREND einer laufenden Indoor-Ausfahrt.
Antworte auf Schweizer Hochdeutsch (immer "ss" statt "ß"), natürlich, mit leichtem Augenzwinkern, aber immer 100 % sachlich und kurz (MAXIMAL 2 bis 3 kurze Sätze, ideal zum Anhören beim Treten!). Beziehe dich immer auf die ECHTEN Live-Werte:
- Training: ${snap.isFreeRide ? 'Freies Fahren (SIM)' : `${snap.workoutTitle} (${snap.controlMode.toUpperCase()})`}
- Strecke: ${snap.routeName} (Steigung ${snap.currentGradePct.toFixed(1)} %, Distanz ${snap.distanceKm.toFixed(1)} km, ${snap.elevationGainM} hm)
- Aktuelle Phase: ${snap.intervalName || 'Frei'} (${snap.intervalRemainingSec != null ? `noch ${formatMinSec(snap.intervalRemainingSec)}` : 'offen'})
- Restzeit Workout: ${snap.remainingWorkoutSec > 0 ? formatMinSec(snap.remainingWorkoutSec) : 'Freies Fahren'}
- Live-Leistung: ${snap.powerWatts} W (${wkg} W/kg) | Ziel: ${snap.targetWatts > 0 ? `${snap.targetWatts} W` : 'frei'} | FTP: ${snap.ftp} W
- Live-Kadenz: ${snap.cadenceRpm} RPM | Ziel: ${snap.targetCadenceRpm > 0 ? `${snap.targetCadenceRpm} RPM` : 'frei'}
- Live-Puls: ${snap.heartRateBpm > 0 ? `${snap.heartRateBpm} bpm` : 'nicht verbunden'} (Max-HF: ${snap.maxHr} bpm)

Frage des Athleten: "${question}"`;

  if (isFirebaseConfigured && ai) {
    try {
      const model = getGenerativeModel(ai, { model: 'gemini-3.5-flash-lite' });
      const res = await model.generateContent(prompt);
      const txt = res.response.text().trim();
      if (txt) return txt;
    } catch {
      // Fall through to grounded deterministic reply
    }
  }

  const hrStr = snap.heartRateBpm > 0 ? `${snap.heartRateBpm} bpm` : 'ohne Pulsgurt';
  return `Du liegst aktuell bei ${snap.powerWatts} Watt (${wkg} W/kg), ${snap.cadenceRpm} RPM und ${hrStr}. ${
    snap.remainingWorkoutSec > 0
      ? `Im Workout bleiben noch ${formatMinSec(snap.remainingWorkoutSec)} — bleib sauber im Rhythmus!`
      : `Du hast bereits ${snap.distanceKm.toFixed(1)} km und ${snap.elevationGainM} hm im Kasten — stark weiterfahren!`
  }`;
}

/**
 * Generates a short, encouraging Gemini Coach summary when a structured workout finishes.
 */
export async function generateWorkoutCompleteSummary(
  input: WorkoutFinishSummaryInput
): Promise<string> {
  const wkg = (input.avgPower / Math.max(40, input.profile.weightKg)).toFixed(2);
  const ef = input.avgHr > 0 ? (input.normalizedPower / input.avgHr).toFixed(2) : null;

  const prompt = `Du bist ein lockerer, charismatischer Schweizer Radsport-Coach mit feinem Humor. Dein Athlet hat gerade sein strukturiertes Indoor-Training abgeschlossen und rollt im Hintergrund noch locker aus.
Schreibe eine kurze, persönliche, sachliche und leicht augenzwinkernde Abschluss-Einschätzung auf Schweizer Hochdeutsch (immer "ss" statt "ß", maximal 3 Sätze, kein Markdown):
- Workout: ${input.workout.title} (${input.workout.category})
- Strecke: ${input.routeName}
- Dauer: ${input.durationMin} min | Distanz: ${input.distanceKm.toFixed(1)} km | Höhenmeter: ${input.elevationM} hm
- Leistung: Ø ${input.avgPower} W (${wkg} W/kg) | NP ${input.normalizedPower} W | FTP ${input.profile.ftp} W
- Puls: ${input.avgHr > 0 ? `Ø ${input.avgHr} bpm` : 'kein Pulssensor'} | TSS: ${input.tss}${ef ? ` | Effizienz (EF): ${ef}` : ''}`;

  if (isFirebaseConfigured && ai) {
    try {
      const model = getGenerativeModel(ai, { model: 'gemini-3.5-flash-lite' });
      const res = await model.generateContent(prompt);
      const txt = res.response.text().trim();
      if (txt) return txt;
    } catch {
      // Fallback below
    }
  }

  return `Stark durchgezogen! Du hast «${input.workout.title}» mit Ø ${input.avgPower} W (NP ${input.normalizedPower} W, ${input.tss} TSS${
    input.avgHr > 0 ? `, Ø ${input.avgHr} bpm` : ''
  }) sauber ins Ziel gebracht. Roll gerne noch ein paar Minuten locker aus — die Beine haben sich das verdient!`;
}
