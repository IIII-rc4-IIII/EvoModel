import type { AppMode } from '../types.ts';

export const MODE_TRACK_URLS: Record<AppMode, string> = {
  showroom: '/audio/showroom.mp3',
  highway: '/audio/highway.mp3',
  race: '/audio/calder_race.mp3',
};

const CROSSFADE_SEC = 1.2;
const DUCK_RAMP_SEC = 0.25;

interface ActiveTrackSlot {
  mode: AppMode;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface FallbackElementSlot {
  mode: AppMode;
  element: HTMLAudioElement;
}

export type FetchAudioFn = (url: string) => Promise<ArrayBuffer | null>;

/**
 * Streams and loops pre-generated Lyria MP3 tracks per AppMode with smooth
 * crossfading, countdown/modal ducking, retry on transient decode failures,
 * and an automatic HTMLAudioElement fallback for iPadOS/iOS Safari WebKit quirks.
 */
export class MusicPlayer {
  private readonly ctx: AudioContext;
  private readonly duckGain: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly fetchAudio: FetchAudioFn;

  private readonly bufferCache = new Map<AppMode, AudioBuffer>();
  private readonly inflightLoads = new Map<AppMode, Promise<AudioBuffer | null>>();

  private activeSlot: ActiveTrackSlot | null = null;
  private fallbackSlot: FallbackElementSlot | null = null;
  private desiredMode: AppMode | null = null;
  private transitionSeq = 0;
  private disposed = false;
  private isDucked = false;
  private isMuted = false;
  private musicVolume = 0.45;

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    fetchAudio: FetchAudioFn = defaultFetchAudio,
  ) {
    this.ctx = ctx;
    this.fetchAudio = fetchAudio;

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = 1;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 20_000;
    this.lowpass.Q.value = 0.7;

    this.duckGain.connect(this.lowpass);
    this.lowpass.connect(destination);
  }

  public get currentMode(): AppMode | null {
    return this.activeSlot?.mode ?? this.fallbackSlot?.mode ?? null;
  }

  public async playMode(mode: AppMode): Promise<void> {
    if (this.disposed) return;
    this.desiredMode = mode;

    if (this.activeSlot?.mode === mode) {
      return;
    }
    if (this.fallbackSlot?.mode === mode && !this.fallbackSlot.element.paused) {
      return;
    }

    const seq = ++this.transitionSeq;
    const buffer = await this.loadBuffer(mode);
    if (this.disposed || seq !== this.transitionSeq || this.desiredMode !== mode) {
      return;
    }

    if (!buffer) {
      // Missing file or WebKit decodeAudioData quirk: try native HTMLAudioElement fallback
      this.fadeOutActive(CROSSFADE_SEC * 0.6);
      this.tryStartFallbackElement(mode);
      return;
    }

    this.stopFallbackElement();

    const now = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1, now + CROSSFADE_SEC);

    source.connect(gain);
    gain.connect(this.duckGain);
    source.start(now);

    this.fadeOutActive(CROSSFADE_SEC);
    this.activeSlot = { mode, source, gain };
  }

  /**
   * Called after AudioContext finishes resuming on iPadOS/iOS Safari:
   * - If nothing is playing yet for the desired mode, starts/retries playback now.
   * - If an active Web Audio track was started while suspended at t=0, refreshes its gain ramp.
   * - If using the HTMLAudioElement fallback, retries play() inside the unlocked gesture.
   */
  public ensurePlaying(mode: AppMode): void {
    if (this.disposed) return;
    this.desiredMode = mode;

    if (this.activeSlot && this.activeSlot.mode === mode) {
      const now = this.ctx.currentTime;
      this.activeSlot.gain.gain.cancelScheduledValues(now);
      this.activeSlot.gain.gain.setValueAtTime(Math.max(0.0001, this.activeSlot.gain.gain.value), now);
      this.activeSlot.gain.gain.linearRampToValueAtTime(1, now + 0.35);
      return;
    }

    if (this.fallbackSlot && this.fallbackSlot.mode === mode) {
      this.syncFallbackMix();
      if (this.fallbackSlot.element.paused && !this.isMuted) {
        void this.fallbackSlot.element.play().catch(() => {});
      }
      return;
    }

    void this.playMode(mode);
  }

  public setElementMix(muted: boolean, musicVolume: number): void {
    this.isMuted = muted;
    this.musicVolume = Math.max(0, Math.min(1, musicVolume));
    this.syncFallbackMix();
  }

  public setDucked(ducked: boolean): void {
    if (this.disposed) return;
    this.isDucked = ducked;
    const now = this.ctx.currentTime;
    const targetGain = ducked ? 0.34 : 1.0;
    const targetCutoff = ducked ? 1800 : 20_000;

    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(Math.max(0.0001, this.duckGain.gain.value), now);
    this.duckGain.gain.linearRampToValueAtTime(targetGain, now + DUCK_RAMP_SEC);

    this.lowpass.frequency.cancelScheduledValues(now);
    this.lowpass.frequency.setValueAtTime(Math.max(200, this.lowpass.frequency.value), now);
    this.lowpass.frequency.exponentialRampToValueAtTime(targetCutoff, now + DUCK_RAMP_SEC);

    this.syncFallbackMix();
  }

  public dispose(): void {
    this.disposed = true;
    this.transitionSeq++;
    this.fadeOutActive(0.05);
    this.stopFallbackElement();
    try {
      this.duckGain.disconnect();
      this.lowpass.disconnect();
    } catch {
      // Ignore disconnect errors on already-closed contexts
    }
  }

  private fadeOutActive(durationSec: number): void {
    const prev = this.activeSlot;
    if (!prev) return;
    this.activeSlot = null;

    const now = this.ctx.currentTime;
    try {
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
      prev.gain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
      prev.source.stop(now + durationSec + 0.05);
    } catch {
      // Source may already be stopped
    }
  }

  private tryStartFallbackElement(mode: AppMode): void {
    if (typeof Audio !== 'function') return;
    this.stopFallbackElement();

    try {
      const el = new Audio(MODE_TRACK_URLS[mode]);
      el.loop = true;
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      this.fallbackSlot = { mode, element: el };
      this.syncFallbackMix();
      if (!this.isMuted) {
        void el.play().catch(() => {
          // Will be retried on next user gesture via ensurePlaying()
        });
      }
    } catch {
      this.fallbackSlot = null;
    }
  }

  private stopFallbackElement(): void {
    const prev = this.fallbackSlot;
    if (!prev) return;
    this.fallbackSlot = null;
    try {
      prev.element.pause();
      prev.element.src = '';
    } catch {
      // Ignore cleanup errors
    }
  }

  private syncFallbackMix(): void {
    if (!this.fallbackSlot) return;
    const { element } = this.fallbackSlot;
    element.muted = this.isMuted;
    try {
      element.volume = Math.max(0, Math.min(1, this.musicVolume * (this.isDucked ? 0.34 : 1)));
    } catch {
      // iOS/iPadOS Safari treats HTMLMediaElement.volume as read-only
    }
    if (this.isMuted && !element.paused) {
      element.pause();
    } else if (!this.isMuted && element.paused) {
      void element.play().catch(() => {});
    }
  }

  private async loadBuffer(mode: AppMode): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(mode);
    if (cached) {
      return cached;
    }

    const existing = this.inflightLoads.get(mode);
    if (existing) return existing;

    const url = MODE_TRACK_URLS[mode];
    const promise = (async () => {
      try {
        const raw = await this.fetchAudio(url);
        if (!raw || raw.byteLength === 0) {
          return null;
        }
        const decoded = await decodeAudioDataSafe(this.ctx, raw.slice(0));
        this.bufferCache.set(mode, decoded);
        return decoded;
      } catch {
        // Do NOT permanently cache null so subsequent gestures/modes can retry
        return null;
      } finally {
        this.inflightLoads.delete(mode);
      }
    })();

    this.inflightLoads.set(mode, promise);
    return promise;
  }
}

function decodeAudioDataSafe(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false;
    const onSuccess = (buf: AudioBuffer) => {
      if (settled) return;
      settled = true;
      resolve(buf);
    };
    const onError = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    try {
      const maybePromise = ctx.decodeAudioData(data, onSuccess, onError);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(onSuccess, onError);
      }
    } catch (err) {
      onError(err);
    }
  });
}

async function defaultFetchAudio(url: string): Promise<ArrayBuffer | null> {
  if (typeof fetch !== 'function') return null;
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.arrayBuffer();
}
