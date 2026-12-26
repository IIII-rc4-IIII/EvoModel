export interface ProgressiveSteerConfig {
  /** Maximum front wheel angle at low speed (rad) */
  maxLowSpeedRad: number;
  /** Minimum front wheel angle floor at high speed (rad) */
  minHighSpeedRad: number;
  /** Speed (m/s) where available steering lock drops halfway toward high-speed floor */
  speedRefMps: number;
  /** Exponent controlling how smoothly steering lock tightens with speed */
  speedExponent: number;
  /** Virtual steering wheel turn-in rate at low speed (normalized units/s) */
  turnInRateLow: number;
  /** Virtual steering wheel turn-in rate at top speed (normalized units/s) */
  turnInRateHigh: number;
  /** Reference top speed (m/s) for scaling turn-in rate */
  maxSpeedRefMps: number;
  /** Faster unwind rate (units/s) when actively counter-steering back across center */
  counterSteerRate: number;
  /** Smooth caster self-centering rate (units/s) when steering is released */
  returnRate: number;
  /** Linear fraction of progressive response curve (remainder is power curve) */
  linearShare: number;
  /** Power exponent for non-linear progressive steering ramp */
  curveExponent: number;
}

export interface ProgressiveSteerResult {
  /** Normalized virtual steering wheel position in [-1, 1] (+1 = left, -1 = right) */
  steerInput: number;
  /** Speed-bounded front wheel steering angle in radians (+ = left, - = right) */
  steerAngleRad: number;
  /** Maximum available wheel angle at the current speed (rad) */
  maxSteerAtSpeedRad: number;
}

/**
 * Progressive, speed-sensitive steering rack tuned for digital inputs (keyboard keys & mobile pads).
 * Short taps remain gentle and surgical along straights, while held inputs smoothly accelerate
 * up a non-linear curve into full cornering lock without instantaneous angular-velocity jolts.
 */
export function stepProgressiveSteerInput(
  prevSteerInput: number,
  steerDir: number,
  speedMps: number,
  dt: number,
  config: ProgressiveSteerConfig,
): ProgressiveSteerResult {
  const absSpeed = Math.abs(speedMps);
  const speedFrac = Math.min(1, absSpeed / Math.max(1, config.maxSpeedRefMps));

  let nextInput = prevSteerInput;
  if (steerDir === 0) {
    // Smooth caster self-centering with gentle ease-out near zero to avoid snapping straight
    const step = config.returnRate * dt;
    const expScale = 1 - Math.exp(-dt * config.returnRate * 1.45);
    const linearReturn =
      Math.abs(prevSteerInput) <= step
        ? 0
        : prevSteerInput - Math.sign(prevSteerInput) * step;
    const smoothReturn = prevSteerInput * (1 - expScale);
    nextInput = Math.abs(prevSteerInput) < 0.25 ? smoothReturn : linearReturn;
    if (Math.abs(nextInput) < 0.002) {
      nextInput = 0;
    }
  } else {
    const isCounterSteering =
      Math.abs(prevSteerInput) > 0.01 && Math.sign(steerDir) !== Math.sign(prevSteerInput);
    const turnRate =
      config.turnInRateLow + (config.turnInRateHigh - config.turnInRateLow) * speedFrac;
    const activeRate = isCounterSteering ? config.counterSteerRate : turnRate;
    const delta = steerDir * activeRate * dt;

    if (isCounterSteering && Math.abs(delta) > Math.abs(prevSteerInput)) {
      // Smoothly cross zero: spend remaining dt at normal turn-in rate on the opposite side
      const timeToZero = Math.abs(prevSteerInput) / activeRate;
      const remDt = Math.max(0, dt - timeToZero);
      nextInput = steerDir * turnRate * remDt;
    } else {
      nextInput = prevSteerInput + delta;
    }
    nextInput = Math.max(-1, Math.min(1, nextInput));
  }

  // Non-linear progressive curve: calm micro-corrections near center, full authority when held
  const absIn = Math.abs(nextInput);
  const nonLinearShare = 1 - config.linearShare;
  const shaped =
    Math.sign(nextInput) *
    (config.linearShare * absIn + nonLinearShare * Math.pow(absIn, config.curveExponent));

  // Speed-sensitive lock prevents excessive front slip / twitchiness at high speed
  const maxSteerAtSpeedRad =
    config.minHighSpeedRad +
    (config.maxLowSpeedRad - config.minHighSpeedRad) /
      (1 + Math.pow(absSpeed / Math.max(1, config.speedRefMps), config.speedExponent));

  return {
    steerInput: nextInput,
    steerAngleRad: shaped * maxSteerAtSpeedRad,
    maxSteerAtSpeedRad,
  };
}

/**
 * Second-order damped suspension spring update (semi-implicit Euler) for tactile chassis weight transfer.
 */
export function stepDampedSpring(
  value: number,
  velocity: number,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
  maxAbs: number,
): { value: number; velocity: number } {
  const accel = omega * omega * (target - value) - 2 * zeta * omega * velocity;
  const nextVel = velocity + accel * dt;
  const rawVal = value + nextVel * dt;
  const clamped = Math.max(-maxAbs, Math.min(maxAbs, rawVal));
  return {
    value: clamped,
    velocity: clamped === rawVal ? nextVel : nextVel * 0.25,
  };
}
