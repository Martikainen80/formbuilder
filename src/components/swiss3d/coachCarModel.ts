import * as THREE from 'three';

export interface CoachCarRig {
  root: THREE.Group;
  update: (dt: number, speedKmh: number, coachActive: boolean) => { visible: boolean; alongside: boolean };
  dispose: () => void;
}

function createSoftCarShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createRadialGradient(128, 256, 30, 128, 256, 235);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)');
  g.addColorStop(0.85, 'rgba(0, 0, 0, 0.1)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTeamDoorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#151b26';
  ctx.fillRect(0, 0, 1024, 256);

  // Diagonal Signal-Orange & Cyan pro WorldTour stripe
  ctx.fillStyle = '#fc6719';
  ctx.beginPath();
  ctx.moveTo(0, 186);
  ctx.lineTo(1024, 150);
  ctx.lineTo(1024, 214);
  ctx.lineTo(0, 238);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(0, 174);
  ctx.lineTo(1024, 138);
  ctx.lineTo(1024, 148);
  ctx.lineTo(0, 184);
  ctx.closePath();
  ctx.fill();

  // Swiss cross badge
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(42, 46, 76, 76);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(71, 60, 18, 48);
  ctx.fillRect(56, 75, 48, 18);

  ctx.font = 'italic 800 72px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('FORMBUILDER', 142, 102);

  ctx.font = '700 34px JetBrains Mono, monospace';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('PRO COACH · TEAM CAR 01', 146, 146);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createMiniSpareBike(frameMat: THREE.Material, tireMat: THREE.Material): THREE.Group {
  const bike = new THREE.Group();
  const rWheel = 0.27;
  for (const zPos of [-0.42, 0.42]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(rWheel, 0.018, 10, 22), tireMat);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(0, rWheel, zPos);
    bike.add(wheel);
  }
  const topTube = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.028, 0.54), frameMat);
  topTube.position.set(0, 0.61, 0.0);
  bike.add(topTube);

  const downTube = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.032, 0.56), frameMat);
  downTube.position.set(0, 0.43, 0.08);
  downTube.rotation.x = 0.62;
  bike.add(downTube);

  const seatTube = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.42, 0.026), frameMat);
  seatTube.position.set(0, 0.45, -0.14);
  seatTube.rotation.x = -0.2;
  bike.add(seatTube);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.022), tireMat);
  bar.position.set(0, 0.67, 0.33);
  bike.add(bar);

  return bike;
}

/**
 * Creates a sleek, sculpted European Sport-Touring WorldTour Coach Team Car
 * with clearcoat metallic paint, swept glasshouse, alloy wheels, LED light signatures,
 * roof spare bikes, and pulsing Coach radio lightbar.
 * Local coordinates: +Z = forward, +Y = up, +X = left.
 */
export function createCoachCarRig(): CoachCarRig {
  const root = new THREE.Group();
  root.visible = false;

  const matBody = new THREE.MeshPhysicalMaterial({
    color: 0x161d29,
    roughness: 0.16,
    metalness: 0.58,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const matOrange = new THREE.MeshPhysicalMaterial({
    color: 0xfc6719,
    roughness: 0.2,
    metalness: 0.25,
    clearcoat: 0.9,
    emissive: 0x451500,
    emissiveIntensity: 0.35,
  });
  const matCyan = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.2,
    metalness: 0.25,
    clearcoat: 0.85,
    emissive: 0x0a3b56,
    emissiveIntensity: 0.4,
  });
  const matGlass = new THREE.MeshPhysicalMaterial({
    color: 0x09101c,
    roughness: 0.05,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const matTire = new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.88, metalness: 0.05 });
  const matAlloy = new THREE.MeshStandardMaterial({ color: 0xdbe4ef, roughness: 0.2, metalness: 0.9 });
  const matCaliper = new THREE.MeshStandardMaterial({ color: 0xfc6719, roughness: 0.3, metalness: 0.4 });
  const matHeadlight = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 3.0,
    roughness: 0.08,
  });
  const matTaillight = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.8,
    roughness: 0.12,
  });
  const matBeacon = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.6,
    roughness: 0.12,
  });

  const doorTex = createTeamDoorTexture();
  const shadowTex = createSoftCarShadowTexture();
  const matDoorSign = doorTex
    ? new THREE.MeshPhysicalMaterial({
        map: doorTex,
        roughness: 0.22,
        metalness: 0.35,
        clearcoat: 0.85,
      })
    : matOrange;

  // Soft blurred ground shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.65, 5.5),
    new THREE.MeshBasicMaterial({
      map: shadowTex ?? undefined,
      color: shadowTex ? 0xffffff : 0x000000,
      transparent: true,
      opacity: shadowTex ? 0.9 : 0.45,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.02, 0);
  root.add(shadow);

  const carGroup = new THREE.Group();
  root.add(carGroup);

  // Sculpted aerodynamic European Touring Wagon body via ExtrudeGeometry (curved hood + swept roof!)
  const bodyProfile = new THREE.Shape();
  bodyProfile.moveTo(-2.22, 0.28); // rear diffuser
  bodyProfile.lineTo(2.18, 0.26); // front splitter
  bodyProfile.quadraticCurveTo(2.32, 0.36, 2.28, 0.62); // nose bumper
  bodyProfile.quadraticCurveTo(2.12, 0.78, 1.32, 0.88); // sloped aero hood
  bodyProfile.lineTo(0.62, 1.36); // raked A-pillar windshield
  bodyProfile.quadraticCurveTo(-0.35, 1.44, -1.52, 1.35); // sweeping sport wagon roof
  bodyProfile.lineTo(-2.14, 0.92); // sporty fastback D-pillar tailgate
  bodyProfile.quadraticCurveTo(-2.28, 0.62, -2.22, 0.28); // rear bumper

  const bodyGeo = new THREE.ExtrudeGeometry(bodyProfile, {
    depth: 1.72,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.08,
    bevelThickness: 0.08,
  });
  bodyGeo.translate(0, 0, -0.86);
  bodyGeo.rotateY(-Math.PI / 2); // Align +X profile length with +Z forward
  const sculptedBody = new THREE.Mesh(bodyGeo, matBody);
  carGroup.add(sculptedBody);

  // Tinted swept windshield + rear window + panoramic roof glass
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.56, 0.05), matGlass);
  windshield.position.set(0, 1.13, 0.98);
  windshield.rotation.x = -0.92;
  carGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.05), matGlass);
  rearGlass.position.set(0, 1.15, -1.84);
  rearGlass.rotation.x = 0.88;
  carGroup.add(rearGlass);

  // Side windows + FormBuilder Pro Coach livery panels + side mirrors
  for (const side of [-1, 1]) {
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 2.28), matGlass);
    sideGlass.position.set(side * 0.89, 1.13, -0.45);
    carGroup.add(sideGlass);

    const livery = new THREE.Mesh(new THREE.PlaneGeometry(2.45, 0.46), matDoorSign);
    livery.position.set(side * 0.945, 0.62, -0.08);
    livery.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    carGroup.add(livery);

    const mirror = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.1, 6, 8), matOrange);
    mirror.rotation.z = Math.PI / 2;
    mirror.position.set(side * 0.99, 0.96, 0.72);
    carGroup.add(mirror);
  }

  // Hood Signal-Orange twin racing stripes
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 1.05), matOrange);
  hoodStripe.position.set(0, 0.88, 1.65);
  hoodStripe.rotation.x = 0.15;
  carGroup.add(hoodStripe);

  // Front aggressive grille + slim LED DRL headlights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 0.06), matTire);
  grille.position.set(0, 0.52, 2.34);
  carGroup.add(grille);

  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.085, 0.07), matHeadlight);
    hl.position.set(side * 0.64, 0.66, 2.31);
    carGroup.add(hl);
  }

  // Rear full-width LED signature taillight bar + sporty diffuser
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.095, 0.07), matTaillight);
  tailBar.position.set(0, 0.78, -2.26);
  carGroup.add(tailBar);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.11, 0.08), matOrange);
  rearDiffuser.position.set(0, 0.34, -2.28);
  carGroup.add(rearDiffuser);

  // Roof Coach Radio Lightbar (pulses when Coach speaks!)
  const lightbarHousing = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.07, 0.16), matBody);
  lightbarHousing.position.set(0, 1.48, 0.38);
  carGroup.add(lightbarHousing);

  const beaconLeft = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.17), matBeacon);
  beaconLeft.position.set(0.24, 1.48, 0.38);
  carGroup.add(beaconLeft);

  const beaconRight = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.17), matOrange);
  beaconRight.position.set(-0.24, 1.48, 0.38);
  carGroup.add(beaconRight);

  // Roof rack + 2 WorldTour spare carbon road bikes
  for (const rx of [-0.46, 0.46]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.04, 1.5), matAlloy);
    rail.position.set(rx, 1.46, -0.64);
    carGroup.add(rail);
  }
  const spareBike1 = createMiniSpareBike(matOrange, matTire);
  spareBike1.position.set(0.44, 1.48, -0.66);
  carGroup.add(spareBike1);

  const spareBike2 = createMiniSpareBike(matCyan, matTire);
  spareBike2.position.set(-0.44, 1.48, -0.66);
  carGroup.add(spareBike2);

  // 4 Sport 5-Spoke Alloy Wheels with Signal-Orange brake calipers
  const wheels: THREE.Group[] = [];
  const wheelPositions: Array<[number, number, number]> = [
    [0.91, 0.34, 1.4],
    [-0.91, 0.34, 1.4],
    [0.91, 0.34, -1.38],
    [-0.91, 0.34, -1.38],
  ];

  for (const [wx, wy, wz] of wheelPositions) {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 24), matTire);
    tire.rotation.z = Math.PI / 2;
    wg.add(tire);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.25, 18), matAlloy);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);

    // 5-spoke dark metallic star
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.036), matBody);
      spoke.rotation.x = (s * Math.PI * 2) / 5;
      spoke.position.y = Math.cos(spoke.rotation.x) * 0.06;
      spoke.position.z = Math.sin(spoke.rotation.x) * 0.06;
      wg.add(spoke);
    }

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.07), matCaliper);
    caliper.position.set(wx > 0 ? -0.02 : 0.02, 0.08, -0.08);
    wg.add(caliper);

    carGroup.add(wg);
    wheels.push(wg);
  }

  let offsetZ = -34;
  let offsetX = 2.65;
  let holdTimer = 0;
  let wheelSpin = 0;
  let pulseTime = 0;

  const update = (dt: number, speedKmh: number, coachActive: boolean) => {
    const safeDt = Math.min(0.1, Math.max(0.001, dt));
    pulseTime += safeDt;

    if (coachActive) {
      holdTimer = Math.max(holdTimer, 6.5);
    } else if (holdTimer > 0) {
      holdTimer = Math.max(0, holdTimer - safeDt);
    }

    const shouldBeAlongside = coachActive || holdTimer > 0;
    const targetZ = shouldBeAlongside ? -1.05 : -34;
    const targetX = shouldBeAlongside ? 2.65 : 1.9;

    const approachRate = shouldBeAlongside ? 1.9 : 1.15;
    const prevZ = offsetZ;
    offsetZ += (targetZ - offsetZ) * Math.min(1, safeDt * approachRate);
    offsetX += (targetX - offsetX) * Math.min(1, safeDt * 1.6);

    const visible = offsetZ > -31.5;
    root.visible = visible;

    if (visible) {
      root.position.set(offsetX, 0, offsetZ);
      const mergeVelX = (targetX - offsetX) * 0.25;
      carGroup.rotation.y = Math.max(-0.14, Math.min(0.14, mergeVelX));
      carGroup.position.y = Math.sin(pulseTime * 9.5) * 0.007;

      const relSpeedMs = (offsetZ - prevZ) / safeDt;
      const carSpeedMs = Math.max(0, speedKmh / 3.6 + relSpeedMs);
      wheelSpin += (carSpeedMs / 0.34) * safeDt;
      for (const w of wheels) {
        w.rotation.x = wheelSpin;
      }

      const pulse = shouldBeAlongside ? 1.6 + Math.sin(pulseTime * 8) * 1.3 : 0.4;
      matBeacon.emissiveIntensity = pulse;
      matOrange.emissiveIntensity = shouldBeAlongside ? 0.8 + Math.cos(pulseTime * 8) * 0.5 : 0.35;
    }

    return {
      visible,
      alongside: shouldBeAlongside && offsetZ > -5.5,
    };
  };

  const dispose = () => {
    doorTex?.dispose();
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
