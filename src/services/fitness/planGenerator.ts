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

/** 5-minute precision options: 0 (Ruhe), then 25, 30, 35 ... 240 min */
export const MINUTE_OPTIONS_5M: number[] = [
  0,
  ...Array.from({ length: (240 - 25) / 5 + 1 }, (_, i) => 25 + i * 5),
];

export function formatMinutesLabel(mins: number): string {
  if (mins <= 0) return 'Ruhe';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}m`;
}

export interface WorkoutScienceBrief {
  principle: string;
  physiologicalBenefit: string;
  whyScheduled: string;
  executionCue: string;
}

/**
 * Returns a concise, modern sports-science explanation (Norwegian / Polarized / Coggan / San Millán)
 * explaining what a workout does physiologically and why it is placed in the plan.
 */
export function getWorkoutScienceBrief(workout: StructuredWorkout): WorkoutScienceBrief {
  const t = workout.title.toLowerCase();

  if (t.includes('ramp-test') || t.includes('ftp')) {
    return {
      principle: 'Leistungsdiagnostik (75 % Peak 1-Min-Protokoll)',
      physiologicalBenefit:
        'Ermittelt deine funktionelle Schwellenleistung (FTP) präzise ohne die hohe Ermüdung eines klassischen 20-Min-All-Out-Tests.',
      whyScheduled:
        'Direkt nach einer Entlastungswoche eingeplant, wenn deine Beine frisch sind — damit alle Trainingszonen der nächsten 4–5 Wochen exakt stimmen.',
      executionCue: 'Gleichmässig bei 90–95 rpm treten und bis zur echten Ausbelastung durchziehen.',
    };
  }

  if (t.includes('rønnestad') || t.includes('30/15')) {
    return {
      principle: 'Norwegische Methode (Bent Rønnestad, Universität Lillehammer)',
      physiologicalBenefit:
        'Maximiert die Zeit über 90 % deiner maximalen Sauerstoffaufnahme (VO2max) und steigert Schlagvolumen des Herzens sowie FTP deutlich stärker als klassische Dauerintervalle.',
      whyScheduled:
        'Hochwertige Schlüssel-Einheit (Key-Session) im 80/20-Konzept: sehr hoher Anpassungsreiz bei kontrollierter muskulärer Ermüdung dank 15s-Float-Pausen.',
      executionCue: 'Die 30s kontrolliert hart (95–100 rpm) fahren, in den 15s-Pausen locker weiterkurbeln statt komplett abzubrechen.',
    };
  }

  if (t.includes('seiler')) {
    return {
      principle: 'Norwegische Polarized-Methode (Prof. Stephen Seiler)',
      physiologicalBenefit:
        'Studien zeigen: 4 × 8 min knapp über der Schwelle (~102 % FTP) liefern das beste Verhältnis aus VO2max-/Schwellen-Zuwachs und Erholungsbedarf.',
      whyScheduled:
        'Zentrale Qualitäts-Einheit deiner Woche — hebt sowohl deine aerobe Decke (VO2max) als auch deine Dauerleistung am Berg.',
      executionCue: 'Nicht zu hart starten! Alle 4 Blöcke gleichmässig durchziehen, Puls darf erst im letzten Block ans Maximum gehen.',
    };
  }

  if (t.includes('hard-start')) {
    return {
      principle: 'Norwegische VO2-Kinetik (Rapid O2 Uptake)',
      physiologicalBenefit:
        'Die ersten 30 Sekunden bei 125 % beschleunigen die Sauerstoffaufnahme sofort, sodass du in den restlichen 3:30 Minuten fast doppelt so lange im echten VO2max-Bereich fährst.',
      whyScheduled:
        'Gezielter Abwechslungsreiz für deine maximale Sauerstoffaufnahme, der dein Herz-Kreislauf-System auf das nächste Niveau hebt.',
      executionCue: '30s sauber beschleunigen, danach sofort auf 104 % FTP einpendeln und tief, rhythmisch atmen.',
    };
  }

  if (t.includes('pyramide')) {
    return {
      principle: 'Variable VO2max-Periodisierung',
      physiologicalBenefit:
        'Trainiert sowohl die schnelle Sauerstoff-Aktivierung (2–3 Min) als auch die mentale & kardiovaskuläre Ausdauer am Limit (4 Min).',
      whyScheduled:
        'Bringt spielerische Abwechslung in deine harte Wochen-Einheit und hält den Kopf mental frisch.',
      executionCue: 'Die kurzen Stufen spritzig fahren, beim 4-Minuten-Gipfel sauber pacen.',
    };
  }

  if (t.includes('norwegische schwelle') || t.includes('sub-threshold')) {
    return {
      principle: 'Norwegische Sub-Threshold-Kontrolle (LT2-Steuerung à la Ingebrigtsen / Bu)',
      physiologicalBenefit:
        'Erhöht deine Laktatschwelle (FTP) und Laktat-Clearance maximal — ohne dass du übersäuerst oder 3 Tage Regeneration brauchst.',
      whyScheduled:
        'Maximales Qualitätsvolumen knapp unter der Schwelle (95 % FTP) mit kurzen 90s-Pausen: ideal, um konstant Woche für Woche draufzupacken.',
      executionCue: 'Strikt diszipliniert bei 95 % bleiben — es soll sich kontrolliert anstrengend anfühlen, nie wie ein All-Out-Sprint.',
    };
  }

  if (t.includes('over-under')) {
    return {
      principle: 'Laktat-Shuttle-Training (Over-Unders)',
      physiologicalBenefit:
        'In den Over-Phasen (103 %) entsteht gezielt Laktat, das dein Körper in den Under-Phasen (92 %) unter voller Belastung wieder als Treibstoff abbauen lernt.',
      whyScheduled:
        'Perfekte Vorbereitung auf steile Rampen, Tempowechsel am Alpenpass und Gruppenfahrten.',
      executionCue: 'Bei den Under-Blöcken nicht komplett rausnehmen — genau unter Druck lernt der Muskel den Laktat-Abbau!',
    };
  }

  if (t.includes('alpenpass-rampe') || t.includes('pass-rampe')) {
    return {
      principle: 'Progressive Belastungs-Steigerung (Negative Split)',
      physiologicalBenefit:
        'Trainiert deine Ermüdungsresistenz (Fatigue Resistance): Auch nach 15–20 Minuten Vorbelastung noch sauber an der Schwelle drücken können.',
      whyScheduled:
        'Simuliert exakt das Pacing eines langen Schweizer Alpenpasses bis zur Passhöhe.',
      executionCue: 'Unten geduldig bei 82 % bleiben, damit du oben bei 100 % sauber durchziehen kannst.',
    };
  }

  if (t.includes('wiegetritt') || t.includes('kraftausdauer')) {
    return {
      principle: 'Spezifische Berg-Kraftausdauer (Low-Cadence Torque)',
      physiologicalBenefit:
        'Rekrutiert gezielt mehr Muskelfasern bei höherem Drehmoment und schult den effizienten Wechsel zwischen Sitzen und Wiegetritt am steilen Anstieg.',
      whyScheduled:
        'Stärkt deine bergspezifische Muskulatur für lange Pässe mit 7–10 % Steigung.',
      executionCue: 'Ruhiger Oberkörper, runder Zug über den Totpunkt, Knie gerade führen (70–76 rpm).',
    };
  }

  if (t.includes('tempo-zu-schwelle')) {
    return {
      principle: 'Progressive Schwellen-Steigerung (82 % → 90 % → 97 % FTP)',
      physiologicalBenefit:
        'Steigert die Belastung stufenweise von Tempo über Sweet Spot bis direkt an die Schwelle (97 %) — schult sauberes Pacing, Laktat-Toleranz und Ermüdungsresistenz.',
      whyScheduled:
        'Hochwertiger Schwellen-Aufbaureiz, der sich kontrolliert aufbaut und dich optimal auf lange, gleichmässige Anstiege vorbereitet.',
      executionCue: 'In den ersten 5 Min (82 %) bewusst zurückhalten, damit du die letzten 5 Min bei 97 % FTP sauber und rund durchziehst.',
    };
  }

  if (t.includes('crisscross')) {
    return {
      principle: 'Sweet Spot Crisscross (88 % FTP + 30s-Spitzen @ 106 %)',
      physiologicalBenefit:
        'Die kurzen 30s-Spitzen erzeugen kleine Laktat-Wellen, die dein Muskel in den 88-%-Phasen unter voller Last wieder verstoffwechselt — ein Turbo für die Laktat-Clearance.',
      whyScheduled:
        'Besonders kurzweilige Schwellen-Einheit: gleicher aerobe Nutzen wie klassischer Sweet Spot, aber mental viel abwechslungsreicher.',
      executionCue: 'Die 30s-Spitzen sauber beschleunigen (96 rpm) und danach sofort wieder flüssig auf 88 % einpendeln.',
    };
  }

  if (workout.category === 'Sweet Spot') {
    return {
      principle: 'Sweet-Spot- & Schwellen-Ökonomie (89–92 % FTP)',
      physiologicalBenefit:
        'Baut in kompakter Zeit enorm viel aerobe Kapazität, Muskel-Ausdauer und Glykogen-Speicher auf — bei moderatem Erschöpfungsgrad.',
      whyScheduled:
        'Zeit-effiziente Schlüssel-Einheit für deinen FTP- und Ausdaueraufbau unter der Woche.',
      executionCue: 'Konstanten Druck bei 88–92 rpm halten, Schultern und Hände locker lassen.',
    };
  }

  if (t.includes('15s sprints')) {
    return {
      principle: 'Polarized Z2 + Neuromuskuläre Aktivierung',
      physiologicalBenefit:
        'Die Z2-Basis vermehrt deine Mitochondrien und den Fettstoffwechsel (San Millán), während die ultrakurzen 15s-Sprints schnelle Muskelfasern wecken — ganz ohne Laktat-Stau.',
      whyScheduled:
        'Teil deiner 80-%-Grundlage: hält deine Beine spritzig und macht Indoor-Z2 spürbar abwechslungsreicher.',
      executionCue: 'Zwischen den Sprints strikt locker im Z2-Puls bleiben; die 15s sauber und rund beschleunigen.',
    };
  }

  if (t.includes('kadenz-drills')) {
    return {
      principle: 'Aerobe Z2 + Neuromuskuläre Tritt-Ökonomie',
      physiologicalBenefit:
        'Verbessert den runden Tritt und senkt den Sauerstoffverbrauch bei gleicher Wattzahl, während dein Herz-Kreislauf-System entspannt im Fettstoffwechsel arbeitet.',
      whyScheduled:
        'Lockerer Ausdauertag im 80/20-Verhältnis: baut Fundament auf, ohne dich für die nächste harte Einheit zu ermüden.',
      executionCue: 'Bei 96 rpm ruhig im Sattel sitzen (kein Hüpfen), bei 80 rpm gleichmässig rund drücken.',
    };
  }

  if (t.includes('wellen')) {
    return {
      principle: 'Moduliertes Z2-Ausdauertraining (Mitochondrien-Fokus)',
      physiologicalBenefit:
        'Sanfte Wellen zwischen 63 % und 73 % FTP halten die Muskelspannung abwechslungsreich und trainieren dein aerobes System sehr effektiv unterhalb von LT1.',
      whyScheduled:
        'Baut dein aerobes Fundament aus, ohne Stresshormone hochzutreiben — optimal zwischen zwei harten Tagen.',
      executionCue: 'Atmung bleibt durchgehend ruhig (Nasenatmung / Gesprächs-Tempo), HF-Guard beachten.',
    };
  }

  if (t.includes('opener') || t.includes('taper')) {
    return {
      principle: 'Wettkampf-Tapering (Frische-Peak)',
      physiologicalBenefit:
        'Baut Rest-Ermüdung ab, füllt Glykogenspeicher voll auf und hält gleichzeitig die neuromuskuläre Spannung über kurze 105-%-Antritte hoch.',
      whyScheduled:
        'In deiner Taper-Woche vor dem Highlight: Volumen runter, Spritzigkeit rauf für maximale Leistung am Event-Tag.',
      executionCue: 'Kurz und knackig antreten, danach wirklich locker rollen — nicht ausbelasten!',
    };
  }

  if (workout.category === 'Recovery') {
    return {
      principle: 'Aktive Regeneration (Z1 Durchblutung)',
      physiologicalBenefit:
        'Fördert die Durchblutung der Muskulatur, beschleunigt den Abbau von Stoffwechselresten und aktiviert den Parasympathikus (HRV steigt).',
      whyScheduled:
        'Gezielte Entlastung, damit dein Körper die harten Reize in echte Leistungssteigerung (Superkompensation) umwandelt.',
      executionCue: 'Wirklich spielend leicht treten (88–94 rpm) — wenn es anstrengend wird, ist es zu hart!',
    };
  }

  return {
    principle: 'Norwegische 80/20 Grundlage (San Millán / Seiler Z2)',
    physiologicalBenefit:
      'Steigert Mitochondrien-Dichte, Fettverbrennung und Kapillarisierung — die unverzichtbare Basis für höhere FTP und mehr Watt pro Herzschlag.',
    whyScheduled:
      '80 % deiner Trainingszeit gehören in diesen aeroben Bereich, damit du bei den harten Key-Sessions wirklich frisch bist.',
    executionCue: 'Ruhiges Grundlagentempo halten, Smart Z2 HF-Guard aktiv lassen.',
  };
}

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
 * Builds a structured, varied workout scaled accurately to `durationMin` (all targets in % FTP,
 * so changing FTP automatically recalculates every Watt target!).
 * Rotates through 16 WorldTour & Norwegian training formats (Seiler, Rønnestad, Sub-Threshold,
 * Over-Unders, Pass-Rampen, Cadence Drills & Z2 Micro-Sprints) while keeping the weekly focus steady.
 */
function buildAdaptiveWorkout(
  id: string,
  day: WeekdayKey,
  slotType: 'key_vo2' | 'key_sweetspot' | 'key_climb' | 'endurance' | 'recovery' | 'taper_opener',
  durationMin: number,
  phase: TrainingPhaseName,
  variantIndex = 0
): StructuredWorkout {
  const totalSec = Math.max(25, durationMin) * 60;
  const wuSec = Math.min(480, Math.round(totalSec * 0.16));
  const cdSec = Math.min(360, Math.round(totalSec * 0.12));
  const mainSec = Math.max(600, totalSec - wuSec - cdSec);

  const intervals: WorkoutInterval[] = [
    {
      id: `${id}-wu`,
      name: 'Warm-up',
      durationSec: wuSec,
      targetFtpPct: 0.58,
      startFtpPct: 0.45,
      endFtpPct: slotType === 'recovery' ? 0.58 : 0.72,
      cadenceTarget: 88,
      zone: 1,
      coachCue: 'Sanft einrollen — die Watt steigen fliessend an, Beine und Kreislauf öffnen.',
    },
  ];

  let title = 'Aerobe Grundlage Z2';
  let subtitle = `${durationMin} min · Fettstoffwechsel & aerobe Basis`;
  let category: StructuredWorkout['category'] = 'Endurance';
  let intensityFactor = 0.69;

  const v = Math.abs(variantIndex) % 4;

  if (slotType === 'recovery') {
    title = v % 2 === 0 ? 'Active Recovery Spin' : 'Lockeres Ausrollen & Kadenz-Flow';
    subtitle = `${durationMin} min · Aktive Regeneration & Durchblutung (Z1)`;
    category = 'Recovery';
    intensityFactor = 0.54;
    intervals.push({
      id: `${id}-rec`,
      name: 'Lockeres Z1 Rollen',
      durationSec: mainSec,
      targetFtpPct: 0.54,
      cadenceTarget: v % 2 === 0 ? 90 : 94,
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
    category = 'VO2 Max';
    intensityFactor = 0.89;

    if (v === 0) {
      // Norwegian Rønnestad 30/15s!
      const sets = durationMin >= 55 ? 3 : 2;
      const repsPerSet = durationMin >= 65 ? 10 : 8;
      title = `Rønnestad 30/15s (${sets} × ${repsPerSet})`;
      subtitle = `${durationMin} min · Norwegische Methode · 30s @ 118 % / 15s @ 55 % FTP`;
      for (let s = 0; s < sets; s++) {
        for (let r = 0; r < repsPerSet; r++) {
          intervals.push({
            id: `${id}-ron-w-${s}-${r}`,
            name: `S${s + 1} · 30s On (${r + 1}/${repsPerSet})`,
            durationSec: 30,
            targetFtpPct: 1.18,
            cadenceTarget: 98,
            zone: 5,
            coachCue: r === 0 ? 'Norwegische Rønnestad-Serie: kontrolliert hart anfahren!' : undefined,
          });
          intervals.push({
            id: `${id}-ron-r-${s}-${r}`,
            name: `15s Float`,
            durationSec: 15,
            targetFtpPct: 0.55,
            cadenceTarget: 88,
            zone: 1,
          });
        }
        if (s < sets - 1) {
          intervals.push({
            id: `${id}-ron-brk-${s}`,
            name: `Serienpause ${s + 1}`,
            durationSec: 210,
            targetFtpPct: 0.52,
            cadenceTarget: 85,
            zone: 1,
            coachCue: 'Tief durchatmen, Beine ausschütteln.',
          });
        }
      }
    } else if (v === 1) {
      // Norwegian Seiler 4 × 8 min @ 102% FTP
      const reps = durationMin >= 60 ? 4 : 3;
      const workSec = durationMin >= 55 ? 480 : 360;
      title = `Seiler ${reps} × ${Math.round(workSec / 60)} min (Norwegisch)`;
      subtitle = `${durationMin} min · Stephen-Seiler-Klassiker · 102 % FTP für maximale VO2-Zeit`;
      category = 'Threshold';
      intensityFactor = 0.88;
      for (let r = 0; r < reps; r++) {
        intervals.push({
          id: `${id}-sei-${r}`,
          name: `Seiler-Block ${r + 1}`,
          durationSec: workSec,
          targetFtpPct: 1.02,
          cadenceTarget: 92,
          zone: 5,
          coachCue: 'Gleichmässig knapp über der Schwelle – nicht überpacen!',
        });
        intervals.push({
          id: `${id}-seir-${r}`,
          name: `Pause ${r + 1}`,
          durationSec: 150,
          targetFtpPct: 0.54,
          cadenceTarget: 85,
          zone: 1,
        });
      }
    } else if (v === 2) {
      // Hard-Start VO2 (Norwegian rapid O2 uptake)
      const reps = durationMin >= 55 ? 4 : 3;
      title = `Hard-Start VO2 (${reps} × 4 min)`;
      subtitle = `${durationMin} min · 30s @ 125 % Start → 3:30 @ 104 % (schneller VO2-Anstieg)`;
      for (let r = 0; r < reps; r++) {
        intervals.push({
          id: `${id}-hs-a-${r}`,
          name: `Hard-Start ${r + 1}`,
          durationSec: 30,
          targetFtpPct: 1.25,
          cadenceTarget: 100,
          zone: 6,
          coachCue: '30 Sekunden explosiv anfahren, dann sofort in den Rhythmus!',
        });
        intervals.push({
          id: `${id}-hs-b-${r}`,
          name: `VO2 Halten ${r + 1}`,
          durationSec: 210,
          targetFtpPct: 1.04,
          cadenceTarget: 94,
          zone: 5,
        });
        intervals.push({
          id: `${id}-hs-r-${r}`,
          name: `Erholung ${r + 1}`,
          durationSec: 180,
          targetFtpPct: 0.52,
          cadenceTarget: 84,
          zone: 1,
        });
      }
    } else {
      // VO2 Pyramid (2 - 3 - 4 - 3 - 2 min)
      const steps = durationMin >= 55 ? [120, 180, 240, 180, 120] : [120, 180, 240, 120];
      title = `VO2-Pyramide (${steps.map((s) => s / 60).join('–')} min)`;
      subtitle = `${durationMin} min · Abwechslungsreiche Pyramide @ 106–112 % FTP`;
      steps.forEach((sec, r) => {
        const pct = sec <= 120 ? 1.12 : sec <= 180 ? 1.09 : 1.06;
        intervals.push({
          id: `${id}-pyr-${r}`,
          name: `Pyramide ${sec / 60} min`,
          durationSec: sec,
          targetFtpPct: pct,
          cadenceTarget: 95,
          zone: 5,
          coachCue: 'Saubere Atmung, runder Tritt bis zum Gipfel.',
        });
        intervals.push({
          id: `${id}-pyrr-${r}`,
          name: 'Erholung',
          durationSec: Math.max(120, Math.round(sec * 0.75)),
          targetFtpPct: 0.52,
          cadenceTarget: 85,
          zone: 1,
        });
      });
    }
  } else if (slotType === 'key_climb') {
    category = 'Sweet Spot';
    intensityFactor = 0.86;

    if (v === 0) {
      // Over-Unders at the climb (Lactate clearance!)
      const sets = durationMin >= 60 ? 3 : 2;
      title = `Berg Over-Unders (${sets} × 9 min)`;
      subtitle = `${durationMin} min · Wechsel 92 % / 103 % FTP · Laktat-Abbau am Pass`;
      category = 'Threshold';
      for (let s = 0; s < sets; s++) {
        for (let r = 0; r < 3; r++) {
          intervals.push({
            id: `${id}-ou-u-${s}-${r}`,
            name: `Under ${s + 1}.${r + 1}`,
            durationSec: 120,
            targetFtpPct: 0.92,
            cadenceTarget: 82,
            zone: 4,
            coachCue: r === 0 ? 'Ruhiger Druck – aktiv Laktat verarbeiten.' : undefined,
          });
          intervals.push({
            id: `${id}-ou-o-${s}-${r}`,
            name: `Over ${s + 1}.${r + 1}`,
            durationSec: 60,
            targetFtpPct: 1.03,
            cadenceTarget: 86,
            zone: 5,
            coachCue: 'Kurze Steilstufe am Pass drüberziehen!',
          });
        }
        intervals.push({
          id: `${id}-ou-r-${s}`,
          name: `Abfahrt / Pause ${s + 1}`,
          durationSec: 180,
          targetFtpPct: 0.54,
          cadenceTarget: 90,
          zone: 1,
        });
      }
    } else if (v === 1) {
      // Progressive Alpine Pass Ramp
      const sets = durationMin >= 60 ? 2 : 1;
      const stepSec = Math.min(300, Math.max(180, Math.floor((mainSec / sets - 240) / 4)));
      title = `Alpenpass-Rampe (${sets} × ${Math.round((stepSec * 4) / 60)} min)`;
      subtitle = `${durationMin} min · Steigend 82 % → 88 % → 94 % → 100 % bis zur Passhöhe`;
      category = 'Threshold';
      const levels = [0.82, 0.88, 0.94, 1.0];
      for (let s = 0; s < sets; s++) {
        levels.forEach((pct, idx) => {
          intervals.push({
            id: `${id}-ramp-${s}-${idx}`,
            name: `Pass-Stufe ${idx + 1} (${Math.round(pct * 100)}%)`,
            durationSec: stepSec,
            targetFtpPct: pct,
            cadenceTarget: 82 - idx * 2,
            zone: idx >= 2 ? 4 : 3,
            coachCue: idx === 3 ? 'Letzte Kehren vor der Passhöhe – sauber durchziehen!' : undefined,
          });
        });
        if (s < sets - 1) {
          intervals.push({
            id: `${id}-rampr-${s}`,
            name: 'Zwischenabfahrt',
            durationSec: 240,
            targetFtpPct: 0.54,
            cadenceTarget: 90,
            zone: 1,
          });
        }
      }
    } else if (v === 2) {
      // Seated / Out-of-the-Saddle Climbing Rhythm
      const sets = durationMin >= 55 ? 3 : 2;
      title = `Berg-Rhythmus: Sitzend / Wiegetritt (${sets} × 8 min)`;
      subtitle = `${durationMin} min · 3 min sitzend (88 %) + 1 min Wiegetritt (102 %)`;
      for (let s = 0; s < sets; s++) {
        for (let r = 0; r < 2; r++) {
          intervals.push({
            id: `${id}-sit-${s}-${r}`,
            name: `Sitzend ${s + 1}.${r + 1}`,
            durationSec: 180,
            targetFtpPct: 0.88,
            cadenceTarget: 76,
            zone: 4,
            coachCue: 'Ruhiger Oberkörper, runder Druck im Sitzen.',
          });
          intervals.push({
            id: `${id}-stand-${s}-${r}`,
            name: `Wiegetritt ${s + 1}.${r + 1}`,
            durationSec: 60,
            targetFtpPct: 1.02,
            cadenceTarget: 68,
            zone: 5,
            coachCue: 'Aus dem Sattel – Gewicht locker über die Pedale!',
          });
        }
        intervals.push({
          id: `${id}-sr-${s}`,
          name: `Pause ${s + 1}`,
          durationSec: 180,
          targetFtpPct: 0.54,
          cadenceTarget: 88,
          zone: 1,
        });
      }
    } else {
      // Classic Low-Cadence Torque Climbing
      const reps = durationMin >= 60 ? 3 : 2;
      const workSec = Math.min(720, Math.max(420, Math.floor((mainSec - reps * 180) / reps)));
      title = `Berg-Kraftausdauer ${reps} × ${Math.round(workSec / 60)} min`;
      subtitle = `${durationMin} min · 90 % FTP bei 72–75 rpm (Drehmoment am Anstieg)`;
      for (let r = 0; r < reps; r++) {
        intervals.push({
          id: `${id}-cl-${r}`,
          name: `Bergblock ${r + 1}`,
          durationSec: workSec,
          targetFtpPct: 0.9,
          cadenceTarget: 74,
          zone: 4,
          coachCue: 'Kraftvoll & rund treten, Knie stabil führen.',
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
    }
  } else if (slotType === 'key_sweetspot') {
    category = 'Sweet Spot';
    intensityFactor = 0.85;

    if (v === 0) {
      // Norwegian Sub-Threshold Control (5 × 6 min @ 95% FTP, short 90s rest!)
      const reps = durationMin >= 60 ? 5 : durationMin >= 48 ? 4 : 3;
      title = `Norwegische Schwelle (${reps} × 6 min)`;
      subtitle = `${durationMin} min · Kontrolliert 95 % FTP · 90s kurze Pause (Ingebrigtsen-Prinzip)`;
      category = 'Threshold';
      intensityFactor = 0.88;
      for (let r = 0; r < reps; r++) {
        intervals.push({
          id: `${id}-nor-${r}`,
          name: `Sub-Threshold ${r + 1}`,
          durationSec: 360,
          targetFtpPct: 0.95,
          cadenceTarget: 90,
          zone: 4,
          coachCue: 'Norwegisches Prinzip: strikt kontrolliert knapp unter LT2 bleiben!',
        });
        intervals.push({
          id: `${id}-norr-${r}`,
          name: `Kurze Pause`,
          durationSec: 90,
          targetFtpPct: 0.55,
          cadenceTarget: 86,
          zone: 1,
        });
      }
    } else if (v === 1) {
      // Crisscross Sweet Spot (88% with 30s 106% bursts)
      const sets = durationMin >= 55 ? 3 : 2;
      title = `Sweet Spot Crisscross (${sets} × 10 min)`;
      subtitle = `${durationMin} min · 88 % FTP mit kurzen 30s-Spitzen (106 %)`;
      for (let s = 0; s < sets; s++) {
        for (let r = 0; r < 4; r++) {
          intervals.push({
            id: `${id}-cc-a-${s}-${r}`,
            name: `Sweet Spot ${s + 1}.${r + 1}`,
            durationSec: 120,
            targetFtpPct: 0.88,
            cadenceTarget: 90,
            zone: 4,
          });
          intervals.push({
            id: `${id}-cc-b-${s}-${r}`,
            name: `Spitze ${s + 1}.${r + 1}`,
            durationSec: 30,
            targetFtpPct: 1.06,
            cadenceTarget: 96,
            zone: 5,
            coachCue: 'Kurz beschleunigen, dann sofort wieder auf Sweet Spot einpendeln!',
          });
        }
        intervals.push({
          id: `${id}-cc-r-${s}`,
          name: `Pause ${s + 1}`,
          durationSec: 180,
          targetFtpPct: 0.54,
          cadenceTarget: 85,
          zone: 1,
        });
      }
    } else if (v === 2) {
      // Tempo-to-Threshold Progression
      const sets = durationMin >= 55 ? 2 : 1;
      title = `Tempo-zu-Schwelle Progression (${sets} × 15 min)`;
      subtitle = `${durationMin} min · 5 min @ 82 % → 5 min @ 90 % → 5 min @ 97 % FTP`;
      category = 'Threshold';
      for (let s = 0; s < sets; s++) {
        [
          { name: 'Tempo 82%', pct: 0.82, z: 3 as const },
          { name: 'Sweet Spot 90%', pct: 0.9, z: 4 as const },
          { name: 'Schwelle 97%', pct: 0.97, z: 4 as const },
        ].forEach((st, idx) => {
          intervals.push({
            id: `${id}-prog-${s}-${idx}`,
            name: `${st.name} (S${s + 1})`,
            durationSec: 300,
            targetFtpPct: st.pct,
            cadenceTarget: 90,
            zone: st.z,
          });
        });
        intervals.push({
          id: `${id}-progr-${s}`,
          name: `Pause ${s + 1}`,
          durationSec: 210,
          targetFtpPct: 0.54,
          cadenceTarget: 85,
          zone: 1,
        });
      }
    } else {
      // Classic Sweet Spot Blocks
      const reps = durationMin >= 55 ? 3 : 2;
      const workSec = Math.min(720, Math.max(420, Math.floor((mainSec - reps * 180) / reps)));
      title = `Sweet Spot ${reps} × ${Math.round(workSec / 60)} min`;
      subtitle = `${durationMin} min · Phase ${phase} · 89–92 % FTP`;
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
    }
  } else {
    // Endurance Z2 — 4 engaging aerobic variations so indoor Z2 is never monotonous!
    category = 'Endurance';
    intensityFactor = 0.68;

    if (durationMin >= 110 && v === 3) {
      title = `Lange Ausdauerfahrt Z2 (${durationMin}m)`;
      subtitle = `${durationMin} min · Konstant 66–70 % FTP (Z2 HF-Guard empfohlen)`;
      intervals.push({
        id: `${id}-z2`,
        name: 'Z2 Grundlagenblock',
        durationSec: mainSec,
        targetFtpPct: 0.68,
        cadenceTarget: 89,
        zone: 2,
        coachCue: 'Lockeres Grundlagentempo — Puls im Karvonen-Z2 halten.',
      });
    } else if (v === 0) {
      // Z2 with Cadence Drills (80 rpm / 96 rpm alternation)
      title = `Grundlage Z2 + Kadenz-Drills (${durationMin}m)`;
      subtitle = `${durationMin} min · Aerobe Z2 mit Wechsel 80 / 96 rpm für runden Tritt`;
      const blocks = Math.max(3, Math.min(8, Math.floor(mainSec / 480)));
      const blkSec = Math.floor(mainSec / blocks);
      for (let b = 0; b < blocks; b++) {
        const highCad = b % 2 === 1;
        intervals.push({
          id: `${id}-cad-${b}`,
          name: highCad ? `Z2 Hohe Kadenz (96 rpm)` : `Z2 Kraft-Kadenz (80 rpm)`,
          durationSec: blkSec,
          targetFtpPct: highCad ? 0.66 : 0.7,
          cadenceTarget: highCad ? 96 : 80,
          zone: 2,
          coachCue: highCad ? 'Leicht & geschmeidig drehen ohne Hüpfen.' : 'Ruhig & rund drücken, Puls locker halten.',
        });
      }
    } else if (v === 1) {
      // Z2 + Neuromuscular 15s Micro-Sprints (every ~10-12 min)
      title = `Grundlage Z2 + 15s Sprints (${durationMin}m)`;
      subtitle = `${durationMin} min · Lockere Z2 mit kurzen 15s-Antritten (weckt schnelle Fasern)`;
      const sprintCount = Math.max(2, Math.min(6, Math.floor(mainSec / 660)));
      const z2Chunk = Math.max(300, Math.floor((mainSec - sprintCount * 15) / (sprintCount + 1)));
      for (let s = 0; s < sprintCount; s++) {
        intervals.push({
          id: `${id}-z2s-${s}`,
          name: `Z2 Grundlage ${s + 1}`,
          durationSec: z2Chunk,
          targetFtpPct: 0.67,
          cadenceTarget: 88,
          zone: 2,
        });
        intervals.push({
          id: `${id}-spr-${s}`,
          name: `15s Antritt ${s + 1}`,
          durationSec: 15,
          targetFtpPct: 1.45,
          cadenceTarget: 105,
          zone: 6,
          coachCue: '15 Sekunden sauber beschleunigen – danach sofort wieder locker Z2!',
        });
      }
      intervals.push({
        id: `${id}-z2s-end`,
        name: 'Z2 Auslaufen',
        durationSec: z2Chunk,
        targetFtpPct: 0.65,
        cadenceTarget: 88,
        zone: 2,
      });
    } else if (v === 2) {
      // Z2 Wave Pyramid (63% -> 68% -> 73% -> 68% -> 63%)
      title = `Grundlage Z2 Wellen-Profil (${durationMin}m)`;
      subtitle = `${durationMin} min · Sanfte aerobe Wellen 63–73 % FTP (kurzweilig & effizient)`;
      const wavePcts = [0.63, 0.68, 0.73, 0.68, 0.64];
      const segSec = Math.floor(mainSec / wavePcts.length);
      wavePcts.forEach((pct, idx) => {
        intervals.push({
          id: `${id}-wave-${idx}`,
          name: `Z2 Welle ${idx + 1} (${Math.round(pct * 100)}%)`,
          durationSec: segSec,
          targetFtpPct: pct,
          cadenceTarget: 88 + (idx % 2) * 3,
          zone: 2,
          coachCue: idx === 2 ? 'Oberes Z2 – Atmung bleibt ruhig, kein Z3-Drift!' : undefined,
        });
      });
    } else {
      title = 'Aerobe Grundlage Z2 (Seiler 80/20)';
      subtitle = `${durationMin} min · Konstant 67 % FTP · Norwegische Polarized-Basis`;
      intervals.push({
        id: `${id}-z2`,
        name: 'Z2 Grundlagenblock',
        durationSec: mainSec,
        targetFtpPct: 0.67,
        cadenceTarget: 89,
        zone: 2,
        coachCue: 'Strikt aerob bleiben — das ist das Geheimnis der 80/20-Methode.',
      });
    }
  }

  // If the requested target duration (durationMin) is longer than the fixed interval blocks + cool-down,
  // fill the extra time cleanly with an aerobic Z2 endurance block before Cool-down!
  const currentWithCdSec = intervals.reduce((s, iv) => s + iv.durationSec, 0) + cdSec;
  const targetTotalSec = Math.max(20, Math.round(durationMin)) * 60;
  const extraZ2Sec = targetTotalSec - currentWithCdSec;
  if (extraZ2Sec >= 180 && slotType !== 'taper_opener') {
    intervals.push({
      id: `${id}-z2-ext`,
      name: slotType === 'recovery' ? 'Lockeres Ausrollen Z1' : 'Aerobe Z2-Verlängerung',
      durationSec: extraZ2Sec,
      targetFtpPct: slotType === 'recovery' ? 0.56 : 0.67,
      cadenceTarget: 88,
      zone: slotType === 'recovery' ? 1 : 2,
      coachCue:
        slotType === 'recovery'
          ? 'Ganz entspannt weiterkurbeln, Beine locker halten.'
          : 'Sauber in Zone 2 weiterfahren — baut nach den Intervallen wertvolles aerobes Volumen auf.',
    });
  }

  intervals.push({
    id: `${id}-cd`,
    name: 'Cool-down',
    durationSec: cdSec,
    targetFtpPct: 0.5,
    startFtpPct: slotType === 'recovery' ? 0.54 : 0.62,
    endFtpPct: 0.4,
    cadenceTarget: 85,
    zone: 1,
    coachCue: 'Sanft ausrollen — die Watt fallen stufenlos ab, Puls runterfahren.',
  });

  const actualDurationSec = intervals.reduce((s, iv) => s + Math.max(0, iv.durationSec), 0);
  const actualDurationMin = Math.max(20, Math.round(actualDurationSec / 60));
  // Compute real Coggan 4th-power weighted Intensity Factor across all actual intervals (including ramps & Z2 extensions)
  let weightedPow4Sum = 0;
  for (const iv of intervals) {
    const sec = Math.max(0, iv.durationSec);
    if (sec <= 0) continue;
    const avgPct =
      iv.startFtpPct !== undefined && iv.endFtpPct !== undefined
        ? (iv.startFtpPct + iv.endFtpPct) / 2
        : iv.targetFtpPct;
    weightedPow4Sum += sec * Math.pow(Math.max(0.3, avgPct), 4);
  }
  const effectiveIf =
    actualDurationSec > 0
      ? Number(Math.pow(weightedPow4Sum / actualDurationSec, 0.25).toFixed(2))
      : intensityFactor;
  const tss = Math.max(12, Math.round((actualDurationMin / 60) * effectiveIf * effectiveIf * 100));
  const syncedSubtitle = subtitle.replace(/^\d+\s*min/, `${actualDurationMin} min`);

  return {
    id,
    title,
    subtitle: syncedSubtitle,
    category,
    durationMin: actualDurationMin,
    tss,
    intensityFactor: effectiveIf,
    scheduledDay: day,
    intervals,
  };
}

function buildScheduledFtpRampTest(id: string, day: WeekdayKey): StructuredWorkout {
  const steps = [0.55, 0.65, 0.75, 0.85, 0.95, 1.05, 1.15, 1.25, 1.35];
  return {
    id,
    title: 'FTP Ramp-Test (Leistungs-Check)',
    subtitle: '38 min · Automatischer FTP-Test nach Entlastungswoche (75 % der besten Minute)',
    category: 'Threshold',
    durationMin: 38,
    tss: 54,
    intensityFactor: 0.88,
    scheduledDay: day,
    rationale:
      'Direkt nach deiner Deload-Woche bist du frisch — optimaler Zeitpunkt, um deine FTP exakt neu zu kalibrieren.',
    intervals: [
      {
        id: `${id}-wu`,
        name: 'Warm-up',
        durationSec: 480,
        targetFtpPct: 0.54,
        cadenceTarget: 90,
        zone: 1,
        coachCue: 'Locker einrollen, Beine wecken.',
      },
      ...steps.map((pct, i) => ({
        id: `${id}-step-${i}`,
        name: `Rampe ${i + 1} (${Math.round(pct * 100)}%)`,
        durationSec: 120,
        targetFtpPct: pct,
        cadenceTarget: 92,
        zone: (pct < 0.76 ? 2 : pct < 0.91 ? 3 : pct < 1.06 ? 4 : pct < 1.21 ? 5 : 6) as 1 | 2 | 3 | 4 | 5 | 6,
        coachCue:
          i === steps.length - 1
            ? 'Bis zur Ausbelastung fahren — FormBuilder berechnet deine neue FTP automatisch!'
            : undefined,
      })),
      {
        id: `${id}-cd`,
        name: 'Cool-down',
        durationSec: 600,
        targetFtpPct: 0.45,
        cadenceTarget: 85,
        zone: 1,
        coachCue: 'Sehr locker ausfahren.',
      },
    ],
  };
}

export interface WeekGoalBrief {
  headline: string;
  physiologicalFocus: string;
  keyContribution: string;
}

/**
 * Returns a concise, modern sports-science Weekly Goal brief for any PlannedWeek
 * (analogous to getWorkoutScienceBrief for individual sessions).
 */
export function getWeekGoalBrief(week: PlannedWeek, seasonPlan: SeasonPlan): WeekGoalBrief {
  if (week.isPause) {
    return {
      headline: 'Bewusste Trainingspause & komplette Regeneration',
      physiologicalFocus:
        'Volle körperliche und mentale Erholung. Muskeln, Sehnen und Hormonsystem regenerieren vollständig — die Folgewoche startet automatisch sanft.',
      keyContribution: 'Kein geplanter Trainingsstress (0 TSS), um danach wieder frisch anzugreifen.',
    };
  }

  if (week.isDeload) {
    return {
      headline: 'Superkompensation & Frische aufbauen (3:1 Deload)',
      physiologicalFocus:
        'Nach 3 harten Aufbauwochen senken wir das Volumen auf ~78 % und lassen harte Intervalle weg. Genau in dieser Entlastung wandelt dein Körper die Reize in echte FTP-Steigerung um.',
      keyContribution: 'Lockere Z2- & Recovery-Einheiten halten den Kreislauf aktiv, ohne Ermüdung aufzubauen.',
    };
  }

  if (week.hasFtpTest) {
    return {
      headline: 'FTP-Kalibrierung & frischer Aufbau-Start',
      physiologicalFocus:
        'Nach der Entlastungswoche bist du frisch: Mit dem FTP Ramp-Test messen wir deinen echten Leistungszuwachs und skalieren alle Watt-Zonen für den nächsten Block neu.',
      keyContribution: 'FTP Ramp-Test als präziser Standort-Check + anschliessend saubere aerobe Grundlage.',
    };
  }

  if (week.phase === 'Taper') {
    return {
      headline: 'Wettkampf-Taper: Maximale Frische am Event-Tag',
      physiologicalFocus:
        'Volumen runter auf ~65 %, dafür kurze, spritzige Opener bei 105 % FTP. So bleibt deine Fitness (CTL) oben, während Ermüdung (ATL) abfällt und dein Form-Score (TSB) peakt.',
      keyContribution: 'Kurze Opener halten die Beine wach, ohne die Glykogenspeicher zu leeren.',
    };
  }

  if (week.label.includes('Wiedereinstieg')) {
    return {
      headline: 'Sanfter Wiedereinstieg nach der Trainingspause',
      physiologicalFocus:
        'Wir bringen Herz-Kreislauf und Muskulatur mit ~78 % Volumen kontrolliert zurück in den Rhythmus — ohne Verletzungs- oder Überlastungsrisiko.',
      keyContribution: 'Aerobe Z2-Basis plus maximal 1 kontrollierter Sweet-Spot-Reiz.',
    };
  }

  const focusHeadline: Record<SeasonFocus, string> = {
    climbing:
      week.phase === 'Base'
        ? 'Aerobes Fundament & Berg-Kraftausdauer'
        : week.phase === 'Peak'
        ? 'Rennspezifische Berg-Schärfe (W/kg Peak)'
        : 'Schwellen-Power & Ermüdungsresistenz am Berg',
    ftp: `FTP-Ausbau (${week.phase}-Block · Norwegische Schwellen- & VO2-Reize)`,
    endurance: `Langdistanz-Ausdauer & Fettstoffwechsel (${week.phase}-Block)`,
    allround: `Polarisierter 80/20 Formaufbau (${week.phase}-Block)`,
  };

  const keyNames = week.workouts
    .filter((w) => w.category === 'VO2 Max' || w.category === 'Threshold' || w.category === 'Sweet Spot')
    .map((w) => `${w.scheduledDay}: ${w.title}`);

  return {
    headline: focusHeadline[seasonPlan.focus],
    physiologicalFocus:
      week.phase === 'Base'
        ? '80 % lockere Z2-Grundlage für Mitochondrien & Fettstoffwechsel, ergänzt durch gezielte Kraftausdauer-/Schwellen-Impulse.'
        : 'Klare norwegische 80/20-Trennung: 1–2 hochwertige Schlüsseleinheiten setzen den Leistungsreiz, alle übrigen Tage bleiben strikt aerob in Z2.',
    keyContribution:
      keyNames.length > 0
        ? `Schlüsseleinheiten dieser Woche: ${keyNames.join(' · ')} (Ziel: ${week.totalTss} TSS).`
        : `Fokus auf konstante aerobe Basis (Ziel: ${week.totalTss} TSS).`,
  };
}

export function toLocalIsoDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getIsoWeekKeyForDate(d: Date): string {
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

const ISO_WEEK_KEY_RE = /^\d{4}-W\d{2}$/;

/**
 * Strips legacy relative numeric week keys ("0", "1", ...) so overrides never bleed into future weeks.
 */
export function sanitizeCalendarWeekOverrides(
  raw: unknown
): Record<string, WeeklyAvailability> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, WeeklyAvailability> = {};
  for (const [k, v] of Object.entries(raw as Record<string, WeeklyAvailability>)) {
    if (ISO_WEEK_KEY_RE.test(k) && v && typeof v === 'object') {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeCalendarPauseWeeks(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && ISO_WEEK_KEY_RE.test(v));
}

/**
 * Generates a full multi-week adaptive schedule from this week up to the A-Highlight
 * (up to 14 weeks), respecting each week's Mo–So availability, season focus, phase,
 * 3:1 deloads, conscious Pause/Vacation weeks, automatic FTP Ramp-Tests & per-workout variant overrides.
 * All workouts and week overrides are strictly anchored to real calendar dates (YYYY-MM-DD / YYYY-Www).
 */
export function generateMultiWeekPlan(
  seasonPlan: SeasonPlan,
  timeline: PeriodizationBlock[],
  defaultAvailability: WeeklyAvailability,
  weekOverrides: Record<string, WeeklyAvailability>,
  rebalanceCurrentWeekEasy = false,
  pauseWeeks: string[] = [],
  workoutVariantOverrides: Record<string, number> = {},
  today = new Date()
): PlannedWeek[] {
  const totalWeeksFromTimeline = timeline.reduce((s, b) => s + b.weeks, 0);
  const weekCount = Math.max(4, Math.min(14, totalWeeksFromTimeline));
  const monday0 = getMondayOfWeek(today);
  const seed = seasonPlan.planSeed ?? 0;
  const pauseSet = new Set(pauseWeeks);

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
  const dayOffsetMap: Record<WeekdayKey, number> = {
    Mo: 0,
    Di: 1,
    Mi: 2,
    Do: 3,
    Fr: 4,
    Sa: 5,
    So: 6,
  };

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

    const weekStart = addDays(monday0, w * 7);
    const weekEnd = addDays(weekStart, 6);
    const isoWeekKey = getIsoWeekKeyForDate(weekStart);
    const prevWeekKey = w > 0 ? getIsoWeekKeyForDate(addDays(monday0, (w - 1) * 7)) : null;

    const isPause = pauseSet.has(isoWeekKey);
    const prevWasPause = prevWeekKey !== null && pauseSet.has(prevWeekKey);
    const isDeload = !isPause && phase !== 'Taper' && phase !== 'Recovery' && w > 0 && w % 4 === 3;
    const avail = weekOverrides[isoWeekKey] ?? defaultAvailability;

    if (isPause) {
      weeks.push({
        weekIndex: w,
        isoWeekKey,
        label: w === 0 ? 'Diese Woche · Pause' : w === 1 ? 'Nächste Woche · Pause' : `Woche ${w + 1} · Pause`,
        dateRange: `${formatShortDe(weekStart)} – ${formatShortDe(weekEnd)}`,
        phase: 'Recovery',
        isDeload: false,
        isPause: true,
        hasFtpTest: false,
        totalMin: 0,
        totalTss: 0,
        availability: avail,
        workouts: [],
      });
      continue;
    }

    const activeDays = WEEKDAYS.filter((d) => (avail[d] ?? 0) >= 25);

    // Schedule an automatic FTP Ramp-Test right after a Deload week (week index 4, 9, ...) when fresh!
    const shouldScheduleFtpTest =
      !isDeload && !prevWasPause && phase !== 'Taper' && phase !== 'Recovery' && w > 0 && w % 5 === 4 && activeDays.length > 0;

    const keySlots = prevWasPause
      ? (['endurance', 'key_sweetspot'] as const)
      : pickKeyTypes(seasonPlan.focus, phase, isDeload);
    let keyAssigned = 0;
    let lastDayWasHard = false;
    let ftpTestAssigned = false;

    const getCoachFavoriteReason = (
      slotType: 'key_vo2' | 'key_sweetspot' | 'key_climb' | 'endurance' | 'recovery' | 'taper_opener',
      workoutTitle: string
    ): string => {
      const t = workoutTitle.toLowerCase();
      if (slotType === 'key_vo2') {
        if (t.includes('rønnestad')) {
          return 'Coach-Wahl #1: Rønnestad 30/15s bringt wissenschaftlich die meiste Zeit im VO2max-Bereich bei kontrollierbarer Ermüdung.';
        }
        if (t.includes('seiler')) {
          return 'Coach-Wahl #1: Seilers 4×8-Protokoll bietet das beste Verhältnis aus Leistungszuwachs und Erholungszeit.';
        }
        return 'Coach-Wahl #1: Optimaler VO2max-Impuls passend zu deiner aktuellen Trainingsphase.';
      }
      if (slotType === 'key_climb') {
        if (t.includes('over-under')) {
          return 'Coach-Wahl #1: Trainiert den Laktat-Abbau unter Last — genau das macht dich am langen Pass entscheidend stärker.';
        }
        if (t.includes('rampe')) {
          return 'Coach-Wahl #1: Perfektes Pacing-Training für lange Anstiege mit starker Ermüdungsresistenz am Gipfel.';
        }
        return 'Coach-Wahl #1: Beste bergspezifische Kraftausdauer für dein aktuelles Wochenziel.';
      }
      if (slotType === 'key_sweetspot') {
        if (t.includes('norwegische')) {
          return 'Coach-Wahl #1: Norwegische Sub-Threshold-Steuerung maximiert dein Schwellenvolumen ohne Risiko für Übertraining.';
        }
        return 'Coach-Wahl #1: Höchste aerobe & Schwellen-Effizienz pro investierter Trainingsminute.';
      }
      if (slotType === 'recovery') {
        return 'Coach-Wahl #1: Aktiviert die Durchblutung sanft, damit deine Beine morgen wieder voll leistungsfähig sind.';
      }
      if (t.includes('kadenz')) {
        return 'Coach-Wahl #1: Baut deine aerobe Z2-Basis auf und verbessert gleichzeitig deine Tritt-Ökonomie (Watt pro Puls).';
      }
      if (t.includes('15s sprints')) {
        return 'Coach-Wahl #1: Verbindet saubere Z2-Grundlage mit kurzen neuromuskulären Reizen — hält die Beine spritzig ohne Laktat.';
      }
      return 'Coach-Wahl #1: Ideal für dein 80/20-Fundament — stärkt Mitochondrien & Fettstoffwechsel für die nächsten Wochen.';
    };

    const blockPos = w % 4; // 0=Aufbau 1, 1=Aufbau 2, 2=Peak-Woche, 3=Deload
    const blockProgressionFactor =
      isDeload || prevWasPause || phase === 'Taper' || phase === 'Recovery'
        ? 1.0
        : blockPos === 0
        ? 0.97
        : blockPos === 2
        ? 1.03
        : 1.0;

    const buildSlotWithOptions = (
      slotId: string,
      day: WeekdayKey,
      scheduledIsoDate: string,
      slotType: 'key_vo2' | 'key_sweetspot' | 'key_climb' | 'endurance' | 'recovery' | 'taper_opener',
      mins: number,
      baseVariant: number,
      selectedOffset: number
    ): StructuredWorkout => {
      const optionCount = slotType === 'taper_opener' ? 1 : slotType === 'recovery' ? 2 : 3;
      const safeSelected = ((selectedOffset % optionCount) + optionCount) % optionCount;
      const rawActive: StructuredWorkout = {
        ...buildAdaptiveWorkout(slotId, day, slotType, mins, phase, baseVariant + safeSelected),
        scheduledIsoDate,
      };
      const isKeySlot = slotType === 'key_vo2' || slotType === 'key_sweetspot' || slotType === 'key_climb';
      const active: StructuredWorkout =
        isKeySlot && blockProgressionFactor !== 1.0
          ? {
              ...rawActive,
              tss: Math.max(20, Math.round(rawActive.tss * blockProgressionFactor * blockProgressionFactor)),
              intervals: rawActive.intervals.map((iv) =>
                iv.zone >= 3
                  ? { ...iv, targetFtpPct: Number((iv.targetFtpPct * blockProgressionFactor).toFixed(3)) }
                  : iv
              ),
            }
          : rawActive;
      if (optionCount <= 1) return active;

      const options = Array.from({ length: optionCount }, (_, optIdx) => {
        const preview =
          optIdx === safeSelected
            ? active
            : buildAdaptiveWorkout(`${slotId}-opt-${optIdx}`, day, slotType, mins, phase, baseVariant + optIdx);
        const sci = getWorkoutScienceBrief(preview);
        const isFav = optIdx === 0;
        return {
          optionIndex: optIdx,
          title: preview.title,
          focusTag: sci.principle,
          durationMin: preview.durationMin,
          tss: preview.tss,
          selected: optIdx === safeSelected,
          isCoachFavorite: isFav,
          favoriteReason: isFav ? getCoachFavoriteReason(slotType, preview.title) : undefined,
        };
      });

      return { ...active, options };
    };

    const workouts: StructuredWorkout[] = activeDays.map((day, idx) => {
      let mins = avail[day];
      if (phase === 'Taper') {
        mins = Math.max(30, Math.round(mins * 0.65));
      } else if (isDeload || prevWasPause) {
        mins = Math.max(30, Math.round(mins * 0.78));
      }

      const dayDate = addDays(weekStart, dayOffsetMap[day]);
      const scheduledIsoDate = toLocalIsoDateString(dayDate);
      // Real calendar date ID prevents past weeks' workouts from ever leaking into new weeks!
      const slotId = `plan-${scheduledIsoDate}`;
      const variantOffset = workoutVariantOverrides[slotId] ?? 0;

      // Auto-place FTP Ramp-Test on the first training day of a post-deload week
      if (shouldScheduleFtpTest && !ftpTestAssigned && idx === 0) {
        ftpTestAssigned = true;
        lastDayWasHard = true;
        return {
          ...buildScheduledFtpRampTest(`${slotId}-ftp`, day),
          scheduledIsoDate,
        };
      }

      // If current week was rebalanced after a spontaneous heavy ride, convert first key session to recovery/Z2
      if (w === 0 && rebalanceCurrentWeekEasy && idx === 0) {
        lastDayWasHard = false;
        return buildSlotWithOptions(slotId, day, scheduledIsoDate, 'recovery', Math.min(45, mins), w + idx + seed, variantOffset);
      }

      // Long weekend rides (>= 105 min) default to Z2 Endurance
      if (mins >= 105) {
        lastDayWasHard = false;
        return buildSlotWithOptions(slotId, day, scheduledIsoDate, 'endurance', mins, w + idx + 1 + seed, variantOffset);
      }

      // Assign up to 2 key sessions per week, avoiding back-to-back hard days
      if (!lastDayWasHard && keyAssigned < keySlots.length) {
        const slot = keySlots[keyAssigned];
        const baseVariant = w + keyAssigned + seed;
        keyAssigned += 1;
        lastDayWasHard = slot === 'key_vo2' || slot === 'key_sweetspot' || slot === 'key_climb';
        return buildSlotWithOptions(slotId, day, scheduledIsoDate, slot, mins, baseVariant, variantOffset);
      }

      lastDayWasHard = false;
      return buildSlotWithOptions(slotId, day, scheduledIsoDate, 'endurance', mins, w + idx + seed, variantOffset);
    });

    const totalMin = workouts.reduce((s, wo) => s + wo.durationMin, 0);
    const totalTss = workouts.reduce((s, wo) => s + wo.tss, 0);

    weeks.push({
      weekIndex: w,
      isoWeekKey,
      label:
        w === 0
          ? 'Diese Woche'
          : w === 1
          ? 'Nächste Woche'
          : w === weekCount - 1 && phase === 'Taper'
          ? `Woche ${w + 1} · Event-Woche`
          : prevWasPause
          ? `Woche ${w + 1} · Wiedereinstieg`
          : `Woche ${w + 1}`,
      dateRange: `${formatShortDe(weekStart)} – ${formatShortDe(weekEnd)}`,
      phase: isDeload ? 'Recovery' : phase,
      isDeload,
      isPause: false,
      hasFtpTest: ftpTestAssigned,
      totalMin,
      totalTss,
      availability: avail,
      workouts,
    });
  }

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
