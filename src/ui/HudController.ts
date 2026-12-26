import type {
  AppMode,
  CameraPresetId,
  CarPaintColorId,
  CompletedLapEvent,
  ComponentPinSpec,
  DrivingTelemetry,
  RaceTelemetry,
  RacingStripeId,
  SubsystemLayer,
} from '../types.ts';
import {
  CAR_PAINT_PRESETS,
  RACING_STRIPE_PRESETS,
} from '../materials/carMaterials.ts';
import type { StageManager } from '../scene/StageManager.ts';
import type { CalderLeaderboardService } from '../services/leaderboardService.ts';
import type { AudioManager } from '../audio/AudioManager.ts';
import { RaceHudController } from './RaceHudController.ts';

export class HudController {
  private readonly stage: StageManager;
  private readonly leaderboard: CalderLeaderboardService;
  private readonly audio: AudioManager;
  private readonly raceHud: RaceHudController;

  private readonly loadingOverlay = document.getElementById('loading-overlay')!;
  private readonly loadingStatus = document.getElementById('loading-status')!;
  private readonly loadingBarFill = document.getElementById('loading-bar-fill')!;
  private readonly modeSubtitle = document.getElementById('mode-subtitle')!;

  private readonly btnDrive = document.getElementById('btn-drive') as HTMLButtonElement;
  private readonly btnDriveLabel = document.getElementById('btn-drive-label')!;
  private readonly btnRace = document.getElementById('btn-race') as HTMLButtonElement;
  private readonly btnRaceLabel = document.getElementById('btn-race-label')!;
  private readonly btnTod = document.getElementById('btn-tod') as HTMLButtonElement;
  private readonly btnTodIcon = document.getElementById('btn-tod-icon')!;
  private readonly btnTodLabel = document.getElementById('btn-tod-label')!;
  private readonly showroomScoresPill = document.getElementById('showroom-scores-pill') as HTMLButtonElement;
  private readonly btnLights = document.getElementById('btn-lights') as HTMLButtonElement;
  private readonly btnLightsLabel = document.getElementById('btn-lights-label')!;
  private readonly btnXray = document.getElementById('btn-xray') as HTMLButtonElement;
  private readonly btnBrick = document.getElementById('btn-brick') as HTMLButtonElement;
  private readonly btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
  private readonly btnAudioIcon = document.getElementById('btn-audio-icon')!;
  private readonly btnAudioLabel = document.getElementById('btn-audio-label')!;
  private readonly btnInspector = document.getElementById('btn-inspector') as HTMLButtonElement;

  private readonly inspectorDrawer = document.getElementById('inspector-drawer')!;
  private readonly inspectorClose = document.getElementById('inspector-close') as HTMLButtonElement;

  private readonly xraySlider = document.getElementById('xray-slider') as HTMLInputElement;
  private readonly xrayVal = document.getElementById('xray-val')!;
  private readonly explodeSlider = document.getElementById('explode-slider') as HTMLInputElement;
  private readonly explodeVal = document.getElementById('explode-val')!;
  private readonly pinsToggle = document.getElementById('pins-toggle') as HTMLInputElement;
  private readonly turntableToggle = document.getElementById('turntable-toggle') as HTMLInputElement;
  private readonly plateInput = document.getElementById('plate-input') as HTMLInputElement;
  private readonly musicVolumeSlider = document.getElementById('music-volume-slider') as HTMLInputElement;
  private readonly musicVolumeVal = document.getElementById('music-volume-val')!;
  private readonly sfxVolumeSlider = document.getElementById('sfx-volume-slider') as HTMLInputElement;
  private readonly sfxVolumeVal = document.getElementById('sfx-volume-val')!;

  private readonly specCard = document.getElementById('spec-card')!;
  private readonly specTag = document.getElementById('spec-card-tag')!;
  private readonly specTitle = document.getElementById('spec-card-title')!;
  private readonly specDesc = document.getElementById('spec-card-desc')!;
  private readonly specMetrics = document.getElementById('spec-card-metrics')!;
  private readonly specClose = document.getElementById('spec-card-close') as HTMLButtonElement;

  private readonly showroomPaintBar = document.getElementById('showroom-paint-bar')!;
  private readonly paintSwatchGroup = document.getElementById('paint-swatch-group')!;
  private readonly stripeSwatchGroup = document.getElementById('stripe-swatch-group')!;
  private readonly paintSwatchButtons = new Map<CarPaintColorId, HTMLButtonElement>();
  private readonly stripeSwatchButtons = new Map<RacingStripeId, HTMLButtonElement>();

  private readonly drivingHud = document.getElementById('driving-hud')!;
  private readonly cruiseControlRow = document.getElementById('cruise-control-row')!;
  private readonly driveHints = document.getElementById('drive-hints')!;
  private readonly touchDrivePads = document.getElementById('touch-drive-pads')!;
  private readonly hudSpeed = document.getElementById('hud-speed')!;
  private readonly hudGear = document.getElementById('hud-gear')!;
  private readonly hudRpmFill = document.getElementById('hud-rpm-fill')!;
  private readonly cruiseSlider = document.getElementById('cruise-speed-slider') as HTMLInputElement;
  private readonly cruiseVal = document.getElementById('cruise-speed-val')!;

  private readonly mobileQuery = window.matchMedia('(max-width: 768px)');
  private inspectorOpen: boolean;
  private activePin: ComponentPinSpec | null = null;
  private lastHudSpeed = -1;
  private lastHudGear = '';
  private lastHudRpmStep = -1;
  private lastCruiseVal = -1;

  constructor(
    stage: StageManager,
    leaderboard: CalderLeaderboardService,
    audio: AudioManager,
  ) {
    this.stage = stage;
    this.leaderboard = leaderboard;
    this.audio = audio;

    // Sync persisted plate into Showroom Inspector input
    this.plateInput.value = this.stage.plateText;

    this.raceHud = new RaceHudController(
      this.stage,
      this.leaderboard,
      (newPlate) => {
        this.plateInput.value = newPlate;
      },
      () => {
        this.applyModeUi('race');
      },
    );

    // Start collapsed on mobile/iPhone so the 3D car gets the entire screen!
    this.inspectorOpen = !this.mobileQuery.matches;
    this.syncInspectorDrawer();

    this.mobileQuery.addEventListener('change', (ev) => {
      if (ev.matches && this.inspectorOpen) {
        this.inspectorOpen = false;
        this.syncInspectorDrawer();
      }
    });

    // Start with 3D Info Pins off in solid showroom beauty view; auto-reveal when entering X-Ray!
    this.pinsToggle.checked = false;
    this.stage.setPinsEnabled(false);

    this.bindPrimaryDock();
    this.bindShowroomPaintPicker();
    this.bindInspectorControls();
    this.syncAudioUi();
    this.bindKeyboardDriving();
    this.bindTouchDrivingPads();
    this.specClose.addEventListener('click', () => this.hideSpecCard());
  }

  public setLoadProgress(fraction: number, label: string): void {
    const pct = Math.round(Math.max(8, Math.min(100, fraction * 100)));
    this.loadingBarFill.style.width = `${pct}%`;
    this.loadingStatus.textContent = label;
  }

  public hideLoading(): void {
    this.loadingBarFill.style.width = '100%';
    this.loadingStatus.textContent = 'Ready.';
    setTimeout(() => {
      this.loadingOverlay.classList.add('is-hidden');
    }, 80);
  }

  public showPinSpec(pin: ComponentPinSpec): void {
    this.activePin = pin;
    this.renderPinSpec(pin);
    this.specCard.hidden = false;

    // Automatically slide X-Ray open if inspecting an internal component while opaque
    if (pin.suggestedXRay && this.stage.xrayAmount < pin.suggestedXRay * 0.7) {
      this.setXRayUi(Math.round(pin.suggestedXRay * 100));
    }

    // On mobile, collapse the inspector bottom sheet when viewing a spec card
    if (this.mobileQuery.matches && this.inspectorOpen) {
      this.inspectorOpen = false;
      this.syncInspectorDrawer();
    }
  }

  private renderPinSpec(pin: ComponentPinSpec): void {
    this.specTag.textContent = pin.tag;
    this.specTitle.textContent = pin.title;
    this.specDesc.textContent = pin.description;
    const paint = this.stage.carPaintColor;
    const stripe = this.stage.racingStripe;
    const basePaintMetric = this.stage.isBrickMode
      ? `${paint.label} ABS Bricks`
      : paint.id === 'blue'
        ? 'D06 Lightning Blue Metallic'
        : `${paint.name} Metallic`;
    const paintMetricValue =
      stripe.id === 'none' ? basePaintMetric : `${basePaintMetric} · ${stripe.name}`;
    this.specMetrics.innerHTML = pin.metrics
      .map((m) => {
        const val = m.label === 'Paint Code' ? paintMetricValue : m.value;
        return `<div class="spec-metric-item"><dt>${escapeHtml(m.label)}</dt><dd>${escapeHtml(val)}</dd></div>`;
      })
      .join('');
  }

  public hideSpecCard(): void {
    this.activePin = null;
    this.specCard.hidden = true;
    this.stage.clearActivePin();
  }

  public updateTelemetry(t: DrivingTelemetry): void {
    const spd = Math.round(t.speedKmh);
    if (spd !== this.lastHudSpeed) {
      this.lastHudSpeed = spd;
      this.hudSpeed.textContent = String(spd);
    }

    const gearText = String(t.gear);
    if (gearText !== this.lastHudGear) {
      this.lastHudGear = gearText;
      this.hudGear.textContent = gearText;
    }

    const rpmStep = Math.round(Math.min(1000, Math.max(80, ((t.rpm - 700) / 5800) * 1000)));
    if (rpmStep !== this.lastHudRpmStep) {
      this.lastHudRpmStep = rpmStep;
      this.hudRpmFill.style.transform = `scaleX(${(rpmStep / 1000).toFixed(3)})`;
    }

    if (document.activeElement !== this.cruiseSlider) {
      const targetInt = Math.round(t.cruiseTargetKmh);
      if (targetInt !== this.lastCruiseVal) {
        this.lastCruiseVal = targetInt;
        this.cruiseSlider.value = String(targetInt);
        this.cruiseVal.textContent = String(targetInt);
      }
    }
  }

  public updateRaceTelemetry(t: RaceTelemetry): void {
    const spd = Math.round(t.speedKmh);
    if (spd !== this.lastHudSpeed) {
      this.lastHudSpeed = spd;
      this.hudSpeed.textContent = String(spd);
    }

    const gearText = t.gear === 0 ? 'R' : String(t.gear);
    if (gearText !== this.lastHudGear) {
      this.lastHudGear = gearText;
      this.hudGear.textContent = gearText;
    }

    const rpmStep = Math.round(Math.min(1000, Math.max(80, ((t.rpm - 700) / 6000) * 1000)));
    if (rpmStep !== this.lastHudRpmStep) {
      this.lastHudRpmStep = rpmStep;
      this.hudRpmFill.style.transform = `scaleX(${(rpmStep / 1000).toFixed(3)})`;
    }

    this.raceHud.updateTelemetry(t);
  }

  public handleCompletedLap(lap: CompletedLapEvent): void {
    void this.raceHud.handleCompletedLap(lap);
  }

  private updateSubtitle(): void {
    const paint = this.stage.carPaintColor;
    const stripe = this.stage.racingStripe;
    const edition = this.stage.isBrickMode
      ? `Brick Build · ${paint.label}`
      : paint.name;
    const stripePart = stripe.id === 'none' ? '' : ` · ${stripe.name}`;
    let env = 'Dark Luxury Showroom';
    if (this.stage.mode === 'highway') {
      env =
        this.stage.timeOfDay === 'golden'
          ? 'Endless Coastal Highway · Golden Hour'
          : 'Endless Coastal Highway · Midnight Neon';
    } else if (this.stage.mode === 'race') {
      const todLabel =
        this.stage.raceTimeOfDay === 'day'
          ? 'Melbourne Track Day'
          : this.stage.raceTimeOfDay === 'golden'
            ? 'Golden Hour'
            : 'Floodlit Night';
      env = `Calder Park Raceway · ${todLabel}`;
    }
    this.modeSubtitle.textContent = `${edition}${stripePart} · ${env}`;
  }

  private bindShowroomPaintPicker(): void {
    this.paintSwatchGroup.innerHTML = '';
    const initialPaint = this.stage.carPaintColor;

    for (const preset of CAR_PAINT_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'paint-swatch';
      btn.setAttribute('role', 'radio');
      btn.dataset.paint = preset.id;
      btn.setAttribute('aria-label', `${preset.label} — ${preset.name}`);
      btn.title = preset.name;
      btn.style.setProperty('--swatch-color', preset.swatchHex);
      btn.style.setProperty('--swatch-glow', preset.glowHex);

      const isSelected = preset.id === initialPaint.id;
      btn.setAttribute('aria-checked', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;

      btn.addEventListener('click', () => {
        this.selectCarPaint(preset.id);
      });

      this.paintSwatchGroup.appendChild(btn);
      this.paintSwatchButtons.set(preset.id, btn);
    }

    this.paintSwatchGroup.addEventListener('keydown', (e) => {
      const currentId = this.stage.carPaintColor.id;
      const idx = CAR_PAINT_PRESETS.findIndex((p) => p.id === currentId);
      if (idx < 0) return;

      let nextIdx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (idx + 1) % CAR_PAINT_PRESETS.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (idx - 1 + CAR_PAINT_PRESETS.length) % CAR_PAINT_PRESETS.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = CAR_PAINT_PRESETS.length - 1;
      }

      if (nextIdx >= 0) {
        e.preventDefault();
        const nextPreset = CAR_PAINT_PRESETS[nextIdx];
        this.selectCarPaint(nextPreset.id);
        this.paintSwatchButtons.get(nextPreset.id)?.focus();
      }
    });

    // Racing Stripes selector (reuses the same simple swatch interaction pattern)
    this.stripeSwatchGroup.innerHTML = '';
    const initialStripe = this.stage.racingStripe;

    for (const preset of RACING_STRIPE_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stripe-swatch';
      btn.setAttribute('role', 'radio');
      btn.dataset.stripe = preset.id;
      btn.setAttribute('aria-label', preset.name);
      btn.title = preset.name;
      btn.innerHTML = buildStripeIconSvg(preset.id);

      const isSelected = preset.id === initialStripe.id;
      btn.setAttribute('aria-checked', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;

      btn.addEventListener('click', () => {
        this.selectRacingStripe(preset.id);
      });

      this.stripeSwatchGroup.appendChild(btn);
      this.stripeSwatchButtons.set(preset.id, btn);
    }

    this.stripeSwatchGroup.addEventListener('keydown', (e) => {
      const currentId = this.stage.racingStripe.id;
      const idx = RACING_STRIPE_PRESETS.findIndex((p) => p.id === currentId);
      if (idx < 0) return;

      let nextIdx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        nextIdx = (idx + 1) % RACING_STRIPE_PRESETS.length;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        nextIdx = (idx - 1 + RACING_STRIPE_PRESETS.length) % RACING_STRIPE_PRESETS.length;
      } else if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = RACING_STRIPE_PRESETS.length - 1;
      }

      if (nextIdx >= 0) {
        e.preventDefault();
        const nextPreset = RACING_STRIPE_PRESETS[nextIdx];
        this.selectRacingStripe(nextPreset.id);
        this.stripeSwatchButtons.get(nextPreset.id)?.focus();
      }
    });

    this.syncShowroomPaintThemeVars(initialPaint.swatchHex, initialPaint.stripeHex, initialPaint.glowHex);
    this.updateSubtitle();
  }

  private syncShowroomPaintThemeVars(paintHex: string, stripeHex: string, glowHex: string): void {
    this.showroomPaintBar.style.setProperty('--active-paint-color', paintHex);
    this.showroomPaintBar.style.setProperty('--active-stripe-color', stripeHex);
    this.showroomPaintBar.style.setProperty('--active-paint-glow', glowHex);
  }

  private selectCarPaint(colorId: CarPaintColorId): void {
    const preset = this.stage.setCarPaintColor(colorId);
    for (const [id, btn] of this.paintSwatchButtons) {
      const selected = id === preset.id;
      btn.setAttribute('aria-checked', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }
    this.syncShowroomPaintThemeVars(preset.swatchHex, preset.stripeHex, preset.glowHex);
    this.updateSubtitle();
    if (this.activePin && !this.specCard.hidden) {
      this.renderPinSpec(this.activePin);
    }
  }

  private selectRacingStripe(stripeId: RacingStripeId): void {
    const preset = this.stage.setRacingStripe(stripeId);
    for (const [id, btn] of this.stripeSwatchButtons) {
      const selected = id === preset.id;
      btn.setAttribute('aria-checked', String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }
    this.updateSubtitle();
    if (this.activePin && !this.specCard.hidden) {
      this.renderPinSpec(this.activePin);
    }
  }

  private setXRayUi(percent: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.xraySlider.value = String(clamped);
    this.xrayVal.textContent = `${clamped}%`;
    const active = clamped > 5;
    this.btnXray.setAttribute('aria-pressed', String(active));
    this.stage.setXRay(clamped / 100);
    // Automatically show clickable engineering callout pins in X-Ray mode!
    this.pinsToggle.checked = active;
    this.stage.setPinsEnabled(active);
    if (!active) this.hideSpecCard();
  }

  private syncInspectorDrawer(): void {
    this.inspectorDrawer.classList.toggle('is-collapsed', !this.inspectorOpen);
    this.btnInspector.setAttribute('aria-pressed', String(this.inspectorOpen));
  }

  private applyModeUi(nextMode: AppMode): void {
    this.stage.setMode(nextMode);
    this.audio.setMode(nextMode);
    document.body.dataset.mode = nextMode;
    const isHighway = nextMode === 'highway';
    const isRace = nextMode === 'race';
    const isActiveDrive = isHighway || isRace;

    this.btnDrive.setAttribute('aria-pressed', String(isHighway));
    this.btnDriveLabel.textContent = isHighway ? 'Exit Road' : 'Drive Road';

    this.btnRace.setAttribute('aria-pressed', String(isRace));
    this.btnRaceLabel.textContent = isRace ? 'Exit Race' : 'Calder Race';

    this.btnTod.hidden = !isActiveDrive;
    this.showroomScoresPill.hidden = isActiveDrive;
    this.drivingHud.hidden = !isActiveDrive;
    this.cruiseControlRow.hidden = !isHighway;
    this.touchDrivePads.hidden = !isActiveDrive;
    this.showroomPaintBar.hidden = isActiveDrive;
    this.raceHud.setVisible(isRace);

    if (isHighway) {
      this.driveHints.innerHTML =
        '<span class="hint-item"><kbd>W</kbd>/<kbd>S</kbd> Speed</span> · <span class="hint-item"><kbd>A</kbd>/<kbd>D</kbd> Steer</span> · <span class="hint-item"><kbd>L</kbd> Lights</span> · <span class="hint-item"><kbd>M</kbd> Sound</span>';
    } else if (isRace) {
      this.driveHints.innerHTML =
        '<span class="hint-item"><kbd>W</kbd>/<kbd>S</kbd> Gas/Brake</span> · <span class="hint-item"><kbd>A</kbd>/<kbd>D</kbd> Steer</span> · <span class="hint-item"><kbd>R</kbd> Reset</span> · <span class="hint-item"><kbd>M</kbd> Sound</span>';
    }

    this.syncTodButtonUi();

    if (isActiveDrive) {
      this.hideSpecCard();
      // Collapse inspector in Race Mode so top-right Calder Park minimap is completely clear
      if (isRace || this.mobileQuery.matches) {
        this.inspectorOpen = false;
        this.syncInspectorDrawer();
      }
    }
    this.updateSubtitle();
  }

  private syncTodButtonUi(): void {
    if (this.stage.mode === 'race') {
      const tod = this.stage.raceTimeOfDay;
      this.btnTod.setAttribute('aria-pressed', String(tod !== 'day'));
      this.btnTodIcon.textContent = tod === 'day' ? '☀️' : tod === 'golden' ? '🌅' : '🌙';
      this.btnTodLabel.textContent = tod === 'day' ? 'Track Day' : tod === 'golden' ? 'Golden' : 'Night';
    } else {
      const isNight = this.stage.timeOfDay === 'midnight';
      this.btnTod.setAttribute('aria-pressed', String(isNight));
      this.btnTodIcon.textContent = isNight ? '🌙' : '🌅';
      this.btnTodLabel.textContent = isNight ? 'Midnight' : 'Sunset';
    }
  }

  private bindPrimaryDock(): void {
    this.btnDrive.addEventListener('click', () => {
      this.applyModeUi(this.stage.mode === 'highway' ? 'showroom' : 'highway');
    });

    this.btnRace.addEventListener('click', () => {
      this.applyModeUi(this.stage.mode === 'race' ? 'showroom' : 'race');
    });

    this.btnTod.addEventListener('click', () => {
      if (this.stage.mode === 'race') {
        this.stage.cycleRaceTimeOfDay();
      } else {
        this.stage.toggleTimeOfDay();
      }
      this.syncTodButtonUi();
      this.updateSubtitle();
    });

    this.showroomScoresPill.addEventListener('click', () => {
      void this.raceHud.openLeaderboard('top');
    });

    this.btnLights.addEventListener('click', () => {
      this.toggleHeadlightsUi();
    });

    this.btnXray.addEventListener('click', () => {
      const currentlyActive = this.stage.xrayAmount > 0.15;
      this.setXRayUi(currentlyActive ? 0 : 92);
    });

    this.btnBrick.addEventListener('click', () => {
      this.audio.playUiClick();
      const isBrick = this.stage.toggleBrickMode();
      this.btnBrick.setAttribute('aria-pressed', String(isBrick));
      this.updateSubtitle();
      if (this.activePin && !this.specCard.hidden) {
        this.renderPinSpec(this.activePin);
      }
    });

    this.btnAudio.addEventListener('click', () => {
      const muted = this.audio.toggleMuted();
      this.syncAudioUi();
      if (!muted) {
        this.audio.playUiClick();
      }
    });

    this.btnInspector.addEventListener('click', () => {
      this.inspectorOpen = !this.inspectorOpen;
      this.syncInspectorDrawer();
      if (this.inspectorOpen && this.mobileQuery.matches) {
        this.hideSpecCard();
      }
    });

    this.inspectorClose.addEventListener('click', () => {
      this.inspectorOpen = false;
      this.syncInspectorDrawer();
    });
  }

  private bindInspectorControls(): void {
    this.xraySlider.addEventListener('input', () => {
      this.setXRayUi(Number(this.xraySlider.value));
    });

    this.explodeSlider.addEventListener('input', () => {
      const val = Number(this.explodeSlider.value);
      this.explodeVal.textContent = `${val}%`;
      this.stage.setExplode(val / 100);
    });

    this.cruiseSlider.addEventListener('input', () => {
      const kmh = Number(this.cruiseSlider.value);
      this.lastCruiseVal = kmh;
      this.cruiseVal.textContent = String(kmh);
      this.stage.setCruiseSpeedKmh(kmh);
    });

    const layerCheckboxes = document.querySelectorAll<HTMLInputElement>(
      '#layer-toggles input[data-layer]',
    );
    layerCheckboxes.forEach((cb) => {
      cb.addEventListener('change', () => {
        const layer = cb.dataset.layer as SubsystemLayer;
        this.stage.setLayerVisible(layer, cb.checked);
      });
    });

    const presetBtns = document.querySelectorAll<HTMLButtonElement>('#camera-presets button[data-cam]');
    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cam = btn.dataset.cam as CameraPresetId;
        this.stage.applyResponsiveCameraPreset(cam, false);
        if (this.mobileQuery.matches) {
          this.inspectorOpen = false;
          this.syncInspectorDrawer();
        }
      });
    });

    this.pinsToggle.addEventListener('change', () => {
      this.stage.setPinsEnabled(this.pinsToggle.checked);
      if (!this.pinsToggle.checked) this.hideSpecCard();
    });

    this.turntableToggle.addEventListener('change', () => {
      this.stage.setTurntableSpin(this.turntableToggle.checked);
    });

    this.plateInput.addEventListener('input', () => {
      const formatted = this.stage.setPlateText(this.plateInput.value);
      void this.leaderboard.syncPlateMetadata(
        formatted,
        this.stage.carPaintColor.id,
        this.stage.racingStripe.id,
        this.stage.isBrickMode,
      );
    });

    this.musicVolumeSlider.addEventListener('input', () => {
      const pct = Number(this.musicVolumeSlider.value);
      this.musicVolumeVal.textContent = `${pct}%`;
      this.audio.setMusicVolume(pct / 100);
    });

    this.sfxVolumeSlider.addEventListener('input', () => {
      const pct = Number(this.sfxVolumeSlider.value);
      this.sfxVolumeVal.textContent = `${pct}%`;
      this.audio.setSfxVolume(pct / 100);
    });
  }

  private syncAudioUi(): void {
    const prefs = this.audio.preferences;
    const soundOn = !prefs.muted;
    this.btnAudio.setAttribute('aria-pressed', String(soundOn));
    this.btnAudioIcon.textContent = soundOn ? '🔊' : '🔇';
    this.btnAudioLabel.textContent = soundOn ? 'Sound' : 'Muted';

    const musicPct = Math.round(prefs.musicVolume * 100);
    this.musicVolumeSlider.value = String(musicPct);
    this.musicVolumeVal.textContent = `${musicPct}%`;

    const sfxPct = Math.round(prefs.sfxVolume * 100);
    this.sfxVolumeSlider.value = String(sfxPct);
    this.sfxVolumeVal.textContent = `${sfxPct}%`;
  }

  private bindKeyboardDriving(): void {
    const mapKey = (code: string): keyof import('../types.ts').DrivingInputState | null => {
      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          return 'accelerate';
        case 'KeyS':
        case 'ArrowDown':
        case 'Space':
          return 'brake';
        case 'KeyA':
        case 'ArrowLeft':
          return 'steerLeft';
        case 'KeyD':
        case 'ArrowRight':
          return 'steerRight';
        default:
          return null;
      }
    };

    const isDialogOpen = () => Boolean(document.querySelector('dialog[open]'));

    window.addEventListener('keydown', (e) => {
      if (document.activeElement instanceof HTMLInputElement || isDialogOpen()) return;
      if (e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        this.audio.toggleMuted();
        this.syncAudioUi();
        return;
      }
      const canDrive = this.stage.mode === 'highway' || this.stage.mode === 'race';
      if (!canDrive) return;

      if (e.code === 'KeyL' && !e.repeat) {
        e.preventDefault();
        this.toggleHeadlightsUi();
        return;
      }
      if (e.code === 'KeyR' && this.stage.mode === 'race' && !e.repeat) {
        e.preventDefault();
        this.stage.resetCarToTrack();
        return;
      }
      const action = mapKey(e.code);
      if (action) {
        e.preventDefault();
        this.stage.setDrivingInput({ [action]: true });
      }
    });

    window.addEventListener('keyup', (e) => {
      const action = mapKey(e.code);
      if (action) {
        this.stage.setDrivingInput({ [action]: false });
      }
    });
  }

  private toggleHeadlightsUi(): void {
    const isOn = this.stage.toggleHeadlights();
    this.btnLights.setAttribute('aria-pressed', String(isOn));
    this.btnLightsLabel.textContent = isOn ? 'ON' : 'OFF';
  }

  private bindTouchDrivingPads(): void {
    const bindHold = (
      id: string,
      key: keyof import('../types.ts').DrivingInputState,
    ) => {
      const el = document.getElementById(id);
      if (!el) return;

      const onDown = (e: PointerEvent) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add('is-pressed');
        this.stage.setDrivingInput({ [key]: true });
      };

      const onUp = (e: PointerEvent) => {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
        el.classList.remove('is-pressed');
        this.stage.setDrivingInput({ [key]: false });
      };

      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('lostpointercapture', () => {
        el.classList.remove('is-pressed');
        this.stage.setDrivingInput({ [key]: false });
      });
    };

    bindHold('touch-left', 'steerLeft');
    bindHold('touch-right', 'steerRight');
    bindHold('touch-brake', 'brake');
    bindHold('touch-gas', 'accelerate');
  }
}

function buildStripeIconSvg(id: RacingStripeId): string {
  switch (id) {
    case 'single':
      return `<svg viewBox="0 0 24 24" class="stripe-icon" aria-hidden="true"><rect x="9" y="0" width="6" height="24" fill="currentColor" /></svg>`;
    case 'double':
      return `<svg viewBox="0 0 24 24" class="stripe-icon" aria-hidden="true"><rect x="5" y="0" width="5.2" height="24" fill="currentColor" /><rect x="13.8" y="0" width="5.2" height="24" fill="currentColor" /></svg>`;
    case 'triple':
      return `<svg viewBox="0 0 24 24" class="stripe-icon" aria-hidden="true"><rect x="4" y="0" width="2" height="24" fill="currentColor" /><rect x="8.2" y="0" width="7.6" height="24" fill="currentColor" /><rect x="18" y="0" width="2" height="24" fill="currentColor" /></svg>`;
    case 'none':
    default:
      return `<svg viewBox="0 0 24 24" class="stripe-icon stripe-icon-none" aria-hidden="true"><line x1="6" y1="18" x2="18" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.72" /></svg>`;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
