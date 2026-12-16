/**
 * Real-world road cycling physics engine (Martin et al. / Zwift-equivalent model).
 * Solves P_wheel = v * (m*g*sin(theta) + Crr*m*g*cos(theta) + 0.5*rho*CdA*v^2)
 * using monotonic bisection for exact speed (km/h) on flats, Alpine climbs, and descents.
 */

export interface CyclingPhysicsInput {
  powerWatts: number;
  gradePct: number; // e.g. 0 for flat, 8.5 for climb, -5 for descent
  riderWeightKg: number;
  riderHeightCm?: number;
  bikeWeightKg?: number;
  altitudeM?: number; // Optional altitude for air density adjustment on Alpine passes
}

const GRAVITY = 9.80665;
const DRIVETRAIN_EFFICIENCY = 0.97;
const CRR = 0.004; // Modern road tire (e.g. Continental GP5000) on tarmac

/**
 * Estimates frontal drag area CdA (m^2) on the hoods from rider height & weight.
 * Reference: 179 cm / 74 kg rider -> ~0.32 m^2.
 */
export function estimateRiderCdA(weightKg: number, heightCm = 179): number {
  const bsa = 0.007184 * Math.pow(Math.max(40, weightKg), 0.425) * Math.pow(Math.max(140, heightCm), 0.725);
  // Typical road cycling hoods position CdA scales closely with body surface area
  return Math.max(0.24, Math.min(0.44, Number((bsa * 0.168).toFixed(3))));
}

/**
 * Computes realistic road speed in km/h from live pedal power, road grade, rider body metrics & altitude.
 */
export function calculateRealisticSpeedKmh(input: CyclingPhysicsInput): number {
  const power = Math.max(0, input.powerWatts);
  const grade = Math.max(-15, Math.min(22, input.gradePct)) / 100;

  // On flat or uphill, zero pedaling means stopped
  if (power < 5 && grade >= -0.01) {
    return 0;
  }

  const totalMassKg = Math.max(45, input.riderWeightKg) + (input.bikeWeightKg ?? 8.0);
  const cda = estimateRiderCdA(input.riderWeightKg, input.riderHeightCm);
  const altM = Math.max(0, input.altitudeM ?? 500);
  // Barometric air density drop with altitude (important on Gotthard/Furka/Susten!)
  const rho = 1.225 * Math.exp(-altM / 8500);

  const theta = Math.atan(grade);
  const fGravity = totalMassKg * GRAVITY * Math.sin(theta);
  const fRolling = CRR * totalMassKg * GRAVITY * Math.cos(theta);
  const fStatic = fGravity + fRolling; // N (can be negative on descents)
  const kAero = 0.5 * rho * cda; // N / (m/s)^2
  const pWheel = power * DRIVETRAIN_EFFICIENCY;

  // Required wheel power at velocity v (m/s): v * (fStatic + kAero * v^2)
  // On descents where fStatic < 0, free-coasting terminal velocity is sqrt(-fStatic / kAero).
  let low = fStatic < 0 ? Math.sqrt(-fStatic / kAero) : 0;
  let high = 22.0; // ~79.2 km/h upper bound

  if (low >= high) {
    return 72.0;
  }

  for (let i = 0; i < 26; i++) {
    const mid = (low + high) * 0.5;
    const reqPower = mid * (fStatic + kAero * mid * mid);
    if (reqPower < pWheel) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const speedKmh = ((low + high) * 0.5) * 3.6;
  return Number(Math.max(0, Math.min(72, speedKmh)).toFixed(1));
}
