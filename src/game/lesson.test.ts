import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lesson, type LessonView } from "./lesson";
import type { Game } from "./Game";
import type { GameEvent } from "./events";
import { TRIAL_KEY } from "../lib/storage";

// A stand-in for the engine: the lesson only calls these four methods, and its
// `liveFileCount` is scripted per test to model "wave cleared / still up".
function fakeGame() {
  const calls: string[] = [];
  let live = 0;
  const game = {
    startTraining: () => calls.push("startTraining"),
    spawnTraining: (kind: string, count: number, fast = false) => {
      calls.push(`spawn:${kind}:${count}:${fast}`);
      live = count;
    },
    clearFiles: () => {
      calls.push("clearFiles");
      live = 0;
    },
    liveFileCount: () => live,
  };
  return {
    game: game as unknown as Game,
    calls,
    setLive: (n: number) => {
      live = n;
    },
  };
}

function harness() {
  const views: LessonView[] = [];
  const toasts: string[] = [];
  const finish = vi.fn();
  const { game, calls, setLive } = fakeGame();
  const lesson = new Lesson(game, {
    onView: (v) => views.push(v),
    onToast: (m) => toasts.push(m),
    onFinish: finish,
  });
  const view = () => views[views.length - 1];
  const lastToast = () => toasts[toasts.length - 1];
  return { lesson, views, view, toasts, lastToast, finish, calls, setLive };
}

const slice = (viaPunch = false): GameEvent => ({
  type: "slice",
  kind: "pdf",
  viaPunch,
  atEdge: false,
  lives: 3,
  scoreTotal: 0,
});
const bullet = (active: boolean): GameEvent => ({ type: "bulletTime", active });
const punch = (smashed: number): GameEvent => ({
  type: "punch",
  smashed,
  bombsCleared: 0,
  scoreTotal: 0,
});

describe("Lesson", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens on phase I and enters training", () => {
    const h = harness();
    h.lesson.start();
    expect(h.calls[0]).toBe("startTraining");
    expect(h.calls).toContain("spawn:pdf:1:false");
    expect(h.view()).toMatchObject({ step: 1, seals: 0, visible: true, showSkip: true });
  });

  it("walks slash → focus+slash → super, lighting a seal each phase", () => {
    const h = harness();
    h.lesson.start();

    // Phase I: any slice advances.
    h.lesson.onEvent(slice());
    expect(h.view().seals).toBe(1);
    vi.runOnlyPendingTimers();
    expect(h.view().step).toBe(2);
    expect(h.calls).toContain("spawn:pdf:1:true"); // the fast one

    // Phase II: a cut that isn't slowed is rejected and re-armed.
    h.lesson.onEvent(slice());
    expect(h.lastToast()).toMatch(/slow the world/i);
    vi.runOnlyPendingTimers();
    expect(h.view().step).toBe(2); // still phase II

    // Slow time, then cut → seal II, advance to phase III.
    h.lesson.onEvent(bullet(true));
    h.lesson.onEvent(slice());
    expect(h.view().seals).toBe(2);
    vi.runOnlyPendingTimers();
    expect(h.view().step).toBe(3);

    // Phase III: the super strike finishes it.
    h.lesson.onEvent(punch(3));
    expect(h.view().seals).toBe(3);
    vi.runOnlyPendingTimers(); // → the closing "carved" beat
    expect(h.view().step).toBe(4);
    vi.runOnlyPendingTimers(); // → hidden + hand off
    expect(h.finish).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(TRIAL_KEY)!).done).toBe(true);
  });

  it("phase III nudges you to punch if you clear the wave by hand", () => {
    const h = harness();
    h.lesson.start();
    h.lesson.onEvent(slice());
    vi.runOnlyPendingTimers(); // → II
    h.lesson.onEvent(bullet(true));
    h.lesson.onEvent(slice());
    vi.runOnlyPendingTimers(); // → III

    // Manually cut the whole wave (no punch): the field empties.
    h.setLive(0);
    h.lesson.onEvent(slice());
    expect(h.lastToast()).toMatch(/super strike/i);
    vi.runOnlyPendingTimers();
    expect(h.view().step).toBe(3); // re-armed, not finished
    expect(h.finish).not.toHaveBeenCalled();
  });

  it("skip carves the trial done and hands off", () => {
    const h = harness();
    h.lesson.start();
    h.lesson.skip();
    expect(h.finish).toHaveBeenCalledOnce();
    expect(h.view().visible).toBe(false);
    expect(JSON.parse(localStorage.getItem(TRIAL_KEY)!).done).toBe(true);
  });

  it("ignores events once finished", () => {
    const h = harness();
    h.lesson.start();
    h.lesson.skip();
    const finishes = h.finish.mock.calls.length;
    h.lesson.onEvent(slice());
    h.lesson.onEvent(punch(3));
    expect(h.finish.mock.calls.length).toBe(finishes);
  });
});
