import * as THREE from 'three';
import type { RaceTimeOfDay } from '../types.ts';
import {
  CALDER_BARRIER_HALF_WIDTH_M,
  CALDER_CURB_OUTER_M,
  CALDER_HALF_WIDTH_M,
  CALDER_TURNS,
  sharedCalderTrack,
} from '../race/calderParkTrackData.ts';
import {
  createCalderScoreboardTexture,
  createWeatheredConcreteTexture,
  loadEnvironmentTexture,
} from '../materials/environmentTextures.ts';
import { StaticGeometryBatcher } from './geometryBatch.ts';

export const CALDER_TERRAIN_BASE_Y = -1.6;

export const CALDER_BRAKE_BOARD_LAYOUT = {
  signCenterX: 0.0,
  signDepthX: 0.08,
  postCenterX: 0.095,
  postDepthX: 0.12,
  postHeight: 2.2,
  postCenterY: 0.8,
} as const;

export const CALDER_XMAS_TREE_LAYOUT = {
  panelCenterX: 0.0,
  panelDepthX: 0.18,
  mastCenterX: 0.18,
  mastDepthX: 0.24,
  mastHeight: 3.9,
  mastCenterY: 1.65,
} as const;

export interface CalderLightingPreset {
  sunColor: string;
  sunIntensity: number;
  sunOffset: readonly [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  spotIntensity: number;
  beamOpacity: number;
}

function createRippleCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  let seed = 77319;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#cc2222' : '#eceff4';
    ctx.fillRect(0, i * 128, 128, 128);
  }

  // Rumble ridge shadows & concrete texture speckles
  for (let y = 0; y < 512; y += 24) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.fillRect(0, y, 128, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(0, y + 5, 128, 3);
  }

  // Authentic rubber tyre scuffs across the apex edge
  for (let i = 0; i < 380; i++) {
    const x = rand() * 128;
    const y = rand() * 512;
    ctx.fillStyle = `rgba(20, 22, 26, ${0.06 + rand() * 0.16})`;
    ctx.fillRect(x, y, 4 + rand() * 12, 8 + rand() * 24);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createCheckeredLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#eef2f6' : '#151921';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  // Subtle rubber wear down center lanes
  ctx.fillStyle = 'rgba(15, 18, 24, 0.18)';
  ctx.fillRect(150, 0, 72, 128);
  ctx.fillRect(290, 0, 72, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBrakeBoardTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 72px "SF Pro Display", system-ui, sans-serif';
  ctx.fillText(label, 128, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCalderSkyDome(): {
  material: THREE.ShaderMaterial;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uStarIntensity: { value: number };
  };
} {
  const uniforms = {
    uTopColor: { value: new THREE.Color('#1d5fb5') },
    uMidColor: { value: new THREE.Color('#6db0ea') },
    uHorizonColor: { value: new THREE.Color('#dceeff') },
    uSunDir: { value: new THREE.Vector3(0.45, 0.65, -0.58).normalize() },
    uSunColor: { value: new THREE.Color('#fff9e6') },
    uStarIntensity: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStarIntensity;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.78, h));

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 18.0) * 0.42;
        col += uSunColor * smoothstep(0.9965, 0.999, sunDot) * 1.8;

        if (uStarIntensity > 0.01 && h > 0.08) {
          vec3 grid = floor(d * 190.0);
          float s = step(0.9965, hash(grid)) * smoothstep(0.08, 0.36, h) * uStarIntensity;
          col += vec3(0.84, 0.91, 1.0) * s;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { material, uniforms };
}

function evalCatmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function evalCatmullRomDeriv(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return (
    0.5 *
    ((-p0 + p2) +
      2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t +
      3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t2)
  );
}

function sampleSmoothTrackPoint(segIndex: number, t: number): {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
} {
  const segs = sharedCalderTrack.segments;
  const n = segs.length;
  const i0 = ((segIndex - 1) % n + n) % n;
  const i1 = ((segIndex % n) + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;
  const p0 = segs[i0];
  const p1 = segs[i1];
  const p2 = segs[i2];
  const p3 = segs[i3];

  const x = evalCatmullRom(p0.ax, p1.ax, p2.ax, p3.ax, t);
  const y = evalCatmullRom(p0.ay, p1.ay, p2.ay, p3.ay, t);
  const z = evalCatmullRom(p0.az, p1.az, p2.az, p3.az, t);
  const dx = evalCatmullRomDeriv(p0.ax, p1.ax, p2.ax, p3.ax, t);
  const dz = evalCatmullRomDeriv(p0.az, p1.az, p2.az, p3.az, t);
  const len = Math.max(1e-6, Math.hypot(dx, dz));
  const tx = dx / len;
  const tz = dz / len;
  return { x, y, z, rx: -tz, rz: tx };
}

/**
 * Builds a smooth Catmull-Rom subdivided closed 3D ribbon following the Calder Park centerline
 * between lateral offsets [leftOffsetM, rightOffsetM] with vertical offset yOffset.
 */
export function buildClosedTrackRibbon(
  leftOffsetM: number,
  rightOffsetM: number,
  yOffset: number,
  vRepeatMeters: number,
  outerYDrop = 0,
): THREE.BufferGeometry {
  const segs = sharedCalderTrack.segments;
  const n = segs.length;
  const subdivs = 3;
  const totalSteps = n * subdivs;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let step = 0; step <= totalSteps; step++) {
    const segIdx = Math.floor(step / subdivs) % n;
    const subIdx = step % subdivs;
    const t = step === totalSteps ? 0 : subIdx / subdivs;
    const pt = sampleSmoothTrackPoint(step === totalSteps ? 0 : segIdx, t);
    const distM =
      step === totalSteps
        ? sharedCalderTrack.totalLengthM
        : segs[segIdx].cumStartM + segs[segIdx].len * t;
    const v = distM / vRepeatMeters;

    const lx = pt.x + pt.rx * leftOffsetM;
    const ly = pt.y + yOffset + (leftOffsetM < 0 ? outerYDrop : 0);
    const lz = pt.z + pt.rz * leftOffsetM;

    const rx = pt.x + pt.rx * rightOffsetM;
    const ry = pt.y + yOffset + (rightOffsetM > 0 ? outerYDrop : 0);
    const rz = pt.z + pt.rz * rightOffsetM;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, v, 1, v);

    if (step < totalSteps) {
      const base = step * 2;
      // CCW winding when viewed from +Y so face normals point upward (+Y)
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a smooth Catmull-Rom subdivided open ribbon geometry for a sub-range of spline segments
 * (e.g., curbs, gravel traps).
 */
export function buildPartialRibbon(
  startIdx: number,
  endIdx: number,
  leftOffsetM: number,
  rightOffsetM: number,
  yOffset: number,
  vRepeatMeters: number,
): THREE.BufferGeometry {
  const segs = sharedCalderTrack.segments;
  const n = segs.length;
  const subdivs = 3;
  const count = endIdx - startIdx;
  const totalSteps = count * subdivs;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accumM = 0;

  for (let step = 0; step <= totalSteps; step++) {
    const segOffset = Math.floor(step / subdivs);
    const subIdx = step % subdivs;
    const segIdx = startIdx + segOffset;
    const t = step === totalSteps ? 0 : subIdx / subdivs;
    const pt = sampleSmoothTrackPoint(segIdx, t);

    if (step > 0) {
      const prevSegIdx = (((startIdx + Math.floor((step - 1) / subdivs)) % n) + n) % n;
      accumM += segs[prevSegIdx].len / subdivs;
    }
    const v = accumM / vRepeatMeters;

    positions.push(
      pt.x + pt.rx * leftOffsetM,
      pt.y + yOffset,
      pt.z + pt.rz * leftOffsetM,
      pt.x + pt.rx * rightOffsetM,
      pt.y + yOffset,
      pt.z + pt.rz * rightOffsetM,
    );
    uvs.push(0, v, 1, v);

    if (step < totalSteps) {
      const base = step * 2;
      // CCW winding when viewed from +Y so face normals point upward (+Y)
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

interface TerrainSegCache {
  ax: number;
  ay: number;
  az: number;
  dx: number;
  dy: number;
  dz: number;
  l2: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const TERRAIN_SHELF_RADIUS_M = 19.0;
const TERRAIN_SLOPE_WIDTH_M = 28.0;
const TERRAIN_MAX_INFLUENCE_M = TERRAIN_SHELF_RADIUS_M + TERRAIN_SLOPE_WIDTH_M;

let cachedTerrainSegs: TerrainSegCache[] | null = null;
let cachedTrackBounds: { minX: number; maxX: number; minZ: number; maxZ: number } | null = null;

function getTerrainSegCache(): {
  segs: TerrainSegCache[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  if (cachedTerrainSegs && cachedTrackBounds) {
    return { segs: cachedTerrainSegs, bounds: cachedTrackBounds };
  }
  const src = sharedCalderTrack.segments;
  const segs: TerrainSegCache[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < src.length; i++) {
    const s = src[i];
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const dz = s.bz - s.az;
    const sMinX = Math.min(s.ax, s.bx);
    const sMaxX = Math.max(s.ax, s.bx);
    const sMinZ = Math.min(s.az, s.bz);
    const sMaxZ = Math.max(s.az, s.bz);
    if (sMinX < minX) minX = sMinX;
    if (sMaxX > maxX) maxX = sMaxX;
    if (sMinZ < minZ) minZ = sMinZ;
    if (sMaxZ > maxZ) maxZ = sMaxZ;
    segs.push({
      ax: s.ax,
      ay: s.ay,
      az: s.az,
      dx,
      dy,
      dz,
      l2: Math.max(1e-8, dx * dx + dz * dz),
      minX: sMinX,
      maxX: sMaxX,
      minZ: sMinZ,
      maxZ: sMaxZ,
    });
  }

  cachedTerrainSegs = segs;
  cachedTrackBounds = { minX, maxX, minZ, maxZ };
  return { segs, bounds: cachedTrackBounds };
}

function smoothFalloff(u: number): number {
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  return 1 - u * u * (3 - 2 * u);
}

/**
 * Evaluates the continuous contoured ground height of the Calder Park Raceway terrain
 * at world (x, z). Smoothly supports the entire 2.28 km loop (including the +7.0 m
 * Turn 2-6 hill section) down to the surrounding Victorian plains (-1.6 m), while
 * staying strictly below the driving/runoff corridor and central paddock apron.
 */
export function sampleCalderTerrainY(x: number, z: number): number {
  const { segs, bounds } = getTerrainSegCache();
  if (
    x < bounds.minX - TERRAIN_MAX_INFLUENCE_M ||
    x > bounds.maxX + TERRAIN_MAX_INFLUENCE_M ||
    z < bounds.minZ - TERRAIN_MAX_INFLUENCE_M ||
    z > bounds.maxZ + TERRAIN_MAX_INFLUENCE_M
  ) {
    return CALDER_TERRAIN_BASE_Y;
  }

  let bestH = CALDER_TERRAIN_BASE_Y;
  let minD = Infinity;
  let nearY = 0;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (
      x < s.minX - TERRAIN_MAX_INFLUENCE_M ||
      x > s.maxX + TERRAIN_MAX_INFLUENCE_M ||
      z < s.minZ - TERRAIN_MAX_INFLUENCE_M ||
      z > s.maxZ + TERRAIN_MAX_INFLUENCE_M
    ) {
      continue;
    }
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2));
    const px = s.ax + s.dx * t;
    const pz = s.az + s.dz * t;
    const py = s.ay + s.dy * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < minD) {
      minD = d;
      nearY = py;
    }
    if (d < TERRAIN_MAX_INFLUENCE_M) {
      const f = smoothFalloff((d - TERRAIN_SHELF_RADIUS_M) / TERRAIN_SLOPE_WIDTH_M);
      const h = CALDER_TERRAIN_BASE_Y + (py - 0.25 - CALDER_TERRAIN_BASE_Y) * f;
      if (h > bestH) bestH = h;
    }
  }

  // Keep terrain strictly below asphalt, curbs, gravel traps, and runoff inside the barrier corridor
  if (minD < 20.5) {
    const corrBlend = smoothFalloff((minD - 17.5) / 3.0);
    const maxAllowed = nearY - 0.25 - 0.25 * corrBlend;
    if (bestH > maxAllowed) bestH = maxAllowed;
  }

  // Smooth plateau carve for the infield paddock (x ∈ [-113, 97], z ∈ [22, 78], topY = -0.32)
  // so the hillside rises cleanly behind the paddock without burying hardstand or transporters
  const padDx = Math.max(-116 - x, 0, x - 100);
  const padDz = Math.max(19 - z, 0, z - 81);
  const padD = Math.hypot(padDx, padDz);
  if (padD < 10) {
    const padBlend = smoothFalloff(padD / 10);
    const padTarget = Math.min(bestH, -0.75);
    bestH = bestH * (1 - padBlend) + padTarget * padBlend;
  }

  return bestH;
}

/**
 * Builds a single-draw-call non-uniform 2400x2400 m terrain heightfield mesh:
 * dense grid across the Calder Park circuit footprint seamlessly fanning out
 * to the flat surrounding plains at y = -1.6 m.
 */
export function buildCalderTerrainGeometry(isMobile: boolean): THREE.BufferGeometry {
  const innerMinX = -520;
  const innerMaxX = 670;
  const innerMinZ = -80;
  const innerMaxZ = 260;
  const outerMinX = -1040;
  const outerMaxX = 1360;
  const outerMinZ = -1050;
  const outerMaxZ = 1350;

  const innerCols = isMobile ? 120 : 180;
  const innerRows = isMobile ? 46 : 68;
  const outerRings = 8;

  const xs: number[] = [];
  for (let i = 0; i < outerRings; i++) {
    const frac = Math.pow((outerRings - i) / outerRings, 1.6);
    xs.push(innerMinX - (innerMinX - outerMinX) * frac);
  }
  for (let i = 0; i <= innerCols; i++) {
    xs.push(innerMinX + (innerMaxX - innerMinX) * (i / innerCols));
  }
  for (let i = 1; i <= outerRings; i++) {
    const frac = Math.pow(i / outerRings, 1.6);
    xs.push(innerMaxX + (outerMaxX - innerMaxX) * frac);
  }

  const zs: number[] = [];
  for (let i = 0; i < outerRings; i++) {
    const frac = Math.pow((outerRings - i) / outerRings, 1.6);
    zs.push(innerMinZ - (innerMinZ - outerMinZ) * frac);
  }
  for (let i = 0; i <= innerRows; i++) {
    zs.push(innerMinZ + (innerMaxZ - innerMinZ) * (i / innerRows));
  }
  for (let i = 1; i <= outerRings; i++) {
    const frac = Math.pow(i / outerRings, 1.6);
    zs.push(innerMaxZ + (outerMaxZ - innerMaxZ) * frac);
  }

  const cols = xs.length;
  const rows = zs.length;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const spanX = outerMaxX - outerMinX;
  const spanZ = outerMaxZ - outerMinZ;

  let pIdx = 0;
  let uvIdx = 0;
  for (let iz = 0; iz < rows; iz++) {
    const wz = zs[iz];
    const v = (wz - outerMinZ) / spanZ;
    for (let ix = 0; ix < cols; ix++) {
      const wx = xs[ix];
      const wy = sampleCalderTerrainY(wx, wz);
      positions[pIdx++] = wx;
      positions[pIdx++] = wy;
      positions[pIdx++] = wz;
      uvs[uvIdx++] = (wx - outerMinX) / spanX;
      uvs[uvIdx++] = v;
    }
  }

  const quadCount = (cols - 1) * (rows - 1);
  const indices = new Uint32Array(quadCount * 6);
  let iIdx = 0;
  for (let iz = 0; iz < rows - 1; iz++) {
    const row0 = iz * cols;
    const row1 = (iz + 1) * cols;
    for (let ix = 0; ix < cols - 1; ix++) {
      const a = row0 + ix;
      const b = row1 + ix;
      const c = row0 + ix + 1;
      const d = row1 + ix + 1;
      // CCW winding when viewed from +Y so face normals point upward (+Y)
      indices[iIdx++] = a;
      indices[iIdx++] = b;
      indices[iIdx++] = c;
      indices[iIdx++] = c;
      indices[iIdx++] = b;
      indices[iIdx++] = d;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a 3-column closed grass shoulder ribbon along either side (-1 left, +1 right)
 * of the Calder Park asphalt:
 *   - Asphalt edge (±6.2 m) at y = trackY - 0.05 m
 *   - Barrier shelf (±18.0 m, just outside Armco wall) at y = trackY - 0.18 m
 *   - Buried tuck lip (±21.8 m, safely inside min 22.53 m corner radius) diving
 *     strictly underground below sampleCalderTerrainY() so zero air gap can ever show.
 */
export function buildTuckedShoulderRibbon(side: -1 | 1, vRepeatMeters = 18): THREE.BufferGeometry {
  const segs = sharedCalderTrack.segments;
  const n = segs.length;
  const subdivs = 3;
  const totalSteps = n * subdivs;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const innerOff = CALDER_HALF_WIDTH_M;
  const barrierOff = CALDER_BARRIER_HALF_WIDTH_M + 0.5;
  const tuckOff = CALDER_BARRIER_HALF_WIDTH_M + 4.3;

  for (let step = 0; step <= totalSteps; step++) {
    const segIdx = Math.floor(step / subdivs) % n;
    const subIdx = step % subdivs;
    const t = step === totalSteps ? 0 : subIdx / subdivs;
    const pt = sampleSmoothTrackPoint(step === totalSteps ? 0 : segIdx, t);
    const distM =
      step === totalSteps
        ? sharedCalderTrack.totalLengthM
        : segs[segIdx].cumStartM + segs[segIdx].len * t;
    const v = distM / vRepeatMeters;

    const inX = pt.x + pt.rx * side * innerOff;
    const inY = pt.y - 0.05;
    const inZ = pt.z + pt.rz * side * innerOff;

    const midX = pt.x + pt.rx * side * barrierOff;
    const midY = pt.y - 0.18;
    const midZ = pt.z + pt.rz * side * barrierOff;

    const outX = pt.x + pt.rx * side * tuckOff;
    const outZ = pt.z + pt.rz * side * tuckOff;
    const outY = Math.min(pt.y - 0.85, sampleCalderTerrainY(outX, outZ) - 0.55);

    // Order columns left-to-right (most negative offset -> most positive offset)
    // so CCW winding produces upward-facing (+Y) normals on both sides.
    if (side === 1) {
      positions.push(inX, inY, inZ, midX, midY, midZ, outX, outY, outZ);
      uvs.push(0, v, 0.78, v, 1, v);
    } else {
      positions.push(outX, outY, outZ, midX, midY, midZ, inX, inY, inZ);
      uvs.push(0, v, 0.22, v, 1, v);
    }

    if (step < totalSteps) {
      const base = step * 3;
      const next = (step + 1) * 3;
      for (let c = 0; c < 2; c++) {
        indices.push(base + c, base + c + 1, next + c);
        indices.push(base + c + 1, next + c + 1, next + c);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a smooth vertical Armco barrier wall ribbon along a lateral offset from centerline.
 */
function buildBarrierWallRibbon(offsetM: number, heightM = 1.05): THREE.BufferGeometry {
  const segs = sharedCalderTrack.segments;
  const n = segs.length;
  const subdivs = 2;
  const totalSteps = n * subdivs;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let step = 0; step <= totalSteps; step++) {
    const segIdx = Math.floor(step / subdivs) % n;
    const subIdx = step % subdivs;
    const t = step === totalSteps ? 0 : subIdx / subdivs;
    const pt = sampleSmoothTrackPoint(step === totalSteps ? 0 : segIdx, t);
    const distM =
      step === totalSteps
        ? sharedCalderTrack.totalLengthM
        : segs[segIdx].cumStartM + segs[segIdx].len * t;
    const x = pt.x + pt.rx * offsetM;
    const y = pt.y - 0.35;
    const z = pt.z + pt.rz * offsetM;

    positions.push(x, y, z, x, y + heightM, z);
    uvs.push(distM / 6, 0, distM / 6, 1);

    if (step < totalSteps) {
      const base = step * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Authentic 3D Calder Park Raceway (National Circuit, Melbourne) environment:
 * - Exact 2.280 km 10-turn circuit with Nano Banana photorealistic track bitumen,
 *   drag-strip burnout concrete, Victorian infield grassland, paddock tarmac, gravel traps,
 *   pit garage facade, and start/finish gantry banner
 * - Populated central infield ("middle of the track"): contoured "Mount Jane" grass hills,
 *   paved paddock hardstand & service lanes, 18-bay pit complex, 1980s Race Control tower,
 *   team hospitality marquees, race transporter trucks, illuminated timing scoreboard,
 *   infield spectator bleachers, corner marshal flag huts, and sponsor hoardings
 * - 3D instanced tyre barrier stacks at heavy braking zones, drag strip Christmas tree,
 *   east-side Calder Park Thunderdome banked oval, eucalyptus gums, and 1991 floodlights
 */
export class CalderParkEnvironment {
  public readonly group = new THREE.Group();

  private readonly skyDome: THREE.Mesh;
  private readonly skyUniforms: ReturnType<typeof createCalderSkyDome>['uniforms'];
  private readonly floodLampMat: THREE.MeshStandardMaterial;
  private readonly scoreboardMat: THREE.MeshStandardMaterial;
  private readonly startLightMats: THREE.MeshStandardMaterial[] = [];
  private readonly trackAsphaltMat: THREE.MeshStandardMaterial;
  private readonly grassMat: THREE.MeshStandardMaterial;
  private readonly grassSkirtMat: THREE.MeshStandardMaterial;
  private readonly moundGrassMat: THREE.MeshStandardMaterial;
  private readonly paddockMat: THREE.MeshStandardMaterial;
  private readonly foliageMat: THREE.MeshStandardMaterial;
  private readonly concreteWallMat: THREE.MeshStandardMaterial;

  private tod: RaceTimeOfDay = 'day';
  private lastCountdownLights = -1;

  constructor(isMobile: boolean) {
    this.group.name = 'CalderParkRaceway';
    this.group.visible = false;

    // 1. Sky Dome (follows car position so horizon never clips)
    const sky = createCalderSkyDome();
    this.skyUniforms = sky.uniforms;
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(950, 32, 20), sky.material);
    this.group.add(this.skyDome);

    // 2. Shared PBR Materials (Nano Banana albedos + subtle bump response)
    const asphaltTex = loadEnvironmentTexture('textures/calder_track_asphalt.jpg', {
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 12,
      isColor: true,
    });
    const asphaltBump = loadEnvironmentTexture('textures/calder_track_asphalt.jpg', {
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: 8,
      isColor: false,
    });
    this.trackAsphaltMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      bumpMap: asphaltBump,
      bumpScale: 0.032,
      roughness: 0.68,
      metalness: 0.08,
      envMapIntensity: 0.78,
    });

    const trackMesh = new THREE.Mesh(
      buildClosedTrackRibbon(-CALDER_HALF_WIDTH_M, CALDER_HALF_WIDTH_M, 0.0, 14.0),
      this.trackAsphaltMat,
    );
    trackMesh.receiveShadow = true;
    this.group.add(trackMesh);

    // Checkered Start/Finish Strip + 8-car staggered FIA Standing-Start Grid Boxes
    const sfMat = new THREE.MeshStandardMaterial({
      map: createCheckeredLineTexture(),
      roughness: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const sfStrip = new THREE.Mesh(new THREE.PlaneGeometry(CALDER_HALF_WIDTH_M * 1.9, 2.3), sfMat);
    sfStrip.rotation.x = -Math.PI / 2;
    sfStrip.rotation.z = Math.PI / 2;
    sfStrip.position.set(0, 0.025, 0);
    sfStrip.receiveShadow = true;
    this.group.add(sfStrip);
    this.buildStartingGridMarkings();

    // FIA Red-and-White Ripple Curbs on corner apexes
    const curbMat = new THREE.MeshStandardMaterial({
      map: createRippleCurbTexture(),
      roughness: 0.56,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.buildCornerCurbs(curbMat);

    // Nano Banana Raked Pea-Gravel Runoff Traps on heavy braking zones
    const gravelTex = loadEnvironmentTexture('textures/calder_gravel_trap.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 2.5,
      repeatY: 1,
      anisotropy: 8,
      isColor: true,
    });
    const gravelMat = new THREE.MeshStandardMaterial({
      map: gravelTex,
      bumpMap: gravelTex,
      bumpScale: 0.065,
      roughness: 0.96,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.buildGravelTraps(gravelMat);

    // Nano Banana Victorian Western Plains Grass (Ground Plane + Track Skirts + Infield Hills)
    const grassTex = loadEnvironmentTexture('textures/calder_infield_grass.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 78,
      repeatY: 78,
      anisotropy: 8,
      isColor: true,
    });
    this.grassMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      bumpMap: grassTex,
      bumpScale: 0.045,
      roughness: 0.94,
      metalness: 0.02,
    });

    const grassSkirtTex = loadEnvironmentTexture('textures/calder_infield_grass.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1.5,
      repeatY: 1.5,
      anisotropy: 8,
      isColor: true,
    });
    this.grassSkirtMat = new THREE.MeshStandardMaterial({
      map: grassSkirtTex,
      bumpMap: grassSkirtTex,
      bumpScale: 0.04,
      roughness: 0.94,
      metalness: 0.02,
    });

    const moundTex = loadEnvironmentTexture('textures/calder_infield_grass.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 10,
      repeatY: 8,
      anisotropy: 8,
      isColor: true,
    });
    this.moundGrassMat = new THREE.MeshStandardMaterial({
      map: moundTex,
      bumpMap: moundTex,
      bumpScale: 0.05,
      color: '#f2eadc',
      roughness: 0.95,
      metalness: 0.02,
    });

    const paddockTex = loadEnvironmentTexture('textures/calder_paddock_tarmac.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 18,
      repeatY: 9,
      anisotropy: 8,
      isColor: true,
    });
    this.paddockMat = new THREE.MeshStandardMaterial({
      map: paddockTex,
      bumpMap: paddockTex,
      bumpScale: 0.028,
      roughness: 0.82,
      metalness: 0.05,
    });

    const foliageTex = loadEnvironmentTexture('textures/eucalyptus_foliage.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 2,
      repeatY: 2,
      anisotropy: 12,
      isColor: true,
    });
    this.foliageMat = new THREE.MeshStandardMaterial({
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.08,
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
    });

    const concreteWallTex = createWeatheredConcreteTexture();
    concreteWallTex.repeat.set(16, 1);
    this.concreteWallMat = new THREE.MeshStandardMaterial({
      map: concreteWallTex,
      bumpMap: concreteWallTex,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.04,
    });

    const leftGrassSkirt = new THREE.Mesh(buildTuckedShoulderRibbon(-1, 18), this.grassSkirtMat);
    leftGrassSkirt.receiveShadow = true;
    const rightGrassSkirt = new THREE.Mesh(buildTuckedShoulderRibbon(1, 18), this.grassSkirtMat);
    rightGrassSkirt.receiveShadow = true;
    this.group.add(leftGrassSkirt, rightGrassSkirt);

    const broadGround = new THREE.Mesh(buildCalderTerrainGeometry(isMobile), this.grassMat);
    broadGround.receiveShadow = true;
    this.group.add(broadGround);

    // Outer & Inner Nano Banana Corrugated W-Beam Armco Steel Safety Barriers
    const armcoTex = loadEnvironmentTexture('textures/armco_barrier_triple.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      anisotropy: 12,
      isColor: true,
    });
    const barrierMat = new THREE.MeshStandardMaterial({
      map: armcoTex,
      bumpMap: armcoTex,
      bumpScale: 0.045,
      color: '#dce3ec',
      metalness: 0.72,
      roughness: 0.36,
      side: THREE.DoubleSide,
    });
    this.group.add(
      new THREE.Mesh(buildBarrierWallRibbon(-CALDER_BARRIER_HALF_WIDTH_M, 1.08), barrierMat),
      new THREE.Mesh(buildBarrierWallRibbon(CALDER_BARRIER_HALF_WIDTH_M, 1.08), barrierMat),
    );

    // 3. Landmarks & Upgraded Middle-of-Track Infield Complex
    this.floodLampMat = new THREE.MeshStandardMaterial({
      color: '#fff8e1',
      emissive: '#ffd580',
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });

    const scoreboardTex = createCalderScoreboardTexture();
    this.scoreboardMat = new THREE.MeshStandardMaterial({
      map: scoreboardTex,
      emissiveMap: scoreboardTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.22,
      roughness: 0.32,
      metalness: 0.15,
    });

    this.buildStartFinishGantry();
    this.buildPitComplexAndMound();
    this.buildInfieldPaddockAndHills(isMobile);
    this.buildInfieldMarshalPostsAndHoardings();
    this.buildDragStripTowerAndChristmasTree();
    this.buildCalderThunderdome();
    this.buildBrakeBoards();
    this.buildFloodlightTowers();
    this.buildTireStacksAndTrees(isMobile);

    this.applyTimeOfDay('day');
  }

  private buildStartingGridMarkings(): void {
    const paintMat = new THREE.MeshBasicMaterial({
      color: '#eef2f7',
      transparent: true,
      opacity: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const frontBarGeom = new THREE.PlaneGeometry(0.18, 2.55);
    const sideBarGeom = new THREE.PlaneGeometry(1.15, 0.16);
    const batch = new StaticGeometryBatcher();

    // Pole slot (x = -3.3, z = 0) plus 7 staggered touring-car grid boxes behind
    const slots: Array<{ x: number; z: number }> = [
      { x: -3.3, z: 0.0 },
      { x: -11.3, z: 2.55 },
      { x: -19.3, z: -2.55 },
      { x: -27.3, z: 2.55 },
      { x: -35.3, z: -2.55 },
      { x: -43.3, z: 2.55 },
      { x: -51.3, z: -2.55 },
      { x: -59.3, z: 2.55 },
    ];

    for (const slot of slots) {
      batch.addTRS(frontBarGeom, paintMat, [slot.x, 0.024, slot.z], [-Math.PI / 2, 0, 0]);
      batch.addTRS(sideBarGeom, paintMat, [slot.x - 0.56, 0.024, slot.z - 1.2], [-Math.PI / 2, 0, 0]);
      batch.addTRS(sideBarGeom, paintMat, [slot.x - 0.56, 0.024, slot.z + 1.2], [-Math.PI / 2, 0, 0]);
    }
    batch.flushInto(this.group);
    frontBarGeom.dispose();
    sideBarGeom.dispose();
  }

  private buildCornerCurbs(curbMat: THREE.MeshStandardMaterial): void {
    const segs = sharedCalderTrack.segments;
    const n = segs.length;
    const threshold = 0.0044;
    const batch = new StaticGeometryBatcher();
    const identity = new THREE.Matrix4();

    let i = 0;
    while (i < n) {
      if (Math.abs(segs[i].curvature) > threshold) {
        const start = Math.max(0, i - 1);
        while (i < n && Math.abs(segs[i].curvature) > threshold * 0.72) i++;
        const end = Math.min(n - 1, i + 1);
        if (end > start) {
          const leftG = buildPartialRibbon(start, end, -CALDER_CURB_OUTER_M, -CALDER_HALF_WIDTH_M + 0.15, 0.02, 2.2);
          const rightG = buildPartialRibbon(start, end, CALDER_HALF_WIDTH_M - 0.15, CALDER_CURB_OUTER_M, 0.02, 2.2);
          batch.add(leftG, curbMat, identity);
          batch.add(rightG, curbMat, identity);
          leftG.dispose();
          rightG.dispose();
        }
      } else {
        i++;
      }
    }
    batch.flushInto(this.group);
  }

  private buildGravelTraps(gravelMat: THREE.MeshStandardMaterial): void {
    const n = sharedCalderTrack.segments.length;
    const batch = new StaticGeometryBatcher();
    const identity = new THREE.Matrix4();
    for (const turn of CALDER_TURNS) {
      if (!turn.gravelSide) continue;
      const centerIdx = Math.round(turn.sFraction * n);
      const halfSpan = 8;
      const leftM = turn.gravelSide === 'left' ? -CALDER_BARRIER_HALF_WIDTH_M + 0.5 : CALDER_CURB_OUTER_M;
      const rightM = turn.gravelSide === 'left' ? -CALDER_CURB_OUTER_M : CALDER_BARRIER_HALF_WIDTH_M - 0.5;
      const g = buildPartialRibbon(centerIdx - halfSpan, centerIdx + halfSpan, leftM, rightM, -0.015, 10);
      batch.add(g, gravelMat, identity, true);
      g.dispose();
    }
    batch.flushInto(this.group);
  }

  private buildStartFinishGantry(): void {
    const gantry = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.78,
      roughness: 0.32,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      metalness: 0.4,
      roughness: 0.55,
    });

    const spanZ = CALDER_HALF_WIDTH_M * 2 + 5.6;
    const height = 8.6;

    // Dual-column truss steel support towers on both sides
    const postGeom = new THREE.BoxGeometry(0.42, height, 0.42);
    for (const side of [-1, 1]) {
      const z = side * (spanZ / 2);
      const pFront = new THREE.Mesh(postGeom, steelMat);
      pFront.position.set(-0.55, height / 2, z);
      const pBack = new THREE.Mesh(postGeom, steelMat);
      pBack.position.set(0.55, height / 2, z);
      gantry.add(pFront, pBack);
    }

    // Overhead bridge box truss beam sized cleanly for the Nano Banana banner (aspect ~3.24:1)
    const bridgeH = 2.35;
    const bannerW = Math.min(spanZ - 1.0, 15.2);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.3, bridgeH, spanZ + 0.9), steelMat);
    bridge.position.set(0, height - 0.35, 0);

    // Nano Banana Calder Park checkered fascia banner (visible from both sides!)
    const bannerTex = loadEnvironmentTexture('textures/calder_gantry_banner.jpg', {
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      anisotropy: 12,
      isColor: true,
    });
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.42,
      metalness: 0.14,
    });
    const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(bannerW, bridgeH - 0.12), bannerMat);
    bannerFront.position.set(-0.67, height - 0.35, 0);
    bannerFront.rotation.y = -Math.PI / 2;

    const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(bannerW, bridgeH - 0.12), bannerMat);
    bannerBack.position.set(0.67, height - 0.35, 0);
    bannerBack.rotation.y = Math.PI / 2;

    // 5-Light Start Housing hanging below the gantry facing the grid (-X)
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.95, 3.9), darkMat);
    housing.position.set(-0.42, height - 2.08, 0);
    gantry.add(bridge, bannerFront, bannerBack, housing);

    const lampGeom = new THREE.CylinderGeometry(0.21, 0.21, 0.14, 16);
    lampGeom.rotateZ(Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#3a0a0a',
        emissive: '#ff1e1e',
        emissiveIntensity: 0.0,
        roughness: 0.2,
      });
      this.startLightMats.push(mat);
      const lamp = new THREE.Mesh(lampGeom, mat);
      lamp.position.set(-0.68, height - 2.08, -1.36 + i * 0.68);
      gantry.add(lamp);
    }

    this.group.add(gantry);
  }

  private buildPitComplexAndMound(): void {
    // Authentic Calder Park 1980s Pit Garages on driver's right (+Z, infield edge of main straight)
    const pitGroup = new THREE.Group();

    const pitFacadeTex = loadEnvironmentTexture('textures/calder_pit_garage.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 3,
      repeatY: 1,
      anisotropy: 12,
      isColor: true,
    });
    const pitFacadeMat = new THREE.MeshStandardMaterial({
      map: pitFacadeTex,
      bumpMap: pitFacadeTex,
      bumpScale: 0.05,
      roughness: 0.68,
      metalness: 0.16,
    });

    const sideWallMat = new THREE.MeshStandardMaterial({
      color: '#dfe3e8',
      roughness: 0.82,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#526174',
      metalness: 0.48,
      roughness: 0.46,
    });
    const redTrimMat = new THREE.MeshStandardMaterial({
      color: '#b91c1c',
      roughness: 0.48,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      metalness: 0.72,
      roughness: 0.38,
    });

    // 96m long x 5.6m tall pit garage block with Nano Banana facade on trackside (-Z) & paddock (+Z)
    const garageMaterials = [
      sideWallMat, // +X
      sideWallMat, // -X
      roofMat, // +Y
      sideWallMat, // -Y
      pitFacadeMat, // +Z (paddock side)
      pitFacadeMat, // -Z (track pit-lane side!)
    ];
    const garage = new THREE.Mesh(new THREE.BoxGeometry(96, 5.6, 12.4), garageMaterials);
    garage.position.set(18, 2.75, 27.2);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(98, 0.42, 15.2), roofMat);
    roof.position.set(18, 5.72, 26.6);
    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(98.2, 0.35, 15.4), redTrimMat);
    roofTrim.position.set(18, 5.95, 26.6);
    pitGroup.add(garage, roof, roofTrim);

    // Rooftop industrial exhaust vents & pit-wall team timing stands (batched by material)
    const pitBatch = new StaticGeometryBatcher();
    const ventGeom = new THREE.BoxGeometry(1.4, 0.75, 1.4);
    for (let vx = -22; vx <= 58; vx += 16) {
      pitBatch.addTRS(ventGeom, steelMat, [vx, 6.45, 27.4]);
    }
    ventGeom.dispose();

    // Iconic 1980s Calder Park Race Control & Timing Tower above pit complex
    const controlBase = new THREE.Mesh(new THREE.BoxGeometry(18, 4.6, 8.2), this.concreteWallMat);
    controlBase.position.set(-6, 8.1, 25.0);
    const controlGlass = new THREE.Mesh(
      new THREE.BoxGeometry(16.6, 2.0, 8.45),
      new THREE.MeshStandardMaterial({ color: '#0b1629', metalness: 0.88, roughness: 0.1 }),
    );
    controlGlass.position.set(-6, 8.65, 25.0);
    const controlAwning = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.32, 10.2), roofMat);
    controlAwning.position.set(-6, 10.55, 24.8);
    const controlStripe = new THREE.Mesh(new THREE.BoxGeometry(19.7, 0.42, 10.3), redTrimMat);
    controlStripe.position.set(-6, 10.82, 24.8);

    // External steel staircase + rooftop communications mast
    const stairRail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 8.5), steelMat);
    stairRail.position.set(4.5, 7.6, 28.2);
    stairRail.rotation.z = 0.62;
    const commMast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 6.2, 8), steelMat);
    commMast.position.set(-12, 13.8, 25.2);
    const commDish = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.3, 0.4, 12), sideWallMat);
    commDish.rotation.z = Math.PI / 2;
    commDish.position.set(-11.7, 15.2, 25.2);
    pitGroup.add(controlBase, controlGlass, controlAwning, controlStripe, stairRail, commMast, commDish);

    // Weathered concrete pit wall separating pit lane from main straight + pit-wall team canopies
    const pitWall = new THREE.Mesh(new THREE.BoxGeometry(136, 1.18, 0.62), this.concreteWallMat);
    pitWall.position.set(22, 0.56, 13.9);
    pitGroup.add(pitWall);

    // Pit-wall team timing stands (4 shaded race-engineer booths right behind the pit wall)
    const canopyBlueMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.55 });
    const canopyPostGeom = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6);
    const standRoofGeom = new THREE.BoxGeometry(4.2, 0.16, 2.2);
    const standDeskGeom = new THREE.BoxGeometry(3.8, 0.95, 0.8);
    for (let sx = -18; sx <= 48; sx += 22) {
      pitBatch.addTRS(standRoofGeom, canopyBlueMat, [sx, 2.45, 15.6]);
      pitBatch.addTRS(standDeskGeom, steelMat, [sx, 0.5, 15.1]);
      for (const px of [-1.8, 1.8]) {
        pitBatch.addTRS(canopyPostGeom, steelMat, [sx + px, 1.2, 16.4]);
      }
    }
    canopyPostGeom.dispose();
    standRoofGeom.dispose();
    standDeskGeom.dispose();
    pitBatch.flushInto(pitGroup);

    // Tall Victorian grassed earth spectator mound on the outer main straight (driver's left, -Z)
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(18, 38, 12.5, 22), this.moundGrassMat);
    mound.scale.set(4.4, 1.0, 0.85);
    mound.position.set(78, 4.7, -48);
    mound.receiveShadow = true;
    pitGroup.add(mound);

    // Concrete spectator stairs climbing the outer earth mound
    const stairs = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.5, 21), this.concreteWallMat);
    stairs.position.set(78, 5.1, -32);
    stairs.rotation.x = 0.54;
    pitGroup.add(stairs);

    this.group.add(pitGroup);
  }

  /**
   * Populates the entire middle of the Calder Park National Circuit (the enclosed infield
   * between the main straight and the 1986 Turn 2-10 hill/back section) with authentic
   * Victorian terrain contours, paved paddock & service roads, hospitality marquees,
   * race transporters, timing scoreboard, and infield spectator seating.
   */
  private buildInfieldPaddockAndHills(isMobile: boolean): void {
    const infield = new THREE.Group();
    infield.name = 'CalderParkInfield';

    // 1. Grounded Paved Infield Paddock Hardstand behind the pit garages + service access lanes
    // Solid slab geometry extends down below broadGround (-1.6 m) so no floating edge is ever visible.
    const padSideMat = new THREE.MeshStandardMaterial({ color: '#6b6756', roughness: 0.94 });
    const makeGroundedPad = (w: number, d: number, topY: number): THREE.Mesh => {
      const h = Math.max(0.4, topY - -1.7);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [
        padSideMat,
        padSideMat,
        this.paddockMat,
        padSideMat,
        padSideMat,
        padSideMat,
      ]);
      mesh.position.y = topY - h * 0.5;
      mesh.receiveShadow = true;
      return mesh;
    };

    const mainPaddock = makeGroundedPad(210, 56, -0.32);
    mainPaddock.position.x = -8;
    mainPaddock.position.z = 50;
    infield.add(mainPaddock);

    // Pit Lane paved apron directly between pit wall and pit garages
    const pitLaneApron = makeGroundedPad(156, 13.5, -0.06);
    pitLaneApron.position.x = 20;
    pitLaneApron.position.z = 20.4;
    infield.add(pitLaneApron);

    // East & West infield access roads connecting the paddock toward the hill & drag return
    const eastServiceRd = makeGroundedPad(165, 9.5, -0.45);
    eastServiceRd.position.x = 175;
    eastServiceRd.position.z = 42;
    eastServiceRd.rotation.y = -0.06;

    const westServiceRd = makeGroundedPad(145, 9.5, -0.42);
    westServiceRd.position.x = -178;
    westServiceRd.position.z = 46;
    westServiceRd.rotation.y = 0.08;
    infield.add(eastServiceRd, westServiceRd);

    // 2. Sculpted Contoured Infield Grass Hills ("Mount Jane" & Central Victorian Knolls)
    // Every perimeter ellipse is verified strictly clear of all track barriers!
    const knolls: Array<{
      x: number;
      z: number;
      topR: number;
      botR: number;
      h: number;
      sx: number;
      sz: number;
      rotY: number;
    }> = [
      // Central "Mount Jane" infield hill bridging the main straight and Turn 3-5 elevation
      { x: 175, z: 58, topR: 16, botR: 40, h: 6.4, sx: 1.82, sz: 0.7, rotY: -0.08 },
      // East infield knoll overlooking Turn 2 & Turn 3 switchback
      { x: 325, z: 42, topR: 12, botR: 28, h: 5.0, sx: 1.65, sz: 0.62, rotY: 0.14 },
      // Turn 1-2 infield island berm (bold visual anchor approaching Turn 1!)
      { x: 488, z: 43, topR: 10, botR: 25, h: 3.4, sx: 1.45, sz: 0.72, rotY: -0.18 },
      // West infield spectator hill overlooking the fast Turn 5->6 back straight
      { x: -215, z: 76, topR: 18, botR: 44, h: 5.0, sx: 1.85, sz: 0.82, rotY: 0.16 },
      // Far west infield grassy mound inside Turns 7-9
      { x: -342, z: 55, topR: 11, botR: 28, h: 3.1, sx: 1.35, sz: 0.82, rotY: -0.22 },
    ];

    for (const k of knolls) {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(k.topR, k.botR, k.h, 20),
        this.moundGrassMat,
      );
      mesh.scale.set(k.sx, 1, k.sz);
      mesh.position.set(k.x, -1.6 + k.h * 0.5, k.z);
      mesh.rotation.y = k.rotY;
      mesh.receiveShadow = true;
      infield.add(mesh);
    }

    // 3. Infield Illuminated Timing & Lap Record Scoreboard Tower (visible from main straight & hill!)
    const sbGroup = new THREE.Group();
    sbGroup.position.set(84, -0.32, 52);
    sbGroup.rotation.y = 0.28;
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.74,
      roughness: 0.36,
    });
    const legGeom = new THREE.CylinderGeometry(0.28, 0.38, 12.5, 8);
    const legL = new THREE.Mesh(legGeom, steelMat);
    legL.position.set(-4.8, 6.25, 0);
    const legR = new THREE.Mesh(legGeom, steelMat);
    legR.position.set(4.8, 6.25, 0);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(13.6, 6.8, 1.1), steelMat);
    frame.position.set(0, 12.6, 0);
    const faceFront = new THREE.Mesh(new THREE.PlaneGeometry(12.8, 6.2), this.scoreboardMat);
    faceFront.position.set(0, 12.6, -0.58);
    faceFront.rotation.y = Math.PI;
    const faceBack = new THREE.Mesh(new THREE.PlaneGeometry(12.8, 6.2), this.scoreboardMat);
    faceBack.position.set(0, 12.6, 0.58);
    sbGroup.add(legL, legR, frame, faceFront, faceBack);
    infield.add(sbGroup);

    // 4. Infield Spectator Viewing Bleachers on the central Mount Jane hill overlooking Turns 3-5
    const standGroup = new THREE.Group();
    standGroup.position.set(176, 4.65, 62);
    standGroup.rotation.y = Math.PI - 0.08; // Faces north-west toward Turns 4 & 5 Hill Crest!
    const benchMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.65, metalness: 0.3 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.5, metalness: 0.25 });
    for (let row = 0; row < 5; row++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(28, 0.45, 1.15), benchMat);
      step.position.set(0, 0.35 + row * 0.55, -row * 1.15);
      standGroup.add(step);
    }
    const standRoof = new THREE.Mesh(new THREE.BoxGeometry(30, 0.28, 7.2), canopyMat);
    standRoof.position.set(0, 5.4, -2.5);
    standRoof.rotation.x = 0.14;
    for (const px of [-13.5, 0, 13.5]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 5.4, 8), steelMat);
      col.position.set(px, 2.7, -5.2);
      standGroup.add(col);
    }
    standGroup.add(standRoof);
    infield.add(standGroup);

    // 5. Motorsport Team Hospitality Marquees / Canopies inside the central paddock (batched!)
    const infieldBatch = new StaticGeometryBatcher();
    const tentColors = ['#f8fafc', '#1d4ed8', '#dc2626', '#f8fafc', '#0f172a', '#eab308'];
    const tentMatCache = new Map<string, THREE.MeshStandardMaterial>();
    const tentBaseGeom = new THREE.BoxGeometry(6.8, 0.18, 6.8);
    const tentRoofGeom = new THREE.ConeGeometry(5.1, 2.1, 4);
    tentRoofGeom.rotateY(Math.PI / 4);
    const tentPoleGeom = new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6);

    const tentCount = isMobile ? 4 : 6;
    for (let i = 0; i < tentCount; i++) {
      const tx = -2 + i * 13.5;
      const tz = i % 2 === 0 ? 48 : 58;
      const colHex = tentColors[i % tentColors.length];
      let roofColMat = tentMatCache.get(colHex);
      if (!roofColMat) {
        roofColMat = new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.62 });
        tentMatCache.set(colHex, roofColMat);
      }
      infieldBatch.addTRS(tentRoofGeom, roofColMat, [tx, -0.32 + 3.85, tz]);
      infieldBatch.addTRS(tentBaseGeom, roofColMat, [tx, -0.32 + 2.78, tz]);
      for (const ox of [-3.1, 3.1]) {
        for (const oz of [-3.1, 3.1]) {
          infieldBatch.addTRS(tentPoleGeom, steelMat, [tx + ox, -0.32 + 1.4, tz + oz]);
        }
      }
    }
    tentBaseGeom.dispose();
    tentRoofGeom.dispose();
    tentPoleGeom.dispose();

    // 6. Classic Motorsport Race Transporter Semi-Trailers parked in the west-central paddock
    const transporterSpecs: Array<{ x: number; z: number; rotY: number; body: string; stripe: string }> = [
      { x: -84, z: 54, rotY: 0.08, body: '#f1f5f9', stripe: '#dc2626' },
      { x: -64, z: 59, rotY: -0.05, body: '#1e3a8a', stripe: '#facc15' },
      { x: -42, z: 53, rotY: 0.04, body: '#b91c1c', stripe: '#f8fafc' },
      { x: -20, z: 61, rotY: -0.07, body: '#1f2937', stripe: '#38bdf8' },
    ];
    const tireMat = new THREE.MeshStandardMaterial({ color: '#17191e', roughness: 0.88 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.85, roughness: 0.12 });
    const wheelGeom = new THREE.CylinderGeometry(0.54, 0.54, 0.34, 12);
    wheelGeom.rotateX(Math.PI / 2);
    const trailerGeom = new THREE.BoxGeometry(12.8, 3.4, 2.55);
    const stripeGeom = new THREE.BoxGeometry(12.86, 0.52, 2.6);
    const cabGeom = new THREE.BoxGeometry(3.2, 2.85, 2.45);
    const windGeom = new THREE.BoxGeometry(0.16, 1.1, 2.2);

    const truckMat = new THREE.Matrix4();
    const localMat = new THREE.Matrix4();
    const combinedMat = new THREE.Matrix4();
    const tmpQ = new THREE.Quaternion();
    const tmpP = new THREE.Vector3();
    const tmpS = new THREE.Vector3(1, 1, 1);

    for (const tr of transporterSpecs) {
      tmpP.set(tr.x, -0.32, tr.z);
      tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr.rotY);
      truckMat.compose(tmpP, tmpQ, tmpS);

      const bodyMat = new THREE.MeshStandardMaterial({ color: tr.body, roughness: 0.45, metalness: 0.2 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: tr.stripe, roughness: 0.4 });

      const addLocal = (g: THREE.BufferGeometry, m: THREE.Material, lx: number, ly: number, lz: number) => {
        localMat.makeTranslation(lx, ly, lz);
        combinedMat.multiplyMatrices(truckMat, localMat);
        infieldBatch.add(g, m, combinedMat);
      };

      addLocal(trailerGeom, bodyMat, -1.6, 2.55, 0);
      addLocal(stripeGeom, stripeMat, -1.6, 2.45, 0);
      addLocal(cabGeom, bodyMat, 6.4, 2.05, 0);
      addLocal(windGeom, glassMat, 8.02, 2.45, 0);

      for (const wx of [-6.4, -4.9, 5.2, 7.1]) {
        for (const wz of [-1.22, 1.22]) {
          addLocal(wheelGeom, tireMat, wx, 0.54, wz);
        }
      }
    }
    wheelGeom.dispose();
    trailerGeom.dispose();
    stripeGeom.dispose();
    cabGeom.dispose();
    windGeom.dispose();
    infieldBatch.flushInto(infield);

    this.group.add(infield);
  }

  /**
   * Places authentic Calder Park motorsport trackside & infield sponsor hoarding boards
   * and elevated corner marshal flag huts around the inner/outer edges of the track.
   */
  private buildInfieldMarshalPostsAndHoardings(): void {
    const boardFiles = [
      'textures/calder_board_calder.jpg',
      'textures/calder_board_thunderdome.jpg',
      'textures/calder_board_national.jpg',
      'textures/calder_board_safety.jpg',
    ];
    const boardMats = boardFiles.map(
      (file) =>
        new THREE.MeshStandardMaterial({
          map: loadEnvironmentTexture(file, {
            wrapS: THREE.ClampToEdgeWrapping,
            wrapT: THREE.ClampToEdgeWrapping,
            anisotropy: 12,
            isColor: true,
          }),
          roughness: 0.44,
          metalness: 0.14,
        }),
    );
    const backMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.72, metalness: 0.35 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.7, roughness: 0.4 });

    // Sponsor hoardings placed cleanly along the barrier lines (especially visible on the infield side!)
    const boardStations: Array<{ sFrac: number; side: -1 | 1; variantIdx: number }> = [
      { sFrac: 0.06, side: 1, variantIdx: 0 },
      { sFrac: 0.13, side: -1, variantIdx: 1 },
      { sFrac: 0.21, side: 1, variantIdx: 2 },
      { sFrac: 0.255, side: 1, variantIdx: 0 },
      { sFrac: 0.31, side: 1, variantIdx: 3 },
      { sFrac: 0.365, side: 1, variantIdx: 1 },
      { sFrac: 0.425, side: 1, variantIdx: 0 },
      { sFrac: 0.475, side: 1, variantIdx: 2 },
      { sFrac: 0.53, side: 1, variantIdx: 3 },
      { sFrac: 0.59, side: 1, variantIdx: 0 },
      { sFrac: 0.65, side: 1, variantIdx: 1 },
      { sFrac: 0.71, side: 1, variantIdx: 2 },
      { sFrac: 0.765, side: 1, variantIdx: 0 },
      { sFrac: 0.815, side: 1, variantIdx: 3 },
      { sFrac: 0.915, side: -1, variantIdx: 1 },
      { sFrac: 0.96, side: 1, variantIdx: 0 },
    ];

    const boardGeom = new THREE.BoxGeometry(12.6, 2.05, 0.16);
    const strutGeom = new THREE.BoxGeometry(0.14, 3.05, 0.14);
    const propBatch = new StaticGeometryBatcher();
    const grpMat = new THREE.Matrix4();
    const locMat = new THREE.Matrix4();
    const outMat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s1 = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);

    for (const bs of boardStations) {
      const sample = sharedCalderTrack.sampleAtDistance(bs.sFrac * sharedCalderTrack.totalLengthM);
      const offset = CALDER_BARRIER_HALF_WIDTH_M + 1.85;
      const gx = sample.centerX + sample.rightX * bs.side * offset;
      const gy = sample.centerY - 0.15;
      const gz = sample.centerZ + sample.rightZ * bs.side * offset;
      const yaw = Math.atan2(-sample.tangentZ, sample.tangentX);

      // Face the track side (-Z for right/infield side=+1, +Z for left side=-1)
      const faceMat = boardMats[bs.variantIdx % boardMats.length];
      const mats =
        bs.side === 1
          ? [backMat, backMat, backMat, backMat, backMat, faceMat]
          : [backMat, backMat, backMat, backMat, faceMat, backMat];

      const panel = new THREE.Mesh(boardGeom, mats);
      panel.position.set(gx, gy + 1.45, gz);
      panel.rotation.y = yaw;
      this.group.add(panel);

      p.set(gx, gy, gz);
      q.setFromAxisAngle(yAxis, yaw);
      grpMat.compose(p, q, s1);
      for (const sx of [-4.4, 0, 4.4]) {
        locMat.makeTranslation(sx, 0.75, bs.side * 0.18);
        outMat.multiplyMatrices(grpMat, locMat);
        propBatch.add(strutGeom, postMat, outMat);
      }
    }
    strutGeom.dispose();

    // Elevated Corner Marshal Flag Posts / Observation Huts cleanly inside key corners (batched!)
    const hutWhiteMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.65 });
    const hutYellowMat = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.45 });
    const flagGreenMat = new THREE.MeshStandardMaterial({
      color: '#22c55e',
      emissive: '#16a34a',
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    const hutDarkGlass = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.8, roughness: 0.15 });

    const platGeom = new THREE.BoxGeometry(2.6, 0.22, 2.4);
    const legGeom = new THREE.BoxGeometry(0.14, 2.95, 0.14);
    const cabinGeom = new THREE.BoxGeometry(2.3, 2.1, 2.0);
    const bandGeom = new THREE.BoxGeometry(2.36, 0.45, 2.06);
    const winGeom = new THREE.BoxGeometry(2.34, 0.68, 2.04);
    const roofGeom = new THREE.BoxGeometry(2.8, 0.16, 2.5);
    const flagPoleGeom = new THREE.CylinderGeometry(0.03, 0.03, 2.1, 6);
    const flagGeom = new THREE.PlaneGeometry(0.9, 0.58);

    const marshalCorners = [0.275, 0.352, 0.485, 0.684, 0.748, 0.825];
    for (const sFrac of marshalCorners) {
      const s = sharedCalderTrack.sampleAtDistance(sFrac * sharedCalderTrack.totalLengthM);
      const offset = CALDER_BARRIER_HALF_WIDTH_M + 4.8;
      const hx = s.centerX + s.rightX * offset;
      const hz = s.centerZ + s.rightZ * offset;

      // Ensure hut never intrudes on another nearby track loop segment
      const nearest = sharedCalderTrack.sampleNearest(hx, hz);
      if (Math.abs(nearest.lateralOffsetM) < CALDER_BARRIER_HALF_WIDTH_M + 2.5) continue;

      p.set(hx, s.centerY - 0.15, hz);
      q.setFromAxisAngle(yAxis, Math.atan2(-s.tangentZ, s.tangentX));
      grpMat.compose(p, q, s1);

      const addHutPart = (g: THREE.BufferGeometry, m: THREE.Material, lx: number, ly: number, lz: number) => {
        locMat.makeTranslation(lx, ly, lz);
        outMat.multiplyMatrices(grpMat, locMat);
        propBatch.add(g, m, outMat);
      };

      addHutPart(platGeom, postMat, 0, 1.65, 0);
      for (const px of [-1.1, 1.1]) {
        for (const pz of [-1.0, 1.0]) {
          addHutPart(legGeom, postMat, px, 0.25, pz);
        }
      }
      addHutPart(cabinGeom, hutWhiteMat, 0, 2.8, 0);
      addHutPart(bandGeom, hutYellowMat, 0, 2.05, 0);
      addHutPart(winGeom, hutDarkGlass, 0, 3.15, 0);
      addHutPart(roofGeom, hutYellowMat, 0, 3.92, 0);
      addHutPart(flagPoleGeom, postMat, 1.2, 4.6, -0.9);
      addHutPart(flagGeom, flagGreenMat, 1.62, 5.25, -0.9);
    }

    platGeom.dispose();
    legGeom.dispose();
    cabinGeom.dispose();
    bandGeom.dispose();
    winGeom.dispose();
    roofGeom.dispose();
    flagPoleGeom.dispose();
    flagGeom.dispose();
    propBatch.flushInto(this.group);
  }

  private buildDragStripTowerAndChristmasTree(): void {
    // Quarter-Mile Drag Strip Timing Tower beside Turn 10 exit / start of main straight
    const sample = sharedCalderTrack.sampleAtDistance(sharedCalderTrack.totalLengthM * 0.87);
    const towerX = sample.centerX - sample.rightX * 26;
    const towerZ = sample.centerZ - sample.rightZ * 26;
    const towerGroundY = Math.min(sample.centerY, sampleCalderTerrainY(towerX, towerZ)) - 0.6;
    const towerExtraDepth = Math.max(0, sample.centerY - towerGroundY);
    const towerBaseH = 11.4 + towerExtraDepth;

    const towerGroup = new THREE.Group();
    towerGroup.position.set(towerX, sample.centerY, towerZ);
    const yaw = Math.atan2(-sample.tangentZ, sample.tangentX);
    towerGroup.rotation.y = yaw;

    const trimMat = new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.85, roughness: 0.1 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(12.5, towerBaseH, 7.2), this.concreteWallMat);
    base.position.y = 11.4 - towerBaseH * 0.5;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(12.8, 1.15, 7.5), trimMat);
    stripe.position.y = 7.6;
    const windowBand = new THREE.Mesh(new THREE.BoxGeometry(11.8, 2.3, 7.45), glassMat);
    windowBand.position.y = 9.6;

    towerGroup.add(base, stripe, windowBand);
    this.group.add(towerGroup);

    // Iconic Calder Park Quarter-Mile Drag Strip "Christmas Tree" staging light gantry
    const treeSample = sharedCalderTrack.sampleAtDistance(sharedCalderTrack.totalLengthM * 0.858);
    const xmas = new THREE.Group();
    xmas.position.set(
      treeSample.centerX - treeSample.rightX * (CALDER_HALF_WIDTH_M + 2.6),
      treeSample.centerY,
      treeSample.centerZ - treeSample.rightZ * (CALDER_HALF_WIDTH_M + 2.6),
    );
    xmas.rotation.y = Math.atan2(-treeSample.tangentZ, treeSample.tangentX);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.72, roughness: 0.35 });
    const mast = new THREE.Mesh(
      new THREE.BoxGeometry(
        CALDER_XMAS_TREE_LAYOUT.mastDepthX,
        CALDER_XMAS_TREE_LAYOUT.mastHeight,
        0.24,
      ),
      poleMat,
    );
    mast.position.set(CALDER_XMAS_TREE_LAYOUT.mastCenterX, CALDER_XMAS_TREE_LAYOUT.mastCenterY, 0);
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(CALDER_XMAS_TREE_LAYOUT.panelDepthX, 2.25, 0.72),
      poleMat,
    );
    panel.position.set(CALDER_XMAS_TREE_LAYOUT.panelCenterX, 2.35, 0);
    xmas.add(mast, panel);

    const amberBulb = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#f59e0b',
      emissiveIntensity: 1.8,
    });
    const greenBulb = new THREE.MeshStandardMaterial({
      color: '#4ade80',
      emissive: '#22c55e',
      emissiveIntensity: 2.2,
    });
    const bulbGeom = new THREE.SphereGeometry(0.12, 10, 10);
    for (let i = 0; i < 4; i++) {
      const mat = i === 3 ? greenBulb : amberBulb;
      for (const lz of [-0.18, 0.18]) {
        const bulb = new THREE.Mesh(bulbGeom, mat);
        bulb.position.set(-0.14, 3.1 - i * 0.45, lz);
        xmas.add(bulb);
      }
    }
    this.group.add(xmas);
  }

  private buildCalderThunderdome(): void {
    // Iconic 1.801 km 24°-banked concrete quad-oval positioned EAST of the road circuit (-Z side of main straight)
    const domeGroup = new THREE.Group();
    domeGroup.position.set(95, -1.0, -245);
    domeGroup.rotation.y = 0.12;

    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteWallMat.map,
      color: '#b7bec9',
      roughness: 0.84,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const bankingMat = new THREE.MeshStandardMaterial({
      color: '#2e333c',
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      metalness: 0.4,
      roughness: 0.5,
    });

    const outerBowl = new THREE.Mesh(new THREE.CylinderGeometry(165, 148, 22, 48, 1, true), concreteMat);
    outerBowl.scale.set(1.55, 1.0, 0.72);
    outerBowl.position.y = 11;

    const innerBank = new THREE.Mesh(new THREE.CylinderGeometry(162, 134, 15, 48, 1, true), bankingMat);
    innerBank.scale.set(1.54, 1.0, 0.71);
    innerBank.position.y = 8;

    const stand = new THREE.Mesh(new THREE.BoxGeometry(155, 20, 26), concreteMat);
    stand.position.set(0, 14, 114);
    stand.rotation.x = 0.34;

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(160, 1.4, 18), roofMat);
    canopy.position.set(0, 27, 118);

    domeGroup.add(outerBowl, innerBank, stand, canopy);
    this.group.add(domeGroup);
  }

  private buildBrakeBoards(): void {
    // 200m, 150m, 100m, 50m braking boards approaching Turn 1 (heavy ~200 -> 70 km/h braking zone)
    const t1S = CALDER_TURNS[0].sFraction * sharedCalderTrack.totalLengthM;
    const boards = [
      { distBefore: 200, label: '200' },
      { distBefore: 150, label: '150' },
      { distBefore: 100, label: '100' },
      { distBefore: 50, label: '50' },
    ];
    const postMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.4 });
    const signBackMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.5, roughness: 0.55 });
    const postGeom = new THREE.BoxGeometry(
      CALDER_BRAKE_BOARD_LAYOUT.postDepthX,
      CALDER_BRAKE_BOARD_LAYOUT.postHeight,
      0.12,
    );
    const signGeom = new THREE.BoxGeometry(CALDER_BRAKE_BOARD_LAYOUT.signDepthX, 0.95, 1.75);

    for (const b of boards) {
      const sample = sharedCalderTrack.sampleAtDistance(t1S - b.distBefore);
      const grp = new THREE.Group();
      grp.position.set(
        sample.centerX - sample.rightX * (CALDER_HALF_WIDTH_M + 3.4),
        sample.centerY,
        sample.centerZ - sample.rightZ * (CALDER_HALF_WIDTH_M + 3.4),
      );
      grp.rotation.y = Math.atan2(-sample.tangentZ, sample.tangentX);

      // Mount post strictly behind the sign panel (+X back side) and planted below the grass skirt
      const post = new THREE.Mesh(postGeom, postMat);
      post.position.set(CALDER_BRAKE_BOARD_LAYOUT.postCenterX, CALDER_BRAKE_BOARD_LAYOUT.postCenterY, 0);
      const frontFaceMat = new THREE.MeshStandardMaterial({
        map: createBrakeBoardTexture(b.label),
        roughness: 0.35,
      });
      const sign = new THREE.Mesh(signGeom, [
        signBackMat,
        frontFaceMat, // -X face faces approaching drivers travelling +X
        signBackMat,
        signBackMat,
        signBackMat,
        signBackMat,
      ]);
      sign.position.set(CALDER_BRAKE_BOARD_LAYOUT.signCenterX, 1.65, 0);
      grp.add(post, sign);
      this.group.add(grp);
    }
  }

  private buildFloodlightTowers(): void {
    // 1991-style stadium floodlight towers illuminating key straights & turns in Floodlit Night mode (batched!)
    const poleMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.72, roughness: 0.35 });
    const fractions = [0.02, 0.14, 0.27, 0.38, 0.5, 0.68, 0.79, 0.9];
    // Extend mast 1.8 m below trackY so bases remain buried into sloped embankments
    const mastGeom = new THREE.CylinderGeometry(0.22, 0.44, 23.8, 8);
    const headGeom = new THREE.BoxGeometry(1.4, 2.2, 4.8);
    const batch = new StaticGeometryBatcher();

    const towerMat = new THREE.Matrix4();
    const localMat = new THREE.Matrix4();
    const combinedMat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const headQ = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale1 = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const xAxis = new THREE.Vector3(1, 0, 0);

    for (const f of fractions) {
      const s = sharedCalderTrack.sampleAtDistance(f * sharedCalderTrack.totalLengthM);
      const side = f < 0.3 ? -1 : 1;
      pos.set(
        s.centerX + s.rightX * side * (CALDER_BARRIER_HALF_WIDTH_M + 5.5),
        s.centerY,
        s.centerZ + s.rightZ * side * (CALDER_BARRIER_HALF_WIDTH_M + 5.5),
      );
      q.setFromAxisAngle(yAxis, Math.atan2(-s.tangentZ, s.tangentX));
      towerMat.compose(pos, q, scale1);

      localMat.makeTranslation(0, 10.1, 0);
      combinedMat.multiplyMatrices(towerMat, localMat);
      batch.add(mastGeom, poleMat, combinedMat);

      headQ.setFromAxisAngle(xAxis, side * 0.35);
      localMat.compose(new THREE.Vector3(0, 22.2, -side * 0.6), headQ, scale1);
      combinedMat.multiplyMatrices(towerMat, localMat);
      batch.add(headGeom, this.floodLampMat, combinedMat);
    }
    mastGeom.dispose();
    headGeom.dispose();
    batch.flushInto(this.group);
  }

  private buildTireStacksAndTrees(isMobile: boolean): void {
    // 1. Real 3D Instanced Tyre Barrier Stacks at heavy braking zones & apexes
    const tyreGeom = new THREE.TorusGeometry(0.38, 0.17, 7, 12);
    tyreGeom.rotateX(Math.PI / 2);
    const blackTyreMat = new THREE.MeshStandardMaterial({
      color: '#1b1d22',
      roughness: 0.92,
      metalness: 0.04,
    });
    const whiteTyreMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.82,
    });

    const tyreZones: Array<{ sStart: number; sEnd: number; side: -1 | 1 }> = [
      { sStart: 0.258, sEnd: 0.288, side: -1 }, // Turn 1 outer wall
      { sStart: 0.338, sEnd: 0.362, side: 1 }, // Turn 2 inner/outer switchback
      { sStart: 0.474, sEnd: 0.498, side: -1 }, // Turn 4 Hill Crest
      { sStart: 0.672, sEnd: 0.698, side: -1 }, // Turn 6 West Hairpin
      { sStart: 0.776, sEnd: 0.802, side: -1 }, // Turn 9 North Sweeper
    ];

    const blackMatrices: THREE.Matrix4[] = [];
    const whiteMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    const stackStepM = isMobile ? 2.1 : 1.35;

    for (const zone of tyreZones) {
      const startM = zone.sStart * sharedCalderTrack.totalLengthM;
      const endM = zone.sEnd * sharedCalderTrack.totalLengthM;
      let idx = 0;
      for (let d = startM; d <= endM; d += stackStepM) {
        const s = sharedCalderTrack.sampleAtDistance(d);
        const offset = CALDER_BARRIER_HALF_WIDTH_M - 0.85;
        const tx = s.centerX + s.rightX * zone.side * offset;
        const tz = s.centerZ + s.rightZ * zone.side * offset;
        const isWhiteBand = Math.floor(idx / 3) % 4 === 0;

        for (let tier = 0; tier < 3; tier++) {
          dummy.position.set(tx, s.centerY - 0.14 + tier * 0.34, tz);
          dummy.rotation.set(0, idx * 0.4, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          if (isWhiteBand && tier === 2) {
            whiteMatrices.push(dummy.matrix.clone());
          } else {
            blackMatrices.push(dummy.matrix.clone());
          }
        }
        idx++;
      }
    }

    if (blackMatrices.length > 0) {
      const blackMesh = new THREE.InstancedMesh(tyreGeom, blackTyreMat, blackMatrices.length);
      blackMatrices.forEach((m, i) => blackMesh.setMatrixAt(i, m));
      blackMesh.instanceMatrix.needsUpdate = true;
      this.group.add(blackMesh);
    }
    if (whiteMatrices.length > 0) {
      const whiteMesh = new THREE.InstancedMesh(tyreGeom, whiteTyreMat, whiteMatrices.length);
      whiteMatrices.forEach((m, i) => whiteMesh.setMatrixAt(i, m));
      whiteMesh.instanceMatrix.needsUpdate = true;
      this.group.add(whiteMesh);
    }

    // 2. Upgraded Multi-Lobe Australian Blue Gum Eucalyptus Trees (outer plains + safe infield hill clusters)
    const treeCount = isMobile ? 75 : 140;
    const trunkGeom = new THREE.CylinderGeometry(0.24, 0.42, 5.4, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#aba193', roughness: 0.92 });
    const canopyGeom = new THREE.IcosahedronGeometry(3.2, 2);

    const trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, treeCount);
    const canopiesA = new THREE.InstancedMesh(canopyGeom, this.foliageMat, treeCount);
    const canopiesB = new THREE.InstancedMesh(canopyGeom, this.foliageMat, treeCount);

    let seed = 303701;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let placed = 0;
    const placeTree = (tx: number, tz: number, groundY: number, scale: number) => {
      if (placed >= treeCount) return;
      const rotY = rand() * Math.PI * 2;
      const lean = (rand() - 0.5) * 0.1;

      dummy.position.set(tx, groundY + 2.55 * scale, tz);
      dummy.rotation.set(lean, rotY, -lean);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx, groundY + 6.4 * scale, tz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale * 1.25, scale * 0.82, scale * 1.15);
      dummy.updateMatrix();
      canopiesA.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(tx + Math.cos(rotY) * 1.7 * scale, groundY + 5.5 * scale, tz + Math.sin(rotY) * 1.7 * scale);
      dummy.rotation.set(0, rotY + 1.1, 0);
      dummy.scale.set(scale * 0.88, scale * 0.68, scale * 0.88);
      dummy.updateMatrix();
      canopiesB.setMatrixAt(placed, dummy.matrix);
      placed++;
    };

    // Curated scenic Australian Eucalyptus gum clusters atop safe infield knolls (clear of paddock & track!)
    const infieldTreeSpots: Array<[number, number, number]> = [
      [148, 52, 2.2],
      [158, 56, 3.0],
      [205, 50, 2.5],
      [310, 44, 2.6],
      [338, 40, 2.4],
      [476, 44, 1.2],
      [498, 42, 1.1],
      [-205, 76, 2.4],
      [-228, 72, 2.2],
      [-242, 80, 1.8],
      [-336, 56, 1.1],
      [-352, 52, 0.9],
      [115, 58, 0.1],
      [-132, 66, 0.2],
    ];
    for (const [ix, iz, iy] of infieldTreeSpots) {
      const nearest = sharedCalderTrack.sampleNearest(ix, iz);
      if (Math.abs(nearest.lateralOffsetM) >= CALDER_BARRIER_HALF_WIDTH_M + 14) {
        const groundY = Math.max(iy, sampleCalderTerrainY(ix, iz) - 0.35);
        placeTree(ix, iz, groundY, 0.85 + rand() * 0.55);
      }
    }

    // Outer perimeter Melbourne western plains gums
    let attempts = 0;
    while (placed < treeCount && attempts < treeCount * 6) {
      attempts++;
      const sFrac = rand();
      const side = rand() > 0.5 ? 1 : -1;
      const offset = CALDER_BARRIER_HALF_WIDTH_M + 16 + rand() * 88;
      const sample = sharedCalderTrack.sampleAtDistance(sFrac * sharedCalderTrack.totalLengthM);
      const tx = sample.centerX + sample.rightX * side * offset;
      const tz = sample.centerZ + sample.rightZ * side * offset;

      // Keep clear of the track corridor, Thunderdome footprint, and central paddock apron
      const nearest = sharedCalderTrack.sampleNearest(tx, tz);
      if (Math.abs(nearest.lateralOffsetM) < CALDER_BARRIER_HALF_WIDTH_M + 12) continue;
      if (tx > -120 && tx < 310 && tz < -110 && tz > -380) continue;
      if (tx > -125 && tx < 115 && tz > 12 && tz < 85) continue;

      const scale = 0.78 + rand() * 0.85;
      const groundY = sampleCalderTerrainY(tx, tz) - 0.35;
      placeTree(tx, tz, groundY, scale);
    }

    trunks.count = placed;
    canopiesA.count = placed;
    canopiesB.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    canopiesA.instanceMatrix.needsUpdate = true;
    canopiesB.instanceMatrix.needsUpdate = true;
    this.group.add(trunks, canopiesA, canopiesB);
  }

  public get timeOfDay(): RaceTimeOfDay {
    return this.tod;
  }

  public getFogHex(): number {
    switch (this.tod) {
      case 'day':
        return 0xc9e3f8;
      case 'golden':
        return 0xc8825b;
      case 'night':
        return 0x0c1326;
    }
  }

  public getFogColor(): THREE.Color {
    return new THREE.Color(this.getFogHex());
  }

  public getLightingPreset(): CalderLightingPreset {
    if (this.tod === 'day') {
      return {
        sunColor: '#fff9ec',
        sunIntensity: 2.45,
        sunOffset: [24, 38, -26],
        hemiSky: '#b9dcff',
        hemiGround: '#7a714f',
        hemiIntensity: 1.2,
        spotIntensity: 0,
        beamOpacity: 0,
      };
    }
    if (this.tod === 'golden') {
      return {
        sunColor: '#ffb974',
        sunIntensity: 2.15,
        sunOffset: [34, 14, -28],
        hemiSky: '#ffd2a6',
        hemiGround: '#5e4938',
        hemiIntensity: 0.95,
        spotIntensity: 14,
        beamOpacity: 0.055,
      };
    }
    return {
      sunColor: '#b9d4ff',
      sunIntensity: 1.15,
      sunOffset: [12, 28, -18],
      hemiSky: '#5578b8',
      hemiGround: '#1c2230',
      hemiIntensity: 0.72,
      spotIntensity: 48,
      beamOpacity: 0.13,
    };
  }

  public getFogDensity(): number {
    switch (this.tod) {
      case 'day':
        return 0.00095;
      case 'golden':
        return 0.00145;
      case 'night':
        return 0.0022;
    }
  }

  public getExposure(): number {
    switch (this.tod) {
      case 'day':
        return 1.06;
      case 'golden':
        return 1.04;
      case 'night':
        return 1.18;
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public applyTimeOfDay(tod: RaceTimeOfDay): void {
    this.tod = tod;
    if (tod === 'day') {
      this.skyUniforms.uTopColor.value.set('#1a5bb3');
      this.skyUniforms.uMidColor.value.set('#6cb0ea');
      this.skyUniforms.uHorizonColor.value.set('#d9ecff');
      this.skyUniforms.uSunDir.value.set(0.45, 0.65, -0.58).normalize();
      this.skyUniforms.uSunColor.value.set('#fff9e6');
      this.skyUniforms.uStarIntensity.value = 0.0;

      this.floodLampMat.emissiveIntensity = 0.15;
      this.scoreboardMat.emissiveIntensity = 0.25;
      this.trackAsphaltMat.roughness = 0.68;
      this.grassMat.color.set('#ffffff');
      this.grassSkirtMat.color.set('#ffffff');
      this.moundGrassMat.color.set('#f5eee0');
      this.paddockMat.color.set('#ffffff');
      this.foliageMat.color.set('#ffffff');
    } else if (tod === 'golden') {
      this.skyUniforms.uTopColor.value.set('#27477a');
      this.skyUniforms.uMidColor.value.set('#cf7b52');
      this.skyUniforms.uHorizonColor.value.set('#ffbe6b');
      this.skyUniforms.uSunDir.value.set(0.75, 0.16, -0.62).normalize();
      this.skyUniforms.uSunColor.value.set('#ffe4a8');
      this.skyUniforms.uStarIntensity.value = 0.0;

      this.floodLampMat.emissiveIntensity = 1.1;
      this.scoreboardMat.emissiveIntensity = 0.65;
      this.trackAsphaltMat.roughness = 0.52;
      this.grassMat.color.set('#e8d2b2');
      this.grassSkirtMat.color.set('#e8d2b2');
      this.moundGrassMat.color.set('#e0c6a4');
      this.paddockMat.color.set('#e6d5c0');
      this.foliageMat.color.set('#ebdbc4');
    } else {
      // Floodlit Night
      this.skyUniforms.uTopColor.value.set('#050814');
      this.skyUniforms.uMidColor.value.set('#101933');
      this.skyUniforms.uHorizonColor.value.set('#1f2c4d');
      this.skyUniforms.uSunDir.value.set(-0.4, 0.35, -0.8).normalize();
      this.skyUniforms.uSunColor.value.set('#6d89c2');
      this.skyUniforms.uStarIntensity.value = 1.0;

      this.floodLampMat.emissiveIntensity = 3.2;
      this.scoreboardMat.emissiveIntensity = 1.35;
      this.trackAsphaltMat.roughness = 0.44;
      this.grassMat.color.set('#7a879e');
      this.grassSkirtMat.color.set('#7a879e');
      this.moundGrassMat.color.set('#6f7d94');
      this.paddockMat.color.set('#808da6');
      this.foliageMat.color.set('#748594');
    }
  }

  /** Updates gantry 5-red-light countdown lamps and centers sky on the car. */
  public update(carX: number, _carY: number, carZ: number, countdownLights: number): void {
    this.skyDome.position.set(carX, 0, carZ);

    if (countdownLights !== this.lastCountdownLights) {
      this.lastCountdownLights = countdownLights;
      for (let i = 0; i < this.startLightMats.length; i++) {
        const lit = i < countdownLights;
        this.startLightMats[i].emissiveIntensity = lit ? 3.8 : 0.0;
        this.startLightMats[i].color.setHex(lit ? 0xff2a2a : 0x260808);
      }
    }
  }
}
