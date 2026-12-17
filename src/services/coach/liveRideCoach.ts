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
 * Generates an authentic, telemetry-grounded coaching cue for interval start, halftime,
 * final minute, or live cadence/HR/power feedback during a ride.
 */
export function buildIntervalStartCue(
  interval: WorkoutInterval,
  targetWatts: number,
  idx: number,
  total: number
): string {
  const dur = formatMinSec(interval.durationSec);
  const rpmPart = interval.cadenceTarget ? ` bei ${interval.cadenceTarget} RPM` : '';
  if (interval.coachCue) {
    return `Phase ${idx + 1}/${total}: ${interval.name} (${dur} · ${targetWatts} W${rpmPart}). ${interval.coachCue}`;
  }
  if (interval.zone >= 4) {
    return `Jetzt ${interval.name} — ${dur} bei ${targetWatts} Watt${rpmPart}. Finde sauber deinen Rhythmus und bleib locker im Oberkörper.`;
  }
  if (interval.zone === 1) {
    return `Erholungsphase: ${dur} locker bei ${targetWatts} Watt${rpmPart}. Tief durchatmen und Beine ausschütteln.`;
  }
  return `Nächste Phase: ${interval.name} — ${dur} bei ${targetWatts} Watt${rpmPart}. Gleichmässig rund treten.`;
}

export function buildIntervalHalfwayCue(snap: LiveRideCoachSnapshot): string {
  const hrPct = snap.maxHr > 0 && snap.heartRateBpm > 0 ? Math.round((snap.heartRateBpm / snap.maxHr) * 100) : 0;
  const hrNote =
    snap.heartRateBpm > 0
      ? hrPct <= 86
        ? `Dein Puls ist mit ${snap.heartRateBpm} bpm hervorragend unter Kontrolle.`
        : `Dein Puls liegt bei ${snap.heartRateBpm} bpm — ruhig und tief weiteratmen.`
      : '';
  const rpmNote =
    snap.targetCadenceRpm > 0 && snap.cadenceRpm > 0
      ? Math.abs(snap.cadenceRpm - snap.targetCadenceRpm) <= 6
        ? `Perfekte Kadenz bei ${snap.cadenceRpm} RPM!`
        : snap.cadenceRpm < snap.targetCadenceRpm - 8
        ? `Zieh die Trittfrequenz leicht von ${snap.cadenceRpm} Richtung ${snap.targetCadenceRpm} RPM an.`
        : `Saubere ${snap.cadenceRpm} RPM.`
      : '';

  return `Halbzeit in ${snap.intervalName || 'diesem Intervall'}! Du trittst ${snap.powerWatts} Watt. ${hrNote} ${rpmNote}`.trim();
}

export function buildIntervalOneMinLeftCue(snap: LiveRideCoachSnapshot): string {
  const hrPart = snap.heartRateBpm > 0 ? ` bei ${snap.heartRateBpm} bpm` : '';
  if (snap.powerWatts >= snap.targetWatts * 0.96) {
    return `Noch 60 Sekunden! Du triffst deine ${snap.targetWatts} Watt punktgenau${hrPart} — bleib voll drauf!`;
  }
  return `Noch eine Minute in ${snap.intervalName || 'dieser Phase'} — sauber Richtung ${snap.targetWatts} Watt durchziehen!`;
}

export function buildLiveTelemetryCoachingCue(snap: LiveRideCoachSnapshot): string | null {
  if (snap.powerWatts < 40) return null;
  const hrPct = snap.maxHr > 0 && snap.heartRateBpm > 0 ? (snap.heartRateBpm / snap.maxHr) * 100 : 0;

  // 1. High HR awareness
  if (hrPct >= 92 && snap.heartRateBpm > 0) {
    return `Dein Puls steigt auf ${snap.heartRateBpm} bpm — tief ausatmen, Griff lockern und gleichmässig rund treten.`;
  }

  // 2. Cadence coaching during structured ERG work
  if (!snap.isFreeRide && snap.targetCadenceRpm > 0 && snap.cadenceRpm > 30) {
    if (snap.cadenceRpm < snap.targetCadenceRpm - 10) {
      return `Trittfrequenz aktuell bei ${snap.cadenceRpm} RPM — zieh etwas flüssiger Richtung ${snap.targetCadenceRpm} RPM an, das spart Muskelkraft.`;
    }
  }

  // 3. Positive reinforcement grounded in real numbers
  if (!snap.isFreeRide && snap.targetWatts > 0 && Math.abs(snap.powerWatts - snap.targetWatts) <= Math.max(8, snap.targetWatts * 0.05)) {
    const hrTxt = snap.heartRateBpm > 0 ? ` bei ruhigen ${snap.heartRateBpm} bpm` : '';
    return `Stark gefahren! Du hältst exakt ${snap.powerWatts} Watt${hrTxt} — genau so baust du echte Form auf.`;
  }

  if (snap.isFreeRide && snap.currentGradePct >= 6) {
    const wkg = (snap.powerWatts / Math.max(40, snap.weightKg)).toFixed(2);
    return `Sauberer Kletter-Rhythmus am ${snap.currentGradePct.toFixed(1)}-%-Anstieg: ${snap.powerWatts} Watt (${wkg} W/kg)${
      snap.heartRateBpm > 0 ? ` · ${snap.heartRateBpm} bpm` : ''
    }.`;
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
  const prompt = `Du bist ein professioneller, motivierender Schweizer Radsport-Coach im Ohr deines Athleten WÄHREND einer laufenden Indoor-Ausfahrt.
Antworte auf Schweizer Hochdeutsch (immer "ss" statt "ß"), extrem präzise, natürlich und kurz (MAXIMAL 2 bis 3 kurze Sätze, ideal zum Anhören beim Treten!). Beziehe dich immer auf die ECHTEN Live-Werte:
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
      : `Du hast bereits ${snap.distanceKm.toFixed(1)} km und ${snap.elevationGainM} hm geschafft — stark weiterfahren!`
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

  const prompt = `Du bist ein professioneller Schweizer Radsport-Coach. Dein Athlet hat gerade sein strukturiertes Indoor-Training abgeschlossen und rollt im Hintergrund noch locker aus.
Schreibe eine kurze, persönliche und motivierende Abschluss-Einschätzung auf Schweizer Hochdeutsch (immer "ss" statt "ß", maximal 3 Sätze, kein Markdown):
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
  }) sauber ins Ziel gebracht. Roll gerne noch ein paar Minuten locker aus oder speichere direkt deine Einheit!`;
}
