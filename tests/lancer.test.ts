import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DrivingTelemetry } from '../src/types.ts';
import {
  MAX_LANE_OFFSET_M,
  MAX_SPEED_KMH,
  ROAD_CHUNK_COUNT,
  ROAD_CHUNK_LENGTH_M,
  computeGearAndRpm,
  computeRoadBumpOffsets,
  computeWheelSpinDelta,
  recycleChunkX,
  stepDrivingPhysics,
} from '../src/environments/drivingKinematics.ts';
import { computeExplodeFactor } from '../src/modes/xrayController.ts';
import { sanitizePlateText } from '../src/materials/plateTexture.ts';
import {
  CAR_PAINT_PRESETS,
  DEFAULT_CAR_PAINT_ID,
  DEFAULT_RACING_STRIPE_ID,
  RACING_STRIPE_PRESETS,
  applyCarPaintColor,
  applyRacingStripe,
  createManagedMaterialRegistry,
  getCarPaintPreset,
  getRacingStripePreset,
  upgradeModelMaterials,
} from '../src/materials/carMaterials.ts';
import { TIRE_RADIUS_M } from '../src/car/CarAssembly.ts';

describe('Driving Kinematics & Endless Road Chunk Recycling', () => {
  it('computes accurate angular wheel rotation from speed and tire radius', () => {
    // 36 km/h = 10 m/s -> in 1 s, wheel turns 10 / TIRE_RADIUS_M radians
    const delta = computeWheelSpinDelta(36, 1.0);
    expect(delta).toBeCloseTo(10 / TIRE_RADIUS_M, 5);
    expect(computeWheelSpinDelta(0, 1.0)).toBe(0);
  });

  it('recycles all road chunks seamlessly with zero gaps across >15 km', () => {
    const testDistances = [0, 21.5, 44, 352.7, 5000.12, 15284.9];
    for (const dist of testDistances) {
      const positions = Array.from({ length: ROAD_CHUNK_COUNT }, (_, i) =>
        recycleChunkX(i, dist),
      ).sort((a, b) => a - b);

      for (let i = 1; i < positions.length; i++) {
        expect(positions[i] - positions[i - 1]).toBeCloseTo(ROAD_CHUNK_LENGTH_M, 4);
      }
      expect(positions[0]).toBeGreaterThanOrEqual(-ROAD_CHUNK_LENGTH_M * 2 - 1e-4);
      expect(positions[positions.length - 1]).toBeLessThan(
        ROAD_CHUNK_LENGTH_M * (ROAD_CHUNK_COUNT - 2) + 1e-4,
      );
    }
  });

  it('clamps speed, steering, and lane offsets safely under acceleration, braking, and steering', () => {
    let state = {
      speedKmh: 90,
      cruiseTargetKmh: 90,
      gear: 4,
      rpm: 3100,
      steerAngleRad: 0,
      laneOffsetM: 0,
      isBraking: false,
      distanceM: 0,
    };

    // Accelerate continuously past max speed
    for (let i = 0; i < 60; i++) {
      state = stepDrivingPhysics(
        state,
        { accelerate: true, brake: false, steerLeft: true, steerRight: false },
        0.1,
      );
    }
    expect(state.speedKmh).toBeLessThanOrEqual(MAX_SPEED_KMH);
    expect(state.laneOffsetM).toBeGreaterThanOrEqual(-MAX_LANE_OFFSET_M);
    expect(state.distanceM).toBeGreaterThan(100);

    // Brake to full stop and verify brake light flag activates during braking
    const midBrake = stepDrivingPhysics(
      state,
      { accelerate: false, brake: true, steerLeft: false, steerRight: false },
      0.1,
    );
    expect(midBrake.isBraking).toBe(true);
    expect(midBrake.speedKmh).toBeLessThan(state.speedKmh);

    for (let i = 0; i < 40; i++) {
      state = stepDrivingPhysics(
        state,
        { accelerate: false, brake: true, steerLeft: false, steerRight: false },
        0.1,
      );
    }
    expect(state.speedKmh).toBe(0);
    expect(state.isBraking).toBe(false);
  });

  it('produces realistic 5-speed gear and RPM progression + road suspension bumps', () => {
    expect(computeGearAndRpm(0)).toEqual({ gear: 1, rpm: 850 });
    expect(computeGearAndRpm(110).gear).toBe(4);
    expect(computeGearAndRpm(160).gear).toBe(5);
    expect(computeRoadBumpOffsets(10, 0)).toEqual({ fl: 0, fr: 0, rl: 0, rr: 0 });
    const movingBumps = computeRoadBumpOffsets(12.3, 95);
    expect(Math.abs(movingBumps.fl)).toBeLessThan(0.02);
  });

  it('applies progressive steering, lateral inertia, subtle lane yaw, and outward body roll on Drive Road', () => {
    let state: DrivingTelemetry = {
      speedKmh: 100,
      cruiseTargetKmh: 100,
      gear: 4,
      rpm: 3200,
      steerAngleRad: 0,
      laneOffsetM: 0,
      isBraking: false,
      distanceM: 0,
    };

    // Short 100 ms left tap produces gentle initial lane movement without snapping
    for (let i = 0; i < 5; i++) {
      state = stepDrivingPhysics(
        state,
        { accelerate: false, brake: false, steerLeft: true, steerRight: false },
        0.02,
      );
    }
    expect(state.steerAngleRad).toBeGreaterThan(0);
    expect(state.steerAngleRad).toBeLessThan(0.05);
    expect(Math.abs(state.laneOffsetM)).toBeLessThan(0.15);

    // Holding left steer builds outward body roll (+bodyRollRad leans onto right springs) and subtle +yaw left
    for (let i = 0; i < 20; i++) {
      state = stepDrivingPhysics(
        state,
        { accelerate: false, brake: false, steerLeft: true, steerRight: false },
        0.02,
      );
    }
    expect(state.laneOffsetM).toBeLessThan(-0.2);
    expect(state.bodyRollRad ?? 0).toBeGreaterThan(0.01);
    expect(state.laneYawRad ?? 0).toBeGreaterThan(0.005);

    // Releasing left steer retains smooth lateral inertia before settling
    const latVelAtRelease = state.lateralVelMps ?? 0;
    state = stepDrivingPhysics(
      state,
      { accelerate: false, brake: false, steerLeft: false, steerRight: false },
      0.02,
    );
    expect(Math.abs(state.lateralVelMps ?? 0)).toBeGreaterThan(Math.abs(latVelAtRelease) * 0.7);
  });
});

describe('Exploded View & License Plate Formatting', () => {
  it('smoothly eases and clamps exploded-view factors within [0, 1]', () => {
    expect(computeExplodeFactor(-0.5)).toBe(0);
    expect(computeExplodeFactor(0)).toBe(0);
    expect(computeExplodeFactor(0.5)).toBeCloseTo(0.5, 5);
    expect(computeExplodeFactor(1)).toBe(1);
    expect(computeExplodeFactor(2.4)).toBe(1);
  });

  it('sanitizes custom plate strings and defaults to LANCER when empty', () => {
    expect(sanitizePlateText('lancer')).toBe('LANCER');
    expect(sanitizePlateText('  cj-2013!!  ')).toBe('CJ-2013');
    expect(sanitizePlateText('abcdefghijkl')).toBe('ABCDEFGH');
    expect(sanitizePlateText('   !!!   ')).toBe('LANCER');
  });
});

describe('Showroom Rainbow Car Paint Presets & Cross-Mode Material Sync', () => {
  it('defines all 7 rainbow presets in ROYGBIV order with Lightning Blue D06 as default', () => {
    expect(CAR_PAINT_PRESETS.map((p) => p.id)).toEqual([
      'red',
      'orange',
      'yellow',
      'green',
      'blue',
      'indigo',
      'violet',
    ]);
    expect(DEFAULT_CAR_PAINT_ID).toBe('blue');
    expect(getCarPaintPreset(DEFAULT_CAR_PAINT_ID).name).toBe('Lightning Blue D06');
    const uniqueSwatches = new Set(CAR_PAINT_PRESETS.map((p) => p.swatchHex.toLowerCase()));
    expect(uniqueSwatches.size).toBe(CAR_PAINT_PRESETS.length);
  });

  it('recolours both Realistic bodywork and Brick Build panels while leaving non-paint materials untouched', () => {
    const dummyPlate = new THREE.CanvasTexture(null as unknown as HTMLCanvasElement);
    const registry = createManagedMaterialRegistry(dummyPlate);

    const realisticGroup = new THREE.Group();
    realisticGroup.name = 'body';
    const hoodMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'paint_blue' }),
    );
    const chromeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'chrome' }),
    );
    const damperGroup = new THREE.Group();
    damperGroup.name = 'suspension';
    const damperMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'damper_blue', color: new THREE.Color('#1c5ec4') }),
    );
    damperGroup.add(damperMesh);
    realisticGroup.add(hoodMesh, chromeMesh, damperGroup);

    const brickGroup = new THREE.Group();
    brickGroup.name = 'body';
    const brickPart = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'brick_blue' }),
    );
    const brickTire = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ name: 'tire_rubber' }),
    );
    brickGroup.add(brickPart, brickTire);

    upgradeModelMaterials(realisticGroup, registry, false);
    upgradeModelMaterials(brickGroup, registry, true);

    expect(registry.paintMaterials.length).toBe(1);
    expect(registry.brickPaintMaterials.length).toBe(1);

    const initialChromeHex = (chromeMesh.material as THREE.MeshPhysicalMaterial).color.getHex();
    const initialDamperHex = (damperMesh.material as THREE.MeshPhysicalMaterial).color.getHex();
    const initialTireHex = (brickTire.material as THREE.MeshStandardMaterial).color.getHex();

    for (const preset of CAR_PAINT_PRESETS) {
      const applied = applyCarPaintColor(registry, preset.id);
      expect(applied.id).toBe(preset.id);

      const realMat = hoodMesh.material as THREE.MeshPhysicalMaterial;
      const brickMat = brickPart.material as THREE.MeshPhysicalMaterial;

      expect(realMat.color.getHex()).toBe(new THREE.Color(preset.metallicHex).getHex());
      expect(realMat.sheenColor.getHex()).toBe(new THREE.Color(preset.sheenHex).getHex());
      expect(realMat.metalness).toBeCloseTo(preset.metalness, 5);
      expect(brickMat.color.getHex()).toBe(new THREE.Color(preset.brickHex).getHex());
    }

    // Non-paint materials stay unchanged
    expect((chromeMesh.material as THREE.MeshPhysicalMaterial).color.getHex()).toBe(initialChromeHex);
    expect((damperMesh.material as THREE.MeshPhysicalMaterial).color.getHex()).toBe(initialDamperHex);
    expect((brickTire.material as THREE.MeshStandardMaterial).color.getHex()).toBe(initialTireHex);
  });

  it('supports None, Single, Double, and GT Triple racing stripes with per-paint contrast and unique car-local stud coordinates', () => {
    expect(DEFAULT_RACING_STRIPE_ID).toBe('none');
    expect(RACING_STRIPE_PRESETS.map((p) => [p.id, p.shaderMode])).toEqual([
      ['none', 0],
      ['single', 1],
      ['double', 2],
      ['triple', 3],
    ]);
    expect(getRacingStripePreset('double').name).toBe('Double Stripes');

    const dummyPlate = new THREE.CanvasTexture(null as unknown as HTMLCanvasElement);
    const registry = createManagedMaterialRegistry(dummyPlate);

    // Default stripe mode is off (0) and default Blue uses crisp white stripes
    expect(registry.stripeModeUniform.value).toBe(0);
    expect(registry.stripeColorUniform.value.getHex()).toBe(new THREE.Color('#f4f7fc').getHex());

    // Switching stripes updates the shared uniform for both Realistic and Brick Build shaders
    for (const preset of RACING_STRIPE_PRESETS) {
      const applied = applyRacingStripe(registry, preset.id);
      expect(applied.id).toBe(preset.id);
      expect(registry.stripeModeUniform.value).toBe(preset.shaderMode);
    }

    // Switching paint updates stripe contrast colour (black stripes on Yellow, white on Red)
    applyCarPaintColor(registry, 'yellow');
    expect(registry.stripeColorUniform.value.getHex()).toBe(new THREE.Color('#161922').getHex());
    applyCarPaintColor(registry, 'red');
    expect(registry.stripeColorUniform.value.getHex()).toBe(new THREE.Color('#f4f7fc').getHex());

    // Shared brick stud geometry at two different Z offsets must clone & bake distinct aCarPos.z values
    const sharedStudGeom = new THREE.BoxGeometry(0.05, 0.02, 0.05);
    const brickBody = new THREE.Group();
    brickBody.name = 'body';
    const studCenter = new THREE.Mesh(
      sharedStudGeom,
      new THREE.MeshStandardMaterial({ name: 'brick_blue' }),
    );
    studCenter.position.set(0, 1.48, 0);
    const studOffset = new THREE.Mesh(
      sharedStudGeom,
      new THREE.MeshStandardMaterial({ name: 'brick_blue' }),
    );
    studOffset.position.set(0, 1.48, 0.35);
    brickBody.add(studCenter, studOffset);

    upgradeModelMaterials(brickBody, registry, true);

    expect(studCenter.geometry).not.toBe(studOffset.geometry);
    const centerAttr = studCenter.geometry.getAttribute('aCarPos');
    const offsetAttr = studOffset.geometry.getAttribute('aCarPos');
    expect(centerAttr).toBeDefined();
    expect(offsetAttr).toBeDefined();
    expect(studCenter.geometry.getAttribute('aCarNormal')).toBeDefined();

    // Verify average Z of each baked stud matches its car-local rest offset
    let centerAvgZ = 0;
    let offsetAvgZ = 0;
    for (let i = 0; i < centerAttr.count; i++) {
      centerAvgZ += centerAttr.getZ(i);
      offsetAvgZ += offsetAttr.getZ(i);
    }
    expect(centerAvgZ / centerAttr.count).toBeCloseTo(0, 4);
    expect(offsetAvgZ / offsetAttr.count).toBeCloseTo(0.35, 4);
  });
});

interface GltfNode {
  name?: string;
  children?: number[];
  translation?: [number, number, number];
  mesh?: number;
}

interface GltfJson {
  nodes: GltfNode[];
  meshes: Array<{ primitives: Array<{ attributes: { POSITION: number } }> }>;
  accessors: Array<{ min?: number[]; max?: number[] }>;
}

async function readGlbJson(relativePath: string): Promise<GltfJson> {
  const fsMod = (await import('node:' + 'fs')) as {
    readFileSync: (path: URL) => Uint8Array;
  };
  const bytes = fsMod.readFileSync(new URL(`../${relativePath}`, import.meta.url));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLen = view.getUint32(12, true);
  const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen));
  return JSON.parse(jsonText) as GltfJson;
}

describe('GLB Brake Caliper Steering Rig Integrity', () => {
  it.each([
    ['realistic', 'public/models/lancer_wheels.glb'],
    ['Brick Build', 'public/models/lancer_bricks.glb'],
  ])('keeps all four %s brake calipers in separate per-wheel groups near their hubs', async (_label, glbPath) => {
    const gltf = await readGlbJson(glbPath);
    const brakesNode = gltf.nodes.find((n) => n.name === 'brakes');
    expect(brakesNode).toBeDefined();

    const expectedCorners: Array<{ group: string; x: number; z: number }> = [
      { group: 'caliper_fl', x: 1.335, z: -0.68 },
      { group: 'caliper_fr', x: 1.335, z: 0.68 },
      { group: 'caliper_rl', x: -1.3, z: -0.68 },
      { group: 'caliper_rr', x: -1.3, z: 0.68 },
    ];

    const childNodes = (brakesNode?.children ?? []).map((idx) => gltf.nodes[idx]);
    for (const corner of expectedCorners) {
      const groupNode = childNodes.find((n) => n.name === corner.group);
      expect(groupNode, `missing brakes/${corner.group} in ${glbPath}`).toBeDefined();
      const meshNodeIdx = groupNode?.children?.[0];
      expect(meshNodeIdx).toBeDefined();
      const meshNode = gltf.nodes[meshNodeIdx!];
      const [tx, ty, tz] = meshNode.translation ?? [0, 0, 0];
      expect(Math.abs(tx - corner.x)).toBeLessThan(0.15);
      expect(Math.abs(ty - 0.326)).toBeLessThan(0.1);
      expect(Math.abs(tz - corner.z)).toBeLessThan(0.1);

      const posAccessorIdx = gltf.meshes[meshNode.mesh!].primitives[0].attributes.POSITION;
      const accessor = gltf.accessors[posAccessorIdx];
      const maxSpanX = (accessor.max?.[0] ?? 0) - (accessor.min?.[0] ?? 0);
      const maxSpanZ = (accessor.max?.[2] ?? 0) - (accessor.min?.[2] ?? 0);
      expect(maxSpanX).toBeLessThan(0.4);
      expect(maxSpanZ).toBeLessThan(0.4);
    }
  });
});
