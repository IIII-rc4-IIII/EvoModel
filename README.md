# EvoModel

Interactive 3D automotive engineering showcase and browser time-attack game built with Three.js, TypeScript, Vite, and parametric Sculta CAD.

EvoModel started as a hands-on educational project for my nephew (using his 2013 Lancer CJ as a real-world example to explore how engines, suspension, brakes, and drivetrains fit together) and as a playground for experimenting with 3D web game development.

## Live Demo

Try the hosted experiment here: [https://evomodel-lancer-cj.web.app](https://evomodel-lancer-cj.web.app)

## Features

- **Dark Luxury Showroom & Engineering Inspector:** Interactive X-Ray shell transparency, Exploded Assembly view, 6 toggleable mechanical subsystems (body, engine, suspension, brakes/wheels, exhaust/fuel, RHD cockpit), 3D mechanical callout pins, paint/stripe customizer, and live custom number plates.
- **Brick Build Mode:** Animated wave swap between the realistic parametric CAD model and an 18-stud-wide interlocking Brick Build edition with full paint and racing stripe support.
- **Endless Coastal Highway:** Cruising mode inspired by Victoria's coastal highway (`B100`) with progressive steering, lateral inertia, suspension roll/pitch, and Golden Hour / Midnight Neon lighting.
- **Calder Park National Circuit Time-Attack:** Unofficial Melbourne tribute to the 2.28 km, 10-turn circuit with contoured terrain, 4x sub-stepped bicycle physics, 5-light standing start gantry, live SVG minimap, 3-sector lap timing, local lap history, and an optional Firebase Firestore leaderboard.
- **Web Audio Engine:** Procedural 4B11 engine synthesis, gear shifts, tyre screech, and adaptive looping soundtracks across all three modes.

## Quick Start (Local, No Firebase Required)

EvoModel runs completely locally out of the box. Without Firebase env vars, personal bests and lap history fall back cleanly to browser `localStorage`.

```bash
npm install
npm run dev
```

Useful scripts:

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Vite dev server on `http://localhost:5173` |
| `npm run build` | Type-check (`tsc --noEmit`) and build production bundle into `dist/` |
| `npm test` | Run the Vitest unit and geometry regression test suite |
| `npm run build:cad` | Regenerate all 6 watertight `.glb` CAD assemblies via Sculta |
| `npm run generate:audio` | Regenerate looping MP3 soundtracks (requires local `GEMINI_API_KEY`) |

## Optional Firebase Leaderboard & Hosting Setup

If you want to host your own copy with the cloud leaderboard:

1. Copy `.env.example` to `.env.local` and fill in your Firebase Web App credentials (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`).
2. Copy `.firebaserc.example` to `.firebaserc` (gitignored) and set your Firebase project ID.
3. Enable **Anonymous Authentication** and **Cloud Firestore** in the Firebase Console, then deploy `firestore.rules`.
4. **Recommended before exposing publicly:** Register classic **reCAPTCHA v3** in Firebase App Check, set `VITE_FIREBASE_APP_CHECK_SITE_KEY` in `.env.local`, verify App Check metrics, and enforce App Check on Cloud Firestore. Restrict your GCP Browser API key by HTTP referrer and to the 4 Firebase APIs used (`Identity Toolkit`, `Token Service`, `Firebase App Check`, `Cloud Firestore`).

## Unofficial Fan-Project Disclaimer

This is a non-commercial, personal educational project and unofficial tribute. It is **not** affiliated with, endorsed by, sponsored by, or connected to Mitsubishi Motors Corporation, Calder Park Raceway, or any other real-world manufacturer, venue, or brand referenced for educational or descriptive purposes. All trademarks, vehicle names, and venue names belong to their respective owners.

## License

Code is licensed under the [MIT License](LICENSE).
