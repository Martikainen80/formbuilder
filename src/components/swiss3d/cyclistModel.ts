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
const THIGH_LEN = 0.445;
const SHIN_LEN = 0.43;
const UPPER_ARM_LEN = 0.305;
const FOREARM_LEN = 0.295;

const BB_POS = new THREE.Vector3(0, 0.28, -0.07);
const HOOD_L = new THREE.Vector3(0.195, 0.875, 0.54);
const HOOD_R = new THREE.Vector3(-0.195, 0.875, 0.54);
const DROP_L = new THREE.Vector3(0.205, 0.72, 0.5);
const DROP_R = new THREE.Vector3(-0.205, 0.72, 0.5);

const _upAxis = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _ikToTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikOrtho = new THREE.Vector3();

/**
 * Aligns a unit-height (y in [0..1] centered at 0) sculpted mesh between points `a` and `b`.
 */
function alignSegment(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  const dir = _tmpDir.subVectors(b, a);
  const len = dir.length();
  if (len < 1e-4) return;
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  dir.divideScalar(len);
  _tmpQuat.setFromUnitVectors(_upAxis, dir);
  mesh.quaternion.copy(_tmpQuat);
  mesh.scale.set(1, len, 1);
}

/**
 * Analytical 2-bone Inverse Kinematics solver for natural knee & elbow bending.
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
  const dist = Math.max(0.05, Math.min(len1 + len2 - 0.004, toTarget.length()));
  const dir = _ikDir.copy(toTarget).normalize();

  const cosAngle = Math.max(
    -1,
    Math.min(1, (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  const ortho = _ikOrtho.copy(bendDir).addScaledVector(dir, -bendDir.dot(dir));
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

/**
 * Creates a soft blurred radial ground shadow texture so the bike sits grounded on asphalt.
 */
function createSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.34)');
  g.addColorStop(0.8, 'rgba(0, 0, 0, 0.08)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-res procedural WorldTour Pro cycling jersey texture (FormBuilder Carbon + Signal Orange + Swiss Cross).
 */
function createProJerseyTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Base midnight technical carbon Lycra gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 1024);
  bg.addColorStop(0, '#182030');
  bg.addColorStop(0.55, '#121824');
  bg.addColorStop(1, '#0d111a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle woven Lycra micro-grid texture
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let y = 0; y < 1024; y += 6) {
    ctx.fillRect(0, y, 1024, 1);
  }

  // Sleek Signal-Orange & Cyan pro chest/back aero bands (wrap cleanly around Lathe UV)
  ctx.fillStyle = '#fc6719';
  ctx.fillRect(0, 320, 1024, 128);

  ctx.fillStyle = '#ff8a47';
  ctx.fillRect(0, 320, 1024, 14);

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 456, 1024, 26);

  // Subtle diagonal dark speed chevron accent
  ctx.fillStyle = 'rgba(10, 14, 22, 0.25)';
  for (let x = -200; x < 1200; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, 320);
    ctx.lineTo(x + 36, 320);
    ctx.lineTo(x - 24, 448);
    ctx.lineTo(x - 60, 448);
    ctx.closePath();
    ctx.fill();
  }

  // Swiss Cross & "FORMBUILDER" pro back branding (centered on back & chest UV angles)
  for (const cx of [256, 768]) {
    // Crisp Swiss cross badge near upper back / chest
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - 26, 145, 52, 52);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 6, 155, 12, 32);
    ctx.fillRect(cx - 16, 165, 32, 12);

    ctx.font = 'italic 800 44px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('FORMBUILDER', cx, 274);

    ctx.font = '700 22px JetBrains Mono, monospace';
    ctx.fillStyle = '#0f172a';
    ctx.fillText('ALPINE PRO TEAM', cx, 396);
  }

  // Subtle vertical spine/side seam stitching lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 3;
  for (const sx of [64, 448, 576, 960]) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 1024);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds an anatomical sculpted limb mesh via LatheGeometry centered on y in [-0.5, +0.5].
 * `profile` is an array of [normalizedY (0=bottom..1=top), radius] pairs.
 */
function createSculptedLathe(
  profile: Array<[number, number]>,
  radialSegments = 18,
  scaleX = 1,
  scaleZ = 1
): THREE.BufferGeometry {
  const pts = profile.map(([t, r]) => new THREE.Vector2(Math.max(0.001, r), t - 0.5));
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  if (scaleX !== 1 || scaleZ !== 1) {
    geo.scale(scaleX, 1, scaleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted carbon aero frame tube with ovalized airfoil cross-section (sleek & narrow laterally).
 */
function createAeroTube(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusX: number,
  radiusZ: number,
  material: THREE.Material
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 14);
  geo.scale(radiusX, 1, radiusZ);
  const mesh = new THREE.Mesh(geo, material);
  alignSegment(mesh, a, b);
  return mesh;
}

/**
 * Sculpted pro aero cycling shoe (curved toe box, heel cup, carbon sole, dual BOA dials).
 */
function createProCyclingShoe(
  upperMat: THREE.Material,
  soleMat: THREE.Material,
  accentMat: THREE.Material,
  boaMat: THREE.Material,
  sideSign: 1 | -1
): THREE.Group {
  const shoe = new THREE.Group();

  // Side silhouette extruded cleanly along X
  const shape = new THREE.Shape();
  shape.moveTo(-0.085, 0);
  shape.lineTo(0.115, 0);
  shape.quadraticCurveTo(0.138, 0.008, 0.132, 0.024); // aerodynamic toe tip
  shape.quadraticCurveTo(0.085, 0.048, 0.015, 0.068); // instep tongue
  shape.quadraticCurveTo(-0.035, 0.072, -0.078, 0.062); // ankle collar
  shape.quadraticCurveTo(-0.095, 0.036, -0.085, 0); // heel cup

  const upperGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.064,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.012,
    bevelThickness: 0.012,
  });
  upperGeo.translate(0, 0, -0.032);
  upperGeo.rotateY(-Math.PI / 2); // Align shoe length with +Z forward
  const upper = new THREE.Mesh(upperGeo, upperMat);
  upper.position.y = -0.028;
  shoe.add(upper);

  // Stiff thin carbon outsole
  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.01, 0.215), soleMat);
  sole.position.set(0, -0.032, 0.02);
  shoe.add(sole);

  // Signal-Orange heel accent strip
  const heelTrim = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.016, 0.055), accentMat);
  heelTrim.position.set(0, 0.005, -0.055);
  shoe.add(heelTrim);

  // Dual metallic BOA dials on outer side of shoe
  for (const [yOff, zOff] of [
    [0.026, -0.008],
    [0.016, 0.026],
  ]) {
    const boa = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 12), boaMat);
    boa.rotation.z = Math.PI / 2;
    boa.position.set(sideSign * 0.044, yOff, zOff);
    shoe.add(boa);
  }

  return shoe;
}

/**
 * Sculpted deep-section carbon road wheel with Continental GP5000 tanwall tires,
 * bladed spokes, hub & centerlock disc rotor.
 */
function createModernAeroWheel(
  treadMat: THREE.Material,
  tanwallMat: THREE.Material,
  rimMat: THREE.Material,
  accentMat: THREE.Material,
  metalMat: THREE.Material,
  isRear: boolean
): THREE.Group {
  const wheel = new THREE.Group();

  // Matte black rubber tire tread
  const tire = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.013, 0.0135, 14, 44), treadMat);
  tire.rotation.y = Math.PI / 2;
  wheel.add(tire);

  // Classic pro tanwall sidewall rings (subtle warm amber-tan edge)
  const tanwall = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.021, 0.012, 10, 44), tanwallMat);
  tanwall.rotation.y = Math.PI / 2;
  wheel.add(tanwall);

  // Deep 55mm sculpted carbon aero rim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_RADIUS - 0.048, 0.022, 12, 44), rimMat);
  rim.rotation.y = Math.PI / 2;
  rim.scale.set(0.55, 1, 1);
  wheel.add(rim);

  // Clean subtle white/orange aero rim decals (3 arcs)
  for (let i = 0; i < 3; i++) {
    const decal = new THREE.Mesh(
      new THREE.TorusGeometry(WHEEL_RADIUS - 0.048, 0.023, 6, 12, Math.PI * 0.16),
      accentMat
    );
    decal.rotation.y = Math.PI / 2;
    decal.rotation.x = (i * Math.PI * 2) / 3;
    decal.scale.set(0.57, 1, 1);
    wheel.add(decal);
  }

  // CNC-machined hub shell
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 14), metalMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  // Centerlock disc brake rotor (left side = +X)
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.004, 24), metalMat);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = 0.036;
  wheel.add(rotor);

  // Rear 12-speed cassette stack (right side = -X)
  if (isRear) {
    for (let c = 0; c < 5; c++) {
      const r = 0.056 - c * 0.007;
      const cog = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.0045, 18), metalMat);
      cog.rotation.z = Math.PI / 2;
      cog.position.x = -0.024 - c * 0.0055;
      wheel.add(cog);
    }
  }

  // 16 fine bladed aero spokes
  const spokeGeo = new THREE.CylinderGeometry(0.0018, 0.0018, (WHEEL_RADIUS - 0.048) * 2, 4);
  for (let i = 0; i < 8; i++) {
    const spoke = new THREE.Mesh(spokeGeo, metalMat);
    spoke.rotation.x = (i * Math.PI) / 8;
    wheel.add(spoke);
  }

  return wheel;
}

/**
 * Creates a modern, sculpted PBR pro road cyclist + aero carbon bike in FormBuilder livery.
 * Local coordinates: +Z = forward, +Y = up, +X = rider's left.
 */
export function createProCyclistRig(): CyclistRig {
  const root = new THREE.Group();

  const jerseyTex = createProJerseyTexture();
  const shadowTex = createSoftShadowTexture();

  // Modern PBR Physical Materials (react crisply to Alpine Sky IBL environment!)
  const matCarbon = new THREE.MeshPhysicalMaterial({
    color: 0x151922,
    roughness: 0.24,
    metalness: 0.35,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  });
  const matOrangePaint = new THREE.MeshPhysicalMaterial({
    color: 0xfc6719,
    roughness: 0.2,
    metalness: 0.22,
    clearcoat: 0.92,
    clearcoatRoughness: 0.12,
    emissive: 0x3b1100,
    emissiveIntensity: 0.22,
  });
  const matCyanAccent = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.22,
    metalness: 0.25,
    clearcoat: 0.8,
    emissive: 0x06293d,
    emissiveIntensity: 0.3,
  });
  const matMetal = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.9,
  });
  const matTire = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.88, metalness: 0.04 });
  const matTanwall = new THREE.MeshStandardMaterial({ color: 0xb68655, roughness: 0.78, metalness: 0.02 });
  const matBib = new THREE.MeshStandardMaterial({ color: 0x11151e, roughness: 0.82, metalness: 0.03 });
  const matJersey = new THREE.MeshStandardMaterial({
    map: jerseyTex ?? undefined,
    color: jerseyTex ? 0xffffff : 0x1b2436,
    roughness: 0.72,
    metalness: 0.05,
  });
  const matSleeve = new THREE.MeshStandardMaterial({ color: 0x161e2e, roughness: 0.72, metalness: 0.05 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xdca480, roughness: 0.56, metalness: 0.02 });
  const matHair = new THREE.MeshStandardMaterial({ color: 0x2a1f18, roughness: 0.82, metalness: 0.04 });
  const matHelmet = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fb,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const matVent = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.7, metalness: 0.15 });
  const matVisor = new THREE.MeshPhysicalMaterial({
    color: 0x0a1324,
    roughness: 0.06,
    metalness: 0.95,
    clearcoat: 1.0,
    emissive: 0x0c3452,
    emissiveIntensity: 0.35,
  });
  const matWhiteFabric = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, metalness: 0.02 });
  const matShoeWhite = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.25,
    metalness: 0.05,
    clearcoat: 0.7,
    clearcoatRoughness: 0.18,
  });
  const matTailLight = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.6,
    roughness: 0.15,
  });
  const matScreen = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  const matAeroStreak = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  // Soft blurred radial ground shadow
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex ?? undefined,
    color: shadowTex ? 0xffffff : 0x000000,
    transparent: true,
    opacity: shadowTex ? 0.88 : 0.38,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.05), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.015, 0.02);
  root.add(shadow);

  // Bike lean/sway pivot
  const bikeGroup = new THREE.Group();
  root.add(bikeGroup);

  // Modern deep-section aero wheels
  const rearWheel = createModernAeroWheel(matTire, matTanwall, matCarbon, matOrangePaint, matMetal, true);
  rearWheel.position.set(0, WHEEL_RADIUS, -0.5);
  bikeGroup.add(rearWheel);

  const frontWheel = createModernAeroWheel(matTire, matTanwall, matCarbon, matOrangePaint, matMetal, false);
  frontWheel.position.set(0, WHEEL_RADIUS, 0.52);
  bikeGroup.add(frontWheel);

  // Sculpted airfoil carbon road frame (Tarmac SL8 / Canyon Aeroad geometry)
  const pSeatCluster = new THREE.Vector3(0, 0.77, -0.22);
  const pDroppedStay = new THREE.Vector3(0, 0.65, -0.18);
  const pHeadTop = new THREE.Vector3(0, 0.815, 0.375);
  const pHeadBot = new THREE.Vector3(0, 0.665, 0.415);
  const pSaddlePost = new THREE.Vector3(0, 0.87, -0.26);

  bikeGroup.add(createAeroTube(BB_POS, pSeatCluster, 0.014, 0.025, matCarbon)); // Aero seat tube
  bikeGroup.add(createAeroTube(BB_POS, pHeadBot, 0.021, 0.034, matCarbon)); // Deep aero down tube
  bikeGroup.add(createAeroTube(pSeatCluster, pHeadTop, 0.015, 0.024, matOrangePaint)); // Signature Signal-Orange top tube
  bikeGroup.add(createAeroTube(pHeadBot, pHeadTop, 0.018, 0.028, matCarbon)); // Aero head tube
  bikeGroup.add(createAeroTube(pSeatCluster, pSaddlePost, 0.01, 0.02, matCarbon)); // D-shaped carbon seatpost

  // Dropped aero seatstays, chunky chainstays & bladed aero fork
  for (const side of [-1, 1]) {
    const rearDrop = new THREE.Vector3(side * 0.056, WHEEL_RADIUS, -0.5);
    const bbSide = new THREE.Vector3(side * 0.034, BB_POS.y, BB_POS.z);
    const stayTop = new THREE.Vector3(side * 0.018, pDroppedStay.y, pDroppedStay.z);
    const forkCrown = new THREE.Vector3(side * 0.022, 0.665, 0.415);
    const frontDrop = new THREE.Vector3(side * 0.048, WHEEL_RADIUS, 0.52);

    bikeGroup.add(createAeroTube(bbSide, rearDrop, 0.009, 0.016, matCarbon));
    bikeGroup.add(createAeroTube(stayTop, rearDrop, 0.006, 0.011, matCarbon));
    bikeGroup.add(createAeroTube(forkCrown, frontDrop, 0.009, 0.026, matCarbon)); // Bladed fork
  }

  // Visible upper & lower drive chain (right side = -X)
  bikeGroup.add(
    createAeroTube(
      new THREE.Vector3(-0.045, WHEEL_RADIUS + 0.04, -0.5),
      new THREE.Vector3(-0.055, BB_POS.y + 0.095, BB_POS.z),
      0.003,
      0.003,
      matMetal
    )
  );
  bikeGroup.add(
    createAeroTube(
      new THREE.Vector3(-0.045, WHEEL_RADIUS - 0.04, -0.5),
      new THREE.Vector3(-0.055, BB_POS.y - 0.095, BB_POS.z),
      0.003,
      0.003,
      matMetal
    )
  );

  // Sculpted pro racing saddle (curved profile)
  const saddleShape = new THREE.Shape();
  saddleShape.moveTo(-0.13, 0.012);
  saddleShape.quadraticCurveTo(0, -0.006, 0.135, 0.004);
  saddleShape.lineTo(0.13, -0.01);
  saddleShape.quadraticCurveTo(0, -0.022, -0.125, -0.006);
  const saddleGeo = new THREE.ExtrudeGeometry(saddleShape, {
    depth: 0.115,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 2,
  });
  saddleGeo.translate(0, 0, -0.0575);
  saddleGeo.rotateY(-Math.PI / 2);
  const saddle = new THREE.Mesh(saddleGeo, matBib);
  saddle.position.set(0, 0.888, -0.26);
  bikeGroup.add(saddle);

  // Rear radar taillight
  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.058, 0.018), matTailLight);
  tailLight.position.set(0, 0.81, -0.258);
  bikeGroup.add(tailLight);

  // Dual aero team water bottles
  const bottle1 = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.032, 0.19, 14), matCyanAccent);
  bottle1.position.set(0, 0.51, 0.14);
  bottle1.rotation.x = 0.74;
  bikeGroup.add(bottle1);

  const bottle2 = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.031, 0.17, 14), matOrangePaint);
  bottle2.position.set(0, 0.49, -0.11);
  bottle2.rotation.x = -0.26;
  bikeGroup.add(bottle2);

  // One-piece integrated carbon aero cockpit + out-front GPS computer
  const pStemEnd = new THREE.Vector3(0, 0.858, 0.49);
  bikeGroup.add(createAeroTube(pHeadTop, pStemEnd, 0.016, 0.022, matCarbon));
  bikeGroup.add(
    createAeroTube(
      new THREE.Vector3(-0.195, 0.858, 0.49),
      new THREE.Vector3(0.195, 0.858, 0.49),
      0.012,
      0.02,
      matCarbon
    )
  );

  // Out-front Garmin/Wahoo bike computer with glowing cyan live display!
  const compMount = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.012, 0.072), matCarbon);
  compMount.position.set(0, 0.868, 0.555);
  bikeGroup.add(compMount);
  const compScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.038, 0.056), matScreen);
  compScreen.rotation.x = -Math.PI / 2;
  compScreen.position.set(0, 0.875, 0.555);
  bikeGroup.add(compScreen);

  for (const side of [-1, 1]) {
    const barEnd = new THREE.Vector3(side * 0.195, 0.858, 0.49);
    const hood = new THREE.Vector3(side * 0.195, 0.875, 0.55);
    const dropFront = new THREE.Vector3(side * 0.205, 0.72, 0.54);
    const dropBack = new THREE.Vector3(side * 0.205, 0.715, 0.43);
    bikeGroup.add(createAeroTube(barEnd, hood, 0.012, 0.014, matBib));
    bikeGroup.add(createAeroTube(hood, dropFront, 0.011, 0.013, matBib));
    bikeGroup.add(createAeroTube(dropFront, dropBack, 0.011, 0.013, matBib));
    const lever = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.045, 6, 10), matBib);
    lever.position.set(side * 0.195, 0.9, 0.562);
    lever.rotation.x = 0.22;
    bikeGroup.add(lever);
  }

  // Rotating crankset & 52T aero spider chainring
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(BB_POS);
  bikeGroup.add(crankGroup);

  const chainring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 8, 28), matCarbon);
  chainring.rotation.y = Math.PI / 2;
  chainring.position.x = -0.055;
  crankGroup.add(chainring);

  const spider = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.01, 12), matMetal);
  spider.rotation.z = Math.PI / 2;
  spider.position.x = -0.055;
  crankGroup.add(spider);

  const crankArmL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.028, CRANK_RADIUS), matCarbon);
  crankArmL.position.set(0.075, 0, CRANK_RADIUS * 0.5);
  crankGroup.add(crankArmL);

  const crankArmR = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.028, CRANK_RADIUS), matCarbon);
  crankArmR.position.set(-0.075, 0, -CRANK_RADIUS * 0.5);
  crankGroup.add(crankArmR);

  // =========================================================================
  // Sculpted Modern Pro Rider Body
  // =========================================================================
  const riderGroup = new THREE.Group();
  bikeGroup.add(riderGroup);

  // Sculpted anatomical pelvis / glutes (bib shorts)
  const pelvisGeo = createSculptedLathe(
    [
      [0.0, 0.07],
      [0.25, 0.125],
      [0.6, 0.132],
      [0.88, 0.118],
      [1.0, 0.095],
    ],
    20,
    1.16,
    0.96
  );
  const pelvis = new THREE.Mesh(pelvisGeo, matBib);
  pelvis.scale.set(1, 0.22, 1);
  riderGroup.add(pelvis);

  // Sculpted athletic torso (broad shoulders, tapered waist, jersey texture, 3 rear pockets!)
  const torsoPivot = new THREE.Group();
  riderGroup.add(torsoPivot);

  const torsoGeo = createSculptedLathe(
    [
      [0.0, 0.115],
      [0.18, 0.125],
      [0.45, 0.142],
      [0.72, 0.168],
      [0.9, 0.174],
      [0.97, 0.125],
      [1.0, 0.068],
    ],
    24,
    1.2,
    0.72
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, matJersey);
  torsoPivot.add(torsoMesh);

  // Jersey stand-up collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.076, 0.08, 16), matOrangePaint);
  collar.position.set(0, 0.49, 0);
  torsoPivot.add(collar);

  // 3 Realistic Back Jersey Pockets (prominent in Chase Camera!) + nutrition gel peeking out!
  for (const px of [-0.095, 0, 0.095]) {
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.19, 0.032), matBib);
    pocket.position.set(px, -0.26, -0.105);
    torsoPivot.add(pocket);
  }
  const gelPack = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.075, 0.015), matCyanAccent);
  gelPack.position.set(0.092, -0.15, -0.114);
  gelPack.rotation.z = -0.12;
  torsoPivot.add(gelPack);

  // Anatomical Neck + Head + Ventilated Pro Aero Helmet + Iridescent Sunglasses
  const headGroup = new THREE.Group();
  riderGroup.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.11, 14), matSkin);
  neck.position.set(0, -0.095, -0.015);
  neck.rotation.x = 0.2;
  headGroup.add(neck);

  const headGeo = createSculptedLathe(
    [
      [0.0, 0.045],
      [0.18, 0.078],
      [0.45, 0.095],
      [0.72, 0.098],
      [0.92, 0.082],
      [1.0, 0.03],
    ],
    18,
    0.92,
    1.08
  );
  const skull = new THREE.Mesh(headGeo, matSkin);
  skull.scale.set(1, 0.21, 1);
  headGroup.add(skull);

  // Back hair / nape detail
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.094, 14, 10, 0, Math.PI * 2, 0.6, 1.5), matHair);
  hairBack.position.set(0, -0.015, -0.02);
  headGroup.add(hairBack);

  // Sculpted Teardrop Pro Aero Helmet (Specialized Evade / Giro Eclipse style)
  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
    matHelmet
  );
  helmetShell.scale.set(0.95, 0.94, 1.32);
  helmetShell.position.set(0, 0.022, -0.024);
  headGroup.add(helmetShell);

  // Glossy black lower helmet aero skirt & rear exhaust vents (visible from behind!)
  const helmetRear = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.055, 0.04), matVent);
  helmetRear.position.set(0, 0.032, -0.155);
  headGroup.add(helmetRear);

  // Rear retention cradle + dial
  const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.008, 6, 14, Math.PI), matVent);
  cradle.rotation.x = Math.PI / 2;
  cradle.rotation.z = Math.PI;
  cradle.position.set(0, -0.028, -0.06);
  headGroup.add(cradle);

  const helmetDial = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 10), matOrangePaint);
  helmetDial.rotation.x = Math.PI / 2;
  helmetDial.position.set(0, -0.028, -0.122);
  headGroup.add(helmetDial);

  // Signal-Orange helmet racing crest & twin aero vent grooves
  const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.024, 0.25), matOrangePaint);
  helmetCrest.position.set(0, 0.126, -0.02);
  headGroup.add(helmetCrest);

  for (const vx of [-0.048, 0.048]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.022, 0.19), matVent);
    vent.position.set(vx, 0.108, -0.03);
    headGroup.add(vent);
  }

  // Wrap-around mirrored pro cycling sunglasses
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.104, 0.102, 0.048, 18, 1, true, -1.05, 2.1),
    matVisor
  );
  visor.position.set(0, 0.012, 0.012);
  headGroup.add(visor);

  // Sculpted Anatomical Legs (Bib Thigh + Silicone Gripper + Knee + Muscular Calf + Aero Sock + BOA Shoe)
  const thighBibGeo = createSculptedLathe(
    [
      [0.0, 0.056],
      [0.2, 0.064],
      [0.55, 0.078],
      [0.85, 0.088],
      [1.0, 0.082],
    ],
    18,
    0.96,
    1.08
  );
  const calfGeo = createSculptedLathe(
    [
      [0.0, 0.033],
      [0.22, 0.038],
      [0.58, 0.058], // defined gastrocnemius calf muscle!
      [0.82, 0.052],
      [1.0, 0.05],
    ],
    18,
    0.94,
    1.08
  );
  const upperArmGeo = createSculptedLathe(
    [
      [0.0, 0.037],
      [0.35, 0.044],
      [0.75, 0.05],
      [1.0, 0.046],
    ],
    14
  );
  const forearmGeo = createSculptedLathe(
    [
      [0.0, 0.026],
      [0.4, 0.032],
      [0.85, 0.04],
      [1.0, 0.036],
    ],
    14
  );

  function buildAnatomicalLeg(sideSign: 1 | -1) {
    const thighGroup = new THREE.Group();
    const thighMain = new THREE.Mesh(thighBibGeo, matBib);
    thighGroup.add(thighMain);

    // Lower thigh exposed skin + Signal-Orange pro silicone leg gripper band!
    const gripper = new THREE.Mesh(new THREE.CylinderGeometry(0.061, 0.058, 0.05, 16), matOrangePaint);
    gripper.position.y = -0.34;
    thighGroup.add(gripper);

    const lowerQuadSkin = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 0.16, 16), matSkin);
    lowerQuadSkin.position.y = -0.43;
    thighGroup.add(lowerQuadSkin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 12), matSkin);
    knee.scale.set(0.95, 1.05, 1.05);

    const shinGroup = new THREE.Group();
    const calf = new THREE.Mesh(calfGeo, matSkin);
    shinGroup.add(calf);

    // Tall white pro aero cycling sock with orange top cuff stripe
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.035, 0.4, 16), matWhiteFabric);
    sock.position.y = -0.28;
    shinGroup.add(sock);

    const sockStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.044, 0.035, 16), matOrangePaint);
    sockStripe.position.y = -0.1;
    shinGroup.add(sockStripe);

    const shoe = createProCyclingShoe(matShoeWhite, matCarbon, matOrangePaint, matMetal, sideSign);

    riderGroup.add(thighGroup, knee, shinGroup, shoe);
    return { thigh: thighGroup, knee, shin: shinGroup, shoe };
  }

  function buildAnatomicalArm() {
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), matSleeve);
    deltoid.scale.set(1.05, 1.0, 1.15);

    const upperGroup = new THREE.Group();
    const upper = new THREE.Mesh(upperArmGeo, matSleeve);
    upperGroup.add(upper);

    // Aero jersey sleeve cuff trim
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.055, 14), matCyanAccent);
    cuff.position.y = -0.32;
    upperGroup.add(cuff);

    const lowerBicep = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.16, 14), matSkin);
    lowerBicep.position.y = -0.42;
    upperGroup.add(lowerBicep);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), matSkin);
    const forearm = new THREE.Mesh(forearmGeo, matSkin);
    const glove = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.03, 6, 10), matBib);
    glove.rotation.x = Math.PI / 2;

    riderGroup.add(deltoid, upperGroup, elbow, forearm, glove);
    return { deltoid, upper: upperGroup, elbow, forearm, glove };
  }

  const legL = buildAnatomicalLeg(1);
  const legR = buildAnatomicalLeg(-1);
  const armL = buildAnatomicalArm();
  const armR = buildAnatomicalArm();

  // Subtle aero speed airflow streaks (visible when tucked in Aero at high speed)
  const aeroStreaks: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const streak = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.95, 6), matAeroStreak);
    streak.rotation.x = Math.PI / 2;
    const side = i % 2 === 0 ? 1 : -1;
    const tier = i < 2 ? 0 : 1;
    streak.position.set(side * (0.28 + tier * 0.13), 0.95 + tier * 0.15, -0.15 - tier * 0.25);
    bikeGroup.add(streak);
    aeroStreaks.push(streak);
  }

  // Persistent animation state
  let crankAngle = 0;
  let wheelAngle = 0;
  let aeroBlend = 0;
  let climbBlend = 0;
  let smoothLean = 0;

  // Scratch vectors (zero GC per frame)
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
  const kneeBendDir = new THREE.Vector3(0, 0.12, 1);
  const elbowBendL = new THREE.Vector3(0.28, -0.82, -0.5);
  const elbowBendR = new THREE.Vector3(-0.28, -0.82, -0.5);

  const update = (input: CyclistAnimInput): RiderPosture => {
    const dt = Math.min(0.1, Math.max(0.001, input.dt));
    const speedMs = Math.max(0, input.speedKmh / 3.6);

    // 1. Wheels rotate strictly at road speed
    wheelAngle += (speedMs / WHEEL_RADIUS) * dt;
    rearWheel.rotation.x = wheelAngle;
    frontWheel.rotation.x = wheelAngle;

    // 2. Cranks & legs rotate strictly at live cadenceRpm
    const effectiveRpm = input.cadenceRpm > 5 ? input.cadenceRpm : 0;
    if (effectiveRpm > 0) {
      crankAngle += ((effectiveRpm * Math.PI * 2) / 60) * dt;
    } else if (speedMs > 1.5) {
      const targetCoast = Math.round(crankAngle / Math.PI) * Math.PI;
      crankAngle += (targetCoast - crankAngle) * Math.min(1, dt * 4);
    }
    crankGroup.rotation.x = crankAngle;

    // 3. Smooth posture blending: AERO tuck when fast, standing CLIMB on steep ramps, else HOODS
    const wantAero =
      input.speedKmh >= 36 ||
      (input.gradePct <= -3.5 && input.speedKmh >= 30) ||
      (input.speedKmh >= 33 && input.powerWatts >= 280);
    const wantClimb =
      !wantAero && input.gradePct >= 7.5 && effectiveRpm >= 30 && input.powerWatts >= 135;

    const blendRate = Math.min(1, dt * 3.2);
    aeroBlend += ((wantAero ? 1 : 0) - aeroBlend) * blendRate;
    climbBlend += ((wantClimb ? 1 : 0) - climbBlend) * blendRate;

    // 4. Corner banking + out-of-saddle climbing rock
    const cornerLean = Math.max(-0.28, Math.min(0.28, input.turnRateRadPerSec * speedMs * 0.055));
    const climbRock = climbBlend * Math.sin(crankAngle) * 0.115;
    smoothLean += (cornerLean - smoothLean) * Math.min(1, dt * 5);
    bikeGroup.rotation.z = smoothLean + climbRock;

    // 5. Pelvis & shoulder anchors
    const climbBob = climbBlend * Math.abs(Math.sin(crankAngle)) * 0.035;
    const climbHipSway = -climbBlend * Math.sin(crankAngle) * 0.055;

    const py = 0.91 * (1 - climbBlend) + (1.07 + climbBob) * climbBlend - aeroBlend * 0.015;
    const pz = -0.26 * (1 - climbBlend) + -0.07 * climbBlend + aeroBlend * 0.06;
    pelvisPos.set(climbHipSway, py, pz);
    pelvis.position.copy(pelvisPos);

    const sy = 1.32 * (1 - aeroBlend) + 1.07 * aeroBlend + climbBlend * 0.16;
    const sz = 0.12 * (1 - aeroBlend) + 0.255 * aeroBlend + climbBlend * 0.11;
    shoulderCenter.set(climbHipSway * 0.4, sy, sz);

    alignSegment(torsoPivot, pelvisPos, shoulderCenter);

    headGroup.position.set(
      shoulderCenter.x,
      shoulderCenter.y + 0.15 - aeroBlend * 0.055,
      shoulderCenter.z + 0.088 + aeroBlend * 0.068
    );
    headGroup.rotation.x = 0.16 + aeroBlend * 0.26 - climbBlend * 0.08;

    // 6. Pedal positions & 2-bone IK for both legs
    const pedLy = BB_POS.y - CRANK_RADIUS * Math.sin(crankAngle);
    const pedLz = BB_POS.z + CRANK_RADIUS * Math.cos(crankAngle);
    const pedRy = BB_POS.y + CRANK_RADIUS * Math.sin(crankAngle);
    const pedRz = BB_POS.z - CRANK_RADIUS * Math.cos(crankAngle);

    pedalL.set(0.125, pedLy + 0.032, pedLz);
    pedalR.set(-0.125, pedRy + 0.032, pedRz);

    hipL.set(pelvisPos.x + 0.11, pelvisPos.y - 0.015, pelvisPos.z + 0.02);
    hipR.set(pelvisPos.x - 0.11, pelvisPos.y - 0.015, pelvisPos.z + 0.02);

    solveTwoBoneIK(hipL, pedalL, THIGH_LEN, SHIN_LEN, kneeBendDir, kneeL);
    solveTwoBoneIK(hipR, pedalR, THIGH_LEN, SHIN_LEN, kneeBendDir, kneeR);

    alignSegment(legL.thigh, kneeL, hipL); // top of Lathe is hip (+0.5), bottom is knee (-0.5)
    legL.knee.position.copy(kneeL);
    alignSegment(legL.shin, pedalL, kneeL); // top of Lathe is knee (+0.5), bottom is ankle (-0.5)
    legL.shoe.position.set(pedalL.x, pedalL.y - 0.005, pedalL.z + 0.015);
    legL.shoe.rotation.x = 0.14 + Math.cos(crankAngle) * 0.16;

    alignSegment(legR.thigh, kneeR, hipR);
    legR.knee.position.copy(kneeR);
    alignSegment(legR.shin, pedalR, kneeR);
    legR.shoe.position.set(pedalR.x, pedalR.y - 0.005, pedalR.z + 0.015);
    legR.shoe.rotation.x = 0.14 - Math.cos(crankAngle) * 0.16;

    // 7. Arms IK: hands blend smoothly from HOODS to DROPS in Aero tuck!
    shoulderL.set(shoulderCenter.x + 0.185, shoulderCenter.y - 0.02, shoulderCenter.z);
    shoulderR.set(shoulderCenter.x - 0.185, shoulderCenter.y - 0.02, shoulderCenter.z);
    handL.lerpVectors(HOOD_L, DROP_L, aeroBlend);
    handR.lerpVectors(HOOD_R, DROP_R, aeroBlend);

    elbowBendL.set(0.28 * (1 - aeroBlend * 0.68), -0.82, -0.5);
    elbowBendR.set(-0.28 * (1 - aeroBlend * 0.68), -0.82, -0.5);

    solveTwoBoneIK(shoulderL, handL, UPPER_ARM_LEN, FOREARM_LEN, elbowBendL, elbowL);
    solveTwoBoneIK(shoulderR, handR, UPPER_ARM_LEN, FOREARM_LEN, elbowBendR, elbowR);

    armL.deltoid.position.copy(shoulderL);
    alignSegment(armL.upper, elbowL, shoulderL);
    armL.elbow.position.copy(elbowL);
    alignSegment(armL.forearm, handL, elbowL);
    armL.glove.position.copy(handL);

    armR.deltoid.position.copy(shoulderR);
    alignSegment(armR.upper, elbowR, shoulderR);
    armR.elbow.position.copy(elbowR);
    alignSegment(armR.forearm, handR, elbowR);
    armR.glove.position.copy(handR);

    // 8. Aero wind-streak effect at high speeds
    const windAlpha =
      aeroBlend > 0.5 && input.speedKmh > 38
        ? Math.min(0.42, ((input.speedKmh - 38) / 22) * 0.42)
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
    jerseyTex?.dispose();
    shadowTex?.dispose();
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
