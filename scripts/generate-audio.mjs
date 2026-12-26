#!/usr/bin/env node
/**
 * Generate the 3 instrumental Lyria 4 soundtrack tracks for EvoModel into public/audio/.
 *
 * Usage:
 *   npm run generate:audio
 *   npm run generate:audio -- --only=calder_race --force
 *   npm run generate:audio -- --print-prompts
 *
 * Reads GEMINI_API_KEY from process.env or .env.local (local-only, never VITE_-prefixed).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT_DIR, 'public', 'audio');
const MANIFEST_PATH = path.join(AUDIO_DIR, 'manifest.json');

export const LYRIA_MODEL = 'lyria-4';

export const TRACK_SPECS = [
  {
    id: 'showroom',
    filename: 'showroom.mp3',
    label: 'Dark Luxury Showroom',
    bpm: 95,
    prompt:
      'Create a 90-second sleek modern automotive showroom lounge and smooth jazz-fusion track at 95 BPM in D minor. ' +
      'Feature warm Fender Rhodes electric piano chords, a silky deep synth and upright bass groove, crisp brushed jazz-electronic drums, ' +
      'and glossy atmospheric studio pads inspired by classic 1990s racing-game menu music. ' +
      'Purely instrumental only, strictly no vocals, no lyrics, no singing. ' +
      'Keep a steady, refined groove and smooth energy curve suitable for seamless background looping.',
  },
  {
    id: 'highway',
    filename: 'highway.mp3',
    label: 'Endless Coastal Highway',
    bpm: 116,
    prompt:
      'Create a 100-second warm coastal highway synthwave and modern retrowave cruising track at 116 BPM in A minor. ' +
      'Feature shimmering analog synth arpeggios, lush golden-hour pads, punchy tight electronic drums, ' +
      'a driving melodic synth bassline, and clean bright lead synth motifs evoking an endless sunset ocean drive. ' +
      'Purely instrumental only, strictly no vocals, no lyrics, no singing. ' +
      'Maintain a smooth, hypnotic forward momentum suitable for continuous looping.',
  },
  {
    id: 'calder_race',
    filename: 'calder_race.mp3',
    label: 'Calder Park Raceway',
    bpm: 138,
    prompt:
      'Create a 110-second high-energy modern motorsport electronic rock and breakbeat racing track at 138 BPM in E minor. ' +
      'Feature tight punchy breakbeat drums, a relentless driving bassline, crisp palm-muted electric guitar riffs, ' +
      'and soaring adrenaline-pumping lead synthesizers evoking a fast circuit time-attack lap. ' +
      'Purely instrumental only, strictly no vocals, no lyrics, no singing. ' +
      'Keep energy high and consistent from start to finish for seamless racing loop playback.',
  },
];

function loadLocalEnvKey() {
  if (process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY.trim();
  }
  const envPaths = [path.join(ROOT_DIR, '.env.local'), path.join(ROOT_DIR, '.env')];
  for (const envPath of envPaths) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = /^GEMINI_API_KEY\s*=\s*(.*)$/.exec(trimmed);
      if (!match) continue;
      const val = match[1].trim().replace(/^['"]|['"]$/g, '');
      if (val) return val;
    }
  }
  return '';
}

function parseArgs(argv) {
  let only = null;
  let force = false;
  let printPrompts = false;
  for (const arg of argv) {
    if (arg === '--force') force = true;
    else if (arg === '--print-prompts') printPrompts = true;
    else if (arg.startsWith('--only=')) only = arg.slice('--only='.length).trim();
  }
  return { only, force, printPrompts };
}

function printGeminiAppFallback(tracks) {
  console.log('\n=== Gemini App Manual Lyria Prompts ===');
  console.log('Generate each track in the Gemini app and save/share them into public/audio/:\n');
  for (const t of tracks) {
    console.log(`--- ${t.label} -> public/audio/${t.filename} ---`);
    console.log(`${t.prompt}\n`);
  }
}

function loadExistingManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return { model: LYRIA_MODEL, tracks: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return { model: LYRIA_MODEL, tracks: {} };
  }
}

async function main() {
  const { only, force, printPrompts } = parseArgs(process.argv.slice(2));
  const selected = only
    ? TRACK_SPECS.filter((t) => t.id === only)
    : TRACK_SPECS;

  if (selected.length === 0) {
    console.error(`Unknown --only target "${only}". Valid IDs: ${TRACK_SPECS.map((t) => t.id).join(', ')}`);
    process.exit(1);
  }

  if (printPrompts) {
    printGeminiAppFallback(selected);
    return;
  }

  const apiKey = loadLocalEnvKey();
  if (!apiKey) {
    console.error('GEMINI_API_KEY is not set in the environment or .env.local.');
    printGeminiAppFallback(selected);
    process.exit(2);
  }

  let GoogleGenAI;
  try {
    ({ GoogleGenAI } = await import('@google/genai'));
  } catch (err) {
    console.error('Missing @google/genai devDependency. Run `npm install -D @google/genai` first.');
    printGeminiAppFallback(selected);
    process.exit(2);
  }

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const manifest = loadExistingManifest();
  manifest.model = LYRIA_MODEL;
  manifest.tracks = manifest.tracks || {};

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: 'v1beta', timeout: 300_000 },
  });

  let failures = 0;

  for (const track of selected) {
    const outPath = path.join(AUDIO_DIR, track.filename);
    if (!force && fs.existsSync(outPath) && fs.statSync(outPath).size > 10_000) {
      console.log(`[skip] ${track.filename} already exists (pass --force to regenerate).`);
      continue;
    }

    console.log(`[lyria-4] Generating ${track.label} (${track.filename})...`);
    try {
      const interaction = await ai.interactions.create({
        model: LYRIA_MODEL,
        input: track.prompt,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        throw new Error('Lyria response did not include output_audio.data');
      }

      const buf = Buffer.from(audio.data, 'base64');
      fs.writeFileSync(outPath, buf);

      manifest.tracks[track.id] = {
        filename: track.filename,
        mimeType: audio.mime_type || 'audio/mpeg',
        bytes: buf.length,
        bpm: track.bpm,
        interactionId: interaction.id ?? null,
        generatedAt: new Date().toISOString(),
        songPlan: interaction.output_text ?? null,
      };
      fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      console.log(`[ok] Wrote public/audio/${track.filename} (${(buf.length / 1024).toFixed(0)} KB)`);
    } catch (err) {
      failures += 1;
      console.error(`[error] Failed to generate ${track.filename}:`, err instanceof Error ? err.message : err);
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} track(s) failed to generate via Lyria API.`);
    printGeminiAppFallback(selected);
    process.exit(2);
  }

  console.log('\nAll selected Lyria 4 tracks are ready in public/audio/.');
}

main();
