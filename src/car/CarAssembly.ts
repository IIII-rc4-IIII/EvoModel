import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SubsystemLayer } from '../types.ts';
import {
  upgradeModelMaterials,
  type ManagedMaterialRegistry,
} from '../materials/carMaterials.ts';

export interface AnimatedPartEntry {
  node: THREE.Object3D;
  layer: SubsystemLayer;
  groupKey: string;
  basePosition: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  waveIndex: number;
}

export interface SuspensionCornerLink {
  node: THREE.Object3D;
  isRight: boolean;
}

export interface WheelRig {
  flSteer: THREE.Group;
  frSteer: THREE.Group;
  flSpin: THREE.Group;
  frSpin: THREE.Group;
  rlSpin: THREE.Group;
  rrSpin: THREE.Group;
  frontStruts: SuspensionCornerLink[];
  rearShocks: SuspensionCornerLink[];
  pulleys: THREE.Object3D[];
}

export interface WheelPartEntries {
  fl: AnimatedPartEntry;
  fr: AnimatedPartEntry;
  rl: AnimatedPartEntry;
  rr: AnimatedPartEntry;
}

export interface CarModelRig {
  root: THREE.Group;
  entries: AnimatedPartEntry[];
  wheelEntries: WheelPartEntries;
  wheels: WheelRig;
}

const REALISTIC_PACKS = [
  'models/lancer_body.glb',
  'models/lancer_wheels.glb',
  'models/lancer_engine.glb',
  'models/lancer_suspension.glb',
  'models/lancer_interior.glb',
];

const BRICK_PACK = 'models/lancer_bricks.glb';

export const TIRE_RADIUS_M = 0.326;
const AXLE_FRONT_X = 1.335;
const AXLE_REAR_X = -1.300;
const TRACK_HALF_Z = 0.765;

/**
 * Classifies a Sculta glTF hierarchy path into our 6 interactive subsystem layers,
 * assigns curated engineering Exploded View vectors, and sets Brick Build wave order.
 */
function classifyGroup(path: string): {
  layer: SubsystemLayer;
  explode: [number, number, number];
  wave: number;
} {
  const p = path.toLowerCase();

  if (p.includes('spoiler_wing') || p.includes('wing_brake')) {
    return { layer: 'exterior', explode: [-0.40, 0.84, 0], wave: 6 };
  }
  if (p.includes('hood')) {
    return { layer: 'exterior', explode: [0.10, 0.62, 0], wave: 5 };
  }
  if (
    p.includes('front_bumper') ||
    p.includes('grille') ||
    p.includes('emblem_front') ||
    p.includes('fog_') ||
    p.includes('headlight') ||
    p.includes('plate_front')
  ) {
    return { layer: 'exterior', explode: [0.62, 0.05, 0], wave: 4 };
  }
  if (
    p.includes('rear_bumper') ||
    p.includes('rear_diffuser') ||
    p.includes('rear_reflectors') ||
    p.includes('plate_rear')
  ) {
    return { layer: 'exterior', explode: [-0.58, 0.03, 0], wave: 4 };
  }
  if (p.includes('trunk') || p.includes('emblem_rear') || p.includes('taillight')) {
    return { layer: 'exterior', explode: [-0.34, 0.44, 0], wave: 5 };
  }
  if (p.includes('side_skirts')) {
    return { layer: 'exterior', explode: [0, -0.08, 0], wave: 3 };
  }
  if (p.includes('glass') || p.includes('windshield') || p.includes('side_windows') || p.includes('rear_glass')) {
    return { layer: 'exterior', explode: [0, 0.82, 0], wave: 5 };
  }
  if (
    p.includes('body') ||
    p.includes('trim') ||
    p.includes('lights') ||
    p.includes('mirrors') ||
    p.includes('door_handles') ||
    p.includes('antenna') ||
    p.includes('wipers')
  ) {
    return { layer: 'exterior', explode: [0, 0.64, 0], wave: 4 };
  }

  // Wheels & Brakes (pull laterally outward along Z; +Z = right, -Z = left in glTF!)
  if (p.includes('wheels/fl') || p.includes('wheel_fl')) {
    return { layer: 'brakes', explode: [0.06, 0, -0.54], wave: 2 };
  }
  if (p.includes('wheels/fr') || p.includes('wheel_fr')) {
    return { layer: 'brakes', explode: [0.06, 0, 0.54], wave: 2 };
  }
  if (p.includes('wheels/rl') || p.includes('wheel_rl')) {
    return { layer: 'brakes', explode: [-0.06, 0, -0.54], wave: 2 };
  }
  if (p.includes('wheels/rr') || p.includes('wheel_rr')) {
    return { layer: 'brakes', explode: [-0.06, 0, 0.54], wave: 2 };
  }
  if (p.includes('rotor_fl') || p.includes('caliper_fl')) {
    return { layer: 'brakes', explode: [0.04, 0, -0.26], wave: 1 };
  }
  if (p.includes('rotor_fr') || p.includes('caliper_fr')) {
    return { layer: 'brakes', explode: [0.04, 0, 0.26], wave: 1 };
  }
  if (p.includes('rotor_rl') || p.includes('caliper_rl')) {
    return { layer: 'brakes', explode: [-0.04, 0, -0.26], wave: 1 };
  }
  if (p.includes('rotor_rr') || p.includes('caliper_rr')) {
    return { layer: 'brakes', explode: [-0.04, 0, 0.26], wave: 1 };
  }
  if (p.includes('steering_rack') || p.includes('brakes')) {
    return { layer: 'brakes', explode: [0.14, -0.10, 0], wave: 1 };
  }

  // 4B11 Engine & Transaxle
  if (p.includes('radiator')) {
    return { layer: 'engine', explode: [0.34, 0.14, 0], wave: 2 };
  }
  if (p.includes('valve_cover') || p.includes('intake') || p.includes('battery')) {
    return { layer: 'engine', explode: [0.18, 0.36, 0], wave: 3 };
  }
  if (p.includes('engine') || p.includes('transaxle') || p.includes('axles') || p.includes('pulley')) {
    return { layer: 'engine', explode: [0.18, 0.20, 0], wave: 2 };
  }

  // Suspension
  if (p.includes('front_fl')) {
    return { layer: 'suspension', explode: [0.12, -0.04, -0.16], wave: 1 };
  }
  if (p.includes('front_fr')) {
    return { layer: 'suspension', explode: [0.12, -0.04, 0.16], wave: 1 };
  }
  if (p.includes('rear_rl')) {
    return { layer: 'suspension', explode: [-0.12, -0.04, -0.16], wave: 1 };
  }
  if (p.includes('rear_rr')) {
    return { layer: 'suspension', explode: [-0.12, -0.04, 0.16], wave: 1 };
  }
  if (p.includes('suspension')) {
    return { layer: 'suspension', explode: [0, -0.12, 0], wave: 1 };
  }

  // Exhaust & Fuel Tank
  if (p.includes('exhaust') || p.includes('fuel_tank')) {
    return { layer: 'exhaust', explode: [-0.08, -0.26, 0], wave: 1 };
  }

  // Chassis & RHD Interior
  if (p.includes('interior') || p.includes('seats') || p.includes('dashboard') || p.includes('steering')) {
    return { layer: 'interior', explode: [0, 0.24, 0], wave: 3 };
  }
  return { layer: 'interior', explode: [0, -0.16, 0], wave: 0 };
}

/**
 * Adds crisp UV-mapped Australian slimline license plate decals flush on front & rear plate mounts
 * so typing custom plate text renders sharp, un-stretched lettering on both Realistic and Brick Build cars.
 */
function attachDynamicPlates(
  root: THREE.Group,
  plateMat: THREE.MeshStandardMaterial,
  isBrick: boolean,
): { frontPlate: THREE.Mesh; rearPlate: THREE.Mesh } {
  const plateW = isBrick ? 0.376 : 0.366;
  const plateH = isBrick ? 0.100 : 0.096;
  const geom = new THREE.PlaneGeometry(plateW, plateH);

  // Front plate faces +X (front of car in glTF); PlaneGeometry default faces +Z -> rotate Y by +PI/2
  const frontPlate = new THREE.Mesh(geom, plateMat);
  frontPlate.name = 'trim/plate_front_decal';
  frontPlate.position.set(isBrick ? 2.261 : 2.265, 0.395, 0);
  frontPlate.rotation.y = Math.PI / 2;

  // Rear plate faces -X (back of car in glTF) -> rotate Y by -PI/2
  const rearPlate = new THREE.Mesh(geom, plateMat);
  rearPlate.name = 'trim/plate_rear_decal';
  rearPlate.position.set(isBrick ? -2.268 : -2.263, isBrick ? 0.460 : 0.455, 0);
  rearPlate.rotation.y = -Math.PI / 2;

  root.add(frontPlate, rearPlate);
  return { frontPlate, rearPlate };
}

function buildRigFromLoadedScenes(
  scenes: THREE.Object3D[],
  registry: ManagedMaterialRegistry,
  isBrick: boolean,
): CarModelRig {
  const root = new THREE.Group();
  root.name = isBrick ? 'LancerBrickRoot' : 'LancerRealisticRoot';

  const entries: AnimatedPartEntry[] = [];

  // Dedicated wheel steer + hub spin containers at exact glTF axle coordinates!
  const flSteer = new THREE.Group();
  flSteer.position.set(AXLE_FRONT_X, TIRE_RADIUS_M, -TRACK_HALF_Z);
  const flSpin = new THREE.Group();
  flSteer.add(flSpin);

  const frSteer = new THREE.Group();
  frSteer.position.set(AXLE_FRONT_X, TIRE_RADIUS_M, TRACK_HALF_Z);
  const frSpin = new THREE.Group();
  frSteer.add(frSpin);

  const rlSpin = new THREE.Group();
  rlSpin.position.set(AXLE_REAR_X, TIRE_RADIUS_M, -TRACK_HALF_Z);

  const rrSpin = new THREE.Group();
  rrSpin.position.set(AXLE_REAR_X, TIRE_RADIUS_M, TRACK_HALF_Z);

  root.add(flSteer, frSteer, rlSpin, rrSpin);

  const frontStruts: SuspensionCornerLink[] = [];
  const rearShocks: SuspensionCornerLink[] = [];
  const pulleys: THREE.Object3D[] = [];

  // Share upgraded PBR material instances across all GLB packs in the rig
  const sharedMaterialCache = new Map<string, THREE.Material>();
  for (const sc of scenes) {
    upgradeModelMaterials(sc, registry, isBrick, sharedMaterialCache);
    root.add(sc);
  }

  // Ensure world matrices reflect initial glTF layout before reparenting wheel & rotor pivots
  root.updateMatrixWorld(true);

  // Collect leaf group containers (level-2 Sculta groups like `body/hood`, `wheels/fl`, `engine/pulley_crank`)
  const toReparentWheels: Array<{ node: THREE.Object3D; target: THREE.Group }> = [];

  for (const sc of scenes) {
    for (const topNode of sc.children) {
      const topName = topNode.name || 'part';
      if (topNode.children.length === 0) {
        const meta = classifyGroup(topName);
        entries.push({
          node: topNode,
          layer: meta.layer,
          groupKey: topName,
          basePosition: topNode.position.clone(),
          explodeOffset: new THREE.Vector3(...meta.explode),
          waveIndex: meta.wave,
        });
        continue;
      }

      for (const subNode of topNode.children) {
        const fullKey = `${topName}/${subNode.name}`;
        const lower = fullKey.toLowerCase();

        // Reparent spinning wheel & rotor assemblies into exact hub-centered spin/steer containers!
        if (lower.includes('wheels/fl') || lower.includes('brakes/rotor_fl')) {
          toReparentWheels.push({ node: subNode, target: flSpin });
          continue;
        }
        if (lower.includes('wheels/fr') || lower.includes('brakes/rotor_fr')) {
          toReparentWheels.push({ node: subNode, target: frSpin });
          continue;
        }
        if (lower.includes('wheels/rl') || lower.includes('brakes/rotor_rl')) {
          toReparentWheels.push({ node: subNode, target: rlSpin });
          continue;
        }
        if (lower.includes('wheels/rr') || lower.includes('brakes/rotor_rr')) {
          toReparentWheels.push({ node: subNode, target: rrSpin });
          continue;
        }

        // Front brake calipers turn with front steering knuckle (don't spin!)
        if (lower.includes('brakes/caliper_fl')) {
          toReparentWheels.push({ node: subNode, target: flSteer });
          continue;
        }
        if (lower.includes('brakes/caliper_fr')) {
          toReparentWheels.push({ node: subNode, target: frSteer });
          continue;
        }

        if (lower.includes('suspension/front_fl') || lower.includes('suspension/front_fr')) {
          frontStruts.push({ node: subNode, isRight: lower.includes('front_fr') });
        } else if (lower.includes('suspension/rear_rl') || lower.includes('suspension/rear_rr')) {
          rearShocks.push({ node: subNode, isRight: lower.includes('rear_rr') });
        }

        if (lower.includes('pulley_')) {
          // The actual pivoted mesh is the child inside `engine/pulley_*`
          for (const ch of subNode.children) {
            pulleys.push(ch);
          }
        }

        const meta = classifyGroup(fullKey);
        entries.push({
          node: subNode,
          layer: meta.layer,
          groupKey: fullKey,
          basePosition: subNode.position.clone(),
          explodeOffset: new THREE.Vector3(...meta.explode),
          waveIndex: meta.wave,
        });
      }
    }
  }

  for (const item of toReparentWheels) {
    item.target.attach(item.node);
  }

  // Register the 4 wheel assemblies for Exploded View + Subsystem Layer toggles + Brick Build wave animation
  const flEntry: AnimatedPartEntry = {
    node: flSteer,
    layer: 'brakes',
    groupKey: 'wheels/fl',
    basePosition: flSteer.position.clone(),
    explodeOffset: new THREE.Vector3(0.06, 0, -0.52),
    waveIndex: 2,
  };
  const frEntry: AnimatedPartEntry = {
    node: frSteer,
    layer: 'brakes',
    groupKey: 'wheels/fr',
    basePosition: frSteer.position.clone(),
    explodeOffset: new THREE.Vector3(0.06, 0, 0.52),
    waveIndex: 2,
  };
  const rlEntry: AnimatedPartEntry = {
    node: rlSpin,
    layer: 'brakes',
    groupKey: 'wheels/rl',
    basePosition: rlSpin.position.clone(),
    explodeOffset: new THREE.Vector3(-0.06, 0, -0.52),
    waveIndex: 2,
  };
  const rrEntry: AnimatedPartEntry = {
    node: rrSpin,
    layer: 'brakes',
    groupKey: 'wheels/rr',
    basePosition: rrSpin.position.clone(),
    explodeOffset: new THREE.Vector3(-0.06, 0, 0.52),
    waveIndex: 2,
  };
  entries.push(flEntry, frEntry, rlEntry, rrEntry);

  // Attach dynamic crisp front & rear license plate decals so they explode cleanly with front/rear bumpers!
  const { frontPlate, rearPlate } = attachDynamicPlates(root, registry.plateMaterial, isBrick);
  entries.push(
    {
      node: frontPlate,
      layer: 'exterior',
      groupKey: 'trim/plate_front',
      basePosition: frontPlate.position.clone(),
      explodeOffset: new THREE.Vector3(0.62, 0.05, 0),
      waveIndex: 4,
    },
    {
      node: rearPlate,
      layer: 'exterior',
      groupKey: 'trim/plate_rear',
      basePosition: rearPlate.position.clone(),
      explodeOffset: new THREE.Vector3(-0.58, 0.03, 0),
      waveIndex: 4,
    },
  );

  return {
    root,
    entries,
    wheelEntries: {
      fl: flEntry,
      fr: frEntry,
      rl: rlEntry,
      rr: rrEntry,
    },
    wheels: {
      flSteer,
      frSteer,
      flSpin,
      frSpin,
      rlSpin,
      rrSpin,
      frontStruts,
      rearShocks,
      pulleys,
    },
  };
}

const REALISTIC_LABELS = [
  'Loading sculpted CJ Activ/VR bodywork…',
  'Loading 16" 5-spoke alloys & vented brakes…',
  'Loading 4B11 2.0L MIVEC engine & transaxle…',
  'Loading MacPherson & multi-link suspension…',
  'Loading Right-Hand Drive cabin interior…',
];

export async function loadRealisticLancerRig(
  registry: ManagedMaterialRegistry,
  onProgress?: (fraction: number, label: string) => void,
): Promise<CarModelRig> {
  const loader = new GLTFLoader();
  const total = REALISTIC_PACKS.length;
  let completed = 0;

  const scenes = await Promise.all(
    REALISTIC_PACKS.map(async (url, idx) => {
      const gltf = await loader.loadAsync(url);
      completed += 1;
      onProgress?.(completed / total, REALISTIC_LABELS[idx]);
      return gltf.scene;
    }),
  );

  return buildRigFromLoadedScenes(scenes, registry, false);
}

export async function loadBrickLancerRig(
  registry: ManagedMaterialRegistry,
  onProgress?: (fraction: number, label: string) => void,
): Promise<CarModelRig> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(BRICK_PACK);
  onProgress?.(1, 'Loading Brick Build edition…');
  const brick = buildRigFromLoadedScenes([gltf.scene], registry, true);
  brick.root.visible = false;
  return brick;
}

export async function loadBothLancerRigs(
  registry: ManagedMaterialRegistry,
  onProgress?: (fraction: number, label: string) => void,
): Promise<{ realistic: CarModelRig; brick: CarModelRig }> {
  const total = REALISTIC_PACKS.length + 1;
  let completed = 0;
  const loader = new GLTFLoader();

  const loadOne = async (url: string, label: string): Promise<THREE.Object3D> => {
    const gltf = await loader.loadAsync(url);
    completed += 1;
    onProgress?.(completed / total, label);
    return gltf.scene;
  };

  const [realisticScenes, brickScene] = await Promise.all([
    Promise.all(REALISTIC_PACKS.map((url, idx) => loadOne(url, REALISTIC_LABELS[idx]))),
    loadOne(BRICK_PACK, 'Loading Brick Build edition…'),
  ]);

  const realistic = buildRigFromLoadedScenes(realisticScenes, registry, false);
  const brick = buildRigFromLoadedScenes([brickScene], registry, true);
  brick.root.visible = false;

  return { realistic, brick };
}
