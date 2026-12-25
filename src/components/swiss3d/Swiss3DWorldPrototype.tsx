import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera, Car, Trees, Wind } from 'lucide-react';
import type { VirtualRoute } from '../../types/cycling';
import { getEndlessRoutePosition } from '../../services/routes/routeMath';
import { createProCyclistRig, type RiderPosture } from './cyclistModel';
import { createCoachCarRig } from './coachCarModel';

const CESIUM_VERSION = '1.148.1';
const CESIUM_CDN_BASE = `https://cesium.com/downloads/cesiumjs/releases/${CESIUM_VERSION}/Build/Cesium/`;

// Official free swisstopo Open Government Data (OGD) 3D endpoints — no API key required
const SWISSTOPO_TERRAIN_URL = 'https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/';
const SWISSTOPO_BUILDINGS_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json';
const SWISSTOPO_STRUCTURES_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.swisstlm3d.3d/v1/tileset.json';
const SWISSTOPO_VEGETATION_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json';
const SWISSTOPO_SWISSIMAGE_URL =
  'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg';

export type Swiss3DCameraMode = 'chase' | 'aero' | 'heli';

export interface Swiss3DWorldPrototypeProps {
  route: VirtualRoute;
  currentDistanceKm: number;
  currentGradePct: number;
  speedKmh: number;
  cadenceRpm: number;
  powerWatts: number;
  isRunning: boolean;
  coachSpeaking: boolean;
  coachBannerText?: string | null;
  height: string | number;
}

let cesiumLoaderPromise: Promise<any> | null = null;

function loadCesiumFromCdn(): Promise<any> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser-Umgebung erforderlich.'));
  }
  const w = window as any;
  if (w.Cesium) return Promise.resolve(w.Cesium);
  if (cesiumLoaderPromise) return cesiumLoaderPromise;

  cesiumLoaderPromise = new Promise((resolve, reject) => {
    w.CESIUM_BASE_URL = CESIUM_CDN_BASE;

    if (!document.getElementById('fb-cesium-css')) {
      const link = document.createElement('link');
      link.id = 'fb-cesium-css';
      link.rel = 'stylesheet';
      link.href = `${CESIUM_CDN_BASE}Widgets/widgets.css`;
      document.head.appendChild(link);
    }

    const existing = document.getElementById('fb-cesium-js') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve((window as any).Cesium));
      existing.addEventListener('error', () => reject(new Error('CesiumJS konnte nicht geladen werden.')));
      return;
    }

    const script = document.createElement('script');
    script.id = 'fb-cesium-js';
    script.src = `${CESIUM_CDN_BASE}Cesium.js`;
    script.async = true;
    script.onload = () => {
      if ((window as any).Cesium) {
        resolve((window as any).Cesium);
      } else {
        cesiumLoaderPromise = null;
        reject(new Error('CesiumJS wurde geladen, ist aber nicht verfügbar.'));
      }
    };
    script.onerror = () => {
      cesiumLoaderPromise = null;
      reject(new Error('CesiumJS CDN nicht erreichbar.'));
    };
    document.head.appendChild(script);
  });

  return cesiumLoaderPromise;
}

function computeBearingRad(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return Math.atan2(y, x);
}

function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const Swiss3DWorldPrototype: React.FC<Swiss3DWorldPrototypeProps> = ({
  route,
  currentDistanceKm,
  currentGradePct,
  speedKmh,
  cadenceRpm,
  powerWatts,
  isRunning,
  coachSpeaking,
  coachBannerText,
  height,
}) => {
  const cesiumHostRef = useRef<HTMLDivElement | null>(null);
  const threeHostRef = useRef<HTMLDivElement | null>(null);

  const [loadingMsg, setLoadingMsg] = useState<string | null>('Lade swisstopo 3D-Schweiz...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<Swiss3DCameraMode>('chase');
  const [showTrees, setShowTrees] = useState<boolean>(false);
  const [posture, setPosture] = useState<RiderPosture>('hoods');
  const [coachCarAlongside, setCoachCarAlongside] = useState<boolean>(false);
  const [manualCoachCarUntil, setManualCoachCarUntil] = useState<number>(0);

  // Live telemetry ref so the 60 FPS animation loop reads fresh values without re-mounting WebGL
  const liveRef = useRef({
    route,
    currentDistanceKm,
    currentGradePct,
    speedKmh,
    cadenceRpm,
    powerWatts,
    isRunning,
    coachActive: coachSpeaking,
    cameraMode,
  });

  useEffect(() => {
    liveRef.current = {
      route,
      currentDistanceKm,
      currentGradePct,
      speedKmh,
      cadenceRpm,
      powerWatts,
      isRunning,
      coachActive: coachSpeaking || Date.now() < manualCoachCarUntil,
      cameraMode,
    };
  }, [
    route,
    currentDistanceKm,
    currentGradePct,
    speedKmh,
    cadenceRpm,
    powerWatts,
    isRunning,
    coachSpeaking,
    manualCoachCarUntil,
    cameraMode,
  ]);

  // Clear manual coach car demo timer automatically
  useEffect(() => {
    if (manualCoachCarUntil <= Date.now()) return;
    const ms = manualCoachCarUntil - Date.now() + 50;
    const t = window.setTimeout(() => setManualCoachCarUntil(0), ms);
    return () => window.clearTimeout(t);
  }, [manualCoachCarUntil]);

  // Cesium viewer + vegetation tileset refs for dynamic toggles & route updates
  const viewerRef = useRef<any>(null);
  const routeEntityRef = useRef<any>(null);
  const vegetationTilesetRef = useRef<any>(null);

  // Toggle optional swisstopo 3D vegetation layer lazily
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = (window as any).Cesium;
    if (!viewer || !Cesium) return;

    let cancelled = false;
    const syncTrees = async () => {
      if (showTrees) {
        if (!vegetationTilesetRef.current) {
          try {
            const veg = await Cesium.Cesium3DTileset.fromUrl(SWISSTOPO_VEGETATION_URL, {
              maximumScreenSpaceError: 36,
              skipLevelOfDetail: true,
              loadSiblings: false,
              cullWithChildrenBounds: true,
              cullRequestsWhileMoving: true,
              cullRequestsWhileMovingMultiplier: 80,
              dynamicScreenSpaceError: true,
              dynamicScreenSpaceErrorDensity: 0.008,
              dynamicScreenSpaceErrorFactor: 24,
              foveatedScreenSpaceError: true,
              foveatedConeSize: 0.25,
              backFaceCulling: true,
              cacheBytes: 64 * 1024 * 1024,
            });
            if (cancelled || viewer.isDestroyed()) return;
            viewer.scene.primitives.add(veg);
            vegetationTilesetRef.current = veg;
          } catch {
            // Optional vegetation layer failed — keep buildings & terrain intact
          }
        } else {
          vegetationTilesetRef.current.show = true;
        }
      } else if (vegetationTilesetRef.current) {
        vegetationTilesetRef.current.show = false;
      }
    };
    void syncTrees();
    return () => {
      cancelled = true;
    };
  }, [showTrees]);

  // Update glowing 3D route polyline whenever selected route changes
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = (window as any).Cesium;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    if (routeEntityRef.current) {
      viewer.entities.remove(routeEntityRef.current);
      routeEntityRef.current = null;
    }

    if (route.points.length >= 2) {
      const step = route.points.length > 900 ? Math.ceil(route.points.length / 900) : 1;
      const flatCoords: number[] = [];
      for (let i = 0; i < route.points.length; i += step) {
        flatCoords.push(route.points[i].lng, route.points[i].lat);
      }
      const last = route.points[route.points.length - 1];
      flatCoords.push(last.lng, last.lat);

      routeEntityRef.current = viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(flatCoords),
          width: 7,
          clampToGround: true,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.28,
            taperPower: 1.0,
            color: Cesium.Color.fromCssColorString('#fc6719'),
          }),
        },
      });
    }
  }, [route]);

  // Initialize CesiumJS (swisstopo 3D world) + synchronized Three.js overlay (Cyclist & Coach Car)
  useEffect(() => {
    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let threeRenderer: THREE.WebGLRenderer | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    let cyclist: ReturnType<typeof createProCyclistRig> | null = null;
    let coachCar: ReturnType<typeof createCoachCarRig> | null = null;

    const init = async () => {
      try {
        setErrorMsg(null);
        setLoadingMsg('Lade 3D-Engine (CesiumJS + swisstopo)...');
        const Cesium = await loadCesiumFromCdn();
        if (disposed || !cesiumHostRef.current || !threeHostRef.current) return;

        // 1. Create Cesium Viewer with NO Cesium Ion dependency
        const viewer = new Cesium.Viewer(cesiumHostRef.current, {
          baseLayer: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          baseLayerPicker: false,
          navigationHelpButton: false,
          animation: false,
          timeline: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          vrButton: false,
          shadows: false,
          shouldAnimate: false,
          useDefaultRenderLoop: false,
          requestRenderMode: false,
          contextOptions: {
            webgl: {
              alpha: false,
              antialias: true,
              powerPreference: 'high-performance',
            },
          },
        });
        viewerRef.current = viewer;

        // Hide default Cesium credit clutter cleanly (we show our own © swisstopo badge)
        if (viewer.cesiumWidget?.creditContainer) {
          viewer.cesiumWidget.creditContainer.style.display = 'none';
        }

        // Disable user mouse drag fighting our chase camera
        const ctrl = viewer.scene.screenSpaceCameraController;
        ctrl.enableRotate = false;
        ctrl.enableTranslate = false;
        ctrl.enableZoom = false;
        ctrl.enableTilt = false;
        ctrl.enableLook = false;

        // Crisp sunny Alpine morning lighting (always bright even during late evening indoor rides)
        viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-07-15T09:30:00Z');
        viewer.scene.globe.enableLighting = false;
        viewer.scene.globe.depthTestAgainstTerrain = true;
        viewer.scene.fog.enabled = true;
        viewer.scene.fog.density = 0.00018;
        viewer.scene.skyAtmosphere.brightnessShift = 0.08;
        viewer.scene.skyAtmosphere.saturationShift = 0.1;

        // Imagery Layer 1: OSM global fallback (outside Swiss borders)
        try {
          viewer.imageryLayers.addImageryProvider(
            new Cesium.OpenStreetMapImageryProvider({
              url: 'https://tile.openstreetmap.org/',
            })
          );
        } catch {
          // Ignore fallback OSM error
        }

        // Imagery Layer 2: swisstopo SWISSIMAGE 10 cm orthophoto over Switzerland
        const swissRect = Cesium.Rectangle.fromDegrees(5.85, 45.75, 10.65, 47.88);
        viewer.imageryLayers.addImageryProvider(
          new Cesium.UrlTemplateImageryProvider({
            url: SWISSTOPO_SWISSIMAGE_URL,
            maximumLevel: 19,
            rectangle: swissRect,
            credit: '© swisstopo',
          })
        );

        // Load swisstopo swissALTI3D Quantized-Mesh Terrain
        setLoadingMsg('Streame swisstopo Alpen-Terrain & 3D-Häuser...');
        try {
          const terrain = await Cesium.CesiumTerrainProvider.fromUrl(SWISSTOPO_TERRAIN_URL, {
            requestVertexNormals: true,
          });
          if (!disposed && !viewer.isDestroyed()) {
            viewer.terrainProvider = terrain;
          }
        } catch {
          // Fallback to ellipsoid if terrain endpoint temporarily unavailable
        }

        // Load swisstopo swissBUILDINGS3D — 100% SOLID OPAQUE + strict view-frustum & distance culling!
        try {
          const buildings = await Cesium.Cesium3DTileset.fromUrl(SWISSTOPO_BUILDINGS_URL, {
            maximumScreenSpaceError: 32,
            skipLevelOfDetail: true,
            baseScreenSpaceError: 1024,
            skipScreenSpaceErrorFactor: 16,
            skipLevels: 1,
            loadSiblings: false,
            cullWithChildrenBounds: true,
            cullRequestsWhileMoving: true,
            cullRequestsWhileMovingMultiplier: 80.0,
            dynamicScreenSpaceError: true,
            dynamicScreenSpaceErrorDensity: 0.008,
            dynamicScreenSpaceErrorFactor: 24.0,
            dynamicScreenSpaceErrorHeightFalloff: 0.25,
            foveatedScreenSpaceError: true,
            foveatedConeSize: 0.25,
            foveatedMinimumScreenSpaceErrorRelaxation: 0.0,
            backFaceCulling: true,
            cacheBytes: 96 * 1024 * 1024,
          });
          if (!disposed && !viewer.isDestroyed()) {
            // Solid opaque Swiss Alpine architecture shader: terracotta/slate roofs, sunlit walls, 550m cutoff
            if (Cesium.CustomShader && Cesium.LightingModel) {
              try {
                buildings.customShader = new Cesium.CustomShader({
                  lightingModel: Cesium.LightingModel.UNLIT,
                  fragmentShaderText: `
                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                      float camDist = length(fsInput.attributes.positionEC);
                      if (camDist > 560.0) {
                        discard;
                      }
                      vec3 upWC = normalize(fsInput.attributes.positionWC);
                      vec3 normalWC = normalize(czm_inverseViewRotation * fsInput.attributes.normalEC);
                      float upDot = dot(normalWC, upWC);

                      // Crisp sunny Alpine directional lighting
                      vec3 sunDir = normalize(vec3(0.45, 0.55, 0.70));
                      float sunLight = 0.58 + 0.42 * max(dot(normalWC, sunDir), 0.0);

                      vec3 baseColor;
                      if (upDot > 0.94) {
                        // Flat modern roof -> dark alpine gravel/slate
                        baseColor = vec3(0.36, 0.39, 0.43);
                      } else if (upDot > 0.42) {
                        // Pitched Swiss roof -> warm terracotta / chalet shingle
                        baseColor = vec3(0.50, 0.27, 0.21);
                      } else {
                        // Solid sunlit Swiss facade wall (subtle floor bands, 100% opaque!)
                        float floorBand = smoothstep(0.46, 0.54, fract(length(fsInput.attributes.positionWC) * 0.33));
                        baseColor = mix(vec3(0.89, 0.86, 0.80), vec3(0.82, 0.79, 0.73), floorBand * 0.22);
                      }

                      // Soft atmospheric haze blend near 560m horizon cutoff
                      float haze = smoothstep(320.0, 560.0, camDist);
                      vec3 hazeColor = vec3(0.74, 0.82, 0.90);
                      material.diffuse = mix(baseColor * sunLight, hazeColor, haze * 0.55);
                      material.alpha = 1.0;
                    }
                  `,
                });
              } catch {
                // Guaranteed 100% opaque fallback style (alpha = 1.0 so buildings are never see-through!)
                buildings.style = new Cesium.Cesium3DTileStyle({
                  color: "rgb(232, 226, 214)",
                });
              }
            } else {
              buildings.style = new Cesium.Cesium3DTileStyle({
                color: "rgb(232, 226, 214)",
              });
            }
            viewer.scene.primitives.add(buildings);
          }
        } catch {
          // Non-fatal if buildings tileset temporarily unreachable
        }

        // Load swisstopo bridges & cablecars (swisstlm3d) with matching strict culling
        try {
          const structures = await Cesium.Cesium3DTileset.fromUrl(SWISSTOPO_STRUCTURES_URL, {
            maximumScreenSpaceError: 32,
            skipLevelOfDetail: true,
            loadSiblings: false,
            cullWithChildrenBounds: true,
            cullRequestsWhileMoving: true,
            cullRequestsWhileMovingMultiplier: 80.0,
            dynamicScreenSpaceError: true,
            dynamicScreenSpaceErrorDensity: 0.008,
            dynamicScreenSpaceErrorFactor: 20.0,
            foveatedScreenSpaceError: true,
            backFaceCulling: true,
            cacheBytes: 48 * 1024 * 1024,
          });
          if (!disposed && !viewer.isDestroyed()) {
            viewer.scene.primitives.add(structures);
          }
        } catch {
          // Non-fatal
        }

        // Add initial glowing 3D route polyline
        const initRoute = liveRef.current.route;
        if (initRoute.points.length >= 2 && !disposed && !viewer.isDestroyed()) {
          const step = initRoute.points.length > 900 ? Math.ceil(initRoute.points.length / 900) : 1;
          const flatCoords: number[] = [];
          for (let i = 0; i < initRoute.points.length; i += step) {
            flatCoords.push(initRoute.points[i].lng, initRoute.points[i].lat);
          }
          const last = initRoute.points[initRoute.points.length - 1];
          flatCoords.push(last.lng, last.lat);

          routeEntityRef.current = viewer.entities.add({
            polyline: {
              positions: Cesium.Cartesian3.fromDegreesArray(flatCoords),
              width: 7,
              clampToGround: true,
              material: new Cesium.PolylineGlowMaterialProperty({
                glowPower: 0.28,
                taperPower: 1.0,
                color: Cesium.Color.fromCssColorString('#fc6719'),
              }),
            },
          });
        }

        // 2. Setup synchronized transparent Three.js scene for Rider & Coach Team Car
        const host = threeHostRef.current;
        const initW = Math.max(1, host.clientWidth);
        const initH = Math.max(1, host.clientHeight);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(58, initW / initH, 0.2, 400);

        threeRenderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
        });
        threeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        threeRenderer.setSize(initW, initH);
        threeRenderer.outputColorSpace = THREE.SRGBColorSpace;
        threeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        threeRenderer.toneMappingExposure = 1.18;
        host.innerHTML = '';
        host.appendChild(threeRenderer.domElement);

        // Bake procedural Alpine Sky IBL environment map so carbon clearcoat, helmet, sunglasses & Team Car gleam!
        const pmremGen = new THREE.PMREMGenerator(threeRenderer);
        const envScene = new THREE.Scene();
        const skyDome = new THREE.Mesh(
          new THREE.SphereGeometry(20, 16, 12),
          new THREE.MeshBasicMaterial({ color: 0x93c5fd, side: THREE.BackSide })
        );
        envScene.add(skyDome);
        const sunDisc = new THREE.Mesh(
          new THREE.SphereGeometry(3.2, 12, 10),
          new THREE.MeshBasicMaterial({ color: 0xfffbeb })
        );
        sunDisc.position.set(10, 14, 8);
        envScene.add(sunDisc);
        const groundPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(40, 40),
          new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide })
        );
        groundPlane.rotation.x = -Math.PI / 2;
        groundPlane.position.y = -4;
        envScene.add(groundPlane);
        envTarget = pmremGen.fromScene(envScene, 0.04);
        scene.environment = envTarget.texture;
        pmremGen.dispose();
        skyDome.geometry.dispose();
        (skyDome.material as THREE.Material).dispose();
        sunDisc.geometry.dispose();
        (sunDisc.material as THREE.Material).dispose();
        groundPlane.geometry.dispose();
        (groundPlane.material as THREE.Material).dispose();

        // Crisp Alpine daylight studio lighting for rider & team car
        const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.15);
        scene.add(hemiLight);

        const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.35);
        sunLight.position.set(12, 22, 10);
        scene.add(sunLight);

        const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.9);
        rimLight.position.set(-10, 7, -14);
        scene.add(rimLight);

        cyclist = createProCyclistRig();
        scene.add(cyclist.root);

        coachCar = createCoachCarRig();
        scene.add(coachCar.root);

        resizeObserver = new ResizeObserver(() => {
          if (!threeHostRef.current || !threeRenderer) return;
          const w = Math.max(1, threeHostRef.current.clientWidth);
          const h = Math.max(1, threeHostRef.current.clientHeight);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          threeRenderer.setSize(w, h);
        });
        resizeObserver.observe(host);

        setLoadingMsg(null);

        // 3. Synchronized 60 FPS Ride & Camera Loop
        let simDistKm = liveRef.current.currentDistanceKm;
        let smoothHeading = 0;
        let headingInitialized = false;
        let smoothGroundH = liveRef.current.route.points[0]?.eleM ?? 600;
        let smoothPitch = 0;
        let lastFrameTime = performance.now();
        let lastPostureReport: RiderPosture = 'hoods';
        let lastCarAlongside = false;

        // Reusable Cesium scratch objects
        const enuToFixed = new Cesium.Matrix4();
        const fixedToEnu = new Cesium.Matrix4();
        const camPosLocalEnu = new Cesium.Cartesian3();
        const camTargetLocalEnu = new Cesium.Cartesian3();
        const camPosWorld = new Cesium.Cartesian3();
        const camTargetWorld = new Cesium.Cartesian3();
        const camDirWorld = new Cesium.Cartesian3();
        const camUpWorld = new Cesium.Cartesian3();
        const camRightWorld = new Cesium.Cartesian3();
        const camPosEnuCheck = new Cesium.Cartesian3();
        const camTargetEnuCheck = new Cesium.Cartesian3();
        const camUpEnuCheck = new Cesium.Cartesian3();
        const camLookAheadWorld = new Cesium.Cartesian3();

        const tick = (now: number) => {
          if (disposed || viewer.isDestroyed()) return;
          const dt = Math.min(0.08, Math.max(0.001, (now - lastFrameTime) / 1000));
          lastFrameTime = now;

          const st = liveRef.current;
          const pts = st.route.points;

          if (pts.length >= 2) {
            // Smooth continuous distance advancement between 1s telemetry ticks
            if (st.isRunning && st.speedKmh > 0.2) {
              simDistKm += (st.speedKmh / 3600) * dt;
            }
            const distDiff = st.currentDistanceKm - simDistKm;
            if (Math.abs(distDiff) > 0.15 || !st.isRunning) {
              simDistKm = st.currentDistanceKm;
            } else {
              simDistKm += distDiff * Math.min(1, dt * 3.5);
            }

            const posNow = getEndlessRoutePosition(pts, simDistKm).point;
            const posAhead = getEndlessRoutePosition(pts, simDistKm + 0.025).point;

            const targetHeading = computeBearingRad(
              posNow.lat,
              posNow.lng,
              posAhead.lat,
              posAhead.lng
            );

            let turnRate = 0;
            if (!headingInitialized) {
              smoothHeading = targetHeading;
              headingInitialized = true;
            } else {
              const deltaH = shortestAngleDelta(smoothHeading, targetHeading);
              const stepH = deltaH * Math.min(1, dt * 4.5);
              smoothHeading += stepH;
              turnRate = stepH / dt;
            }

            // Sample real swisstopo terrain height beneath rider (smoothly damped)
            const carto = Cesium.Cartographic.fromDegrees(posNow.lng, posNow.lat);
            const sampledH = viewer.scene.globe.getHeight(carto);
            const targetH =
              typeof sampledH === 'number' && Number.isFinite(sampledH)
                ? sampledH
                : posNow.eleM;
            if (Math.abs(targetH - smoothGroundH) > 45) {
              smoothGroundH = targetH;
            } else {
              smoothGroundH += (targetH - smoothGroundH) * Math.min(1, dt * 7);
            }

            const targetPitch = Math.atan(
              Math.max(-14, Math.min(18, st.currentGradePct)) / 100
            );
            smoothPitch += (targetPitch - smoothPitch) * Math.min(1, dt * 4);

            // Compute Rider Local Orthonormal Basis in ENU (+X=East, +Y=North, +Z=Up):
            // Z_local = forward along road, X_local = rider's left, Y_local = road normal UP
            const sinH = Math.sin(smoothHeading);
            const cosH = Math.cos(smoothHeading);
            const sinP = Math.sin(smoothPitch);
            const cosP = Math.cos(smoothPitch);

            const zx = sinH * cosP;
            const zy = cosH * cosP;
            const zz = sinP;

            const xx = -cosH;
            const xy = sinH;
            const xz = 0;

            // y = z × x
            const yx = zy * xz - zz * xy;
            const yy = zz * xx - zx * xz;
            const yz = zx * xy - zy * xx;

            // Build ECEF <-> ENU transform anchored right at rider's tire contact point
            const riderEcef = Cesium.Cartesian3.fromDegrees(
              posNow.lng,
              posNow.lat,
              smoothGroundH + 0.08
            );
            Cesium.Transforms.eastNorthUpToFixedFrame(riderEcef, Cesium.Ellipsoid.WGS84, enuToFixed);
            Cesium.Matrix4.inverseTransformation(enuToFixed, fixedToEnu);

            // Choose camera offset in Rider Local coordinates (x=left, y=up, z=forward)
            let cX = 0;
            let cY = 2.45;
            let cZ = -6.3;
            let tX = 0;
            let tY = 1.25;
            let tZ = 10.5;

            if (st.cameraMode === 'aero') {
              cX = -0.85;
              cY = 1.55;
              cZ = -4.2;
              tX = 0.25;
              tY = 1.05;
              tZ = 9.0;
            } else if (st.cameraMode === 'heli') {
              cX = -4.5;
              cY = 15.5;
              cZ = -24.0;
              tX = 0;
              tY = 1.2;
              tZ = 18.0;
            } else if (lastCarAlongside) {
              // Subtle cinematic pan slightly left when Coach Team Car pulls up beside you!
              cX = 0.85;
              cY = 2.55;
              cZ = -7.0;
              tX = 0.65;
              tY = 1.2;
              tZ = 8.5;
            }

            // Convert camera & target from Rider Local -> ENU -> ECEF
            camPosLocalEnu.x = cX * xx + cY * yx + cZ * zx;
            camPosLocalEnu.y = cX * xy + cY * yy + cZ * zy;
            camPosLocalEnu.z = cX * xz + cY * yz + cZ * zz;

            camTargetLocalEnu.x = tX * xx + tY * yx + tZ * zx;
            camTargetLocalEnu.y = tX * xy + tY * yy + tZ * zy;
            camTargetLocalEnu.z = tX * xz + tY * yz + tZ * zz;

            Cesium.Matrix4.multiplyByPoint(enuToFixed, camPosLocalEnu, camPosWorld);
            Cesium.Matrix4.multiplyByPoint(enuToFixed, camTargetLocalEnu, camTargetWorld);

            // Ensure camera stays safely above swisstopo terrain on steep crests/hairpins
            const camCarto = Cesium.Cartographic.fromCartesian(camPosWorld);
            const camTerrainH = viewer.scene.globe.getHeight(camCarto);
            if (
              typeof camTerrainH === 'number' &&
              Number.isFinite(camTerrainH) &&
              camCarto.height < camTerrainH + 1.1
            ) {
              camCarto.height = camTerrainH + 1.1;
              Cesium.Cartesian3.fromRadians(
                camCarto.longitude,
                camCarto.latitude,
                camCarto.height,
                Cesium.Ellipsoid.WGS84,
                camPosWorld
              );
            }

            // Point Cesium camera accurately
            Cesium.Cartesian3.subtract(camTargetWorld, camPosWorld, camDirWorld);
            Cesium.Cartesian3.normalize(camDirWorld, camDirWorld);
            Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(camPosWorld, camUpWorld);
            Cesium.Cartesian3.cross(camDirWorld, camUpWorld, camRightWorld);
            Cesium.Cartesian3.normalize(camRightWorld, camRightWorld);
            Cesium.Cartesian3.cross(camRightWorld, camDirWorld, camUpWorld);
            Cesium.Cartesian3.normalize(camUpWorld, camUpWorld);

            viewer.camera.setView({
              destination: camPosWorld,
              orientation: {
                direction: camDirWorld,
                up: camUpWorld,
              },
            });

            // Render Cesium first in lockstep so Three.js uses the exact same painted frame
            viewer.resize();
            viewer.render();

            // Mirror Cesium's EXACT resulting camera into Three.js Rider Local Frame!
            const cesiumCam = viewer.camera;
            if (cesiumCam.frustum?.fovy) {
              const nextFovDeg = THREE.MathUtils.radToDeg(cesiumCam.frustum.fovy);
              if (Math.abs(camera.fov - nextFovDeg) > 0.05) {
                camera.fov = nextFovDeg;
                camera.updateProjectionMatrix();
              }
            }

            Cesium.Cartesian3.add(
              cesiumCam.positionWC,
              Cesium.Cartesian3.multiplyByScalar(cesiumCam.directionWC, 12, camLookAheadWorld),
              camLookAheadWorld
            );
            Cesium.Matrix4.multiplyByPoint(fixedToEnu, cesiumCam.positionWC, camPosEnuCheck);
            Cesium.Matrix4.multiplyByPoint(fixedToEnu, camLookAheadWorld, camTargetEnuCheck);
            Cesium.Matrix4.multiplyByPointAsVector(fixedToEnu, cesiumCam.upWC, camUpEnuCheck);

            camera.position.set(
              camPosEnuCheck.x * xx + camPosEnuCheck.y * xy + camPosEnuCheck.z * xz,
              camPosEnuCheck.x * yx + camPosEnuCheck.y * yy + camPosEnuCheck.z * yz,
              camPosEnuCheck.x * zx + camPosEnuCheck.y * zy + camPosEnuCheck.z * zz
            );
            camera.up
              .set(
                camUpEnuCheck.x * xx + camUpEnuCheck.y * xy + camUpEnuCheck.z * xz,
                camUpEnuCheck.x * yx + camUpEnuCheck.y * yy + camUpEnuCheck.z * yz,
                camUpEnuCheck.x * zx + camUpEnuCheck.y * zy + camUpEnuCheck.z * zz
              )
              .normalize();
            camera.lookAt(
              camTargetEnuCheck.x * xx + camTargetEnuCheck.y * xy + camTargetEnuCheck.z * xz,
              camTargetEnuCheck.x * yx + camTargetEnuCheck.y * yy + camTargetEnuCheck.z * yz,
              camTargetEnuCheck.x * zx + camTargetEnuCheck.y * zy + camTargetEnuCheck.z * zz
            );

            // Animate 3D Cyclist (live cadence, speed, Aero Tuck, Standing Climb, corner lean)
            if (cyclist) {
              const nextPosture = cyclist.update({
                dt,
                speedKmh: st.isRunning ? st.speedKmh : 0,
                cadenceRpm: st.isRunning ? st.cadenceRpm : 0,
                powerWatts: st.powerWatts,
                gradePct: st.currentGradePct,
                turnRateRadPerSec: turnRate,
              });
              if (nextPosture !== lastPostureReport) {
                lastPostureReport = nextPosture;
                setPosture(nextPosture);
              }
            }

            // Animate 3D Coach Team Car (pulls alongside whenever Coach announces!)
            if (coachCar) {
              const carState = coachCar.update(
                dt,
                st.isRunning ? st.speedKmh : 0,
                st.coachActive
              );
              if (carState.alongside !== lastCarAlongside) {
                lastCarAlongside = carState.alongside;
                setCoachCarAlongside(carState.alongside);
              }
            }

            if (threeRenderer) {
              threeRenderer.render(scene, camera);
            }
          }

          rafId = window.requestAnimationFrame(tick);
        };

        rafId = window.requestAnimationFrame(tick);
      } catch (err: any) {
        if (!disposed) {
          setLoadingMsg(null);
          setErrorMsg(err?.message || 'Swiss 3D-Welt konnte nicht initialisiert werden.');
        }
      }
    };

    void init();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      cyclist?.dispose();
      coachCar?.dispose();
      envTarget?.dispose();
      threeRenderer?.dispose();
      vegetationTilesetRef.current = null;
      routeEntityRef.current = null;
      if (viewerRef.current && !viewerRef.current.isDestroyed()) {
        viewerRef.current.destroy();
      }
      viewerRef.current = null;
    };
  }, []);

  const postureMeta =
    posture === 'aero'
      ? { label: 'AERO-TUCK', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)', border: 'rgba(56, 189, 248, 0.5)' }
      : posture === 'climb'
      ? { label: 'WIEGETRITT', color: '#fc6719', bg: 'rgba(252, 103, 25, 0.18)', border: 'rgba(252, 103, 25, 0.55)' }
      : { label: 'OBERLENKER', color: '#cbd5e1', bg: 'rgba(14, 16, 20, 0.84)', border: 'rgba(255, 255, 255, 0.15)' };

  return (
    <div style={{ position: 'relative', height, width: '100%', background: '#0e1014', overflow: 'hidden' }}>
      {/* Layer 1: swisstopo 3D Switzerland (Terrain, SWISSIMAGE, 3D Buildings, Bridges, Trees) */}
      <div
        ref={cesiumHostRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />

      {/* Layer 2: Synchronized Three.js 3D Cyclist & Coach Team Car */}
      <div
        ref={threeHostRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 4,
        }}
      />

      {/* Loading / Error State */}
      {loadingMsg && (
        <div
          className="mono"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 16,
            padding: '10px 18px',
            borderRadius: 12,
            background: 'rgba(14, 16, 20, 0.92)',
            border: '1px solid rgba(252, 103, 25, 0.5)',
            color: '#f8fafc',
            fontSize: 12.5,
            boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
          }}
        >
          🇨🇭 {loadingMsg}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 16,
            padding: '14px 18px',
            borderRadius: 12,
            background: 'rgba(24, 12, 14, 0.94)',
            border: '1px solid rgba(239, 68, 68, 0.5)',
            color: '#fca5a5',
            fontSize: 12.5,
            maxWidth: 'min(420px, 88%)',
            textAlign: 'center',
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Coach Team Car Live Broadcast Badge (appears when Coach Car pulls alongside!) */}
      {coachCarAlongside && (
        <div
          className="mono"
          style={{
            position: 'absolute',
            bottom: 62,
            left: 14,
            zIndex: 15,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 12px',
            borderRadius: 10,
            background: 'linear-gradient(135deg, rgba(14, 16, 20, 0.92), rgba(14, 34, 48, 0.92))',
            border: '1px solid rgba(56, 189, 248, 0.6)',
            boxShadow: '0 8px 24px rgba(56, 189, 248, 0.22)',
            color: '#e0f2fe',
            fontSize: 11.5,
            fontWeight: 700,
            maxWidth: 'min(360px, 60vw)',
          }}
        >
          <Car size={15} color="#38bdf8" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {coachBannerText ? 'TEAMWAGEN · COACH FUNKT LIVE' : 'COACH TEAMWAGEN NEBEN DIR'}
          </span>
        </div>
      )}

      {/* Compact Swiss 3D Controls & Live Posture Pill (Bottom-Right, FormBuilder Broadcast Style) */}
      <div
        style={{
          position: 'absolute',
          bottom: 12,
          right: 12,
          zIndex: 15,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          maxWidth: 'calc(100% - 24px)',
        }}
      >
        {/* Live Rider Posture Indicator */}
        <span
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '5px 9px',
            borderRadius: 9,
            background: postureMeta.bg,
            border: `1px solid ${postureMeta.border}`,
            backdropFilter: 'blur(10px)',
            color: postureMeta.color,
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.05em',
          }}
          title="Aktuelle Fahrposition (Aero ab 36 km/h oder Abfahrt · Wiegetritt ab 7.5 % Steigung)"
        >
          <Wind size={12} />
          {postureMeta.label}
        </span>

        {/* Camera Angle Switcher */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 2,
            padding: 3,
            borderRadius: 9,
            background: 'rgba(14, 16, 20, 0.88)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            backdropFilter: 'blur(10px)',
          }}
        >
          {(
            [
              { id: 'chase', label: 'Verfolger' },
              { id: 'aero', label: 'Aero' },
              { id: 'heli', label: 'Heli' },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => setCameraMode(cam.id)}
              className="mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 8px',
                borderRadius: 6,
                fontSize: 10.5,
                fontWeight: 700,
                background: cameraMode === cam.id ? '#fc6719' : 'transparent',
                color: cameraMode === cam.id ? '#ffffff' : '#94a3b8',
                cursor: 'pointer',
              }}
            >
              {cam.id === 'chase' && <Camera size={11} />}
              {cam.label}
            </button>
          ))}
        </div>

        {/* Optional swisstopo 3D Trees Layer Toggle */}
        <button
          type="button"
          onClick={() => setShowTrees((v) => !v)}
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '5px 9px',
            borderRadius: 9,
            background: showTrees ? 'rgba(34, 197, 94, 0.2)' : 'rgba(14, 16, 20, 0.88)',
            border: showTrees
              ? '1px solid rgba(34, 197, 94, 0.55)'
              : '1px solid rgba(255, 255, 255, 0.14)',
            backdropFilter: 'blur(10px)',
            color: showTrees ? '#86efac' : '#cbd5e1',
            fontSize: 10.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
          title="swisstopo 3D-Bäume & Wälder ein-/ausschalten"
        >
          <Trees size={12} />
          Bäume {showTrees ? 'AN' : 'AUS'}
        </button>

        {/* Summon Coach Team Car Test Button */}
        <button
          type="button"
          onClick={() => setManualCoachCarUntil(Date.now() + 9000)}
          className="mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '5px 9px',
            borderRadius: 9,
            background: coachCarAlongside
              ? 'rgba(56, 189, 248, 0.22)'
              : 'rgba(14, 16, 20, 0.88)',
            border: coachCarAlongside
              ? '1px solid rgba(56, 189, 248, 0.6)'
              : '1px solid rgba(255, 255, 255, 0.14)',
            backdropFilter: 'blur(10px)',
            color: coachCarAlongside ? '#7dd3fc' : '#cbd5e1',
            fontSize: 10.5,
            fontWeight: 700,
            cursor: 'pointer',
          }}
          title="Coach-Begleitfahrzeug testweise vorfahren lassen (kommt sonst automatisch bei jeder Coach-Ansage)"
        >
          <Car size={12} />
          Coach-Auto
        </button>
      </div>

      {/* Required Open Government Data Attribution (© swisstopo) */}
      <div
        className="mono"
        style={{
          position: 'absolute',
          bottom: 12,
          left: 14,
          zIndex: 14,
          padding: '4px 8px',
          borderRadius: 7,
          background: 'rgba(14, 16, 20, 0.72)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          color: 'rgba(226, 232, 240, 0.75)',
          fontSize: 10,
          pointerEvents: 'none',
        }}
      >
        🇨🇭 Swiss 3D Beta · © swisstopo (swissALTI3D · swissBUILDINGS3D · SWISSIMAGE)
      </div>
    </div>
  );
};

export default Swiss3DWorldPrototype;
