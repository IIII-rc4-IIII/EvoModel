import type { AudioPreferences } from '../types.ts';

export const AUDIO_PREFS_STORAGE_KEY = 'evomodel_audio_prefs_v1';

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = {
  muted: false,
  musicVolume: 0.45,
  sfxVolume: 0.7,
};

export function clampVolume(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

export function loadAudioPreferences(storage?: Pick<Storage, 'getItem'> | null): AudioPreferences {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return { ...DEFAULT_AUDIO_PREFERENCES };

  try {
    const raw = store.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AudioPreferences> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_AUDIO_PREFERENCES };
    }
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_AUDIO_PREFERENCES.muted,
      musicVolume: clampVolume(
        typeof parsed.musicVolume === 'number' ? parsed.musicVolume : DEFAULT_AUDIO_PREFERENCES.musicVolume,
        DEFAULT_AUDIO_PREFERENCES.musicVolume,
      ),
      sfxVolume: clampVolume(
        typeof parsed.sfxVolume === 'number' ? parsed.sfxVolume : DEFAULT_AUDIO_PREFERENCES.sfxVolume,
        DEFAULT_AUDIO_PREFERENCES.sfxVolume,
      ),
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFERENCES };
  }
}

export function saveAudioPreferences(
  prefs: AudioPreferences,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;

  const sanitized: AudioPreferences = {
    muted: Boolean(prefs.muted),
    musicVolume: clampVolume(prefs.musicVolume, DEFAULT_AUDIO_PREFERENCES.musicVolume),
    sfxVolume: clampVolume(prefs.sfxVolume, DEFAULT_AUDIO_PREFERENCES.sfxVolume),
  };

  try {
    store.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore private-mode / quota storage errors
  }
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}
