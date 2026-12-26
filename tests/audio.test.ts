import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_PREFS_STORAGE_KEY,
  DEFAULT_AUDIO_PREFERENCES,
  clampVolume,
  loadAudioPreferences,
  saveAudioPreferences,
} from '../src/audio/audioPreferences.ts';
import { AudioManager } from '../src/audio/AudioManager.ts';
import { computeTireScreechIntensity } from '../src/audio/CarSfxSynth.ts';
import { MusicPlayer, MODE_TRACK_URLS } from '../src/audio/MusicPlayer.ts';
import { createGridStartState, stepRacePhysics } from '../src/race/racePhysics.ts';
import { sharedCalderTrack } from '../src/race/calderParkTrackData.ts';
import type { RaceTelemetry } from '../src/types.ts';

function createMockAudioParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

function createMockAudioContext() {
  const startedSources: Array<{ loop: boolean; stop: ReturnType<typeof vi.fn> }> = [];
  const startedOscillators: Array<{ type: string; frequency: ReturnType<typeof createMockAudioParam> }> = [];

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 10,
    sampleRate: 44100,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createGain: vi.fn(() => ({
      gain: createMockAudioParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: createMockAudioParam(1000),
      Q: createMockAudioParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: createMockAudioParam(-10),
      knee: createMockAudioParam(18),
      ratio: createMockAudioParam(4),
      attack: createMockAudioParam(0.005),
      release: createMockAudioParam(0.12),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createWaveShaper: vi.fn(() => ({
      curve: null,
      oversample: 'none',
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine',
        frequency: createMockAudioParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      startedOscillators.push(osc);
      return osc;
    }),
    createBuffer: vi.fn((channels: number, length: number) => ({
      numberOfChannels: channels,
      length,
      getChannelData: vi.fn(() => new Float32Array(length)),
    })),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as unknown,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      startedSources.push(src);
      return src;
    }),
    decodeAudioData: vi.fn(async () => ({ duration: 90 }) as AudioBuffer),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    startedSources,
    startedOscillators,
  };
}

function makeRaceTelemetry(overrides: Partial<RaceTelemetry> = {}): RaceTelemetry {
  return {
    phase: 'racing',
    countdownLights: 0,
    countdownLabel: '',
    speedKmh: 95,
    gear: 3,
    rpm: 4200,
    steerAngleRad: 0,
    slipAngleRad: 0.02,
    isBraking: false,
    surface: 'asphalt',
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    yawRad: 0,
    sFraction: 0.25,
    lapNumber: 1,
    currentLapMs: 12000,
    bestLapMs: null,
    lastLapMs: null,
    lapValid: true,
    invalidReason: null,
    isOffTrack: false,
    hadOffTrack: false,
    currentSector: 1,
    sectorTimesMs: [null, null, null],
    bestSectorTimesMs: [null, null, null],
    nextTurnNum: 1,
    checkpointsPassed: 0,
    barrierImpact: 0,
    ...overrides,
  };
}

describe('Audio Preferences Storage', () => {
  it('clamps volumes, handles malformed JSON, and round-trips through storage', () => {
    expect(clampVolume(1.5, 0.5)).toBe(1);
    expect(clampVolume(-0.2, 0.5)).toBe(0);
    expect(clampVolume(Number.NaN, 0.5)).toBe(0.5);

    const backing = new Map<string, string>();
    const storage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    expect(loadAudioPreferences(storage)).toEqual(DEFAULT_AUDIO_PREFERENCES);

    backing.set(AUDIO_PREFS_STORAGE_KEY, '{broken json');
    expect(loadAudioPreferences(storage)).toEqual(DEFAULT_AUDIO_PREFERENCES);

    saveAudioPreferences({ muted: true, musicVolume: 1.8, sfxVolume: -0.5 }, storage);
    expect(loadAudioPreferences(storage)).toEqual({
      muted: true,
      musicVolume: 1,
      sfxVolume: 0,
    });
  });
});

describe('MusicPlayer Resilience & Crossfading', () => {
  it('gracefully no-ops when a track returns null (404) and plays/crossfades when audio is available', async () => {
    const { ctx, startedSources } = createMockAudioContext();
    const dest = ctx.createGain();

    const fetchMock = vi.fn(async (url: string) => {
      if (url === MODE_TRACK_URLS.showroom) return null;
      return new ArrayBuffer(64);
    });

    const player = new MusicPlayer(ctx, dest, fetchMock);

    // Missing showroom.mp3 should not throw
    await expect(player.playMode('showroom')).resolves.toBeUndefined();
    expect(player.currentMode).toBeNull();

    // Available highway.mp3 starts looping playback
    await player.playMode('highway');
    expect(player.currentMode).toBe('highway');
    expect(startedSources).toHaveLength(1);
    expect(startedSources[0].loop).toBe(true);

    // Switching to race crossfades and schedules stop on previous source
    await player.playMode('race');
    expect(player.currentMode).toBe('race');
    expect(startedSources).toHaveLength(2);
    expect(startedSources[0].stop).toHaveBeenCalledTimes(1);

    player.dispose();
  });
});

describe('AudioManager Race Event Edge Detection', () => {
  it('fires countdown tones, GO tone, gear shift blips, sector chimes, and debounced barrier impacts', () => {
    const { ctx, startedOscillators } = createMockAudioContext();
    const backing = new Map<string, string>();
    const storage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    const mgr = new AudioManager({
      createContext: () => ctx,
      fetchAudio: async () => null,
      storage,
    });

    mgr.unlock();
    // Initial oscillators: 3 engine voices + 2 tire screech oscillators + 1 curb LFO = 6
    const baseOscCount = startedOscillators.length;
    expect(baseOscCount).toBe(6);

    mgr.setMode('race');

    // Countdown lights 1 -> 2 -> GO!
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'countdown', countdownLights: 1, speedKmh: 0, gear: 1 }), 1000);
    expect(startedOscillators.length).toBe(baseOscCount + 1);

    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'countdown', countdownLights: 1, speedKmh: 0, gear: 1 }), 1050);
    expect(startedOscillators.length).toBe(baseOscCount + 1); // same light, no duplicate beep

    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'countdown', countdownLights: 2, speedKmh: 0, gear: 1 }), 1500);
    expect(startedOscillators.length).toBe(baseOscCount + 2);

    // Lights out -> GO! (2 layered tones)
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', countdownLights: 0, gear: 1 }), 2500);
    const afterGoCount = startedOscillators.length;
    expect(afterGoCount).toBe(baseOscCount + 4);

    // Upshift 1 -> 2 adds 1 shift blip oscillator
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', gear: 2 }), 2600);
    expect(startedOscillators.length).toBe(afterGoCount + 1);

    // Sector 1 -> 2 adds 2 chime tones
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', gear: 2, currentSector: 2 }), 3000);
    const afterSectorCount = startedOscillators.length;
    expect(afterSectorCount).toBe(afterGoCount + 3);

    // Barrier impact fires once and debounces rapid follow-up within 150ms
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', gear: 2, currentSector: 2, barrierImpact: 0.7 }), 4000);
    expect(startedOscillators.length).toBe(afterSectorCount + 1);
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', gear: 2, currentSector: 2, barrierImpact: 0.7 }), 4050);
    expect(startedOscillators.length).toBe(afterSectorCount + 1); // debounced
    mgr.updateRaceTelemetry(makeRaceTelemetry({ phase: 'racing', gear: 2, currentSector: 2, barrierImpact: 0.7 }), 4200);
    expect(startedOscillators.length).toBe(afterSectorCount + 2);

    // Mute toggle persists
    expect(mgr.toggleMuted()).toBe(true);
    expect(loadAudioPreferences(storage).muted).toBe(true);

    mgr.dispose();
  });

  it('reports barrierImpact > 0 on wall deflection and 0 on clean asphalt', () => {
    const start = createGridStartState();
    const clean = stepRacePhysics(
      start,
      { accelerate: true, brake: false, steerLeft: false, steerRight: false },
      0.02,
    );
    expect(clean.barrierImpact).toBe(0);

    // Place car right outside the right barrier moving outward so deflection triggers
    const sample = sharedCalderTrack.sampleAtDistance(100);
    const hittingWall = {
      ...start,
      x: sample.centerX + sample.rightX * (sample.barrierHalfWidthM + 0.5),
      z: sample.centerZ + sample.rightZ * (sample.barrierHalfWidthM + 0.5),
      vx: sample.rightX * 12,
      vz: sample.rightZ * 12,
      vForwardMps: 0,
      vLateralMps: 12,
      trackSample: sample,
    };
    const deflected = stepRacePhysics(
      hittingWall,
      { accelerate: false, brake: false, steerLeft: false, steerRight: false },
      0.02,
    );
    expect(deflected.barrierImpact).toBeGreaterThan(0.2);
  });

  it('ships all 3 Lyria MP3 soundtrack tracks in public/audio/', () => {
    for (const file of ['showroom.mp3', 'highway.mp3', 'calder_race.mp3']) {
      const fullPath = path.resolve(process.cwd(), 'public', 'audio', file);
      expect(fs.existsSync(fullPath), `missing soundtrack ${file}`).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(500_000);
    }
  });

  it('triggers tyre screech cleanly on high-speed braking and turning, and stays silent at low speed or off-road', () => {
    // Low-speed braking or straight cruising -> silent
    expect(
      computeTireScreechIntensity({
        speedKmh: 30,
        isBraking: true,
        steerAngleRad: 0.2,
        slipAngleRad: 0.05,
        surface: 'asphalt',
      }),
    ).toBe(0);
    expect(
      computeTireScreechIntensity({
        speedKmh: 130,
        isBraking: false,
        steerAngleRad: 0.01,
        slipAngleRad: 0.01,
        surface: 'asphalt',
      }),
    ).toBe(0);

    // High-speed braking -> audible moderate screech
    const highBrake = computeTireScreechIntensity({
      speedKmh: 120,
      isBraking: true,
      steerAngleRad: 0,
      slipAngleRad: 0,
      surface: 'asphalt',
    });
    expect(highBrake).toBeGreaterThan(0.4);
    expect(highBrake).toBeLessThanOrEqual(0.75);

    // High-speed turning -> audible screech even with planted FWD slip (< 5 deg)
    const highTurn = computeTireScreechIntensity({
      speedKmh: 115,
      isBraking: false,
      steerAngleRad: 0.09,
      slipAngleRad: 0.06,
      surface: 'asphalt',
    });
    expect(highTurn).toBeGreaterThan(0.3);

    // High-speed trail-braking (braking + turning) -> strongest screech
    const trailBrake = computeTireScreechIntensity({
      speedKmh: 125,
      isBraking: true,
      steerAngleRad: 0.09,
      slipAngleRad: 0.07,
      surface: 'asphalt',
    });
    expect(trailBrake).toBeGreaterThan(highBrake);
    expect(trailBrake).toBeGreaterThan(highTurn);

    // Off-track gravel/grass -> no tarmac screech
    expect(
      computeTireScreechIntensity({
        speedKmh: 90,
        isBraking: true,
        steerAngleRad: 0.15,
        slipAngleRad: 0.15,
        surface: 'gravel',
      }),
    ).toBe(0);
  });

  it('unlocks and starts playback when setMode is called on an initially suspended AudioContext', async () => {
    const { ctx } = createMockAudioContext();
    (ctx as unknown as { state: AudioContextState }).state = 'suspended';

    const mgr = new AudioManager({
      createContext: () => ctx,
      fetchAudio: async () => new ArrayBuffer(64),
      storage: null,
    });

    // Switching mode (e.g., clicking Calder Race on first load) triggers unlock + resume
    mgr.setMode('race');
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(mgr.isUnlocked).toBe(true);

    mgr.dispose();
  });

  it('recovers from transient decodeAudioData failure on retry instead of permanently caching null', async () => {
    const { ctx } = createMockAudioContext();
    const dest = ctx.createGain();
    let attempts = 0;
    (ctx.decodeAudioData as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Transient WebKit decode failure');
      }
      return { duration: 90 } as AudioBuffer;
    });

    const player = new MusicPlayer(ctx, dest, async () => new ArrayBuffer(64));

    // First attempt fails gracefully
    await player.playMode('showroom');
    expect(player.currentMode).toBeNull();

    // Subsequent ensurePlaying / playMode retries and succeeds
    await player.playMode('showroom');
    expect(player.currentMode).toBe('showroom');
    expect(attempts).toBe(2);

    player.dispose();
  });
});
