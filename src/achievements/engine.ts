import type { GameEvent, GameEvents } from "../game/events";
import {
  BY_ID,
  CATALOG,
  TOTAL_NINJAS,
  type Achievement,
  type StatKey,
} from "./catalog";
import {
  loadStats,
  loadUnlocked,
  saveStats,
  saveUnlocked,
  type Stats,
  type UnlockMap,
  type UnlockRecord,
} from "./storage";

export interface GrantContext {
  level?: number;
  score?: number;
}

type UnlockListener = (a: Achievement) => void;

/** How long after a game over a thumbs-up still counts as "optimism". */
const OPTIMIST_WINDOW_MS = 8000;

/**
 * The achievements engine. It IS the `GameEvents` sink the game core fires into
 * (DESIGN_DECISIONS §A1) — the game never imports it. It interprets the
 * declarative catalog (§A2), keeps lifetime stats separate from unlocks (§A3),
 * grants exactly once and degrades on corrupt storage (§A4), does retroactive
 * ladder checks (§H), and notifies subscribers so the UI can toast (§D1).
 *
 * All work happens at event boundaries, never inside the rAF frame body — the
 * frame budget is respected (PROJECT_AUDIT §1.1).
 */
export class AchievementEngine implements GameEvents {
  readonly catalog = CATALOG;
  readonly totalNinjas = TOTAL_NINJAS;

  private stats: Stats;
  private unlocked: UnlockMap;
  private listeners = new Set<UnlockListener>();

  // Injected client context (kept out of the engine's core so it stays testable).
  private getLevel: () => number = () => 0;
  private camMode = false;

  // Per-run state, reset on runStart.
  private supersThisRun = 0;
  private livesLostThisRun = 0;
  private lastFocusEmptyAt = -Infinity;
  private optimistUntil = 0;
  private runUnlocks: Achievement[] = [];

  constructor() {
    this.stats = loadStats();
    this.unlocked = loadUnlocked();
    // Retroactive, silent (no toast spam on load) — §H.
    this.checkLadders({ silent: true });
    this.checkCrest({ silent: true });
  }

  // ---- context wiring (from GameScreen) ----
  setLevelGetter(fn: () => number): void {
    this.getLevel = fn;
  }
  setCamMode(on: boolean): void {
    this.camMode = on;
  }

  // ---- subscriptions (toasts) ----
  subscribe(fn: UnlockListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---- reads for the UI ----
  isUnlocked(id: string): boolean {
    return !!this.unlocked[id];
  }
  getStats(): Readonly<Stats> {
    return this.stats;
  }
  statValue(k: StatKey): number {
    return this.stats[k] ?? 0;
  }
  unlockedMap(): UnlockMap {
    return { ...this.unlocked };
  }
  unlockDate(id: string): string | undefined {
    const u = this.unlocked[id];
    return typeof u === "string" ? u : u?.t;
  }
  unlockCtx(id: string): UnlockRecord | null {
    const u = this.unlocked[id];
    return u && typeof u === "object" ? u : null;
  }
  /** Lived rarity: clan holders + the player if they hold it. */
  foundBy(a: Achievement): number {
    return (a.foundBy ?? 0) + (this.isUnlocked(a.id) ? 1 : 0);
  }
  /** Seals earned during the current/just-finished run (for the results card). */
  runUnlocksSnapshot(): Achievement[] {
    return [...this.runUnlocks];
  }

  // ---- stats ----
  private addStat(k: StatKey, v: number): void {
    this.stats[k] = (this.stats[k] ?? 0) + v;
    saveStats(this.stats);
  }
  private maxStat(k: StatKey, v: number): void {
    if (v > (this.stats[k] ?? 0)) {
      this.stats[k] = v;
      saveStats(this.stats);
    }
  }

  // ---- granting ----
  /** Idempotent grant. Returns the achievement iff freshly unlocked. */
  grant(id: string, ctx?: GrantContext, opts?: { silent?: boolean }): Achievement | null {
    if (this.unlocked[id]) return null;
    const ach = BY_ID[id];
    if (!ach) return null;
    this.unlocked[id] = { t: new Date().toISOString(), ...(ctx ?? {}) };
    saveUnlocked(this.unlocked);
    this.runUnlocks.push(ach);
    if (!opts?.silent) {
      for (const fn of this.listeners) fn(ach);
    }
    // Unlocking anything can complete the capstone.
    this.checkCrest({ silent: opts?.silent });
    return ach;
  }

  /** Grant + toast in one call (the common path). */
  award(id: string, ctx?: GrantContext): boolean {
    return !!this.grant(id, ctx);
  }

  private runCtx(): GrantContext {
    return { level: this.safeLevel(), score: this.stats.totalScore };
  }
  private safeLevel(): number {
    try {
      return this.getLevel();
    } catch {
      return 0;
    }
  }

  /** Grant every counter ladder whose target the lifetime stat already meets. */
  checkLadders(opts?: { silent?: boolean }): Achievement[] {
    const fresh: Achievement[] = [];
    for (const a of CATALOG) {
      if (!a.stat || a.target == null) continue;
      if (this.unlocked[a.id]) continue;
      if ((this.stats[a.stat] ?? 0) >= a.target) {
        const g = this.grant(a.id, undefined, opts);
        if (g) fresh.push(g);
      }
    }
    return fresh;
  }

  /** The capstone: all seals except itself unlocked. */
  private checkCrest(opts?: { silent?: boolean }): void {
    if (this.unlocked["the-crest"]) return;
    const others = CATALOG.filter((a) => a.id !== "the-crest");
    if (others.every((a) => this.unlocked[a.id])) {
      this.grant("the-crest", undefined, opts);
    }
  }

  /** "Next goal" — nearest locked, non-secret, measurable achievement, honouring
   *  ladder visibility (only the next step counts). §D2. */
  nextGoal(): { ach: Achievement; ratio: number; value: number } | null {
    let best: { ach: Achievement; ratio: number; value: number } | null = null;
    for (const a of CATALOG) {
      if (this.unlocked[a.id] || a.secret || !a.stat || a.target == null) continue;
      if (a.ladder && (a.step ?? 1) > 1) {
        const prev = CATALOG.find(
          (p) => p.ladder === a.ladder && p.step === (a.step ?? 1) - 1,
        );
        if (prev && !this.unlocked[prev.id]) continue;
      }
      const value = this.stats[a.stat] ?? 0;
      const ratio = Math.min(1, value / a.target);
      if (!best || ratio > best.ratio) best = { ach: a, ratio, value };
    }
    return best;
  }

  /** Award named-shadow when a profile exists (guest nick or Google). §onboarding. */
  noteProfile(opts?: { silent?: boolean }): void {
    this.grant("named-shadow", undefined, opts);
  }

  /** Merge a seal known to the server into the local wall (union, earliest time —
   *  DESIGN_DECISIONS §G5). Silent: a cross-device unlock isn't a fresh toast. */
  ingestRemote(id: string, unlockedAt?: string): void {
    if (!BY_ID[id]) return;
    const cur = this.unlocked[id];
    const curT = typeof cur === "string" ? cur : cur?.t;
    if (!cur || (unlockedAt && curT && unlockedAt < curT)) {
      this.unlocked[id] = { t: unlockedAt ?? new Date().toISOString() };
      saveUnlocked(this.unlocked);
    }
    this.checkCrest({ silent: true });
  }

  /** All locally-held seal ids (for pushing to the server). */
  unlockedIds(): string[] {
    return Object.keys(this.unlocked);
  }

  // ---- the GameEvents sink ----
  emit(e: GameEvent): void {
    switch (e.type) {
      case "runStart": {
        this.supersThisRun = 0;
        this.livesLostThisRun = 0;
        this.lastFocusEmptyAt = -Infinity;
        this.optimistUntil = 0;
        this.runUnlocks = [];
        if (new Date().getHours() < 6) this.award("night-shift", this.runCtx());
        if (e.twoSwords) this.award("two-shadows", this.runCtx());
        break;
      }
      case "slice": {
        this.award("first-cut", { score: e.scoreTotal });
        this.checkUntouchable(e.scoreTotal);
        break;
      }
      case "combo": {
        this.checkUntouchable(e.scoreTotal);
        break;
      }
      case "punch": {
        this.supersThisRun += 1;
        this.addStat("supers", 1);
        this.award("first-super", { score: e.scoreTotal });
        if (this.supersThisRun >= 3) this.award("paper-storm", this.runCtx());
        if (performance.now() - this.lastFocusEmptyAt <= 15000) {
          this.award("iaijutsu", this.runCtx());
        }
        break;
      }
      case "focusEmpty": {
        this.lastFocusEmptyAt = performance.now();
        break;
      }
      case "lifeLost": {
        this.livesLostThisRun += 1;
        break;
      }
      case "gesture": {
        this.handleGesture(e.id);
        break;
      }
      case "runEnd": {
        this.addStat("totalScore", Math.max(0, e.score));
        this.maxStat("bestLevel", e.level);
        this.checkLadders();
        if (e.level >= 10 && this.supersThisRun === 0) {
          this.award("sensei", { level: e.level, score: e.score });
        }
        if (this.camMode && e.level >= 8) {
          this.award("lantern", { level: e.level, score: e.score });
        }
        this.optimistUntil = performance.now() + OPTIMIST_WINDOW_MS;
        break;
      }
      // punchAttempt, lifeGained, bulletTime — no achievement in v1.
      default:
        break;
    }
  }

  private checkUntouchable(score: number): void {
    if (this.livesLostThisRun === 0 && this.safeLevel() >= 3) {
      this.award("untouchable", { level: this.safeLevel(), score });
    }
  }

  /** Route a confirmed gesture to any secret keyed off it, plus the post-loss
   *  optimism window (thumbs-up). Recognition is on-device; only the id arrives. */
  private handleGesture(id: string): void {
    if (id === "thumbsUp" && performance.now() <= this.optimistUntil) {
      this.award("optimist", this.runCtx());
    }
    for (const a of CATALOG) {
      if (a.trigger?.kind === "gesture" && a.trigger.id === id) {
        this.award(a.id, this.runCtx());
      }
    }
  }
}

/** App-wide singleton (like the design prototype's window.Achievements). The
 *  class is exported too so tests can build isolated instances. */
export const achievements = new AchievementEngine();
