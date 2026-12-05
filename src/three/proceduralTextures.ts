import * as THREE from 'three';

/**
 * Generates a high-detail 2-lane divided highway carriageway asphalt texture
 * with realistic aggregate grain, tire wear tracks, dashed lane line,
 * yellow median line, and white outer edge line.
 */
export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#262a31';
  ctx.fillRect(0, 0, width, height);

  // Micro-aggregate noise
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 20;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle darker tire-wear tracks in both lanes
  const laneCenters = [width * 0.27, width * 0.73];
  for (const cx of laneCenters) {
    const grad = ctx.createLinearGradient(cx - 140, 0, cx + 140, 0);
    grad.addColorStop(0, 'rgba(12, 15, 20, 0)');
    grad.addColorStop(0.28, 'rgba(10, 12, 16, 0.26)');
    grad.addColorStop(0.5, 'rgba(12, 15, 20, 0.06)');
    grad.addColorStop(0.72, 'rgba(10, 12, 16, 0.26)');
    grad.addColorStop(1, 'rgba(12, 15, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 140, 0, 280, height);
  }

  // Left solid yellow median edge line
  ctx.fillStyle = '#eab308';
  ctx.fillRect(24, 0, 18, height);

  // Right solid white outer edge line
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(width - 42, 0, 18, height);

  // Dashed white lane divider down the middle
  ctx.fillStyle = '#f8fafc';
  const dashCount = 4;
  const step = height / dashCount;
  const dashLen = step * 0.42;
  for (let d = 0; d < dashCount; d++) {
    const y = d * step + 28;
    ctx.fillRect(width * 0.5 - 8, y, 16, dashLen);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 10);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a realistic 4-way intersection asphalt deck texture with
 * zebra crosswalks, stop bars, and intersection junction markings.
 */
export function createIntersectionAsphaltTexture(
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  let seed = 2026;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle darkened tire-scrub circle in junction center
  const centerGrad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    30,
    size / 2,
    size / 2,
    360
  );
  centerGrad.addColorStop(0, 'rgba(10, 12, 16, 0.22)');
  centerGrad.addColorStop(1, 'rgba(10, 12, 16, 0)');
  ctx.fillStyle = centerGrad;
  ctx.fillRect(0, 0, size, size);

  // Crosswalk zebra stripes on all 4 sides of the 24m x 24m intersection box
  ctx.fillStyle = '#e2e8f0';
  const stripeW = 22;
  const stripeGap = 24;
  const cwBandDepth = 86;
  const cwOffset = 72;

  // Top & Bottom crosswalks (spanning central lanes)
  for (let x = 160; x <= size - 180; x += stripeW + stripeGap) {
    ctx.fillRect(x, cwOffset, stripeW, cwBandDepth);
    ctx.fillRect(x, size - cwOffset - cwBandDepth, stripeW, cwBandDepth);
  }

  // Left & Right crosswalks
  for (let y = 160; y <= size - 180; y += stripeW + stripeGap) {
    ctx.fillRect(cwOffset, y, cwBandDepth, stripeW);
    ctx.fillRect(size - cwOffset - cwBandDepth, y, cwBandDepth, stripeW);
  }

  // Solid white stop bars on the approaching (right-hand) half of each arm
  ctx.fillStyle = '#f8fafc';
  // North approach (coming down toward +Z on left half x < 512)
  ctx.fillRect(160, 26, 320, 18);
  // South approach (coming up toward -Z on right half x > 512)
  ctx.fillRect(544, size - 44, 320, 18);
  // West approach (coming right toward +X on bottom half y > 512)
  ctx.fillRect(26, 544, 18, 320);
  // East approach (coming left toward -X on top half y < 512)
  ctx.fillRect(size - 44, 160, 18, 320);

  // Subtle dashed center box guide lines
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 16]);
  ctx.strokeRect(180, 180, size - 360, size - 360);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates weathered concrete texture for Jersey median barriers and curbs.
 */
export function createConcreteTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a1a7b0';
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 7000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3;
    const shade = 135 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade + 5}, 0.28)`;
    ctx.fillRect(x, y, r, r);
  }

  // Expansion joints
  ctx.strokeStyle = 'rgba(55, 65, 81, 0.35)';
  ctx.lineWidth = 3;
  for (let y = 64; y < size; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 12);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates natural roadside grass & earth embankment texture.
 */
export function createTerrainGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4a6142';
  ctx.fillRect(0, 0, size, size);

  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 2 + rand() * 5;
    const h = 2 + rand() * 5;
    const g = 80 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgba(${g - 18}, ${g + 12}, ${g - 24}, 0.36)`;
    ctx.fillRect(x, y, w, h);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(28, 28);
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a soft radial contact shadow texture for vehicles and pedestals.
 */
export function createRadialShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.1,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(6, 10, 18, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.34)');
  grad.addColorStop(1, 'rgba(6, 10, 18, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
