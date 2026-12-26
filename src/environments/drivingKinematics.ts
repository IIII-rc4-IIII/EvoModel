import type { DrivingInputState, DrivingTelemetry } from '../types.ts';
import { TIRE_RADIUS_M } from '../car/CarAssembly.ts';
import {
  stepDampedSpring,
  stepProgressiveSteerInput,
  type ProgressiveSteerConfig,
} from '../physics/steeringRack.ts';

export const ROAD_CHUNK_LENGTH_M = 44;
export const ROAD_CHUNK_COUNT = 8;
export const MAX_LANE_OFFSET_M = 2.45;
export const MAX_SPEED_KMH = 180;
export const MAX_STEER_RAD = 0.32;

const GEAR_THRESHOLDS_KMH = [0, 34, 66, 102, 142, 200];

const HIGHWAY_STEER_CONFIG: ProgressiveSteerConfig = {
  maxLowSpeedRad: 0.28,
  minHighSpeedRad: 0.13,
  speedRefMps: 24.0,
  speedExponent: 1.35,
  turnInRateLow: 2.4,
  turnInRateHigh: 1.75,
  maxSpeedRefMps: MAX_SPEED_KMH / 3.6,
  counterSteerRate: 3.8,
  returnRate: 2.8,
  linearShare: 0.35,
  curveExponent: 2.0,
};

export function computeWheelSpinDelta(speedKmh: number, dtSeconds: number): number {
  const speedMps = Math.max(0, speedKmh) / 3.6;
  return (speedMps * dtSeconds) / TIRE_RADIUS_M;
}

/**
 * Wraps an individual recycled road chunk along X into [-backSpan, +frontSpan)
 * so infinite driving across arbitrary distances has zero floating-point seams or drift.
 */
export function recycleChunkX(
  chunkIndex: number,
  totalDistanceM: number,
  chunkLength = ROAD_CHUNK_LENGTH_M,
  chunkCount = ROAD_CHUNK_COUNT,
): number {
  const totalSpan = chunkLength * chunkCount;
  const backOffset = chunkLength * 2;
  const raw = ((chunkIndex * chunkLength - totalDistanceM + backOffset) % totalSpan + totalSpan) % totalSpan;
  return raw - backOffset;
}

/**
 * Deterministic road micro-undulation per wheel corner so suspension struts/springs
 * visibly flex while cruising in X-Ray mode.
 */
export function computeRoadBumpOffsets(
  distanceM: number,
  speedKmh: number,
): { fl: number; fr: number; rl: number; rr: number } {
  if (speedKmh <= 0) {
    return { fl: 0, fr: 0, rl: 0, rr: 0 };
  }
  const speedFactor = Math.min(1, speedKmh / 65);
  const amp = 0.014 * speedFactor;
  const wave = (d: number, phase: number) =>
    (Math.sin(d * 0.55 + phase) * 0.65 + Math.sin(d * 1.45 + phase * 1.7) * 0.35) * amp;

  return {
    fl: wave(distanceM, 0.0),
    fr: wave(distanceM, 0.85),
    rl: wave(distanceM - 2.635, 0.0),
    rr: wave(distanceM - 2.635, 0.85),
  };
}

export function computeGearAndRpm(speedKmh: number): { gear: number; rpm: number } {
  if (speedKmh < 1) {
    return { gear: 1, rpm: 850 };
  }
  let gear = 1;
  for (let g = 1; g <= 5; g++) {
    if (speedKmh >= GEAR_THRESHOLDS_KMH[g - 1]) {
      gear = g;
    }
  }
  const low = GEAR_THRESHOLDS_KMH[gear - 1];
  const high = GEAR_THRESHOLDS_KMH[gear];
  const frac = Math.max(0, Math.min(1, (speedKmh - low) / Math.max(1, high - low)));
  const rpm = Math.round(1650 + frac * 4450);
  return { gear, rpm };
}

export function stepDrivingPhysics(
  prev: DrivingTelemetry,
  input: DrivingInputState,
  dtSeconds: number,
): DrivingTelemetry {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
  const prevSpeedMps = prev.speedKmh / 3.6;
  let speedKmh = prev.speedKmh;
  let cruiseTargetKmh = prev.cruiseTargetKmh;

  if (input.accelerate) {
    speedKmh = Math.min(MAX_SPEED_KMH, speedKmh + 58 * dt);
    cruiseTargetKmh = speedKmh;
  } else if (input.brake) {
    speedKmh = Math.max(0, speedKmh - 92 * dt);
    cruiseTargetKmh = speedKmh;
  } else {
    // Smoothly track cruise-control slider target
    const diff = cruiseTargetKmh - speedKmh;
    const rate = diff > 0 ? 34 : 42;
    const step = Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
    speedKmh = Math.max(0, Math.min(MAX_SPEED_KMH, speedKmh + step));
  }

  const speedMps = speedKmh / 3.6;

  // Progressive speed-sensitive steering (+1 = left toward -Z, -1 = right toward +Z)
  const steerDir = (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);
  const speedSteerScale = Math.min(1, speedKmh / 28);
  const steerResult = stepProgressiveSteerInput(
    prev.steerInput ?? 0,
    steerDir,
    speedMps,
    dt,
    HIGHWAY_STEER_CONFIG,
  );

  // Soft shoulder cushion: gently taper steering & lateral motion near ±MAX_LANE_OFFSET_M
  let steerInput = steerResult.steerInput;
  let steerAngleRad = steerResult.steerAngleRad;
  const shoulderMargin = 0.4;
  let shoulderScale = 1.0;
  if (prev.laneOffsetM < -MAX_LANE_OFFSET_M + shoulderMargin && steerAngleRad > 0) {
    shoulderScale = Math.max(0, (prev.laneOffsetM + MAX_LANE_OFFSET_M) / shoulderMargin);
  } else if (prev.laneOffsetM > MAX_LANE_OFFSET_M - shoulderMargin && steerAngleRad < 0) {
    shoulderScale = Math.max(0, (MAX_LANE_OFFSET_M - prev.laneOffsetM) / shoulderMargin);
  }
  steerAngleRad *= 0.25 + 0.75 * shoulderScale;
  if (shoulderScale <= 0.02) {
    steerInput *= 0.85;
  }

  // Inertia-smoothed lateral lane velocity (+Z is right, -Z is left; turning left moves toward -Z)
  const prevLatVel = prev.lateralVelMps ?? 0;
  const targetLateralVelMps = -steerAngleRad * 14.5 * speedSteerScale * shoulderScale;
  const latInertiaBlend = 1 - Math.exp(-dt * 4.8);
  let lateralVelMps = prevLatVel + (targetLateralVelMps - prevLatVel) * latInertiaBlend;
  if (Math.abs(lateralVelMps) < 0.01 && Math.abs(targetLateralVelMps) < 0.01) {
    lateralVelMps = 0;
  }

  const rawLaneOffset = prev.laneOffsetM + lateralVelMps * dt;
  const laneOffsetM = Math.max(-MAX_LANE_OFFSET_M, Math.min(MAX_LANE_OFFSET_M, rawLaneOffset));
  if (laneOffsetM !== rawLaneOffset) {
    lateralVelMps *= 0.25;
  }

  // Subtle natural heading angle as the car moves laterally across lanes (+yaw = nose left toward -Z)
  const targetLaneYaw =
    speedMps > 1.0
      ? Math.max(-0.12, Math.min(0.12, Math.atan2(-lateralVelMps, Math.max(9.0, speedMps)) * 0.75))
      : 0;
  const laneYawRad =
    (prev.laneYawRad ?? 0) + (targetLaneYaw - (prev.laneYawRad ?? 0)) * (1 - Math.exp(-dt * 7.5));

  // Weighted outward body roll (+ leans right onto outside springs when steering left) & squat/dive pitch
  const aLatRight = dt > 1e-4 ? (lateralVelMps - prevLatVel) / dt : 0;
  const aLong = dt > 1e-4 ? (speedMps - prevSpeedMps) / dt : 0;
  const rawLatG = Math.max(
    -1.6,
    Math.min(1.6, (-aLatRight / 9.81) * 1.15 + steerAngleRad * 2.4 * speedSteerScale),
  );
  const targetRollRad = Math.max(-0.068, Math.min(0.068, rawLatG * 0.042 * speedSteerScale));
  const targetPitchRad = Math.max(-0.042, Math.min(0.030, (aLong / 9.81) * 0.024));

  const rollSpring = stepDampedSpring(
    prev.bodyRollRad ?? 0,
    prev.bodyRollVel ?? 0,
    targetRollRad,
    6.8,
    0.68,
    dt,
    0.075,
  );
  const pitchSpring = stepDampedSpring(
    prev.bodyPitchRad ?? 0,
    prev.bodyPitchVel ?? 0,
    targetPitchRad,
    7.8,
    0.72,
    dt,
    0.048,
  );

  const distanceM = prev.distanceM + speedMps * dt;
  const { gear, rpm } = computeGearAndRpm(speedKmh);

  return {
    speedKmh,
    cruiseTargetKmh,
    gear,
    rpm,
    steerAngleRad,
    laneOffsetM,
    isBraking: input.brake && speedKmh > 2,
    distanceM,
    steerInput,
    lateralVelMps,
    laneYawRad,
    bodyRollRad: rollSpring.value,
    bodyRollVel: rollSpring.velocity,
    bodyPitchRad: pitchSpring.value,
    bodyPitchVel: pitchSpring.velocity,
  };
}
