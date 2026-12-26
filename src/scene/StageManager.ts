import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import type {
  AppMode,
  CameraPresetId,
  CarPaintColorId,
  CarPaintPreset,
  CompletedLapEvent,
  ComponentPinSpec,
  DrivingInputState,
  DrivingTelemetry,
  RaceTelemetry,
  RaceTimeOfDay,
  RacingStripeId,
  RacingStripePreset,
  SubsystemLayer,
  TimeOfDay,
} from '../types.ts';
import { DynamicPlateTexture } from '../materials/plateTexture.ts';
import {
  applyCarPaintColor,
  applyRacingStripe,
  createManagedMaterialRegistry,
  DEFAULT_CAR_PAINT_ID,
  DEFAULT_RACING_STRIPE_ID,
  getCarPaintPreset,
  getRacingStripePreset,
  updateVehicleLights,
  type ManagedMaterialRegistry,
} from '../materials/carMaterials.ts';
import {
  loadBrickLancerRig,
  loadRealisticLancerRig,
  type CarModelRig,
} from '../car/CarAssembly.ts';
import { XRayAndExplodeController } from '../modes/xrayController.ts';
import { BrickTransitionController } from '../modes/brickTransition.ts';
import { CalloutPinManager } from '../modes/calloutPins.ts';
import {
  buildShowroomEnvironment,
  ShowroomEnvironment,
} from '../environments/showroom.ts';
import {
  createCarHeadlightRig,
  EndlessRoadEnvironment,
  type CarHeadlightRigHandle,
} from '../environments/endlessRoad.ts';
import { CalderParkEnvironment } from '../environments/calderPark.ts';
import {
  computeRoadBumpOffsets,
  computeWheelSpinDelta,
  stepDrivingPhysics,
} from '../environments/drivingKinematics.ts';
import {
  createGridStartState,
  createResetOnTrackState,
  stepRacePhysics,
  type RaceCarState,
} from '../race/racePhysics.ts';
import { RaceSessionController } from '../race/lapTimer.ts';

interface CameraGoal {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  active: boolean;
}

export interface StageCallbacks {
  onLoadProgress: (fraction: number, label: string) => void;
  onPinSelect: (pin: ComponentPinSpec) => void;
  onTelemetry: (telemetry: DrivingTelemetry) => void;
  onRaceTelemetry?: (telemetry: RaceTelemetry) => void;
  onCompletedLap?: (lap: CompletedLapEvent) => void;
}

const PLATE_STORAGE_KEY = 'evomodel_custom_plate_v1';
const SUSPENSION_FRONT_AXLE_X = 1.335;
const SUSPENSION_REAR_AXLE_X = -1.300;
const SUSPENSION_HALF_TRACK_Z = 0.765;

function wrapAngleDelta(rad: number): number {
  let d = (rad + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

const CAMERA_PRESETS: Record<CameraPresetId, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [5.05, 1.54, 4.05], target: [0.42, 0.55, 0.0] },
  rear: { pos: [-4.75, 1.52, -3.35], target: [-0.15, 0.60, 0.0] },
  engine: { pos: [2.55, 1.65, 1.65], target: [1.36, 0.52, 0.0] },
  suspension: { pos: [2.35, 0.85, 2.05], target: [1.30, 0.44, 0.48] },
  side: { pos: [0.0, 1.12, 5.65], target: [0.0, 0.62, 0.0] },
  top: { pos: [0.05, 6.2, 0.35], target: [0.0, 0.45, 0.0] },
  // Cinematic rear-3/4 chase view looking across the car out toward the golden ocean & sunset horizon (+Z)!
  chase: { pos: [-5.45, 1.68, -2.55], target: [1.35, 0.72, 0.45] },
};

export class StageManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly viewportContainer: HTMLElement;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly plateTexture: DynamicPlateTexture;
  private readonly materialRegistry: ManagedMaterialRegistry;
  private readonly showroom: ShowroomEnvironment;
  private readonly headlightRig: CarHeadlightRigHandle;
  private endlessRoad: EndlessRoadEnvironment | null = null;
  private calderPark: CalderParkEnvironment | null = null;
  private readonly showroomEnvMap: THREE.Texture;

  // Unified constant-topology lighting rig (always visible across all modes so WebGL
  // NEVER recompiles shaders when switching Showroom/Highway/Race or toggling headlights!)
  private readonly sceneBgColor = new THREE.Color('#090b10');
  private readonly sceneFog = new THREE.FogExp2('#090b10', 0.032);
  private readonly sceneHemiLight: THREE.HemisphereLight;
  private readonly sceneKeyLight: THREE.DirectionalLight;
  private readonly sceneKeyTarget = new THREE.Object3D();
  private readonly sceneRimLight: THREE.DirectionalLight;
  private readonly sceneFillLight: THREE.DirectionalLight;

  private readonly carAnchor = new THREE.Group();
  private readonly carBodyTiltGroup = new THREE.Group();

  private realisticRig!: CarModelRig;
  private brickRig: CarModelRig | null = null;
  private brickLoadPromise: Promise<void> | null = null;
  private xrayCtrl!: XRayAndExplodeController;
  private brickCtrl!: BrickTransitionController;
  private pinMgr: CalloutPinManager;

  private readonly callbacks: StageCallbacks;
  private readonly isMobile: boolean;

  private viewportW: number;
  private viewportH: number;
  private activeMode: AppMode = 'showroom';
  private headlightsOn = true;
  private turntableSpin = false;
  private carPaintId: CarPaintColorId = DEFAULT_CAR_PAINT_ID;
  private racingStripeId: RacingStripeId = DEFAULT_RACING_STRIPE_ID;
  private elapsedSec = 0;
  private lastFrameMs = performance.now();
  private rafId = 0;
  private isPaused = false;
  private isDisposed = false;
  private shadowMapDirty = true;
  private lastLightSyncKey = '';
  private readonly bumpsScratch = { fl: 0, fr: 0, rl: 0, rr: 0 };

  private drivingInput: DrivingInputState = {
    accelerate: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
  };

  private telemetry: DrivingTelemetry = {
    speedKmh: 90,
    cruiseTargetKmh: 90,
    gear: 4,
    rpm: 3100,
    steerAngleRad: 0,
    laneOffsetM: 0,
    isBraking: false,
    distanceM: 0,
    steerInput: 0,
    lateralVelMps: 0,
    laneYawRad: 0,
    bodyRollRad: 0,
    bodyRollVel: 0,
    bodyPitchRad: 0,
    bodyPitchVel: 0,
  };

  private raceCar: RaceCarState = createGridStartState();
  private readonly raceSession = new RaceSessionController();
  private readonly chaseCamDesiredPos = new THREE.Vector3();
  private readonly chaseCamDesiredTarget = new THREE.Vector3();
  private raceCamYawRad = 0;
  private raceCamLateralLag = 0;
  private raceCamDistOffset = 0;
  private raceCamApexLook = 0;

  private cameraGoal: CameraGoal = {
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    active: false,
  };

  constructor(
    canvas: HTMLCanvasElement,
    pinsLayer: HTMLElement,
    callbacks: StageCallbacks,
  ) {
    this.canvas = canvas;
    this.viewportContainer = canvas.parentElement ?? canvas;
    this.callbacks = callbacks;
    this.isMobile =
      window.matchMedia('(max-width: 768px)').matches ||
      window.matchMedia('(pointer: coarse)').matches;

    const initialSize = this.measureViewportSize();
    this.viewportW = initialSize.w;
    this.viewportH = initialSize.h;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Always pass updateStyle=false so CSS (#viewport { inline-size: 100%; block-size: 100%; })
    // stays authoritative and iOS Safari viewport transitions never leave a shrunk canvas!
    this.renderer.setSize(this.viewportW, this.viewportH, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene = new THREE.Scene();
    this.scene.background = this.sceneBgColor;
    this.scene.fog = this.sceneFog;

    const aspect = this.viewportW / this.viewportH;
    const initialFov = aspect < 0.85 ? 50 : 38;
    this.camera = new THREE.PerspectiveCamera(initialFov, aspect, 0.12, 1600);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 1.65;
    this.controls.maxDistance = 13.5;
    this.controls.maxPolarAngle = Math.PI * 0.492; // Never clip below concrete / asphalt!
    this.controls.enablePan = !this.isMobile;
    this.controls.addEventListener('start', () => {
      // Immediately hand control back to the user if they touch/drag mid-flight
      this.cameraGoal.active = false;
    });

    // Subtle selective bloom strictly for emissive headlights, brake LEDs, Fresnel rim & sunset glow
    // Run bloom at half CSS resolution (identical soft blur at ~25% fragment fill-rate cost!)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(this.viewportW * 0.5)),
        Math.max(1, Math.floor(this.viewportH * 0.5)),
      ),
      this.isMobile ? 0.14 : 0.16,
      0.38,
      1.85,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Unified constant-topology lighting rig (1 Hemi + 3 Dir [1 shadow] + 2 Spot on carAnchor)
    this.sceneHemiLight = new THREE.HemisphereLight('#d6e6ff', '#141923', 0.82);
    this.scene.add(this.sceneHemiLight);

    this.sceneKeyLight = new THREE.DirectionalLight('#f8fbff', 1.85);
    this.sceneKeyLight.position.set(4.8, 6.0, 4.2);
    this.sceneKeyLight.castShadow = true;
    const shadowSize = this.isMobile ? 1024 : 2048;
    this.sceneKeyLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sceneKeyLight.shadow.camera.near = 1.0;
    this.sceneKeyLight.shadow.camera.far = 18;
    this.sceneKeyLight.shadow.camera.left = -3.6;
    this.sceneKeyLight.shadow.camera.right = 3.6;
    this.sceneKeyLight.shadow.camera.top = 3.6;
    this.sceneKeyLight.shadow.camera.bottom = -3.6;
    this.sceneKeyLight.shadow.bias = -0.0005;
    this.sceneKeyLight.target = this.sceneKeyTarget;
    this.scene.add(this.sceneKeyLight, this.sceneKeyTarget);

    this.sceneRimLight = new THREE.DirectionalLight('#6cb4ff', 1.15);
    this.sceneRimLight.position.set(-5.2, 3.6, -4.5);
    this.scene.add(this.sceneRimLight);

    this.sceneFillLight = new THREE.DirectionalLight('#dceaff', 0.72);
    this.sceneFillLight.position.set(6.2, 1.4, 2.2);
    this.scene.add(this.sceneFillLight);

    // Studio PMREM reflection environment
    this.showroomEnvMap = buildShowroomEnvironment(this.renderer);
    this.scene.environment = this.showroomEnvMap;

    // Materials & Dynamic License Plate (persists Showroom custom plate across sessions)
    let savedPlate = 'LANCER';
    try {
      const stored = window.localStorage.getItem(PLATE_STORAGE_KEY);
      if (stored) savedPlate = stored;
    } catch {
      // Ignore storage errors
    }
    this.plateTexture = new DynamicPlateTexture(savedPlate);
    this.materialRegistry = createManagedMaterialRegistry(this.plateTexture.texture);

    // Build ONLY Showroom + Headlight Rig upfront so initial load has zero competing environment downloads!
    // Endless Road & Calder Park build lazily in the background after Showroom becomes interactive.
    this.showroom = new ShowroomEnvironment(this.isMobile);
    this.headlightRig = createCarHeadlightRig();
    this.scene.add(this.showroom.group);

    // Unified Car Anchor (moves laterally when steering on the endless highway, rotates with turntable in showroom)
    this.carBodyTiltGroup.rotation.order = 'ZYX';
    this.carAnchor.add(this.showroom.contactShadow);
    this.carAnchor.add(this.carBodyTiltGroup);
    this.carAnchor.add(this.headlightRig.group);
    this.scene.add(this.carAnchor);

    // 3D Engineering Callout Pins
    this.pinMgr = new CalloutPinManager(pinsLayer, (pin) => {
      this.focusOnPin(pin);
      this.callbacks.onPinSelect(pin);
    });

    this.applyResponsiveCameraPreset('hero', true);
    window.addEventListener('resize', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.viewportContainer);
    } else {
      this.resizeObserver = null;
    }
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public async init(): Promise<void> {
    // Load ONLY the 5 realistic GLBs during the initial loading curtain (defers 1.5 MB Brick Build GLB & tracks)
    this.realisticRig = await loadRealisticLancerRig(
      this.materialRegistry,
      (fraction, label) => this.callbacks.onLoadProgress(fraction * 0.92, label),
    );
    this.carBodyTiltGroup.add(this.realisticRig.root);

    this.xrayCtrl = new XRayAndExplodeController(
      [this.realisticRig],
      this.materialRegistry,
    );
    this.brickCtrl = new BrickTransitionController(this.realisticRig, null);

    const activePaint = applyCarPaintColor(this.materialRegistry, this.carPaintId);
    this.showroom.setAccentColor(activePaint.glowHex);
    applyRacingStripe(this.materialRegistry, this.racingStripeId);

    this.applyShowroomLighting();
    this.syncLights(true);

    // Pre-compile ONLY Showroom + Realistic Car + Headlight beams before lifting the loading curtain
    this.callbacks.onLoadProgress(0.98, 'Preparing Showroom…');
    this.headlightRig.setHeadlightsState(true, 14, 0.055);
    await this.compileSceneAsync();
    this.syncLights(true);

    // Sync canvas to settled layout before first rendered frame
    this.handleResize();

    this.shadowMapDirty = true;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.animate);

    // Warm up Brick Build rig, Endless Highway & Calder Park in background idle slices so mode switches stay instant!
    this.scheduleBackgroundWarmup();
  }

  private async compileSceneAsync(): Promise<void> {
    this.scene.updateMatrixWorld(true);
    try {
      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }
    } catch {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private async compileHiddenObjectAsync(obj: THREE.Object3D): Promise<void> {
    if (this.isDisposed) return;
    const prev = obj.visible;
    obj.visible = true;
    obj.updateMatrixWorld(true);
    let pending: Promise<THREE.Object3D> | null = null;
    try {
      if (typeof this.renderer.compileAsync === 'function') {
        // compileAsync kicks off synchronous compile(obj, camera, scene) immediately and polls
        // KHR_parallel_shader_compile asynchronously, so we restore visibility synchronously
        // before returning to prevent obj from ever flashing on screen during a frame!
        pending = this.renderer.compileAsync(obj, this.camera, this.scene);
      } else {
        this.renderer.compile(obj, this.camera, this.scene);
      }
    } catch {
      this.renderer.compile(obj, this.camera, this.scene);
    } finally {
      obj.visible = prev;
    }
    if (pending) {
      await pending;
    }
  }

  private ensureEndlessRoad(): EndlessRoadEnvironment {
    if (!this.endlessRoad) {
      this.endlessRoad = new EndlessRoadEnvironment(this.isMobile);
      this.endlessRoad.setVisible(this.activeMode === 'highway');
      this.scene.add(this.endlessRoad.group);
    }
    return this.endlessRoad;
  }

  private ensureCalderPark(): CalderParkEnvironment {
    if (!this.calderPark) {
      this.calderPark = new CalderParkEnvironment(this.isMobile);
      this.calderPark.setVisible(this.activeMode === 'race');
      this.scene.add(this.calderPark.group);
    }
    return this.calderPark;
  }

  private ensureBrickRigLoaded(): Promise<void> {
    if (this.brickRig) return Promise.resolve();
    if (this.brickLoadPromise) return this.brickLoadPromise;

    this.brickLoadPromise = (async () => {
      const brick = await loadBrickLancerRig(this.materialRegistry);
      if (this.isDisposed) return;
      this.brickRig = brick;
      this.carBodyTiltGroup.add(brick.root);
      this.xrayCtrl.addRig(brick);
      applyCarPaintColor(this.materialRegistry, this.carPaintId);
      applyRacingStripe(this.materialRegistry, this.racingStripeId);
      this.syncLights(true);
      await this.compileHiddenObjectAsync(brick.root);
      if (this.isDisposed) return;
      this.brickCtrl.attachBrickRig(brick);
      this.shadowMapDirty = true;
    })().catch((err) => {
      console.warn('Background Brick Build rig load failed:', err);
      this.brickLoadPromise = null;
    });

    return this.brickLoadPromise;
  }

  private scheduleBackgroundWarmup(): void {
    const yieldIdle = (delayMs: number): Promise<void> =>
      new Promise((resolve) => {
        window.setTimeout(() => {
          const ric = (window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
          }).requestIdleCallback;
          if (typeof ric === 'function') {
            ric(() => resolve(), { timeout: 1200 });
          } else {
            resolve();
          }
        }, delayMs);
      });

    void (async () => {
      // 1. Stream Brick Build GLB & precompile its shaders after Showroom settles
      await yieldIdle(300);
      if (this.isDisposed) return;
      await this.ensureBrickRigLoaded();

      // 2. Build & precompile Endless Highway
      await yieldIdle(350);
      if (this.isDisposed) return;
      if (!this.endlessRoad) {
        const road = this.ensureEndlessRoad();
        await this.compileHiddenObjectAsync(road.group);
      }

      // 3. Build & precompile Calder Park Raceway
      await yieldIdle(450);
      if (this.isDisposed) return;
      if (!this.calderPark) {
        const calder = this.ensureCalderPark();
        await this.compileHiddenObjectAsync(calder.group);
      }
    })();
  }

  private measureViewportSize(): { w: number; h: number } {
    const rect = this.viewportContainer.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    return { w, h };
  }

  public get mode(): AppMode {
    return this.activeMode;
  }

  public get isDriving(): boolean {
    return this.activeMode === 'highway';
  }

  public get isRacing(): boolean {
    return this.activeMode === 'race';
  }

  public get isBrickMode(): boolean {
    return this.brickCtrl?.isBrickMode ?? false;
  }

  public get timeOfDay(): TimeOfDay {
    return this.endlessRoad?.timeOfDay ?? 'golden';
  }

  public get raceTimeOfDay(): RaceTimeOfDay {
    return this.calderPark?.timeOfDay ?? 'day';
  }

  public get isHeadlightsOn(): boolean {
    return this.headlightsOn;
  }

  public get xrayAmount(): number {
    return this.xrayCtrl?.xrayAmount ?? 0;
  }

  public get carPaintColor(): CarPaintPreset {
    return getCarPaintPreset(this.carPaintId);
  }

  public get plateText(): string {
    return this.plateTexture.text;
  }

  public setCarPaintColor(colorId: CarPaintColorId): CarPaintPreset {
    const preset = applyCarPaintColor(this.materialRegistry, colorId);
    this.carPaintId = preset.id;
    this.showroom.setAccentColor(preset.glowHex);
    return preset;
  }

  public get racingStripe(): RacingStripePreset {
    return getRacingStripePreset(this.racingStripeId);
  }

  public setRacingStripe(stripeId: RacingStripeId): RacingStripePreset {
    const preset = applyRacingStripe(this.materialRegistry, stripeId);
    this.racingStripeId = preset.id;
    return preset;
  }

  public setXRay(amount: number): void {
    this.xrayCtrl?.setXRay(amount);
  }

  public setExplode(amount: number): void {
    this.xrayCtrl?.setExplode(amount);
    this.shadowMapDirty = true;
  }

  public setLayerVisible(layer: SubsystemLayer, visible: boolean): void {
    this.xrayCtrl?.setLayerVisible(layer, visible);
    this.shadowMapDirty = true;
  }

  public setPinsEnabled(enabled: boolean): void {
    this.pinMgr.setEnabled(enabled);
  }

  public clearActivePin(): void {
    this.pinMgr.setActive(null);
  }

  public setTurntableSpin(enabled: boolean): void {
    this.turntableSpin = enabled;
  }

  public setPlateText(raw: string): string {
    const formatted = this.plateTexture.update(raw);
    try {
      window.localStorage.setItem(PLATE_STORAGE_KEY, formatted);
    } catch {
      // Ignore storage errors
    }
    return formatted;
  }

  public toggleBrickMode(): boolean {
    void this.ensureBrickRigLoaded();
    const next = this.brickCtrl.toggle();
    this.xrayCtrl?.markDirty();
    this.shadowMapDirty = true;
    return next;
  }

  public setKnownPersonalBest(bestMs: number | null): void {
    this.raceSession.setKnownPersonalBest(bestMs);
  }

  public setDrivingMode(drive: boolean): void {
    this.setMode(drive ? 'highway' : 'showroom');
  }

  public setMode(nextMode: AppMode): void {
    if (nextMode === this.activeMode) return;
    this.activeMode = nextMode;

    if (nextMode === 'highway') {
      this.ensureEndlessRoad();
    } else if (nextMode === 'race') {
      this.ensureCalderPark();
    }

    this.showroom.setVisible(nextMode === 'showroom');
    this.endlessRoad?.setVisible(nextMode === 'highway');
    this.calderPark?.setVisible(nextMode === 'race');

    // Clear active driving inputs on mode switch
    this.drivingInput = {
      accelerate: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
    };

    const isPortrait = this.viewportW / this.viewportH < 0.85;
    this.camera.fov = isPortrait ? 52 : 38;
    this.camera.updateProjectionMatrix();

    if (nextMode === 'highway') {
      this.controls.enabled = true;
      this.carAnchor.position.set(0, 0, 0);
      this.carAnchor.rotation.set(0, 0, 0);
      this.carBodyTiltGroup.position.set(0, 0, 0);
      this.carBodyTiltGroup.rotation.set(0, 0, 0);
      this.showroom.turntableGroup.rotation.y = 0;
      this.telemetry.laneOffsetM = 0;
      this.telemetry.steerInput = 0;
      this.telemetry.steerAngleRad = 0;
      this.telemetry.lateralVelMps = 0;
      this.telemetry.laneYawRad = 0;
      this.telemetry.bodyRollRad = 0;
      this.telemetry.bodyRollVel = 0;
      this.telemetry.bodyPitchRad = 0;
      this.telemetry.bodyPitchVel = 0;
      this.telemetry.speedKmh = Math.max(this.telemetry.cruiseTargetKmh, 70);
      this.telemetry.cruiseTargetKmh = this.telemetry.speedKmh;
      this.updateAtmosphereForDrive();
      this.applyResponsiveCameraPreset('chase', false);
      this.pinMgr.setActive(null);
    } else if (nextMode === 'race') {
      this.controls.enabled = false;
      this.cameraGoal.active = false;
      this.showroom.turntableGroup.rotation.y = 0;
      this.pinMgr.setActive(null);
      this.restartRaceSession();
      this.updateAtmosphereForRace();
    } else {
      // Showroom
      this.controls.enabled = true;
      this.carAnchor.position.set(0, 0, 0);
      this.carAnchor.rotation.set(0, 0, 0);
      this.carBodyTiltGroup.position.set(0, 0, 0);
      this.carBodyTiltGroup.rotation.set(0, 0, 0);
      this.resetWheelSteering();
      this.sceneBgColor.setHex(0x090b10);
      this.sceneFog.color.setHex(0x090b10);
      this.sceneFog.density = 0.032;
      this.renderer.toneMappingExposure = 1.08;
      this.applyShowroomLighting();
      this.applyResponsiveCameraPreset('hero', false);
    }

    this.shadowMapDirty = true;
    this.syncLights(true);
  }

  public restartRaceSession(): void {
    this.raceCar = createGridStartState();
    this.raceSession.resetSession(true);
    this.carAnchor.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
    this.carAnchor.rotation.set(0, this.raceCar.yawRad, 0);
    this.carBodyTiltGroup.position.set(0, 0, 0);
    this.carBodyTiltGroup.rotation.set(0, 0, this.raceCar.slopePitchRad);
    this.resetWheelSteering();
    this.snapRaceChaseCamera();
    const calder = this.ensureCalderPark();
    calder.update(this.raceCar.x, this.raceCar.y, this.raceCar.z, this.raceSession.countdownLights);
    const raceLight = calder.getLightingPreset();
    this.sceneKeyLight.position.set(
      this.raceCar.x + raceLight.sunOffset[0],
      this.raceCar.y + raceLight.sunOffset[1],
      this.raceCar.z + raceLight.sunOffset[2],
    );
    this.sceneKeyTarget.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
    this.sceneKeyTarget.updateMatrixWorld();
    this.shadowMapDirty = true;
    const { telemetry } = this.raceSession.update(this.raceCar, 0);
    this.callbacks.onRaceTelemetry?.(telemetry);
  }

  public resetCarToTrack(): void {
    if (this.activeMode !== 'race') return;
    this.raceCar = createResetOnTrackState(this.raceCar);
    this.raceSession.invalidateCurrentLap('TRACK RESET');
    this.carAnchor.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
    this.carAnchor.rotation.set(0, this.raceCar.yawRad, 0);
    this.carBodyTiltGroup.position.set(0, 0, 0);
    this.carBodyTiltGroup.rotation.set(0, 0, this.raceCar.slopePitchRad);
    this.snapRaceChaseCamera();
    this.shadowMapDirty = true;
  }

  private snapRaceChaseCamera(): void {
    this.raceCamYawRad = this.raceCar.yawRad;
    this.raceCamLateralLag = 0;
    this.raceCamDistOffset = 0;
    this.raceCamApexLook = 0;
    const fwdX = Math.cos(this.raceCar.yawRad);
    const fwdZ = -Math.sin(this.raceCar.yawRad);
    const aspect = this.viewportW / this.viewportH;
    const distBack = aspect < 0.85 ? 8.2 : 6.9;
    const heightUp = aspect < 0.85 ? 2.85 : 2.38;

    this.camera.position.set(
      this.raceCar.x - fwdX * distBack,
      this.raceCar.y + heightUp,
      this.raceCar.z - fwdZ * distBack,
    );
    this.controls.target.set(
      this.raceCar.x + fwdX * 6.5,
      this.raceCar.y + 0.95,
      this.raceCar.z + fwdZ * 6.5,
    );
    this.camera.lookAt(this.controls.target);
  }

  public toggleTimeOfDay(): TimeOfDay {
    const road = this.ensureEndlessRoad();
    const next: TimeOfDay = road.timeOfDay === 'golden' ? 'midnight' : 'golden';
    road.applyTimeOfDay(next);
    if (this.activeMode === 'highway') {
      this.updateAtmosphereForDrive();
    }
    this.syncLights();
    return next;
  }

  public cycleRaceTimeOfDay(): RaceTimeOfDay {
    const calder = this.ensureCalderPark();
    const order: RaceTimeOfDay[] = ['day', 'golden', 'night'];
    const idx = order.indexOf(calder.timeOfDay);
    const next = order[(idx + 1) % order.length];
    calder.applyTimeOfDay(next);
    if (this.activeMode === 'race') {
      this.updateAtmosphereForRace();
    }
    this.syncLights();
    return next;
  }

  public toggleHeadlights(): boolean {
    this.headlightsOn = !this.headlightsOn;
    this.syncLights();
    return this.headlightsOn;
  }

  public setCruiseSpeedKmh(kmh: number): void {
    this.telemetry.cruiseTargetKmh = THREE.MathUtils.clamp(kmh, 0, 180);
  }

  public setDrivingInput(partial: Partial<DrivingInputState>): void {
    this.drivingInput = { ...this.drivingInput, ...partial };
  }

  public applyResponsiveCameraPreset(presetId: CameraPresetId, instant = false): void {
    const preset = CAMERA_PRESETS[presetId];
    const aspect = this.viewportW / this.viewportH;
    // Pull camera cleanly back on tall portrait iPhone screens so the entire car fits side-to-side!
    const portraitScale = aspect < 0.72 ? 1.48 : aspect < 0.95 ? 1.24 : 1.0;

    const target = new THREE.Vector3(...preset.target);
    const offset = new THREE.Vector3(...preset.pos).sub(target).multiplyScalar(portraitScale);
    const pos = target.clone().add(offset);

    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      this.cameraGoal.active = false;
    } else {
      this.cameraGoal.pos.copy(pos);
      this.cameraGoal.target.copy(target);
      this.cameraGoal.active = true;
    }
  }

  public focusOnPin(pin: ComponentPinSpec): void {
    const aspect = this.viewportW / this.viewportH;
    const portraitScale = aspect < 0.75 ? 1.32 : 1.0;

    // Transform anchor/camera by carAnchor rotation in case turntable rotated!
    const rotY = this.carAnchor.rotation.y;
    const target = new THREE.Vector3(...pin.cameraTarget).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      rotY,
    );
    const basePos = new THREE.Vector3(...pin.cameraPos).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      rotY,
    );
    const offset = basePos.clone().sub(target).multiplyScalar(portraitScale);

    this.cameraGoal.target.copy(target);
    this.cameraGoal.pos.copy(target).add(offset);
    this.cameraGoal.active = true;
  }

  private configureKeyShadowFrustum(near: number, far: number, halfExtent: number): void {
    const cam = this.sceneKeyLight.shadow.camera;
    if (
      cam.near === near &&
      cam.far === far &&
      cam.right === halfExtent
    ) {
      return;
    }
    cam.near = near;
    cam.far = far;
    cam.left = -halfExtent;
    cam.right = halfExtent;
    cam.top = halfExtent;
    cam.bottom = -halfExtent;
    cam.updateProjectionMatrix();
  }

  private applyShowroomLighting(): void {
    this.sceneHemiLight.color.set('#d6e6ff');
    this.sceneHemiLight.groundColor.set('#141923');
    this.sceneHemiLight.intensity = 0.82;

    this.sceneKeyLight.color.set('#f8fbff');
    this.sceneKeyLight.intensity = 1.85;
    this.sceneKeyLight.position.set(4.8, 6.0, 4.2);
    this.sceneKeyTarget.position.set(0, 0, 0);
    this.sceneKeyTarget.updateMatrixWorld();
    this.configureKeyShadowFrustum(1.0, 18, 3.6);

    this.sceneRimLight.intensity = 1.15;
    this.sceneFillLight.intensity = 0.72;
  }

  private updateAtmosphereForDrive(): void {
    const road = this.ensureEndlessRoad();
    const fogHex = road.getFogHex();
    this.sceneBgColor.setHex(fogHex);
    this.sceneFog.color.setHex(fogHex);
    this.sceneFog.density = road.timeOfDay === 'golden' ? 0.0052 : 0.0072;
    this.renderer.toneMappingExposure = road.timeOfDay === 'golden' ? 1.05 : 1.18;

    const preset = road.getLightingPreset();
    this.sceneHemiLight.color.set(preset.hemiSky);
    this.sceneHemiLight.groundColor.set(preset.hemiGround);
    this.sceneHemiLight.intensity = preset.hemiIntensity;

    this.sceneKeyLight.color.set(preset.sunColor);
    this.sceneKeyLight.intensity = preset.sunIntensity;
    this.sceneKeyLight.position.set(preset.sunPos[0], preset.sunPos[1], preset.sunPos[2]);
    this.sceneKeyTarget.position.set(0, 0, 0);
    this.sceneKeyTarget.updateMatrixWorld();
    this.configureKeyShadowFrustum(2.0, 70, 8.0);

    this.sceneRimLight.intensity = 0;
    this.sceneFillLight.intensity = 0;
    this.shadowMapDirty = true;
  }

  private updateAtmosphereForRace(): void {
    const calder = this.ensureCalderPark();
    const fogHex = calder.getFogHex();
    this.sceneBgColor.setHex(fogHex);
    this.sceneFog.color.setHex(fogHex);
    this.sceneFog.density = calder.getFogDensity();
    this.renderer.toneMappingExposure = calder.getExposure();

    const preset = calder.getLightingPreset();
    this.sceneHemiLight.color.set(preset.hemiSky);
    this.sceneHemiLight.groundColor.set(preset.hemiGround);
    this.sceneHemiLight.intensity = preset.hemiIntensity;

    this.sceneKeyLight.color.set(preset.sunColor);
    this.sceneKeyLight.intensity = preset.sunIntensity;
    this.sceneKeyLight.position.set(
      this.raceCar.x + preset.sunOffset[0],
      this.raceCar.y + preset.sunOffset[1],
      this.raceCar.z + preset.sunOffset[2],
    );
    this.sceneKeyTarget.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
    this.sceneKeyTarget.updateMatrixWorld();
    this.configureKeyShadowFrustum(2.0, 90, this.isMobile ? 16 : 22);

    this.sceneRimLight.intensity = 0;
    this.sceneFillLight.intensity = 0;
    this.shadowMapDirty = true;
  }

  private syncLights(force = false): void {
    const highwayMidnight = this.activeMode === 'highway' && this.endlessRoad?.timeOfDay === 'midnight';
    const raceNight = this.activeMode === 'race' && this.calderPark?.timeOfDay === 'night';
    const midnightBoost = highwayMidnight || raceNight;
    const beamRigActive =
      (this.activeMode === 'highway' && this.headlightsOn) ||
      (this.activeMode === 'race' && this.headlightsOn && this.calderPark?.timeOfDay !== 'day');

    const activeHeadlights =
      this.activeMode === 'showroom' ? true : this.headlightsOn;
    const braking =
      (this.activeMode === 'highway' && this.telemetry.isBraking) ||
      (this.activeMode === 'race' && this.raceCar.isBraking);

    let spotIntensity = 0;
    let beamOpacity = 0;
    if (beamRigActive) {
      const p =
        this.activeMode === 'highway'
          ? this.endlessRoad?.getLightingPreset()
          : this.calderPark?.getLightingPreset();
      if (p) {
        spotIntensity = p.spotIntensity;
        beamOpacity = p.beamOpacity;
      }
    }

    const syncKey = `${this.activeMode}|${activeHeadlights ? 1 : 0}|${midnightBoost ? 1 : 0}|${braking ? 1 : 0}|${beamRigActive ? 1 : 0}|${spotIntensity}|${beamOpacity}`;
    if (!force && syncKey === this.lastLightSyncKey) {
      return;
    }
    this.lastLightSyncKey = syncKey;

    this.headlightRig.setHeadlightsState(beamRigActive, spotIntensity, beamOpacity);
    updateVehicleLights(this.materialRegistry, {
      headlightsOn: activeHeadlights,
      midnightBoost,
      braking,
    });
  }

  private resetWheelSteering(): void {
    for (const rig of [this.realisticRig, this.brickRig]) {
      if (!rig) continue;
      rig.wheels.flSteer.rotation.y = 0;
      rig.wheels.frSteer.rotation.y = 0;
    }
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.isPaused = true;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (this.isPaused) {
      this.isPaused = false;
      this.lastFrameMs = performance.now();
      if (!this.rafId) {
        this.rafId = requestAnimationFrame(this.animate);
      }
    }
  };

  private handleResize = (): void => {
    const { w, h } = this.measureViewportSize();
    const dpr = Math.min(window.devicePixelRatio, 2);
    const canvasNeedsSync =
      this.canvas.width !== Math.round(w * dpr) ||
      this.canvas.height !== Math.round(h * dpr);
    if (w === this.viewportW && h === this.viewportH && !canvasNeedsSync) {
      return;
    }
    this.viewportW = w;
    this.viewportH = h;
    const aspect = w / h;
    const wasPortrait = this.camera.aspect < 0.85;
    const isPortrait = aspect < 0.85;
    this.camera.fov = isPortrait ? 52 : 38;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    if (wasPortrait !== isPortrait && this.activeMode !== 'race') {
      this.applyResponsiveCameraPreset(this.activeMode === 'highway' ? 'chase' : 'hero', true);
    }
  };

  private animate = (nowMs: number): void => {
    if (this.isPaused) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    // 1. Update Brick Build wave transition
    const wasBrickAnimating = this.brickCtrl.isAnimating;
    this.brickCtrl.update(dt);
    const isBrickAnimating = this.brickCtrl.isAnimating || wasBrickAnimating;

    // 2. Mode animation (Showroom vs Endless Highway vs Calder Park Race)
    let bumps: { fl: number; fr: number; rl: number; rr: number } | undefined;

    if (this.activeMode === 'highway') {
      this.telemetry = stepDrivingPhysics(this.telemetry, this.drivingInput, dt);
      this.endlessRoad?.update(this.telemetry.distanceM, this.elapsedSec);

      // Weighted lateral lane position, subtle lane-change yaw, and outward spring-damped body roll & pitch
      this.carAnchor.position.z = this.telemetry.laneOffsetM;
      this.carAnchor.rotation.y = this.telemetry.laneYawRad ?? 0;

      const bodyRoll = this.telemetry.bodyRollRad ?? 0;
      const bodyPitch = this.telemetry.bodyPitchRad ?? 0;
      const bodyHeaveY = -Math.min(
        0.022,
        Math.abs(bodyRoll) * 0.15 + Math.max(0, -bodyPitch) * 0.16 + Math.max(0, bodyPitch) * 0.10,
      );
      this.carBodyTiltGroup.position.y = bodyHeaveY;
      this.carBodyTiltGroup.rotation.x = bodyRoll;
      this.carBodyTiltGroup.rotation.z = bodyPitch;

      const spinDelta = computeWheelSpinDelta(this.telemetry.speedKmh, dt);
      const rawBumps = computeRoadBumpOffsets(this.telemetry.distanceM, this.telemetry.speedKmh);
      const suspScale = 1 - this.xrayCtrl.explodeAmount;
      const sinRoll = Math.sin(bodyRoll);
      const sinPitch = Math.sin(bodyPitch);
      const wheelSuspOffset = (wheelX: number, wheelZ: number): number =>
        THREE.MathUtils.clamp(
          wheelZ * sinRoll - wheelX * sinPitch - bodyHeaveY,
          -0.055,
          0.055,
        ) * suspScale;

      this.bumpsScratch.fl = rawBumps.fl + wheelSuspOffset(SUSPENSION_FRONT_AXLE_X, -SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.fr = rawBumps.fr + wheelSuspOffset(SUSPENSION_FRONT_AXLE_X, SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.rl = rawBumps.rl + wheelSuspOffset(SUSPENSION_REAR_AXLE_X, -SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.rr = rawBumps.rr + wheelSuspOffset(SUSPENSION_REAR_AXLE_X, SUSPENSION_HALF_TRACK_Z);
      bumps = this.bumpsScratch;

      const pulleySpin = (this.telemetry.rpm / 60) * Math.PI * 2 * dt * 0.25;
      this.animateRigKinematics(this.telemetry.steerAngleRad, spinDelta, bumps, pulleySpin);

      this.controls.target.z = THREE.MathUtils.lerp(
        this.controls.target.z,
        this.telemetry.laneOffsetM * 0.65,
        1 - Math.exp(-dt * 3.4),
      );

      this.shadowMapDirty = true;
      this.syncLights();
      this.callbacks.onTelemetry(this.telemetry);
    } else if (this.activeMode === 'race') {
      this.raceCar = stepRacePhysics(this.raceCar, this.drivingInput, dt, {
        heldOnGrid: this.raceSession.isHeldOnGrid,
      });
      const { telemetry: raceTelemetry, completedLap } = this.raceSession.update(this.raceCar, dt);

      this.carAnchor.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
      this.carAnchor.rotation.set(0, this.raceCar.yawRad, 0);

      // Spring-damped chassis weight transfer: outward cornering body roll, braking nose-dive,
      // throttle squat, subtle load compression heave, and Calder Park hill slope pitch
      const bodyRoll = this.raceCar.bodyRollRad;
      const bodyPitch = this.raceCar.bodyPitchRad;
      const bodyHeaveY = -Math.min(
        0.024,
        Math.abs(bodyRoll) * 0.16 + Math.max(0, -bodyPitch) * 0.18 + Math.max(0, bodyPitch) * 0.10,
      );
      this.carBodyTiltGroup.position.y = bodyHeaveY;
      this.carBodyTiltGroup.rotation.x = bodyRoll;
      this.carBodyTiltGroup.rotation.z = this.raceCar.slopePitchRad + bodyPitch;

      const forwardSign = this.raceCar.vForwardMps >= 0 ? 1 : -1;
      const spinDelta =
        forwardSign * computeWheelSpinDelta(Math.abs(this.raceCar.vForwardMps) * 3.6, dt);
      const surfaceBumpBoost =
        this.raceCar.surface === 'curb'
          ? 2.2
          : this.raceCar.surface === 'gravel' || this.raceCar.surface === 'grass'
            ? 2.6
            : 1.0;
      const rawBumps = computeRoadBumpOffsets(this.raceCar.distanceM, this.raceCar.speedKmh);
      const suspScale = 1 - this.xrayCtrl.explodeAmount;
      const sinRoll = Math.sin(bodyRoll);
      const sinPitch = Math.sin(bodyPitch);
      const wheelSuspOffset = (wheelX: number, wheelZ: number): number =>
        THREE.MathUtils.clamp(
          wheelZ * sinRoll - wheelX * sinPitch - bodyHeaveY,
          -0.065,
          0.065,
        ) * suspScale;

      this.bumpsScratch.fl = rawBumps.fl * surfaceBumpBoost + wheelSuspOffset(SUSPENSION_FRONT_AXLE_X, -SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.fr = rawBumps.fr * surfaceBumpBoost + wheelSuspOffset(SUSPENSION_FRONT_AXLE_X, SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.rl = rawBumps.rl * surfaceBumpBoost + wheelSuspOffset(SUSPENSION_REAR_AXLE_X, -SUSPENSION_HALF_TRACK_Z);
      this.bumpsScratch.rr = rawBumps.rr * surfaceBumpBoost + wheelSuspOffset(SUSPENSION_REAR_AXLE_X, SUSPENSION_HALF_TRACK_Z);
      bumps = this.bumpsScratch;

      const pulleySpin = (this.raceCar.rpm / 60) * Math.PI * 2 * dt * 0.25;
      this.animateRigKinematics(this.raceCar.steerAngleRad, spinDelta, bumps, pulleySpin);

      const forwardSpeed = this.raceCar.vForwardMps;
      let desiredCamYaw = this.raceCar.yawRad;
      if (forwardSpeed > 5.0) {
        const velYaw = Math.atan2(-this.raceCar.vz, this.raceCar.vx);
        const velBlend = THREE.MathUtils.clamp((forwardSpeed - 5.0) / 15.0, 0, 1) * 0.28;
        desiredCamYaw = this.raceCar.yawRad + wrapAngleDelta(velYaw - this.raceCar.yawRad) * velBlend;
      }
      const yawDiff = wrapAngleDelta(desiredCamYaw - this.raceCamYawRad);
      const yawFollowRate = 6.2 + Math.min(1, Math.abs(yawDiff) / 0.75) * 3.0;
      this.raceCamYawRad += yawDiff * (1 - Math.exp(-dt * yawFollowRate));

      const speedWeight = Math.min(1, this.raceCar.speedKmh / 45);
      const targetLatLag =
        THREE.MathUtils.clamp(
          bodyRoll * 3.2 + this.raceCar.lateralG * 0.08,
          -0.28,
          0.28,
        ) * speedWeight;
      this.raceCamLateralLag = THREE.MathUtils.lerp(
        this.raceCamLateralLag,
        targetLatLag,
        1 - Math.exp(-dt * 4.5),
      );

      const targetApexLook =
        THREE.MathUtils.clamp(-this.raceCar.yawRateRadPerSec * 0.85, -0.95, 0.95) * speedWeight;
      this.raceCamApexLook = THREE.MathUtils.lerp(
        this.raceCamApexLook,
        targetApexLook,
        1 - Math.exp(-dt * 3.8),
      );

      const targetDistOffset = THREE.MathUtils.clamp(this.raceCar.longitudinalG * 0.42, -0.45, 0.55);
      this.raceCamDistOffset = THREE.MathUtils.lerp(
        this.raceCamDistOffset,
        targetDistOffset,
        1 - Math.exp(-dt * 3.4),
      );

      const camFwdX = Math.cos(this.raceCamYawRad);
      const camFwdZ = -Math.sin(this.raceCamYawRad);
      const camRightX = Math.sin(this.raceCamYawRad);
      const camRightZ = Math.cos(this.raceCamYawRad);
      const aspect = this.viewportW / this.viewportH;
      const isPortrait = aspect < 0.85;
      const distBack = (isPortrait ? 8.2 : 6.8) + this.raceCamDistOffset;
      const heightUp = (isPortrait ? 2.85 : 2.35) + Math.max(0, -this.raceCar.slopePitchRad) * 1.1;

      this.chaseCamDesiredPos.set(
        this.raceCar.x - camFwdX * distBack + camRightX * this.raceCamLateralLag,
        this.raceCar.y + heightUp,
        this.raceCar.z - camFwdZ * distBack + camRightZ * this.raceCamLateralLag,
      );
      this.chaseCamDesiredTarget.set(
        this.raceCar.x + camFwdX * 7.2 + camRightX * this.raceCamApexLook,
        this.raceCar.y + 1.0,
        this.raceCar.z + camFwdZ * 7.2 + camRightZ * this.raceCamApexLook,
      );

      const posBlend = 1 - Math.exp(-dt * 7.8);
      const tgtBlend = 1 - Math.exp(-dt * 8.8);
      this.camera.position.lerp(this.chaseCamDesiredPos, posBlend);
      this.controls.target.lerp(this.chaseCamDesiredTarget, tgtBlend);
      this.camera.lookAt(this.controls.target);

      const baseFov = isPortrait ? 52 : 38;
      const targetFov = baseFov + Math.min(1, this.raceCar.speedKmh / 205) * (isPortrait ? 6.5 : 7.5);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-dt * 5));
        this.camera.updateProjectionMatrix();
      }

      // Keep car-following sun shadow frustum centered on the car around the 2.28 km circuit
      const calder = this.calderPark;
      if (calder) {
        const raceLight = calder.getLightingPreset();
        this.sceneKeyLight.position.set(
          this.raceCar.x + raceLight.sunOffset[0],
          this.raceCar.y + raceLight.sunOffset[1],
          this.raceCar.z + raceLight.sunOffset[2],
        );
        this.sceneKeyTarget.position.set(this.raceCar.x, this.raceCar.y, this.raceCar.z);
        this.sceneKeyTarget.updateMatrixWorld();

        calder.update(
          this.raceCar.x,
          this.raceCar.y,
          this.raceCar.z,
          raceTelemetry.countdownLights,
        );
      }
      this.shadowMapDirty = true;
      this.syncLights();
      this.callbacks.onRaceTelemetry?.(raceTelemetry);
      if (completedLap) {
        this.callbacks.onCompletedLap?.(completedLap);
      }
    } else {
      // Idle showroom: gentle turntable rotation + subtle 850 RPM engine idle pulley motion
      if (this.turntableSpin) {
        const spinStep = dt * 0.22;
        this.carAnchor.rotation.y += spinStep;
        this.showroom.turntableGroup.rotation.y += spinStep;
        this.shadowMapDirty = true;
      }
      const idleSpin = dt * 4.2;
      const activeRig = this.brickCtrl.activeRig;
      for (const p of activeRig.wheels.pulleys) {
        p.rotation.z -= idleSpin;
      }
    }

    // 3. Update X-Ray transparency, Exploded View & bump heights
    if (this.xrayCtrl.isExplodeAnimating || isBrickAnimating) {
      this.shadowMapDirty = true;
    }
    this.xrayCtrl.update(dt, bumps, isBrickAnimating);

    // 4. Smooth Camera Preset / Pin flight (Showroom & Highway only)
    if (this.activeMode !== 'race') {
      if (this.cameraGoal.active) {
        const camBlend = 1 - Math.exp(-dt * 5.2);
        this.camera.position.lerp(this.cameraGoal.pos, camBlend);
        this.controls.target.lerp(this.cameraGoal.target, camBlend);
        if (
          this.camera.position.distanceTo(this.cameraGoal.pos) < 0.02 &&
          this.controls.target.distanceTo(this.cameraGoal.target) < 0.02
        ) {
          this.cameraGoal.active = false;
        }
      }
      this.controls.update();
    }

    this.carAnchor.updateMatrixWorld(true);

    // 5. Project 3D callout pins onto viewport (Showroom only)
    this.pinMgr.update(
      this.camera,
      this.carAnchor.matrixWorld,
      this.viewportW,
      this.viewportH,
      this.activeMode !== 'showroom',
    );

    // 6. Update shadow map only when car/light geometry actually moved
    if (this.shadowMapDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowMapDirty = false;
    }

    // 7. Render frame with ACES tone mapping + subtle bloom
    this.composer.render();
  };

  private animateRigKinematics(
    steerAngleRad: number,
    spinDelta: number,
    bumps: { fl: number; fr: number; rl: number; rr: number },
    pulleySpin: number,
  ): void {
    const animateBoth = this.brickCtrl.isAnimating;
    for (const rig of [this.realisticRig, this.brickRig]) {
      if (!rig || (!animateBoth && !rig.root.visible)) continue;
      rig.wheels.flSteer.rotation.y = steerAngleRad;
      rig.wheels.frSteer.rotation.y = steerAngleRad;
      rig.wheels.flSpin.rotation.z -= spinDelta;
      rig.wheels.frSpin.rotation.z -= spinDelta;
      rig.wheels.rlSpin.rotation.z -= spinDelta;
      rig.wheels.rrSpin.rotation.z -= spinDelta;

      for (const s of rig.wheels.frontStruts) {
        const cornerBump = s.isRight ? bumps.fr : bumps.fl;
        s.node.scale.y = THREE.MathUtils.clamp(1 - cornerBump * 2.4, 0.82, 1.18);
      }
      for (const s of rig.wheels.rearShocks) {
        const cornerBump = s.isRight ? bumps.rr : bumps.rl;
        s.node.scale.y = THREE.MathUtils.clamp(1 - cornerBump * 2.4, 0.82, 1.18);
      }
      for (const p of rig.wheels.pulleys) {
        p.rotation.z -= pulleySpin;
      }
    }
  }

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.plateTexture.dispose();
    this.showroomEnvMap.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
