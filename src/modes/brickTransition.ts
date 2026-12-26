import * as THREE from 'three';
import type { CarModelRig } from '../car/CarAssembly.ts';

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const clamped = Math.max(0, Math.min(1, t));
  return 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
}

/**
 * Choreographs a snappy ~0.78 s wave brick-build / swap transition between the
 * Realistic CAD Lancer and the Brick Build Edition Lancer.
 */
export class BrickTransitionController {
  private readonly realistic: CarModelRig;
  private brick: CarModelRig | null;

  private brickMode = false;
  private animating = false;
  private elapsed = 0;
  private readonly duration = 0.56;
  private readonly swapPoint = 0.18;

  constructor(realistic: CarModelRig, brick: CarModelRig | null = null) {
    this.realistic = realistic;
    this.brick = brick;
  }

  public get isBrickMode(): boolean {
    return this.brickMode;
  }

  public get isAnimating(): boolean {
    return this.animating;
  }

  public get activeRig(): CarModelRig {
    return this.brickMode && this.brick ? this.brick : this.realistic;
  }

  public attachBrickRig(brick: CarModelRig): void {
    this.brick = brick;
    if (this.brickMode) {
      // User already toggled Brick Build while the GLB was streaming in background — start transition now!
      this.startTransitionTo(true);
    }
  }

  public toggle(): boolean {
    this.setBrickMode(!this.brickMode);
    return this.brickMode;
  }

  public setBrickMode(nextBrick: boolean): void {
    if (nextBrick === this.brickMode && !this.animating) return;
    this.brickMode = nextBrick;
    if (!this.brick) {
      return;
    }
    this.startTransitionTo(nextBrick);
  }

  private startTransitionTo(nextBrick: boolean): void {
    if (!this.brick) return;
    this.animating = true;
    this.elapsed = 0;

    // Sync wheel steering & spin from outgoing rig so swapping mid-drive is seamless
    const outgoing = nextBrick ? this.realistic : this.brick;
    const incoming = nextBrick ? this.brick : this.realistic;
    incoming.wheels.flSteer.rotation.y = outgoing.wheels.flSteer.rotation.y;
    incoming.wheels.frSteer.rotation.y = outgoing.wheels.frSteer.rotation.y;
    incoming.wheels.flSpin.rotation.z = outgoing.wheels.flSpin.rotation.z;
    incoming.wheels.frSpin.rotation.z = outgoing.wheels.frSpin.rotation.z;
    incoming.wheels.rlSpin.rotation.z = outgoing.wheels.rlSpin.rotation.z;
    incoming.wheels.rrSpin.rotation.z = outgoing.wheels.rrSpin.rotation.z;

    // Make incoming rig invisible until swapPoint so wave drop-in pops cleanly
    incoming.root.visible = false;
    for (const entry of incoming.entries) {
      entry.node.scale.setScalar(0.001);
      entry.node.userData.transitionOffsetY = 0.42;
    }
  }

  public update(dt: number): void {
    if (!this.animating || !this.brick) return;

    this.elapsed += dt;
    const outgoing = this.brickMode ? this.realistic : this.brick;
    const incoming = this.brickMode ? this.brick : this.realistic;

    if (this.elapsed < this.swapPoint) {
      const p = THREE.MathUtils.clamp(this.elapsed / this.swapPoint, 0, 1);
      const shrink = 1 - p * p;
      outgoing.root.visible = true;
      for (const entry of outgoing.entries) {
        const waveDelay = (6 - entry.waveIndex) * 0.04;
        const localP = THREE.MathUtils.clamp((p - waveDelay) / (1 - waveDelay), 0, 1);
        const s = Math.max(0.01, 1 - localP * localP);
        entry.node.scale.setScalar(s);
        entry.node.userData.transitionOffsetY = -localP * 0.14;
      }
      if (shrink <= 0.02) {
        outgoing.root.visible = false;
      }
      return;
    }

    // Swap complete — hide outgoing and reset its transforms cleanly
    if (outgoing.root.visible) {
      outgoing.root.visible = false;
      for (const entry of outgoing.entries) {
        entry.node.scale.setScalar(1);
        entry.node.userData.transitionOffsetY = 0;
      }
    }

    incoming.root.visible = true;
    const buildElapsed = this.elapsed - this.swapPoint;
    const buildDur = this.duration - this.swapPoint;

    for (const entry of incoming.entries) {
      // Staggered bottom-up wave: Chassis (0) -> Suspension (1) -> Wheels/Engine (2) -> Interior (3) -> Body (4) -> Hood/Glass (5) -> Wing (6)
      const delay = entry.waveIndex * 0.045;
      const itemDur = Math.max(0.18, buildDur - delay * 0.65);
      const t = THREE.MathUtils.clamp((buildElapsed - delay) / itemDur, 0, 1);
      const eased = easeOutBack(t);
      const scaleVal = Math.max(0.001, eased);
      entry.node.scale.setScalar(scaleVal);
      entry.node.userData.transitionOffsetY = (1 - Math.min(1, t * 1.15)) * 0.36;
    }

    if (this.elapsed >= this.duration + 0.12) {
      this.animating = false;
      for (const entry of incoming.entries) {
        entry.node.scale.setScalar(1);
        entry.node.userData.transitionOffsetY = 0;
      }
    }
  }
}
