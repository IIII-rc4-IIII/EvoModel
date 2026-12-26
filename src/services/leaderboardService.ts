import type {
  CarPaintColorId,
  LapHistoryEntry,
  LeaderboardEntry,
  RacingStripeId,
} from '../types.ts';
import {
  MAX_VALID_LAP_MS,
  MAX_VALID_SECTOR_MS,
  MIN_VALID_LAP_MS,
  MIN_VALID_SECTOR_MS,
} from '../race/lapTimer.ts';
import { NativeFirebaseClient } from './firebaseClient.ts';

export const CALDER_TRACK_VERSION = 'calder-v1';
const COLLECTION_NAME = 'calder_scores';
const LOCAL_PB_STORAGE_KEY = 'evomodel_calder_local_pb_v1';
const LOCAL_HISTORY_STORAGE_KEY = 'evomodel_calder_lap_history_v1';
const MAX_LOCAL_HISTORY_ENTRIES = 50;
const VALID_PAINTS: ReadonlySet<CarPaintColorId> = new Set([
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'indigo',
  'violet',
]);
const VALID_STRIPES: ReadonlySet<RacingStripeId> = new Set([
  'none',
  'single',
  'double',
  'triple',
]);

export const LEADERBOARD_PLATE_REGEX = /^[A-Z0-9][A-Z0-9 -]{0,7}$/;

/**
 * Formats Showroom plate text so it is guaranteed to satisfy firestore.rules:
 * 1..8 chars, uppercase alphanumeric/space/hyphen, starting with [A-Z0-9].
 */
export function formatPlateForLeaderboard(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9 -]/g, '')
    .trim()
    .replace(/^[^A-Z0-9]+/, '')
    .slice(0, 8)
    .trim();
  return LEADERBOARD_PLATE_REGEX.test(cleaned) ? cleaned : 'LANCER';
}

export interface ScoreSubmissionInput {
  plate: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  paintId: CarPaintColorId;
  stripeId: RacingStripeId;
  isBrick: boolean;
}

export interface ScoreSubmitResult {
  savedToCloud: boolean;
  isNewBest: boolean;
  entry: LeaderboardEntry;
  statusMessage: string;
}

export function validateScoreSubmission(input: ScoreSubmissionInput): string | null {
  const plate = formatPlateForLeaderboard(input.plate);
  if (!LEADERBOARD_PLATE_REGEX.test(plate)) {
    return 'Invalid license plate format.';
  }
  const lap = Math.round(input.lapTimeMs);
  if (!Number.isInteger(lap) || lap < MIN_VALID_LAP_MS || lap > MAX_VALID_LAP_MS) {
    return 'Lap time is outside valid Calder Park bounds.';
  }
  if (input.sectorTimesMs.length !== 3) {
    return 'All 3 sector splits are required.';
  }
  const sectors = input.sectorTimesMs.map((s) => Math.round(s));
  for (const s of sectors) {
    if (!Number.isInteger(s) || s < MIN_VALID_SECTOR_MS || s > MAX_VALID_SECTOR_MS) {
      return 'Sector split time is out of bounds.';
    }
  }
  const sumDelta = Math.abs(sectors[0] + sectors[1] + sectors[2] - lap);
  if (sumDelta > 250) {
    return 'Sector sum does not reconcile with total lap time.';
  }
  if (!VALID_PAINTS.has(input.paintId) || !VALID_STRIPES.has(input.stripeId)) {
    return 'Unsupported paint or racing stripe preset.';
  }
  return null;
}

interface FirestoreFieldMap {
  plate?: { stringValue?: string };
  lapTimeMs?: { integerValue?: string };
  sectorTimesMs?: { arrayValue?: { values?: Array<{ integerValue?: string }> } };
  paintId?: { stringValue?: string };
  stripeId?: { stringValue?: string };
  isBrick?: { booleanValue?: boolean };
  /** Legacy field fallback when reading pre-rename leaderboard docs */
  isLego?: { booleanValue?: boolean };
  updatedAt?: { timestampValue?: string };
}

interface FirestoreDocument {
  name?: string;
  fields?: FirestoreFieldMap;
}

function parseFirestoreScoreDoc(doc: FirestoreDocument): LeaderboardEntry | null {
  if (!doc.name || !doc.fields) return null;
  const uid = doc.name.split('/').pop() ?? '';
  const f = doc.fields;
  const plate = f.plate?.stringValue ?? '';
  const lapTimeMs = Number(f.lapTimeMs?.integerValue ?? NaN);
  const rawSectors = f.sectorTimesMs?.arrayValue?.values ?? [];
  const sectors = rawSectors.map((v) => Number(v.integerValue ?? NaN));
  const paintId = (f.paintId?.stringValue ?? 'blue') as CarPaintColorId;
  const stripeId = (f.stripeId?.stringValue ?? 'none') as RacingStripeId;
  const isBrick = Boolean(f.isBrick?.booleanValue ?? f.isLego?.booleanValue);
  const updatedAtMs = f.updatedAt?.timestampValue
    ? Date.parse(f.updatedAt.timestampValue)
    : Date.now();

  if (
    !uid ||
    !plate ||
    !Number.isFinite(lapTimeMs) ||
    sectors.length !== 3 ||
    sectors.some((s) => !Number.isFinite(s))
  ) {
    return null;
  }

  return {
    uid,
    plate,
    lapTimeMs,
    sectorTimesMs: [sectors[0], sectors[1], sectors[2]],
    paintId: VALID_PAINTS.has(paintId) ? paintId : 'blue',
    stripeId: VALID_STRIPES.has(stripeId) ? stripeId : 'none',
    isBrick,
    updatedAtMs: Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now(),
  };
}

export class CalderLeaderboardService {
  private readonly fb: NativeFirebaseClient;
  private cachedEntries: LeaderboardEntry[] = [];
  private localBest: LeaderboardEntry | null = null;
  private localHistory: LapHistoryEntry[] = [];
  private lastCloudWriteMs = 0;

  constructor(client: NativeFirebaseClient = new NativeFirebaseClient()) {
    this.fb = client;
    this.localBest = this.loadLocalBest();
    this.localHistory = this.loadLocalHistory();
    // Backfill existing PB into history for drivers upgrading from single-PB storage
    if (this.localHistory.length === 0 && this.localBest) {
      this.localHistory = [
        {
          id: `pb-${this.localBest.updatedAtMs}`,
          plate: this.localBest.plate,
          lapTimeMs: this.localBest.lapTimeMs,
          sectorTimesMs: [...this.localBest.sectorTimesMs] as [number, number, number],
          paintId: this.localBest.paintId,
          stripeId: this.localBest.stripeId,
          isBrick: this.localBest.isBrick,
          recordedAtMs: this.localBest.updatedAtMs,
          wasNewBest: true,
        },
      ];
      this.saveLocalHistory();
    }
  }

  public get isCloudEnabled(): boolean {
    return this.fb.isConfigured;
  }

  public get currentUid(): string {
    return this.fb.currentUid ?? 'local-driver';
  }

  public get personalBest(): LeaderboardEntry | null {
    return this.localBest;
  }

  public get lapHistory(): readonly LapHistoryEntry[] {
    return this.localHistory;
  }

  private loadLocalBest(): LeaderboardEntry | null {
    try {
      const raw = window.localStorage.getItem(LOCAL_PB_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<LeaderboardEntry> & { isLego?: boolean };
      if (
        typeof parsed.plate === 'string' &&
        typeof parsed.lapTimeMs === 'number' &&
        Array.isArray(parsed.sectorTimesMs) &&
        parsed.sectorTimesMs.length === 3
      ) {
        return {
          uid: parsed.uid ?? 'local-driver',
          plate: formatPlateForLeaderboard(parsed.plate),
          lapTimeMs: Math.round(parsed.lapTimeMs),
          sectorTimesMs: [
            Math.round(parsed.sectorTimesMs[0]),
            Math.round(parsed.sectorTimesMs[1]),
            Math.round(parsed.sectorTimesMs[2]),
          ],
          paintId: VALID_PAINTS.has(parsed.paintId as CarPaintColorId)
            ? (parsed.paintId as CarPaintColorId)
            : 'blue',
          stripeId: VALID_STRIPES.has(parsed.stripeId as RacingStripeId)
            ? (parsed.stripeId as RacingStripeId)
            : 'none',
          isBrick: Boolean(parsed.isBrick ?? parsed.isLego),
          updatedAtMs: parsed.updatedAtMs ?? Date.now(),
        };
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  }

  private saveLocalBest(entry: LeaderboardEntry): void {
    this.localBest = entry;
    try {
      window.localStorage.setItem(LOCAL_PB_STORAGE_KEY, JSON.stringify(entry));
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadLocalHistory(): LapHistoryEntry[] {
    try {
      const raw = window.localStorage.getItem(LOCAL_HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const entries: LapHistoryEntry[] = [];
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof item.plate === 'string' &&
          typeof item.lapTimeMs === 'number' &&
          Number.isFinite(item.lapTimeMs) &&
          Array.isArray(item.sectorTimesMs) &&
          item.sectorTimesMs.length === 3 &&
          item.sectorTimesMs.every((s: unknown) => typeof s === 'number' && Number.isFinite(s))
        ) {
          entries.push({
            id:
              typeof item.id === 'string' && item.id.length > 0
                ? item.id
                : `lap-${item.recordedAtMs ?? Date.now()}-${entries.length}`,
            plate: formatPlateForLeaderboard(item.plate),
            lapTimeMs: Math.round(item.lapTimeMs),
            sectorTimesMs: [
              Math.round(item.sectorTimesMs[0]),
              Math.round(item.sectorTimesMs[1]),
              Math.round(item.sectorTimesMs[2]),
            ],
            paintId: VALID_PAINTS.has(item.paintId as CarPaintColorId)
              ? (item.paintId as CarPaintColorId)
              : 'blue',
            stripeId: VALID_STRIPES.has(item.stripeId as RacingStripeId)
              ? (item.stripeId as RacingStripeId)
              : 'none',
            isBrick: Boolean(item.isBrick ?? item.isLego),
            recordedAtMs:
              typeof item.recordedAtMs === 'number' && Number.isFinite(item.recordedAtMs)
                ? item.recordedAtMs
                : Date.now(),
            wasNewBest: Boolean(item.wasNewBest),
          });
        }
      }
      return entries.slice(0, MAX_LOCAL_HISTORY_ENTRIES);
    } catch {
      return [];
    }
  }

  private saveLocalHistory(): void {
    try {
      window.localStorage.setItem(
        LOCAL_HISTORY_STORAGE_KEY,
        JSON.stringify(this.localHistory.slice(0, MAX_LOCAL_HISTORY_ENTRIES)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private recordHistoryLap(entry: Omit<LapHistoryEntry, 'id'>): void {
    const id = `lap-${entry.recordedAtMs}-${Math.random().toString(36).slice(2, 7)}`;
    this.localHistory = [{ id, ...entry }, ...this.localHistory].slice(
      0,
      MAX_LOCAL_HISTORY_ENTRIES,
    );
    this.saveLocalHistory();
  }

  /**
   * Fetches top 50 fastest Calder Park laps from Cloud Firestore (bounded to <= 50 per firestore.rules).
   * Falls back cleanly to local personal best when offline or unconfigured.
   */
  public async fetchTopScores(limitCount = 50): Promise<{
    entries: LeaderboardEntry[];
    source: 'firebase' | 'local';
  }> {
    const safeLimit = Math.max(1, Math.min(50, Math.round(limitCount)));
    if (!this.fb.isConfigured) {
      return {
        entries: this.localBest ? [this.localBest] : [],
        source: 'local',
      };
    }

    try {
      const headers = await this.fb.buildRequestHeaders(false);
      const res = await fetch(`${this.fb.firestoreBaseUrl}:runQuery`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: COLLECTION_NAME }],
            orderBy: [
              {
                field: { fieldPath: 'lapTimeMs' },
                direction: 'ASCENDING',
              },
            ],
            limit: safeLimit,
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Firestore query failed (${res.status})`);
      }

      const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
      const entries: LeaderboardEntry[] = [];
      for (const row of rows) {
        if (!row.document) continue;
        const parsed = parseFirestoreScoreDoc(row.document);
        if (parsed) entries.push(parsed);
      }
      entries.sort((a, b) => a.lapTimeMs - b.lapTimeMs);
      this.cachedEntries = entries;

      // Keep local PB in sync if cloud has our UID
      const uid = this.fb.currentUid;
      if (uid) {
        const mine = entries.find((e) => e.uid === uid);
        if (mine && (!this.localBest || mine.lapTimeMs < this.localBest.lapTimeMs)) {
          this.saveLocalBest(mine);
        }
      }

      return { entries, source: 'firebase' };
    } catch {
      const fallback = this.cachedEntries.length > 0
        ? this.cachedEntries
        : this.localBest
          ? [this.localBest]
          : [];
      return { entries: fallback, source: 'local' };
    }
  }

  /**
   * Saves a valid personal-best lap to Cloud Firestore under calder_scores/{uid}
   * using server-side REQUEST_TIME (enforced by firestore.rules).
   */
  public async submitLap(input: ScoreSubmissionInput): Promise<ScoreSubmitResult> {
    const validationError = validateScoreSubmission(input);
    if (validationError) {
      throw new Error(validationError);
    }

    const plate = formatPlateForLeaderboard(input.plate);
    const lapTimeMs = Math.round(input.lapTimeMs);
    const sectorTimesMs: [number, number, number] = [
      Math.round(input.sectorTimesMs[0]),
      Math.round(input.sectorTimesMs[1]),
      Math.round(input.sectorTimesMs[2]),
    ];

    const nowMs = Date.now();
    const isNewBest = !this.localBest || lapTimeMs < this.localBest.lapTimeMs;
    const candidateEntry: LeaderboardEntry = {
      uid: this.currentUid,
      plate,
      lapTimeMs,
      sectorTimesMs,
      paintId: input.paintId,
      stripeId: input.stripeId,
      isBrick: input.isBrick,
      updatedAtMs: nowMs,
    };

    // Always append every clean valid lap to personal local history
    this.recordHistoryLap({
      plate,
      lapTimeMs,
      sectorTimesMs,
      paintId: input.paintId,
      stripeId: input.stripeId,
      isBrick: input.isBrick,
      recordedAtMs: nowMs,
      wasNewBest: isNewBest,
    });

    if (!isNewBest && this.localBest) {
      return {
        savedToCloud: false,
        isNewBest: false,
        entry: this.localBest,
        statusMessage: 'Clean lap completed (slower than your personal best).',
      };
    }

    this.saveLocalBest(candidateEntry);

    if (!this.fb.isConfigured) {
      return {
        savedToCloud: false,
        isNewBest: true,
        entry: candidateEntry,
        statusMessage: 'Personal best saved locally (configure Firebase env for cloud leaderboard).',
      };
    }

    try {
      const saved = await this.writeScoreToFirestore(candidateEntry);
      this.saveLocalBest(saved);
      return {
        savedToCloud: true,
        isNewBest: true,
        entry: saved,
        statusMessage: `New personal best saved to Firebase under [${saved.plate}]!`,
      };
    } catch (err) {
      return {
        savedToCloud: false,
        isNewBest: true,
        entry: candidateEntry,
        statusMessage:
          err instanceof Error
            ? `Saved locally · Cloud sync pending (${err.message})`
            : 'Saved locally · Cloud sync unavailable.',
      };
    }
  }

  /**
   * Updates only the displayed license plate / car style on the player's existing PB
   * (explicitly allowed by firestore.rules cosmetics-only update invariant).
   */
  public async syncPlateMetadata(
    newPlateRaw: string,
    paintId: CarPaintColorId,
    stripeId: RacingStripeId,
    isBrick: boolean,
  ): Promise<boolean> {
    if (!this.localBest) return false;
    const plate = formatPlateForLeaderboard(newPlateRaw);
    const updated: LeaderboardEntry = {
      ...this.localBest,
      plate,
      paintId,
      stripeId,
      isBrick,
      updatedAtMs: Date.now(),
    };
    this.saveLocalBest(updated);

    if (!this.fb.isConfigured) return false;
    // Respect firestore.rules 5-second server-timestamp cooldown
    if (Date.now() - this.lastCloudWriteMs < 5200) return false;

    try {
      const saved = await this.writeScoreToFirestore(updated);
      this.saveLocalBest(saved);
      return true;
    } catch {
      return false;
    }
  }

  private async writeScoreToFirestore(entry: LeaderboardEntry): Promise<LeaderboardEntry> {
    const session = await this.fb.ensureAnonymousSession();
    const headers = await this.fb.buildRequestHeaders(true);
    const docPath = `projects/${this.fb.config!.projectId}/databases/(default)/documents/${COLLECTION_NAME}/${session.uid}`;

    // Use Firestore :commit with update + updateTransforms so updatedAt is strictly server REQUEST_TIME
    const res = await fetch(`${this.fb.firestoreBaseUrl}:commit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docPath,
              fields: {
                plate: { stringValue: entry.plate },
                lapTimeMs: { integerValue: String(entry.lapTimeMs) },
                sectorTimesMs: {
                  arrayValue: {
                    values: entry.sectorTimesMs.map((ms) => ({ integerValue: String(ms) })),
                  },
                },
                paintId: { stringValue: entry.paintId },
                stripeId: { stringValue: entry.stripeId },
                isBrick: { booleanValue: entry.isBrick },
                trackVersion: { stringValue: CALDER_TRACK_VERSION },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Firestore rejected write (${res.status})`);
    }

    this.lastCloudWriteMs = Date.now();
    return {
      ...entry,
      uid: session.uid,
      updatedAtMs: this.lastCloudWriteMs,
    };
  }
}
