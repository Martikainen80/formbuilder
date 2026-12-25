import * as THREE from 'three';

export interface CoachCarRig {
  root: THREE.Group;
  update: (dt: number, speedKmh: number, coachActive: boolean) => { visible: boolean; alongside: boolean };
  dispose: () => void;
}

function createTeamDoorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#141923';
  ctx.fillRect(0, 0, 512, 128);

  // Diagonal FormBuilder racing stripes
  ctx.fillStyle = '#fc6719';
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.lineTo(512, 96);
  ctx.lineTo(512, 120);
  ctx.lineTo(0, 120);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 88, 512, 6);

  ctx.font = 'italic 800 38px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('FORMBUILDER', 28, 52);

  ctx.font = '700 22px JetBrains Mono, monospace';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('COACH · TEAM CAR 01', 30, 80);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMiniSpareBike(
  frameMat: THREE.Material,
  tireMat: THREE.Material
): THREE.Group {
  const bike = new THREE.Group();
  const rWheel = 0.28;
  for (const zPos of [-0.42, 0.42]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(rWheel, 0.02, 8, 18), tireMat);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(0, rWheel, zPos);
    bike.add(wheel);
  }
  const topTube = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.56), frameMat);
  topTube.position.set(0, 0.62, 0.0);
  bike.add(topTube);

  const downTube = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.56), frameMat);
  downTube.position.set(0, 0.44, 0.08);
  downTube.rotation.x = 0.62;
  bike.add(downTube);

  const seatTube = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.032), frameMat);
  seatTube.position.set(0, 0.46, -0.14);
  seatTube.rotation.x = -0.2;
  bike.add(seatTube);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.025), tireMat);
  bar.position.set(0, 0.68, 0.34);
  bike.add(bar);

  return bike;
}

/**
 * Creates a sleek WorldTour FormBuilder Coach Team Car with roof spare bikes,
 * glowing LED headlights/taillights, pulsing Coach radio lightbar, and smooth approach animation.
 * Local coordinates: +Z = forward, +Y = up, +X = left.
 */
export function createCoachCarRig(): CoachCarRig {
  const root = new THREE.Group();
  root.visible = false;

  const matBody = new THREE.MeshStandardMaterial({ color: 0x161c28, roughness: 0.25, metalness: 0.62 });
  const matOrange = new THREE.MeshStandardMaterial({
    color: 0xfc6719,
    roughness: 0.25,
    metalness: 0.3,
    emissive: 0x451500,
    emissiveIntensity: 0.35,
  });
  const matCyan = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.25,
    metalness: 0.3,
    emissive: 0x0a3b56,
    emissiveIntensity: 0.4,
  });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    roughness: 0.08,
    metalness: 0.92,
  });
  const matTire = new THREE.MeshStandardMaterial({ color: 0x0d1015, roughness: 0.85, metalness: 0.08 });
  const matAlloy = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
  const matHeadlight = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.6,
    roughness: 0.1,
  });
  const matTaillight = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.4,
    roughness: 0.15,
  });
  const matBeacon = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.5,
    roughness: 0.15,
  });

  const doorTex = createTeamDoorTexture();
  const matDoorSign = doorTex
    ? new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.32, metalness: 0.35 })
    : matOrange;

  // Ground shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.25, 5.1),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.02, 0);
  root.add(shadow);

  // Car suspension chassis pivot
  const carGroup = new THREE.Group();
  root.add(carGroup);

  // Lower body (sleek sport touring wagon)
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 4.55), matBody);
  lowerBody.position.set(0, 0.56, 0);
  carGroup.add(lowerBody);

  // Sloped sporty hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.18, 1.35), matBody);
  hood.position.set(0, 0.86, 1.48);
  hood.rotation.x = 0.08;
  carGroup.add(hood);

  // Orange racing hood accent stripe
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 1.32), matOrange);
  hoodStripe.position.set(0, 0.96, 1.48);
  hoodStripe.rotation.x = 0.08;
  carGroup.add(hoodStripe);

  // Cabin (touring wagon greenhouse)
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 2.42), matBody);
  cabin.position.set(0, 1.12, -0.35);
  carGroup.add(cabin);

  // Windshield (slanted)
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 0.06), matGlass);
  windshield.position.set(0, 1.1, 0.92);
  windshield.rotation.x = -0.58;
  carGroup.add(windshield);

  // Rear window (slanted wagon tailgate)
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.46, 0.06), matGlass);
  rearGlass.position.set(0, 1.11, -1.62);
  rearGlass.rotation.x = 0.42;
  carGroup.add(rearGlass);

  // Side windows
  for (const side of [-1, 1]) {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.38, 2.15), matGlass);
    sideWin.position.set(side * 0.81, 1.12, -0.35);
    carGroup.add(sideWin);

    // Side FormBuilder Coach livery panel
    const livery = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 0.48), matDoorSign);
    livery.position.set(side * 0.935, 0.57, -0.1);
    livery.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    carGroup.add(livery);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.14), matOrange);
    mirror.position.set(side * 0.98, 0.96, 0.72);
    carGroup.add(mirror);
  }

  // Front LED Headlights + Grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.24, 0.05), matTire);
  grille.position.set(0, 0.55, 2.28);
  carGroup.add(grille);

  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.06), matHeadlight);
    hl.position.set(side * 0.66, 0.66, 2.27);
    carGroup.add(hl);
  }

  // Rear full-width LED Taillight bar + orange bumper trim
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.1, 0.06), matTaillight);
  tailBar.position.set(0, 0.72, -2.27);
  carGroup.add(tailBar);

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.12, 0.08), matOrange);
  rearDiffuser.position.set(0, 0.34, -2.27);
  carGroup.add(rearDiffuser);

  // Roof Coach Radio Lightbar (pulses when Coach speaks!)
  const lightbarHousing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.075, 0.16), matBody);
  lightbarHousing.position.set(0, 1.44, 0.52);
  carGroup.add(lightbarHousing);

  const beaconLeft = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.17), matBeacon);
  beaconLeft.position.set(0.24, 1.44, 0.52);
  carGroup.add(beaconLeft);

  const beaconRight = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.17), matOrange);
  beaconRight.position.set(-0.24, 1.44, 0.52);
  carGroup.add(beaconRight);

  // Roof rack + 2 WorldTour spare road bikes!
  const rackRailL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 1.55), matAlloy);
  rackRailL.position.set(0.46, 1.42, -0.58);
  carGroup.add(rackRailL);

  const rackRailR = rackRailL.clone();
  rackRailR.position.x = -0.46;
  carGroup.add(rackRailR);

  const spareBike1 = createMiniSpareBike(matOrange, matTire);
  spareBike1.position.set(0.42, 1.44, -0.62);
  carGroup.add(spareBike1);

  const spareBike2 = createMiniSpareBike(matCyan, matTire);
  spareBike2.position.set(-0.42, 1.44, -0.62);
  carGroup.add(spareBike2);

  // 4 Spinning wheels
  const wheels: THREE.Group[] = [];
  const wheelPositions: Array<[number, number, number]> = [
    [0.9, 0.34, 1.38],
    [-0.9, 0.34, 1.38],
    [0.9, 0.34, -1.38],
    [-0.9, 0.34, -1.38],
  ];

  for (const [wx, wy, wz] of wheelPositions) {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18), matTire);
    tire.rotation.z = Math.PI / 2;
    wg.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.25, 10), matAlloy);
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.05), matBody);
    wg.add(spoke);
    carGroup.add(wg);
    wheels.push(wg);
  }

  // Smooth approach & retreat state (relative to rider: +X = left lane, -Z = behind rider)
  let offsetZ = -34;
  let offsetX = 2.65;
  let holdTimer = 0;
  let wheelSpin = 0;
  let pulseTime = 0;

  const update = (dt: number, speedKmh: number, coachActive: boolean) => {
    const safeDt = Math.min(0.1, Math.max(0.001, dt));
    pulseTime += safeDt;

    if (coachActive) {
      // Keep car alongside at least 6.5s so every announcement feels cinematic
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
      // Subtle road suspension micro-bob + slight steering angle while merging beside rider
      const mergeVelX = (targetX - offsetX) * 0.25;
      carGroup.rotation.y = Math.max(-0.14, Math.min(0.14, mergeVelX));
      carGroup.position.y = Math.sin(pulseTime * 9.5) * 0.008;

      // Spin car wheels matching rider speed + car's relative catch-up speed
      const relSpeedMs = (offsetZ - prevZ) / safeDt;
      const carSpeedMs = Math.max(0, speedKmh / 3.6 + relSpeedMs);
      wheelSpin += (carSpeedMs / 0.34) * safeDt;
      for (const w of wheels) {
        w.rotation.x = wheelSpin;
      }

      // Pulse roof Coach radio beacon when alongside
      const pulse = shouldBeAlongside ? 1.5 + Math.sin(pulseTime * 8) * 1.3 : 0.4;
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
