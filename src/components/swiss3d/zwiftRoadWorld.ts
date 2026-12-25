import * as THREE from 'three';
import type { RoutePoint } from '../../types/cycling';
import { getEndlessRoutePosition } from '../../services/routes/routeMath';

export interface ZwiftRoadUpdateInput {
  points: RoutePoint[];
  simDistKm: number;
  riderLat: number;
  riderLng: number;
  riderEleM: number;
  /** Orthonormal rider basis in ENU (East, North, Up) */
  xx: number;
  xy: number;
  xz: number;
  yx: number;
  yy: number;
  yz: number;
  zx: number;
  zy: number;
  zz: number;
  visible: boolean;
}

export interface ZwiftRoadWorldRig {
  root: THREE.Group;
  update: (input: ZwiftRoadUpdateInput) => void;
  dispose: () => void;
}

const ROAD_SEGMENTS = 56;
const ROAD_START_M = -32;
const ROAD_END_M = 124;
const ROAD_HALF_WIDTH = 3.4; // 6.8m Swiss mountain pass road
const VERGE_WIDTH = 1.4; // Smooth sloped road shoulder edge
const POST_SPACING_M = 24;
const MAX_POSTS = 24;
const TREE_SPACING_M = 13;
const MAX_TREES = 72;
const MAX_ROCKS = 36;

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Converts a route (lat, lng, eleM) offset from the rider into Rider Local Three.js space
 * (+X = left, +Y = up perpendicular to slope, +Z = forward).
 */
function routeOffsetToLocal(
  lat: number,
  lng: number,
  eleM: number,
  input: ZwiftRoadUpdateInput,
  cosLat: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const dNorth = (lat - input.riderLat) * 111320;
  const dEast = (lng - input.riderLng) * 111320 * cosLat;
  const dUp = eleM - input.riderEleM;

  out.set(
    dEast * input.xx + dNorth * input.xy + dUp * input.xz,
    dEast * input.yx + dNorth * input.yy + dUp * input.yz,
    dEast * input.zx + dNorth * input.zy + dUp * input.zz
  );
  return out;
}

/**
 * High-res procedural Zwift-grade dark asphalt road texture with crisp white edge lines,
 * dashed center line, and subtle verge shoulders.
 */
function createZwiftRoadTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Outer grass/gravel verge edges (0..64 and 448..512)
  const vergeL = ctx.createLinearGradient(0, 0, 68, 0);
  vergeL.addColorStop(0, 'rgba(62, 118, 56, 0.0)');
  vergeL.addColorStop(0.55, 'rgba(72, 128, 62, 0.85)');
  vergeL.addColorStop(1, '#5d646b');
  ctx.fillStyle = vergeL;
  ctx.fillRect(0, 0, 68, 512);

  const vergeR = ctx.createLinearGradient(444, 0, 512, 0);
  vergeR.addColorStop(0, '#5d646b');
  vergeR.addColorStop(0.45, 'rgba(72, 128, 62, 0.85)');
  vergeR.addColorStop(1, 'rgba(62, 118, 56, 0.0)');
  ctx.fillStyle = vergeR;
  ctx.fillRect(444, 0, 68, 512);

  // Main smooth dark slate asphalt (68..444)
  ctx.fillStyle = '#252a33';
  ctx.fillRect(68, 0, 376, 512);

  // Subtle darker wheel-track lanes for realistic depth
  ctx.fillStyle = 'rgba(12, 15, 20, 0.22)';
  ctx.fillRect(130, 0, 72, 512);
  ctx.fillRect(310, 0, 72, 512);

  // Crisp subtle asphalt micro-grain
  for (let i = 0; i < 4200; i++) {
    const x = 70 + hash1(i * 1.17) * 372;
    const y = hash1(i * 2.31) * 512;
    const bright = hash1(i * 3.73) > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp solid white shoulder edge lines (Swiss standard!)
  ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
  ctx.fillRect(82, 0, 8, 512);
  ctx.fillRect(422, 0, 8, 512);

  // Crisp dashed white center line (2 dashes per 12m tile repeat)
  ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
  ctx.fillRect(252, 36, 8, 175);
  ctx.fillRect(252, 292, 8, 175);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createArchBannerTexture(label: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, 512, 128);

  // FormBuilder Signal Orange top/bottom glow borders
  ctx.fillStyle = '#fc6719';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 118, 512, 10);

  ctx.font = 'italic 800 44px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, 256, 76);

  ctx.font = '700 18px JetBrains Mono, monospace';
  ctx.fillStyle = '#ff9c63';
  ctx.fillText('FORMBUILDER · SWISS ALPS', 256, 104);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Zwift-style 3D Road & Alpine Corridor environment in Three.js:
 * - Dynamic curved 3D asphalt ribbon clamped along the real GPX route
 * - Authentic Swiss roadside guide posts (Leitpfosten)
 * - Stylized Zwift-style 3D alpine pine trees (below treeline) & granite boulders (high passes)
 * - Overhead glowing FormBuilder kilometer arches every 1.0 km
 */
export function createZwiftRoadWorld(): ZwiftRoadWorldRig {
  const root = new THREE.Group();
  root.visible = false;

  // 1. Dynamic Curved 3D Asphalt Road Ribbon (with smooth vertex alpha fade into horizon)
  const roadTex = createZwiftRoadTexture();
  const totalWidthHalf = ROAD_HALF_WIDTH + VERGE_WIDTH;
  const numVerts = (ROAD_SEGMENTS + 1) * 2;
  const roadPositions = new Float32Array(numVerts * 3);
  const roadUvs = new Float32Array(numVerts * 2);
  const roadColors = new Float32Array(numVerts * 4); // RGBA for distance fade!
  const roadIndices: number[] = [];

  for (let i = 0; i <= ROAD_SEGMENTS; i++) {
    const t = i / ROAD_SEGMENTS;
    const distOff = ROAD_START_M + t * (ROAD_END_M - ROAD_START_M);
    // Smooth fade out at both far ends so the 3D road blends seamlessly into the Alpine world
    let alpha = 1.0;
    if (distOff > 78) {
      alpha = Math.max(0, 1 - (distOff - 78) / (ROAD_END_M - 78));
    } else if (distOff < -18) {
      alpha = Math.max(0, 1 - (-18 - distOff) / (-18 - ROAD_START_M));
    }

    const v0 = i * 2;
    const v1 = v0 + 1;
    roadUvs[v0 * 2] = 0;
    roadUvs[v0 * 2 + 1] = 0;
    roadUvs[v1 * 2] = 1;
    roadUvs[v1 * 2 + 1] = 0;

    for (const v of [v0, v1]) {
      roadColors[v * 4] = 1;
      roadColors[v * 4 + 1] = 1;
      roadColors[v * 4 + 2] = 1;
      roadColors[v * 4 + 3] = alpha;
    }

    if (i < ROAD_SEGMENTS) {
      const next0 = (i + 1) * 2;
      const next1 = next0 + 1;
      roadIndices.push(v0, v1, next0, v1, next1, next0);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPositions, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
  roadGeo.setAttribute('color', new THREE.BufferAttribute(roadColors, 4));
  roadGeo.setIndex(roadIndices);

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex ?? undefined,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.06,
    transparent: true,
    vertexColors: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.frustumCulled = false;
  root.add(roadMesh);

  // 2. Swiss Guide Posts (Leitpfosten) — InstancedMesh (1 draw call!)
  const postGeo = new THREE.BoxGeometry(0.11, 0.95, 0.06);
  postGeo.translate(0, 0.475, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45, metalness: 0.08 });
  const postsMesh = new THREE.InstancedMesh(postGeo, postMat, MAX_POSTS);
  postsMesh.frustumCulled = false;
  root.add(postsMesh);

  const capGeo = new THREE.BoxGeometry(0.116, 0.16, 0.066);
  capGeo.translate(0, 0.82, 0);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xfc6719,
    emissive: 0x7c2d08,
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });
  const postCapsMesh = new THREE.InstancedMesh(capGeo, capMat, MAX_POSTS);
  postCapsMesh.frustumCulled = false;
  root.add(postCapsMesh);

  // 3. Stylized Zwift-Grade 3D Alpine Pine Trees (Trunk + 2 layered evergreen cones via InstancedMesh!)
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.2, 7);
  trunkGeo.translate(0, 1.1, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b3b24, roughness: 0.9 });
  const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, MAX_TREES);
  trunksMesh.frustumCulled = false;
  root.add(trunksMesh);

  const coneBotGeo = new THREE.ConeGeometry(1.75, 4.2, 8);
  coneBotGeo.translate(0, 3.6, 0);
  const pineMatBot = new THREE.MeshStandardMaterial({ color: 0x266335, roughness: 0.78 });
  const pinesBotMesh = new THREE.InstancedMesh(coneBotGeo, pineMatBot, MAX_TREES);
  pinesBotMesh.frustumCulled = false;
  root.add(pinesBotMesh);

  const coneTopGeo = new THREE.ConeGeometry(1.22, 3.3, 8);
  coneTopGeo.translate(0, 5.7, 0);
  const pineMatTop = new THREE.MeshStandardMaterial({ color: 0x337c42, roughness: 0.75 });
  const pinesTopMesh = new THREE.InstancedMesh(coneTopGeo, pineMatTop, MAX_TREES);
  pinesTopMesh.frustumCulled = false;
  root.add(pinesTopMesh);

  // 4. High-Altitude Alpine Granite Boulders (automatically replace trees above 1,850m!)
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  rockGeo.scale(1.25, 0.78, 1.1);
  rockGeo.translate(0, 0.55, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7b8490, roughness: 0.88, metalness: 0.06 });
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, MAX_ROCKS);
  rocksMesh.frustumCulled = false;
  root.add(rocksMesh);

  // 5. Overhead Glowing Zwift-Style FormBuilder Kilometer Arch!
  const archGroup = new THREE.Group();
  archGroup.visible = false;
  const archMatDark = new THREE.MeshPhysicalMaterial({
    color: 0x121722,
    roughness: 0.25,
    metalness: 0.6,
    clearcoat: 0.8,
  });
  const archMatOrange = new THREE.MeshStandardMaterial({
    color: 0xfc6719,
    emissive: 0xfc6719,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const archMatCyan = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  // Left & right carbon gantry pillars spanning outside the 6.8m road
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.55), archMatDark);
    pillar.position.set(side * 4.05, 2.6, 0);
    archGroup.add(pillar);

    const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.6, 0.6), archMatOrange);
    glowStrip.position.set(side * 3.82, 2.5, 0);
    archGroup.add(glowStrip);
  }

  // Overhead beam
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.05, 0.55), archMatDark);
  topBeam.position.set(0, 5.15, 0);
  archGroup.add(topBeam);

  const cyanRail = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.1, 0.6), archMatCyan);
  cyanRail.position.set(0, 4.62, 0);
  archGroup.add(cyanRail);

  let currentArchKm = -1;
  let archBannerTex: THREE.CanvasTexture | null = createArchBannerTexture('KM 1');
  const archBannerMat = new THREE.MeshBasicMaterial({
    map: archBannerTex ?? undefined,
    color: 0xffffff,
  });
  // Front & back banner planes so it reads cleanly approaching and looking back
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 0.9), archBannerMat);
  bannerFront.position.set(0, 5.15, -0.29);
  bannerFront.rotation.y = Math.PI; // Faces approaching rider (-Z camera looking toward +Z)
  archGroup.add(bannerFront);

  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 0.9), archBannerMat);
  bannerBack.position.set(0, 5.15, 0.29);
  archGroup.add(bannerBack);

  root.add(archGroup);

  // Reusable scratch objects (zero per-frame allocations)
  const samplePts: THREE.Vector3[] = Array.from({ length: ROAD_SEGMENTS + 1 }, () => new THREE.Vector3());
  const tmpPrev = new THREE.Vector3();
  const tmpNext = new THREE.Vector3();
  const tmpTangent = new THREE.Vector3();
  const tmpLeft = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpMatrix = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  const update = (input: ZwiftRoadUpdateInput) => {
    root.visible = input.visible;
    if (!input.visible || input.points.length < 2) return;

    const cosLat = Math.cos((input.riderLat * Math.PI) / 180);
    const baseDistM = input.simDistKm * 1000;

    // 1. Sample curved 3D road centerline along the real GPX route
    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const t = i / ROAD_SEGMENTS;
      const distOffM = ROAD_START_M + t * (ROAD_END_M - ROAD_START_M);
      const sampleKm = Math.max(0, (baseDistM + distOffM) / 1000);
      const rp = getEndlessRoutePosition(input.points, sampleKm).point;
      routeOffsetToLocal(rp.lat, rp.lng, rp.eleM, input, cosLat, samplePts[i]);
    }

    // Build ribbon vertices with smooth lateral normals & continuous distance-locked UVs
    const posAttr = roadGeo.getAttribute('position') as THREE.BufferAttribute;
    const uvAttr = roadGeo.getAttribute('uv') as THREE.BufferAttribute;

    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const p = samplePts[i];
      const pPrev = i > 0 ? samplePts[i - 1] : p;
      const pNext = i < ROAD_SEGMENTS ? samplePts[i + 1] : p;
      tmpTangent.subVectors(pNext, pPrev);
      if (tmpTangent.lengthSq() < 1e-6) {
        tmpTangent.set(0, 0, 1);
      } else {
        tmpTangent.normalize();
      }
      // Left vector = up × tangent (in Rider Local space: +Y × +Z = +X = Left!)
      tmpLeft.crossVectors(upVec, tmpTangent);
      if (tmpLeft.lengthSq() < 1e-6) {
        tmpLeft.set(1, 0, 0);
      } else {
        tmpLeft.normalize();
      }

      const v0 = i * 2;
      const v1 = v0 + 1;
      // Road sits right at y = p.y - 0.02 so bike tires sit cleanly ON TOP of asphalt!
      const roadY = p.y - 0.025;
      posAttr.setXYZ(v0, p.x + tmpLeft.x * totalWidthHalf, roadY, p.z + tmpLeft.z * totalWidthHalf);
      posAttr.setXYZ(v1, p.x - tmpLeft.x * totalWidthHalf, roadY, p.z - tmpLeft.z * totalWidthHalf);

      const t = i / ROAD_SEGMENTS;
      const absDistM = baseDistM + ROAD_START_M + t * (ROAD_END_M - ROAD_START_M);
      const vCoord = absDistM / 12.0; // 12m per asphalt texture repeat (exact tire speed match!)
      uvAttr.setXY(v0, 0, vCoord);
      uvAttr.setXY(v1, 1, vCoord);
    }
    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;

    // 2. Position Swiss Guide Posts (Leitpfosten) every 24m on both road edges
    const firstPostIdx = Math.max(0, Math.floor((baseDistM + ROAD_START_M + 10) / POST_SPACING_M));
    let postCount = 0;
    for (let step = 0; step < 12 && postCount < MAX_POSTS - 1; step++) {
      const idx = firstPostIdx + step;
      const postDistM = idx * POST_SPACING_M;
      const relM = postDistM - baseDistM;
      if (relM < ROAD_START_M + 8 || relM > ROAD_END_M - 18) continue;

      const rp = getEndlessRoutePosition(input.points, postDistM / 1000).point;
      const rp2 = getEndlessRoutePosition(input.points, (postDistM + 4) / 1000).point;
      routeOffsetToLocal(rp.lat, rp.lng, rp.eleM, input, cosLat, tmpPrev);
      routeOffsetToLocal(rp2.lat, rp2.lng, rp2.eleM, input, cosLat, tmpNext);
      tmpTangent.subVectors(tmpNext, tmpPrev).normalize();
      tmpLeft.crossVectors(upVec, tmpTangent).normalize();
      const yaw = Math.atan2(tmpTangent.x, tmpTangent.z);
      tmpQuat.setFromAxisAngle(upVec, yaw);
      tmpScale.set(1, 1, 1);

      for (const side of [-1, 1]) {
        tmpPos.set(
          tmpPrev.x + tmpLeft.x * side * (ROAD_HALF_WIDTH + 0.55),
          tmpPrev.y - 0.06,
          tmpPrev.z + tmpLeft.z * side * (ROAD_HALF_WIDTH + 0.55)
        );
        tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
        postsMesh.setMatrixAt(postCount, tmpMatrix);
        postCapsMesh.setMatrixAt(postCount, tmpMatrix);
        postCount++;
      }
    }
    postsMesh.count = postCount;
    postCapsMesh.count = postCount;
    postsMesh.instanceMatrix.needsUpdate = true;
    postCapsMesh.instanceMatrix.needsUpdate = true;

    // 3. Position Stylized Alpine Pine Trees (below treeline) & Granite Boulders (high Alpine)
    const firstTreeIdx = Math.max(0, Math.floor((baseDistM + ROAD_START_M + 6) / TREE_SPACING_M));
    let treeCount = 0;
    let rockCount = 0;
    for (let step = 0; step < 14; step++) {
      const idx = firstTreeIdx + step;
      const dM = idx * TREE_SPACING_M;
      const relM = dM - baseDistM;
      if (relM < ROAD_START_M + 6 || relM > ROAD_END_M - 12) continue;

      const rp = getEndlessRoutePosition(input.points, dM / 1000).point;
      const rp2 = getEndlessRoutePosition(input.points, (dM + 5) / 1000).point;
      routeOffsetToLocal(rp.lat, rp.lng, rp.eleM, input, cosLat, tmpPrev);
      routeOffsetToLocal(rp2.lat, rp2.lng, rp2.eleM, input, cosLat, tmpNext);
      tmpTangent.subVectors(tmpNext, tmpPrev).normalize();
      tmpLeft.crossVectors(upVec, tmpTangent).normalize();

      // Up to 2 props per side per slot
      for (const side of [-1, 1]) {
        for (let tier = 0; tier < 2; tier++) {
          const seed = idx * 17 + (side > 0 ? 3 : 9) + tier * 31;
          const r1 = hash1(seed);
          if (r1 < 0.34) continue; // Natural scenic gaps!

          const lateralDist = 7.2 + tier * 9.5 + hash1(seed + 1) * 7.5;
          const scale = 0.72 + hash1(seed + 2) * 0.65;
          const rotY = hash1(seed + 3) * Math.PI * 2;
          tmpQuat.setFromAxisAngle(upVec, rotY);

          tmpPos.set(
            tmpPrev.x + tmpLeft.x * side * lateralDist,
            tmpPrev.y - 0.35,
            tmpPrev.z + tmpLeft.z * side * lateralDist
          );

          // Elevation-aware Swiss Alps biome: Pine trees below ~1920m, granite boulders on high passes!
          const isHighAlpine = rp.eleM > 1920 || (rp.eleM > 1760 && r1 > 0.72);
          if (!isHighAlpine && treeCount < MAX_TREES) {
            tmpScale.set(scale, scale * (0.9 + hash1(seed + 4) * 0.35), scale);
            tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
            trunksMesh.setMatrixAt(treeCount, tmpMatrix);
            pinesBotMesh.setMatrixAt(treeCount, tmpMatrix);
            pinesTopMesh.setMatrixAt(treeCount, tmpMatrix);
            treeCount++;
          } else if (isHighAlpine && rockCount < MAX_ROCKS) {
            tmpScale.set(scale * 1.15, scale * 0.85, scale);
            tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
            rocksMesh.setMatrixAt(rockCount, tmpMatrix);
            rockCount++;
          }
        }
      }
    }
    trunksMesh.count = treeCount;
    pinesBotMesh.count = treeCount;
    pinesTopMesh.count = treeCount;
    trunksMesh.instanceMatrix.needsUpdate = true;
    pinesBotMesh.instanceMatrix.needsUpdate = true;
    pinesTopMesh.instanceMatrix.needsUpdate = true;

    rocksMesh.count = rockCount;
    rocksMesh.instanceMatrix.needsUpdate = true;

    // 4. Overhead Glowing FormBuilder Kilometer Arch (shows when within [-16m .. +110m] of each km!)
    const nearestKm = Math.max(1, Math.round(input.simDistKm));
    const archRelM = nearestKm * 1000 - baseDistM;
    if (archRelM >= -16 && archRelM <= 110) {
      archGroup.visible = true;
      if (nearestKm !== currentArchKm) {
        currentArchKm = nearestKm;
        archBannerTex?.dispose();
        archBannerTex = createArchBannerTexture(`KM ${nearestKm}`);
        archBannerMat.map = archBannerTex;
        archBannerMat.needsUpdate = true;
      }
      const rpArch = getEndlessRoutePosition(input.points, nearestKm).point;
      const rpArchNext = getEndlessRoutePosition(input.points, nearestKm + 0.008).point;
      routeOffsetToLocal(rpArch.lat, rpArch.lng, rpArch.eleM, input, cosLat, tmpPrev);
      routeOffsetToLocal(rpArchNext.lat, rpArchNext.lng, rpArchNext.eleM, input, cosLat, tmpNext);
      tmpTangent.subVectors(tmpNext, tmpPrev).normalize();
      archGroup.position.set(tmpPrev.x, tmpPrev.y - 0.05, tmpPrev.z);
      archGroup.rotation.y = Math.atan2(tmpTangent.x, tmpTangent.z);
    } else {
      archGroup.visible = false;
    }
  };

  const dispose = () => {
    roadTex?.dispose();
    archBannerTex?.dispose();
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
