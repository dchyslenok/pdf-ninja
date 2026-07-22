// Thin, safe localStorage helpers. Keys & shapes mirror the design
// prototype (art-tmp/tokens.json `storage`) so behaviour matches 1:1
// and a returning player keeps their guest profile / settings.

export const PROFILE_KEY = "pdfninja.profile";
export const SETTINGS_KEY = "pdfninja.settings";
export const BEST_KEY = "pdfninja.best";
export const RUNS_KEY = "pdfninja.runs";
export const TRIAL_KEY = "pdfninja.trial";

/** The two ways to play, kept apart in the records screen: blade = mouse,
 *  hand = webcam gesture. */
export type Discipline = "blade" | "hand";

/** One finished run, banked into the local records ledger. */
export interface RunRecord {
  score: number;
  discipline: Discipline;
  at: string; // ISO timestamp
}

/** How many recent runs to keep per browser (the records screen is a personal
 *  ledger, not an archive). */
export const RUNS_CAP = 50;

/** Semi-anonymous guest profile — this browser only. */
export interface Profile {
  nick: string;
  kind: "guest";
  createdAt: string;
}

export interface SoundSettings {
  ambience?: boolean;
  sfx?: boolean;
  volume?: number;
  music?: boolean; // in-game soundtrack on/off (default on)
  musicMode?: "classic" | "drive"; // "drive" (high-energy playlist) is the default
  muted?: boolean; // in-game HUD master mute — silences all buses (default off)
}

/** Empty-hand (webcam) calibration — read by the gesture pipeline (ADR 0010). */
export interface HandSettings {
  sensitivity?: number; // 0–100: how far a swing must travel to cut
  hand?: "left" | "right"; // leading hand
  twoSwords?: boolean; // track two hands → dual blades (camera mode)
}

/** Cross-screen settings: chosen weapon (mode) + sound + hand calibration. */
export interface Settings {
  mode?: "hand" | "mouse";
  sound?: SoundSettings;
  hand?: HandSettings;
  /** Migration marker (see {@link loadSettings}). Absent = pre-v1. */
  v?: number;
}

/** Current settings schema version. Bump when changing a persisted default so
 *  {@link loadSettings} can migrate installs saved under the old default. */
export const SETTINGS_VERSION = 1;

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — non-fatal */
  }
}

export function loadProfile(): Profile | null {
  return read<Profile>(PROFILE_KEY);
}
export function saveProfile(profile: Profile): void {
  write(PROFILE_KEY, profile);
}
export function clearProfile(): void {
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    /* non-fatal */
  }
}

export function loadSettings(): Settings {
  const raw = read<Settings>(SETTINGS_KEY);
  if (!raw) return {};
  // v1: lobby ambience became on-by-default. Installs saved under the old
  // "off" default adopt the new one once (a later explicit toggle sticks,
  // since the version is now current). Fresh installs skip this and get the
  // default from the store.
  if ((raw.v ?? 0) < 1) {
    if (raw.sound) raw.sound.ambience = true;
    raw.v = SETTINGS_VERSION;
    write(SETTINGS_KEY, raw);
  }
  return raw;
}
export function saveSettings(settings: Settings): void {
  write(SETTINGS_KEY, settings);
}

/** Personal best score on this browser — the results card's "all-time best". */
export function loadBestScore(): number {
  const n = read<number>(BEST_KEY);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}
/** Persist `score` if it beats the stored best; returns the resulting best. */
export function recordScore(score: number): number {
  const best = Math.max(loadBestScore(), score);
  write(BEST_KEY, best);
  return best;
}

/** The local records ledger — recent finished runs, newest first. Corruption
 *  or a legacy value reads as an empty ledger. */
export function loadRuns(): RunRecord[] {
  const raw = read<RunRecord[]>(RUNS_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (r): r is RunRecord =>
      !!r &&
      typeof r.score === "number" &&
      Number.isFinite(r.score) &&
      (r.discipline === "blade" || r.discipline === "hand") &&
      typeof r.at === "string"
  );
}

/**
 * Bank a finished run: append it to the ledger (capped, newest first) and update
 * the all-time best. Returns the resulting all-time best across all disciplines
 * (the results card's "all-time best").
 */
export function recordRun(score: number, discipline: Discipline): number {
  const runs = loadRuns();
  runs.unshift({ score, discipline, at: new Date().toISOString() });
  write(RUNS_KEY, runs.slice(0, RUNS_CAP));
  return recordScore(score);
}

/** Best score for one discipline in the local ledger (0 if none yet). */
export function bestForDiscipline(discipline: Discipline): number {
  return loadRuns()
    .filter((r) => r.discipline === discipline)
    .reduce((best, r) => Math.max(best, r.score), 0);
}

/** The one-time First Lesson (training). Shape mirrors the prototype:
 *  `{ done, at }`. Runs on the first battle; replayable from the Dojo. */
export function loadTrialDone(): boolean {
  const t = read<{ done?: boolean }>(TRIAL_KEY);
  return !!t?.done;
}
export function markTrialDone(): void {
  write(TRIAL_KEY, { done: true, at: new Date().toISOString() });
}
export function clearTrial(): void {
  try {
    localStorage.removeItem(TRIAL_KEY);
  } catch {
    /* non-fatal */
  }
}
