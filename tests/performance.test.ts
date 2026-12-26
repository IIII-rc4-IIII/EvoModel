import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createManagedMaterialRegistry,
  upgradeModelMaterials,
} from '../src/materials/carMaterials.ts';
import { StaticGeometryBatcher } from '../src/environments/geometryBatch.ts';
import { sharedCalderTrack } from '../src/race/calderParkTrackData.ts';
import { loadEnvironmentTexture } from '../src/materials/environmentTextures.ts';
import { BrickTransitionController } from '../src/modes/brickTransition.ts';
import type { CarModelRig } from '../src/car/CarAssembly.ts';

describe('Performance & Rendering Invariants', () => {
  it('never enables screen-space transmission on car materials and shares cached materials across GLBs', () => {
    const dummyPlate = new THREE.CanvasTexture(null as unknown as HTMLCanvasElement);
    const registry = createManagedMaterialRegistry(dummyPlate);
    const sharedCache = new Map<string, THREE.Material>();

    const packA = new THREE.Group();
    packA.name = 'engine';
    const coolant = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ name: 'coolant_bottle' }),
    );
    const alumA = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ name: 'machined_aluminum' }),
    );
    packA.add(coolant, alumA);

    const packB = new THREE.Group();
    packB.name = 'suspension';
    const alumB = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ name: 'machined_aluminum' }),
    );
    packB.add(alumB);

    upgradeModelMaterials(packA, registry, false, sharedCache);
    upgradeModelMaterials(packB, registry, false, sharedCache);

    const coolantMat = coolant.material as THREE.MeshPhysicalMaterial;
    expect(coolantMat.transmission ?? 0).toBe(0);
    expect(coolantMat.transparent).toBe(true);
    // Identical material names across separate GLBs share one GPU material instance
    expect(alumA.material).toBe(alumB.material);
  });

  it('batches static geometries by material and shadow flag into minimal draw calls', () => {
    const batcher = new StaticGeometryBatcher();
    const matA = new THREE.MeshStandardMaterial({ color: '#ffffff' });
    const matB = new THREE.MeshStandardMaterial({ color: '#ff0000' });
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);

    batcher.addTRS(box, matA, [0, 0, 0]);
    batcher.addTRS(cyl, matA, [2, 0, 0]);
    batcher.addTRS(box, matA, [4, 0, 0], [0, 0, 0], [1, 1, 1], true);
    batcher.addTRS(box, matB, [6, 0, 0]);

    const group = new THREE.Group();
    batcher.flushInto(group);

    // Expect 3 merged meshes: (matA, no-shadow), (matA, receiveShadow), (matB, no-shadow)
    expect(group.children).toHaveLength(3);
    const meshes = group.children as THREE.Mesh[];
    expect(meshes.filter((m) => m.material === matA)).toHaveLength(2);
    expect(meshes.filter((m) => m.receiveShadow)).toHaveLength(1);

    box.dispose();
    cyl.dispose();
  });

  it('matches full-scan nearest spline results when using O(1) segment hints including loop wrap and fallback', () => {
    const total = sharedCalderTrack.totalLengthM;
    const fractions = [0.0, 0.005, 0.27, 0.5, 0.78, 0.995];

    for (const frac of fractions) {
      const ref = sharedCalderTrack.sampleAtDistance(frac * total);
      const qx = ref.centerX + ref.rightX * 4.2;
      const qz = ref.centerZ + ref.rightZ * 4.2;

      const full = sharedCalderTrack.sampleNearest(qx, qz);
      const hinted = sharedCalderTrack.sampleNearest(qx, qz, full.segmentIndex);
      const farHinted = sharedCalderTrack.sampleNearest(
        qx,
        qz,
        ((full.segmentIndex ?? 0) + 120) % sharedCalderTrack.segments.length,
      );

      expect(hinted.sM).toBeCloseTo(full.sM, 5);
      expect(hinted.lateralOffsetM).toBeCloseTo(full.lateralOffsetM, 5);
      expect(hinted.surface).toBe(full.surface);

      // Even an intentionally stale/wrong hint must safely fall back to the exact global optimum
      expect(farHinted.sM).toBeCloseTo(full.sM, 5);
      expect(farHinted.lateralOffsetM).toBeCloseTo(full.lateralOffsetM, 5);
    }
  });

  it('deduplicates identical environment texture configurations', () => {
    const t1 = loadEnvironmentTexture('textures/eucalyptus_foliage.jpg', {
      repeatX: 2,
      repeatY: 2,
      anisotropy: 12,
      isColor: true,
    });
    const t2 = loadEnvironmentTexture('textures/eucalyptus_foliage.jpg', {
      repeatX: 2,
      repeatY: 2,
      anisotropy: 12,
      isColor: true,
    });
    expect(t1).toBe(t2);
    expect(t1.anisotropy).toBeLessThanOrEqual(8);
  });

  it('supports deferred Brick Build rig attachment when toggled before background load finishes', () => {
    const makeStubRig = (): CarModelRig => {
      const root = new THREE.Group();
      const flSteer = new THREE.Group();
      const frSteer = new THREE.Group();
      const flSpin = new THREE.Group();
      const frSpin = new THREE.Group();
      const rlSpin = new THREE.Group();
      const rrSpin = new THREE.Group();
      const mkEntry = (node: THREE.Object3D, key: string) => ({
        node,
        layer: 'brakes' as const,
        groupKey: key,
        basePosition: new THREE.Vector3(),
        explodeOffset: new THREE.Vector3(),
        waveIndex: 2,
      });
      const fl = mkEntry(flSteer, 'wheels/fl');
      const fr = mkEntry(frSteer, 'wheels/fr');
      const rl = mkEntry(rlSpin, 'wheels/rl');
      const rr = mkEntry(rrSpin, 'wheels/rr');
      return {
        root,
        entries: [fl, fr, rl, rr],
        wheelEntries: { fl, fr, rl, rr },
        wheels: {
          flSteer,
          frSteer,
          flSpin,
          frSpin,
          rlSpin,
          rrSpin,
          frontStruts: [],
          rearShocks: [],
          pulleys: [],
        },
      };
    };

    const real = makeStubRig();
    const brick = makeStubRig();
    brick.root.visible = false;

    const ctrl = new BrickTransitionController(real, null);
    expect(ctrl.activeRig).toBe(real);
    // Toggle Brick Build before brick GLB arrives — should not throw and should trigger wave upon attach
    expect(ctrl.toggle()).toBe(true);
    expect(ctrl.isAnimating).toBe(false);
    ctrl.attachBrickRig(brick);
    expect(ctrl.isAnimating).toBe(true);
    expect(ctrl.activeRig).toBe(brick);
  });

  it('resets top: auto on mobile race .driving-hud and avoids inline canvas sizing in StageManager', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/styles.css'), 'utf8');
    expect(css).toContain('body[data-mode="race"] .driving-hud {\n    top: auto;');

    const stageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/scene/StageManager.ts'), 'utf8');
    expect(stageSrc).toContain('this.renderer.setSize(this.viewportW, this.viewportH, false)');
    expect(stageSrc).toContain('this.renderer.setSize(w, h, false)');
  });
});
