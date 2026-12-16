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
      targetFtpPct: 0.56,
      cadenceTarget: 88,
      zone: 1,
      coachCue: 'Ruhig einrollen, Beine öffnen.',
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

  intervals.push({
    id: `${id}-cd`,
    name: 'Cool-down',
    durationSec: cdSec,
    targetFtpPct: 0.48,
    cadenceTarget: 85,
    zone: 1,
  });

  const actualDurationMin = Math.max(
    20,
    Math.round(intervals.reduce((s, iv) => s + iv.durationSec, 0) / 60)
  );
  const tss = Math.max(12, Math.round((actualDurationMin / 60) * intensityFactor * intensityFactor * 100));

  return {
    id,
    title,
    subtitle,
    category,
    durationMin: actualDurationMin,
    tss,
    intensityFactor,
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

/**
 * Generates a full multi-week adaptive schedule from this week up to the A-Highlight
 * (up to 14 weeks), respecting each week's Mo–So availability, season focus, phase,
 * 3:1 deloads, conscious Pause/Vacation weeks, automatic FTP Ramp-Tests & planSeed rotation.
 */
export function generateMultiWeekPlan(
  seasonPlan: SeasonPlan,
  timeline: PeriodizationBlock[],
  defaultAvailability: WeeklyAvailability,
  weekOverrides: Record<number, WeeklyAvailability>,
  rebalanceCurrentWeekEasy = false,
  pauseWeeks: number[] = [],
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

    const isPause = pauseSet.has(w);
    const prevWasPause = w > 0 && pauseSet.has(w - 1);
    const isDeload = !isPause && phase !== 'Taper' && phase !== 'Recovery' && w > 0 && w % 4 === 3;
    const avail = weekOverrides[w] ?? defaultAvailability;

    const weekStart = addDays(monday0, w * 7);
    const weekEnd = addDays(weekStart, 6);

    if (isPause) {
      weeks.push({
        weekIndex: w,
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

    const workouts: StructuredWorkout[] = activeDays.map((day, idx) => {
      let mins = avail[day];
      if (phase === 'Taper') {
        mins = Math.max(30, Math.round(mins * 0.65));
      } else if (isDeload || prevWasPause) {
        mins = Math.max(30, Math.round(mins * 0.78));
      }

      // Auto-place FTP Ramp-Test on the first training day of a post-deload week
      if (shouldScheduleFtpTest && !ftpTestAssigned && idx === 0) {
        ftpTestAssigned = true;
        lastDayWasHard = true;
        return buildScheduledFtpRampTest(`w${w}-${day}-ftp`, day);
      }

      // If current week was rebalanced after a spontaneous heavy ride, convert first key session to recovery/Z2
      if (w === 0 && rebalanceCurrentWeekEasy && idx === 0) {
        lastDayWasHard = false;
        return buildAdaptiveWorkout(`w${w}-${day}`, day, 'recovery', Math.min(45, mins), phase, w + idx + seed);
      }

      // Long weekend rides (>= 105 min) default to Z2 Endurance
      if (mins >= 105) {
        lastDayWasHard = false;
        return buildAdaptiveWorkout(`w${w}-${day}`, day, 'endurance', mins, phase, w + idx + 1 + seed);
      }

      // Assign up to 2 key sessions per week, avoiding back-to-back hard days
      if (!lastDayWasHard && keyAssigned < keySlots.length) {
        const slot = keySlots[keyAssigned];
        const variant = w + keyAssigned + seed;
        keyAssigned += 1;
        lastDayWasHard = slot === 'key_vo2' || slot === 'key_sweetspot' || slot === 'key_climb';
        return buildAdaptiveWorkout(`w${w}-${day}`, day, slot, mins, phase, variant);
      }

      lastDayWasHard = false;
      return buildAdaptiveWorkout(`w${w}-${day}`, day, 'endurance', mins, phase, w + idx + seed);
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
