import * as THREE from 'three';

export interface SharedSceneMaterials {
  aluminumBlade: THREE.MeshPhysicalMaterial;
  chromeShaft: THREE.MeshStandardMaterial;
  darkSteelHousing: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  alloyRim: THREE.MeshStandardMaterial;
  tintedGlass: THREE.MeshPhysicalMaterial;
  headlightEmissive: THREE.MeshStandardMaterial;
  taillightEmissive: THREE.MeshStandardMaterial;
  trailerWhite: THREE.MeshStandardMaterial;
  shadowPlane: THREE.MeshBasicMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
}

export interface SavoniusTurbineInstance {
  root: THREE.Group;
  rotor: THREE.Group;
  statusMat: THREE.MeshStandardMaterial;
  angularVelocity: number;
  xPos: number;
  zPos: number;
}

export type VehicleClass = 'sedan' | 'suv' | 'van' | 'semi';
export type RoadAxis = 'ns' | 'ew';

export interface VehicleInstance {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  vehicleClass: VehicleClass;
  wakeStrength: number;
  lengthM: number;
  axis: RoadAxis;
  laneCoord: number; // X if axis==='ns', Z if axis==='ew'
  direction: 1 | -1; // -1 moves toward -axis, +1 moves toward +axis
  posAlongAxis: number; // Z if axis==='ns', X if axis==='ew'
  speedMs: number;
  maxSpeedMs: number;
  baseSpeedFactor: number;
}

/**
 * Generates a continuously twisted 180-degree Helical Savonius blade geometry
 * with realistic crescent scoop profile and finite shell thickness.
 */
function createHelicalSavoniusBladeGeometry(
  scoopRadius: number,
  scoopOffset: number,
  thickness: number,
  height: number,
  phaseOffsetRad: number
): THREE.BufferGeometry {
  const heightSegs = 28;
  const arcSegs = 14;
  const totalTwist = Math.PI; // 180-degree helical sweep from bottom to top

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Cross-section points: outer arc (0..arcSegs) then inner arc back (arcSegs..0) -> closed ring
  const ringPts = (arcSegs + 1) * 2;

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const y = v * height;
    const twist = phaseOffsetRad + v * totalTwist;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);

    const pushRotated = (lx: number, lz: number, uCoord: number) => {
      const wx = lx * cosT - lz * sinT;
      const wz = lx * sinT + lz * cosT;
      positions.push(wx, y, wz);
      uvs.push(uCoord, v);
    };

    // Outer semicircle surface
    for (let ia = 0; ia <= arcSegs; ia++) {
      const theta = (ia / arcSegs) * Math.PI;
      const lx = scoopOffset + Math.cos(theta) * scoopRadius;
      const lz = Math.sin(theta) * scoopRadius;
      pushRotated(lx, lz, ia / arcSegs);
    }

    // Inner semicircle surface
    const rInner = Math.max(0.02, scoopRadius - thickness);
    for (let ia = arcSegs; ia >= 0; ia--) {
      const theta = (ia / arcSegs) * Math.PI;
      const lx = scoopOffset + Math.cos(theta) * rInner;
      const lz = Math.sin(theta) * rInner;
      pushRotated(lx, lz, ia / arcSegs);
    }
  }

  // Connect rings with quads
  for (let iy = 0; iy < heightSegs; iy++) {
    const rowA = iy * ringPts;
    const rowB = (iy + 1) * ringPts;
    for (let ip = 0; ip < ringPts; ip++) {
      const next = (ip + 1) % ringPts;
      const a = rowA + ip;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + ip;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a composite 10-part Helical Savonius Vertical Axis Wind Turbine (VAWT)
 * pivoted cleanly at bottom-center (y = 0 sits flush on top of the median barrier).
 */
export function createSavoniusTurbine(
  mats: SharedSceneMaterials,
  isSoftwareGl: boolean
): SavoniusTurbineInstance {
  const root = new THREE.Group();

  // 1. Heavy steel anchor baseplate
  const basePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.64, 0.06, 0.64),
    mats.darkSteelHousing
  );
  basePlate.position.y = 0.03;
  basePlate.castShadow = !isSoftwareGl;
  basePlate.receiveShadow = true;
  root.add(basePlate);

  // 2. Corner anchor bolts
  const boltGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.05, 8);
  for (const [bx, bz] of [
    [-0.23, -0.23],
    [0.23, -0.23],
    [-0.23, 0.23],
    [0.23, 0.23],
  ]) {
    const bolt = new THREE.Mesh(boltGeo, mats.chromeShaft);
    bolt.position.set(bx, 0.075, bz);
    root.add(bolt);
  }

  // 3. Generator housing pedestal with heat-sink collar & safety band
  const genMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.27, 0.44, 24),
    mats.darkSteelHousing
  );
  genMesh.position.y = 0.28;
  genMesh.castShadow = !isSoftwareGl;
  genMesh.receiveShadow = true;
  root.add(genMesh);

  const safetyBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.255, 0.265, 0.07, 24),
    mats.hazardYellow
  );
  safetyBand.position.y = 0.14;
  root.add(safetyBand);

  // 4. Cooling fin ring
  const finMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.255, 0.255, 0.12, 24),
    mats.darkSteelHousing
  );
  finMesh.position.y = 0.3;
  root.add(finMesh);

  // 5. Telemetry status ring (glows brighter cyan as wake RPM rises)
  const statusMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.4,
    roughness: 0.25,
    metalness: 0.3,
  });
  const statusRingGeo = new THREE.TorusGeometry(0.215, 0.018, 10, 24);
  statusRingGeo.rotateX(Math.PI / 2);
  const statusRing = new THREE.Mesh(statusRingGeo, statusMat);
  statusRing.position.y = 0.49;
  root.add(statusRing);

  // 6. Central rotating helical assembly
  const rotor = new THREE.Group();
  rotor.position.y = 0.52;
  root.add(rotor);

  // Polished stainless central torque shaft
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.048, 2.08, 16),
    mats.chromeShaft
  );
  shaft.position.y = 1.04;
  shaft.castShadow = !isSoftwareGl;
  rotor.add(shaft);

  // Lower, middle & upper precision aluminum spider rings / endplates
  const plateGeo = new THREE.CylinderGeometry(0.51, 0.51, 0.032, 32);
  for (const py of [0.05, 0.98, 1.92]) {
    const plate = new THREE.Mesh(plateGeo, mats.darkSteelHousing);
    plate.position.y = py;
    plate.castShadow = !isSoftwareGl;
    plate.receiveShadow = true;
    rotor.add(plate);
  }

  // Twin opposing 180-degree Helical Savonius blades
  const blade1Geo = createHelicalSavoniusBladeGeometry(
    0.265,
    0.205,
    0.026,
    1.86,
    0
  );
  const blade2Geo = createHelicalSavoniusBladeGeometry(
    0.265,
    0.205,
    0.026,
    1.86,
    Math.PI
  );

  const blade1 = new THREE.Mesh(blade1Geo, mats.aluminumBlade);
  blade1.position.y = 0.06;
  blade1.castShadow = !isSoftwareGl;
  blade1.receiveShadow = true;
  rotor.add(blade1);

  const blade2 = new THREE.Mesh(blade2Geo, mats.aluminumBlade);
  blade2.position.y = 0.06;
  blade2.castShadow = !isSoftwareGl;
  blade2.receiveShadow = true;
  rotor.add(blade2);

  // Top bearing cap & ultrasonic wind sensor finial
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.13, 0.14, 16),
    mats.chromeShaft
  );
  cap.position.y = 2.0;
  rotor.add(cap);

  return {
    root,
    rotor,
    statusMat,
    angularVelocity: 1.8,
    xPos: 0,
    zPos: 0,
  };
}

function createWheel(
  radius: number,
  width: number,
  mats: SharedSceneMaterials
): THREE.Group {
  const wheel = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tireRubber);
  wheel.add(tire);

  const rimGeo = new THREE.CylinderGeometry(
    radius * 0.6,
    radius * 0.6,
    width + 0.014,
    16
  );
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, mats.alloyRim);
  wheel.add(rim);

  const hubGeo = new THREE.CylinderGeometry(
    radius * 0.2,
    radius * 0.2,
    width + 0.024,
    10
  );
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, mats.darkSteelHousing);
  wheel.add(hub);

  return wheel;
}

/**
 * Creates a realistic multi-part vehicle (Sedan, SUV, Delivery Van, or Semi-Truck)
 * with dynamic brake light material, oriented facing -Z by default.
 */
export function createVehicleModel(
  vehicleClass: VehicleClass,
  paintHex: number,
  mats: SharedSceneMaterials,
  isSoftwareGl: boolean
): {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  wakeStrength: number;
  lengthM: number;
} {
  const root = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  const bodyPaint = new THREE.MeshPhysicalMaterial({
    color: paintHex,
    metalness: 0.58,
    roughness: 0.24,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.1,
    roughness: 0.25,
  });

  if (vehicleClass === 'sedan') {
    const lengthM = 4.6;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 5.2),
      mats.shadowPlane
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    root.add(shadow);

    const lowerShape = new THREE.Shape();
    lowerShape.moveTo(-2.25, 0.22);
    lowerShape.lineTo(2.25, 0.22);
    lowerShape.lineTo(2.28, 0.65);
    lowerShape.lineTo(1.75, 0.88);
    lowerShape.lineTo(0.85, 1.38);
    lowerShape.lineTo(-0.55, 1.38);
    lowerShape.lineTo(-1.35, 0.88);
    lowerShape.lineTo(-2.22, 0.72);
    lowerShape.lineTo(-2.3, 0.36);
    lowerShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(lowerShape, {
      depth: 1.76,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    bodyGeo.center();
    bodyGeo.rotateY(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, bodyPaint);
    body.position.y = 0.82;
    body.castShadow = !isSoftwareGl;
    body.receiveShadow = true;
    root.add(body);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.58, 0.44, 1.98),
      mats.tintedGlass
    );
    cabin.position.set(0, 1.15, 0.12);
    root.add(cabin);

    const bumperGeo = new THREE.BoxGeometry(1.86, 0.2, 0.14);
    const frontBumper = new THREE.Mesh(bumperGeo, mats.darkSteelHousing);
    frontBumper.position.set(0, 0.32, -2.28);
    root.add(frontBumper);
    const rearBumper = new THREE.Mesh(bumperGeo, mats.darkSteelHousing);
    rearBumper.position.set(0, 0.34, 2.28);
    root.add(rearBumper);

    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.22, 0.06),
      mats.darkSteelHousing
    );
    grille.position.set(0, 0.56, -2.31);
    root.add(grille);

    const lightGeo = new THREE.BoxGeometry(0.34, 0.12, 0.08);
    for (const sx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(lightGeo, mats.headlightEmissive);
      hl.position.set(sx, 0.62, -2.29);
      root.add(hl);
      const tl = new THREE.Mesh(lightGeo, brakeLightMat);
      tl.position.set(sx, 0.74, 2.29);
      root.add(tl);
    }

    for (const sx of [-0.98, 0.98]) {
      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.1, 0.14),
        bodyPaint
      );
      mirror.position.set(sx, 0.96, -0.58);
      root.add(mirror);
    }

    for (const [wx, wy, wz] of [
      [-0.86, 0.34, -1.38],
      [0.86, 0.34, -1.38],
      [-0.86, 0.34, 1.38],
      [0.86, 0.34, 1.38],
    ] as [number, number, number][]) {
      const w = createWheel(0.34, 0.24, mats);
      w.position.set(wx, wy, wz);
      root.add(w);
      wheels.push(w);
    }

    return { root, wheels, brakeLightMat, wakeStrength: 1.0, lengthM };
  }

  if (vehicleClass === 'suv') {
    const lengthM = 4.9;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.65, 5.5),
      mats.shadowPlane
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    root.add(shadow);

    const suvShape = new THREE.Shape();
    suvShape.moveTo(-2.35, 0.28);
    suvShape.lineTo(2.32, 0.28);
    suvShape.lineTo(2.38, 1.05);
    suvShape.lineTo(2.15, 1.65);
    suvShape.lineTo(-0.72, 1.68);
    suvShape.lineTo(-1.42, 1.12);
    suvShape.lineTo(-2.35, 0.96);
    suvShape.lineTo(-2.4, 0.42);
    suvShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(suvShape, {
      depth: 1.92,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    bodyGeo.center();
    bodyGeo.rotateY(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, bodyPaint);
    body.position.y = 1.0;
    body.castShadow = !isSoftwareGl;
    body.receiveShadow = true;
    root.add(body);

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(1.74, 0.52, 2.75),
      mats.tintedGlass
    );
    glass.position.set(0, 1.4, 0.36);
    root.add(glass);

    const railGeo = new THREE.BoxGeometry(0.06, 0.06, 2.2);
    for (const sx of [-0.72, 0.72]) {
      const rail = new THREE.Mesh(railGeo, mats.alloyRim);
      rail.position.set(sx, 1.78, 0.45);
      root.add(rail);
    }

    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.34, 0.08),
      mats.darkSteelHousing
    );
    grille.position.set(0, 0.72, -2.44);
    root.add(grille);

    const lightGeo = new THREE.BoxGeometry(0.36, 0.14, 0.08);
    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(lightGeo, mats.headlightEmissive);
      hl.position.set(sx, 0.78, -2.44);
      root.add(hl);
      const tl = new THREE.Mesh(lightGeo, brakeLightMat);
      tl.position.set(sx, 0.95, 2.42);
      root.add(tl);
    }

    for (const [wx, wy, wz] of [
      [-0.94, 0.4, -1.48],
      [0.94, 0.4, -1.48],
      [-0.94, 0.4, 1.48],
      [0.94, 0.4, 1.48],
    ] as [number, number, number][]) {
      const w = createWheel(0.4, 0.27, mats);
      w.position.set(wx, wy, wz);
      root.add(w);
      wheels.push(w);
    }

    return { root, wheels, brakeLightMat, wakeStrength: 1.45, lengthM };
  }

  if (vehicleClass === 'van') {
    const lengthM = 6.4;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.75, 7.0),
      mats.shadowPlane
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    root.add(shadow);

    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(2.12, 1.85, 2.1),
      bodyPaint
    );
    cab.position.set(0, 1.3, -1.95);
    cab.castShadow = !isSoftwareGl;
    cab.receiveShadow = true;
    root.add(cab);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.72, 0.1),
      mats.tintedGlass
    );
    windshield.position.set(0, 1.66, -2.99);
    root.add(windshield);

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.28, 2.35, 4.1),
      mats.trailerWhite
    );
    box.position.set(0, 1.68, 1.05);
    box.castShadow = !isSoftwareGl;
    box.receiveShadow = true;
    root.add(box);

    const lightGeo = new THREE.BoxGeometry(0.32, 0.14, 0.08);
    for (const sx of [-0.82, 0.82]) {
      const hl = new THREE.Mesh(lightGeo, mats.headlightEmissive);
      hl.position.set(sx, 0.78, -3.02);
      root.add(hl);
      const tl = new THREE.Mesh(lightGeo, brakeLightMat);
      tl.position.set(sx, 0.8, 3.12);
      root.add(tl);
    }

    for (const [wx, wy, wz] of [
      [-0.98, 0.4, -2.05],
      [0.98, 0.4, -2.05],
      [-0.98, 0.4, 2.05],
      [0.98, 0.4, 2.05],
    ] as [number, number, number][]) {
      const w = createWheel(0.4, 0.28, mats);
      w.position.set(wx, wy, wz);
      root.add(w);
      wheels.push(w);
    }

    return { root, wheels, brakeLightMat, wakeStrength: 2.1, lengthM };
  }

  // 18-Wheeler Semi-truck freight hauler
  const lengthM = 12.6;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.15, 13.2),
    mats.shadowPlane
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.025, 0.4);
  root.add(shadow);

  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.26, 6.2),
    mats.darkSteelHousing
  );
  frame.position.set(0, 0.62, -3.2);
  root.add(frame);

  const cabBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.32, 1.95, 2.55),
    bodyPaint
  );
  cabBody.position.set(0, 1.65, -4.1);
  cabBody.castShadow = !isSoftwareGl;
  cabBody.receiveShadow = true;
  root.add(cabBody);

  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.12, 1.55),
    bodyPaint
  );
  hood.position.set(0, 1.24, -5.85);
  hood.castShadow = !isSoftwareGl;
  root.add(hood);

  const fairingGeo = new THREE.CylinderGeometry(0.1, 1.15, 0.95, 4);
  fairingGeo.rotateY(Math.PI / 4);
  const fairing = new THREE.Mesh(fairingGeo, bodyPaint);
  fairing.scale.set(1.4, 1, 1.2);
  fairing.position.set(0, 3.0, -3.95);
  root.add(fairing);

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(2.02, 0.72, 0.1),
    mats.tintedGlass
  );
  windshield.position.set(0, 2.1, -5.36);
  root.add(windshield);

  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.76, 0.1),
    mats.chromeShaft
  );
  grille.position.set(0, 1.16, -6.64);
  root.add(grille);

  const hlGeo = new THREE.BoxGeometry(0.32, 0.16, 0.08);
  for (const sx of [-0.82, 0.82]) {
    const hl = new THREE.Mesh(hlGeo, mats.headlightEmissive);
    hl.position.set(sx, 0.9, -6.64);
    root.add(hl);
  }

  const stackGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.7, 10);
  const tankGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.5, 12);
  tankGeo.rotateX(Math.PI / 2);
  for (const sx of [-1.08, 1.08]) {
    const stack = new THREE.Mesh(stackGeo, mats.chromeShaft);
    stack.position.set(sx, 2.15, -2.9);
    root.add(stack);

    const tank = new THREE.Mesh(tankGeo, mats.alloyRim);
    tank.position.set(sx * 0.85, 0.62, -3.7);
    root.add(tank);
  }

  const trailer = new THREE.Mesh(
    new THREE.BoxGeometry(2.48, 2.85, 9.2),
    mats.trailerWhite
  );
  trailer.position.set(0, 2.38, 1.75);
  trailer.castShadow = !isSoftwareGl;
  trailer.receiveShadow = true;
  root.add(trailer);

  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 0.42, 4.6),
    mats.darkSteelHousing
  );
  skirt.position.set(0, 0.72, 1.2);
  root.add(skirt);

  const tlGeo = new THREE.BoxGeometry(0.4, 0.14, 0.08);
  for (const sx of [-0.92, 0.92]) {
    const tl = new THREE.Mesh(tlGeo, brakeLightMat);
    tl.position.set(sx, 0.96, 6.36);
    root.add(tl);
  }

  for (const wz of [-5.5, -2.55, -1.35, 4.15, 5.35]) {
    for (const sx of [-1.08, 1.08]) {
      const w = createWheel(0.48, 0.3, mats);
      w.position.set(sx, 0.48, wz);
      root.add(w);
      wheels.push(w);
    }
  }

  return { root, wheels, brakeLightMat, wakeStrength: 3.1, lengthM };
}

/**
 * Creates a continuous beveled concrete Jersey barrier along a median segment.
 */
export function createJerseyBarrier(
  lengthM: number,
  concreteMat: THREE.Material,
  isSoftwareGl: boolean
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-0.52, 0);
  shape.lineTo(0.52, 0);
  shape.lineTo(0.44, 0.26);
  shape.lineTo(0.22, 0.45);
  shape.lineTo(0.18, 1.05);
  shape.lineTo(-0.18, 1.05);
  shape.lineTo(-0.22, 0.45);
  shape.lineTo(-0.44, 0.26);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthM,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -lengthM / 2);

  const mesh = new THREE.Mesh(geo, concreteMat);
  mesh.castShadow = !isSoftwareGl;
  mesh.receiveShadow = true;
  return mesh;
}
