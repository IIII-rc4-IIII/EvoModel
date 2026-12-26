export type SubsystemLayer =
  | 'exterior'
  | 'engine'
  | 'suspension'
  | 'brakes'
  | 'exhaust'
  | 'interior';

export type CameraPresetId =
  | 'hero'
  | 'rear'
  | 'engine'
  | 'suspension'
  | 'side'
  | 'top'
  | 'chase';

export type TimeOfDay = 'golden' | 'midnight';

export type CarPaintColorId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'indigo'
  | 'violet';

export type RacingStripeId = 'none' | 'single' | 'double' | 'triple';

export interface RacingStripePreset {
  id: RacingStripeId;
  /** Numeric shader mode passed to uStripeMode (0 = none, 1 = single, 2 = double, 3 = triple) */
  shaderMode: number;
  /** Full display name (e.g. 'Double Stripes') */
  name: string;
  /** Compact button label (e.g. 'Double') */
  label: string;
}

export interface CarPaintPreset {
  id: CarPaintColorId;
  /** Full showroom finish name (e.g. 'Lightning Blue D06', 'Rally Red') */
  name: string;
  /** Short primary/rainbow colour label (e.g. 'Red', 'Blue') */
  label: string;
  /** Vivid UI swatch hex colour */
  swatchHex: string;
  /** Metallic automotive basecoat colour for Realistic Lancer */
  metallicHex: string;
  /** Clearcoat highlight sheen colour for Realistic Lancer */
  sheenHex: string;
  /** Metallic factor tuned per pigment for clean studio reflections */
  metalness: number;
  /** Glossy ABS brick colour for Brick Build Edition */
  brickHex: string;
  /** High-contrast racing stripe colour paired with this paint */
  stripeHex: string;
  /** Subtle showroom turntable accent glow ring colour */
  glowHex: string;
}

export interface ComponentPinSpec {
  id: string;
  tag: string;
  title: string;
  description: string;
  /** World-space anchor on the un-exploded car (Three.js glTF coords: +X front, +Y up, +Z right) */
  anchor: [number, number, number];
  /** Camera position to smoothly inspect this component */
  cameraPos: [number, number, number];
  /** Camera target point */
  cameraTarget: [number, number, number];
  /** Recommended X-Ray opacity when clicked so internals are unobstructed */
  suggestedXRay?: number;
  metrics: Array<{ label: string; value: string }>;
}

export interface DrivingInputState {
  accelerate: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
}

export interface DrivingTelemetry {
  speedKmh: number;
  cruiseTargetKmh: number;
  gear: number;
  rpm: number;
  steerAngleRad: number;
  laneOffsetM: number;
  isBraking: boolean;
  distanceM: number;
  /** Normalized virtual steering wheel demand in [-1, 1] */
  steerInput?: number;
  /** Inertia-smoothed lateral lane velocity in m/s (+Z right, -Z left) */
  lateralVelMps?: number;
  /** Subtle chassis heading yaw angle during lane changes (rad, + = left) */
  laneYawRad?: number;
  /** Spring-damped outward body roll in radians (+ leans right during left turn) */
  bodyRollRad?: number;
  bodyRollVel?: number;
  /** Spring-damped longitudinal pitch in radians (+ accel squat, - brake dive) */
  bodyPitchRad?: number;
  bodyPitchVel?: number;
}

export type AppMode = 'showroom' | 'highway' | 'race';

export type RaceTimeOfDay = 'day' | 'golden' | 'night';

export type RacePhase = 'countdown' | 'racing';

export type TrackSurfaceType =
  | 'asphalt'
  | 'drag_concrete'
  | 'curb'
  | 'gravel'
  | 'grass'
  | 'wall';

export interface RaceTelemetry {
  phase: RacePhase;
  /** 0..5 red lights illuminated on start gantry (0 = lights out / racing) */
  countdownLights: number;
  countdownLabel: string;
  speedKmh: number;
  /** 0 = Reverse, 1..5 = Forward gears */
  gear: number;
  rpm: number;
  steerAngleRad: number;
  slipAngleRad: number;
  isBraking: boolean;
  surface: TrackSurfaceType;
  worldX: number;
  worldY: number;
  worldZ: number;
  yawRad: number;
  sFraction: number;
  lapNumber: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  lapValid: boolean;
  invalidReason: string | null;
  /** True while the car is currently off the racing surface (grass/gravel/wall) */
  isOffTrack: boolean;
  /** True if the car went off-track earlier in the current lap (lap still counts) */
  hadOffTrack: boolean;
  currentSector: 1 | 2 | 3;
  sectorTimesMs: [number | null, number | null, number | null];
  bestSectorTimesMs: [number | null, number | null, number | null];
  nextTurnNum: number;
  checkpointsPassed: number;
  /** Normalized 0..1 barrier deflection impact severity on the current physics tick */
  barrierImpact?: number;
}

export interface AudioPreferences {
  muted: boolean;
  /** 0..1 music bus gain */
  musicVolume: number;
  /** 0..1 engine & SFX bus gain */
  sfxVolume: number;
}

export interface CompletedLapEvent {
  lapNumber: number;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  valid: boolean;
  invalidReason?: string | null;
  isPersonalBest: boolean;
}

export interface LeaderboardEntry {
  uid: string;
  plate: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  paintId: CarPaintColorId;
  stripeId: RacingStripeId;
  isBrick: boolean;
  updatedAtMs: number;
}

export interface LapHistoryEntry {
  id: string;
  plate: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  paintId: CarPaintColorId;
  stripeId: RacingStripeId;
  isBrick: boolean;
  recordedAtMs: number;
  /** True when this lap established a new personal best at the time it was set */
  wasNewBest: boolean;
}

export const ALL_SUBSYSTEM_LAYERS: SubsystemLayer[] = [
  'exterior',
  'engine',
  'suspension',
  'brakes',
  'exhaust',
  'interior',
];
