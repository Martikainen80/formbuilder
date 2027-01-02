import { getGenerativeModel, ResponseModality } from 'firebase/ai';
import { ai, isFirebaseConfigured } from '../firebase/client';
import { evaluateFitnessProfile } from './physiologyEngine';
import type { GamificationSummary } from '../gamification/gamificationEngine';
import type {
  FormSummary,
  RideActivity,
  RiderCardMonthlySnapshot,
  RiderProfile,
  WhoopDayMetric,
} from '../../types/cycling';

export interface RiderCardStatItem {
  code: 'FTP' | 'BRG' | 'SPR' | 'ANA' | 'EFF' | 'REG';
  label: string;
  score: number; // 40..99
  realValue: string;
  detail: string;
}

export interface RiderCardTierVisual {
  tierKey: 'bronze' | 'silver' | 'gold' | 'worldtour' | 'icon';
  tierLabel: string;
  tierAccent: string;
  tierGlow: string;
  tierGradient: string;
}

export interface RiderCardSummary extends RiderCardTierVisual {
  ovr: number;
  positionCode: 'CLM' | 'ALL' | 'PUN' | 'SPR' | 'TT';
  positionLabel: string;
  bmi: number;
  buildLabel: string;
  ftpWkg: number;
  stats: RiderCardStatItem[];
  nextUpgradeHint: string;
}

export function getTierVisuals(tierKey: RiderCardTierVisual['tierKey']): RiderCardTierVisual {
  switch (tierKey) {
    case 'icon':
      return {
        tierKey: 'icon',
        tierLabel: 'WORLDTOUR ICON',
        tierAccent: '#fde047',
        tierGlow: 'rgba(253, 224, 71, 0.42)',
        tierGradient:
          'linear-gradient(155deg, rgba(253, 224, 71, 0.28) 0%, rgba(252, 103, 25, 0.2) 34%, rgba(12, 15, 22, 0.98) 100%)',
      };
    case 'worldtour':
      return {
        tierKey: 'worldtour',
        tierLabel: 'PRO EDITION',
        tierAccent: '#fc6719',
        tierGlow: 'rgba(252, 103, 25, 0.38)',
        tierGradient:
          'linear-gradient(155deg, rgba(252, 103, 25, 0.28) 0%, rgba(17, 22, 32, 0.96) 44%, rgba(10, 12, 18, 0.99) 100%)',
      };
    case 'gold':
      return {
        tierKey: 'gold',
        tierLabel: 'GOLD RACER',
        tierAccent: '#fbbf24',
        tierGlow: 'rgba(251, 191, 36, 0.34)',
        tierGradient:
          'linear-gradient(155deg, rgba(251, 191, 36, 0.26) 0%, rgba(17, 21, 30, 0.96) 44%, rgba(11, 13, 18, 0.99) 100%)',
      };
    case 'silver':
      return {
        tierKey: 'silver',
        tierLabel: 'SILVER AERO',
        tierAccent: '#38bdf8',
        tierGlow: 'rgba(56, 189, 248, 0.32)',
        tierGradient:
          'linear-gradient(155deg, rgba(56, 189, 248, 0.24) 0%, rgba(16, 21, 30, 0.96) 44%, rgba(11, 13, 18, 0.99) 100%)',
      };
    default:
      return {
        tierKey: 'bronze',
        tierLabel: 'ROOKIE CARBON',
        tierAccent: '#cd7f32',
        tierGlow: 'rgba(205, 127, 50, 0.32)',
        tierGradient:
          'linear-gradient(155deg, rgba(205, 127, 50, 0.24) 0%, rgba(16, 19, 25, 0.96) 42%, rgba(11, 13, 18, 0.99) 100%)',
      };
  }
}

function clampRating(val: number): number {
  return Math.max(40, Math.min(99, Math.round(val)));
}

function mapLinear(value: number, low: number, high: number, outMin = 44, outMax = 99): number {
  if (high <= low) return outMin;
  const ratio = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return clampRating(outMin + ratio * (outMax - outMin));
}

function derivePosition(
  riderType: string
): { code: RiderCardSummary['positionCode']; label: string } {
  const lower = riderType.toLowerCase();
  if (lower.includes('kletter') || lower.includes('berg')) return { code: 'CLM', label: 'Bergfahrer' };
  if (lower.includes('sprinter')) return { code: 'SPR', label: 'Sprinter' };
  if (lower.includes('puncheur') || lower.includes('klassiker')) return { code: 'PUN', label: 'Puncheur' };
  if (lower.includes('zeitfahr') || lower.includes('rouleur') || lower.includes('tempo')) {
    return { code: 'TT', label: 'Tempofahrer' };
  }
  return { code: 'ALL', label: 'Allrounder' };
}

function describeBuild(bmi: number): string {
  if (bmi < 20.5) return 'Sehr drahtige Bergfahrer-Statur';
  if (bmi < 22.8) return 'Schlanke, athletische Profi-Statur';
  if (bmi < 25.0) return 'Athletisch-kräftige Allrounder-Statur';
  if (bmi < 27.5) return 'Kräftige Klassiker-/Sprinter-Statur';
  return 'Robuste Power-Statur';
}

export function computeRiderCardStats(params: {
  profile: RiderProfile;
  formSummary: FormSummary;
  whoopHistory: WhoopDayMetric[];
  activities: RideActivity[];
  gamification?: GamificationSummary;
}): RiderCardSummary {
  const { profile, formSummary, whoopHistory, activities, gamification } = params;
  const sex = profile.sex || 'male';
  const sexScale = sex === 'female' ? 0.87 : 1.0;

  const bests = profile.powerBests ?? { s5: 945, m1: 465, m5: 328, ftp: profile.ftp };
  const fitEval = evaluateFitnessProfile(
    profile.weightKg,
    profile.heightCm || 179,
    sex,
    { ...bests, ftp: profile.ftp }
  );

  // Use frozen peak weights if set so old PRs keep honest W/kg
  const s5Wkg = Number((bests.s5 / Math.max(40, bests.s5WeightKg ?? profile.weightKg)).toFixed(2));
  const m1Wkg = Number((bests.m1 / Math.max(40, bests.m1WeightKg ?? profile.weightKg)).toFixed(2));
  const m5Wkg = Number((bests.m5 / Math.max(40, bests.m5WeightKg ?? profile.weightKg)).toFixed(2));
  const ftpWkg = fitEval.ftpWkg;

  const ftpScore = mapLinear(ftpWkg, 1.6 * sexScale, 5.8 * sexScale, 45, 99);
  const climbComposite = ftpWkg * 0.6 + m5Wkg * 0.4;
  const brgScore = mapLinear(climbComposite, 1.9 * sexScale, 6.3 * sexScale, 45, 99);
  const sprScore = mapLinear(s5Wkg, 8.0 * sexScale, 21.5 * sexScale, 45, 99);
  const anaScore = mapLinear(m1Wkg, 4.0 * sexScale, 10.2 * sexScale, 45, 99);

  const efRides = activities
    .filter((a) => a.normalizedPower > 40 && a.avgHr > 60)
    .slice(0, 6);
  const avgEf =
    efRides.length > 0
      ? Number(
          (
            efRides.reduce(
              (s, a) => s + (a.efficiencyFactor ?? a.normalizedPower / Math.max(60, a.avgHr)),
              0
            ) / efRides.length
          ).toFixed(2)
        )
      : null;
  const effScore = avgEf
    ? mapLinear(avgEf, 0.85, 2.05, 48, 99)
    : clampRating(52 + Math.round(formSummary.formScore * 0.3));

  const recent7 = whoopHistory.slice(-7).filter((d) => d.recoveryPct > 0);
  const avgRec =
    recent7.length > 0
      ? Math.round(recent7.reduce((s, d) => s + d.recoveryPct, 0) / recent7.length)
      : null;
  const avgHrv =
    recent7.length > 0
      ? Math.round(recent7.reduce((s, d) => s + d.hrvMs, 0) / recent7.length)
      : null;
  const streakBonus = Math.min(8, (gamification?.weekStreak ?? 0) * 1.5);
  const regRaw =
    avgRec !== null
      ? avgRec * 0.55 + formSummary.formScore * 0.4 + streakBonus
      : formSummary.formScore * 0.85 + streakBonus;
  const regScore = clampRating(Math.max(45, regRaw));

  const ovr = clampRating(
    ftpScore * 0.28 +
      brgScore * 0.22 +
      effScore * 0.18 +
      anaScore * 0.12 +
      sprScore * 0.1 +
      regScore * 0.1
  );

  const pos = derivePosition(fitEval.riderType);

  let tierKey: RiderCardTierVisual['tierKey'] = 'bronze';
  if (ovr >= 88 || fitEval.currentTier.level >= 6) tierKey = 'icon';
  else if (ovr >= 78 || fitEval.currentTier.level >= 5) tierKey = 'worldtour';
  else if (ovr >= 68 || fitEval.currentTier.level >= 4) tierKey = 'gold';
  else if (ovr >= 58 || fitEval.currentTier.level >= 3) tierKey = 'silver';

  const visuals = getTierVisuals(tierKey);

  const stats: RiderCardStatItem[] = [
    {
      code: 'FTP',
      label: 'Schwelle',
      score: ftpScore,
      realValue: `${ftpWkg} W/kg`,
      detail: `${profile.ftp} W @ ${profile.weightKg.toFixed(1)} kg`,
    },
    {
      code: 'BRG',
      label: 'Berg / Klettern',
      score: brgScore,
      realValue: `${m5Wkg} W/kg (5m)`,
      detail: `Kombi aus FTP (${ftpWkg}) & 5-Min (${bests.m5} W)`,
    },
    {
      code: 'EFF',
      label: 'Motor-Effizienz',
      score: effScore,
      realValue: avgEf ? `${avgEf} W/bpm` : `Form ${formSummary.formScore}`,
      detail: avgEf ? `Ø der letzten ${efRides.length} Watt-Fahrten` : 'Nach Watt+Puls-Fahrt exakt berechnet',
    },
    {
      code: 'ANA',
      label: 'Punch (1 Min)',
      score: anaScore,
      realValue: `${m1Wkg} W/kg`,
      detail: `${bests.m1} W 1-Min-Bestwert`,
    },
    {
      code: 'SPR',
      label: 'Sprint (5 Sek)',
      score: sprScore,
      realValue: `${s5Wkg} W/kg`,
      detail: `${bests.s5} W 5-Sek-Peak`,
    },
    {
      code: 'REG',
      label: 'Erholung & Form',
      score: regScore,
      realValue: avgRec !== null ? `Ø ${avgRec} % Rec.` : `Form ${formSummary.formScore}/100`,
      detail:
        avgHrv !== null
          ? `WHOOP 7T: HRV ${avgHrv} ms · Form ${formSummary.formScore}/100`
          : `PMC Form-Score ${formSummary.formScore}/100`,
    },
  ];

  const nextUpgradeHint = fitEval.nextTier
    ? `+${fitEval.wattsNeededForNext} W FTP oder −${fitEval.kgLossNeededForNext} kg für «${fitEval.nextTier.name}»`
    : 'Spitzen-Niveau erreicht — halte deine Effizienz & Erholung hoch!';

  return {
    ...visuals,
    ovr,
    positionCode: pos.code,
    positionLabel: pos.label,
    bmi: fitEval.bmi,
    buildLabel: describeBuild(fitEval.bmi),
    ftpWkg,
    stats,
    nextUpgradeHint,
  };
}

const DE_MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

export function formatMonthShortLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${DE_MONTH_SHORT[m - 1]} ${String(y).slice(2)}`;
}

export function buildMonthlyRiderSnapshot(
  profile: RiderProfile,
  card: RiderCardSummary,
  todayIso: string
): RiderCardMonthlySnapshot {
  const monthKey = todayIso.slice(0, 7);
  const byCode = (code: RiderCardStatItem['code']) =>
    card.stats.find((s) => s.code === code)?.score ?? 50;

  return {
    monthKey,
    monthLabel: formatMonthShortLabel(monthKey),
    savedAtIso: todayIso,
    ovr: card.ovr,
    positionCode: card.positionCode,
    positionLabel: card.positionLabel,
    tierKey: card.tierKey,
    tierLabel: card.tierLabel,
    ftp: profile.ftp,
    weightKg: Number(profile.weightKg.toFixed(1)),
    ftpWkg: card.ftpWkg,
    stats: {
      FTP: byCode('FTP'),
      BRG: byCode('BRG'),
      EFF: byCode('EFF'),
      ANA: byCode('ANA'),
      SPR: byCode('SPR'),
      REG: byCode('REG'),
    },
  };
}

export function upsertMonthlyRiderSnapshot(
  existing: RiderCardMonthlySnapshot[] | undefined,
  snapshot: RiderCardMonthlySnapshot
): RiderCardMonthlySnapshot[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const idx = list.findIndex((item) => item.monthKey === snapshot.monthKey);
  if (idx >= 0) {
    list[idx] = snapshot;
  } else {
    list.push(snapshot);
  }
  list.sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  return list.slice(-36);
}

/**
 * Compresses a base64 image Data URL via canvas so it stays crisp (~80-130 KB) for localStorage persistence.
 */
async function compressDataUrl(dataUrl: string, maxWidth = 540, quality = 0.84): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / Math.max(1, img.width));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Generates a personalized photorealistic Studio pro-cyclist portrait from the athlete's real metrics
 * via Firebase AI Gemini image generation.
 */
export async function generateCustomRiderAvatar(params: {
  profile: RiderProfile;
  summary: RiderCardSummary;
}): Promise<string> {
  if (!isFirebaseConfigured || !ai) {
    throw new Error('Firebase AI ist in dieser Umgebung nicht aktiv.');
  }
  const { profile, summary } = params;
  const genderTerm = profile.sex === 'female' ? 'female European road cyclist' : 'male European road cyclist';
  const buildPrompt =
    summary.bmi < 20.8
      ? 'very lean lightweight pure climber physique, slender arms, sharply defined calves'
      : summary.bmi < 23.2
      ? 'lean athletic pro grand-tour allrounder physique, defined quads and calves'
      : summary.bmi < 25.5
      ? 'strong athletic classics/puncheur cyclist build, muscular thighs and broader shoulders'
      : 'powerful robust rouleur/sprinter cyclist physique, solid shoulders and strong legs';

  const prompt = `Ultra-photorealistic commercial sports studio portrait of a ${genderTerm}, height ${
    profile.heightCm || 179
  } cm, weight ${profile.weightKg.toFixed(1)} kg, ${buildPrompt}. Rider specialization: ${
    summary.positionLabel
  } (${summary.ftpWkg} W/kg). Standing confidently beside a sleek matte-black carbon aero road bike in a dark slate sports photography studio (#0d1117), subtle cool cyan and warm electric-orange rim lighting, Hasselblad 85mm f/2.8 editorial team portrait. Wearing a modern matte-black WorldTour cycling jersey and bib shorts with subtle electric-orange (#fc6719) and ice-blue trim, matte-black aero road helmet, dark mirrored cycling sunglasses, white aero road shoes. Portrait 3:4 framing, natural authentic skin and fabric textures, zero text, zero watermarks, zero logos.`;

  const model = getGenerativeModel(ai, {
    model: 'gemini-2.5-flash-image',
    generationConfig: {
      responseModalities: [ResponseModality.TEXT, ResponseModality.IMAGE],
    },
  });

  const result = await model.generateContent(prompt);
  const parts = result.response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if ('inlineData' in part && part.inlineData?.data) {
      const mime = part.inlineData.mimeType || 'image/jpeg';
      const rawUrl = `data:${mime};base64,${part.inlineData.data}`;
      return compressDataUrl(rawUrl, 540, 0.84);
    }
  }
  throw new Error('Die KI konnte kein Bild zurückgeben — bitte später nochmals versuchen.');
}
