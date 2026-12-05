import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Pause,
  Play,
  Sun,
  Sunset,
  Wind,
} from 'lucide-react';
import {
  createJerseyBarrier,
  createSavoniusTurbine,
  createVehicleModel,
  type SavoniusTurbineInstance,
  type SharedSceneMaterials,
  type VehicleClass,
  type VehicleInstance,
} from '../three/proceduralModels';
import {
  createAsphaltTexture,
  createConcreteTexture,
  createRadialShadowTexture,
  createTerrainGrassTexture,
} from '../three/proceduralTextures';
import {
  computeLedPerformance,
  getHourlyVehicleRate,
  type LedSystemStatus,
  type VehicleCountingBasis,
} from '../physics/savoniusModel';

export interface LiveSimStats {
  activeVehiclesInCorridor: number;
  vehiclesPassedCounter: number;
  instantWakePowerWatts: number;
  meanRotorRpm: number;
  ledStatus: LedSystemStatus;
}

export type LedOverrideMode = 'auto' | 'on' | 'off';

interface HighwayVawtSceneProps {
  turbineCount: number;
  vehiclesCount: number;
  countingBasis: VehicleCountingBasis;
  avgVehicleSpeedKmh: number;
  turbineSpacingMeters: number;
  ledOverrideMode: LedOverrideMode;
  onChangeLedOverrideMode: (mode: LedOverrideMode) => void;
  onLiveStats?: (stats: LiveSimStats) => void;
}

type CameraPresetKey = 'corridor' | 'median' | 'overhead' | 'lane';

interface CameraPreset {
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: Record<CameraPresetKey, CameraPreset> = {
  corridor: {
    label: '4-Lane Overview',
    position: [22, 10.5, 28],
    target: [0, 2.0, 0],
  },
  median: {
    label: 'Median & LEDs',
    position: [6.4, 3.3, 18.5],
    target: [0, 2.6, 0],
  },
  overhead: {
    label: 'Overhead Wake',
    position: [0.5, 42, 10],
    target: [0, 0, -4],
  },
  lane: {
    label: 'Fast Lane View',
    position: [3.1, 2.1, 24],
    target: [0, 2.0, -12],
  },
};

const VEHICLE_COLORS = [
  0x1e3a5f, // deep navy
  0xb91c1c, // crimson
  0xd97706, // amber gold
  0x334155, // slate metallic
  0xe2e8f0, // pearl silver
  0x0f766e, // emerald teal
  0x475569, // graphite
  0x2563eb, // cobalt blue
];

const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function createOverheadSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 228);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HIGHWAY CORRIDOR  ·  4-LANE', 512, 96);

  ctx.fillStyle = '#d1fae5';
  ctx.font = '600 32px monospace';
  ctx.fillText('MEDIAN SAVONIUS VAWT + LED ARRAY', 512, 158);

  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('↓  LANE 1        ↓  LANE 2', 512, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createLedGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    6,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, 'rgba(240, 249, 255, 0.92)');
  grad.addColorStop(0.35, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(0.7, 'rgba(125, 211, 252, 0.14)');
  grad.addColorStop(1, 'rgba(125, 211, 252, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const HighwayVawtScene: React.FC<HighwayVawtSceneProps> = ({
  turbineCount,
  vehiclesCount,
  countingBasis,
  avgVehicleSpeedKmh,
  turbineSpacingMeters,
  ledOverrideMode,
  onChangeLedOverrideMode,
  onLiveStats,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [showWakeFlow, setShowWakeFlow] = useState(true);
  const [lightingMode, setLightingMode] = useState<'daylight' | 'dusk'>(
    'dusk'
  );
  const [activePreset, setActivePreset] = useState<CameraPresetKey>('corridor');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const [hudStats, setHudStats] = useState<LiveSimStats>({
    activeVehiclesInCorridor: 0,
    vehiclesPassedCounter: 0,
    instantWakePowerWatts: 0,
    meanRotorRpm: 0,
    ledStatus: computeLedPerformance(0, 'auto'),
  });

  const hourlyFlowRate = getHourlyVehicleRate(vehiclesCount, countingBasis);

  const paramsRef = useRef({
    turbineCount,
    hourlyFlowRate,
    avgVehicleSpeedKmh,
    turbineSpacingMeters,
    isPlaying,
    showWakeFlow,
    lightingMode,
    ledOverrideMode,
  });

  paramsRef.current = {
    turbineCount,
    hourlyFlowRate,
    avgVehicleSpeedKmh,
    turbineSpacingMeters,
    isPlaying,
    showWakeFlow,
    lightingMode,
    ledOverrideMode,
  };

  const onLiveStatsRef = useRef(onLiveStats);
  onLiveStatsRef.current = onLiveStats;

  const presetTriggerRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    look: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.corridor.position),
    look: new THREE.Vector3(...CAMERA_PRESETS.corridor.target),
  });

  const handleSelectPreset = (key: CameraPresetKey) => {
    setActivePreset(key);
    const p = CAMERA_PRESETS[key];
    presetTriggerRef.current.pos.set(...p.position);
    presetTriggerRef.current.look.set(...p.target);
    presetTriggerRef.current.active = true;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(mount.clientWidth || 1280, mount.clientHeight || 600);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    const dayFogColor = new THREE.Color(0xc7ddf7);
    const duskFogColor = new THREE.Color(0x162033);
    const initialIsDusk = paramsRef.current.lightingMode === 'dusk';
    scene.background = (initialIsDusk ? duskFogColor : dayFogColor).clone();
    scene.fog = new THREE.FogExp2(
      (initialIsDusk ? duskFogColor : dayFogColor).getHex(),
      0.0046
    );

    const skyUniforms = {
      topColor: { value: new THREE.Color(initialIsDusk ? 0x0b1324 : 0x2563eb) },
      horizonColor: {
        value: new THREE.Color(initialIsDusk ? 0x24344d : 0xdbeafe),
      },
      sunDir: {
        value: new THREE.Vector3(
          0.45,
          initialIsDusk ? 0.12 : 0.52,
          0.35
        ).normalize(),
      },
      sunColor: { value: new THREE.Color(initialIsDusk ? 0xf97316 : 0xfffbeb) },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(horizonColor, topColor, pow(h, 0.55));
          float sunAmt = max(dot(dir, sunDir), 0.0);
          sky += sunColor * pow(sunAmt, 24.0) * 0.42;
          sky += sunColor * pow(sunAmt, 220.0) * 0.85;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(320, 32, 20),
      skyMat
    );
    scene.add(skyDome);

    const camera = new THREE.PerspectiveCamera(
      45,
      (mount.clientWidth || 1280) / (mount.clientHeight || 600),
      0.5,
      550
    );
    camera.position.set(...CAMERA_PRESETS.corridor.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 4;
    controls.maxDistance = 120;
    controls.target.set(...CAMERA_PRESETS.corridor.target);
    controls.update();

    controls.addEventListener('start', () => {
      presetTriggerRef.current.active = false;
    });

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04
    ).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x334155,
      initialIsDusk ? 0.48 : 0.9
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      initialIsDusk ? 0xfb923c : 0xfffbeb,
      initialIsDusk ? 1.0 : 2.3
    );
    sunLight.position.set(42, 52, 32);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 175;
    sunLight.shadow.camera.left = -65;
    sunLight.shadow.camera.right = 65;
    sunLight.shadow.camera.top = 65;
    sunLight.shadow.camera.bottom = -65;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-42, 22, -38);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const asphaltTex = createAsphaltTexture(maxAniso);
    asphaltTex.repeat.set(1, 18);
    const concreteTex = createConcreteTexture(maxAniso);
    concreteTex.repeat.set(1, 22);
    const grassTex = createTerrainGrassTexture(maxAniso);
    const shadowTex = createRadialShadowTexture();
    const signTex = createOverheadSignTexture(maxAniso);
    const ledGlowTex = createLedGlowTexture();

    const sharedMats: SharedSceneMaterials = {
      aluminumBlade: new THREE.MeshPhysicalMaterial({
        color: 0xe2e8f0,
        metalness: 0.88,
        roughness: 0.22,
        anisotropy: 0.75,
        clearcoat: 0.25,
      }),
      chromeShaft: new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.96,
        roughness: 0.1,
      }),
      darkSteelHousing: new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.65,
        roughness: 0.56,
      }),
      tireRubber: new THREE.MeshStandardMaterial({
        color: 0x18181b,
        metalness: 0.05,
        roughness: 0.88,
      }),
      alloyRim: new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        metalness: 0.9,
        roughness: 0.2,
      }),
      tintedGlass: new THREE.MeshPhysicalMaterial({
        color: 0x0f172a,
        metalness: 0.15,
        roughness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: isSoftwareGl ? 0.72 : 0.82,
      }),
      headlightEmissive: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfef9c3,
        emissiveIntensity: initialIsDusk ? 2.8 : 1.6,
        roughness: 0.2,
      }),
      taillightEmissive: new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 1.2,
        roughness: 0.25,
      }),
      trailerWhite: new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        metalness: 0.18,
        roughness: 0.45,
      }),
      shadowPlane: new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.58,
      }),
      hazardYellow: new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.42,
        metalness: 0.12,
      }),
    };

    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.82,
      metalness: 0.05,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      roughness: 0.86,
      metalness: 0.04,
    });
    const terrainMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.95,
      metalness: 0.0,
    });

    // Rolling landscape terrain
    const terrainGeo = new THREE.PlaneGeometry(520, 520, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const distFromRoad = Math.abs(vx);
      if (distFromRoad > 18) {
        const blend = Math.min(1, (distFromRoad - 18) / 55);
        const hill =
          (Math.sin(vx * 0.035) * Math.cos(vz * 0.03) * 4.8 +
            Math.sin(vx * 0.07 + vz * 0.05) * 1.5 +
            2.4) *
          blend;
        tPos.setY(i, -0.05 + Math.max(0, hill));
      } else {
        tPos.setY(i, -0.05);
      }
    }
    terrainGeo.computeVertexNormals();
    const groundMesh = new THREE.Mesh(terrainGeo, terrainMat);
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // 4-LANE DIVIDED HIGHWAY
    const CORRIDOR_LENGTH = 280;
    const CARRIAGE_WIDTH = 7.6;
    const roadGeo = new THREE.PlaneGeometry(CARRIAGE_WIDTH, CORRIDOR_LENGTH);

    const northCarriageway = new THREE.Mesh(roadGeo, roadMat);
    northCarriageway.rotation.x = -Math.PI / 2;
    northCarriageway.position.set(4.8, 0.01, 0);
    northCarriageway.receiveShadow = true;
    scene.add(northCarriageway);

    const southCarriageway = new THREE.Mesh(roadGeo, roadMat);
    southCarriageway.rotation.x = -Math.PI / 2;
    southCarriageway.rotation.z = Math.PI;
    southCarriageway.position.set(-4.8, 0.01, 0);
    southCarriageway.receiveShadow = true;
    scene.add(southCarriageway);

    const medianPad = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.05, CORRIDOR_LENGTH),
      concreteMat
    );
    medianPad.position.set(0, 0.015, 0);
    medianPad.receiveShadow = true;
    scene.add(medianPad);

    const jerseyBarrier = createJerseyBarrier(
      CORRIDOR_LENGTH,
      concreteMat,
      isSoftwareGl
    );
    jerseyBarrier.position.set(0, 0.03, 0);
    scene.add(jerseyBarrier);

    const shoulderGeo = new THREE.BoxGeometry(2.4, 0.04, CORRIDOR_LENGTH);
    const railGeo = new THREE.BoxGeometry(0.12, 0.28, CORRIDOR_LENGTH);
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(shoulderGeo, concreteMat);
      shoulder.position.set(side * 9.8, 0.005, 0);
      shoulder.receiveShadow = true;
      scene.add(shoulder);

      const rail = new THREE.Mesh(railGeo, sharedMats.alloyRim);
      rail.position.set(side * 10.6, 0.62, 0);
      scene.add(rail);
    }

    const postGeo = new THREE.BoxGeometry(0.14, 0.82, 0.14);
    const postZs: number[] = [];
    for (let z = -132; z <= 132; z += 6) postZs.push(z);
    const postInst = new THREE.InstancedMesh(
      postGeo,
      sharedMats.darkSteelHousing,
      postZs.length * 2
    );
    let pIdx = 0;
    for (const z of postZs) {
      for (const side of [-1, 1]) {
        _dummy.position.set(side * 10.72, 0.41, z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        postInst.setMatrixAt(pIdx++, _dummy.matrix);
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    scene.add(postInst);

    // Overhead Highway Sign Gantry
    const gantryGroup = new THREE.Group();
    gantryGroup.position.set(0, 0, -42);
    for (const gx of [-10.8, 10.8]) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.22, 7.2, 12),
        sharedMats.alloyRim
      );
      col.position.set(gx, 3.6, 0);
      col.castShadow = !isSoftwareGl;
      gantryGroup.add(col);
    }
    const trussBeam = new THREE.Mesh(
      new THREE.BoxGeometry(22.0, 0.45, 0.45),
      sharedMats.alloyRim
    );
    trussBeam.position.set(0, 6.8, 0);
    gantryGroup.add(trussBeam);

    const signBoardMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.4,
      metalness: 0.1,
    });
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 1.8, 0.14),
      signBoardMat
    );
    signBoard.position.set(4.8, 6.8, 0.3);
    gantryGroup.add(signBoard);
    scene.add(gantryGroup);

    // =========================================================================
    // INDIRECT VAWT-POWERED 2-LED LUMINAIRE SYSTEM & ARMORED CONDUIT BUS
    // =========================================================================
    // 1. Rectifier / Charge-Controller Junction Cabinet mounted on Jersey barrier
    const junctionGroup = new THREE.Group();
    junctionGroup.position.set(0.62, 0.62, 0);

    const cabinet = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.68, 0.72),
      sharedMats.darkSteelHousing
    );
    cabinet.castShadow = !isSoftwareGl;
    junctionGroup.add(cabinet);

    const cabinetDoor = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.56, 0.62),
      sharedMats.alloyRim
    );
    cabinetDoor.position.set(0.24, 0, 0);
    junctionGroup.add(cabinetDoor);

    const inverterBusLedMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.4,
    });
    const busIndicator = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.08, 0.44),
      inverterBusLedMat
    );
    busIndicator.position.set(0.26, 0.18, 0);
    junctionGroup.add(busIndicator);
    scene.add(junctionGroup);

    // 2. Armored Power Conduit Bus connecting VAWT bases -> Junction Cabinet -> 2 LED Poles
    const conduitMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.85,
      roughness: 0.3,
    });
    const busBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 150, 10),
      conduitMat
    );
    busBar.rotation.x = Math.PI / 2;
    busBar.position.set(0.5, 0.55, 0);
    scene.add(busBar);

    const busBarWest = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 42, 10),
      conduitMat
    );
    busBarWest.rotation.x = Math.PI / 2;
    busBarWest.position.set(-0.5, 0.55, 0);
    scene.add(busBarWest);

    // Cross-conduit bridge from Junction Cabinet to LED Pole #1 (-Z) and LED Pole #2 (+Z)
    for (const [cx, cz] of [
      [-0.78, -12],
      [0.78, 12],
    ]) {
      const feedPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8),
        conduitMat
      );
      feedPipe.rotation.z = Math.PI / 2;
      feedPipe.position.set(cx * 0.55, 0.55, cz);
      scene.add(feedPipe);
    }

    // 3. Construct the 2 Connected Highway LED Luminaire Poles
    interface ConnectedLedFixture {
      diodeMat: THREE.MeshStandardMaterial;
      poolMat: THREE.MeshBasicMaterial;
      spotLight: THREE.SpotLight | null;
    }

    const createConnectedLedPole = (
      px: number,
      pz: number,
      armDirX: 1 | -1
    ): ConnectedLedFixture => {
      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, 0.03, pz);

      // Anchor pedestal & junction boot
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.36, 0.42),
        sharedMats.darkSteelHousing
      );
      base.position.y = 0.18;
      poleGroup.add(base);

      // Tapered mast (6.8m tall)
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.13, 6.8, 12),
        sharedMats.darkSteelHousing
      );
      mast.position.y = 3.4;
      mast.castShadow = !isSoftwareGl;
      poleGroup.add(mast);

      // Horizontal overhang arm reaching over adjacent carriageway
      const arm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.075, 3.2, 10),
        sharedMats.alloyRim
      );
      arm.rotation.z = Math.PI / 2;
      arm.position.set(armDirX * 1.55, 6.72, 0);
      poleGroup.add(arm);

      // Cobra-head LED luminaire chassis
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.16, 0.56),
        sharedMats.darkSteelHousing
      );
      head.position.set(armDirX * 2.95, 6.68, 0);
      poleGroup.add(head);

      // Glowing multi-diode LED lens array underneath cobra-head
      const diodeMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0xe0f2fe,
        emissiveIntensity: 0,
        roughness: 0.18,
      });
      const diodeArray = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 0.05, 0.4),
        diodeMat
      );
      diodeArray.position.set(armDirX * 2.95, 6.58, 0);
      poleGroup.add(diodeArray);

      // Road illumination pool on highway asphalt beneath the LED fixture
      const poolMat = new THREE.MeshBasicMaterial({
        map: ledGlowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const poolMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(11.5, 13.5),
        poolMat
      );
      poolMesh.rotation.x = -Math.PI / 2;
      poolMesh.position.set(armDirX * 3.4, 0.025, 0);
      poleGroup.add(poolMesh);

      // Real 3D SpotLight (hardware GPU)
      let spotLight: THREE.SpotLight | null = null;
      if (!isSoftwareGl) {
        spotLight = new THREE.SpotLight(
          0xe0f2fe,
          0,
          28,
          Math.PI / 3.1,
          0.6,
          1.4
        );
        spotLight.position.set(armDirX * 2.95, 6.5, 0);
        spotLight.target.position.set(armDirX * 3.4, 0, 0);
        poleGroup.add(spotLight);
        poleGroup.add(spotLight.target);
      }

      scene.add(poleGroup);
      return { diodeMat, poolMat, spotLight };
    };

    // LED Pole #1 illuminates Southbound lanes (-X side at z = -12)
    // LED Pole #2 illuminates Northbound lanes (+X side at z = +12)
    const ledFixture1 = createConnectedLedPole(-0.78, -12, -1);
    const ledFixture2 = createConnectedLedPole(0.78, 12, 1);

    // Roadside tree groves along both embankments
    const treeCount = 84;
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.32, 2.2, 8);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c4033,
      roughness: 0.92,
    });
    const canopyGeo = new THREE.ConeGeometry(1.9, 5.6, 9);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
    });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);

    let tSeed = 909;
    const tRand = () => {
      tSeed = (tSeed * 16807) % 2147483647;
      return (tSeed - 1) / 2147483646;
    };
    const treeColor = new THREE.Color();
    for (let i = 0; i < treeCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (16 + tRand() * 58);
      const z = -125 + tRand() * 250;
      const s = 0.82 + tRand() * 0.5;

      _dummy.position.set(x, 1.05 * s, z);
      _dummy.rotation.set(0, tRand() * Math.PI * 2, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      trunkInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(x, 4.3 * s, z);
      _dummy.updateMatrix();
      canopyInst.setMatrixAt(i, _dummy.matrix);

      treeColor.setHSL(0.28 + (tRand() - 0.5) * 0.05, 0.35, 0.25 + tRand() * 0.12);
      canopyInst.setColorAt(i, treeColor);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    scene.add(trunkInst, canopyInst);

    // Helical Savonius Turbine Array along the central 4-lane median
    const turbineContainer = new THREE.Group();
    scene.add(turbineContainer);
    const turbines: SavoniusTurbineInstance[] = [];

    const syncTurbineArray = (countInput: number, spacingM: number) => {
      const renderCount = Math.max(1, Math.min(24, Math.round(countInput)));
      const clampedSpacing = Math.max(3.5, Math.min(22, spacingM));

      while (turbines.length < renderCount) {
        const t = createSavoniusTurbine(sharedMats, isSoftwareGl);
        turbineContainer.add(t.root);
        turbines.push(t);
      }
      while (turbines.length > renderCount) {
        const removed = turbines.pop()!;
        turbineContainer.remove(removed.root);
      }

      const totalSpan = (renderCount - 1) * clampedSpacing;
      const startZ = -totalSpan / 2;
      for (let i = 0; i < turbines.length; i++) {
        const z = startZ + i * clampedSpacing;
        turbines[i].xPos = 0;
        turbines[i].zPos = z;
        turbines[i].root.position.set(0, 1.08, z);
      }
    };

    syncTurbineArray(
      paramsRef.current.turbineCount,
      paramsRef.current.turbineSpacingMeters
    );

    // =========================================================================
    // CONTINUOUS INDIVIDUAL VEHICLE TRAVERSAL (NO GROUPS / NO PLATOONS)
    // =========================================================================
    const vehicleContainer = new THREE.Group();
    scene.add(vehicleContainer);
    const vehicles: VehicleInstance[] = [];
    let totalPassedCounter = 0;

    // Inner fast lanes (+2.9, -2.9) carry sedans/SUVs; outer lanes (+6.7, -6.7) carry vans/semis/SUVs
    // Uniform lane speeds + independent lane phase offsets keep vehicles continuously spaced individually!
    const LANE_DEFINITIONS: Array<{
      laneCoord: number;
      direction: 1 | -1;
      speedMult: number;
      phaseOffset: number;
      allowedClasses: VehicleClass[];
    }> = [
      {
        laneCoord: 2.9,
        direction: -1,
        speedMult: 1.12,
        phaseOffset: 0,
        allowedClasses: ['sedan', 'suv', 'sedan'],
      },
      {
        laneCoord: -2.9,
        direction: 1,
        speedMult: 1.12,
        phaseOffset: 17,
        allowedClasses: ['suv', 'sedan', 'sedan'],
      },
      {
        laneCoord: 6.7,
        direction: -1,
        speedMult: 0.9,
        phaseOffset: 9,
        allowedClasses: ['semi', 'van', 'suv'],
      },
      {
        laneCoord: -6.7,
        direction: 1,
        speedMult: 0.9,
        phaseOffset: 25,
        allowedClasses: ['van', 'semi', 'sedan'],
      },
    ];

    const WRAP_LIMIT = 136;
    const CORRIDOR_SPAN = WRAP_LIMIT * 2; // 272m

    const rebuildVehiclePool = (hourlyRate: number) => {
      // Clear previous vehicles and redistribute evenly across each lane with staggered offsets
      while (vehicles.length > 0) {
        const rem = vehicles.pop()!;
        vehicleContainer.remove(rem.root);
      }

      const desiredActive = Math.max(
        6,
        Math.min(28, Math.round(6 + Math.sqrt(Math.max(1, hourlyRate)) * 1.15))
      );

      // Count how many vehicles go in each of the 4 lanes
      const perLaneCounts = [0, 0, 0, 0];
      for (let i = 0; i < desiredActive; i++) {
        perLaneCounts[i % 4]++;
      }

      let globalIdx = 0;
      for (let lIdx = 0; lIdx < 4; lIdx++) {
        const laneDef = LANE_DEFINITIONS[lIdx];
        const nInLane = perLaneCounts[lIdx];
        if (nInLane === 0) continue;

        const step = CORRIDOR_SPAN / nInLane;
        for (let k = 0; k < nInLane; k++) {
          const vClass =
            laneDef.allowedClasses[(k + lIdx) % laneDef.allowedClasses.length];
          const paint =
            VEHICLE_COLORS[(globalIdx * 3 + k) % VEHICLE_COLORS.length];
          const model = createVehicleModel(
            vClass,
            paint,
            sharedMats,
            isSoftwareGl
          );

          // Individual deterministic jitter within +/-22% of slot so spacing feels organic, never grouped
          const pseudoJitter =
            (((globalIdx * 9301 + 49297) % 233280) / 233280 - 0.5) *
            Math.min(10, step * 0.28);

          let posAlongAxis =
            -WRAP_LIMIT +
            ((k * step + laneDef.phaseOffset + pseudoJitter + CORRIDOR_SPAN) %
              CORRIDOR_SPAN);
          if (posAlongAxis > WRAP_LIMIT) posAlongAxis -= CORRIDOR_SPAN;

          model.root.position.set(laneDef.laneCoord, 0, posAlongAxis);
          model.root.rotation.y = laneDef.direction === -1 ? 0 : Math.PI;
          vehicleContainer.add(model.root);

          vehicles.push({
            root: model.root,
            wheels: model.wheels,
            brakeLightMat: model.brakeLightMat,
            vehicleClass: vClass,
            wakeStrength: model.wakeStrength,
            lengthM: model.lengthM,
            axis: 'ns',
            laneCoord: laneDef.laneCoord,
            direction: laneDef.direction,
            posAlongAxis,
            speedMs: 22,
            maxSpeedMs: 26,
            baseSpeedFactor: laneDef.speedMult,
          });
          globalIdx++;
        }
      }
    };

    rebuildVehiclePool(paramsRef.current.hourlyFlowRate);

    // Aerodynamic Wake Streamlines
    const WAKE_PARTICLE_COUNT = 200;
    const wakeGeo = new THREE.BoxGeometry(0.08, 0.08, 0.95);
    const wakeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const wakeInst = new THREE.InstancedMesh(
      wakeGeo,
      wakeMat,
      WAKE_PARTICLE_COUNT
    );
    wakeInst.frustumCulled = false;
    scene.add(wakeInst);

    const wakeData = Array.from({ length: WAKE_PARTICLE_COUNT }, (_, i) => {
      const dir: 1 | -1 = i % 2 === 0 ? -1 : 1;
      const lateral = (dir === -1 ? 1 : -1) * (1.1 + ((i * 13) % 36) * 0.1);
      const pos = -125 + ((i * 23) % 250);
      return {
        lateral,
        y: 1.15 + ((i * 7) % 22) * 0.1,
        pos,
        speed: 13 + (i % 9) * 1.3,
        dir,
      };
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastTurbineCount = paramsRef.current.turbineCount;
    let lastSpacing = paramsRef.current.turbineSpacingMeters;
    let lastHourlyRate = paramsRef.current.hourlyFlowRate;
    let lastLightingMode = paramsRef.current.lightingMode;
    let uiReportAccumulator = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const rawDelta = clock.getDelta();
      const dt = Math.min(rawDelta, 0.08);
      const p = paramsRef.current;

      if (
        p.turbineCount !== lastTurbineCount ||
        p.turbineSpacingMeters !== lastSpacing
      ) {
        syncTurbineArray(p.turbineCount, p.turbineSpacingMeters);
        lastTurbineCount = p.turbineCount;
        lastSpacing = p.turbineSpacingMeters;
      }
      if (Math.abs(p.hourlyFlowRate - lastHourlyRate) > 10) {
        rebuildVehiclePool(p.hourlyFlowRate);
        lastHourlyRate = p.hourlyFlowRate;
      }
      if (p.lightingMode !== lastLightingMode) {
        const isDusk = p.lightingMode === 'dusk';
        const targetFog = isDusk ? duskFogColor : dayFogColor;
        scene.background = targetFog.clone();
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(targetFog);
        }
        skyUniforms.topColor.value.setHex(isDusk ? 0x0b1324 : 0x2563eb);
        skyUniforms.horizonColor.value.setHex(isDusk ? 0x24344d : 0xdbeafe);
        skyUniforms.sunColor.value.setHex(isDusk ? 0xf97316 : 0xfffbeb);
        skyUniforms.sunDir.value
          .set(0.45, isDusk ? 0.12 : 0.52, 0.35)
          .normalize();
        sunLight.intensity = isDusk ? 1.0 : 2.3;
        sunLight.color.setHex(isDusk ? 0xfb923c : 0xfffbeb);
        hemiLight.intensity = isDusk ? 0.48 : 0.9;
        sharedMats.headlightEmissive.emissiveIntensity = isDusk ? 2.8 : 1.6;
        lastLightingMode = p.lightingMode;
      }

      wakeInst.visible = p.showWakeFlow;

      if (presetTriggerRef.current.active) {
        _camTargetPos.copy(presetTriggerRef.current.pos);
        _camTargetLook.copy(presetTriggerRef.current.look);
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          _camTargetPos.x,
          5.5,
          dt
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          _camTargetPos.y,
          5.5,
          dt
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          _camTargetPos.z,
          5.5,
          dt
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          _camTargetLook.x,
          5.5,
          dt
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          _camTargetLook.y,
          5.5,
          dt
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          _camTargetLook.z,
          5.5,
          dt
        );
        if (
          camera.position.distanceTo(_camTargetPos) < 0.08 &&
          controls.target.distanceTo(_camTargetLook) < 0.08
        ) {
          presetTriggerRef.current.active = false;
        }
      }
      controls.update();

      const cruiseBaseMs = (p.avgVehicleSpeedKmh / 3.6) * 0.72;

      if (p.isPlaying) {
        // Continuous individual highway traversal (uniform speed per lane -> zero clumping!)
        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          const targetSpeed = cruiseBaseMs * v.baseSpeedFactor;
          v.speedMs = THREE.MathUtils.damp(v.speedMs, targetSpeed, 4.0, dt);

          v.posAlongAxis += v.direction * v.speedMs * dt;
          if (v.direction === -1 && v.posAlongAxis < -WRAP_LIMIT) {
            v.posAlongAxis += CORRIDOR_SPAN;
            totalPassedCounter++;
          } else if (v.direction === 1 && v.posAlongAxis > WRAP_LIMIT) {
            v.posAlongAxis -= CORRIDOR_SPAN;
            totalPassedCounter++;
          }

          v.root.position.z = v.posAlongAxis;

          const wheelRot = (v.speedMs * dt) / 0.36;
          for (let w = 0; w < v.wheels.length; w++) {
            v.wheels[w].rotation.x -= wheelRot;
          }
        }

        // Aerodynamic wake torque on each median Savonius VAWT
        for (let tIdx = 0; tIdx < turbines.length; tIdx++) {
          const t = turbines[tIdx];
          let wakeImpulse = 0.65;

          for (let vIdx = 0; vIdx < vehicles.length; vIdx++) {
            const v = vehicles[vIdx];
            const distZ = Math.abs(v.posAlongAxis - t.zPos);
            if (distZ < 10.0) {
              const lateralDist = Math.abs(v.laneCoord);
              const proximity = 1 - distZ / 10.0;
              const lateralDecay = 3.0 / lateralDist;
              const speedRatio = v.speedMs / 22;
              wakeImpulse +=
                proximity *
                lateralDecay *
                v.wakeStrength *
                speedRatio *
                speedRatio *
                5.4;
            }
          }

          const targetOmega = Math.min(18, wakeImpulse * 1.35);
          t.angularVelocity = THREE.MathUtils.damp(
            t.angularVelocity,
            targetOmega,
            2.4,
            dt
          );
          t.rotor.rotation.y += t.angularVelocity * dt;
          t.statusMat.emissiveIntensity =
            0.25 + Math.min(1.6, t.angularVelocity * 0.11);
        }

        if (p.showWakeFlow) {
          for (let i = 0; i < WAKE_PARTICLE_COUNT; i++) {
            const wp = wakeData[i];
            wp.pos += wp.dir * wp.speed * (p.avgVehicleSpeedKmh / 95) * dt;
            if (wp.pos < -128) wp.pos = 128;
            if (wp.pos > 128) wp.pos = -128;

            const swirlX = wp.lateral + Math.sin(wp.pos * 0.32 + i) * 0.25;
            const swirlY = wp.y + Math.cos(wp.pos * 0.38 + i) * 0.16;

            _dummy.position.set(swirlX, swirlY, wp.pos);
            _dummy.rotation.set(0, Math.sin(wp.pos * 0.2) * 0.14, 0);
            _dummy.scale.set(1, 1, 0.8 + p.avgVehicleSpeedKmh / 140);
            _dummy.updateMatrix();
            wakeInst.setMatrixAt(i, _dummy.matrix);
          }
          wakeInst.instanceMatrix.needsUpdate = true;
        }
      } else {
        // When paused, turbine rotors coast down smoothly to zero
        for (let tIdx = 0; tIdx < turbines.length; tIdx++) {
          turbines[tIdx].angularVelocity = THREE.MathUtils.damp(
            turbines[tIdx].angularVelocity,
            0,
            2.0,
            dt
          );
          turbines[tIdx].rotor.rotation.y += turbines[tIdx].angularVelocity * dt;
          turbines[tIdx].statusMat.emissiveIntensity =
            0.1 + turbines[tIdx].angularVelocity * 0.1;
        }
      }

      // Compute live VAWT electrical output and drive the 2 connected LED luminaires!
      let omegaSum = 0;
      for (let i = 0; i < turbines.length; i++) {
        omegaSum += turbines[i].angularVelocity;
      }
      const meanOmega = turbines.length > 0 ? omegaSum / turbines.length : 0;
      const meanRpm = (meanOmega * 60) / (2 * Math.PI);
      const perTurbineWatts = Math.pow(meanOmega * 0.86, 2.25) * 1.95;
      const totalLiveWatts = perTurbineWatts * p.turbineCount;

      const ledStatus = computeLedPerformance(
        totalLiveWatts,
        p.ledOverrideMode
      );

      // Update 3D LED fixtures & highway illumination pools smoothly
      const isDusk = p.lightingMode === 'dusk';
      const targetEmissive1 = ledStatus.led1On
        ? 1.5 + ledStatus.led1Brightness * 2.2
        : 0.0;
      const targetEmissive2 = ledStatus.led2On
        ? 1.5 + ledStatus.led2Brightness * 2.2
        : 0.0;

      ledFixture1.diodeMat.emissiveIntensity = THREE.MathUtils.damp(
        ledFixture1.diodeMat.emissiveIntensity,
        targetEmissive1,
        6,
        dt
      );
      ledFixture2.diodeMat.emissiveIntensity = THREE.MathUtils.damp(
        ledFixture2.diodeMat.emissiveIntensity,
        targetEmissive2,
        6,
        dt
      );

      const poolScale = isDusk ? 0.65 : 0.28;
      ledFixture1.poolMat.opacity = THREE.MathUtils.damp(
        ledFixture1.poolMat.opacity,
        ledStatus.led1On ? ledStatus.led1Brightness * poolScale : 0,
        6,
        dt
      );
      ledFixture2.poolMat.opacity = THREE.MathUtils.damp(
        ledFixture2.poolMat.opacity,
        ledStatus.led2On ? ledStatus.led2Brightness * poolScale : 0,
        6,
        dt
      );

      if (ledFixture1.spotLight) {
        ledFixture1.spotLight.intensity = THREE.MathUtils.damp(
          ledFixture1.spotLight.intensity,
          ledStatus.led1On ? ledStatus.led1Brightness * (isDusk ? 38 : 14) : 0,
          6,
          dt
        );
      }
      if (ledFixture2.spotLight) {
        ledFixture2.spotLight.intensity = THREE.MathUtils.damp(
          ledFixture2.spotLight.intensity,
          ledStatus.led2On ? ledStatus.led2Brightness * (isDusk ? 38 : 14) : 0,
          6,
          dt
        );
      }

      // Junction Cabinet bus LED color reflects active LED load
      inverterBusLedMat.emissive.setHex(
        ledStatus.activeLedCount === 2
          ? 0x22c55e
          : ledStatus.activeLedCount === 1
          ? 0xf59e0b
          : 0x64748b
      );
      inverterBusLedMat.emissiveIntensity =
        ledStatus.activeLedCount > 0 ? 1.8 : 0.25;

      renderer.render(scene, camera);

      uiReportAccumulator += dt;
      if (uiReportAccumulator >= 0.25) {
        uiReportAccumulator = 0;
        const stats: LiveSimStats = {
          activeVehiclesInCorridor: vehicles.length,
          vehiclesPassedCounter: totalPassedCounter,
          instantWakePowerWatts: Number(totalLiveWatts.toFixed(1)),
          meanRotorRpm: Number(meanRpm.toFixed(1)),
          ledStatus,
        };
        setHudStats(stats);
        onLiveStatsRef.current?.(stats);
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => {
      if (!mount || disposed) return;
      const w = mount.clientWidth || 1280;
      const h = mount.clientHeight || 600;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(mount);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost
      );
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      asphaltTex.dispose();
      concreteTex.dispose();
      grassTex.dispose();
      shadowTex.dispose();
      signTex.dispose();
      ledGlowTex.dispose();
      envTexture.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglUnavailable) {
    return (
      <div className="relative w-full h-[540px] bg-slate-900 text-slate-100 flex flex-col items-center justify-center p-8 text-center rounded-xl border border-slate-800">
        <Wind className="w-10 h-10 text-cyan-400 mb-3" />
        <h3 className="text-lg font-semibold">3D WebGL Viewport Unavailable</h3>
        <p className="text-sm text-slate-400 max-w-md mt-1">
          Your browser environment does not support WebGL2 rendering. Aerodynamic wake calculations and efficiency trend charts below remain fully interactive.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[64vh] min-h-[480px] max-h-[700px] bg-slate-900 overflow-hidden rounded-xl border border-slate-200 shadow-sm">
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Top-left live telemetry & LED power readout strip */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-wrap items-center gap-3 bg-slate-950/90 text-slate-100 px-3.5 py-2 rounded-lg border border-slate-700/80 text-xs">
        <span className="font-semibold text-white">4-Lane Median Array</span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-cyan-300">
          {Math.min(24, turbineCount)}/{turbineCount} VAWTs
        </span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-amber-300">
          {hudStats.instantWakePowerWatts.toFixed(1)} W Output
        </span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span
          className={`font-mono tabular-nums ${
            hudStats.ledStatus.led1On ? 'text-emerald-300' : 'text-slate-400'
          }`}
        >
          LED 1: {hudStats.ledStatus.led1On ? 'ON' : 'OFF'}
        </span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span
          className={`font-mono tabular-nums ${
            hudStats.ledStatus.led2On ? 'text-emerald-300' : 'text-slate-400'
          }`}
        >
          LED 2: {hudStats.ledStatus.led2On ? 'ON' : 'OFF'}
        </span>
        <span className="text-slate-500" aria-hidden="true">
          ·
        </span>
        <span className="font-mono tabular-nums text-sky-300">
          LED Perf: {hudStats.ledStatus.ledPerformancePct.toFixed(0)}%
        </span>
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
        }`}
        style={{ maxWidth: 'min(980px, 96vw)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1 bg-slate-950/92 text-slate-200 hover:text-white text-xs font-medium rounded-t-lg border border-b-0 border-slate-700/80 whitespace-nowrap shrink-0 cursor-pointer"
          aria-label={dockCollapsed ? 'Show 3D Controls' : 'Hide 3D Controls'}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Hide Controls (H)</span>
            </>
          )}
        </button>

        <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 bg-slate-950/92 border border-slate-700/80 rounded-xl shadow-lg">
          <button
            type="button"
            onClick={() => setIsPlaying((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Resume</span>
              </>
            )}
          </button>

          <div className="h-5 w-px bg-slate-700 mx-0.5 hidden sm:block" />

          {/* Camera Presets */}
          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
            <Camera className="w-3.5 h-3.5 text-slate-400 mx-1.5 shrink-0" />
            {(Object.keys(CAMERA_PRESETS) as CameraPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectPreset(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activePreset === key
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {CAMERA_PRESETS[key].label}
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-slate-700 mx-0.5 hidden sm:block" />

          {/* LED Power Mode Control */}
          <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
            <Lightbulb className="w-3.5 h-3.5 text-amber-300 mx-1.5 shrink-0" />
            {(
              [
                ['auto', 'LED Auto'],
                ['on', 'LED On'],
                ['off', 'LED Off'],
              ] as [LedOverrideMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeLedOverrideMode(mode)}
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  ledOverrideMode === mode
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowWakeFlow((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showWakeFlow
                ? 'bg-sky-950/90 border-sky-600/70 text-sky-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span>Wake Airflow</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setLightingMode((m) => (m === 'daylight' ? 'dusk' : 'daylight'))
            }
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 border border-slate-700 text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lightingMode === 'daylight' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Daylight</span>
              </>
            ) : (
              <>
                <Sunset className="w-3.5 h-3.5 text-orange-400" />
                <span>Dusk</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
