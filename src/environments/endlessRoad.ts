import * as THREE from 'three';
import type { TimeOfDay } from '../types.ts';
import {
  ROAD_CHUNK_COUNT,
  ROAD_CHUNK_LENGTH_M,
  recycleChunkX,
} from './drivingKinematics.ts';
import {
  createAustralianHighwaySignTexture,
  loadEnvironmentTexture,
} from '../materials/environmentTextures.ts';
import { StaticGeometryBatcher } from './geometryBatch.ts';

export const ENDLESS_HIGHWAY_SIGN_LAYOUT = {
  boardCenterX: 8.0,
  boardDepthX: 0.08,
  postCenterX: 8.085,
  postRadius: 0.05,
  postHeight: 2.8,
  postCenterY: 1.35,
} as const;

export interface HighwayLightingPreset {
  sunColor: string;
  sunIntensity: number;
  sunPos: readonly [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  spotIntensity: number;
  beamOpacity: number;
}

function createSkyDomeMaterial(): {
  material: THREE.ShaderMaterial;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSunSize: { value: number };
    uStarIntensity: { value: number };
  };
} {
  const uniforms = {
    uTopColor: { value: new THREE.Color('#27477a') },
    uMidColor: { value: new THREE.Color('#cf7b52') },
    uHorizonColor: { value: new THREE.Color('#ffbe6b') },
    uSunDir: { value: new THREE.Vector3(0.84, 0.14, 0.52).normalize() },
    uSunColor: { value: new THREE.Color('#fff2c2') },
    uSunSize: { value: 0.996 },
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
      uniform float uSunSize;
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
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        col = mix(col, uTopColor, smoothstep(0.18, 0.72, h));

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 14.0) * 0.55;
        col += uSunColor * smoothstep(uSunSize, uSunSize + 0.003, sunDot) * 2.2;

        if (uStarIntensity > 0.01 && h > 0.08) {
          vec3 grid = floor(d * 180.0);
          float s = step(0.9965, hash(grid)) * smoothstep(0.08, 0.38, h) * uStarIntensity;
          col += vec3(0.82, 0.89, 1.0) * s;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return { material, uniforms };
}

function createHeadlightBeamCone(): THREE.Mesh {
  const geom = new THREE.ConeGeometry(1.15, 13.5, 24, 1, true);
  geom.translate(0, -6.75, 0);
  geom.rotateZ(Math.PI / 2);

  const mat = new THREE.MeshBasicMaterial({
    color: '#fff6dc',
    transparent: true,
    opacity: 0.11,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geom, mat);
}

export interface CarHeadlightRigHandle {
  group: THREE.Group;
  setHeadlightsState: (enabled: boolean, spotIntensity: number, beamOpacity: number) => void;
}

/**
 * Creates the car-mounted dual SpotLight + soft volumetric beam cone rig.
 * SpotLights stay permanently visible (`visible = true`) and toggle strictly via `.intensity`
 * so switching headlights ON/OFF or changing modes NEVER triggers WebGL shader recompilation.
 */
export function createCarHeadlightRig(): CarHeadlightRigHandle {
  const group = new THREE.Group();
  group.name = 'CarHeadlightRig';

  const headSpotL = new THREE.SpotLight('#fff6df', 0, 34, Math.PI / 6.5, 0.55, 1.3);
  headSpotL.position.set(2.18, 0.65, -0.52);
  headSpotL.target.position.set(16, 0.1, -0.45);
  group.add(headSpotL, headSpotL.target);

  const headSpotR = new THREE.SpotLight('#fff6df', 0, 34, Math.PI / 6.5, 0.55, 1.3);
  headSpotR.position.set(2.18, 0.65, 0.52);
  headSpotR.target.position.set(16, 0.1, 0.45);
  group.add(headSpotR, headSpotR.target);

  const beamMeshes: THREE.Mesh[] = [];
  for (const zOff of [-0.52, 0.52]) {
    const cone = createHeadlightBeamCone();
    cone.position.set(2.2, 0.64, zOff);
    cone.rotation.z = -0.045;
    cone.visible = false;
    beamMeshes.push(cone);
    group.add(cone);
  }

  group.visible = true;

  return {
    group,
    setHeadlightsState(enabled: boolean, spotIntensity: number, beamOpacity: number): void {
      const activeIntensity = enabled ? spotIntensity : 0;
      headSpotL.intensity = activeIntensity;
      headSpotR.intensity = activeIntensity;
      for (const b of beamMeshes) {
        b.visible = enabled;
        if (enabled) {
          (b.material as THREE.MeshBasicMaterial).opacity = beamOpacity;
        }
      }
    },
  };
}

/**
 * Endless Australian Great Ocean Road (B100) coastal highway environment with:
 * - Nano Banana photorealistic seamless Australian highway bitumen & centerline detail
 * - Dual-lens raised reflective cat's-eye center road studs & Australian guideposts
 * - Corrugated W-beam Armco steel guardrails & Nano Banana crushed-gravel shoulders
 * - Stratified ochre sandstone headland cliffs, coastal eucalyptus trees, B100 signs
 * - Animated Southern Ocean wave surface & Golden Hour Sunset <-> Midnight Neon switching
 */
export class EndlessRoadEnvironment {
  public readonly group = new THREE.Group();

  private readonly chunks: THREE.Group[] = [];
  private readonly skyUniforms: ReturnType<typeof createSkyDomeMaterial>['uniforms'];
  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly studLensMat: THREE.MeshStandardMaterial;
  private readonly guideRedMat: THREE.MeshStandardMaterial;
  private readonly guideWhiteMat: THREE.MeshStandardMaterial;
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly shoulderMat: THREE.MeshStandardMaterial;
  private readonly oceanMat: THREE.MeshPhysicalMaterial;
  private readonly oceanAlbedoTex: THREE.Texture;
  private readonly oceanBumpTex: THREE.Texture;
  private readonly cliffMat: THREE.MeshStandardMaterial;
  private readonly foliageMat: THREE.MeshStandardMaterial;
  private readonly oceanMesh: THREE.Mesh;

  private tod: TimeOfDay = 'golden';

  constructor(_isMobile: boolean) {
    this.group.name = 'EndlessCoastalHighway';
    this.group.visible = false;

    // 1. Sky Dome
    const sky = createSkyDomeMaterial();
    this.skyUniforms = sky.uniforms;
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), sky.material);
    this.group.add(skyDome);

    // 2. Shared Coastal Highway PBR Materials (Nano Banana + procedural PBR detail)
    const roadTex = loadEnvironmentTexture('textures/endless_road_asphalt.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 3,
      repeatY: 1,
      anisotropy: 12,
      isColor: true,
    });
    const roadBump = loadEnvironmentTexture('textures/endless_road_asphalt.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 3,
      repeatY: 1,
      anisotropy: 8,
      isColor: false,
    });
    this.roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      bumpMap: roadBump,
      bumpScale: 0.032,
      roughness: 0.62,
      metalness: 0.12,
      envMapIntensity: 0.85,
    });

    const shoulderTex = loadEnvironmentTexture('textures/calder_gravel_trap.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 7,
      repeatY: 1.5,
      anisotropy: 8,
      isColor: true,
    });
    this.shoulderMat = new THREE.MeshStandardMaterial({
      map: shoulderTex,
      bumpMap: shoulderTex,
      bumpScale: 0.05,
      color: '#a8967d',
      roughness: 0.94,
      metalness: 0.02,
    });

    const armcoTex = loadEnvironmentTexture('textures/armco_guardrail_single.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 11,
      repeatY: 1,
      anisotropy: 12,
      isColor: true,
    });
    const railSteelMat = new THREE.MeshStandardMaterial({
      map: armcoTex,
      bumpMap: armcoTex,
      bumpScale: 0.045,
      color: '#dfe5ee',
      metalness: 0.76,
      roughness: 0.34,
    });

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#626c7c',
      metalness: 0.72,
      roughness: 0.4,
    });

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: '#ffb84d',
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    const cliffTex = loadEnvironmentTexture('textures/coastal_sandstone_cliff.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 2.5,
      repeatY: 2.5,
      anisotropy: 12,
      isColor: true,
    });
    const cliffBump = loadEnvironmentTexture('textures/coastal_sandstone_cliff.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 2.5,
      repeatY: 2.5,
      anisotropy: 8,
      isColor: false,
    });
    this.cliffMat = new THREE.MeshStandardMaterial({
      map: cliffTex,
      bumpMap: cliffBump,
      bumpScale: 0.32,
      color: '#f5eadb',
      roughness: 0.92,
      metalness: 0.03,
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
      roughness: 0.86,
      metalness: 0.02,
    });

    const barkMat = new THREE.MeshStandardMaterial({
      color: '#aba090',
      roughness: 0.92,
    });

    const studBaseMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.75,
      roughness: 0.35,
    });

    this.studLensMat = new THREE.MeshStandardMaterial({
      color: '#fff6d6',
      emissive: '#ffc94d',
      emissiveIntensity: 1.4,
      roughness: 0.15,
      metalness: 0.1,
    });

    const guidePostMat = new THREE.MeshStandardMaterial({
      color: '#eef2f7',
      roughness: 0.45,
    });
    this.guideRedMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    this.guideWhiteMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#e2e8f0',
      emissiveIntensity: 0.8,
      roughness: 0.2,
    });

    const signMats = [
      new THREE.MeshStandardMaterial({
        map: createAustralianHighwaySignTexture('GREAT OCEAN RD', 'SCENIC COASTAL ROUTE', 'B100'),
        roughness: 0.38,
        metalness: 0.15,
      }),
      new THREE.MeshStandardMaterial({
        map: createAustralianHighwaySignTexture('APOLLO BAY 42 KM', 'TWELVE APOSTLES 118 KM', 'B100'),
        roughness: 0.38,
        metalness: 0.15,
      }),
    ];
    const signBackMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.5,
      roughness: 0.55,
    });

    // 3. Build 8 Recycled Highway Chunks (each 44 m long -> 352 m visible coastal highway!)
    const roadGeom = new THREE.PlaneGeometry(ROAD_CHUNK_LENGTH_M, 10.6);
    roadGeom.rotateX(-Math.PI / 2);

    const shoulderGeom = new THREE.PlaneGeometry(ROAD_CHUNK_LENGTH_M, 6.2);
    shoulderGeom.rotateX(-Math.PI / 2);

    const railBarGeom = new THREE.BoxGeometry(ROAD_CHUNK_LENGTH_M, 0.32, 0.1);
    const postGeom = new THREE.BoxGeometry(0.11, 0.74, 0.11);
    const studBaseGeom = new THREE.BoxGeometry(0.18, 0.024, 0.14);
    const studLensGeom = new THREE.BoxGeometry(0.05, 0.026, 0.095);
    const guidePostGeom = new THREE.BoxGeometry(0.06, 0.96, 0.09);
    const guideRefGeom = new THREE.BoxGeometry(0.075, 0.16, 0.06);
    const rockGeom = new THREE.DodecahedronGeometry(1.0, 2);
    const canopyGeom = new THREE.IcosahedronGeometry(1.0, 2);
    const trunkGeom = new THREE.CylinderGeometry(0.11, 0.2, 3.6, 7);
    const lampPoleGeom = new THREE.CylinderGeometry(0.08, 0.13, 7.6, 8);
    const lampArmGeom = new THREE.BoxGeometry(0.12, 0.12, 2.4);
    const lampHeadGeom = new THREE.BoxGeometry(0.42, 0.13, 0.72);
    const signPostGeom = new THREE.CylinderGeometry(
      ENDLESS_HIGHWAY_SIGN_LAYOUT.postRadius,
      ENDLESS_HIGHWAY_SIGN_LAYOUT.postRadius,
      ENDLESS_HIGHWAY_SIGN_LAYOUT.postHeight,
      6,
    );
    const signBoardGeom = new THREE.BoxGeometry(ENDLESS_HIGHWAY_SIGN_LAYOUT.boardDepthX, 1.32, 2.45);

    for (let idx = 0; idx < ROAD_CHUNK_COUNT; idx++) {
      const chunk = new THREE.Group();
      const batch = new StaticGeometryBatcher();

      // Photorealistic Nano Banana asphalt surface
      const road = new THREE.Mesh(roadGeom, this.roadMat);
      road.receiveShadow = true;
      chunk.add(road);

      // Textured coastal limestone gravel shoulders on both sides (merged into 1 draw call)
      batch.addTRS(shoulderGeom, this.shoulderMat, [0, -0.02, -8.3], [0, 0, 0], [1, 1, 1], true);
      batch.addTRS(shoulderGeom, this.shoulderMat, [0, -0.02, 8.3], [0, 0, 0], [1, 1, 1], true);

      // Corrugated W-beam Armco guardrails on inland (-Z) and ocean (+Z) sides
      for (const zSide of [-5.45, 5.45]) {
        batch.addTRS(railBarGeom, railSteelMat, [0, 0.62, zSide]);
        for (let p = -18; p <= 18; p += 6) {
          batch.addTRS(postGeom, poleMat, [p, 0.37, zSide + Math.sign(zSide) * 0.06]);
        }
      }

      // Authentic Australian white flexible roadside guideposts with red/white reflectors
      for (const gx of [-11, 11]) {
        batch.addTRS(guidePostGeom, guidePostMat, [gx, 0.46, -5.85]);
        batch.addTRS(guideRefGeom, this.guideRedMat, [gx, 0.8, -5.82]);
        batch.addTRS(guidePostGeom, guidePostMat, [gx, 0.46, 5.85]);
        batch.addTRS(guideRefGeom, this.guideWhiteMat, [gx, 0.8, 5.82]);
      }

      // Upgraded 2-part reflective cat's-eye road studs right down the middle of the road (z = 0)
      const studSpacing = ROAD_CHUNK_LENGTH_M / 6;
      for (let s = 0; s < 6; s++) {
        const sx = -ROAD_CHUNK_LENGTH_M / 2 + (s + 0.5) * studSpacing;
        batch.addTRS(studBaseGeom, studBaseMat, [sx, 0.012, 0]);
        batch.addTRS(studLensGeom, this.studLensMat, [sx - 0.055, 0.017, 0]);
      }

      // Arched Coastal Highway Streetlamp (alternating sides)
      const lampSide = idx % 2 === 0 ? -6.15 : 6.15;
      batch.addTRS(lampPoleGeom, poleMat, [0, 3.8, lampSide]);
      batch.addTRS(lampArmGeom, poleMat, [0, 7.55, lampSide - Math.sign(lampSide) * 1.15]);
      batch.addTRS(lampHeadGeom, this.lampBulbMat, [0, 7.46, lampSide - Math.sign(lampSide) * 2.1]);

      // Periodic Australian B100 Great Ocean Road green highway directional sign
      if (idx % 3 === 1) {
        const signMat = signMats[Math.floor(idx / 3) % signMats.length];
        batch.addTRS(signPostGeom, poleMat, [
          ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterX,
          ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterY,
          -7.75 - 0.75,
        ]);
        batch.addTRS(signPostGeom, poleMat, [
          ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterX,
          ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterY,
          -7.75 + 0.75,
        ]);
        const board = new THREE.Mesh(signBoardGeom, [
          signBackMat,
          signMat, // -X face faces oncoming driver travelling +X!
          signBackMat,
          signBackMat,
          signBackMat,
          signBackMat,
        ]);
        board.position.set(ENDLESS_HIGHWAY_SIGN_LAYOUT.boardCenterX, 2.45, -7.75);
        chunk.add(board);
      }

      // Sculpted Great Ocean Road stratified sandstone headland cliffs on inland (-Z) side
      const h1 = 8 + ((idx * 5) % 6);
      const h2 = 11 + ((idx * 7) % 7);
      batch.addTRS(
        rockGeom,
        this.cliffMat,
        [-10, h1 * 0.34, -20.5 - (idx % 3) * 2.2],
        [0, idx * 0.8, 0],
        [h1 * 1.25, h1 * 0.56, h1 * 0.68],
      );
      batch.addTRS(
        rockGeom,
        this.cliffMat,
        [12, h2 * 0.36, -23.5 - ((idx + 1) % 3) * 2.5],
        [0, idx * 1.3 + 0.5, 0],
        [h2 * 1.3, h2 * 0.62, h2 * 0.72],
      );

      // Foreground coastal limestone boulders along the inland cliff toe
      for (let r = 0; r < 2; r++) {
        const rs = 0.9 + ((idx + r * 3) % 4) * 0.35;
        batch.addTRS(
          rockGeom,
          this.cliffMat,
          [-15 + r * 24 + (idx % 3) * 2, rs * 0.32, -10.8 - r * 1.2],
          [0.1 * r, idx + r * 1.7, 0],
          [rs * 1.5, rs * 0.72, rs * 1.1],
        );
      }

      // Multi-lobe Australian coastal eucalyptus trees & scrub along the headland ledge
      for (let b = 0; b < 3; b++) {
        const bx = -14 + b * 14 + ((idx + b) % 2) * 1.8;
        const bz = -11.4 - (b % 2) * 1.6;
        const scale = 0.85 + ((idx + b) % 3) * 0.32;

        if ((idx + b) % 2 === 0) {
          batch.addTRS(
            trunkGeom,
            barkMat,
            [bx, 1.65 * scale, bz],
            [0, 0, ((idx + b) % 3 - 1) * 0.08],
            [scale, scale, scale],
          );
          batch.addTRS(
            canopyGeom,
            this.foliageMat,
            [bx, 3.6 * scale, bz],
            [0, 0, 0],
            [2.1 * scale, 1.25 * scale, 1.85 * scale],
          );
          batch.addTRS(
            canopyGeom,
            this.foliageMat,
            [bx + 1.0 * scale, 3.0 * scale, bz - 0.5 * scale],
            [0, 0, 0],
            [1.55 * scale, 1.0 * scale, 1.45 * scale],
          );
        } else {
          batch.addTRS(
            canopyGeom,
            this.foliageMat,
            [bx, 0.75 * scale, bz],
            [0, 0, 0],
            [1.85 * scale, 0.95 * scale, 1.55 * scale],
          );
        }
      }

      batch.flushInto(chunk);
      chunk.position.x = recycleChunkX(idx, 0);
      this.chunks.push(chunk);
      this.group.add(chunk);
    }

    // Dispose temporary source template geometries that were baked into merged chunk buffers
    shoulderGeom.dispose();
    railBarGeom.dispose();
    postGeom.dispose();
    studBaseGeom.dispose();
    studLensGeom.dispose();
    guidePostGeom.dispose();
    guideRefGeom.dispose();
    rockGeom.dispose();
    canopyGeom.dispose();
    trunkGeom.dispose();
    lampPoleGeom.dispose();
    lampArmGeom.dispose();
    lampHeadGeom.dispose();
    signPostGeom.dispose();

    // 4. Shimmering Southern Ocean Surface (+Z seaward side) with Nano Banana wave textures
    this.oceanAlbedoTex = loadEnvironmentTexture('textures/coastal_ocean_waves.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 16,
      repeatY: 10,
      anisotropy: 12,
      isColor: true,
    });
    this.oceanBumpTex = loadEnvironmentTexture('textures/coastal_ocean_waves.jpg', {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 16,
      repeatY: 10,
      anisotropy: 8,
      isColor: false,
    });
    this.oceanMat = new THREE.MeshPhysicalMaterial({
      map: this.oceanAlbedoTex,
      bumpMap: this.oceanBumpTex,
      bumpScale: 0.24,
      color: '#c8e4f4',
      roughness: 0.2,
      metalness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.45,
    });
    const oceanGeom = new THREE.PlaneGeometry(420, 220, 1, 1);
    oceanGeom.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    this.oceanMesh.position.set(45, -2.6, 118);
    this.group.add(this.oceanMesh);

    // Coastal sandstone seawall dropoff embankment on +Z shoulder
    const embankment = new THREE.Mesh(
      new THREE.BoxGeometry(420, 3.2, 6),
      this.cliffMat,
    );
    embankment.position.set(45, -1.65, 10.6);
    this.group.add(embankment);

    // Subtle foaming coastal surf line right along the cliff dropoff
    const surfFoam = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 3.4),
      new THREE.MeshBasicMaterial({
        color: '#d8eef8',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    surfFoam.rotation.x = -Math.PI / 2;
    surfFoam.position.set(45, -2.48, 14.8);
    this.group.add(surfFoam);

    this.applyTimeOfDay('golden');
  }

  public get timeOfDay(): TimeOfDay {
    return this.tod;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public getLightingPreset(): HighwayLightingPreset {
    if (this.tod === 'golden') {
      return {
        sunColor: '#ffb86c',
        sunIntensity: 2.8,
        sunPos: [34, 9.5, 22],
        hemiSky: '#ffd199',
        hemiGround: '#2b3648',
        hemiIntensity: 1.05,
        spotIntensity: 14,
        beamOpacity: 0.055,
      };
    }
    return {
      sunColor: '#6da3ff',
      sunIntensity: 0.95,
      sunPos: [24, 16, 22],
      hemiSky: '#335899',
      hemiGround: '#090e1a',
      hemiIntensity: 0.65,
      spotIntensity: 52,
      beamOpacity: 0.14,
    };
  }

  public applyTimeOfDay(tod: TimeOfDay): void {
    this.tod = tod;
    if (tod === 'golden') {
      this.skyUniforms.uTopColor.value.set('#22467c');
      this.skyUniforms.uMidColor.value.set('#cf7a4c');
      this.skyUniforms.uHorizonColor.value.set('#ffc16e');
      this.skyUniforms.uSunDir.value.set(0.84, 0.14, 0.52).normalize();
      this.skyUniforms.uSunColor.value.set('#fff0bc');
      this.skyUniforms.uSunSize.value = 0.996;
      this.skyUniforms.uStarIntensity.value = 0.0;

      this.oceanMat.color.set('#dceeff');
      this.cliffMat.color.set('#f6ebd8');
      this.foliageMat.color.set('#f4efe4');
      this.shoulderMat.color.set('#b8a48a');
      this.roadMat.roughness = 0.62;
      this.lampBulbMat.emissive.set('#ffb74d');
      this.lampBulbMat.emissiveIntensity = 1.3;
      this.studLensMat.emissiveIntensity = 1.25;
      this.guideRedMat.emissiveIntensity = 0.7;
      this.guideWhiteMat.emissiveIntensity = 0.6;
    } else {
      // Midnight Neon Coastal Highway
      this.skyUniforms.uTopColor.value.set('#040814');
      this.skyUniforms.uMidColor.value.set('#0a1530');
      this.skyUniforms.uHorizonColor.value.set('#14274e');
      this.skyUniforms.uSunDir.value.set(0.75, 0.28, 0.6).normalize();
      this.skyUniforms.uSunColor.value.set('#9ec5ff');
      this.skyUniforms.uSunSize.value = 0.9986;
      this.skyUniforms.uStarIntensity.value = 1.0;

      this.oceanMat.color.set('#466f99');
      this.cliffMat.color.set('#5a657c');
      this.foliageMat.color.set('#5a7068');
      this.shoulderMat.color.set('#5c616c');
      this.roadMat.roughness = 0.3; // Slick twilight reflections!
      this.lampBulbMat.emissive.set('#ffaa33');
      this.lampBulbMat.emissiveIntensity = 3.8;
      this.studLensMat.emissiveIntensity = 3.2;
      this.guideRedMat.emissiveIntensity = 2.4;
      this.guideWhiteMat.emissiveIntensity = 2.2;
    }
  }

  public getFogHex(): number {
    return this.tod === 'golden' ? 0xd99362 : 0x091326;
  }

  public getFogColor(): THREE.Color {
    return new THREE.Color(this.getFogHex());
  }

  public update(totalDistanceM: number, elapsedSec: number): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i].position.x = recycleChunkX(i, totalDistanceM);
    }
    // Gentle rolling Southern Ocean swell & shimmer scroll
    this.oceanMesh.position.y = -2.6 + Math.sin(elapsedSec * 1.4) * 0.08;
    const waveDriftU = (totalDistanceM * 0.008 + elapsedSec * 0.018) % 1;
    const waveDriftV = (elapsedSec * 0.024) % 1;
    this.oceanAlbedoTex.offset.set(waveDriftU, waveDriftV);
    this.oceanBumpTex.offset.set(waveDriftU, waveDriftV);
  }
}
