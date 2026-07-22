/**
 * Achievement persistence — thin, corruption-safe localStorage, mirroring
 * `lib/storage.ts`. Two separate stores (DESIGN_DECISIONS §A3): lifetime `stats`
 * (source of truth for conditions) and `unlocked` (what's earned + when + the
 * moment it happened). A corrupt read degrades to empty in-memory state and never
 * throws (§A4). A `v` field enables migration.
 */

export const ACH_KEY = "pdfninja.ach";
export const STATS_KEY = "pdfninja.stats";

const SCHEMA_V = 1;

/** A "moment capsule": when the seal was claimed + the run context. Legacy
 *  plain-ISO-string records stay readable. */
export interface UnlockRecord {
  t: string; // ISO timestamp
  level?: number;
  score?: number;
}
export type UnlockMap = Record<string, UnlockRecord | string>;

export interface Stats {
  v: number;
  totalScore: number;
  bestLevel: number;
  supers: number;
}

export function emptyStats(): Stats {
  return { v: SCHEMA_V, totalScore: 0, bestLevel: 0, supers: 0 };
}

/** True if a stored blob was unreadable — the caller surfaces a soft notice. */
export let lastReadCorrupt = false;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return null;
    return JSON.parse(raw) as T;
  } catch {
    lastReadCorrupt = true;
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — non-fatal (DESIGN_DECISIONS §A4) */
  }
}

export function loadUnlocked(): UnlockMap {
  const u = read<UnlockMap>(ACH_KEY);
  return u && typeof u === "object" ? u : {};
}
export function saveUnlocked(map: UnlockMap): void {
  write(ACH_KEY, map);
}

export function loadStats(): Stats {
  const s = read<Partial<Stats>>(STATS_KEY);
  // Merge onto defaults so a partial/older blob is tolerated (retro-safe).
  return { ...emptyStats(), ...(s && typeof s === "object" ? s : {}) };
}
export function saveStats(stats: Stats): void {
  write(STATS_KEY, stats);
}
