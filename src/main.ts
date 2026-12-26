import './ui/styles.css';
import { StageManager } from './scene/StageManager.ts';
import { HudController } from './ui/HudController.ts';
import { CalderLeaderboardService } from './services/leaderboardService.ts';
import { AudioManager } from './audio/AudioManager.ts';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('viewport') as HTMLCanvasElement | null;
  const pinsLayer = document.getElementById('pins-layer');
  if (!canvas || !pinsLayer) {
    throw new Error('Missing #viewport or #pins-layer elements in index.html');
  }

  const leaderboard = new CalderLeaderboardService();
  const audio = new AudioManager();
  let hud!: HudController;
  const stage = new StageManager(canvas, pinsLayer, {
    onLoadProgress: (fraction, label) => hud?.setLoadProgress(fraction, label),
    onPinSelect: (pin) => hud?.showPinSpec(pin),
    onTelemetry: (telemetry) => {
      audio.updateHighwayTelemetry(telemetry);
      hud?.updateTelemetry(telemetry);
    },
    onRaceTelemetry: (telemetry) => {
      audio.updateRaceTelemetry(telemetry);
      hud?.updateRaceTelemetry(telemetry);
    },
    onCompletedLap: (lap) => {
      audio.handleCompletedLap(lap);
      hud?.handleCompletedLap(lap);
    },
  });

  hud = new HudController(stage, leaderboard, audio);

  try {
    await stage.init();
    hud.hideLoading();
  } catch (err) {
    console.error('Failed to initialize Lancer 3D Showcase:', err);
    const status = document.getElementById('loading-status');
    if (status) {
      status.textContent = `Error loading 3D models: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

void bootstrap();
