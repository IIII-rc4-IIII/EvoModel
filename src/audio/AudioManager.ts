import type {
  AppMode,
  AudioPreferences,
  CompletedLapEvent,
  DrivingTelemetry,
  RaceTelemetry,
} from '../types.ts';
import {
  clampVolume,
  loadAudioPreferences,
  saveAudioPreferences,
} from './audioPreferences.ts';
import { CarSfxSynth } from './CarSfxSynth.ts';
import { MusicPlayer, type FetchAudioFn } from './MusicPlayer.ts';

export interface AudioManagerOptions {
  createContext?: () => AudioContext | null;
  fetchAudio?: FetchAudioFn;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

const BARRIER_DEBOUNCE_MS = 150;

/**
 * Top-level audio facade coordinating:
 * - Lazy Web Audio API unlock on first user interaction
 * - Lyria 4 mode-based background music with crossfades & ducking
 * - Live procedural 4B11 engine, tire, surface, countdown, and lap SFX
 * - Persisted mute & separate Music / SFX volume mix
 */
export class AudioManager {
  private readonly createContextFn: () => AudioContext | null;
  private readonly fetchAudioFn?: FetchAudioFn;
  private readonly storage?: Pick<Storage, 'getItem' | 'setItem'> | null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicPlayer: MusicPlayer | null = null;
  private sfxSynth: CarSfxSynth | null = null;

  private prefs: AudioPreferences;
  private currentMode: AppMode = 'showroom';
  private isDucked = false;
  private isDisposed = false;

  // Edge-detection state for one-shot telemetry events
  private lastGear: number | null = null;
  private lastCountdownLights = 0;
  private lastRacePhase: RaceTelemetry['phase'] | null = null;
  private lastSector: 1 | 2 | 3 | null = null;
  private lastBarrierImpactMs = -Infinity;

  private readonly boundUnlock: () => void;
  private readonly boundVisibilityChange: () => void;

  constructor(options: AudioManagerOptions = {}) {
    this.createContextFn = options.createContext ?? defaultCreateAudioContext;
    this.fetchAudioFn = options.fetchAudio;
    this.storage = options.storage;
    this.prefs = loadAudioPreferences(this.storage);

    this.boundUnlock = () => {
      this.unlock();
    };
    this.boundVisibilityChange = () => {
      this.handleVisibilityChange();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.boundUnlock, { capture: true, passive: true });
      window.addEventListener('pointerup', this.boundUnlock, { capture: true, passive: true });
      window.addEventListener('click', this.boundUnlock, { capture: true, passive: true });
      window.addEventListener('touchend', this.boundUnlock, { capture: true, passive: true });
      window.addEventListener('keydown', this.boundUnlock, { capture: true, passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
    }
  }

  public get preferences(): AudioPreferences {
    return { ...this.prefs };
  }

  public get isMuted(): boolean {
    return this.prefs.muted;
  }

  public get isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /**
   * Lazily initializes and resumes the AudioContext on the first user gesture.
   */
  public unlock(): void {
    if (this.isDisposed) return;

    // On iOS/iPadOS Safari 17+, opt into the 'playback' audio session so game audio
    // isn't silenced by the Control Center Silent Mode bell.
    try {
      const nav = typeof navigator !== 'undefined'
        ? (navigator as Navigator & { audioSession?: { type: string } })
        : null;
      if (nav?.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // Ignore on browsers without navigator.audioSession
    }

    if (!this.ctx) {
      const ctx = this.createContextFn();
      if (!ctx) return;
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      this.masterGain = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.sfxGain = ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.musicPlayer = new MusicPlayer(ctx, this.musicGain, this.fetchAudioFn);
      this.sfxSynth = new CarSfxSynth(ctx, this.sfxGain);

      this.applyMixGains(true);
      this.musicPlayer.setElementMix(this.prefs.muted, this.prefs.musicVolume);
      this.musicPlayer.setDucked(this.isDucked);
      void this.musicPlayer.playMode(this.currentMode);
    }

    // Prime WebKit audio hardware with a 1-sample silent buffer inside the gesture
    try {
      const silentBuf = this.ctx.createBuffer(1, 1, 22050);
      const silentSrc = this.ctx.createBufferSource();
      silentSrc.buffer = silentBuf;
      silentSrc.connect(this.ctx.destination);
      silentSrc.start(0);
    } catch {
      // Ignore priming errors on mocked or closed contexts
    }

    // Resume both 'suspended' and Safari's non-standard 'interrupted' state
    if (this.ctx.state !== 'running') {
      void this.ctx
        .resume()
        .then(() => {
          if (this.isDisposed || !this.ctx) return;
          if (this.ctx.state === 'running') {
            this.applyMixGains(true);
            this.musicPlayer?.ensurePlaying(this.currentMode);
            this.removeUnlockListeners();
          }
        })
        .catch(() => {
          // Browser may still block resume until a trusted click/touchend/keydown gesture
        });
    } else {
      this.musicPlayer?.ensurePlaying(this.currentMode);
      this.removeUnlockListeners();
    }
  }

  public setMode(mode: AppMode): void {
    this.currentMode = mode;
    this.lastGear = null;
    this.lastCountdownLights = 0;
    this.lastRacePhase = null;
    this.lastSector = null;

    if (!this.prefs.muted) {
      this.unlock();
    }

    if (mode === 'showroom') {
      this.sfxSynth?.updateContinuous({
        active: false,
        rpm: 850,
        speedKmh: 0,
        gear: 1,
        isBraking: false,
        steerAngleRad: 0,
        slipAngleRad: 0,
        surface: 'asphalt',
      });
      this.setDucked(false);
    }

    if (this.musicPlayer) {
      void this.musicPlayer.playMode(mode);
    }
  }

  public updateHighwayTelemetry(t: DrivingTelemetry): void {
    if (this.currentMode !== 'highway' || !this.sfxSynth) return;

    if (this.lastGear !== null && t.gear !== this.lastGear && t.speedKmh > 12) {
      this.sfxSynth.playGearShift(t.gear > this.lastGear, 0.45);
    }
    this.lastGear = t.gear;

    this.sfxSynth.updateContinuous({
      active: true,
      rpm: t.rpm,
      speedKmh: t.speedKmh,
      gear: t.gear,
      isBraking: t.isBraking,
      steerAngleRad: t.steerAngleRad,
      slipAngleRad: Math.abs(t.steerAngleRad) * Math.min(1, t.speedKmh / 140) * 0.25,
      surface: 'asphalt',
      engineVolumeScale: 0.34,
    });
  }

  public updateRaceTelemetry(t: RaceTelemetry, nowMs: number = Date.now()): void {
    if (this.currentMode !== 'race' || !this.sfxSynth) return;

    // 1. 5-light start gantry countdown pips & GO! tone
    if (t.phase === 'countdown') {
      this.setDucked(true);
      if (t.countdownLights > this.lastCountdownLights && t.countdownLights >= 1 && t.countdownLights <= 5) {
        this.sfxSynth.playCountdownLight(t.countdownLights);
      }
    } else if (this.lastRacePhase === 'countdown' && t.phase === 'racing') {
      this.sfxSynth.playCountdownGo();
      this.setDucked(false);
    }
    this.lastCountdownLights = t.countdownLights;
    this.lastRacePhase = t.phase;

    // 2. Sector split chime (1 -> 2, 2 -> 3)
    if (
      t.phase === 'racing' &&
      this.lastSector !== null &&
      t.currentSector > this.lastSector
    ) {
      this.sfxSynth.playSectorSplit();
    }
    this.lastSector = t.currentSector;

    // 3. Gear shift blip
    if (
      t.phase === 'racing' &&
      this.lastGear !== null &&
      t.gear !== this.lastGear &&
      t.gear > 0 &&
      this.lastGear > 0
    ) {
      this.sfxSynth.playGearShift(t.gear > this.lastGear);
    }
    this.lastGear = t.gear;

    // 4. Barrier deflection impact thud (debounced)
    const impact = t.barrierImpact ?? 0;
    if (impact > 0.06 && nowMs - this.lastBarrierImpactMs >= BARRIER_DEBOUNCE_MS) {
      this.lastBarrierImpactMs = nowMs;
      this.sfxSynth.playBarrierImpact(impact);
    }

    // 5. Continuous engine, tire & surface synthesis
    this.sfxSynth.updateContinuous({
      active: true,
      rpm: t.rpm,
      speedKmh: t.speedKmh,
      gear: t.gear,
      isBraking: t.isBraking,
      steerAngleRad: t.steerAngleRad,
      slipAngleRad: t.slipAngleRad,
      surface: t.surface,
    });
  }

  public handleCompletedLap(lap: CompletedLapEvent): void {
    this.sfxSynth?.playLapComplete(lap.valid, lap.isPersonalBest);
  }

  public playUiClick(): void {
    this.unlock();
    this.sfxSynth?.playUiClick();
  }

  public setMuted(muted: boolean): void {
    this.prefs.muted = Boolean(muted);
    saveAudioPreferences(this.prefs, this.storage);
    this.musicPlayer?.setElementMix(this.prefs.muted, this.prefs.musicVolume);
    if (!muted) {
      this.unlock();
    }
    this.applyMixGains(false);
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.prefs.muted);
    return this.prefs.muted;
  }

  public setMusicVolume(volume: number): void {
    this.prefs.musicVolume = clampVolume(volume, this.prefs.musicVolume);
    saveAudioPreferences(this.prefs, this.storage);
    this.musicPlayer?.setElementMix(this.prefs.muted, this.prefs.musicVolume);
    this.applyMixGains(false);
  }

  public setSfxVolume(volume: number): void {
    this.prefs.sfxVolume = clampVolume(volume, this.prefs.sfxVolume);
    saveAudioPreferences(this.prefs, this.storage);
    this.applyMixGains(false);
  }

  public setDucked(ducked: boolean): void {
    if (this.isDucked === ducked) return;
    this.isDucked = ducked;
    this.musicPlayer?.setDucked(ducked);
  }

  public dispose(): void {
    this.isDisposed = true;
    this.removeUnlockListeners();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    }
    this.musicPlayer?.dispose();
    this.sfxSynth?.dispose();
    if (this.ctx && typeof this.ctx.close === 'function') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }

  private removeUnlockListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this.boundUnlock, true);
    window.removeEventListener('pointerup', this.boundUnlock, true);
    window.removeEventListener('click', this.boundUnlock, true);
    window.removeEventListener('touchend', this.boundUnlock, true);
    window.removeEventListener('keydown', this.boundUnlock, true);
  }

  private applyMixGains(immediate: boolean): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.prefs.muted ? 0 : 1;

    if (immediate) {
      this.masterGain.gain.setValueAtTime(masterTarget, now);
      this.musicGain.gain.setValueAtTime(this.prefs.musicVolume, now);
      this.sfxGain.gain.setValueAtTime(this.prefs.sfxVolume, now);
    } else {
      this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.03);
      this.musicGain.gain.setTargetAtTime(this.prefs.musicVolume, now, 0.03);
      this.sfxGain.gain.setTargetAtTime(this.prefs.sfxVolume, now, 0.03);
    }
  }

  private handleVisibilityChange(): void {
    if (!this.ctx || this.isDisposed) return;
    if (document.hidden) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (!this.prefs.muted && this.ctx.state !== 'running') {
      void this.ctx
        .resume()
        .then(() => {
          if (!this.isDisposed && this.ctx?.state === 'running') {
            this.musicPlayer?.ensurePlaying(this.currentMode);
          }
        })
        .catch(() => {});
    }
  }
}

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}
