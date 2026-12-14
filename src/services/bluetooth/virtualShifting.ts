/**
 * 24-Speed Sequential Virtual Shifting Model (Zwift Ride / Zwift Cog compatible)
 * Maps gear 1..24 to realistic road cycling gear ratios (34/34 climbing up to 52/11 sprint)
 * and translates (actualGradePct, trainerDifficultyPct, gear) into effective FTMS SIM grade.
 */

export interface VirtualGear {
  gear: number; // 1..24
  label: string; // e.g. "36/28"
  ratio: number; // chainring / cog
}

export const VIRTUAL_GEARS: VirtualGear[] = [
  { gear: 1, label: '34/34', ratio: 1.0 },
  { gear: 2, label: '34/32', ratio: 1.06 },
  { gear: 3, label: '34/30', ratio: 1.13 },
  { gear: 4, label: '34/28', ratio: 1.21 },
  { gear: 5, label: '34/26', ratio: 1.31 },
  { gear: 6, label: '34/24', ratio: 1.42 },
  { gear: 7, label: '34/22', ratio: 1.55 },
  { gear: 8, label: '34/20', ratio: 1.7 },
  { gear: 9, label: '36/20', ratio: 1.8 },
  { gear: 10, label: '36/18', ratio: 2.0 },
  { gear: 11, label: '36/17', ratio: 2.12 },
  { gear: 12, label: '42/19', ratio: 2.21 }, // Neutral baseline gear
  { gear: 13, label: '44/19', ratio: 2.32 },
  { gear: 14, label: '46/19', ratio: 2.42 },
  { gear: 15, label: '48/19', ratio: 2.53 },
  { gear: 16, label: '50/19', ratio: 2.63 },
  { gear: 17, label: '50/17', ratio: 2.94 },
  { gear: 18, label: '50/16', ratio: 3.13 },
  { gear: 19, label: '50/15', ratio: 3.33 },
  { gear: 20, label: '52/15', ratio: 3.47 },
  { gear: 21, label: '52/14', ratio: 3.71 },
  { gear: 22, label: '52/13', ratio: 4.0 },
  { gear: 23, label: '52/12', ratio: 4.33 },
  { gear: 24, label: '52/11', ratio: 4.73 },
];

export const DEFAULT_VIRTUAL_GEAR = 12;

export function getVirtualGear(gearNumber: number): VirtualGear {
  const idx = Math.max(0, Math.min(VIRTUAL_GEARS.length - 1, Math.round(gearNumber) - 1));
  return VIRTUAL_GEARS[idx];
}

/**
 * Computes the effective FTMS simulation grade (%) to send to a single-cog trainer (e.g. KICKR CORE + Zwift Cog).
 * - Scales the real route gradient by trainerDifficultyPct (25%..100%).
 * - Shifts resistance down in easy gears (1..11) and up in harder gears (13..24).
 */
export function computeVirtualShiftEffectiveGrade(
  routeGradePct: number,
  trainerDifficultyPct: number,
  gearNumber: number
): number {
  const scaledGrade = routeGradePct * (trainerDifficultyPct / 100);
  const gear = getVirtualGear(gearNumber);
  const baselineRatio = VIRTUAL_GEARS[DEFAULT_VIRTUAL_GEAR - 1].ratio;
  // Logarithmic resistance offset so each click feels consistent across the 24-gear range
  const gearOffsetGrade = Math.log2(gear.ratio / baselineRatio) * 4.8;
  const effective = scaledGrade + gearOffsetGrade;
  return Number(Math.max(-10, Math.min(20, effective)).toFixed(1));
}
