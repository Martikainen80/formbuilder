import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Camera, Car, Trees, Wind } from 'lucide-react';
import type { VirtualRoute } from '../../types/cycling';
import { getEndlessRoutePosition } from '../../services/routes/routeMath';
import { createProCyclistRig, type RiderPosture } from './cyclistModel';
import { createCoachCarRig } from './coachCarModel';
import { createZwiftRoadWorld } from './zwiftRoadWorld';

const CESIUM_VERSION = '1.148.1';
const CESIUM_CDN_BASE = `https://cesium.com/downloads/cesiumjs/releases/${CESIUM_VERSION}/Build/Cesium/`;

// Official free swisstopo Open Government Data (OGD) 3D endpoints — no API key required
const SWISSTOPO_TERRAIN_URL = 'https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1/';
const SWISSTOPO_BUILDINGS_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json';
const SWISSTOPO_STRUCTURES_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.swisstlm3d.3d/v1/tileset.json';
const SWISSTOPO_NAMES_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.swissnames3d.3d/v2/tileset.json';
const SWISSTOPO_VEGETATION_URL =
  'https://3d.geo.admin.ch/ch.swisstopo.vegetation.3d/v1/tileset.json';
const SWISSTOPO_SWISSIMAGE_URL =
  'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg';

export type Swiss3DCameraMode = 'chase' | 'aero' | 'heli';
export type Swiss3DWorldSource = 'zwift' | 'swisstopo' | 'google';

/**
 * Builds a stylized Zwift-style Alpine Biome material (lush valleys -> pine forest ->
 * alpine tundra -> granite cliffs on steep slopes -> glacier snow peaks) on real swissALTI3D terrain.
 */
function createZwiftAlpineGlobeMaterial(Cesium: any): any {
  const elevCanvas = document.createElement('canvas');
  elevCanvas.width = 256;
  elevCanvas.height = 1;
  const ctx = elevCanvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, '#4e9c46');  // 350m valley meadows
    g.addColorStop(0.22, '#3c833a'); // 1050m lush Swiss foothills
    g.addColorStop(0.42, '#2d6a36'); // 1650m deep alpine pine zone
    g.addColorStop(0.58, '#6c8d4a'); // 2100m alpine pasture
    g.addColorStop(0.72, '#828b96'); // 2500m high granite rock
    g.addColorStop(0.84, '#d8e4f0'); // 2900m snowline
    g.addColorStop(1.0, '#f8fafc');  // 3400m+ alpine snow peaks
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 1);
  }

  const slopeCanvas = document.createElement('canvas');
  slopeCanvas.width = 256;
  slopeCanvas.height = 1;
  const sctx = slopeCanvas.getContext('2d');
  if (sctx) {
    const sg = sctx.createLinearGradient(0, 0, 256, 0);
    sg.addColorStop(0.0, 'rgba(130, 138, 148, 0.0)');
    sg.addColorStop(0.4, 'rgba(130, 138, 148, 0.0)');
    sg.addColorStop(0.58, 'rgba(122, 130, 142, 0.86)');
    sg.addColorStop(1.0, 'rgba(94, 102, 114, 0.96)');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 256, 1);
  }

  return new Cesium.Material({
    fabric: {
      type: 'ZwiftAlpineTerrain',
      materials: {
        elevationRampMaterial: {
          type: 'ElevationRamp',
          uniforms: {
            image: elevCanvas,
            minimumHeight: 350.0,
            maximumHeight: 3400.0,
          },
        },
        slopeRampMaterial: {
          type: 'SlopeRamp',
          uniforms: {
            image: slopeCanvas,
          },
        },
      },
      components: {
        diffuse:
          'mix(elevationRampMaterial.diffuse, slopeRampMaterial.diffuse, slopeRampMaterial.alpha)',
        alpha: '1.0',
      },
    },
    translucent: false,
  });
}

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
  googleMapsApiKey?: string;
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
  googleMapsApiKey,
  height,
}) => {
  const cesiumHostRef = useRef<HTMLDivElement | null>(null);
  const threeHostRef = useRef<HTMLDivElement | null>(null);

  const [loadingMsg, setLoadingMsg] = useState<string | null>('Lade Zwift-Alpen (swisstopo 3D)...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [worldSource, setWorldSource] = useState<Swiss3DWorldSource>('zwift');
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
    worldSource,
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
      worldSource,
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
    worldSource,
  ]);

  // Clear manual coach car demo timer automatically
  useEffect(() => {
    if (manualCoachCarUntil <= Date.now()) return;
    const ms = manualCoachCarUntil - Date.now() + 50;
    const t = window.setTimeout(() => setManualCoachCarUntil(0), ms);
    return () => window.clearTimeout(t);
  }, [manualCoachCarUntil]);

  // Cesium viewer + tileset/material refs for dynamic mode switching & route updates
  const viewerRef = useRef<any>(null);
  const routeEntityRef = useRef<any>(null);
  const buildingsTilesetRef = useRef<any>(null);
  const structuresTilesetRef = useRef<any>(null);
  const namesTilesetRef = useRef<any>(null);
  const vegetationTilesetRef = useRef<any>(null);
  const googleTilesetRef = useRef<any>(null);
  const zwiftBiomeMatRef = useRef<any>(null);

  // Toggle between Zwift-Alpen (stylized swissTLM/swissALTI3D + 3D road), swisstopo Aerial, and Google 3D
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = (window as any).Cesium;
    if (!viewer || !Cesium || viewer.isDestroyed()) return;

    let cancelled = false;
    const syncSource = async () => {
      setSourceNotice(null);
      if (worldSource === 'google') {
        if (!googleMapsApiKey) {
          setSourceNotice('Für Google 3D zuerst deinen Google Maps API-Key in den Einstellungen hinterlegen.');
          setWorldSource('zwift');
          return;
        }
        if (!googleTilesetRef.current) {
          try {
            const gTiles = await Cesium.Cesium3DTileset.fromUrl(
              `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(googleMapsApiKey)}`,
              {
                maximumScreenSpaceError: 18,
                skipLevelOfDetail: true,
                loadSiblings: false,
                cullWithChildrenBounds: true,
                cullRequestsWhileMoving: true,
                cullRequestsWhileMovingMultiplier: 60,
                foveatedScreenSpaceError: true,
                foveatedConeSize: 0.3,
                backFaceCulling: true,
                cacheBytes: 128 * 1024 * 1024,
              }
            );
            if (cancelled || viewer.isDestroyed()) return;
            viewer.scene.primitives.add(gTiles);
            googleTilesetRef.current = gTiles;
          } catch {
            if (!cancelled) {
              setSourceNotice('Google 3D Tiles nicht erreichbar (ggf. «Map Tiles API» aktivieren) — bleibe auf Zwift-Alpen.');
              setWorldSource('zwift');
            }
            return;
          }
        }
        googleTilesetRef.current.show = true;
        viewer.scene.globe.material = undefined;
        viewer.scene.globe.enableLighting = false;
        for (let i = 0; i < viewer.imageryLayers.length; i++) {
          viewer.imageryLayers.get(i).show = true;
        }
        if (buildingsTilesetRef.current) buildingsTilesetRef.current.show = false;
        if (structuresTilesetRef.current) structuresTilesetRef.current.show = false;
        if (namesTilesetRef.current) namesTilesetRef.current.show = false;
        if (vegetationTilesetRef.current) vegetationTilesetRef.current.show = false;
        if (routeEntityRef.current) routeEntityRef.current.show = true;
      } else if (worldSource === 'zwift') {
        if (googleTilesetRef.current) googleTilesetRef.current.show = false;
        if (!zwiftBiomeMatRef.current) {
          try {
            zwiftBiomeMatRef.current = createZwiftAlpineGlobeMaterial(Cesium);
          } catch {
            zwiftBiomeMatRef.current = undefined;
          }
        }
        viewer.scene.globe.material = zwiftBiomeMatRef.current;
        viewer.scene.globe.enableLighting = true;
        // Hide photo imagery layers so the crisp stylized Zwift Alpine biome material shines cleanly
        for (let i = 0; i < viewer.imageryLayers.length; i++) {
          viewer.imageryLayers.get(i).show = !zwiftBiomeMatRef.current;
        }
        if (buildingsTilesetRef.current) buildingsTilesetRef.current.show = true;
        if (structuresTilesetRef.current) structuresTilesetRef.current.show = true;
        if (namesTilesetRef.current) namesTilesetRef.current.show = true;
        if (vegetationTilesetRef.current) vegetationTilesetRef.current.show = showTrees;
        if (routeEntityRef.current) routeEntityRef.current.show = true;
      } else {
        // swisstopo Aerial (SWISSIMAGE + procedural Swiss 3D houses)
        if (googleTilesetRef.current) googleTilesetRef.current.show = false;
        viewer.scene.globe.material = undefined;
        viewer.scene.globe.enableLighting = false;
        for (let i = 0; i < viewer.imageryLayers.length; i++) {
          viewer.imageryLayers.get(i).show = true;
        }
        if (buildingsTilesetRef.current) buildingsTilesetRef.current.show = true;
        if (structuresTilesetRef.current) structuresTilesetRef.current.show = true;
        if (namesTilesetRef.current) namesTilesetRef.current.show = false;
        if (vegetationTilesetRef.current) vegetationTilesetRef.current.show = showTrees;
        if (routeEntityRef.current) routeEntityRef.current.show = true;
      }
    };
    void syncSource();
    return () => {
      cancelled = true;
    };
  }, [worldSource, googleMapsApiKey, showTrees]);

  // Toggle optional swisstopo 3D vegetation layer lazily
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = (window as any).Cesium;
    if (!viewer || !Cesium || worldSource === 'google') return;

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
  }, [showTrees, worldSource]);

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
    let zwiftRoad: ReturnType<typeof createZwiftRoadWorld> | null = null;

    const init = async () => {
      try {
        setErrorMsg(null);
        setLoadingMsg('Lade 3D-Engine (CesiumJS + swisstopo)...');
        const Cesium = await loadCesiumFromCdn();
        if (disposed || !cesiumHostRef.current || !threeHostRef.current) return;

        // 1. Create Cesium Viewer with NO Cesium Ion dependency (scene3DOnly saves 2D/Columbus overhead)
        const viewer = new Cesium.Viewer(cesiumHostRef.current, {
          scene3DOnly: true,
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

        // Apply stylized Zwift-Alpen biome material immediately when starting in 'zwift' mode!
        if (liveRef.current.worldSource === 'zwift') {
          try {
            zwiftBiomeMatRef.current = createZwiftAlpineGlobeMaterial(Cesium);
            viewer.scene.globe.material = zwiftBiomeMatRef.current;
            viewer.scene.globe.enableLighting = true;
            for (let i = 0; i < viewer.imageryLayers.length; i++) {
              viewer.imageryLayers.get(i).show = false;
            }
          } catch {
            viewer.scene.globe.enableLighting = false;
          }
        } else {
          viewer.scene.globe.enableLighting = false;
        }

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
            // FormBuilder Procedural Swiss Architecture Shader:
            // Computes multi-story windows, frames, shutters, Swiss wood chalets, tile roofs & per-building variation on GPU!
            if (Cesium.CustomShader && Cesium.LightingModel) {
              try {
                buildings.customShader = new Cesium.CustomShader({
                  lightingModel: Cesium.LightingModel.UNLIT,
                  fragmentShaderText: `
                    float fbHash21(vec2 p) {
                      p = fract(p * vec2(123.34, 456.21));
                      p += dot(p, p + 45.32);
                      return fract(p.x * p.y);
                    }

                    void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
                      float camDist = length(fsInput.attributes.positionEC);
                      if (camDist > 520.0) {
                        discard;
                      }

                      vec3 upWC = normalize(fsInput.attributes.positionWC);
                      vec3 normalWC = normalize(czm_inverseViewRotation * fsInput.attributes.normalEC);
                      float upDot = dot(normalWC, upWC);

                      // Sub-millimeter precision local coords rotated into world axes (zero ECEF float jitter!)
                      vec3 relWC = mat3(czm_model) * fsInput.attributes.positionMC;
                      float localH = dot(relWC, upWC);

                      // Horizontal world basis for per-building hash & roof/wall UV coordinates
                      vec3 eastRef = normalize(cross(vec3(0.0, 0.0, 1.0), upWC));
                      vec3 northRef = cross(upWC, eastRef);
                      vec2 groundXY = vec2(dot(relWC, eastRef), dot(relWC, northRef));
                      vec2 bCell = floor(groundXY / 14.0);
                      float bHash = fbHash21(bCell);
                      float bHash2 = fbHash21(bCell + 19.7);

                      vec3 rawTan = cross(upWC, normalWC);
                      vec3 wallTan = length(rawTan) > 0.001 ? normalize(rawTan) : eastRef;
                      float wallU = dot(relWC, wallTan);

                      // Sunny Alpine directional lighting + cool sky shadow bounce
                      vec3 sunDir = normalize(vec3(0.45, 0.55, 0.70));
                      float nDotL = max(dot(normalWC, sunDir), 0.0);
                      vec3 lightColor = mix(vec3(0.54, 0.60, 0.70), vec3(1.06, 1.02, 0.96), nDotL);

                      vec3 baseColor;
                      if (upDot > 0.94) {
                        // Flat modern roof: textured alpine gravel / dark slate with parapet detail
                        float grain = fbHash21(floor(groundXY * 1.5)) * 0.07;
                        baseColor = vec3(0.36, 0.39, 0.43) + grain;
                      } else if (upDot > 0.42) {
                        // Pitched Swiss roof: varied terracotta clay, alpine slate, or chalet brown + tile ribs!
                        vec3 roofCol = bHash2 < 0.52
                          ? vec3(0.57, 0.26, 0.18)
                          : (bHash2 < 0.78 ? vec3(0.25, 0.27, 0.31) : vec3(0.38, 0.24, 0.17));
                        float tileRow = smoothstep(0.0, 0.35, fract(localH * 3.2));
                        float tileCol = 0.92 + 0.08 * sin(wallU * 14.0);
                        baseColor = roofCol * (0.86 + 0.14 * tileRow) * tileCol;
                      } else {
                        // Swiss facade walls: plaster Dorfhaus, Alpine Wood Chalet, or modern grey-white
                        bool isChalet = bHash > 0.64;
                        bool isModern = bHash < 0.20;
                        float storyHeight = isModern ? 3.3 : 2.95;
                        float bayWidth = isModern ? 2.6 : 2.25;
                        float fy = fract(localH / storyHeight);
                        float fx = fract(wallU / bayWidth);
                        float floorIdx = floor(localH / storyHeight);
                        float bayIdx = floor(wallU / bayWidth);

                        vec3 wallCol;
                        if (isChalet) {
                          // Warm dark Swiss chalet wood planking with subtle grain
                          float plank = 0.91 + 0.09 * smoothstep(0.0, 0.25, fract(localH * 5.0));
                          wallCol = vec3(0.45, 0.29, 0.18) * plank;
                        } else if (isModern) {
                          wallCol = vec3(0.84, 0.85, 0.87);
                        } else {
                          // Classic Swiss warm cream / sandstone / soft ochre plaster
                          wallCol = mix(vec3(0.92, 0.89, 0.82), vec3(0.87, 0.80, 0.69), bHash2);
                        }

                        // Subtle horizontal floor slab / balcony band
                        float slabBand = step(fy, 0.08);
                        wallCol *= (1.0 - slabBand * 0.12);

                        // Procedural multi-story windows (sharp frame + sky-tinted reflective glass!)
                        float winLeft = isModern ? 0.14 : 0.24;
                        float winRight = isModern ? 0.86 : 0.76;
                        float winBot = 0.28;
                        float winTop = isModern ? 0.84 : 0.78;
                        float framePad = 0.045;

                        bool inFrame = fx > (winLeft - framePad) && fx < (winRight + framePad) &&
                                       fy > (winBot - framePad) && fy < (winTop + framePad);
                        bool inGlass = fx > winLeft && fx < winRight && fy > winBot && fy < winTop;

                        // Classic alpine wooden shutters beside windows on Swiss village houses
                        bool inShutter = !isModern && !inFrame &&
                                         fy > winBot && fy < winTop &&
                                         ((fx > (winLeft - 0.15) && fx < (winLeft - framePad)) ||
                                          (fx > (winRight + framePad) && fx < (winRight + 0.15)));

                        // Fade window detail gracefully beyond 260m to prevent moire aliasing
                        float detailMask = 1.0 - smoothstep(190.0, 310.0, camDist);

                        if (inGlass && detailMask > 0.05) {
                          float wSeed = fbHash21(vec2(bayIdx + bCell.x * 3.0, floorIdx + bCell.y * 5.0));
                          float glassGrad = (fy - winBot) / (winTop - winBot);
                          // Sky reflection on upper glass, deep interior below; occasional cozy warm room
                          vec3 darkGlass = mix(vec3(0.11, 0.16, 0.24), vec3(0.28, 0.42, 0.56), glassGrad * 0.75);
                          vec3 warmRoom = vec3(0.88, 0.72, 0.46);
                          vec3 glassCol = wSeed > 0.84 ? mix(darkGlass, warmRoom, 0.65) : darkGlass;
                          // Subtle mullion cross bar in classic windows
                          if (!isModern && abs(fx - 0.5) < 0.022) {
                            glassCol = vec3(0.92, 0.91, 0.89);
                          }
                          baseColor = mix(wallCol, glassCol, detailMask);
                        } else if (inFrame && detailMask > 0.05) {
                          vec3 frameCol = isModern ? vec3(0.22, 0.24, 0.28) : vec3(0.95, 0.94, 0.91);
                          baseColor = mix(wallCol, frameCol, detailMask);
                        } else if (inShutter && detailMask > 0.05) {
                          vec3 shutterCol = isChalet ? vec3(0.22, 0.34, 0.24) : vec3(0.28, 0.36, 0.30);
                          baseColor = mix(wallCol, shutterCol, detailMask * 0.85);
                        } else {
                          baseColor = wallCol;
                        }
                      }

                      // Atmospheric Alpine depth haze near 520m cutoff (100% solid opaque!)
                      float haze = smoothstep(290.0, 520.0, camDist);
                      vec3 hazeColor = vec3(0.75, 0.83, 0.91);
                      material.diffuse = mix(baseColor * lightColor, hazeColor, haze * 0.58);
                      material.alpha = 1.0;
                    }
                  `,
                });
              } catch {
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
            buildingsTilesetRef.current = buildings;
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
            structuresTilesetRef.current = structures;
          }
        } catch {
          // Non-fatal
        }

        // Load swisstopo swissNAMES3D (floating 3D Swiss Alpine peak, pass & village names!)
        try {
          const namesTiles = await Cesium.Cesium3DTileset.fromUrl(SWISSTOPO_NAMES_URL, {
            maximumScreenSpaceError: 24,
            cullWithChildrenBounds: true,
            cacheBytes: 32 * 1024 * 1024,
          });
          if (!disposed && !viewer.isDestroyed()) {
            namesTiles.show = liveRef.current.worldSource === 'zwift';
            viewer.scene.primitives.add(namesTiles);
            namesTilesetRef.current = namesTiles;
          }
        } catch {
          // Optional 3D labels — non-fatal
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

        zwiftRoad = createZwiftRoadWorld();
        scene.add(zwiftRoad.root);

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

            // Update Zwift-style 3D asphalt road, Swiss guide posts, alpine trees & km arches!
            if (zwiftRoad) {
              zwiftRoad.update({
                points: pts,
                simDistKm,
                riderLat: posNow.lat,
                riderLng: posNow.lng,
                riderEleM: posNow.eleM,
                xx,
                xy,
                xz,
                yx,
                yy,
                yz,
                zx,
                zy,
                zz,
                visible: st.worldSource === 'zwift',
              });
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
      zwiftRoad?.dispose();
      cyclist?.dispose();
      coachCar?.dispose();
      envTarget?.dispose();
      threeRenderer?.dispose();
      buildingsTilesetRef.current = null;
      structuresTilesetRef.current = null;
      namesTilesetRef.current = null;
      vegetationTilesetRef.current = null;
      googleTilesetRef.current = null;
      zwiftBiomeMatRef.current = null;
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
      {/* Layer 1: swisstopo 3D Switzerland (or optional Google Photorealistic 3D Tiles) */}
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

      {sourceNotice && (
        <div
          className="mono"
          style={{
            position: 'absolute',
            bottom: 58,
            right: 12,
            zIndex: 17,
            padding: '6px 11px',
            borderRadius: 9,
            background: 'rgba(14, 16, 20, 0.92)',
            border: '1px solid rgba(252, 103, 25, 0.55)',
            color: '#ff9c63',
            fontSize: 11,
            maxWidth: 'min(420px, 86%)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{sourceNotice}</span>
          <button
            type="button"
            onClick={() => setSourceNotice(null)}
            style={{ color: '#cbd5e1', fontSize: 13, lineHeight: 1 }}
            aria-label="Hinweis schliessen"
          >
            ×
          </button>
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

        {/* 3D World Source Switcher: Zwift-Alpen (swissTLM/Biome + 3D Road) | swisstopo Aerial | Google 3D */}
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
              { id: 'zwift', label: '🏔️ Zwift-Alpen' },
              { id: 'swisstopo', label: '🇨🇭 Luftbild' },
              { id: 'google', label: 'Google 3D' },
            ] as const
          ).map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => setWorldSource(src.id)}
              className="mono"
              style={{
                padding: '3px 8px',
                borderRadius: 6,
                fontSize: 10.5,
                fontWeight: 700,
                background: worldSource === src.id ? '#38bdf8' : 'transparent',
                color: worldSource === src.id ? '#0b0e14' : '#94a3b8',
                cursor: 'pointer',
              }}
              title={
                src.id === 'zwift'
                  ? 'Stilisierte Zwift-Alpenwelt auf echten Schweizer Bergen (3D-Asphaltstrasse, Leitpfosten, Tannen, KM-Bögen & 3D-Häuser)'
                  : src.id === 'swisstopo'
                  ? 'Echtes swisstopo 10-cm-Luftbild mit 3D-Häusern'
                  : 'Google Photorealistic 3D Tiles (benötigt Map Tiles API auf deinem Google Key)'
              }
            >
              {src.label}
            </button>
          ))}
        </div>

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

        {/* Optional swisstopo 3D Trees Layer Toggle (available in zwift & swisstopo modes) */}
        {worldSource !== 'google' && (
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
            title="Zusätzliche swisstopo 3D-Wälder ein-/ausschalten"
          >
            <Trees size={12} />
            Wälder {showTrees ? 'AN' : 'AUS'}
          </button>
        )}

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

      {/* Required Data Attribution */}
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
        {worldSource === 'google'
          ? 'Google Photorealistic 3D Tiles · © Google'
          : worldSource === 'zwift'
          ? '🏔️ Zwift-Alpen Beta · © swisstopo (swissALTI3D · swissTLM3D · swissBUILDINGS3D · swissNAMES3D)'
          : '🇨🇭 Swiss 3D Beta · © swisstopo (swissALTI3D · swissBUILDINGS3D · SWISSIMAGE)'}
      </div>
    </div>
  );
};

export default Swiss3DWorldPrototype;
