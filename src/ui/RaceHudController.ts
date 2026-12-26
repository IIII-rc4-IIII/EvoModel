import type {
  CompletedLapEvent,
  LapHistoryEntry,
  LeaderboardEntry,
  RaceTelemetry,
} from '../types.ts';
import { getCarPaintPreset } from '../materials/carMaterials.ts';
import {
  CALDER_MINIMAP,
  projectWorldToMinimap,
} from '../race/calderParkTrackData.ts';
import {
  formatLapTime,
  formatSectorTime,
} from '../race/lapTimer.ts';
import {
  CalderLeaderboardService,
  formatPlateForLeaderboard,
} from '../services/leaderboardService.ts';
import type { StageManager } from '../scene/StageManager.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
type LeaderboardTabId = 'top' | 'history';

export class RaceHudController {
  private readonly stage: StageManager;
  private readonly leaderboard: CalderLeaderboardService;
  private readonly onPlateUpdated: (plate: string) => void;
  private readonly onLaunchRace: () => void;

  private readonly showroomScoresLabel = document.getElementById('showroom-scores-label')!;

  private readonly timingHud = document.getElementById('race-timing-hud')!;
  private readonly lapNumEl = document.getElementById('race-lap-num')!;
  private readonly lapTimeEl = document.getElementById('race-lap-time')!;
  private readonly bestTimeEl = document.getElementById('race-best-time')!;
  private readonly btnBestScores = document.getElementById('btn-race-best-scores') as HTMLButtonElement;
  private readonly s1El = document.getElementById('race-s1')!;
  private readonly s2El = document.getElementById('race-s2')!;
  private readonly s3El = document.getElementById('race-s3')!;
  private readonly validPillEl = document.getElementById('race-valid-pill')!;
  private readonly btnReset = document.getElementById('btn-race-reset') as HTMLButtonElement;
  private readonly btnRestart = document.getElementById('btn-race-restart') as HTMLButtonElement;

  private readonly countdownBanner = document.getElementById('race-countdown-banner')!;
  private readonly countdownLabel = document.getElementById('race-countdown-label')!;
  private readonly gantryLights: HTMLElement[];

  private readonly minimapCard = document.getElementById('calder-minimap')!;
  private readonly minimapTurnLabel = document.getElementById('minimap-turn-label')!;
  private readonly minimapSvg = document.getElementById('calder-minimap-svg') as unknown as SVGSVGElement;
  private minimapCarGroup!: SVGGElement;

  // Per-frame DOM dirty-check caches to avoid redundant text/class/SVG mutations at 60–120fps
  private lastLapNumber = -1;
  private lastLapTimeStr = '';
  private lastBestLapMs: number | null | undefined = undefined;
  private lastS1Ms: number | null | undefined = undefined;
  private lastS2Ms: number | null | undefined = undefined;
  private lastS3Ms: number | null | undefined = undefined;
  private lastActiveSectorKey = '';
  private lastValidKey = '';
  private lastShowCountdown: boolean | null = null;
  private lastCountdownLabel = '';
  private lastCountdownLights = -1;
  private lastNextTurnNum = -1;
  private lastMinimapX = Number.NaN;
  private lastMinimapY = Number.NaN;

  private readonly toastEl = document.getElementById('race-toast')!;
  private readonly toastTextEl = document.getElementById('race-toast-text')!;
  private readonly toastActionBtn = document.getElementById('race-toast-action') as HTMLButtonElement;
  private toastTimerId = 0;
  private toastTargetTab: LeaderboardTabId | null = null;

  private readonly plateDialog = document.getElementById('plate-prompt-dialog') as HTMLDialogElement;
  private readonly platePromptForm = document.getElementById('plate-prompt-form') as HTMLFormElement;
  private readonly platePromptInput = document.getElementById('plate-prompt-input') as HTMLInputElement;
  private readonly platePromptPreview = document.getElementById('plate-prompt-preview-text')!;
  private readonly platePromptSkip = document.getElementById('plate-prompt-skip') as HTMLButtonElement;
  private readonly platePromptClose = document.getElementById('plate-prompt-close') as HTMLButtonElement;

  private readonly leaderboardDialog = document.getElementById('leaderboard-dialog') as HTMLDialogElement;
  private readonly leaderboardClose = document.getElementById('leaderboard-close') as HTMLButtonElement;
  private readonly leaderboardRefresh = document.getElementById('leaderboard-refresh') as HTMLButtonElement;
  private readonly leaderboardEditPlate = document.getElementById('leaderboard-edit-plate') as HTMLButtonElement;
  private readonly leaderboardRaceBtn = document.getElementById('leaderboard-race-btn') as HTMLButtonElement;
  private readonly leaderboardSourcePill = document.getElementById('leaderboard-source-pill')!;
  private readonly leaderboardSelfSummary = document.getElementById('leaderboard-self-summary')!;
  private readonly leaderboardList = document.getElementById('leaderboard-list')!;

  private readonly tabTop = document.getElementById('lb-tab-top') as HTMLButtonElement;
  private readonly tabHistory = document.getElementById('lb-tab-history') as HTMLButtonElement;
  private readonly historyCountBadge = document.getElementById('lb-history-count')!;
  private readonly panelTop = document.getElementById('lb-panel-top')!;
  private readonly panelHistory = document.getElementById('lb-panel-history')!;
  private readonly historySummaryPill = document.getElementById('history-summary-pill')!;
  private readonly historyPbPill = document.getElementById('history-pb-pill')!;
  private readonly historyList = document.getElementById('leaderboard-history-list')!;

  private activeTab: LeaderboardTabId = 'top';
  private hasPromptedDefaultPlate = false;
  private pendingLapAfterPlate: CompletedLapEvent | null = null;

  constructor(
    stage: StageManager,
    leaderboard: CalderLeaderboardService,
    onPlateUpdated: (plate: string) => void,
    onLaunchRace: () => void = () => {},
  ) {
    this.stage = stage;
    this.leaderboard = leaderboard;
    this.onPlateUpdated = onPlateUpdated;
    this.onLaunchRace = onLaunchRace;
    this.gantryLights = Array.from(
      this.countdownBanner.querySelectorAll<HTMLElement>('.gantry-light'),
    );

    if (this.leaderboard.personalBest) {
      this.stage.setKnownPersonalBest(this.leaderboard.personalBest.lapTimeMs);
    }

    this.syncPersonalBestBadge();
    this.buildCalderMinimapSvg();
    this.bindControls();
  }

  public setVisible(visible: boolean): void {
    this.timingHud.hidden = !visible;
    this.minimapCard.hidden = !visible;
    if (!visible) {
      this.countdownBanner.hidden = true;
      this.hideToast();
    } else if (this.stage.plateText === 'LANCER' && !this.hasPromptedDefaultPlate) {
      // Prompt once to personalize plate before setting a Calder Park time!
      this.hasPromptedDefaultPlate = true;
      this.openPlatePrompt(null);
    }
  }

  public updateTelemetry(t: RaceTelemetry): void {
    if (t.lapNumber !== this.lastLapNumber) {
      this.lastLapNumber = t.lapNumber;
      this.lapNumEl.textContent = String(t.lapNumber);
    }

    const lapTimeStr = formatLapTime(t.currentLapMs);
    if (lapTimeStr !== this.lastLapTimeStr) {
      this.lastLapTimeStr = lapTimeStr;
      this.lapTimeEl.textContent = lapTimeStr;
    }

    if (t.bestLapMs !== this.lastBestLapMs) {
      this.lastBestLapMs = t.bestLapMs;
      this.bestTimeEl.textContent = formatLapTime(t.bestLapMs);
    }

    if (t.sectorTimesMs[0] !== this.lastS1Ms) {
      this.lastS1Ms = t.sectorTimesMs[0];
      this.s1El.textContent = `S1 ${formatSectorTime(t.sectorTimesMs[0])}`;
    }
    if (t.sectorTimesMs[1] !== this.lastS2Ms) {
      this.lastS2Ms = t.sectorTimesMs[1];
      this.s2El.textContent = `S2 ${formatSectorTime(t.sectorTimesMs[1])}`;
    }
    if (t.sectorTimesMs[2] !== this.lastS3Ms) {
      this.lastS3Ms = t.sectorTimesMs[2];
      this.s3El.textContent = `S3 ${formatSectorTime(t.sectorTimesMs[2])}`;
    }

    const activeSectorKey = t.phase === 'racing' ? String(t.currentSector) : '0';
    if (activeSectorKey !== this.lastActiveSectorKey) {
      this.lastActiveSectorKey = activeSectorKey;
      this.s1El.classList.toggle('is-active', activeSectorKey === '1');
      this.s2El.classList.toggle('is-active', activeSectorKey === '2');
      this.s3El.classList.toggle('is-active', activeSectorKey === '3');
    }

    const validKey = !t.lapValid
      ? `inv:${t.invalidReason ?? 'INVALID LAP'}`
      : t.isOffTrack
        ? 'off'
        : t.hadOffTrack
          ? 'valid'
          : 'clean';
    if (validKey !== this.lastValidKey) {
      this.lastValidKey = validKey;
      if (!t.lapValid) {
        this.validPillEl.textContent = t.invalidReason ?? 'INVALID LAP';
        this.validPillEl.classList.toggle('is-clean', false);
        this.validPillEl.classList.toggle('is-warning', false);
        this.validPillEl.classList.toggle('is-invalid', true);
      } else if (t.isOffTrack) {
        this.validPillEl.textContent = 'OFF-TRACK';
        this.validPillEl.classList.toggle('is-clean', false);
        this.validPillEl.classList.toggle('is-warning', true);
        this.validPillEl.classList.toggle('is-invalid', false);
      } else {
        this.validPillEl.textContent = t.hadOffTrack ? 'LAP VALID' : 'CLEAN LAP';
        this.validPillEl.classList.toggle('is-clean', true);
        this.validPillEl.classList.toggle('is-warning', false);
        this.validPillEl.classList.toggle('is-invalid', false);
      }
    }

    // 5-light standing-start gantry overlay
    const showCountdown = t.phase === 'countdown' || t.countdownLabel === 'GO!';
    if (showCountdown !== this.lastShowCountdown) {
      this.lastShowCountdown = showCountdown;
      this.countdownBanner.hidden = !showCountdown;
    }
    if (showCountdown) {
      if (t.countdownLabel !== this.lastCountdownLabel) {
        this.lastCountdownLabel = t.countdownLabel;
        this.countdownLabel.textContent = t.countdownLabel;
        this.countdownBanner.classList.toggle('is-go', t.countdownLabel === 'GO!');
      }
      if (t.countdownLights !== this.lastCountdownLights) {
        this.lastCountdownLights = t.countdownLights;
        for (let i = 0; i < this.gantryLights.length; i++) {
          this.gantryLights[i].classList.toggle('is-lit', i < t.countdownLights);
        }
      }
    }

    // Live SVG minimap car position & next turn callout
    if (t.nextTurnNum !== this.lastNextTurnNum) {
      this.lastNextTurnNum = t.nextTurnNum;
      this.minimapTurnLabel.textContent = `NEXT T${t.nextTurnNum}`;
    }
    const { mx, my } = projectWorldToMinimap(t.worldX, t.worldZ);
    const qx = Math.round(mx * 10) * 0.1;
    const qy = Math.round(my * 10) * 0.1;
    if (qx !== this.lastMinimapX || qy !== this.lastMinimapY) {
      this.lastMinimapX = qx;
      this.lastMinimapY = qy;
      this.minimapCarGroup.setAttribute('transform', `translate(${qx.toFixed(1)} ${qy.toFixed(1)})`);
    }
  }

  public async handleCompletedLap(lap: CompletedLapEvent): Promise<void> {
    if (!lap.valid) {
      const reason = lap.invalidReason ? lap.invalidReason.toLowerCase() : 'invalid';
      this.showToast(`Lap ${lap.lapNumber} · ${formatLapTime(lap.lapTimeMs)} (Invalid — ${reason})`, 'danger');
      return;
    }

    // If user skipped customizing earlier and just set a valid PB as LANCER, give one quick chance to claim a plate
    if (lap.isPersonalBest && this.stage.plateText === 'LANCER') {
      this.openPlatePrompt(lap);
      return;
    }

    await this.saveValidLap(lap);
  }

  private async saveValidLap(lap: CompletedLapEvent): Promise<void> {
    try {
      const result = await this.leaderboard.submitLap({
        plate: this.stage.plateText,
        lapTimeMs: lap.lapTimeMs,
        sectorTimesMs: lap.sectorTimesMs,
        paintId: this.stage.carPaintColor.id,
        stripeId: this.stage.racingStripe.id,
        isBrick: this.stage.isBrickMode,
      });

      if (result.isNewBest) {
        this.stage.setKnownPersonalBest(result.entry.lapTimeMs);
        this.syncPersonalBestBadge();
        this.showToast(
          `NEW BEST ${formatLapTime(lap.lapTimeMs)} · [${result.entry.plate}] ${result.savedToCloud ? 'saved to Firebase' : 'saved locally'}`,
          'success',
          { label: 'Scores ›', tab: 'top' },
        );
      } else {
        this.syncPersonalBestBadge();
        this.showToast(
          `Lap ${lap.lapNumber} · ${formatLapTime(lap.lapTimeMs)} · Recorded`,
          'info',
          { label: 'History ›', tab: 'history' },
        );
      }
    } catch (err) {
      this.showToast(
        err instanceof Error ? err.message : 'Unable to record lap time.',
        'danger',
      );
    }
  }

  public openPlatePrompt(pendingLap: CompletedLapEvent | null): void {
    this.pendingLapAfterPlate = pendingLap;
    const current = this.stage.plateText;
    this.platePromptInput.value = current === 'LANCER' ? '' : current;
    this.platePromptPreview.textContent = current;
    if (!this.plateDialog.open) {
      this.plateDialog.showModal();
    }
    // Avoid popping the iOS/Android virtual keyboard & bouncing visualViewport automatically on touch devices
    if (!window.matchMedia('(pointer: coarse)').matches) {
      this.platePromptInput.focus();
    }
  }

  public async openLeaderboard(initialTab: LeaderboardTabId = 'top'): Promise<void> {
    this.leaderboardRaceBtn.textContent =
      this.stage.mode === 'race' ? 'Back to Track' : 'Race Calder Park';
    this.selectTab(initialTab);
    this.renderLapHistory();
    if (!this.leaderboardDialog.open) {
      this.leaderboardDialog.showModal();
    }
    await this.refreshLeaderboard();
  }

  private selectTab(tab: LeaderboardTabId): void {
    this.activeTab = tab;
    const isTop = tab === 'top';
    this.tabTop.setAttribute('aria-selected', String(isTop));
    this.tabTop.tabIndex = isTop ? 0 : -1;
    this.tabHistory.setAttribute('aria-selected', String(!isTop));
    this.tabHistory.tabIndex = isTop ? -1 : 0;

    this.panelTop.hidden = !isTop;
    this.panelHistory.hidden = isTop;

    if (!isTop) {
      this.renderLapHistory();
    }
  }

  private syncPersonalBestBadge(): void {
    const pb = this.leaderboard.personalBest;
    if (pb) {
      this.showroomScoresLabel.textContent = `Calder Best · ${formatLapTime(pb.lapTimeMs)}`;
    } else {
      this.showroomScoresLabel.textContent = 'Calder Scores';
    }

    const historyCount = this.leaderboard.lapHistory.length;
    this.historyCountBadge.textContent = String(historyCount);
    this.historyCountBadge.hidden = historyCount === 0;
  }

  public async refreshLeaderboard(): Promise<void> {
    this.leaderboardList.innerHTML = '<div class="leaderboard-empty">Loading Calder Park times…</div>';
    const { entries, source } = await this.leaderboard.fetchTopScores(50);

    this.leaderboardSourcePill.textContent =
      source === 'firebase'
        ? '🔒 Verified · Firebase High Scores'
        : '💾 Local Best · Configure Firebase Env for Cloud';
    this.leaderboardSourcePill.classList.toggle('is-cloud', source === 'firebase');

    this.syncPersonalBestBadge();
    this.renderSelfSummary(entries);
    this.renderLapHistory();

    if (entries.length === 0) {
      this.leaderboardList.innerHTML =
        '<div class="leaderboard-empty">No clean laps recorded yet. Hit the track and set the benchmark!</div>';
      return;
    }

    const myUid = this.leaderboard.currentUid;
    this.leaderboardList.innerHTML = entries
      .map((entry, idx) => this.renderLeaderboardRow(entry, idx + 1, entry.uid === myUid))
      .join('');
  }

  private renderSelfSummary(entries: LeaderboardEntry[]): void {
    const pb = this.leaderboard.personalBest;
    if (!pb) {
      this.leaderboardSelfSummary.hidden = true;
      return;
    }

    const myUid = this.leaderboard.currentUid;
    const rankIdx = entries.findIndex((e) => e.uid === myUid);
    const rankLabel = rankIdx >= 0 ? `#${rankIdx + 1}` : 'PB';

    this.leaderboardSelfSummary.hidden = false;
    this.leaderboardSelfSummary.innerHTML = `
      <span class="self-summary-kicker">YOUR BEST</span>
      <span class="self-summary-rank">${rankLabel}</span>
      <span class="self-summary-plate">[${escapeHtml(pb.plate)}]</span>
      <strong class="self-summary-time">${formatLapTime(pb.lapTimeMs)}</strong>
    `;
  }

  private renderLapHistory(): void {
    const history = this.leaderboard.lapHistory;
    const pb = this.leaderboard.personalBest;

    this.historyCountBadge.textContent = String(history.length);
    this.historyCountBadge.hidden = history.length === 0;

    if (history.length === 0) {
      this.historySummaryPill.textContent = '💾 Saved on this device';
      this.historyPbPill.hidden = true;
      this.historyList.innerHTML =
        '<div class="leaderboard-empty">No past clean laps yet. Complete a lap at Calder Park to track your progression!</div>';
      return;
    }

    const lapWord = history.length === 1 ? 'Clean Lap' : 'Clean Laps';
    this.historySummaryPill.textContent = `💾 ${history.length} ${lapWord} · On this device`;
    if (pb) {
      this.historyPbPill.textContent = `PB ${formatLapTime(pb.lapTimeMs)}`;
      this.historyPbPill.hidden = false;
    } else {
      this.historyPbPill.hidden = true;
    }

    const bestMs = pb?.lapTimeMs ?? Math.min(...history.map((h) => h.lapTimeMs));
    this.historyList.innerHTML = history
      .map((entry, idx) => this.renderHistoryRow(entry, bestMs, idx === 0))
      .join('');
  }

  private renderHistoryRow(entry: LapHistoryEntry, bestMs: number, isLatest: boolean): string {
    const paint = getCarPaintPreset(entry.paintId);
    const isCurrentBest = entry.lapTimeMs <= bestMs;
    const deltaMs = entry.lapTimeMs - bestMs;
    const brickPill = entry.isBrick ? '<span class="lb-brick-badge" title="Brick Build Mode">🧱</span>' : '';
    const sectors = `${formatSectorTime(entry.sectorTimesMs[0])} · ${formatSectorTime(entry.sectorTimesMs[1])} · ${formatSectorTime(entry.sectorTimesMs[2])}`;

    let badgeHtml: string;
    if (isCurrentBest) {
      badgeHtml = '<span class="lb-delta-pill is-pb">PB</span>';
    } else if (entry.wasNewBest) {
      badgeHtml = `<span class="lb-delta-pill is-milestone">PREV PB · +${(deltaMs / 1000).toFixed(2)}s</span>`;
    } else {
      badgeHtml = `<span class="lb-delta-pill">+${(deltaMs / 1000).toFixed(2)}s</span>`;
    }

    const latestClass = isLatest ? ' is-latest' : '';
    const pbClass = isCurrentBest ? ' is-self' : '';
    const whenLabel = formatRecordedAt(entry.recordedAtMs);

    return `
      <div class="lb-row lb-history-row${pbClass}${latestClass}">
        <div class="lb-history-left">
          <div class="lb-history-top-line">
            <span class="lb-plate-chip lb-plate-chip-sm">
              <span class="lb-plate-state">VIC</span>
              <span class="lb-plate-text">${escapeHtml(entry.plate)}</span>
            </span>
            <span class="lb-style">
              <span class="lb-paint-dot" style="--dot-color:${paint.swatchHex}" title="${escapeHtml(paint.name)}"></span>
              ${brickPill}
            </span>
          </div>
          <span class="lb-history-when">${escapeHtml(whenLabel)}</span>
        </div>
        <div class="lb-times">
          <div class="lb-history-time-row">
            ${badgeHtml}
            <strong class="lb-lap-time">${formatLapTime(entry.lapTimeMs)}</strong>
          </div>
          <span class="lb-sectors-sub">${sectors}</span>
        </div>
      </div>
    `;
  }

  private renderLeaderboardRow(entry: LeaderboardEntry, rank: number, isMine: boolean): string {
    const paint = getCarPaintPreset(entry.paintId);
    const rankClass = rank <= 3 ? ` rank-${rank}` : '';
    const mineClass = isMine ? ' is-self' : '';
    const brickPill = entry.isBrick ? '<span class="lb-brick-badge" title="Brick Build Mode">🧱</span>' : '';
    const sectors = `${formatSectorTime(entry.sectorTimesMs[0])} · ${formatSectorTime(entry.sectorTimesMs[1])} · ${formatSectorTime(entry.sectorTimesMs[2])}`;

    return `
      <div class="lb-row${rankClass}${mineClass}">
        <span class="lb-rank">${rank}</span>
        <span class="lb-plate-chip">
          <span class="lb-plate-state">VIC</span>
          <span class="lb-plate-text">${escapeHtml(entry.plate)}</span>
        </span>
        <span class="lb-style">
          <span class="lb-paint-dot" style="--dot-color:${paint.swatchHex}" title="${escapeHtml(paint.name)}"></span>
          ${brickPill}
        </span>
        <span class="lb-times">
          <strong class="lb-lap-time">${formatLapTime(entry.lapTimeMs)}</strong>
          <span class="lb-sectors-sub">${sectors}</span>
        </span>
      </div>
    `;
  }

  private buildCalderMinimapSvg(): void {
    this.minimapSvg.setAttribute('viewBox', CALDER_MINIMAP.viewBox);
    this.minimapSvg.innerHTML = '';

    // Subtle track border shadow path
    const outline = document.createElementNS(SVG_NS, 'path');
    outline.setAttribute('d', CALDER_MINIMAP.pathD);
    outline.setAttribute('fill', 'none');
    outline.setAttribute('stroke', 'rgba(15, 23, 42, 0.9)');
    outline.setAttribute('stroke-width', '5.8');
    outline.setAttribute('stroke-linejoin', 'round');
    outline.setAttribute('stroke-linecap', 'round');

    // Crisp white Calder Park National Circuit centerline path
    const trackPath = document.createElementNS(SVG_NS, 'path');
    trackPath.setAttribute('d', CALDER_MINIMAP.pathD);
    trackPath.setAttribute('fill', 'none');
    trackPath.setAttribute('stroke', '#e8f0fc');
    trackPath.setAttribute('stroke-width', '3.0');
    trackPath.setAttribute('stroke-linejoin', 'round');
    trackPath.setAttribute('stroke-linecap', 'round');

    this.minimapSvg.append(outline, trackPath);

    // Start/Finish marker bar
    const sf = CALDER_MINIMAP.startFinish;
    const sfDot = document.createElementNS(SVG_NS, 'rect');
    sfDot.setAttribute('x', String(sf.mx - 4.2));
    sfDot.setAttribute('y', String(sf.my - 1.6));
    sfDot.setAttribute('width', '8.4');
    sfDot.setAttribute('height', '3.2');
    sfDot.setAttribute('rx', '1');
    sfDot.setAttribute('fill', '#22c55e');
    sfDot.setAttribute('stroke', '#090b10');
    sfDot.setAttribute('stroke-width', '0.8');
    this.minimapSvg.appendChild(sfDot);

    // 10 numbered turn markers around the National Circuit
    for (const turn of CALDER_MINIMAP.turns) {
      const g = document.createElementNS(SVG_NS, 'g');
      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', String(turn.mx));
      circle.setAttribute('cy', String(turn.my));
      circle.setAttribute('r', '4.3');
      circle.setAttribute('fill', 'rgba(220, 38, 38, 0.92)');
      circle.setAttribute('stroke', '#090b10');
      circle.setAttribute('stroke-width', '0.8');

      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(turn.mx));
      text.setAttribute('y', String(turn.my + 2.1));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '5.5');
      text.setAttribute('font-weight', '800');
      text.setAttribute('fill', '#ffffff');
      text.textContent = String(turn.num);

      g.append(circle, text);
      this.minimapSvg.appendChild(g);
    }

    // Live glowing car position marker (grouped so 1 transform attribute updates both halo & dot)
    this.minimapCarGroup = document.createElementNS(SVG_NS, 'g');
    this.minimapCarGroup.setAttribute('transform', `translate(${sf.mx.toFixed(1)} ${sf.my.toFixed(1)})`);

    const minimapCarHalo = document.createElementNS(SVG_NS, 'circle');
    minimapCarHalo.setAttribute('cx', '0');
    minimapCarHalo.setAttribute('cy', '0');
    minimapCarHalo.setAttribute('r', '6.4');
    minimapCarHalo.setAttribute('fill', 'rgba(59, 130, 246, 0.36)');

    const minimapCarDot = document.createElementNS(SVG_NS, 'circle');
    minimapCarDot.setAttribute('cx', '0');
    minimapCarDot.setAttribute('cy', '0');
    minimapCarDot.setAttribute('r', '3.6');
    minimapCarDot.setAttribute('fill', '#38bdf8');
    minimapCarDot.setAttribute('stroke', '#ffffff');
    minimapCarDot.setAttribute('stroke-width', '1.3');

    this.minimapCarGroup.append(minimapCarHalo, minimapCarDot);
    this.minimapSvg.append(this.minimapCarGroup);
  }

  private bindControls(): void {
    this.btnReset.addEventListener('click', () => {
      this.stage.resetCarToTrack();
    });

    this.btnRestart.addEventListener('click', () => {
      this.stage.restartRaceSession();
    });

    this.btnBestScores.addEventListener('click', () => {
      void this.openLeaderboard('top');
    });

    const openToastLeaderboard = () => {
      if (!this.toastTargetTab) return;
      const target = this.toastTargetTab;
      this.hideToast();
      void this.openLeaderboard(target);
    };

    this.toastActionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openToastLeaderboard();
    });

    this.toastEl.addEventListener('click', () => {
      if (this.toastTargetTab) {
        openToastLeaderboard();
      }
    });

    // Accessible tab switching with selection-follows-focus keyboard navigation
    const tabs: Array<{ el: HTMLButtonElement; id: LeaderboardTabId }> = [
      { el: this.tabTop, id: 'top' },
      { el: this.tabHistory, id: 'history' },
    ];
    for (const tab of tabs) {
      tab.el.addEventListener('click', () => {
        this.selectTab(tab.id);
      });
      tab.el.addEventListener('keydown', (e) => {
        const currentIdx = tabs.findIndex((t) => t.id === this.activeTab);
        let nextIdx = -1;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          nextIdx = (currentIdx + 1) % tabs.length;
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = tabs.length - 1;
        }
        if (nextIdx >= 0) {
          e.preventDefault();
          const next = tabs[nextIdx];
          this.selectTab(next.id);
          next.el.focus();
        }
      });
    }

    this.platePromptInput.addEventListener('input', () => {
      this.platePromptPreview.textContent = formatPlateForLeaderboard(this.platePromptInput.value);
    });

    const finalizePlateDialog = async (applyNewValue: boolean) => {
      if (applyNewValue) {
        const formatted = formatPlateForLeaderboard(this.platePromptInput.value);
        this.stage.setPlateText(formatted);
        this.onPlateUpdated(formatted);
        void this.leaderboard.syncPlateMetadata(
          formatted,
          this.stage.carPaintColor.id,
          this.stage.racingStripe.id,
          this.stage.isBrickMode,
        );
      }
      this.plateDialog.close();
      if (this.pendingLapAfterPlate) {
        const lap = this.pendingLapAfterPlate;
        this.pendingLapAfterPlate = null;
        await this.saveValidLap(lap);
      }
    };

    this.platePromptForm.addEventListener('submit', (e) => {
      e.preventDefault();
      void finalizePlateDialog(true);
    });
    this.platePromptSkip.addEventListener('click', () => {
      void finalizePlateDialog(false);
    });
    this.platePromptClose.addEventListener('click', () => {
      void finalizePlateDialog(false);
    });

    // If native light-dismiss (closedby="any") or Esc closes the plate prompt while a lap is pending, save it
    this.plateDialog.addEventListener('close', () => {
      if (this.pendingLapAfterPlate) {
        const lap = this.pendingLapAfterPlate;
        this.pendingLapAfterPlate = null;
        void this.saveValidLap(lap);
      }
    });

    // Light-dismiss fallback for browsers without native <dialog closedby="any"> (e.g. Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutsideDialog = (e: PointerEvent, dlg: HTMLDialogElement) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      for (const dlg of [this.plateDialog, this.leaderboardDialog]) {
        let pressedOutside = false;
        dlg.addEventListener('pointerdown', (e) => {
          pressedOutside = isOutsideDialog(e, dlg);
        });
        dlg.addEventListener('pointerup', (e) => {
          if (pressedOutside && isOutsideDialog(e, dlg)) {
            if (dlg === this.plateDialog) {
              void finalizePlateDialog(false);
            } else {
              dlg.close();
            }
          }
          pressedOutside = false;
        });
      }
    }

    this.leaderboardClose.addEventListener('click', () => this.leaderboardDialog.close());
    this.leaderboardRaceBtn.addEventListener('click', () => {
      const launchRace = this.stage.mode !== 'race';
      this.leaderboardDialog.close();
      if (launchRace) {
        this.onLaunchRace();
      }
    });
    this.leaderboardRefresh.addEventListener('click', () => {
      void this.refreshLeaderboard();
    });
    this.leaderboardEditPlate.addEventListener('click', () => {
      this.leaderboardDialog.close();
      this.openPlatePrompt(null);
    });
  }

  public showToast(
    message: string,
    tone: 'success' | 'danger' | 'info' = 'info',
    action?: { label: string; tab: LeaderboardTabId },
  ): void {
    window.clearTimeout(this.toastTimerId);
    this.toastTextEl.textContent = message;
    this.toastTargetTab = action?.tab ?? null;
    if (action) {
      this.toastActionBtn.textContent = action.label;
      this.toastActionBtn.hidden = false;
    } else {
      this.toastActionBtn.hidden = true;
    }
    this.toastEl.className = `race-toast is-${tone}${action ? ' is-actionable' : ''}`;
    this.toastEl.hidden = false;
    this.toastTimerId = window.setTimeout(() => {
      this.hideToast();
    }, action ? 6000 : 4400);
  }

  private hideToast(): void {
    window.clearTimeout(this.toastTimerId);
    this.toastTargetTab = null;
    this.toastActionBtn.hidden = true;
    this.toastEl.hidden = true;
  }
}

function formatRecordedAt(timestampMs: number): string {
  const deltaSec = Math.round((timestampMs - Date.now()) / 1000);
  const absSec = Math.abs(deltaSec);

  if (absSec < 45) return 'Just now';

  if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (absSec < 3600) {
      return rtf.format(Math.round(deltaSec / 60), 'minute');
    }
    if (absSec < 86_400) {
      return rtf.format(Math.round(deltaSec / 3600), 'hour');
    }
    if (absSec < 7 * 86_400) {
      return rtf.format(Math.round(deltaSec / 86_400), 'day');
    }
  }

  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestampMs));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
