import * as THREE from 'three';
import type { CarModelRig } from '../car/CarAssembly.ts';
import {
  applyXRayOpacityToMaterials,
  type ManagedMaterialRegistry,
} from '../materials/carMaterials.ts';
import { ALL_SUBSYSTEM_LAYERS, type SubsystemLayer } from '../types.ts';

/**
 * Pure interpolation helper for smooth exploded-view ease-in-out curve.
 */
export function computeExplodeFactor(rawAmount: number): number {
  const t = Math.max(0, Math.min(1, rawAmount));
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export class XRayAndExplodeController {
  private readonly rigs: CarModelRig[];
  private readonly registry: ManagedMaterialRegistry;
  private readonly layerVisibility: Record<SubsystemLayer, boolean>;

  private xrayTarget = 0;
  private xrayCurrent = 0;
  private explodeTarget = 0;
  private explodeCurrent = 0;
  private lastAppliedExplode = -1;
  private hadWheelBumps = false;
  private forceEntrySync = true;

  constructor(rigs: CarModelRig[], registry: ManagedMaterialRegistry) {
    this.rigs = rigs;
    this.registry = registry;
    this.layerVisibility = {
      exterior: true,
      engine: true,
      suspension: true,
      brakes: true,
      exhaust: true,
      interior: true,
    };
  }

  public get xrayAmount(): number {
    return this.xrayTarget;
  }

  public get explodeAmount(): number {
    return this.explodeTarget;
  }

  public get isExplodeAnimating(): boolean {
    return Math.abs(this.explodeCurrent - this.explodeTarget) > 0.0005;
  }

  public markDirty(): void {
    this.forceEntrySync = true;
  }

  public addRig(rig: CarModelRig): void {
    if (this.rigs.includes(rig)) return;
    this.rigs.push(rig);
    for (const entry of rig.entries) {
      entry.node.visible = this.layerVisibility[entry.layer];
    }
    applyXRayOpacityToMaterials(this.registry, this.xrayCurrent);
    this.forceEntrySync = true;
  }

  public setXRay(amount: number): void {
    this.xrayTarget = THREE.MathUtils.clamp(amount, 0, 1);
  }

  public setExplode(amount: number): void {
    this.explodeTarget = THREE.MathUtils.clamp(amount, 0, 1);
  }

  public setLayerVisible(layer: SubsystemLayer, visible: boolean): void {
    this.layerVisibility[layer] = visible;
    this.syncLayerVisibility();
  }

  public isLayerVisible(layer: SubsystemLayer): boolean {
    return this.layerVisibility[layer];
  }

  public resetLayers(): void {
    for (const layer of ALL_SUBSYSTEM_LAYERS) {
      this.layerVisibility[layer] = true;
    }
    this.syncLayerVisibility();
  }

  private syncLayerVisibility(): void {
    for (const rig of this.rigs) {
      for (const entry of rig.entries) {
        entry.node.visible = this.layerVisibility[entry.layer];
      }
    }
  }

  /**
   * Advances smooth X-Ray transparency & Exploded View positions each frame.
   * Accepts an optional extra vertical offset per wheel corner (for road bump bounce).
   */
  public update(
    dt: number,
    wheelBumpY?: { fl: number; fr: number; rl: number; rr: number },
    brickTransitionActive = false,
  ): void {
    const blend = 1 - Math.exp(-dt * 9);
    if (Math.abs(this.xrayCurrent - this.xrayTarget) > 0.0005) {
      this.xrayCurrent = THREE.MathUtils.lerp(this.xrayCurrent, this.xrayTarget, blend);
      applyXRayOpacityToMaterials(this.registry, this.xrayCurrent);
    } else if (this.xrayCurrent !== this.xrayTarget) {
      this.xrayCurrent = this.xrayTarget;
      applyXRayOpacityToMaterials(this.registry, this.xrayCurrent);
    }

    if (Math.abs(this.explodeCurrent - this.explodeTarget) > 0.0005) {
      this.explodeCurrent = THREE.MathUtils.lerp(this.explodeCurrent, this.explodeTarget, blend);
    } else {
      this.explodeCurrent = this.explodeTarget;
    }

    const ef = computeExplodeFactor(this.explodeCurrent);
    const explodeChanged = ef !== this.lastAppliedExplode;
    const needsFullPass = explodeChanged || brickTransitionActive || this.forceEntrySync;

    if (needsFullPass) {
      this.lastAppliedExplode = ef;
      this.forceEntrySync = false;

      for (const rig of this.rigs) {
        for (const entry of rig.entries) {
          const extraY =
            entry.node.userData.transitionOffsetY !== undefined
              ? (entry.node.userData.transitionOffsetY as number)
              : 0;
          entry.node.position.set(
            entry.basePosition.x + entry.explodeOffset.x * ef,
            entry.basePosition.y + entry.explodeOffset.y * ef + extraY,
            entry.basePosition.z + entry.explodeOffset.z * ef,
          );
        }
      }
    }

    // Apply road bump Y offsets directly to the 4 wheel assemblies (O(4) instead of scanning all parts)
    if (wheelBumpY) {
      this.hadWheelBumps = true;
      for (const rig of this.rigs) {
        if (!rig.root.visible && !brickTransitionActive) continue;
        const w = rig.wheelEntries;
        const applyWheel = (entry: typeof w.fl, bump: number) => {
          const extraY =
            entry.node.userData.transitionOffsetY !== undefined
              ? (entry.node.userData.transitionOffsetY as number)
              : 0;
          entry.node.position.y = entry.basePosition.y + entry.explodeOffset.y * ef + extraY + bump;
        };
        applyWheel(w.fl, wheelBumpY.fl);
        applyWheel(w.fr, wheelBumpY.fr);
        applyWheel(w.rl, wheelBumpY.rl);
        applyWheel(w.rr, wheelBumpY.rr);
      }
    } else if (this.hadWheelBumps) {
      this.hadWheelBumps = false;
      for (const rig of this.rigs) {
        const w = rig.wheelEntries;
        for (const entry of [w.fl, w.fr, w.rl, w.rr]) {
          const extraY =
            entry.node.userData.transitionOffsetY !== undefined
              ? (entry.node.userData.transitionOffsetY as number)
              : 0;
          entry.node.position.y = entry.basePosition.y + entry.explodeOffset.y * ef + extraY;
        }
      }
    }
  }
}
