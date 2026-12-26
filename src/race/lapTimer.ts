import type { CompletedLapEvent, RacePhase, RaceTelemetry } from '../types.ts';
import {
  CALDER_OFFTRACK_CUT_M,
  CALDER_SECTOR_FRACTIONS,
  CALDER_TURNS,
} from './calderParkTrackData.ts';
import type { RaceCarState } from './racePhysics.ts';

/**
 * Physical sanity bounds matching Firestore Security Rules:
 * Calibrated below Calder Park National Circuit's 52.69s outright race lap record.
 */
export const MIN_VALID_LAP_MS = 50_000;
export const MAX_VALID_LAP_MS = 600_000;
export const MIN_VALID_SECTOR_MS = 10_000;
export const MAX_VALID_SECTOR_MS = 250_000;

const LIGHT_STEP_SEC = 0.55;
const LIGHTS_OUT_HOLD_SEC = 0.45;

export class RaceSessionController {
  private phase: RacePhase = 'countdown';
  private countdownElapsedSec = 0;
  private goBannerRemainingSec = 0;

  private lapNumber = 1;
  private lapStarted = false;
  private currentLapMs = 0;
  private bestLapMs: number | null = null;
  private lastLapMs: number | null = null;

  private lapValid = true;
  private invalidReason: string | null = null;
  private isOffTrack = false;
  private hadOffTrack = false;

  private prevSFraction = 0.997;
  private nextCheckpointIdx = 0;
  private currentSector: 1 | 2 | 3 = 1;
  private sectorStartMs = 0;
  private sectorTimesMs: [number | null, number | null, number | null] = [null, null, null];
  private bestSectorTimesMs: [number | null, number | null, number | null] = [null, null, null];

  public resetSession(preservePersonalBest = true): void {
    this.phase = 'countdown';
    this.countdownElapsedSec = 0;
    this.goBannerRemainingSec = 0;
    this.lapNumber = 1;
    this.lapStarted = false;
    this.currentLapMs = 0;
    this.lastLapMs = null;
    if (!preservePersonalBest) {
      this.bestLapMs = null;
      this.bestSectorTimesMs = [null, null, null];
    }
    this.lapValid = true;
    this.invalidReason = null;
    this.isOffTrack = false;
    this.hadOffTrack = false;
    this.prevSFraction = 0.997;
    this.nextCheckpointIdx = 0;
    this.currentSector = 1;
    this.sectorStartMs = 0;
    this.sectorTimesMs = [null, null, null];
  }

  public setKnownPersonalBest(bestMs: number | null): void {
    if (bestMs !== null && (this.bestLapMs === null || bestMs < this.bestLapMs)) {
      this.bestLapMs = bestMs;
    }
  }

  public get isHeldOnGrid(): boolean {
    return this.phase === 'countdown';
  }

  public get countdownLights(): number {
    if (this.phase !== 'countdown') return 0;
    const lights = Math.min(5, Math.floor(this.countdownElapsedSec / LIGHT_STEP_SEC) + 1);
    return lights;
  }

  public invalidateCurrentLap(reason: string): void {
    if (!this.lapStarted) return;
    this.lapValid = false;
    this.invalidReason = reason;
  }

  /**
   * Advances countdown, ordered 10-turn checkpoints, 3 sector splits,
   * forgiving off-track detection (natural gravel/grass slowdown applies without
   * discarding the lap), and start/finish crossing.
   */
  public update(
    car: RaceCarState,
    dtSeconds: number,
  ): { telemetry: RaceTelemetry; completedLap: CompletedLapEvent | null } {
    const dt = Math.min(Math.max(dtSeconds, 0), 0.1);
    let completedLap: CompletedLapEvent | null = null;

    if (this.phase === 'countdown') {
      this.countdownElapsedSec += dt;
      const totalCountdown = LIGHT_STEP_SEC * 5 + LIGHTS_OUT_HOLD_SEC;
      if (this.countdownElapsedSec >= totalCountdown) {
        this.phase = 'racing';
        this.goBannerRemainingSec = 1.25;
        this.lapStarted = true;
        this.currentLapMs = 0;
        this.sectorStartMs = 0;
        this.prevSFraction = car.trackSample.sFraction;
      }
    } else {
      if (this.goBannerRemainingSec > 0) {
        this.goBannerRemainingSec = Math.max(0, this.goBannerRemainingSec - dt);
      }

      this.currentLapMs += dt * 1000;
      const sNow = car.trackSample.sFraction;
      const sPrev = this.prevSFraction;

      // 1. Forgiving track-limits tracking: show live OFF-TRACK feedback when running wide onto
      // grass/gravel, while still counting the lap (natural off-track drag/grip loss is the penalty).
      const absLat = Math.abs(car.trackSample.lateralOffsetM);
      this.isOffTrack = absLat > CALDER_OFFTRACK_CUT_M;
      if (this.isOffTrack) {
        this.hadOffTrack = true;
      }

      // 2. Monotonic ordered checkpoints across all 10 Calder Park turns
      if (this.nextCheckpointIdx < CALDER_TURNS.length) {
        const targetS = CALDER_TURNS[this.nextCheckpointIdx].sFraction;
        if (crossedForward(sPrev, sNow, targetS)) {
          this.nextCheckpointIdx += 1;
        }
      }

      // 3. Sector 1 & Sector 2 timing splits
      if (
        this.currentSector === 1 &&
        this.nextCheckpointIdx >= 3 &&
        crossedForward(sPrev, sNow, CALDER_SECTOR_FRACTIONS[0])
      ) {
        const s1Ms = Math.round(this.currentLapMs - this.sectorStartMs);
        this.sectorTimesMs[0] = s1Ms;
        if (this.lapValid && (this.bestSectorTimesMs[0] === null || s1Ms < this.bestSectorTimesMs[0])) {
          this.bestSectorTimesMs[0] = s1Ms;
        }
        this.sectorStartMs = this.currentLapMs;
        this.currentSector = 2;
      } else if (
        this.currentSector === 2 &&
        this.nextCheckpointIdx >= 7 &&
        crossedForward(sPrev, sNow, CALDER_SECTOR_FRACTIONS[1])
      ) {
        const s2Ms = Math.round(this.currentLapMs - this.sectorStartMs);
        this.sectorTimesMs[1] = s2Ms;
        if (this.lapValid && (this.bestSectorTimesMs[1] === null || s2Ms < this.bestSectorTimesMs[1])) {
          this.bestSectorTimesMs[1] = s2Ms;
        }
        this.sectorStartMs = this.currentLapMs;
        this.currentSector = 3;
      }

      // 4. Start/Finish line wrap (only completes a lap when moving forward after all 10 turns!)
      const wrappedFinish = sPrev > 0.82 && sNow < 0.18 && car.vForwardMps > 0.5;
      if (wrappedFinish && this.nextCheckpointIdx >= CALDER_TURNS.length) {
        const totalLapMs = Math.round(this.currentLapMs);
        const s1 = this.sectorTimesMs[0] ?? Math.round(totalLapMs * 0.36);
        const s2 = this.sectorTimesMs[1] ?? Math.round(totalLapMs * 0.34);
        const s3 = Math.max(0, totalLapMs - s1 - s2);
        const finalSectors: [number, number, number] = [s1, s2, s3];

        const passesSanity =
          this.lapValid &&
          totalLapMs >= MIN_VALID_LAP_MS &&
          totalLapMs <= MAX_VALID_LAP_MS &&
          finalSectors.every((s) => s >= MIN_VALID_SECTOR_MS && s <= MAX_VALID_SECTOR_MS) &&
          Math.abs(s1 + s2 + s3 - totalLapMs) <= 250;

        if (passesSanity && (this.bestSectorTimesMs[2] === null || s3 < this.bestSectorTimesMs[2])) {
          this.bestSectorTimesMs[2] = s3;
        }

        const isPersonalBest =
          passesSanity && (this.bestLapMs === null || totalLapMs < this.bestLapMs);
        if (isPersonalBest) {
          this.bestLapMs = totalLapMs;
        }
        this.lastLapMs = totalLapMs;

        completedLap = {
          lapNumber: this.lapNumber,
          lapTimeMs: totalLapMs,
          sectorTimesMs: finalSectors,
          valid: passesSanity,
          invalidReason: passesSanity ? null : (this.invalidReason ?? 'OUT OF BOUNDS'),
          isPersonalBest,
        };

        // Start next flying lap cleanly
        this.lapNumber += 1;
        this.currentLapMs = 0;
        this.sectorStartMs = 0;
        this.currentSector = 1;
        this.sectorTimesMs = [null, null, null];
        this.nextCheckpointIdx = 0;
        this.lapValid = true;
        this.invalidReason = null;
        this.isOffTrack = false;
        this.hadOffTrack = false;
      }

      this.prevSFraction = sNow;
    }

    const countdownLights = this.countdownLights;
    const countdownLabel =
      this.phase === 'countdown'
        ? countdownLights >= 5
          ? 'HOLD ON GRID'
          : 'LIGHTS...'
        : this.goBannerRemainingSec > 0
          ? 'GO!'
          : '';

    const nextTurnNum =
      this.nextCheckpointIdx < CALDER_TURNS.length
        ? CALDER_TURNS[this.nextCheckpointIdx].num
        : 1;

    const telemetry: RaceTelemetry = {
      phase: this.phase,
      countdownLights,
      countdownLabel,
      speedKmh: car.speedKmh,
      gear: car.gear,
      rpm: car.rpm,
      steerAngleRad: car.steerAngleRad,
      slipAngleRad: car.slipAngleRad,
      isBraking: car.isBraking,
      surface: car.surface,
      worldX: car.x,
      worldY: car.y,
      worldZ: car.z,
      yawRad: car.yawRad,
      sFraction: car.trackSample.sFraction,
      lapNumber: this.lapNumber,
      currentLapMs: Math.round(this.currentLapMs),
      bestLapMs: this.bestLapMs,
      lastLapMs: this.lastLapMs,
      lapValid: this.lapValid,
      invalidReason: this.invalidReason,
      isOffTrack: this.isOffTrack,
      hadOffTrack: this.hadOffTrack,
      currentSector: this.currentSector,
      sectorTimesMs: [...this.sectorTimesMs] as [number | null, number | null, number | null],
      bestSectorTimesMs: [...this.bestSectorTimesMs] as [number | null, number | null, number | null],
      nextTurnNum,
      checkpointsPassed: this.nextCheckpointIdx,
      barrierImpact: car.barrierImpact ?? 0,
    };

    return { telemetry, completedLap };
  }
}

/**
 * Checks whether s progressed forward across targetS in (0, 1) without counting backwards wraps.
 */
function crossedForward(sPrev: number, sNow: number, targetS: number): boolean {
  // Ignore start/finish wraparound jump (e.g., 0.99 -> 0.01) for interior checkpoints
  if (Math.abs(sNow - sPrev) > 0.35) {
    return false;
  }
  return sPrev < targetS && sNow >= targetS;
}

export function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '--:--.--';
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatSectorTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '--.-s';
  return `${(ms / 1000).toFixed(1)}s`;
}
