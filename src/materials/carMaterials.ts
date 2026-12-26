import * as THREE from 'three';
import type {
  CarPaintColorId,
  CarPaintPreset,
  RacingStripeId,
  RacingStripePreset,
} from '../types.ts';

export const DEFAULT_CAR_PAINT_ID: CarPaintColorId = 'blue';
export const DEFAULT_RACING_STRIPE_ID: RacingStripeId = 'none';

export const RACING_STRIPE_PRESETS: readonly RacingStripePreset[] = [
  { id: 'none', shaderMode: 0, name: 'No Stripes', label: 'None' },
  { id: 'single', shaderMode: 1, name: 'Single Stripe', label: 'Single' },
  { id: 'double', shaderMode: 2, name: 'Double Stripes', label: 'Double' },
  { id: 'triple', shaderMode: 3, name: 'GT Triple Stripe', label: 'GT Tri' },
];

export function getRacingStripePreset(id: RacingStripeId): RacingStripePreset {
  return (
    RACING_STRIPE_PRESETS.find((p) => p.id === id) ??
    RACING_STRIPE_PRESETS[0]
  );
}

export const CAR_PAINT_PRESETS: readonly CarPaintPreset[] = [
  {
    id: 'red',
    name: 'Rally Red',
    label: 'Red',
    swatchHex: '#e5242e',
    metallicHex: '#c4121e',
    sheenHex: '#ff5964',
    metalness: 0.38,
    brickHex: '#c91a1a',
    stripeHex: '#f4f7fc',
    glowHex: '#ef4444',
  },
  {
    id: 'orange',
    name: 'Sunset Orange',
    label: 'Orange',
    swatchHex: '#f97316',
    metallicHex: '#d94e07',
    sheenHex: '#ffa44d',
    metalness: 0.34,
    brickHex: '#ea610c',
    stripeHex: '#f4f7fc',
    glowHex: '#f97316',
  },
  {
    id: 'yellow',
    name: 'Solar Yellow',
    label: 'Yellow',
    swatchHex: '#facc15',
    metallicHex: '#d6a304',
    sheenHex: '#fff066',
    metalness: 0.22,
    brickHex: '#f2c218',
    stripeHex: '#161922',
    glowHex: '#eab308',
  },
  {
    id: 'green',
    name: 'Emerald Green',
    label: 'Green',
    swatchHex: '#16a34a',
    metallicHex: '#0c8238',
    sheenHex: '#4de884',
    metalness: 0.36,
    brickHex: '#128538',
    stripeHex: '#f4f7fc',
    glowHex: '#22c55e',
  },
  {
    id: 'blue',
    name: 'Lightning Blue D06',
    label: 'Blue',
    swatchHex: '#2563eb',
    metallicHex: '#0f4db8',
    sheenHex: '#4fa6ff',
    metalness: 0.40,
    brickHex: '#0b56be',
    stripeHex: '#f4f7fc',
    glowHex: '#3b82f6',
  },
  {
    id: 'indigo',
    name: 'Deep Indigo',
    label: 'Indigo',
    swatchHex: '#4f46e5',
    metallicHex: '#3523b5',
    sheenHex: '#877aff',
    metalness: 0.40,
    brickHex: '#3b2db8',
    stripeHex: '#f4f7fc',
    glowHex: '#6366f1',
  },
  {
    id: 'violet',
    name: 'Electric Violet',
    label: 'Violet',
    swatchHex: '#9333ea',
    metallicHex: '#781bc4',
    sheenHex: '#cb78ff',
    metalness: 0.38,
    brickHex: '#7f20b8',
    stripeHex: '#f4f7fc',
    glowHex: '#a855f7',
  },
];

export function getCarPaintPreset(id: CarPaintColorId): CarPaintPreset {
  return (
    CAR_PAINT_PRESETS.find((p) => p.id === id) ??
    CAR_PAINT_PRESETS.find((p) => p.id === DEFAULT_CAR_PAINT_ID)!
  );
}

export interface XRayMaterialUniform {
  value: number;
}

export interface ManagedMaterialRegistry {
  xrayUniform: XRayMaterialUniform;
  stripeModeUniform: { value: number };
  stripeColorUniform: { value: THREE.Color };
  xrayMaterials: THREE.MeshPhysicalMaterial[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  brickPaintMaterials: THREE.MeshPhysicalMaterial[];
  headlightMaterials: THREE.MeshStandardMaterial[];
  fogMaterials: THREE.MeshStandardMaterial[];
  taillightMaterials: THREE.MeshStandardMaterial[];
  brakeMaterials: THREE.MeshStandardMaterial[];
  amberMaterials: THREE.MeshStandardMaterial[];
  plateMaterial: THREE.MeshStandardMaterial;
}

/**
 * Injects an interactive sapphire-cyan Fresnel X-Ray glow rim into a MeshPhysicalMaterial
 * driven by a shared `uXRay` uniform (`0.0` = solid showroom finish, `1.0` = crystal-clear Fresnel X-Ray).
 */
function attachXRayFresnelShader(
  mat: THREE.MeshPhysicalMaterial,
  xrayUniform: XRayMaterialUniform,
  isGlass: boolean,
): void {
  mat.userData.baseOpacity = mat.opacity;
  mat.userData.baseTransparent = mat.transparent;
  mat.userData.isGlass = isGlass;
  mat.customProgramCacheKey = () => (isGlass ? 'lancer-xray-glass-v1' : 'lancer-xray-body-v1');

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uXRay = xrayUniform;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uXRay;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uXRay > 0.005) {
          vec3 nDir = normalize(vNormal);
          vec3 vDir = normalize(vViewPosition);
          float ndv = clamp(abs(dot(nDir, vDir)), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.35);
          float edgeLine = smoothstep(0.32, 0.92, 1.0 - ndv);
          vec3 xrayCore = vec3(0.04, 0.16, 0.38);
          vec3 xrayRim = vec3(0.34, 0.82, 1.0);
          vec3 xrayTint = mix(xrayCore, xrayRim, edgeLine);
          // Suppress broad-face milky reflections so sides look like dry technical X-Ray glass, never watery!
          vec3 dryGlassCol = xrayTint * (0.28 + 1.85 * fresnel);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, dryGlassCol, uXRay * 0.94);
          float targetAlpha = ${isGlass ? 'mix(0.38, 0.015 + 0.38 * fresnel, uXRay)' : 'mix(1.0, 0.018 + 0.68 * fresnel, uXRay)'};
          gl_FragColor.a = targetAlpha;
        }
        #include <dithering_fragment>`,
      );
  };
}

/**
 * Injects procedural car-local racing stripes (Single, Double, GT Triple) BEFORE PBR lighting
 * plus the shared Fresnel X-Ray glow rim into painted automotive / Brick Build bodywork materials.
 * Uses baked rest-pose `aCarPos` / `aCarNormal` attributes so stripes stay locked to panels
 * during turntable rotation, highway steering, Exploded View, and Brick Build wave transitions.
 */
function attachPaintStripeAndXRayShader(
  mat: THREE.MeshPhysicalMaterial,
  registry: ManagedMaterialRegistry,
  isBrick: boolean,
): void {
  mat.userData.baseOpacity = mat.opacity;
  mat.userData.baseTransparent = mat.transparent;
  mat.userData.isGlass = false;
  mat.customProgramCacheKey = () =>
    isBrick ? 'lancer-paint-stripe-brick-v2' : 'lancer-paint-stripe-real-v2';

  const stripeMetalness = isBrick ? '0.0' : '0.06';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uXRay = registry.xrayUniform;
    shader.uniforms.uStripeMode = registry.stripeModeUniform;
    shader.uniforms.uStripeColor = registry.stripeColorUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCarPos;
        attribute vec3 aCarNormal;
        varying vec3 vCarPos;
        varying vec3 vCarNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCarPos = aCarPos;
        vCarNormal = aCarNormal;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uXRay;
        uniform float uStripeMode;
        uniform vec3 uStripeColor;
        varying vec3 vCarPos;
        varying vec3 vCarNormal;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float stripeMask = 0.0;
        if (uStripeMode > 0.5) {
          float az = abs(vCarPos.z);
          float aa = max(fwidth(az), 0.0012);
          float upMask = smoothstep(-0.22, -0.04, normalize(vCarNormal).y);
          float yMask = smoothstep(0.18, 0.24, vCarPos.y);
          float rawStripe = 0.0;
          if (uStripeMode < 1.5) {
            // Mode 1: Single bold center racing stripe (27 cm)
            rawStripe = 1.0 - smoothstep(0.135 - aa, 0.135 + aa, az);
          } else if (uStripeMode < 2.5) {
            // Mode 2: Double twin parallel racing stripes (15 cm each, 9 cm gap)
            rawStripe = smoothstep(0.045 - aa, 0.045 + aa, az) * (1.0 - smoothstep(0.195 - aa, 0.195 + aa, az));
          } else {
            // Mode 3: GT Triple — bold center band + crisp outer pinstripes
            float centerBand = 1.0 - smoothstep(0.105 - aa, 0.105 + aa, az);
            float pinBand = smoothstep(0.135 - aa, 0.135 + aa, az) * (1.0 - smoothstep(0.161 - aa, 0.161 + aa, az));
            rawStripe = max(centerBand, pinBand);
          }
          stripeMask = rawStripe * upMask * yMask;
          diffuseColor.rgb = mix(diffuseColor.rgb, uStripeColor, stripeMask);
        }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        if (stripeMask > 0.001) {
          metalnessFactor = mix(metalnessFactor, ${stripeMetalness}, stripeMask);
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uXRay > 0.005) {
          vec3 nDir = normalize(vNormal);
          vec3 vDir = normalize(vViewPosition);
          float ndv = clamp(abs(dot(nDir, vDir)), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.35);
          float edgeLine = smoothstep(0.32, 0.92, 1.0 - ndv);
          vec3 xrayCore = vec3(0.04, 0.16, 0.38);
          vec3 xrayRim = vec3(0.34, 0.82, 1.0);
          vec3 xrayTint = mix(xrayCore, xrayRim, edgeLine);
          vec3 dryGlassCol = xrayTint * (0.28 + 1.85 * fresnel);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, dryGlassCol, uXRay * 0.94);
          float targetAlpha = mix(1.0, 0.018 + 0.68 * fresnel, uXRay);
          gl_FragColor.a = targetAlpha;
        }
        #include <dithering_fragment>`,
      );
  };
}

/**
 * Bakes car-local rest-pose position (`aCarPos`) and normal (`aCarNormal`) attributes
 * onto a painted mesh. Clones shared geometries (such as brick studs) first so every
 * instance keeps its exact lateral centerline offset.
 */
function attachCarSpaceAttributes(
  mesh: THREE.Mesh,
  seenGeometries: Set<THREE.BufferGeometry>,
): void {
  let geom = mesh.geometry;
  if (seenGeometries.has(geom)) {
    geom = geom.clone();
    mesh.geometry = geom;
  }
  seenGeometries.add(geom);

  const posAttr = geom.getAttribute('position');
  if (!posAttr) return;

  const normAttr = geom.getAttribute('normal');
  const count = posAttr.count;
  const carPositions = new Float32Array(count * 3);
  const carNormals = new Float32Array(count * 3);

  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);

  for (let i = 0; i < count; i++) {
    tmpPos.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
    carPositions[i * 3] = tmpPos.x;
    carPositions[i * 3 + 1] = tmpPos.y;
    carPositions[i * 3 + 2] = tmpPos.z;

    if (normAttr) {
      tmpNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize();
    } else {
      tmpNorm.set(0, 1, 0);
    }
    carNormals[i * 3] = tmpNorm.x;
    carNormals[i * 3 + 1] = tmpNorm.y;
    carNormals[i * 3 + 2] = tmpNorm.z;
  }

  geom.setAttribute('aCarPos', new THREE.BufferAttribute(carPositions, 3));
  geom.setAttribute('aCarNormal', new THREE.BufferAttribute(carNormals, 3));
}

export function createManagedMaterialRegistry(
  plateTexture: THREE.CanvasTexture,
): ManagedMaterialRegistry {
  const plateMaterial = new THREE.MeshStandardMaterial({
    map: plateTexture,
    roughness: 0.26,
    metalness: 0.08,
  });

  const defaultPaint = getCarPaintPreset(DEFAULT_CAR_PAINT_ID);

  return {
    xrayUniform: { value: 0 },
    stripeModeUniform: { value: getRacingStripePreset(DEFAULT_RACING_STRIPE_ID).shaderMode },
    stripeColorUniform: { value: new THREE.Color(defaultPaint.stripeHex) },
    xrayMaterials: [],
    paintMaterials: [],
    brickPaintMaterials: [],
    headlightMaterials: [],
    fogMaterials: [],
    taillightMaterials: [],
    brakeMaterials: [],
    amberMaterials: [],
    plateMaterial,
  };
}

/**
 * Upgrades all materials on a loaded Sculta .glb group to studio-grade Three.js PBR materials,
 * wiring exterior paint/trim/glass into the shared Fresnel X-Ray controller and capturing
 * light emissive channels for live driving/braking/midnight illumination.
 */
export function upgradeModelMaterials(
  root: THREE.Object3D,
  registry: ManagedMaterialRegistry,
  isBrick: boolean,
  upgradedCache: Map<string, THREE.Material> = new Map<string, THREE.Material>(),
): void {
  root.updateMatrixWorld(true);
  const paintedGeometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;

    const srcMat = obj.material as THREE.MeshStandardMaterial;
    const matName = (srcMat?.name || 'default').toLowerCase();
    const hierarchy = getAncestorNames(obj);
    const isExteriorPart =
      hierarchy.includes('body') ||
      hierarchy.includes('trim') ||
      hierarchy.includes('glass') ||
      hierarchy.includes('lights');

    const isPaintedBody = matName.includes('paint_blue') || matName.includes('brick_blue');
    if (isPaintedBody) {
      attachCarSpaceAttributes(obj, paintedGeometries);
    }

    const cacheKey = `${isBrick ? 'brick' : 'real'}:${matName}:${isExteriorPart ? 'ext' : 'int'}`;
    let nextMat = upgradedCache.get(cacheKey);

    if (!nextMat) {
      if (matName.includes('paint_blue')) {
        const defaultPaint = getCarPaintPreset(DEFAULT_CAR_PAINT_ID);
        const paint = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: new THREE.Color(defaultPaint.metallicHex),
          metalness: defaultPaint.metalness,
          roughness: 0.20,
          clearcoat: 1.0,
          clearcoatRoughness: 0.038,
          reflectivity: 0.96,
          sheen: 0.38,
          sheenRoughness: 0.28,
          sheenColor: new THREE.Color(defaultPaint.sheenHex),
          envMapIntensity: 1.45,
        });
        attachPaintStripeAndXRayShader(paint, registry, false);
        registry.xrayMaterials.push(paint);
        registry.paintMaterials.push(paint);
        nextMat = paint;
      } else if (matName.includes('door_card')) {
        const isSilver = matName.includes('silver');
        const dc = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: isSilver ? new THREE.Color('#bcc4d0') : new THREE.Color('#252830'),
          metalness: isSilver ? 0.80 : 0.04,
          roughness: isSilver ? 0.24 : 0.72,
          clearcoat: isSilver ? 0.25 : 0.04,
          envMapIntensity: 0.95,
        });
        attachXRayFresnelShader(dc, registry.xrayUniform, false);
        registry.xrayMaterials.push(dc);
        nextMat = dc;
      } else if (matName.includes('brick_blue')) {
        const defaultPaint = getCarPaintPreset(DEFAULT_CAR_PAINT_ID);
        const brickBlue = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: new THREE.Color(defaultPaint.brickHex),
          metalness: 0.0,
          roughness: 0.15,
          clearcoat: 0.90,
          clearcoatRoughness: 0.07,
          envMapIntensity: 1.25,
        });
        attachPaintStripeAndXRayShader(brickBlue, registry, true);
        if (isExteriorPart) {
          registry.xrayMaterials.push(brickBlue);
        }
        registry.brickPaintMaterials.push(brickBlue);
        nextMat = brickBlue;
      } else if (matName.includes('glass') || matName.includes('lens_clear')) {
        const isHeadLens = matName.includes('lens_clear');
        const glass = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: isHeadLens ? new THREE.Color('#ffffff') : new THREE.Color('#101a28'),
          metalness: 0.05,
          roughness: 0.03,
          transparent: true,
          opacity: isHeadLens ? 0.14 : 0.42,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          envMapIntensity: 1.35,
          depthWrite: false,
        });
        attachXRayFresnelShader(glass, registry.xrayUniform, true);
        registry.xrayMaterials.push(glass);
        nextMat = glass;
      } else if (matName.includes('light_headlight')) {
        const hl = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#f6faff'),
          emissive: new THREE.Color('#fff7e6'),
          emissiveIntensity: 1.4,
          roughness: 0.12,
          metalness: 0.1,
        });
        registry.headlightMaterials.push(hl);
        nextMat = hl;
      } else if (matName.includes('light_fog')) {
        const fog = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#f4f7fc'),
          emissive: new THREE.Color('#fffae8'),
          emissiveIntensity: 1.1,
          roughness: 0.12,
          metalness: 0.1,
        });
        registry.fogMaterials.push(fog);
        nextMat = fog;
      } else if (matName.includes('light_taillight') || matName.includes('light_reflector')) {
        const isRefl = matName.includes('reflector');
        const tl = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: new THREE.Color(isRefl ? '#c41018' : '#b80a14'),
          emissive: new THREE.Color('#e80c12'),
          emissiveIntensity: isRefl ? 0.35 : 0.62,
          roughness: 0.06,
          metalness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          transparent: !isRefl,
          opacity: isRefl ? 1.0 : 0.72,
          depthWrite: isRefl,
        });
        if (!isRefl) {
          registry.taillightMaterials.push(tl);
        }
        attachXRayFresnelShader(tl, registry.xrayUniform, !isRefl);
        registry.xrayMaterials.push(tl);
        nextMat = tl;
      } else if (matName.includes('light_brake')) {
        const br = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#ff1e1a'),
          emissive: new THREE.Color('#ff1a12'),
          emissiveIntensity: 1.85,
          roughness: 0.12,
        });
        registry.brakeMaterials.push(br);
        nextMat = br;
      } else if (matName.includes('light_amber')) {
        const amb = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: new THREE.Color('#f27806'),
          emissive: new THREE.Color('#ff7a06'),
          emissiveIntensity: 0.72,
          roughness: 0.12,
          clearcoat: 0.9,
        });
        registry.amberMaterials.push(amb);
        attachXRayFresnelShader(amb, registry.xrayUniform, false);
        registry.xrayMaterials.push(amb);
        nextMat = amb;
      } else if (matName.includes('chrome') || matName.includes('brick_silver')) {
        const isDark = matName.includes('dark');
        const chr = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: isDark ? new THREE.Color('#c6d0de') : new THREE.Color('#f2f6fc'),
          metalness: isBrick ? 0.72 : (isDark ? 0.90 : 0.97),
          roughness: isBrick ? 0.18 : (isDark ? 0.15 : 0.07),
          clearcoat: isBrick ? 0.6 : 0.35,
          envMapIntensity: 1.6,
        });
        if (isExteriorPart && !hierarchy.includes('exhaust')) {
          attachXRayFresnelShader(chr, registry.xrayUniform, false);
          registry.xrayMaterials.push(chr);
        }
        nextMat = chr;
      } else if (matName.includes('alloy_silver')) {
        nextMat = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: new THREE.Color('#cfd6e0'),
          metalness: 0.90,
          roughness: 0.20,
          clearcoat: 0.45,
          clearcoatRoughness: 0.12,
          envMapIntensity: 1.4,
        });
      } else if (matName.includes('tire_rubber')) {
        nextMat = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#121418'),
          metalness: 0.04,
          roughness: 0.84,
        });
      } else if (matName.includes('plate_dynamic')) {
        // Backing plate stays crisp glossy aluminum; front/rear CanvasTexture decal overlays sit flush on top
        nextMat = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#e8ecf2'),
          metalness: 0.2,
          roughness: 0.3,
        });
      } else if (isExteriorPart && !matName.includes('exhaust')) {
        // Trim black / grille black / brick black exterior pieces also smoothly ghost in X-Ray mode
        const extTrim = new THREE.MeshPhysicalMaterial({
          name: matName,
          color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#14171c'),
          metalness: srcMat?.metalness ?? 0.1,
          roughness: isBrick ? 0.18 : (srcMat?.roughness ?? 0.45),
          clearcoat: isBrick ? 0.75 : 0.15,
          envMapIntensity: 1.15,
        });
        attachXRayFresnelShader(extTrim, registry.xrayUniform, false);
        registry.xrayMaterials.push(extTrim);
        nextMat = extTrim;
      } else if (matName.includes('gauge_screen')) {
        nextMat = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#182438'),
          emissive: new THREE.Color('#5492ff'),
          emissiveIntensity: 1.15,
          roughness: 0.14,
          metalness: 0.08,
        });
      } else if (matName.includes('coolant_bottle')) {
        // Use frosted translucent alpha instead of screen-space `transmission`, which would
        // otherwise force WebGLRenderer to render the entire opaque scene twice every frame.
        nextMat = new THREE.MeshStandardMaterial({
          name: matName,
          color: new THREE.Color('#e6ece2'),
          metalness: 0.02,
          roughness: 0.28,
          transparent: true,
          opacity: 0.82,
          envMapIntensity: 1.05,
        });
      } else if (
        matName.includes('seat_cloth') ||
        matName.includes('cabin_carpet') ||
        matName.includes('rubber_belt')
      ) {
        const isSeat = matName.includes('seat_cloth');
        if (isSeat) {
          nextMat = new THREE.MeshPhysicalMaterial({
            name: matName,
            color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#282c34'),
            metalness: 0.0,
            roughness: srcMat?.roughness ?? 0.86,
            clearcoat: 0.0,
            sheen: 0.32,
            sheenRoughness: 0.75,
            sheenColor: new THREE.Color('#4a5260'),
            envMapIntensity: 0.75,
          });
        } else {
          nextMat = new THREE.MeshStandardMaterial({
            name: matName,
            color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#282c34'),
            metalness: 0.0,
            roughness: srcMat?.roughness ?? 0.88,
            envMapIntensity: 0.65,
          });
        }
      } else {
        // Mechanical internals (engine, suspension, brakes, exhaust, chassis, interior trim) stay crisp opaque PBR!
        const isMatteInterior =
          matName.includes('interior_dash') ||
          matName.includes('steering_leather') ||
          matName.includes('intake_plastic');
        if (isBrick) {
          nextMat = new THREE.MeshPhysicalMaterial({
            name: matName,
            color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#808894'),
            metalness: srcMat?.metalness ?? 0.05,
            roughness: 0.18,
            clearcoat: 0.8,
            envMapIntensity: 1.25,
          });
        } else {
          nextMat = new THREE.MeshStandardMaterial({
            name: matName,
            color: srcMat?.color ? srcMat.color.clone() : new THREE.Color('#808894'),
            metalness: srcMat?.metalness ?? 0.75,
            roughness: srcMat?.roughness ?? 0.32,
            envMapIntensity: isMatteInterior ? 0.95 : 1.38,
          });
        }
      }

      upgradedCache.set(cacheKey, nextMat);
    }

    obj.material = nextMat;
    obj.castShadow = !matName.includes('glass') && !matName.includes('lens_clear');
    obj.receiveShadow = true;
  });
}

export function applyCarPaintColor(
  registry: ManagedMaterialRegistry,
  colorId: CarPaintColorId,
): CarPaintPreset {
  const preset = getCarPaintPreset(colorId);

  for (const mat of registry.paintMaterials) {
    mat.color.set(preset.metallicHex);
    mat.sheenColor.set(preset.sheenHex);
    mat.metalness = preset.metalness;
  }

  for (const mat of registry.brickPaintMaterials) {
    mat.color.set(preset.brickHex);
  }

  registry.stripeColorUniform.value.set(preset.stripeHex);

  return preset;
}

export function applyRacingStripe(
  registry: ManagedMaterialRegistry,
  stripeId: RacingStripeId,
): RacingStripePreset {
  const preset = getRacingStripePreset(stripeId);
  registry.stripeModeUniform.value = preset.shaderMode;
  return preset;
}

export function applyXRayOpacityToMaterials(
  registry: ManagedMaterialRegistry,
  amount: number,
): void {
  const clamped = THREE.MathUtils.clamp(amount, 0, 1);
  registry.xrayUniform.value = clamped;
  const active = clamped > 0.01;

  for (const mat of registry.xrayMaterials) {
    const isGlass = Boolean(mat.userData.isGlass);
    if (isGlass) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = THREE.MathUtils.lerp(mat.userData.baseOpacity ?? 0.44, 0.16, clamped);
    } else {
      mat.transparent = active;
      mat.depthWrite = !active;
      mat.side = active ? THREE.FrontSide : THREE.FrontSide;
    }
    mat.needsUpdate = false;
  }
}

export function updateVehicleLights(
  registry: ManagedMaterialRegistry,
  opts: { headlightsOn: boolean; midnightBoost: boolean; braking: boolean },
): void {
  const hlIntensity = opts.headlightsOn ? (opts.midnightBoost ? 4.2 : 2.1) : 0.0;
  const fogIntensity = opts.headlightsOn ? (opts.midnightBoost ? 3.2 : 1.6) : 0.0;
  const tailLensIntensity = opts.braking
    ? 2.65
    : opts.headlightsOn
      ? opts.midnightBoost
        ? 0.95
        : 0.55
      : 0.06;
  const brakeRingIntensity = opts.braking
    ? 6.2
    : opts.headlightsOn
      ? opts.midnightBoost
        ? 3.1
        : 1.85
      : 0.1;
  const amberIntensity = opts.headlightsOn ? (opts.midnightBoost ? 1.45 : 0.72) : 0.05;

  for (const m of registry.headlightMaterials) m.emissiveIntensity = hlIntensity;
  for (const m of registry.fogMaterials) m.emissiveIntensity = fogIntensity;
  for (const m of registry.taillightMaterials) m.emissiveIntensity = tailLensIntensity;
  for (const m of registry.brakeMaterials) m.emissiveIntensity = brakeRingIntensity;
  for (const m of registry.amberMaterials) m.emissiveIntensity = amberIntensity;
}

function getAncestorNames(obj: THREE.Object3D): string {
  const names: string[] = [];
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.name) names.push(cur.name.toLowerCase());
    cur = cur.parent;
  }
  return names.join('/');
}
