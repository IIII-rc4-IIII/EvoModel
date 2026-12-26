import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CALDER_BARRIER_HALF_WIDTH_M,
  CALDER_DRAG_CONCRETE_RANGE,
  CALDER_HALF_WIDTH_M,
  CALDER_MINIMAP,
  CALDER_OFFTRACK_CUT_M,
  CALDER_TRACK_LENGTH_M,
  CALDER_TURNS,
  projectWorldToMinimap,
  sharedCalderTrack,
} from '../src/race/calderParkTrackData.ts';
import {
  RACE_MAX_SPEED_KMH,
  createGridStartState,
  createResetOnTrackState,
  stepRacePhysics,
} from '../src/race/racePhysics.ts';
import {
  MIN_VALID_LAP_MS,
  RaceSessionController,
  formatLapTime,
  formatSectorTime,
} from '../src/race/lapTimer.ts';
import {
  CalderLeaderboardService,
  LEADERBOARD_PLATE_REGEX,
  formatPlateForLeaderboard,
  validateScoreSubmission,
} from '../src/services/leaderboardService.ts';
import {
  CALDER_BRAKE_BOARD_LAYOUT,
  CALDER_TERRAIN_BASE_Y,
  CALDER_XMAS_TREE_LAYOUT,
  buildCalderTerrainGeometry,
  buildClosedTrackRibbon,
  buildPartialRibbon,
  buildTuckedShoulderRibbon,
  sampleCalderTerrainY,
} from '../src/environments/calderPark.ts';
import { ENDLESS_HIGHWAY_SIGN_LAYOUT } from '../src/environments/endlessRoad.ts';
import { NativeFirebaseClient } from '../src/services/firebaseClient.ts';

describe('Calder Park Raceway SVG Spline & Surface Classification', () => {
  it('reconstructs the ~2.28 km closed National Circuit with all 10 turns in strictly monotonic order', () => {
    expect(CALDER_TRACK_LENGTH_M).toBeGreaterThan(2265);
    expect(CALDER_TRACK_LENGTH_M).toBeLessThan(2295);
    expect(CALDER_TURNS).toHaveLength(10);

    for (let i = 1; i < CALDER_TURNS.length; i++) {
      expect(CALDER_TURNS[i].num).toBe(i + 1);
      expect(CALDER_TURNS[i].sFraction).toBeGreaterThan(CALDER_TURNS[i - 1].sFraction);
    }

    // Closed loop continuity between start (0 m) and end (totalLengthM)
    const s0 = sharedCalderTrack.sampleAtDistance(0);
    const sEnd = sharedCalderTrack.sampleAtDistance(sharedCalderTrack.totalLengthM - 0.01);
    expect(Math.hypot(s0.centerX - sEnd.centerX, s0.centerZ - sEnd.centerZ)).toBeLessThan(0.2);

    // Elevation peaks cleanly along the Turn 2-5 1986 hill & switchback
    const hillSample = sharedCalderTrack.sampleAtDistance(sharedCalderTrack.totalLengthM * 0.46);
    expect(hillSample.centerY).toBeGreaterThan(4.5);
  });

  it('classifies asphalt, drag_concrete, curb, gravel, grass, and wall surfaces accurately', () => {
    const sf = sharedCalderTrack.sampleNearest(0, 0);
    expect(sf.surface).toBe('asphalt');

    const dragMidS =
      ((CALDER_DRAG_CONCRETE_RANGE.start + CALDER_DRAG_CONCRETE_RANGE.end) * 0.5) *
      sharedCalderTrack.totalLengthM;
    const dragSample = sharedCalderTrack.sampleAtDistance(dragMidS);
    expect(dragSample.surface).toBe('drag_concrete');

    // Outer left of Turn 1 should hit the heavy braking gravel trap
    const t1 = sharedCalderTrack.sampleAtDistance(CALDER_TURNS[0].sFraction * sharedCalderTrack.totalLengthM);
    const t1Gravel = sharedCalderTrack.sampleNearest(
      t1.centerX - t1.rightX * (CALDER_HALF_WIDTH_M + 4.0),
      t1.centerZ - t1.rightZ * (CALDER_HALF_WIDTH_M + 4.0),
    );
    expect(t1Gravel.surface).toBe('gravel');

    // Beyond barrier width flags wall
    const wallSample = sharedCalderTrack.sampleNearest(
      sf.centerX + sf.rightX * (CALDER_BARRIER_HALF_WIDTH_M + 1.0),
      sf.centerZ + sf.rightZ * (CALDER_BARRIER_HALF_WIDTH_M + 1.0),
    );
    expect(wallSample.surface).toBe('wall');
    expect(wallSample.beyondBarrier).toBe(true);
  });

  it('projects world Start/Finish directly onto the SVG minimap Start/Finish coordinate', () => {
    const projected = projectWorldToMinimap(0, 0);
    expect(projected.mx).toBeCloseTo(CALDER_MINIMAP.startFinish.mx, 1);
    expect(projected.my).toBeCloseTo(CALDER_MINIMAP.startFinish.my, 1);
  });
});

describe('Simcade Calder Park Physics', () => {
  it('holds car stationary during 5-light countdown while allowing throttle revving', () => {
    const start = createGridStartState();
    const revving = stepRacePhysics(
      start,
      { accelerate: true, brake: false, steerLeft: false, steerRight: false },
      0.016,
      { heldOnGrid: true },
    );
    expect(revving.speedKmh).toBe(0);
    expect(revving.x).toBe(start.x);
    expect(revving.rpm).toBeGreaterThan(4000);
  });

  it('accelerates like a stock 2013 Lancer (0-100 km/h in 9-10s), turns cleanly, brakes to reverse, and deflects off barriers', () => {
    let car = createGridStartState();
    // 9.5 seconds full throttle down the main straight -> ~100 km/h (stock 2.0L Lancer)
    for (let i = 0; i < 190; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.05,
      );
    }
    expect(car.speedKmh).toBeGreaterThan(95);
    expect(car.speedKmh).toBeLessThan(115);
    expect(car.speedKmh).toBeLessThanOrEqual(RACE_MAX_SPEED_KMH + 0.1);
    expect(Number.isFinite(car.x) && Number.isFinite(car.z)).toBe(true);

    // Hard right steering rotates heading clockwise (negative yawRad in Three.js Y-up)
    const yawBefore = car.yawRad;
    for (let i = 0; i < 20; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: false, brake: true, steerLeft: false, steerRight: true },
        0.05,
      );
    }
    expect(car.yawRad).toBeLessThan(yawBefore);
    expect(Math.abs(car.trackSample.lateralOffsetM)).toBeLessThanOrEqual(CALDER_BARRIER_HALF_WIDTH_M);

    // Full stop + reverse engagement
    let stopped = createResetOnTrackState(car);
    expect(stopped.bodyRollRad).toBe(0);
    expect(stopped.bodyPitchRad).toBe(0);
    for (let i = 0; i < 30; i++) {
      stopped = stepRacePhysics(
        stopped,
        { accelerate: false, brake: true, steerLeft: false, steerRight: false },
        0.05,
      );
    }
    expect(stopped.vForwardMps).toBeLessThan(-2);
    expect(stopped.gear).toBe(0);
  });

  it('produces spring-damped body roll, squat/dive pitch, and snappy counter-steer weight transfer', () => {
    let car = createGridStartState();
    // Accelerate for 3.5s -> positive rear squat pitch, zero roll, builds realistic street speed (~50 km/h)
    for (let i = 0; i < 140; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.025,
      );
    }
    expect(car.bodyPitchRad).toBeGreaterThan(0.006);
    expect(Math.abs(car.bodyRollRad)).toBeLessThan(0.001);

    // Turn left at speed -> outward right body roll (+bodyRollRad) & positive lateralG
    for (let i = 0; i < 24; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: true, steerRight: false },
        0.025,
      );
    }
    expect(car.lateralG).toBeGreaterThan(0.65);
    expect(car.bodyRollRad).toBeGreaterThan(0.02);

    // Counter-steer right under hard braking -> progressive steer reversal, nose dive, and full weighted roll transfer onto left springs
    for (let i = 0; i < 32; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: false, brake: true, steerLeft: false, steerRight: true },
        0.025,
      );
    }
    expect(car.steerAngleRad).toBeLessThan(-0.1);
    expect(car.bodyPitchRad).toBeLessThan(-0.015);
    expect(car.bodyRollRad).toBeLessThan(-0.012);
  });

  it('keeps brief high-speed steering taps calm and free of yaw jolts', () => {
    let car = createGridStartState();
    // Accelerate straight along the main straight to >120 km/h (~13.5s on stock 2.0L Lancer)
    for (let i = 0; i < 680; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.02,
      );
    }
    expect(car.speedKmh).toBeGreaterThan(120);
    const yawBeforeTap = car.yawRad;

    // Brief 120 ms left tap (6 frames at 50 Hz) + 120 ms release settle
    let maxYawAccel = 0;
    for (let i = 0; i < 6; i++) {
      const prevYawRate = car.yawRateRadPerSec;
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: true, steerRight: false },
        0.02,
      );
      maxYawAccel = Math.max(maxYawAccel, Math.abs(car.yawRateRadPerSec - prevYawRate) / 0.02);
    }
    for (let i = 0; i < 6; i++) {
      const prevYawRate = car.yawRateRadPerSec;
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.02,
      );
      maxYawAccel = Math.max(maxYawAccel, Math.abs(car.yawRateRadPerSec - prevYawRate) / 0.02);
    }

    const yawDeltaDeg = Math.abs(car.yawRad - yawBeforeTap) * (180 / Math.PI);
    expect(yawDeltaDeg).toBeGreaterThan(0.2);
    expect(yawDeltaDeg).toBeLessThan(3.5);
    expect(maxYawAccel).toBeLessThan(8.0);
    expect(car.surface).toBe('asphalt');
  });

  it('decays yaw rate smoothly with rotational inertia after releasing steering mid-corner', () => {
    let car = createGridStartState();
    // Build speed to ~80 km/h (~6.8s on stock 2.0L Lancer)
    for (let i = 0; i < 340; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.02,
      );
    }
    expect(car.speedKmh).toBeGreaterThan(75);
    // Hold left steer for 0.6s to establish steady cornering yaw rate & lateral load
    for (let i = 0; i < 30; i++) {
      car = stepRacePhysics(
        car,
        { accelerate: false, brake: false, steerLeft: true, steerRight: false },
        0.02,
      );
    }
    const peakYawRate = car.yawRateRadPerSec;
    const peakLatG = car.lateralG;
    expect(peakYawRate).toBeGreaterThan(0.45);
    expect(peakLatG).toBeGreaterThan(0.85);
    expect(peakLatG).toBeLessThan(1.25);

    // Release steering: after 60 ms (3 frames), yaw inertia carries smooth residual rotation while decaying
    for (let i = 0; i < 3; i++) {
      car = stepRacePhysics(car, { accelerate: false, brake: false, steerLeft: false, steerRight: false }, 0.02);
    }
    expect(car.yawRateRadPerSec).toBeGreaterThan(peakYawRate * 0.4);
    expect(car.yawRateRadPerSec).toBeLessThan(peakYawRate);

    // After 0.6s more of coasting straight, yaw rate settles cleanly toward zero
    for (let i = 0; i < 30; i++) {
      car = stepRacePhysics(car, { accelerate: false, brake: false, steerLeft: false, steerRight: false }, 0.02);
    }
    expect(Math.abs(car.yawRateRadPerSec)).toBeLessThan(0.08);
  });

  it('stays planted at high speed under coasting and trail-braking without spinning out', () => {
    const flatTrack = {
      totalLengthM: 10_000,
      sampleAtDistance: () => ({
        sM: 0,
        sFraction: 0.1,
        centerX: 0,
        centerY: 0,
        centerZ: 0,
        tangentX: 1,
        tangentZ: 0,
        rightX: 0,
        rightZ: 1,
        lateralOffsetM: 0,
        slopePitchRad: 0,
        curvature: 0,
        surface: 'asphalt' as const,
        beyondBarrier: false,
        barrierHalfWidthM: 9999,
      }),
      sampleNearest: (x: number, z: number) => ({
        sM: 0,
        sFraction: 0.1,
        centerX: x,
        centerY: 0,
        centerZ: z,
        tangentX: 1,
        tangentZ: 0,
        rightX: 0,
        rightZ: 1,
        lateralOffsetM: 0,
        slopePitchRad: 0,
        curvature: 0,
        surface: 'asphalt' as const,
        beyondBarrier: false,
        barrierHalfWidthM: 9999,
      }),
    } as unknown as typeof sharedCalderTrack;

    // Measure 0-100 km/h and taper above 140 km/h on flat asphalt
    let accelCar = createGridStartState(flatTrack);
    let t100 = 0;
    let t140 = 0;
    for (let i = 1; i <= 2500; i++) {
      accelCar = stepRacePhysics(
        accelCar,
        { accelerate: true, brake: false, steerLeft: false, steerRight: false },
        0.01,
        { track: flatTrack },
      );
      if (!t100 && accelCar.speedKmh >= 100) t100 = i * 0.01;
      if (!t140 && accelCar.speedKmh >= 140) t140 = i * 0.01;
    }
    expect(t100).toBeGreaterThanOrEqual(8.5);
    expect(t100).toBeLessThanOrEqual(10.2);
    expect(t140 - t100).toBeGreaterThan(7.0); // noticeable taper above 120-140 km/h

    // Coast + full right steer from 140 km/h stays planted (< 7 deg slip) and scrubs speed
    let coastCar = { ...accelCar };
    let maxCoastSlipDeg = 0;
    for (let i = 0; i < 150; i++) {
      coastCar = stepRacePhysics(
        coastCar,
        { accelerate: false, brake: false, steerLeft: false, steerRight: true },
        0.01,
        { track: flatTrack },
      );
      maxCoastSlipDeg = Math.max(maxCoastSlipDeg, Math.abs(coastCar.slipAngleRad) * (180 / Math.PI));
    }
    expect(maxCoastSlipDeg).toBeLessThan(7.0);
    expect(coastCar.speedKmh).toBeLessThan(accelCar.speedKmh - 10);

    // Hard brake + full right steer from 140 km/h never snaps into oversteer (< 7 deg slip)
    let brakeCar = { ...accelCar };
    let maxBrakeSlipDeg = 0;
    for (let i = 0; i < 150; i++) {
      brakeCar = stepRacePhysics(
        brakeCar,
        { accelerate: false, brake: true, steerLeft: false, steerRight: true },
        0.01,
        { track: flatTrack },
      );
      maxBrakeSlipDeg = Math.max(maxBrakeSlipDeg, Math.abs(brakeCar.slipAngleRad) * (180 / Math.PI));
    }
    expect(maxBrakeSlipDeg).toBeLessThan(7.0);
  });
});

describe('Lap Timer, 10-Turn Checkpoints & Corner-Cut Invalidation', () => {
  function mockCarAt(sFraction: number, lateralOffsetM = 0, vForwardMps = 34) {
    const sample = sharedCalderTrack.sampleAtDistance(sFraction * sharedCalderTrack.totalLengthM);
    const base = createGridStartState();
    return {
      ...base,
      x: sample.centerX + sample.rightX * lateralOffsetM,
      y: sample.centerY,
      z: sample.centerZ + sample.rightZ * lateralOffsetM,
      vForwardMps,
      speedKmh: Math.abs(vForwardMps) * 3.6,
      trackSample: {
        ...sample,
        lateralOffsetM,
      },
    };
  }

  it('completes a valid 10-checkpoint lap after countdown and records accurate sector splits', () => {
    const session = new RaceSessionController();
    // Advance past 5-light countdown (~3.3s)
    for (let i = 0; i < 35; i++) {
      session.update(mockCarAt(0.997, 0, 0), 0.1);
    }
    expect(session.isHeldOnGrid).toBe(false);

    // Drive smoothly around the entire loop in ~64 seconds (640 steps of 0.1s)
    let completed = null;
    for (let step = 1; step <= 645; step++) {
      const sFrac = ((step / 640) % 1);
      const res = session.update(mockCarAt(sFrac, 0.4, 35), 0.1);
      if (res.completedLap) {
        completed = res.completedLap;
        break;
      }
    }

    expect(completed).not.toBeNull();
    expect(completed!.valid).toBe(true);
    expect(completed!.isPersonalBest).toBe(true);
    expect(completed!.lapTimeMs).toBeGreaterThanOrEqual(MIN_VALID_LAP_MS);
    const sectorSum = completed!.sectorTimesMs.reduce((a, b) => a + b, 0);
    expect(Math.abs(sectorSum - completed!.lapTimeMs)).toBeLessThanOrEqual(5);
    expect(formatLapTime(completed!.lapTimeMs)).toMatch(/^01:\d\d\.\d\d$/);
    expect(formatSectorTime(21450)).toBe('21.4s');
  });

  it('keeps laps valid through off-track excursions while flagging live off-track status and still invalidating manual resets', () => {
    const session = new RaceSessionController();
    for (let i = 0; i < 35; i++) {
      session.update(mockCarAt(0.997, 0, 0), 0.1);
    }

    // Grazing curb (lateralOffset = 7.2 m < CALDER_OFFTRACK_CUT_M = 8.9 m) stays clean and on-track
    for (let i = 0; i < 10; i++) {
      const { telemetry } = session.update(mockCarAt(0.05 + i * 0.004, 7.2, 34), 0.1);
      expect(telemetry.lapValid).toBe(true);
      expect(telemetry.isOffTrack).toBe(false);
      expect(telemetry.hadOffTrack).toBe(false);
    }

    // Running wide off-track (> 8.9 m for 1.5s) flags live isOffTrack warning,
    // but still keeps lapValid = true so the lap counts!
    let lastTelemetry = null;
    for (let i = 0; i < 15; i++) {
      const { telemetry } = session.update(mockCarAt(0.10 + i * 0.004, CALDER_OFFTRACK_CUT_M + 3.0, 22), 0.1);
      lastTelemetry = telemetry;
    }
    expect(lastTelemetry!.isOffTrack).toBe(true);
    expect(lastTelemetry!.hadOffTrack).toBe(true);
    expect(lastTelemetry!.lapValid).toBe(true);

    // Rejoining asphalt clears live isOffTrack while keeping lap valid
    const rejoined = session.update(mockCarAt(0.17, 0.5, 32), 0.1).telemetry;
    expect(rejoined.isOffTrack).toBe(false);
    expect(rejoined.hadOffTrack).toBe(true);
    expect(rejoined.lapValid).toBe(true);

    // Finish the rest of the lap (~60s total) and confirm it completes as a valid lap
    let completed = null;
    for (let step = 110; step <= 650; step++) {
      const sFrac = ((step / 640) % 1);
      const res = session.update(mockCarAt(sFrac, 0.5, 35), 0.1);
      if (res.completedLap) {
        completed = res.completedLap;
        break;
      }
    }
    expect(completed).not.toBeNull();
    expect(completed!.valid).toBe(true);
    expect(completed!.isPersonalBest).toBe(true);

    // Manual track reset on the next lap still invalidates that lap
    session.invalidateCurrentLap('TRACK RESET');
    const afterReset = session.update(mockCarAt(0.05, 0, 20), 0.1).telemetry;
    expect(afterReset.lapValid).toBe(false);
    expect(afterReset.invalidReason).toBe('TRACK RESET');
  });

  it('blocks lap completion if checkpoints are skipped', () => {
    const session = new RaceSessionController();
    for (let i = 0; i < 35; i++) {
      session.update(mockCarAt(0.997, 0, 0), 0.1);
    }
    // Jump straight from 0.90 -> 0.02 without passing Turns 1-10
    session.update(mockCarAt(0.90, 0, 35), 0.1);
    const res = session.update(mockCarAt(0.02, 0, 35), 0.1);
    expect(res.completedLap).toBeNull();
  });
});

describe('Firebase Leaderboard Validation & Security Rules Alignment', () => {
  it('formats Showroom plates strictly matching firestore.rules regex', () => {
    const samples = ['melb 13', '---abc', '!!!', 'CJ-2013!!', 'TOOLONGPLATE99', '  7  '];
    for (const raw of samples) {
      const formatted = formatPlateForLeaderboard(raw);
      expect(LEADERBOARD_PLATE_REGEX.test(formatted)).toBe(true);
    }
    expect(formatPlateForLeaderboard('---')).toBe('LANCER');
    expect(formatPlateForLeaderboard('melb 13')).toBe('MELB 13');
  });

  it('enforces client-side bounds mirroring firestore.rules', () => {
    // Valid submission passes
    expect(
      validateScoreSubmission({
        plate: 'MELB 13',
        lapTimeMs: 63_410,
        sectorTimesMs: [21_400, 19_810, 22_200],
        paintId: 'blue',
        stripeId: 'double',
        isBrick: false,
      }),
    ).toBeNull();

    // Cheated sub-50s time rejected (floor is 50.0s, slightly below the 52.69s record)
    expect(
      validateScoreSubmission({
        plate: 'HACK 01',
        lapTimeMs: 49_500,
        sectorTimesMs: [16_500, 16_500, 16_500],
        paintId: 'red',
        stripeId: 'none',
        isBrick: false,
      }),
    ).not.toBeNull();

    // Exact 50.0s boundary accepted
    expect(
      validateScoreSubmission({
        plate: 'FAST 50',
        lapTimeMs: 50_000,
        sectorTimesMs: [16_600, 16_700, 16_700],
        paintId: 'blue',
        stripeId: 'none',
        isBrick: true,
      }),
    ).toBeNull();

    // Mismatched sector sum rejected
    expect(
      validateScoreSubmission({
        plate: 'MELB 13',
        lapTimeMs: 65_000,
        sectorTimesMs: [15_000, 15_000, 15_000],
        paintId: 'blue',
        stripeId: 'none',
        isBrick: true,
      }),
    ).not.toBeNull();
  });

  it('tracks monotonic local personal bests cleanly when Firebase config is absent', async () => {
    const svc = new CalderLeaderboardService(new NativeFirebaseClient(null));
    expect(svc.isCloudEnabled).toBe(false);

    const first = await svc.submitLap({
      plate: 'VIC 88',
      lapTimeMs: 66_500,
      sectorTimesMs: [22_500, 21_500, 22_500],
      paintId: 'blue',
      stripeId: 'single',
      isBrick: false,
    });
    expect(first.isNewBest).toBe(true);
    expect(first.entry.plate).toBe('VIC 88');

    const slower = await svc.submitLap({
      plate: 'VIC 88',
      lapTimeMs: 69_000,
      sectorTimesMs: [23_000, 23_000, 23_000],
      paintId: 'blue',
      stripeId: 'single',
      isBrick: false,
    });
    expect(slower.isNewBest).toBe(false);
    expect(slower.entry.lapTimeMs).toBe(66_500);

    const faster = await svc.submitLap({
      plate: 'EVO 13',
      lapTimeMs: 62_900,
      sectorTimesMs: [21_200, 20_400, 21_300],
      paintId: 'red',
      stripeId: 'double',
      isBrick: true,
    });
    expect(faster.isNewBest).toBe(true);
    expect(faster.entry.lapTimeMs).toBe(62_900);
    expect(faster.entry.isBrick).toBe(true);

    // Every clean lap is recorded newest-first in local lap history with PB flags
    expect(svc.lapHistory).toHaveLength(3);
    expect(svc.lapHistory[0].lapTimeMs).toBe(62_900);
    expect(svc.lapHistory[0].wasNewBest).toBe(true);
    expect(svc.lapHistory[1].lapTimeMs).toBe(69_000);
    expect(svc.lapHistory[1].wasNewBest).toBe(false);
    expect(svc.lapHistory[2].lapTimeMs).toBe(66_500);
    expect(svc.lapHistory[2].wasNewBest).toBe(true);
  });

  it('builds closed and partial track ribbons with upward-facing (+Y) normals', () => {
    const asphaltGeom = buildClosedTrackRibbon(-CALDER_HALF_WIDTH_M, CALDER_HALF_WIDTH_M, 0, 14);
    const asphaltNormals = asphaltGeom.getAttribute('normal');
    expect(asphaltNormals.count).toBeGreaterThan(200);
    for (let i = 0; i < asphaltNormals.count; i++) {
      expect(asphaltNormals.getY(i)).toBeGreaterThan(0.9);
    }

    const curbGeom = buildPartialRibbon(60, 75, CALDER_HALF_WIDTH_M - 0.15, CALDER_HALF_WIDTH_M + 1.4, 0.02, 2.2);
    const curbNormals = curbGeom.getAttribute('normal');
    expect(curbNormals.count).toBeGreaterThan(10);
    for (let i = 0; i < curbNormals.count; i++) {
      expect(curbNormals.getY(i)).toBeGreaterThan(0.9);
    }
  });

  it('verifies firestore.rules contains all mandatory security invariants', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('match /calder_scores/{uid}');
    expect(rules).toContain('request.auth.uid == uid');
    expect(rules).toContain('allow get: if isOwner(uid);');
    expect(rules).toContain('request.query.limit <= 50');
    expect(rules).toContain('allow delete: if false;');
    expect(rules).toContain('data.updatedAt == request.time');
    expect(rules).toContain('hasOnly');
    expect(rules).toContain('^[A-Z0-9][A-Z0-9 -]{0,7}$');
    expect(rules).toContain('50000');
    expect(rules).toContain("'isBrick'");
    expect(rules.toLowerCase()).not.toContain('lego');
  });

  it('ships all Nano Banana environment textures and keeps infield knolls clear of track barriers', () => {
    const expectedTextures = [
      'endless_road_asphalt.jpg',
      'calder_track_asphalt.jpg',
      'calder_drag_concrete.jpg',
      'calder_infield_grass.jpg',
      'calder_paddock_tarmac.jpg',
      'calder_gravel_trap.jpg',
      'calder_gantry_banner.jpg',
      'calder_pit_garage.jpg',
      'coastal_sandstone_cliff.jpg',
      'eucalyptus_foliage.jpg',
      'coastal_ocean_waves.jpg',
      'armco_barrier_triple.jpg',
      'armco_guardrail_single.jpg',
      'calder_board_calder.jpg',
      'calder_board_thunderdome.jpg',
      'calder_board_national.jpg',
      'calder_board_safety.jpg',
    ];
    for (const file of expectedTextures) {
      const fullPath = path.resolve(process.cwd(), 'public', 'textures', file);
      expect(fs.existsSync(fullPath), `missing texture ${file}`).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(10_000);
    }

    const infieldKnolls = [
      { x: 175, z: 58, botR: 40, sx: 1.82, sz: 0.7, rotY: -0.08 },
      { x: 325, z: 42, botR: 28, sx: 1.65, sz: 0.62, rotY: 0.14 },
      { x: 488, z: 43, botR: 25, sx: 1.45, sz: 0.72, rotY: -0.18 },
      { x: -215, z: 76, botR: 44, sx: 1.85, sz: 0.82, rotY: 0.16 },
      { x: -342, z: 55, botR: 28, sx: 1.35, sz: 0.82, rotY: -0.22 },
    ];
    for (const k of infieldKnolls) {
      for (let a = 0; a < 32; a++) {
        const th = (a / 32) * Math.PI * 2;
        const lx = Math.cos(th) * k.botR * k.sx;
        const lz = Math.sin(th) * k.botR * k.sz;
        const wx = k.x + lx * Math.cos(k.rotY) + lz * Math.sin(k.rotY);
        const wz = k.z - lx * Math.sin(k.rotY) + lz * Math.cos(k.rotY);
        const sample = sharedCalderTrack.sampleNearest(wx, wz);
        expect(Math.abs(sample.lateralOffsetM)).toBeGreaterThan(CALDER_BARRIER_HALF_WIDTH_M + 2.0);
      }
    }
  });

  it('mounts sign posts strictly behind sign front faces on Calder Park and Endless Highway', () => {
    // Calder Park 200/150/100/50m brake boards (-X is front oncoming face)
    const brakeFrontX = CALDER_BRAKE_BOARD_LAYOUT.signCenterX - CALDER_BRAKE_BOARD_LAYOUT.signDepthX * 0.5;
    const brakeBackX = CALDER_BRAKE_BOARD_LAYOUT.signCenterX + CALDER_BRAKE_BOARD_LAYOUT.signDepthX * 0.5;
    const brakePostFrontX = CALDER_BRAKE_BOARD_LAYOUT.postCenterX - CALDER_BRAKE_BOARD_LAYOUT.postDepthX * 0.5;
    const brakePostBottomY = CALDER_BRAKE_BOARD_LAYOUT.postCenterY - CALDER_BRAKE_BOARD_LAYOUT.postHeight * 0.5;
    expect(brakePostFrontX).toBeGreaterThan(brakeFrontX + 0.05);
    expect(brakePostFrontX).toBeLessThanOrEqual(brakeBackX);
    expect(brakePostBottomY).toBeLessThan(-0.15);

    // Calder Park drag-strip Christmas tree (-X is front face with staging bulbs)
    const xmasFrontX = CALDER_XMAS_TREE_LAYOUT.panelCenterX - CALDER_XMAS_TREE_LAYOUT.panelDepthX * 0.5;
    const xmasBackX = CALDER_XMAS_TREE_LAYOUT.panelCenterX + CALDER_XMAS_TREE_LAYOUT.panelDepthX * 0.5;
    const xmasMastFrontX = CALDER_XMAS_TREE_LAYOUT.mastCenterX - CALDER_XMAS_TREE_LAYOUT.mastDepthX * 0.5;
    expect(xmasMastFrontX).toBeGreaterThan(xmasFrontX + 0.08);
    expect(xmasMastFrontX).toBeLessThanOrEqual(xmasBackX);

    // Endless Highway B100 green directional signs (-X faces oncoming drivers)
    const hwyFrontX = ENDLESS_HIGHWAY_SIGN_LAYOUT.boardCenterX - ENDLESS_HIGHWAY_SIGN_LAYOUT.boardDepthX * 0.5;
    const hwyBackX = ENDLESS_HIGHWAY_SIGN_LAYOUT.boardCenterX + ENDLESS_HIGHWAY_SIGN_LAYOUT.boardDepthX * 0.5;
    const hwyPostFrontX = ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterX - ENDLESS_HIGHWAY_SIGN_LAYOUT.postRadius;
    const hwyPostBottomY =
      ENDLESS_HIGHWAY_SIGN_LAYOUT.postCenterY - ENDLESS_HIGHWAY_SIGN_LAYOUT.postHeight * 0.5;
    expect(hwyPostFrontX).toBeGreaterThan(hwyFrontX + 0.05);
    expect(hwyPostFrontX).toBeLessThanOrEqual(hwyBackX);
    expect(hwyPostBottomY).toBeLessThan(-0.02);
  });

  it('builds a contoured terrain heightfield and tucked shoulder skirts that ground the elevated track without poking through asphalt or paddock', () => {
    for (const isMobile of [false, true]) {
      const terrain = buildCalderTerrainGeometry(isMobile);
      const pos = terrain.getAttribute('position');
      const norm = terrain.getAttribute('normal');
      expect(pos.count).toBeGreaterThan(2000);

      let maxTerrainY = -Infinity;
      let minTerrainY = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        expect(Number.isFinite(y)).toBe(true);
        expect(norm.getY(i)).toBeGreaterThan(0.45);
        if (y > maxTerrainY) maxTerrainY = y;
        if (y < minTerrainY) minTerrainY = y;
      }
      expect(minTerrainY).toBeCloseTo(CALDER_TERRAIN_BASE_Y, 3);
      // Terrain must rise up to support the +7 m Turn 2-5 hill section
      expect(maxTerrainY).toBeGreaterThan(5.5);
      terrain.dispose();
    }

    // Terrain stays strictly below every asphalt segment while rising just outside Turn 4 barrier
    for (const seg of sharedCalderTrack.segments) {
      for (const lat of [-CALDER_HALF_WIDTH_M, 0, CALDER_HALF_WIDTH_M]) {
        const wx = seg.ax + seg.rx * lat;
        const wz = seg.az + seg.rz * lat;
        expect(sampleCalderTerrainY(wx, wz)).toBeLessThan(seg.ay - 0.15);
      }
    }

    const t4 = sharedCalderTrack.sampleAtDistance(CALDER_TURNS[3].sFraction * sharedCalderTrack.totalLengthM);
    const t4OutsideTerrain = sampleCalderTerrainY(
      t4.centerX + t4.rightX * (CALDER_BARRIER_HALF_WIDTH_M + 2.0),
      t4.centerZ + t4.rightZ * (CALDER_BARRIER_HALF_WIDTH_M + 2.0),
    );
    expect(t4OutsideTerrain).toBeGreaterThan(5.5);

    // Paddock hardstand (topY = -0.32) & pit lane apron (topY = -0.06) remain strictly clear of terrain
    for (let x = -113; x <= 97; x += 6) {
      for (let z = 22; z <= 78; z += 6) {
        expect(sampleCalderTerrainY(x, z)).toBeLessThan(-0.45);
      }
    }
    for (let x = -58; x <= 98; x += 6) {
      for (let z = 14; z <= 27; z += 3) {
        expect(sampleCalderTerrainY(x, z)).toBeLessThan(-0.2);
      }
    }

    // Far horizon plain remains at base elevation (-1.6 m)
    expect(sampleCalderTerrainY(-900, -900)).toBeCloseTo(CALDER_TERRAIN_BASE_Y, 5);
    expect(sampleCalderTerrainY(1200, 1200)).toBeCloseTo(CALDER_TERRAIN_BASE_Y, 5);

    // Tucked left & right grass skirts dive cleanly below the terrain surface along their entire outer lip
    for (const side of [-1, 1] as const) {
      const skirt = buildTuckedShoulderRibbon(side, 18);
      const pos = skirt.getAttribute('position');
      const norm = skirt.getAttribute('normal');
      const outerCol = side === 1 ? 2 : 0;
      const innerCol = side === 1 ? 0 : 2;
      const steps = pos.count / 3;
      expect(steps).toBeGreaterThan(500);
      for (let s = 0; s < steps; s++) {
        const innerIdx = s * 3 + innerCol;
        const outerIdx = s * 3 + outerCol;
        expect(norm.getY(innerIdx)).toBeGreaterThan(0.9);
        expect(norm.getY(outerIdx)).toBeGreaterThan(0.1);
        const ox = pos.getX(outerIdx);
        const oy = pos.getY(outerIdx);
        const oz = pos.getZ(outerIdx);
        expect(oy).toBeLessThan(sampleCalderTerrainY(ox, oz) - 0.25);
      }
      skirt.dispose();
    }
  });
});
