import type { DrivingInputState, TrackSurfaceType } from '../types.ts';
import {
  stepDampedSpring,
  stepProgressiveSteerInput,
  type ProgressiveSteerConfig,
} from '../physics/steeringRack.ts';
import {
  CALDER_HALF_WIDTH_M,
  CalderTrackSpline,
  sharedCalderTrack,
  type TrackSample,
} from './calderParkTrackData.ts';

export const RACE_MAX_SPEED_KMH = 200;
export const RACE_MAX_REVERSE_KMH = 28;

// 2013 Mitsubishi Lancer CJ (2.0L 4B11 FWD, 110 kW / 148 hp, 197 Nm, 1,365 kg)
const MASS_KG = 1365;
const GRAVITY_MPS2 = 9.81;
const WHEELBASE_M = 2.635;
const CG_TO_FRONT_M = 1.15;
const CG_TO_REAR_M = WHEELBASE_M - CG_TO_FRONT_M; // 1.485 m (~56/44 front-biased FWD balance)
const YAW_INERTIA_KGM2 = 2150;
const LOAD_TRANSFER_HEIGHT_M = 0.20;
const FRONT_STIFFNESS_PER_N = 17.5;
const REAR_STIFFNESS_PER_N = 22.0;
const FRONT_MU_BALANCE = 0.96;
const REAR_MU_BALANCE = 1.18;
const YAW_DAMPING_NMS = 1500;
const PHYSICS_SUBSTEPS = 4;

// Stock 2.0L 4B11 wheel power, aero drag (Cd=0.30, A=2.18 m^2) & street braking
const WHEEL_POWER_W = 82_000; // ~110 whp (0-100 km/h in ~9.2-9.5s, natural top ~194 km/h)
const MAX_LAUNCH_ACCEL_MPS2 = 4.25;
const AERO_DRAG_COEFF = 0.00029;
const COAST_ENGINE_BRAKE_MPS2 = 0.65;
const SERVICE_BRAKE_ACCEL_MPS2 = -10.8;

// Physical Lancer body half-extents for barrier / tire-stack collision without mesh clipping
const CAR_HALF_LENGTH_M = 2.25;
const CAR_HALF_WIDTH_M = 0.88;
const TIRE_STACK_PROTRUSION_M = 1.35;

const TIRE_BARRIER_ZONES: ReadonlyArray<{ sStart: number; sEnd: number; side: -1 | 1 }> = [
  { sStart: 0.258, sEnd: 0.288, side: -1 }, // Turn 1 outer wall
  { sStart: 0.338, sEnd: 0.362, side: 1 }, // Turn 2 switchback
  { sStart: 0.474, sEnd: 0.498, side: -1 }, // Turn 4 Hill Crest
  { sStart: 0.672, sEnd: 0.698, side: -1 }, // Turn 6 West Hairpin
  { sStart: 0.776, sEnd: 0.802, side: -1 }, // Turn 9 North Sweeper
];

// Realistic 5-speed CJ Lancer shift speeds (km/h)
const RACE_GEAR_THRESHOLDS_KMH = [0, 50, 90, 134, 174, 212];

const RACE_STEER_CONFIG: ProgressiveSteerConfig = {
  maxLowSpeedRad: 0.42,
  minHighSpeedRad: 0.042,
  speedRefMps: 13.5,
  speedExponent: 1.65,
  turnInRateLow: 3.8,
  turnInRateHigh: 2.2,
  maxSpeedRefMps: RACE_MAX_SPEED_KMH / 3.6,
  counterSteerRate: 5.5,
  returnRate: 5.4,
  linearShare: 0.3,
  curveExponent: 2.1,
};

export interface RaceCarState {
  x: number;
  y: number;
  z: number;
  /** Heading in Three.js Y-up coords: 0 = +X, +PI/2 = -Z (left), -PI/2 = +Z (right) */
  yawRad: number;
  yawRateRadPerSec: number;
  vx: number;
  vz: number;
  speedKmh: number;
  vForwardMps: number;
  vLateralMps: number;
  /** Normalized virtual steering wheel position in [-1, 1] (+1 = left, -1 = right) */
  steerInput: number;
  steerAngleRad: number;
  slipAngleRad: number;
  /** Signed lateral load in G (+ left turn / weight shifted right, - right turn / weight shifted left) */
  lateralG: number;
  /** Signed longitudinal load in G (+ accelerating / squat, - braking / dive) */
  longitudinalG: number;
  /** Spring-damped chassis body roll in radians (+ leans right during left turn) */
  bodyRollRad: number;
  bodyRollVel: number;
  /** Spring-damped dynamic chassis pitch in radians (+ accel squat, - brake dive) */
  bodyPitchRad: number;
  bodyPitchVel: number;
  gear: number;
  rpm: number;
  isBraking: boolean;
  slopePitchRad: number;
  surface: TrackSurfaceType;
  distanceM: number;
  /** Normalized 0..1 barrier deflection impact severity on the current physics tick */
  barrierImpact?: number;
  /** Most recent spline projection for timing & minimap */
  trackSample: TrackSample;
}

export function createGridStartState(
  track: CalderTrackSpline = sharedCalderTrack,
): RaceCarState {
  // Position car cleanly on the pole grid slot just behind Start/Finish heading +X
  const startS = track.totalLengthM - 6.0;
  const sample = track.sampleAtDistance(startS);
  const yawRad = Math.atan2(-sample.tangentZ, sample.tangentX);
  return {
    x: sample.centerX,
    y: sample.centerY,
    z: sample.centerZ,
    yawRad,
    yawRateRadPerSec: 0,
    vx: 0,
    vz: 0,
    speedKmh: 0,
    vForwardMps: 0,
    vLateralMps: 0,
    steerInput: 0,
    steerAngleRad: 0,
    slipAngleRad: 0,
    lateralG: 0,
    longitudinalG: 0,
    bodyRollRad: 0,
    bodyRollVel: 0,
    bodyPitchRad: 0,
    bodyPitchVel: 0,
    gear: 1,
    rpm: 950,
    isBraking: false,
    slopePitchRad: sample.slopePitchRad,
    surface: sample.surface,
    distanceM: 0,
    barrierImpact: 0,
    trackSample: sample,
  };
}

export function createResetOnTrackState(
  current: RaceCarState,
  track: CalderTrackSpline = sharedCalderTrack,
): RaceCarState {
  const sample = track.sampleAtDistance(current.trackSample.sM);
  const yawRad = Math.atan2(-sample.tangentZ, sample.tangentX);
  return {
    ...current,
    x: sample.centerX,
    y: sample.centerY,
    z: sample.centerZ,
    yawRad,
    yawRateRadPerSec: 0,
    vx: 0,
    vz: 0,
    speedKmh: 0,
    vForwardMps: 0,
    vLateralMps: 0,
    steerInput: 0,
    steerAngleRad: 0,
    slipAngleRad: 0,
    lateralG: 0,
    longitudinalG: 0,
    bodyRollRad: 0,
    bodyRollVel: 0,
    bodyPitchRad: 0,
    bodyPitchVel: 0,
    gear: 1,
    rpm: 950,
    isBraking: false,
    slopePitchRad: sample.slopePitchRad,
    surface: sample.surface,
    barrierImpact: 0,
    trackSample: sample,
  };
}

export function computeRaceGearAndRpm(
  vForwardMps: number,
  throttleActive: boolean,
  heldOnGrid: boolean,
): { gear: number; rpm: number } {
  if (heldOnGrid) {
    return { gear: 1, rpm: throttleActive ? 4600 : 1050 };
  }
  if (vForwardMps < -0.4) {
    const revSpeed = Math.abs(vForwardMps) * 3.6;
    return { gear: 0, rpm: Math.round(1400 + (revSpeed / RACE_MAX_REVERSE_KMH) * 3800) };
  }
  const speedKmh = Math.max(0, vForwardMps * 3.6);
  if (speedKmh < 1.5) {
    return { gear: 1, rpm: throttleActive ? 2400 : 950 };
  }
  let gear = 1;
  for (let g = 1; g <= 5; g++) {
    if (speedKmh >= RACE_GEAR_THRESHOLDS_KMH[g - 1]) {
      gear = g;
    }
  }
  const low = RACE_GEAR_THRESHOLDS_KMH[gear - 1];
  const high = RACE_GEAR_THRESHOLDS_KMH[gear];
  const frac = Math.max(0, Math.min(1, (speedKmh - low) / Math.max(1, high - low)));
  const rpm = Math.round(2100 + frac * 4550);
  return { gear, rpm };
}

interface SurfacePhysics {
  /** Peak tire friction coefficient (G) */
  mu: number;
  /** Cornering stiffness multiplier relative to dry asphalt */
  stiffnessScale: number;
  rollingDrag: number;
  maxSpeedKmh: number;
  accelScale: number;
}

function computeGearPowerBand(speedKmh: number): number {
  let gear = 1;
  for (let g = 1; g <= 5; g++) {
    if (speedKmh >= RACE_GEAR_THRESHOLDS_KMH[g - 1]) {
      gear = g;
    }
  }
  const low = RACE_GEAR_THRESHOLDS_KMH[gear - 1];
  const high = RACE_GEAR_THRESHOLDS_KMH[gear];
  const frac = Math.max(0, Math.min(1, (speedKmh - low) / Math.max(1, high - low)));
  if (gear === 1) {
    return 0.90 + 0.10 * frac;
  }
  return 0.84 + 0.16 * Math.sin(Math.min(1, frac * 1.15) * Math.PI * 0.65);
}

function getTireStackBufferM(sFraction: number, sideSign: number): number {
  for (const zone of TIRE_BARRIER_ZONES) {
    if (zone.side === sideSign && sFraction >= zone.sStart && sFraction <= zone.sEnd) {
      return TIRE_STACK_PROTRUSION_M;
    }
  }
  return 0;
}

function getSurfacePhysics(surface: TrackSurfaceType): SurfacePhysics {
  switch (surface) {
    case 'asphalt':
    case 'drag_concrete':
      // Uniform street-tire asphalt grip across the full circuit
      return { mu: 1.08, stiffnessScale: 1.0, rollingDrag: 0.14, maxSpeedKmh: RACE_MAX_SPEED_KMH, accelScale: 1.0 };
    case 'curb':
      return { mu: 1.02, stiffnessScale: 0.94, rollingDrag: 0.24, maxSpeedKmh: RACE_MAX_SPEED_KMH * 0.96, accelScale: 0.96 };
    case 'gravel':
      return { mu: 0.56, stiffnessScale: 0.52, rollingDrag: 3.0, maxSpeedKmh: 60, accelScale: 0.62 };
    case 'grass':
      return { mu: 0.68, stiffnessScale: 0.60, rollingDrag: 1.8, maxSpeedKmh: 92, accelScale: 0.72 };
    case 'wall':
      return { mu: 0.62, stiffnessScale: 0.55, rollingDrag: 2.2, maxSpeedKmh: 72, accelScale: 0.65 };
  }
}

/**
 * Weighted simcade 2-wheel dynamic bicycle model calibrated to a stock 2013 Mitsubishi Lancer CJ
 * (2.0L 4B11 FWD, 110 kW, 1,365 kg) around the 2.280 km Calder Park National Circuit.
 * Combines a progressive steering rack, real yaw inertia, energy-conserving Coriolis coupling,
 * front combined-slip traction circle, and settled street-sedan suspension springs.
 */
export function stepRacePhysics(
  prev: RaceCarState,
  input: DrivingInputState,
  dtSeconds: number,
  options: { heldOnGrid?: boolean; track?: CalderTrackSpline } = {},
): RaceCarState {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.05);
  const track = options.track ?? sharedCalderTrack;
  const heldOnGrid = options.heldOnGrid ?? false;

  if (heldOnGrid) {
    const { gear, rpm } = computeRaceGearAndRpm(0, input.accelerate, true);
    const revTargetPitch = input.accelerate ? 0.008 : 0;
    const rollSpring = stepDampedSpring(prev.bodyRollRad, prev.bodyRollVel, 0, 6.8, 0.68, dt, 0.055);
    const pitchSpring = stepDampedSpring(prev.bodyPitchRad, prev.bodyPitchVel, revTargetPitch, 7.8, 0.72, dt, 0.042);
    return {
      ...prev,
      yawRateRadPerSec: 0,
      lateralG: 0,
      longitudinalG: 0,
      bodyRollRad: rollSpring.value,
      bodyRollVel: rollSpring.velocity,
      bodyPitchRad: pitchSpring.value,
      bodyPitchVel: pitchSpring.velocity,
      gear,
      rpm,
      isBraking: input.brake,
      steerInput: 0,
      steerAngleRad: 0,
      barrierImpact: 0,
    };
  }

  const surf = getSurfacePhysics(prev.surface);

  // Car basis vectors in Three.js XZ plane (+X forward when yaw=0, +Z right when yaw=0)
  const initFwdX = Math.cos(prev.yawRad);
  const initFwdZ = -Math.sin(prev.yawRad);
  const initRightX = Math.sin(prev.yawRad);
  const initRightZ = Math.cos(prev.yawRad);

  const prevForward = prev.vx * initFwdX + prev.vz * initFwdZ;
  let vForward = prevForward;
  let vLateral = prev.vx * initRightX + prev.vz * initRightZ;
  let yawRad = prev.yawRad;
  let yawRate = prev.yawRateRadPerSec;
  let x = prev.x;
  let z = prev.z;

  // Longitudinal engine / brake / aero acceleration (m/s^2)
  const maxSpeedMps = surf.maxSpeedKmh / 3.6;
  const maxRevMps = RACE_MAX_REVERSE_KMH / 3.6;
  let isBraking = false;
  let longCommandAccel = 0;

  if (input.accelerate) {
    if (vForward < -0.5) {
      longCommandAccel = 14.0;
      isBraking = true;
    } else {
      // Stock 2.0L 4B11 power-limited curve: 0-100 km/h in ~9.2-9.5s, clear taper above 120-140 km/h
      const band = computeGearPowerBand(Math.max(0, vForward * 3.6));
      const powerAccel = (WHEEL_POWER_W / (MASS_KG * Math.max(vForward, 12.0))) * band;
      longCommandAccel = Math.min(MAX_LAUNCH_ACCEL_MPS2, powerAccel) * surf.accelScale;
    }
  } else if (input.brake) {
    if (vForward > 0.6) {
      // Progressive street-sedan braking (~1.1 G) aligned to Calder Park braking boards
      longCommandAccel = SERVICE_BRAKE_ACCEL_MPS2;
      isBraking = true;
    } else {
      // Responsive reverse extraction even out of gravel/barriers
      longCommandAccel = -5.5;
    }
  } else if (Math.abs(vForward) >= 0.25) {
    // Natural 2.0L engine braking when coasting (avoids harsh lift-off weight transfer)
    longCommandAccel = -Math.sign(vForward) * COAST_ENGINE_BRAKE_MPS2;
  }

  // Progressive speed-sensitive steering (+1 = left, -1 = right)
  const steerDir = (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);
  const steerResult = stepProgressiveSteerInput(
    prev.steerInput ?? 0,
    steerDir,
    vForward,
    dt,
    RACE_STEER_CONFIG,
  );
  const steerInput = steerResult.steerInput;
  const steerAngleRad = steerResult.steerAngleRad;

  // Static axle vertical loads (N)
  const fzFrontStatic = MASS_KG * GRAVITY_MPS2 * (CG_TO_REAR_M / WHEELBASE_M);
  const fzRearStatic = MASS_KG * GRAVITY_MPS2 * (CG_TO_FRONT_M / WHEELBASE_M);

  const subDt = dt / PHYSICS_SUBSTEPS;
  const cosSteer = Math.cos(steerAngleRad);
  const sinSteer = Math.sin(steerAngleRad);
  let lastLatAccelMps2 = 0;

  for (let step = 0; step < PHYSICS_SUBSTEPS; step++) {
    const aeroDrag = AERO_DRAG_COEFF * vForward * Math.abs(vForward);
    const gradeAccel = -Math.sin(prev.slopePitchRad) * 3.8;

    // Controlled longitudinal weight transfer keeps rear axle planted under lift-off & braking
    const estLongAccel = Math.max(-12, Math.min(6, longCommandAccel - aeroDrag + gradeAccel));
    const maxTransfer = fzRearStatic * 0.12;
    const dFzLong = Math.max(
      -maxTransfer,
      Math.min(maxTransfer, MASS_KG * estLongAccel * (LOAD_TRANSFER_HEIGHT_M / WHEELBASE_M)),
    );
    const fzFront = fzFrontStatic - dFzLong;
    const fzRear = fzRearStatic + dFzLong;

    // Combined-slip traction circle: FWD 70/30 brake bias & low-speed front drive torque share front grip
    const absFwdInit = Math.abs(vForward);
    const frontCombinedScale = isBraking
      ? 0.78
      : input.accelerate && absFwdInit < 28
        ? 0.94
        : 1.0;
    const rearCombinedScale = isBraking ? 0.97 : 1.0;

    let fyFront = 0;
    let fyRear = 0;
    let aLatLocal = 0;
    let yawAccel = 0;
    let dynamicWeight = 0;
    const isMoving = absFwdInit > 0.08 || Math.abs(vLateral) > 0.08 || Math.abs(yawRate) > 0.005;

    if (isMoving) {
      const forwardSign = vForward >= 0 ? 1 : -1;
      const vDenom = Math.max(absFwdInit, 3.0);

      // Front & rear tire slip angles (+alpha => tire resists +right motion => Fy < 0 pushes LEFT)
      const alphaFront =
        Math.atan2(vLateral - CG_TO_FRONT_M * yawRate, vDenom) + steerAngleRad * forwardSign;
      const alphaRear = Math.atan2(vLateral + CG_TO_REAR_M * yawRate, vDenom);

      const fyFrontMax = surf.mu * FRONT_MU_BALANCE * frontCombinedScale * fzFront;
      const fyRearMax = surf.mu * REAR_MU_BALANCE * rearCombinedScale * fzRear;
      const cFront = FRONT_STIFFNESS_PER_N * fzFront * surf.stiffnessScale * frontCombinedScale;
      const cRear = REAR_STIFFNESS_PER_N * fzRear * surf.stiffnessScale * rearCombinedScale;

      // Smooth saturating tire lateral forces in car-local +right direction
      dynamicWeight = Math.min(1, absFwdInit / 3.0);
      fyFront = -fyFrontMax * Math.tanh((cFront * alphaFront) / Math.max(1, fyFrontMax)) * dynamicWeight;
      fyRear = -fyRearMax * Math.tanh((cRear * alphaRear) / Math.max(1, fyRearMax)) * dynamicWeight;

      aLatLocal = (fyFront * cosSteer + fyRear) / MASS_KG;
      lastLatAccelMps2 = aLatLocal;

      const yawTorque =
        -CG_TO_FRONT_M * fyFront * cosSteer + CG_TO_REAR_M * fyRear - YAW_DAMPING_NMS * yawRate;
      yawAccel = yawTorque / YAW_INERTIA_KGM2;
    } else {
      lastLatAccelMps2 = 0;
    }

    // Longitudinal update WITH energy-conserving Coriolis coupling (-yawRate * vLateral) & front scrub
    const steerScrubAccel = vForward > 0 ? ((fyFront * sinSteer) / MASS_KG) * 0.65 : 0;
    const coriolisFwd = isMoving && dynamicWeight >= 1 ? -yawRate * vLateral : 0;
    let dvFwd = (longCommandAccel - aeroDrag + gradeAccel + coriolisFwd + steerScrubAccel) * subDt;

    if (!input.accelerate && !input.brake && Math.abs(vForward) < 0.25) {
      vForward = 0;
      dvFwd = 0;
    } else if (input.accelerate && vForward < -0.5 && vForward + dvFwd > 0) {
      vForward = 0;
      dvFwd = 0;
    } else if (input.brake && vForward > 0.6 && vForward + dvFwd < 0) {
      vForward = 0;
      dvFwd = 0;
    } else {
      vForward += dvFwd;
    }

    // Rolling drag (gentle cap when reversing out of gravel/barriers at low speed)
    const effectiveRollDrag =
      input.brake && vForward <= 0.1 && Math.abs(vForward) < 4.5
        ? Math.min(surf.rollingDrag, 1.1)
        : surf.rollingDrag;
    const rollStep = Math.sign(vForward) * Math.min(Math.abs(vForward), effectiveRollDrag * subDt);
    vForward -= rollStep;

    // Softly pull down if exceeding surface max speed (e.g. entering gravel trap at high speed)
    if (vForward > maxSpeedMps) {
      vForward = Math.max(maxSpeedMps, vForward - (surf.rollingDrag * 2.2 + 4.0) * subDt);
    }
    vForward = Math.max(-maxRevMps, Math.min(RACE_MAX_SPEED_KMH / 3.6, vForward));

    if (isMoving) {
      // Smoothly blend in kinematic Ackermann yaw below 3 m/s for crisp launches & reversing
      if (dynamicWeight < 1) {
        const kinYawRate = (vForward / WHEELBASE_M) * Math.tan(steerAngleRad);
        const lowBlend = 1 - dynamicWeight;
        yawRate = yawRate + yawAccel * subDt;
        yawRate += (kinYawRate - yawRate) * Math.min(1, lowBlend * 10 * subDt);
        vLateral *= Math.exp(-8.0 * lowBlend * subDt);
      } else {
        yawRate += yawAccel * subDt;
        vLateral += (aLatLocal + yawRate * vForward) * subDt;
      }

      yawRate = Math.max(-2.0, Math.min(2.0, yawRate));
      yawRad += yawRate * subDt;
    } else {
      vLateral = 0;
      yawRate = 0;
    }

    // Integrate world position using updated heading
    const sFwdX = Math.cos(yawRad);
    const sFwdZ = -Math.sin(yawRad);
    const sRightX = Math.sin(yawRad);
    const sRightZ = Math.cos(yawRad);
    x += (vForward * sFwdX + vLateral * sRightX) * subDt;
    z += (vForward * sFwdZ + vLateral * sRightZ) * subDt;
  }

  if (Math.abs(vLateral) < 0.015 && Math.abs(yawRate) < 0.01) {
    vLateral = 0;
  }

  // Reconstruct world velocity
  const nFwdX = Math.cos(yawRad);
  const nFwdZ = -Math.sin(yawRad);
  const nRightX = Math.sin(yawRad);
  const nRightZ = Math.cos(yawRad);

  let vx = vForward * nFwdX + vLateral * nRightX;
  let vz = vForward * nFwdZ + vLateral * nRightZ;

  // Project onto Calder Park track spline for elevation, surface & footprint-aware barrier deflection
  let sample = track.sampleNearest(x, z, prev.trackSample.segmentIndex);
  const sideSign = Math.sign(sample.lateralOffsetM);
  const projHalfExtent =
    Math.abs(nFwdX * sample.rightX + nFwdZ * sample.rightZ) * CAR_HALF_LENGTH_M +
    Math.abs(nRightX * sample.rightX + nRightZ * sample.rightZ) * CAR_HALF_WIDTH_M;
  const tireBuffer = sideSign !== 0 ? getTireStackBufferM(sample.sFraction, sideSign) : 0;
  const maxAllowedLat = Math.max(
    CALDER_HALF_WIDTH_M + 2.0,
    sample.barrierHalfWidthM - tireBuffer - projHalfExtent - 0.12,
  );

  let barrierImpact = 0;
  if (Math.abs(sample.lateralOffsetM) > maxAllowedLat) {
    x = sample.centerX + sample.rightX * sideSign * maxAllowedLat;
    z = sample.centerZ + sample.rightZ * sideSign * maxAllowedLat;

    // Remove outward normal velocity & retain 78% tangential speed so barriers deflect cleanly
    const vOut = vx * sample.rightX * sideSign + vz * sample.rightZ * sideSign;
    if (vOut > 0) {
      barrierImpact = Math.min(1, vOut / 18);
      vx -= sample.rightX * sideSign * vOut * 1.15;
      vz -= sample.rightZ * sideSign * vOut * 1.15;
      vx *= 0.78;
      vz *= 0.78;
      yawRate *= 0.65;
    }
    sample = track.sampleNearest(x, z, sample.segmentIndex);
  }

  const finalForward = vx * nFwdX + vz * nFwdZ;
  const finalLateral = vx * nRightX + vz * nRightZ;
  const speedKmh = Math.hypot(vx, vz) * 3.6;
  const slipAngleRad = Math.atan2(finalLateral, Math.max(4.0, Math.abs(finalForward)));
  const { gear, rpm } = computeRaceGearAndRpm(finalForward, input.accelerate, false);

  // Chassis weight transfer driven strictly by real tire lateral/longitudinal forces (zero raw steer twitch!)
  // Left turn produces Fy < 0 (aLatLocal < 0) => centrifugal weight shifts right (+lateralG)
  const rawLatG = Math.max(-2.0, Math.min(2.0, -lastLatAccelMps2 / GRAVITY_MPS2));
  const rawLongG =
    dt > 1e-4 ? Math.max(-2.0, Math.min(1.2, (finalForward - prevForward) / (dt * GRAVITY_MPS2))) : 0;
  const gBlend = 1 - Math.exp(-dt * 14.0);
  const lateralG = prev.lateralG + (rawLatG - prev.lateralG) * gBlend;
  const longitudinalG = prev.longitudinalG + (rawLongG - prev.longitudinalG) * gBlend;

  // Realistic street-sedan outward body roll (max ~3.0 deg so inside tires stay firmly planted)
  const speedWeight = Math.min(1, speedKmh / 42);
  const targetRollRad = Math.max(
    -0.052,
    Math.min(
      0.052,
      (lateralG * 0.038 + slipAngleRad * 0.018) * speedWeight,
    ),
  );
  // Dynamic nose-dive on braking (-), rear squat on acceleration (+)
  const targetPitchRad = Math.max(-0.036, Math.min(0.026, longitudinalG * 0.022));

  // Settled 1,365 kg street-sedan suspension natural frequencies (roll ~1.18 Hz, pitch ~1.30 Hz)
  const rollSpring = stepDampedSpring(prev.bodyRollRad, prev.bodyRollVel, targetRollRad, 7.4, 0.72, dt, 0.055);
  const pitchSpring = stepDampedSpring(prev.bodyPitchRad, prev.bodyPitchVel, targetPitchRad, 8.2, 0.74, dt, 0.042);

  return {
    x,
    y: sample.centerY,
    z,
    yawRad,
    yawRateRadPerSec: yawRate,
    vx,
    vz,
    speedKmh,
    vForwardMps: finalForward,
    vLateralMps: finalLateral,
    steerInput,
    steerAngleRad,
    slipAngleRad,
    lateralG,
    longitudinalG,
    bodyRollRad: rollSpring.value,
    bodyRollVel: rollSpring.velocity,
    bodyPitchRad: pitchSpring.value,
    bodyPitchVel: pitchSpring.velocity,
    gear,
    rpm,
    isBraking,
    slopePitchRad: sample.slopePitchRad,
    surface: sample.surface,
    distanceM: prev.distanceM + Math.hypot(vx, vz) * dt,
    barrierImpact,
    trackSample: sample,
  };
}
