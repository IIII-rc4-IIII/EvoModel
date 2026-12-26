import type { TrackSurfaceType } from '../types.ts';

export interface EngineTelemetryFrame {
  active: boolean;
  rpm: number;
  speedKmh: number;
  gear: number;
  isBraking: boolean;
  steerAngleRad: number;
  slipAngleRad: number;
  surface: TrackSurfaceType;
  /** Optional 0..1 multiplier for engine volume (e.g. lower cruising hum on Endless Road) */
  engineVolumeScale?: number;
}

/**
 * Computes normalized [0..1] tyre screech intensity on paved surfaces for:
 * - High-speed braking (> 55 km/h)
 * - High-speed turning / cornering lateral load (> 45 km/h)
 * - Trail-braking (braking + turning at speed gives the strongest cue)
 */
export function computeTireScreechIntensity(
  frame: Pick<EngineTelemetryFrame, 'speedKmh' | 'isBraking' | 'steerAngleRad' | 'slipAngleRad' | 'surface'>,
): number {
  const onPaved =
    frame.surface === 'asphalt' ||
    frame.surface === 'drag_concrete' ||
    frame.surface === 'curb';
  if (!onPaved || frame.speedKmh < 38) return 0;

  // 1. High-speed braking scrub (ramps smoothly from 55 km/h to 145 km/h)
  const brakeLoad =
    frame.isBraking && frame.speedKmh > 55
      ? Math.min(1, (frame.speedKmh - 55) / 90) * 0.72
      : 0;

  // 2. Cornering lateral load: combines actual tire slip angle (planted FWD stays ~2-6 deg)
  //    with speed-weighted steering demand so high-speed turns always give tactile rubber feedback.
  const absSlip = Math.abs(frame.slipAngleRad);
  const slipLoad = Math.max(0, Math.min(1, (absSlip - 0.032) / 0.078));

  const speedNorm = Math.max(0, Math.min(1, (frame.speedKmh - 45) / 95));
  const absSteer = Math.abs(frame.steerAngleRad);
  // High-speed progressive rack limits steerAngleRad to ~0.045..0.14 rad, so normalize against speed
  const steerThreshold = 0.035;
  const steerTurnLoad =
    speedNorm > 0 && absSteer > steerThreshold
      ? Math.min(1, ((absSteer - steerThreshold) / 0.085) * speedNorm) * 0.78
      : 0;

  const turnLoad = Math.max(slipLoad, steerTurnLoad) * Math.min(1, (frame.speedKmh - 38) / 35);

  // Combine braking + turning smoothly (trail-braking boosts slightly, clamped to 1)
  const combined = Math.max(brakeLoad, turnLoad) + Math.min(brakeLoad, turnLoad) * 0.35;
  return Math.max(0, Math.min(1, combined));
}

/**
 * Procedural Web Audio synthesizer for the 2013 Mitsubishi Lancer CJ (2.0L 4B11 I4):
 * - Continuous RPM-tracking dual-oscillator + waveshaper engine voice
 * - Tire slip & heavy braking squeal
 * - Track surface textures (curb rumble strip, gravel crunch, grass rustle)
 * - One-shot event SFX (gear shift blip, barrier thud, 5-light start tones, sector/lap/PB chimes, UI click)
 */
export class CarSfxSynth {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;

  // Engine voice nodes
  private readonly engineBus: GainNode;
  private readonly oscPrimary: OscillatorNode;
  private readonly oscHarmonic: OscillatorNode;
  private readonly oscSub: OscillatorNode;
  private readonly engineFilter: BiquadFilterNode;

  // Continuous noise & tonal layers (tire screech + surface texture)
  private readonly noiseBuffer: AudioBuffer;
  private readonly tireSource: AudioBufferSourceNode;
  private readonly tireFilterLow: BiquadFilterNode;
  private readonly tireFilterHigh: BiquadFilterNode;
  private readonly tireSquealOsc: OscillatorNode;
  private readonly tireWarbleLfo: OscillatorNode;
  private readonly tireGain: GainNode;

  private readonly surfaceSource: AudioBufferSourceNode;
  private readonly surfaceFilter: BiquadFilterNode;
  private readonly surfaceGain: GainNode;
  private readonly curbLfo: OscillatorNode;
  private readonly curbLfoGain: GainNode;

  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(destination);

    this.noiseBuffer = createWhiteNoiseBuffer(ctx, 2.0);

    // --- 1. 4B11 2.0L Inline-4 Engine ---
    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = 0.0001;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 2.2;

    const shaper = ctx.createWaveShaper();
    shaper.curve = createSoftClipCurve(256, 2.4);
    shaper.oversample = '2x';

    this.oscPrimary = ctx.createOscillator();
    this.oscPrimary.type = 'sawtooth';
    this.oscPrimary.frequency.value = 30;

    this.oscHarmonic = ctx.createOscillator();
    this.oscHarmonic.type = 'triangle';
    this.oscHarmonic.frequency.value = 60;
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.45;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 15;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;

    this.oscPrimary.connect(shaper);
    this.oscHarmonic.connect(harmonicGain);
    harmonicGain.connect(shaper);
    this.oscSub.connect(subGain);
    subGain.connect(shaper);

    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineBus);
    this.engineBus.connect(this.bus);

    this.oscPrimary.start();
    this.oscHarmonic.start();
    this.oscSub.start();

    // --- 2. Dual-Resonance Rubber Tyre Screech (restrained, non-piercing) ---
    this.tireSource = ctx.createBufferSource();
    this.tireSource.buffer = this.noiseBuffer;
    this.tireSource.loop = true;

    this.tireFilterLow = ctx.createBiquadFilter();
    this.tireFilterLow.type = 'bandpass';
    this.tireFilterLow.frequency.value = 960;
    this.tireFilterLow.Q.value = 11.0;

    this.tireFilterHigh = ctx.createBiquadFilter();
    this.tireFilterHigh.type = 'bandpass';
    this.tireFilterHigh.frequency.value = 1780;
    this.tireFilterHigh.Q.value = 13.0;
    const tireHighGain = ctx.createGain();
    tireHighGain.gain.value = 0.52;

    // Subtle pitch-warbled rubber harmonic gives unmistakable screech character at low volume
    this.tireSquealOsc = ctx.createOscillator();
    this.tireSquealOsc.type = 'triangle';
    this.tireSquealOsc.frequency.value = 1120;
    const squealOscGain = ctx.createGain();
    squealOscGain.gain.value = 0.14;

    this.tireWarbleLfo = ctx.createOscillator();
    this.tireWarbleLfo.type = 'sine';
    this.tireWarbleLfo.frequency.value = 26;
    const warbleDepth = ctx.createGain();
    warbleDepth.gain.value = 38;
    this.tireWarbleLfo.connect(warbleDepth);
    warbleDepth.connect(this.tireSquealOsc.frequency);

    // Gentle high-cut keeps the screech warm and never harsh/piercing
    const tireTamer = ctx.createBiquadFilter();
    tireTamer.type = 'lowpass';
    tireTamer.frequency.value = 2600;
    tireTamer.Q.value = 0.7;

    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0.0001;

    this.tireSource.connect(this.tireFilterLow);
    this.tireSource.connect(this.tireFilterHigh);
    this.tireFilterLow.connect(tireTamer);
    this.tireFilterHigh.connect(tireHighGain);
    tireHighGain.connect(tireTamer);
    this.tireSquealOsc.connect(squealOscGain);
    squealOscGain.connect(tireTamer);
    tireTamer.connect(this.tireGain);
    this.tireGain.connect(this.bus);

    this.tireSource.start();
    this.tireSquealOsc.start();
    this.tireWarbleLfo.start();

    // --- 3. Track Surface Rumble / Gravel / Grass ---
    this.surfaceSource = ctx.createBufferSource();
    this.surfaceSource.buffer = this.noiseBuffer;
    this.surfaceSource.loop = true;

    this.surfaceFilter = ctx.createBiquadFilter();
    this.surfaceFilter.type = 'bandpass';
    this.surfaceFilter.frequency.value = 180;
    this.surfaceFilter.Q.value = 1.2;

    this.surfaceGain = ctx.createGain();
    this.surfaceGain.gain.value = 0.0001;

    this.curbLfo = ctx.createOscillator();
    this.curbLfo.type = 'sine';
    this.curbLfo.frequency.value = 24;

    this.curbLfoGain = ctx.createGain();
    this.curbLfoGain.gain.value = 0;

    this.curbLfo.connect(this.curbLfoGain);
    this.curbLfoGain.connect(this.surfaceGain.gain);

    this.surfaceSource.connect(this.surfaceFilter);
    this.surfaceFilter.connect(this.surfaceGain);
    this.surfaceGain.connect(this.bus);
    this.surfaceSource.start();
    this.curbLfo.start();
  }

  public updateContinuous(frame: EngineTelemetryFrame): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const tau = 0.04;

    if (!frame.active) {
      this.engineBus.gain.setTargetAtTime(0.0001, now, 0.08);
      this.tireGain.gain.setTargetAtTime(0.0001, now, 0.06);
      this.surfaceGain.gain.setTargetAtTime(0.0001, now, 0.06);
      this.curbLfoGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // 4-cylinder firing frequency: (RPM / 60) * 2 = RPM / 30 Hz
    const clampedRpm = Math.max(750, Math.min(7200, frame.rpm));
    const rpmNorm = (clampedRpm - 750) / (6650 - 750);
    const firingHz = clampedRpm / 30;

    this.oscPrimary.frequency.setTargetAtTime(firingHz, now, tau);
    this.oscHarmonic.frequency.setTargetAtTime(firingHz * 2.0, now, tau);
    this.oscSub.frequency.setTargetAtTime(firingHz * 0.5, now, tau);

    const engineScale = Math.max(0, Math.min(1, frame.engineVolumeScale ?? 1));
    const filterCutoff = (260 + rpmNorm * 1650 + (frame.speedKmh / 200) * 320) * (0.72 + 0.28 * engineScale);
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, now, tau);

    const engineVol = (0.075 + rpmNorm * 0.145) * engineScale;
    this.engineBus.gain.setTargetAtTime(engineVol, now, 0.05);

    // Tyre screech: restrained max gain (0.095) so it's clearly audible on high-speed
    // braking and hard cornering without ever overpowering the engine or Lyria music.
    const screechIntensity = computeTireScreechIntensity(frame);
    const tireLevel = screechIntensity * 0.095;
    const pitchShift = Math.min(340, frame.speedKmh * 1.9) + (frame.isBraking ? -90 : 40);

    this.tireFilterLow.frequency.setTargetAtTime(900 + pitchShift, now, 0.06);
    this.tireFilterHigh.frequency.setTargetAtTime(1680 + pitchShift * 1.35, now, 0.06);
    this.tireSquealOsc.frequency.setTargetAtTime(1060 + pitchShift * 1.1, now, 0.06);
    this.tireGain.gain.setTargetAtTime(
      Math.max(0.0001, tireLevel),
      now,
      screechIntensity > 0.02 ? 0.055 : 0.09,
    );

    // Surface texture feedback
    const moveFactor = Math.min(1, frame.speedKmh / 40);
    let surfVol = 0.0001;
    let surfFreq = 180;
    let surfQ = 1.2;
    let curbMod = 0;

    if (moveFactor > 0.05) {
      if (frame.surface === 'curb') {
        surfVol = 0.14 * moveFactor;
        surfFreq = 135;
        surfQ = 1.8;
        this.curbLfo.frequency.setTargetAtTime(14 + Math.min(24, frame.speedKmh * 0.22), now, 0.05);
        curbMod = 0.07 * moveFactor;
      } else if (frame.surface === 'gravel') {
        surfVol = 0.16 * moveFactor;
        surfFreq = 1100;
        surfQ = 0.9;
      } else if (frame.surface === 'grass') {
        surfVol = 0.09 * moveFactor;
        surfFreq = 420;
        surfQ = 0.8;
      } else if (frame.surface === 'drag_concrete') {
        surfVol = 0.028 * moveFactor;
        surfFreq = 260;
        surfQ = 1.0;
      } else {
        // Subtle asphalt road tire roll
        surfVol = 0.018 * moveFactor * Math.min(1, frame.speedKmh / 110);
        surfFreq = 210;
        surfQ = 0.9;
      }
    }

    this.surfaceFilter.frequency.setTargetAtTime(surfFreq, now, 0.06);
    this.surfaceFilter.Q.setTargetAtTime(surfQ, now, 0.06);
    this.surfaceGain.gain.setTargetAtTime(surfVol, now, 0.05);
    this.curbLfoGain.gain.setTargetAtTime(curbMod, now, 0.05);
  }

  public playGearShift(upshift: boolean, volumeScale = 1): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    // Brief mechanical transmission notch + exhaust pop
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(upshift ? 150 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(upshift ? 70 : 120, now + 0.075);

    gain.gain.setValueAtTime(0.09 * Math.max(0.1, Math.min(1, volumeScale)), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playBarrierImpact(intensity: number): void {
    if (this.disposed) return;
    const power = Math.max(0.15, Math.min(1, intensity));
    const now = this.ctx.currentTime;

    // Low-end chassis thud
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(115 + power * 45, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    thudGain.gain.setValueAtTime(0.32 * power, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    thud.connect(thudGain);
    thudGain.connect(this.bus);
    thud.start(now);
    thud.stop(now + 0.23);

    // Metallic Armco scrape burst
    const scrape = this.ctx.createBufferSource();
    scrape.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(680, now);
    filter.Q.value = 1.6;
    const scrapeGain = this.ctx.createGain();
    scrapeGain.gain.setValueAtTime(0.18 * power, now);
    scrapeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    scrape.connect(filter);
    filter.connect(scrapeGain);
    scrapeGain.connect(this.bus);
    scrape.start(now);
    scrape.stop(now + 0.18);
  }

  public playCountdownLight(lightNumber: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const freq = 440 + Math.max(0, lightNumber - 1) * 14;
    this.playTone(freq, now, 0.14, 0.18, 'sine');
  }

  public playCountdownGo(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.playTone(880, now, 0.36, 0.24, 'triangle');
    this.playTone(1320, now + 0.02, 0.32, 0.12, 'sine');
  }

  public playSectorSplit(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.playTone(740, now, 0.09, 0.1, 'sine');
    this.playTone(988, now + 0.075, 0.14, 0.1, 'sine');
  }

  public playLapComplete(valid: boolean, isPersonalBest: boolean): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    if (!valid) {
      this.playTone(310, now, 0.15, 0.12, 'sawtooth');
      this.playTone(230, now + 0.14, 0.24, 0.12, 'sawtooth');
      return;
    }
    if (isPersonalBest) {
      // Celebratory major-9th arpeggio for a new Calder Park Personal Best
      const notes = [523.25, 659.25, 783.99, 1046.5, 1174.66];
      notes.forEach((hz, i) => {
        this.playTone(hz, now + i * 0.08, 0.28, 0.15, 'triangle');
      });
    } else {
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((hz, i) => {
        this.playTone(hz, now + i * 0.075, 0.2, 0.12, 'sine');
      });
    }
  }

  public playUiClick(): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    this.playTone(620, now, 0.032, 0.05, 'sine');
  }

  public dispose(): void {
    this.disposed = true;
    for (const node of [
      this.oscPrimary,
      this.oscHarmonic,
      this.oscSub,
      this.tireSource,
      this.tireSquealOsc,
      this.tireWarbleLfo,
      this.surfaceSource,
      this.curbLfo,
    ]) {
      try {
        node.stop();
      } catch {
        // Already stopped
      }
    }
    try {
      this.bus.disconnect();
    } catch {
      // Already disconnected
    }
  }

  private playTone(
    freqHz: number,
    startTime: number,
    durationSec: number,
    peakGain: number,
    type: OscillatorType,
  ): void {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }
}

function createWhiteNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function createSoftClipCurve(samples: number, drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}
