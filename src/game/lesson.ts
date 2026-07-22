import type { Game } from "./Game";
import type { GameEvent } from "./events";
import { markTrialDone } from "../lib/storage";

/**
 * The First Lesson — a one-time guided trial, ported from the design prototype
 * (art-tmp) in place of a reach-calibration screen. Three cuts to master:
 *
 *   I   — slash a file
 *   II  — slow time (open palm / Shift), then slash
 *   III — super strike (punch / Space) to clear a wave
 *
 * The controller drives the engine's TRAINING mode (see Game.startTraining):
 * it places the files for each phase and reads the SAME semantic events the
 * achievements sink gets — `slice`, `bulletTime`, `punch` — to judge progress.
 * It owns no rendering; it reports a small view + correction toasts through the
 * `LessonHooks` the host (GameScreen) renders.
 *
 * Runs once (localStorage `pdfninja.trial`, marked done on finish OR skip);
 * `?trial=1` forces it, `?trial=0` suppresses it, and the Dojo replays it.
 */

/** 0 = idle · 1/2/3 = the phases · 4 = the closing "carved" beat. */
export type LessonStep = 0 | 1 | 2 | 3 | 4;

export interface LessonView {
  step: LessonStep;
  /** How many of the three seals are lit (0..3). */
  seals: number;
  /** Overlay shown. */
  visible: boolean;
  /** Skip button shown (only during the live phases). */
  showSkip: boolean;
}

export interface LessonHooks {
  /** The overlay state changed — re-render it. */
  onView(view: LessonView): void;
  /** A gentle correction (e.g. "slow the world first"). */
  onToast(msg: string): void;
  /** Finished (completed or skipped) — the host starts the real run. */
  onFinish(): void;
}

const ADVANCE_MS = 850; // pause on a lit seal before the next phase
const REDO_MS = 700; // pause before re-arming a phase the player fumbled
const CARVED_MS = 2200; // how long the closing "the night is yours" beat holds

export class Lesson {
  private step: LessonStep = 0;
  private seals = 0;
  private bulletActive = false;
  private superCast = false;
  private finished = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  // A transition is scheduled — pause the re-arm poll so it can't double-spawn.
  private pending = false;
  // Re-arm poll: keeps a file in view when one drifts off / is cleared early.
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly game: Game,
    private readonly hooks: LessonHooks,
  ) {}

  /** Enter training and open on phase I. */
  start(): void {
    this.game.startTraining();
    this.setStep(1);
    // Keep a file in view: the slice event fires BEFORE the engine drops the
    // sliced file, and a file can also drift off screen, so an empty-field poll
    // (not the slice event) is the reliable re-arm signal. See Game.collide and
    // the training off-screen sweep.
    this.poll = setInterval(() => this.tick(), 350);
  }

  /** Skip button / Escape — carve it done anyway so it won't nag next time. */
  skip(): void {
    if (this.finished) return;
    this.hooks.onToast("Skipped — repeat the lesson from the Dojo");
    this.finish(true);
  }

  /** Cancel any pending timers (host teardown). */
  stop(): void {
    this.clearTimers();
  }

  /** Fed every engine event while the lesson is live. */
  onEvent(e: GameEvent): void {
    if (this.finished || this.step === 0) return;
    switch (e.type) {
      case "bulletTime":
        this.bulletActive = e.active;
        return;
      case "punch":
        if (e.smashed > 0) this.onSuper();
        return;
      case "slice":
        this.onSlice(e.viaPunch);
        return;
    }
  }

  private onSlice(viaPunch: boolean): void {
    if (this.step === 1) {
      this.light(0);
      this.after(() => this.setStep(2), ADVANCE_MS);
    } else if (this.step === 2) {
      if (viaPunch) return; // a stray super clearing it isn't the lesson
      if (!this.bulletActive) {
        // Cut, but not slowed — the whole point of phase II.
        this.hooks.onToast("Too swift — slow the world first, then cut");
        this.game.clearFiles();
        this.after(() => this.setup(2), REDO_MS);
        return;
      }
      this.light(1);
      this.after(() => this.setStep(3), ADVANCE_MS);
    } else if (this.step === 3 && !viaPunch) {
      // Clearing the wave by hand instead of punching — re-arm with a nudge.
      if (this.game.liveFileCount() === 0 && !this.superCast) {
        this.hooks.onToast("Save your blade — unleash the super strike");
        this.after(() => this.setup(3), REDO_MS);
      }
    }
  }

  private onSuper(): void {
    if (this.step !== 3) return;
    this.superCast = true;
    this.light(2);
    this.after(() => this.finish(false), REDO_MS);
  }

  /** Advance to a phase: reset per-phase state, publish the view, place files. */
  private setStep(step: LessonStep): void {
    this.step = step;
    this.superCast = false;
    this.emitView();
    this.setup(step);
  }

  /** (Re)place the files for a phase. */
  private setup(step: LessonStep): void {
    this.game.clearFiles();
    if (step === 1) this.game.spawnTraining("pdf", 1);
    else if (step === 2) this.game.spawnTraining("pdf", 1, true); // fast
    else if (step === 3) this.game.spawnTraining("pdf", 5);
  }

  private light(index: number): void {
    this.seals = Math.max(this.seals, index + 1);
    this.emitView();
  }

  private finish(skipped: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    markTrialDone();
    this.game.clearFiles();
    if (skipped) {
      this.hooks.onView({ step: 0, seals: this.seals, visible: false, showSkip: false });
      this.hooks.onFinish();
      return;
    }
    // Completed: light all three, hold the closing line, then hand off.
    this.seals = 3;
    this.hooks.onView({ step: 4, seals: 3, visible: true, showSkip: false });
    this.after(() => {
      this.hooks.onView({ step: 0, seals: 3, visible: false, showSkip: false });
      this.hooks.onFinish();
    }, CARVED_MS);
  }

  private emitView(): void {
    this.hooks.onView({
      step: this.step,
      seals: this.seals,
      visible: this.step !== 0,
      showSkip: this.step >= 1 && this.step <= 3,
    });
  }

  /** Re-arm the current phase if its file left the screen or was cleared
   *  without completing — unless a transition is already mid-flight. */
  private tick(): void {
    if (this.finished || this.pending) return;
    if (this.step < 1 || this.step > 3) return;
    if (this.game.liveFileCount() === 0) this.setup(this.step);
  }

  private after(fn: () => void, ms: number): void {
    this.pending = true; // hold the re-arm poll while a transition is pending
    this.timers.push(
      setTimeout(() => {
        this.pending = false;
        fn();
      }, ms),
    );
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.poll !== null) {
      clearInterval(this.poll);
      this.poll = null;
    }
  }
}
