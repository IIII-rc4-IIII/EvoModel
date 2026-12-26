# EvoModel | 2013 Lancer 3D Showcase & Time-Attack

EvoModel started as a fun way to help a family member who's keen on becoming a mechanic explore how a car they liked actually works under the hood, broken down part by part. Over six days, it turned into a broader hobbyist experiment to see how far I could push AI across areas I'd never touched before: 3D car modelling, racing games, AI-generated music, custom textures, and video-based debugging.

**Try it in your browser:** [https://evomodel-lancer-cj.web.app](https://evomodel-lancer-cj.web.app)

---

## What You Can Try

* **Showroom & X-Ray Inspector:** Spin the car around, fade the bodywork into X-Ray mode, explode the parts outward, toggle individual mechanical layers (engine, suspension, brakes, exhaust, interior), and tap the numbered pins to see what each part does. You can also change paint colours, add racing stripes, and type your own Victorian number plate.
* **Brick Build Mode:** Hit **Bricks** to watch the realistic car transform into a brick-built version in a single wave, keeping your chosen paint and stripes.
* **Endless Coastal Highway:** Take the car for a cruise along a Victoria-inspired coastal road with Golden Hour and Midnight Neon lighting.
* **Calder Park Time-Attack:** Run timed laps around an unofficial tribute to Melbourne's Calder Park National Circuit, complete with a 5-light standing start, live track map, sector splits, lap history, and a shared leaderboard.

| Showroom X-Ray & Part Callouts | Brick Build Mode |
| :---: | :---: |
| ![Showroom X-Ray view of the 2013 Lancer with mechanical callout pins](docs/screenshots/showroom-xray.png) | ![Brick Build version of the 2013 Lancer in the showroom](docs/screenshots/brick-build.png) |

| Endless Coastal Highway (Golden Hour) | Calder Park Time-Attack |
| :---: | :---: |
| ![Driving the 2013 Lancer along the Endless Coastal Highway at sunset](docs/screenshots/coastal-highway.png) | ![Standing start grid on Calder Park National Circuit with lap timer and minimap](docs/screenshots/calder-park-race.png) |

---

## What I Learned Experimenting with AI

This was built from a tech hobbyist's perspective, learning by trying things out and seeing what actually worked.

### 1. Building my first 3D car model
I'd never built a 3D car before. Instead of learning traditional 3D sculpting software from scratch, I used AI with a code-based 3D builder (Sculta) to generate six separate assemblies: exterior body, wheels and brakes, engine and drivetrain, suspension, right-hand-drive interior, and the Brick Build edition. Keeping them modular meant we could fade the body shell, explode the parts apart, and switch layers on or off so someone learning mechanics can see how everything fits together.

### 2. Building my first race track and racing game
I'd also never built a race track or driving game. Getting a car moving around a loop is one thing; making it feel decent to drive is another. Early versions felt twitchy and weightless. Iterating on the handling (progressive steering, body roll through corners, weight transfer under braking, and calibrating speed to a stock 2013 Lancer) made a huge difference.

### 3. AI music (Lyria) vs. computer-generated car sounds
This was my first time using **Lyria** (Google's AI music generator) to create custom looping soundtracks for each mode: Showroom, Coastal Highway, and Calder Park. Alongside the music, all the car sounds (engine hum, gear shifts, and tyre screech under hard braking) are generated live by the browser rather than using pre-recorded clips. Mixing the two taught me how much sound balance matters, like dialling back the engine on the highway so it sits cleanly underneath the soundtrack instead of drowning it out.

### 4. Fixing bugs by showing AI video footage
This was one of the biggest surprises of the whole build. Trying to explain visual glitches or handling feel in plain text only gets you so far. Recording short screen clips of the game in motion and handing the video straight to AI worked far better than I expected:
* **Floating track and terrain gaps:** Video made it immediately obvious where parts of Calder Park looked suspended in mid-air, which led to contoured hills and properly grounded road shoulders.
* **Driving feel and camera jitter:** Showing the car actually moving let AI spot steering twitchiness and chase-camera shake that were hard to describe in words.

### 5. Generating realistic textures with Nano Banana
Early versions of the highway and race track used flat colours and looked like a basic toy. Using **Nano Banana** (an AI image generator) to create 17 custom surface textures (worn asphalt, gravel traps, pit garages, Armco barriers, sandstone cliffs, ocean waves, and eucalyptus foliage) gave both driving modes a proper sense of place without hunting down stock art packs.

### 6. Mobile and iPad quirks
Getting something working on a laptop is only half the job. Opening the site on a phone or iPad surfaced real-world browser headaches: touch buttons and HUD overlays crowding smaller screens, browsers blocking sound until your first tap, and iPad Safari quietly refusing to play the background music until we added a fallback player.

---

## Run It Locally (Optional)

Everything runs locally with no cloud accounts required. Without Firebase configured, your personal bests and lap history are saved locally in your browser.

```bash
npm install
npm run dev
```

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Start the local Vite dev server (`http://localhost:5173`) |
| `npm run build` | Type-check (`tsc --noEmit`) and build `dist/` |
| `npm test` | Run the Vitest unit and geometry test suite |
| `npm run build:cad` | Rebuild all 6 `.glb` car assemblies via Sculta |
| `npm run generate:audio` | Regenerate the Lyria MP3 soundtracks (requires `GEMINI_API_KEY`) |

### Optional Firebase Leaderboard Setup
If you want to host your own copy with the shared Calder Park leaderboard:
1. Copy `.env.example` to `.env.local` and fill in your Firebase Web App credentials (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`).
2. Copy `.firebaserc.example` to `.firebaserc` (gitignored) and set your Firebase project ID.
3. Enable **Anonymous Authentication** and **Cloud Firestore** in the Firebase Console, then deploy `firestore.rules`.
4. Before exposing publicly, enable **reCAPTCHA v3** in Firebase App Check (`VITE_FIREBASE_APP_CHECK_SITE_KEY`), enforce App Check on Firestore, and restrict your browser API key by HTTP referrer and to the 4 Firebase APIs used.

---

## Unofficial Fan-Project Disclaimer

This is a non-commercial, personal educational project and unofficial tribute. It is **not** affiliated with, endorsed by, sponsored by, or connected to Mitsubishi Motors Corporation, Calder Park Raceway, or any other real-world manufacturer, venue, or brand referenced for educational or descriptive purposes. All trademarks, vehicle names, and venue names belong to their respective owners.

## License

Code is licensed under the [MIT License](LICENSE).
