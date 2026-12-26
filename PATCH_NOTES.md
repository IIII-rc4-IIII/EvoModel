# EvoModel Patch Notes

Release notes for the **2013 Lancer 3D Showcase & Calder Park Time-Attack** educational project.

---

## v0.11 - Public Release Prep, Original Emblem & Security Hardening (Dec 26, 2026)

### Main Features & Fixes
* **Original Branding & Brick Build Polish**
  * Introduced an original geometric hex-chevron crest across the UI and 3D exterior/brick CAD models (`WT=ok NM=0`).
  * Unified **Brick Build** naming across the UI, 3D assets, and leaderboard metadata (with backward-compatible score reads) and cleaned up unused build scripts.
* **Security & Dependency Hardening**
  * Tightened Firebase App Check, Firestore rules, HTTP security headers (HSTS/CSP), and HTML escaping.
  * Updated dev dependencies (`vitest`) with zero known audit vulnerabilities.
* **Open-Source Documentation & Config Templates**
  * Added `README.md`, `SECURITY.md`, MIT `LICENSE`, and environment/Firebase config templates for clean public setup.
  * Expanded `README.md` with the hobbyist AI learning story and four showcase screenshots in `docs/screenshots/`.

---

## v0.10 - iPadOS Safari Music Playback Fix (Dec 24, 2026)

### Main Features & Fixes
* **iPadOS / WebKit Music Playback Resilience**
  * Updated `MusicPlayer` to stop permanently caching `null` on transient `decodeAudioData` failures, support both Promise and callback-based `decodeAudioData`, refresh gain ramps once `AudioContext` reaches `running`, and automatically fall back to native `HTMLAudioElement` (`<audio>`) playback if WebKit rejects MP3 decoding.
  * Updated `AudioManager` to set `navigator.audioSession.type = 'playback'` (Safari 17+), prime WebKit audio with a 1-sample silent buffer on unlock, and resume Safari's non-standard `interrupted` state.
  * Added transient decode-retry regression test in `tests/audio.test.ts`.

---

## v0.9 - Calder Park Contoured Terrain & Sign Post Alignment (Dec 24, 2026)

### Main Features & Fixes
* **Continuous Contoured Calder Park Terrain & Grounded Track**
  * Replaced the flat `-1.6 m` ground plane in `calderPark.ts` with `buildCalderTerrainGeometry()` and `sampleCalderTerrainY(x, z)`, generating a single-draw-call non-uniform 2400x2400 m heightfield that rises smoothly beneath the +7.0 m Turn 2-6 hill section while staying strictly clear of the track corridor, pit lane apron, and central paddock hardstand.
  * Upgraded the left and right track grass skirts to 3-column tucked shoulder ribbons (`buildTuckedShoulderRibbon`) that properly bury the Armco barrier bases and tuck underground into the contoured terrain so the opposite side of the track never appears suspended in mid-air.
  * Grounded distant eucalyptus trees, floodlight tower masts, drag-strip timing tower base, sponsor hoarding struts, and marshal hut legs against the contoured terrain heightfield.
* **Sign Post Clearance Fixes (Calder Park & Endless Highway)**
  * Moved Calder Park 200 / 150 / 100 / 50 m brake marker posts cleanly behind the `+X` back of each sign panel with single-sided front lettering and deeper grass-shoulder planting, and recessed the drag-strip Christmas tree mast behind its staging light panel.
  * Offset Endless Coastal Highway B100 directional sign posts behind the sign board (`endlessRoad.ts`) so neither cylindrical post protrudes through the route lettering.
* **Geometry Regression Tests**
  * Added automated clearance and terrain-grounding tests in `tests/calderRace.test.ts` verifying sign post front-face separation, terrain upward normals, asphalt/paddock clearances, Turn 4 hill elevation support, and underground shoulder tuck lips.

---

## v0.8 - First-Load Audio Unlock & Highway Mix Balance (Dec 24, 2026)

### Main Features & Fixes
* **Reliable First-Load Audio Unlock**
  * Updated `AudioManager` to capture `click`, `touchend`, `pointerup`, `pointerdown`, and `keydown` gestures and keep listeners active until `AudioContext.resume()` resolves to `running`, fixing first-load silence that previously required toggling mute off and on.
  * Triggered audio unlock automatically when switching modes (`Drive Road` / `Calder Race`), with regression coverage in `tests/audio.test.ts`.
* **Endless Road Audio Mix Balance**
  * Scaled the 4B11 engine hum (`0.34x`) with a warmer low-pass filter and softer gear-shift blips (`0.45x`) in Endless Coastal Highway mode so the engine sits cleanly underneath *The Golden Mile* synthwave track while preserving full engine presence on Calder Park.

---

## v0.7 - Mobile Polish, Tyre Audio & Caching (Dec 24, 2026)

### Main Features & Fixes
* **Faster Initial Load & Mobile Race HUD Fixes**
  * Optimized initial asset and scene loading flow in `StageManager` and `CarAssembly` to get the 3D showcase interactive faster.
  * Fixed mobile Race HUD overlay and canvas sizing issues so touch controls and telemetry scale cleanly on smaller viewports.
* **Dynamic Tyre Screech Audio**
  * Added restrained, speed- and slip-sensitive rubber tyre screech synthesis in `CarSfxSynth` for heavy braking and hard cornering, with unit test coverage.
* **Firebase Hosting Cache Policy**
  * Configured `Cache-Control: no-cache` on the root route (`/`) in `firebase.json` so returning visitors always pick up the latest deployment immediately.

---

## v0.6 - Audio Engine, Lyria Soundtrack & Rendering Performance (Dec 24, 2026)

### Main Features & Improvements
* **Stock 2013 Lancer Physics Calibration**
  * Recalibrated Calder Park race physics to match stock 2013 Lancer performance characteristics, leveled track surface uniformity, and refined Race HUD presentation.
* **Zero-Stutter Shaders & Rendering Optimizations**
  * Eliminated shader compilation stutters when toggling view modes (X-Ray, Brick Build) and headlights.
  * Introduced `geometryBatch.ts` to batch environment meshes and reduce draw calls across Showroom, Endless Road, and Calder Park.
  * Streamlined HUD DOM updates and added performance regression tests (`tests/performance.test.ts`).
* **Procedural SFX & Lyria Adaptive Soundtrack**
  * Built a full Web Audio engine (`AudioManager`, `CarSfxSynth`, `MusicPlayer`, `audioPreferences`) with synthesized engine/car SFX and persisted user audio settings.
  * Added three Lyria-generated MP3 soundtrack loops (`showroom.mp3`, `highway.mp3`, `calder_race.mp3`) with manifest and asset presence tests (`tests/audio.test.ts`).

---

## v0.5 - Environment Assets & Leaderboard UI (Dec 23, 2026)

### Main Features & Improvements
* **High-Detail Environment Textures & Infield Props**
  * Upgraded Endless Road and Calder Park with 17 environment textures (`environmentTextures.ts`), covering track asphalt, drag concrete, paddock tarmac, gravel traps, pit garages, Armco barriers, trackside signage, coastal cliffs, ocean waves, and eucalyptus foliage.
  * Added rich infield props and circuit dressing around Calder Park.
* **Calder Park High Scores Pill & Lap History**
  * Added a live High Scores pill and quick-access Race HUD triggers.
  * Added a **Lap History** tab in the leaderboard modal backed by `leaderboardService.ts` so drivers can review past laps alongside top times.

---

## v0.4 - Weighted Driving Physics & Planted Chase Camera (Dec 23, 2026)

### Main Features & Improvements
* **Shared Progressive Steering Rack**
  * Added `src/physics/steeringRack.ts` with a non-linear turn-in curve, speed-sensitive steering lock, and smooth caster self-centering for both keyboard and mobile touch controls.
* **Dynamic Bicycle Model on Calder Park**
  * Replaced instantaneous kinematic yaw with a 4x sub-stepped 2-wheel dynamic bicycle model featuring real yaw moment of inertia (`1850 kg*m^2`), ~1.56 G peak asphalt grip, and dynamic front/rear axle load transfer.
  * Drove chassis body roll and pitch directly from tire lateral/longitudinal forces through weighted 2nd-order suspension springs.
* **Planted Chase Camera & Endless Road Feel**
  * Decoupled the Calder Park chase camera from raw steering inputs so lateral trail and apex look track actual lateral G, body roll, and yaw rate without micro-correction jitter.
  * Upgraded Endless Highway with progressive steering, lateral velocity inertia, 4-wheel suspension compensation, and outward body roll.

---

## v0.3 - Calder Park Race Mode & Firestore Leaderboards (Dec 23, 2026)

### Main Features & Fixes
* **Calder Park National Circuit Time-Attack**
  * Added full playable Calder Park circuit (`calderParkTrackData.ts`, `calderPark.ts`).
  * Implemented dedicated `RaceHudController`, sector/lap timing (`lapTimer.ts`), and race physics (`racePhysics.ts`) with Vitest test coverage (`tests/calderRace.test.ts`).
* **Firebase / Firestore Global Leaderboard**
  * Added `firebaseClient.ts`, `leaderboardService.ts`, `firestore.rules`, and `firestore.indexes.json` configured for `australia-southeast1`.
* **Build & Track Rendering Fixes**
  * Fixed Vite `import.meta.env.VITE_FIREBASE_*` static env inlining and added `@types/node` for clean `tsc --noEmit` builds.
  * Reversed Calder Park track ribbon triangle winding so asphalt normals face upward (`+Y`), clamped grass skirts around hairpins, and added a normal-direction regression test.

---

## v0.2 - Custom Paint & Pinstripes (Dec 22, 2026)

### Main Features
* **Body Paint Customizer**
  * Added interactive exterior paint color selection wired through `carMaterials.ts`, `StageManager`, and the main HUD, with showroom lighting adjustments and unit tests.
* **Pinstripe Customizer**
  * Added configurable body pinstripe styling and color controls in the HUD and material pipeline.

---

## v0.1 - Initial 2013 Lancer 3D Showcase (Dec 20, 2026)

### Main Features & Fixes
* **Parametric CAD & 3D Assembly**
  * Built a Sculta CAD pipeline (`scripts/generate-body-sculta.mjs`, `scripts/build-cad.mjs`) generating six modular `.glb` assemblies: exterior body, wheels & brakes, engine & drivetrain, suspension & chassis, RHD interior, and Brick Build edition.
* **Interactive Three.js Showcase**
  * Launched with **Studio Showroom** and **Endless Highway** environments, **X-Ray** cutaway controller, **Brick Build** wave transition, **Spec Callout Pins**, custom licence plate texture generator, and Firebase Hosting config.
* **Launch Bug Fixes**
  * Fixed Brick Build geometry so no parts of the car are left behind when driving.
  * Fixed headlights menu item layout and interaction issues in the HUD.
