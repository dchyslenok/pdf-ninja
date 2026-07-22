import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AchievementEngine } from "./engine";
import { ACH_KEY, STATS_KEY } from "./storage";
import { CATALOG } from "./catalog";
import type { Achievement } from "./catalog";

// Exercises the declarative catalog interpreter + stats/storage + retroactivity
// (docs/achievements/DESIGN_DECISIONS §A). A fresh engine per test reads the
// jsdom localStorage set up in beforeEach.

function collect(e: AchievementEngine): Achievement[] {
  const out: Achievement[] = [];
  e.subscribe((a) => out.push(a));
  return out;
}

describe("AchievementEngine", () => {
  beforeEach(() => {
    localStorage.clear();
    // Keep the wall-clock at midday so time-based secrets don't fire by accident.
    vi.spyOn(Date.prototype, "getHours").mockReturnValue(12);
  });
  afterEach(() => vi.restoreAllMocks());

  it("grants first-cut on the first slice, exactly once", () => {
    const e = new AchievementEngine();
    const toasts = collect(e);
    e.emit({ type: "slice", kind: "pdf", viaPunch: false, atEdge: false, lives: 3, scoreTotal: 1 });
    e.emit({ type: "slice", kind: "pdf", viaPunch: false, atEdge: false, lives: 3, scoreTotal: 2 });
    expect(e.isUnlocked("first-cut")).toBe(true);
    expect(toasts.filter((a) => a.id === "first-cut")).toHaveLength(1);
  });

  it("grants first-super on the first punch and counts lifetime supers", () => {
    const e = new AchievementEngine();
    e.emit({ type: "punch", smashed: 2, bombsCleared: 0, scoreTotal: 10 });
    expect(e.isUnlocked("first-super")).toBe(true);
    expect(e.statValue("supers")).toBe(1);
  });

  it("retroactively unlocks a ladder step from existing stats, silently", () => {
    localStorage.setItem(
      STATS_KEY,
      JSON.stringify({ v: 1, totalScore: 600, bestLevel: 0, supers: 0 }),
    );
    const e = new AchievementEngine();
    const toasts = collect(e); // subscribed AFTER construction → no retro toast
    expect(e.isUnlocked("shredder-1")).toBe(true);
    expect(toasts).toHaveLength(0);
  });

  it("commits run score at runEnd and unlocks the ladder with a toast", () => {
    const e = new AchievementEngine();
    const toasts = collect(e);
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    e.emit({ type: "runEnd", mode: "classic", score: 600, level: 4, twoSwords: false });
    expect(e.statValue("totalScore")).toBe(600);
    expect(e.isUnlocked("shredder-1")).toBe(true);
    expect(e.isUnlocked("night-1")).toBe(true); // bestLevel 4 ≥ 3
    expect(toasts.map((a) => a.id)).toContain("shredder-1");
  });

  it("nextGoal points at the nearest measurable, non-secret, locked seal", () => {
    localStorage.setItem(
      STATS_KEY,
      JSON.stringify({ v: 1, totalScore: 400, bestLevel: 0, supers: 0 }),
    );
    const e = new AchievementEngine();
    const goal = e.nextGoal();
    expect(goal?.ach.id).toBe("shredder-1"); // 400/500 = highest ratio
    expect(goal?.value).toBe(400);
  });

  it("untouchable: needs level ≥ 3 with no life lost this run", () => {
    const e = new AchievementEngine();
    e.setLevelGetter(() => 3);
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    e.emit({ type: "lifeLost", cause: "miss", lives: 2 });
    e.emit({ type: "slice", kind: "pdf", viaPunch: false, atEdge: false, lives: 2, scoreTotal: 5 });
    expect(e.isUnlocked("untouchable")).toBe(false); // a life was lost

    const clean = new AchievementEngine();
    clean.setLevelGetter(() => 3);
    clean.emit({ type: "runStart", mode: "classic", twoSwords: false });
    clean.emit({ type: "slice", kind: "pdf", viaPunch: false, atEdge: false, lives: 3, scoreTotal: 5 });
    expect(clean.isUnlocked("untouchable")).toBe(true);
  });

  it("paper-storm: three supers in one run", () => {
    const e = new AchievementEngine();
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    for (let i = 0; i < 2; i++)
      e.emit({ type: "punch", smashed: 1, bombsCleared: 0, scoreTotal: i });
    expect(e.isUnlocked("paper-storm")).toBe(false);
    e.emit({ type: "punch", smashed: 1, bombsCleared: 0, scoreTotal: 3 });
    expect(e.isUnlocked("paper-storm")).toBe(true);
  });

  it("iaijutsu: a full super right after draining focus to empty", () => {
    const e = new AchievementEngine();
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    e.emit({ type: "focusEmpty" });
    e.emit({ type: "punch", smashed: 3, bombsCleared: 0, scoreTotal: 20 });
    expect(e.isUnlocked("iaijutsu")).toBe(true);
  });

  it("sensei: level 10 with zero supers; not if any super was used", () => {
    const withSuper = new AchievementEngine();
    withSuper.emit({ type: "runStart", mode: "classic", twoSwords: false });
    withSuper.emit({ type: "punch", smashed: 1, bombsCleared: 0, scoreTotal: 5 });
    withSuper.emit({ type: "runEnd", mode: "classic", score: 500, level: 10, twoSwords: false });
    expect(withSuper.isUnlocked("sensei")).toBe(false);

    const pure = new AchievementEngine();
    pure.emit({ type: "runStart", mode: "classic", twoSwords: false });
    pure.emit({ type: "runEnd", mode: "classic", score: 500, level: 10, twoSwords: false });
    expect(pure.isUnlocked("sensei")).toBe(true);
  });

  it("routes a confirmed gesture to its secret", () => {
    const e = new AchievementEngine();
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    e.emit({ type: "gesture", id: "middleFinger" });
    expect(e.isUnlocked("corporate")).toBe(true);
  });

  it("two-swords mode: two-shadows on a two-sword runStart, heart on the gesture", () => {
    const e = new AchievementEngine();
    e.emit({ type: "runStart", mode: "classic", twoSwords: true });
    expect(e.isUnlocked("two-shadows")).toBe(true);
    e.emit({ type: "gesture", id: "heart" });
    expect(e.isUnlocked("heart")).toBe(true);
  });

  it("night-shift only fires when a run starts after midnight", () => {
    vi.spyOn(Date.prototype, "getHours").mockReturnValue(2);
    const e = new AchievementEngine();
    e.emit({ type: "runStart", mode: "classic", twoSwords: false });
    expect(e.isUnlocked("night-shift")).toBe(true);
  });

  it("degrades gracefully on corrupt storage", () => {
    localStorage.setItem(ACH_KEY, "{not json");
    localStorage.setItem(STATS_KEY, "also broken");
    expect(() => new AchievementEngine()).not.toThrow();
    const e = new AchievementEngine();
    expect(e.isUnlocked("first-cut")).toBe(false);
    expect(e.statValue("totalScore")).toBe(0);
  });

  it("the-crest auto-grants once every other seal is unlocked", () => {
    const e = new AchievementEngine();
    for (const a of CATALOG) {
      if (a.id !== "the-crest") e.grant(a.id, undefined, { silent: true });
    }
    expect(e.isUnlocked("the-crest")).toBe(true);
  });
});
