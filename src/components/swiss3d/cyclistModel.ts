import * as THREE from 'three';

export type RiderPosture = 'hoods' | 'aero' | 'climb';

export interface CyclistAnimInput {
  dt: number;
  speedKmh: number;
  cadenceRpm: number;
  powerWatts: number;
  gradePct: number;
  turnRateRadPerSec: number;
}

export interface CyclistRig {
  root: THREE.Group;
  update: (input: CyclistAnimInput) => RiderPosture;
  dispose: () => void;
}

const WHEEL_RADIUS = 0.34;
const CRANK_RADIUS = 0.1725;
const THIGH_LEN = 0.44;
const SHIN_LEN = 0.43;
const UPPER_ARM_LEN = 0.31;
const FOREARM_LEN = 0.29;

const BB_POS = new THREE.Vector3(0, 0.28, -0.07);
const HOOD_L = new THREE.Vector3(0.2, 0.87, 0.54);
const HOOD_R = new THREE.Vector3(-0.2, 0.87, 0.54);
const DROP_L = new THREE.Vector3(0.21, 0.72, 0.5);
const DROP_R = new THREE.Vector3(-0.21, 0.72, 0.5);

/**
 * Helper: positions and orients a Y-aligned limb segment (length = 1) between `a` and `b`.
 */
function alignLimb(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, upHint?: THREE.Vector3): void {
  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 1e-4) return;
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  dir.divideScalar(len);
  _tmpQuat.setFromUnitVectors(_upAxis, dir);
  mesh.quaternion.copy(_tmpQuat);
  mesh.scale.set(1, len, 1);
  if (upHint) {
    // Kept for optional twist extensions
    void upHint;
  }
}

/**
 * Analytical 2-bone IK solver: returns the joint (knee/elbow) position in 3D space.
 * `bendDir` specifies the preferred bending direction (e.g. +Z for knees, -Y/-Z for elbows).
 */
function solveTwoBoneIK(
  root: THREE.Vector3,
  target: THREE.Vector3,
  len1: number,
  len2: number,
  bendDir: THREE.Vector3,
  outJoint: THREE.Vector3
): THREE.Vector3 {
  const toTarget = _ikToTarget.subVectors(target, root);
  const dist = Math.max(0.05, Math.min(len1 + len2 - 0.005, toTarget.length()));
  const dir = _ikDir.copy(toTarget).normalize();

  // Law of cosines for angle at root
  const cosAngle = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  // Orthogonalize bendDir against dir
  const ortho = _ikOrtho
    .copy(bendDir)
    .addScaledVector(dir, -bendDir.dot(dir));
  if (ortho.lengthSq() < 1e-6) {
    ortho.set(0, 0, 1);
  } else {
    ortho.normalize();
  }

  outJoint
    .copy(root)
    .addScaledVector(dir, len1 * cosAngle)
    .addScaledVector(ortho, len1 * sinAngle);
  return outJoint;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _ikToTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikOrtho = new THREE.Vector3();

function createTube(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusTop: number,
  radiusBottom: number,
  material: THREE.Material
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, 1, 10);
  const mesh = new THREE.Mesh(geo, material);
  alignLimb(mesh, a, b);
  return mesh;
}

function createAeroWheel(
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  accentMat: THREE.Material,
  spokeMat: THREE.Material
): THREE.Group {
  const wheel = new THREE.Group();

  // Tire (outer)
  const tire = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.014, 0.015, 10, 32), tireMat);
  tire.rotation.y = Math.PI / 2;
  wheel.add(tire);

  // Deep-section carbon aero rim (50mm)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.042, 0.02, 10, 32), rimMat);
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  // Subtle Signal Orange rim decal arc
  const decal = new THREE.Mesh(
    new THREE.TorusGeometry(WHEEL_RADIUS - 0.042, 0.021, 6, 10, Math.PI * 0.22),
    accentMat
  );
  decal.rotation.y = Math.PI / 2;
  wheel.add(decal);

  const decal2 = decal.clone();
  decal2.rotation.x = Math.PI;
  wheel.add(decal2);

  // Hub
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 10), spokeMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  // Disc brake rotor
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.004, 16), spokeMat);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = 0.032;
  wheel.add(rotor);

  // 8 bladed spokes
  const spokeGeo = new THREE.CylinderGeometry(0.0025, 0.0025, (WHEEL_RADIUS - 0.045) * 2, 4);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(spokeGeo, spokeMat);
    spoke.rotation.x = (i * Math.PI) / 4;
    wheel.add(spoke);
  }

  return wheel;
}

/**
 * Creates an articulated 3D pro road cyclist + carbon aero bike in FormBuilder livery.
 * Local coordinates: +Z = forward, +Y = up, +X = rider's left.
 */
export function createProCyclistRig(): CyclistRig {
  const root = new THREE.Group();

  // Materials — FormBuilder Zwift Broadcast / Alpine Arcade palette
  const matCarbon = new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.35, metalness: 0.45 });
  const matOrange = new THREE.MeshStandardMaterial({
    color: 0xfc6719,
    roughness: 0.28,
    metalness: 0.2,
    emissive: 0x451500,
    emissiveIntensity: 0.35,
  });
  const matCyan = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.3,
    metalness: 0.25,
    emissive: 0x072c40,
    emissiveIntensity: 0.35,
  });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
  const matTire = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.85, metalness: 0.05 });
  const matBib = new THREE.MeshStandardMaterial({ color: 0x12151d, roughness: 0.78, metalness: 0.04 });
  const matJersey = new THREE.MeshStandardMaterial({ color: 0x1c2536, roughness: 0.62, metalness: 0.08 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xd9a07b, roughness: 0.65, metalness: 0.02 });
  const matHelmet = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.22, metalness: 0.15 });
  const matVisor = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.9 });
  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, metalness: 0.05 });
  const matTailLight = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: 0xff1e1e,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const matAeroStreak = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  // Soft ground contact shadow
  const shadowGeo = new THREE.CircleGeometry(0.72, 24);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(0.42, 1.38, 1);
  shadow.position.set(0, 0.015, 0.02);
  root.add(shadow);

  // Bike lean/sway pivot (rolls around road contact line y=0)
  const bikeGroup = new THREE.Group();
  root.add(bikeGroup);

  // Wheels
  const rearWheel = createAeroWheel(matTire, matCarbon, matOrange, matMetal);
  rearWheel.position.set(0, WHEEL_RADIUS, -0.5);
  bikeGroup.add(rearWheel);

  const frontWheel = createAeroWheel(matTire, matCarbon, matOrange, matMetal);
  frontWheel.position.set(0, WHEEL_RADIUS, 0.52);
  bikeGroup.add(frontWheel);

  // Aero carbon frame geometry
  const pSeatCluster = new THREE.Vector3(0, 0.77, -0.22);
  const pHeadTop = new THREE.Vector3(0, 0.81, 0.37);
  const pHeadBot = new THREE.Vector3(0, 0.67, 0.41);
  const pSaddlePost = new THREE.Vector3(0, 0.87, -0.26);

  // Main tubes
  bikeGroup.add(createTube(BB_POS, pSeatCluster, 0.018, 0.02, matCarbon)); // Seat tube
  bikeGroup.add(createTube(BB_POS, pHeadBot, 0.024, 0.026, matCarbon)); // Down tube
  bikeGroup.add(createTube(pSeatCluster, pHeadTop, 0.017, 0.019, matOrange)); // Top tube (FormBuilder Signal Orange!)
  bikeGroup.add(createTube(pHeadBot, pHeadTop, 0.021, 0.021, matCarbon)); // Head tube
  bikeGroup.add(createTube(pSeatCluster, pSaddlePost, 0.013, 0.014, matCarbon)); // Seatpost

  // Chainstays & seatstays (left & right)
  for (const side of [-1, 1]) {
    const rearDrop = new THREE.Vector3(side * 0.055, WHEEL_RADIUS, -0.5);
    const bbSide = new THREE.Vector3(side * 0.032, BB_POS.y, BB_POS.z);
    const stayTop = new THREE.Vector3(side * 0.022, 0.72, -0.2);
    const forkCrown = new THREE.Vector3(side * 0.022, 0.67, 0.41);
    const frontDrop = new THREE.Vector3(side * 0.048, WHEEL_RADIUS, 0.52);

    bikeGroup.add(createTube(bbSide, rearDrop, 0.01, 0.013, matCarbon));
    bikeGroup.add(createTube(stayTop, rearDrop, 0.008, 0.01, matCarbon));
    bikeGroup.add(createTube(forkCrown, frontDrop, 0.012, 0.016, matCarbon));
  }

  // Saddle
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.03, 0.26), matBib);
  saddle.position.set(0, 0.885, -0.26);
  bikeGroup.add(saddle);

  // Rear Garmin-style radar taillight on seatpost
  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.055, 0.018), matTailLight);
  tailLight.position.set(0, 0.81, -0.26);
  bikeGroup.add(tailLight);

  // Bidon (water bottle) on downtube
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.19, 10), matCyan);
  bottle.position.set(0, 0.51, 0.14);
  bottle.rotation.x = 0.74;
  bikeGroup.add(bottle);

  // Stem & Drop Handlebars
  const pStemEnd = new THREE.Vector3(0, 0.855, 0.485);
  bikeGroup.add(createTube(pHeadTop, pStemEnd, 0.014, 0.014, matCarbon));
  bikeGroup.add(
    createTube(
      new THREE.Vector3(-0.2, 0.855, 0.485),
      new THREE.Vector3(0.2, 0.855, 0.485),
      0.013,
      0.013,
      matCarbon
    )
  );
  for (const side of [-1, 1]) {
    const barEnd = new THREE.Vector3(side * 0.2, 0.855, 0.485);
    const hood = new THREE.Vector3(side * 0.2, 0.87, 0.55);
    const dropFront = new THREE.Vector3(side * 0.21, 0.72, 0.54);
    const dropBack = new THREE.Vector3(side * 0.21, 0.715, 0.43);
    bikeGroup.add(createTube(barEnd, hood, 0.012, 0.012, matCarbon));
    bikeGroup.add(createTube(hood, dropFront, 0.011, 0.011, matCarbon));
    bikeGroup.add(createTube(dropFront, dropBack, 0.011, 0.011, matCarbon));
    // Brake lever / hood bump
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.065, 0.03), matBib);
    lever.position.set(side * 0.2, 0.895, 0.56);
    bikeGroup.add(lever);
  }

  // Chainring & rotating crank assembly
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(BB_POS);
  bikeGroup.add(crankGroup);

  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.008, 20), matMetal);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = -0.055;
  crankGroup.add(chainring);

  const crankArmL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.026, CRANK_RADIUS), matCarbon);
  crankArmL.position.set(0.075, 0, CRANK_RADIUS * 0.5);
  crankGroup.add(crankArmL);

  const crankArmR = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.026, CRANK_RADIUS), matCarbon);
  crankArmR.position.set(-0.075, 0, -CRANK_RADIUS * 0.5);
  crankGroup.add(crankArmR);

  // =========================================================================
  // Articulated Rider Body (moves in bikeGroup space so it tilts with bike)
  // =========================================================================
  const riderGroup = new THREE.Group();
  bikeGroup.add(riderGroup);

  // Pelvis / Hips
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), matBib);
  pelvis.scale.set(1.12, 0.82, 0.95);
  riderGroup.add(pelvis);

  // Torso (aligned from pelvis to shoulders)
  const torsoPivot = new THREE.Group();
  riderGroup.add(torsoPivot);

  const torsoMain = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.12, 1, 12), matJersey);
  torsoMain.scale.set(1.15, 1, 0.72);
  torsoPivot.add(torsoMain);

  // FormBuilder Signal Orange back/chest racing band
  const torsoStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.145, 0.24, 12), matOrange);
  torsoStripe.scale.set(1.16, 1, 0.74);
  torsoStripe.position.y = 0.14;
  torsoPivot.add(torsoStripe);

  // Cyan lower jersey accent band
  const torsoCyan = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.132, 0.09, 12), matCyan);
  torsoCyan.scale.set(1.16, 1, 0.74);
  torsoCyan.position.y = -0.04;
  torsoPivot.add(torsoCyan);

  // Head + Aero Helmet + Sunglasses Visor
  const headGroup = new THREE.Group();
  riderGroup.add(headGroup);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), matSkin);
  headGroup.add(skull);

  // Sleek aero road helmet shell
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matHelmet);
  helmet.scale.set(0.95, 0.98, 1.24);
  helmet.position.set(0, 0.018, -0.015);
  headGroup.add(helmet);

  // Orange helmet aero crest
  const helmetStripe = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.025, 0.22), matOrange);
  helmetStripe.position.set(0, 0.12, -0.015);
  headGroup.add(helmetStripe);

  // Wrap-around cycling sunglasses visor
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.042, 12, 1, true, -0.95, 1.9), matVisor);
  visor.position.set(0, 0.01, 0.01);
  headGroup.add(visor);

  // Limbs helper builder
  function buildLegLimb() {
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.072, 1, 10), matBib);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), matSkin);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.05, 1, 10), matSkin);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.041, 0.15, 10), matWhite);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.21), matWhite);
    const shoeAccent = new THREE.Mesh(new THREE.BoxGeometry(0.077, 0.018, 0.12), matOrange);
    shoeAccent.position.set(0, 0.008, 0.02);
    shoe.add(shoeAccent);

    riderGroup.add(thigh, knee, shin, sock, shoe);
    return { thigh, knee, shin, sock, shoe };
  }

  function buildArmLimb() {
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 1, 8), matJersey);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), matSkin);
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 1, 8), matSkin);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), matBib);
    riderGroup.add(upper, elbow, forearm, glove);
    return { upper, elbow, forearm, glove };
  }

  const legL = buildLegLimb();
  const legR = buildLegLimb();
  const armL = buildArmLimb();
  const armR = buildArmLimb();

  // Subtle aero speed airflow streaks (visible when tucked in Aero at high speed)
  const aeroStreaks: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const streak = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.9, 4), matAeroStreak);
    streak.rotation.x = Math.PI / 2;
    const side = i % 2 === 0 ? 1 : -1;
    const tier = i < 2 ? 0 : 1;
    streak.position.set(side * (0.28 + tier * 0.12), 0.95 + tier * 0.16, -0.15 - tier * 0.25);
    bikeGroup.add(streak);
    aeroStreaks.push(streak);
  }

  // Persistent animation state (smoothly damped)
  let crankAngle = 0;
  let wheelAngle = 0;
  let aeroBlend = 0; // 0 = normal, 1 = full aero tuck
  let climbBlend = 0; // 0 = seated, 1 = standing out of saddle
  let smoothLean = 0;

  // Reusable scratch vectors (zero GC per frame)
  const pelvisPos = new THREE.Vector3();
  const shoulderCenter = new THREE.Vector3();
  const hipL = new THREE.Vector3();
  const hipR = new THREE.Vector3();
  const pedalL = new THREE.Vector3();
  const pedalR = new THREE.Vector3();
  const kneeL = new THREE.Vector3();
  const kneeR = new THREE.Vector3();
  const shoulderL = new THREE.Vector3();
  const shoulderR = new THREE.Vector3();
  const handL = new THREE.Vector3();
  const handR = new THREE.Vector3();
  const elbowL = new THREE.Vector3();
  const elbowR = new THREE.Vector3();
  const sockPos = new THREE.Vector3();
  const kneeBendDir = new THREE.Vector3(0, 0.12, 1);
  const elbowBendL = new THREE.Vector3(0.28, -0.82, -0.5);
  const elbowBendR = new THREE.Vector3(-0.28, -0.82, -0.5);

  const update = (input: CyclistAnimInput): RiderPosture => {
    const dt = Math.min(0.1, Math.max(0.001, input.dt));
    const speedMs = Math.max(0, input.speedKmh / 3.6);

    // 1. Rotate wheels strictly matching road speed (v = omega * R)
    wheelAngle += (speedMs / WHEEL_RADIUS) * dt;
    rearWheel.rotation.x = wheelAngle;
    frontWheel.rotation.x = wheelAngle;

    // 2. Rotate cranks strictly matching live cadenceRpm (RPM -> rad/s)
    const effectiveRpm = input.cadenceRpm > 5 ? input.cadenceRpm : 0;
    if (effectiveRpm > 0) {
      crankAngle += ((effectiveRpm * Math.PI * 2) / 60) * dt;
    } else if (speedMs > 1.5) {
      // Coasting: smoothly settle crank horizontal (3 & 9 o'clock)
      const targetCoast = Math.round(crankAngle / Math.PI) * Math.PI;
      crankAngle += (targetCoast - crankAngle) * Math.min(1, dt * 4);
    }
    crankGroup.rotation.x = crankAngle;

    // 3. Decide target posture: AERO when fast, CLIMB out-of-saddle on steep slopes, else HOODS
    const wantAero =
      input.speedKmh >= 36 ||
      (input.gradePct <= -3.5 && input.speedKmh >= 30) ||
      (input.speedKmh >= 33 && input.powerWatts >= 280);
    const wantClimb =
      !wantAero &&
      input.gradePct >= 7.5 &&
      effectiveRpm >= 30 &&
      input.powerWatts >= 135;

    const targetAero = wantAero ? 1 : 0;
    const targetClimb = wantClimb ? 1 : 0;
    const blendRate = Math.min(1, dt * 3.2);
    aeroBlend += (targetAero - aeroBlend) * blendRate;
    climbBlend += (targetClimb - climbBlend) * blendRate;

    // 4. Bike banking into corners + rhythmic out-of-saddle climbing rock
    const cornerLean = Math.max(-0.28, Math.min(0.28, input.turnRateRadPerSec * speedMs * 0.055));
    const climbRock = climbBlend * Math.sin(crankAngle) * 0.115;
    smoothLean += (cornerLean - smoothLean) * Math.min(1, dt * 5);
    bikeGroup.rotation.z = smoothLean + climbRock;

    // 5. Compute pelvis & shoulder anchor coordinates based on posture blend
    // Hoods: pelvis (0, 0.91, -0.26), shoulderCenter (0, 1.32, 0.12)
    // Aero:  pelvis (0, 0.90, -0.20), shoulderCenter (0, 1.08, 0.25) -> flat back, deep tuck!
    // Climb: pelvis (sway, 1.07 + bob, -0.07), shoulderCenter (0, 1.48, 0.23) -> standing!
    const climbBob = climbBlend * Math.abs(Math.sin(crankAngle)) * 0.035;
    const climbHipSway = -climbBlend * Math.sin(crankAngle) * 0.055;

    const py = 0.91 * (1 - climbBlend) + (1.07 + climbBob) * climbBlend - aeroBlend * 0.015;
    const pz = -0.26 * (1 - climbBlend) + -0.07 * climbBlend + aeroBlend * 0.06;
    pelvisPos.set(climbHipSway, py, pz);
    pelvis.position.copy(pelvisPos);

    const sy = 1.32 * (1 - aeroBlend) + 1.08 * aeroBlend + climbBlend * 0.16;
    const sz = 0.12 * (1 - aeroBlend) + 0.25 * aeroBlend + climbBlend * 0.11;
    shoulderCenter.set(climbHipSway * 0.4, sy, sz);

    // Align torso between pelvis and shoulders
    alignLimb(torsoPivot, pelvisPos, shoulderCenter);

    // Head position & pitch (tucked low & forward in Aero, looking down the road)
    headGroup.position.set(
      shoulderCenter.x,
      shoulderCenter.y + 0.155 - aeroBlend * 0.055,
      shoulderCenter.z + 0.085 + aeroBlend * 0.065
    );
    headGroup.rotation.x = 0.18 + aeroBlend * 0.24 - climbBlend * 0.08;

    // 6. Pedal positions & 2-bone IK for both legs (guaranteed connected to crank!)
    // Crank rotation around X: (0, y, z) -> y' = -z*sin(a), z' = z*cos(a)
    // In Three.js rotation.x = +angle maps local +Z to (0, -sin(a), cos(a)).
    // Wait: let's match Three.js right-handed X rotation:
    // y' = y*cos(a) - z*sin(a), z' = y*sin(a) + z*cos(a).
    // For local (0, 0, +R): y' = -R*sin(a), z' = R*cos(a).
    // Note: forward pedaling means top (+Y) moves forward (+Z), so increasing angle moves (0, +R, 0) -> (0, 0, +R):
    // With rotation.x = +angle, (0, +R, 0) goes to (0, R*cos, R*sin) -> forward! YES!
    const pedLy = BB_POS.y - CRANK_RADIUS * Math.sin(crankAngle);
    const pedLz = BB_POS.z + CRANK_RADIUS * Math.cos(crankAngle);
    const pedRy = BB_POS.y + CRANK_RADIUS * Math.sin(crankAngle);
    const pedRz = BB_POS.z - CRANK_RADIUS * Math.cos(crankAngle);

    pedalL.set(0.125, pedLy + 0.035, pedLz);
    pedalR.set(-0.125, pedRy + 0.035, pedRz);

    hipL.set(pelvisPos.x + 0.115, pelvisPos.y - 0.02, pelvisPos.z + 0.02);
    hipR.set(pelvisPos.x - 0.115, pelvisPos.y - 0.02, pelvisPos.z + 0.02);

    solveTwoBoneIK(hipL, pedalL, THIGH_LEN, SHIN_LEN, kneeBendDir, kneeL);
    solveTwoBoneIK(hipR, pedalR, THIGH_LEN, SHIN_LEN, kneeBendDir, kneeR);

    alignLimb(legL.thigh, hipL, kneeL);
    legL.knee.position.copy(kneeL);
    alignLimb(legL.shin, kneeL, pedalL);
    sockPos.lerpVectors(kneeL, pedalL, 0.8);
    legL.sock.position.copy(sockPos);
    legL.sock.quaternion.copy(legL.shin.quaternion);
    legL.shoe.position.set(pedalL.x, pedalL.y - 0.018, pedalL.z + 0.035);
    legL.shoe.rotation.x = 0.14 + Math.cos(crankAngle) * 0.18;

    alignLimb(legR.thigh, hipR, kneeR);
    legR.knee.position.copy(kneeR);
    alignLimb(legR.shin, kneeR, pedalR);
    sockPos.lerpVectors(kneeR, pedalR, 0.8);
    legR.sock.position.copy(sockPos);
    legR.sock.quaternion.copy(legR.shin.quaternion);
    legR.shoe.position.set(pedalR.x, pedalR.y - 0.018, pedalR.z + 0.035);
    legR.shoe.rotation.x = 0.14 - Math.cos(crankAngle) * 0.18;

    // 7. Arms IK: hands blend smoothly from HOODS to DROPS in Aero posture!
    shoulderL.set(shoulderCenter.x + 0.185, shoulderCenter.y - 0.02, shoulderCenter.z);
    shoulderR.set(shoulderCenter.x - 0.185, shoulderCenter.y - 0.02, shoulderCenter.z);
    handL.lerpVectors(HOOD_L, DROP_L, aeroBlend);
    handR.lerpVectors(HOOD_R, DROP_R, aeroBlend);

    // Tuck elbows tighter in Aero!
    elbowBendL.set(0.28 * (1 - aeroBlend * 0.65), -0.82, -0.5);
    elbowBendR.set(-0.28 * (1 - aeroBlend * 0.65), -0.82, -0.5);

    solveTwoBoneIK(shoulderL, handL, UPPER_ARM_LEN, FOREARM_LEN, elbowBendL, elbowL);
    solveTwoBoneIK(shoulderR, handR, UPPER_ARM_LEN, FOREARM_LEN, elbowBendR, elbowR);

    alignLimb(armL.upper, shoulderL, elbowL);
    armL.elbow.position.copy(elbowL);
    alignLimb(armL.forearm, elbowL, handL);
    armL.glove.position.copy(handL);

    alignLimb(armR.upper, shoulderR, elbowR);
    armR.elbow.position.copy(elbowR);
    alignLimb(armR.forearm, elbowR, handR);
    armR.glove.position.copy(handR);

    // 8. Aero wind-streak effect at high speeds (> 38 km/h)
    const windAlpha = aeroBlend > 0.5 && input.speedKmh > 38
      ? Math.min(0.45, ((input.speedKmh - 38) / 22) * 0.45)
      : 0;
    matAeroStreak.opacity = windAlpha;
    if (windAlpha > 0.01) {
      for (let i = 0; i < aeroStreaks.length; i++) {
        aeroStreaks[i].position.z -= speedMs * dt * 0.9;
        if (aeroStreaks[i].position.z < -1.1) {
          aeroStreaks[i].position.z = 0.65 + (i % 2) * 0.25;
        }
      }
    }

    if (aeroBlend > 0.55) return 'aero';
    if (climbBlend > 0.55) return 'climb';
    return 'hoods';
  };

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  };

  return { root, update, dispose };
}
