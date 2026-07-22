import type {
  NormalizedPoint,
  PointerSource,
} from "../tracking/PointerSource";
import type { Renderer } from "../render/Renderer";
import {
  advanceEffects,
  advancePops,
  createComboBurst,
  createHalfShredEffect,
  createLegendEffect,
  createLifeGainEffect,
  createLifeLossEffect,
  createPuffEffect,
  createPunchEffect,
  createSliceEffect,
  makePop,
} from "./effects";
import type { GameEvents } from "./events";
import { KINDS, pickKind } from "./kinds";
import { LEGENDS, getLegend, type LegendEffect } from "./legends";
import { ReplayBuffer } from "./replay";
import type {
  BladePoint,
  EffectInstance,
  FileKind,
  FileObject,
  GameMode,
  GameState,
  ScorePop,
  Vec2,
} from "./types";

const GRAVITY = 1100; // px/s^2
const TRAIL_MS = 150; // how long a blade point lives (visible ribbon length)

// The blade tip is a spring chasing the fingertip, which gives it weight and
// follow-through — a sword feel rather than a rigid cursor. This inertial
// position drives both the visible ribbon AND collision, so the blade and the
// cut point always agree.
const BLADE_FREQ = 7; // Hz — how snappily the blade chases the finger
const BLADE_DAMP = 0.62; // <1 adds a little overshoot/follow-through (the "swing")
const BLADE_SUBSTEP = 1 / 240; // fixed integration step (keeps the spring stable)
const SLICE_SPEED = 600; // px/s the tip must move to cut
// The cut splits a file along the blade's *swing* direction, not the jittery
// last frame: we look back over the trail until this much travel accumulates so
// the angle reflects where the sword is actually heading (a stable, natural cut).
const CUT_DIR_LEN = 50; // px of recent travel used to gauge the swing direction
// A very fast swipe can outrun the tracker: motion blur drops the hand
// mid-swing and it re-appears on the far side of a file — visually a clean
// hit that never cut (and cost a life). When a hand blade re-acquires within
// this window and the implied gap speed clears SLICE_SPEED, the gap is
// bridged: the last-seen point is spliced back into the trail so the normal
// last-segment collision slices everything along the jump (the straight-cut
// effect path already handles a pathless fly-through). Hand input only — a
// mouse that leaves the play area travelled AROUND it, not through it.
// Re-detection after a violent swipe commonly takes 300–500ms, hence the
// generous window. The jump line is a straight approximation of what was
// really a curved swipe, so on the bridge frame the files' collision circles
// are padded by BRIDGE_PAD — forgiveness for the approximation error.
const BRIDGE_MS = 420;
const BRIDGE_PAD = 1.15;
// The blade is not a zero-width line: a small cutting radius around the tip
// pads every segment-vs-circle test, and the renderer draws that same circle
// as an outlined ring on the tip — the player SEES exactly the area that
// cuts, and near-misses (tracking noise, spring lag) land instead of reading
// as unfair. Fraction of min(width, height): ~16px on a 800px-tall screen.
const BLADE_RADIUS_FRAC = 0.02;
const START_LIVES = 3;
const MAX_LIVES = 5; // hearts / milestones can't push lives above this
const HURT_TIME = 0.55; // seconds the red "lost a life" screen flash lasts

// Blade ribbon colors. A single blade is the ember katana of the design (an
// ember-red ribbon with a white-hot core the renderer adds on top); the
// two-swords mode gives each player a distinct, bloom-friendly color so they
// can tell their blade apart. Indexed by blade slot.
const SOLO_COLOR = "#ff4623"; // ember — matches the design's katana trail
const DUAL_COLORS = ["#37d6ff", "#ff4d9d"] as const;

// Difficulty. `progress` (0..1 over RAMP_TIME) still drives everything, but
// each dial ramps inside its OWN window of the run, smoothstep-eased, so
// difficulty layers in perceivable stages instead of every knob compounding
// at once: first the world speeds up, then spawns come more often, and only
// then do multi-file batches appear. Retune by moving the windows.
const RAMP_TIME = 120; // seconds to reach peak difficulty
const SPEED_WINDOW = [0, 0.6] as const; // physics time-scale ramps first
const SPAWN_WINDOW = [0.15, 0.85] as const; // then the spawn cadence
const BATCH_WINDOW = [0.3, 1] as const; // multi-file batches come last
const SPAWN_INTERVAL_START = 2.4; // sparse at first...
const SPAWN_INTERVAL_END = 0.5; // ...then rapid
const SPEED_START = 0.55; // physics time-scale at the start (slow-motion feel)
const SPEED_END = 1.35; // physics time-scale at peak
// Late difficulty comes from SPEED and bomb frequency, NOT from flooding the
// screen: past a point more simultaneous items just reads as noise, so the
// batch size and the live cap stay small and the other dials push higher.
const MAX_BATCH = 2; // most files launched in one spawn at peak
const MAX_LIVE = 6; // soft cap on unsliced files in the air (skip spawns above)
const MAX_LEVEL = 10; // HUD level shown at full progress
const HEART_COOLDOWN = 7; // min world-seconds between bonus hearts (no packs)

// Legends: rare legendary artifacts (game/legends.ts). They ride their
// own slow cadence, independent of the file spawner — at most one live at a
// time, each id at most once per run. They're a reward, not difficulty, so the
// gating is gentle. Roll happens on file-spawn ticks; the cooldown ticks every
// frame so the pacing is world-time accurate.
const LEGEND_MIN_PROGRESS = 0.12; // let the run warm up before the first
const LEGEND_FIRST_DELAY = 12; // world-seconds before a legend may first appear
const LEGEND_COOLDOWN = 22; // min world-seconds between legends
const LEGEND_CHANCE = 0.35; // probability per eligible spawn tick
const LEGEND_RADIUS_SCALE = 1.18; // a touch bigger — inviting and readable

// Each file peaks at a random fraction of screen height above the bottom.
// The band itself ramps with progress: early arcs are HIGH and readable
// (low arcs are both hard to reach and laterally fast — short airtime), the
// floor sinks and the ceiling clears the screen top only as the run matures.
const APEX_MIN = [0.55, 0.35] as const; // [start of run, peak]
const APEX_MAX = [0.85, 1.05] as const;

// Scoring, modeled on original Fruit Ninja Classic:
//  - per-file points come from the kind def; slicing 3+ in one swipe adds a
//    combo bonus = the count.
//  - slicing a hazard (bomb) is an instant game over.
//  - a bonus life every EXTRA_LIFE_EVERY points.
const COMBO_WINDOW = 0.4; // seconds; slices within this count as one swipe
const COMBO_MIN = 3; // files in a swipe needed to score a combo bonus
const EXTRA_LIFE_EVERY = 100; // points between bonus lives

// Score-pop palette, from the design (art-tmp): a plain slice floats up in
// warm ember-hot; the big beats — a combo bonus, the smash — burn near-white.
const POP_SCORE = "#ffb199"; // ember-hot — a single slice's "+N"
const POP_BIG = "#fff2ec"; // flash — combo bonus / smash
const POP_LEGEND = "#ffd76a"; // gold — a caught legend's payout
const POP_JOKER = "#ff5470"; // hot pink-red — the Joker's −10 sting

// Bullet time: an open palm (Space with the mouse) slows the WORLD while the
// blade stays real-time, so the player moves at full speed through frozen air.
// Implemented exactly like the difficulty ramp — a multiplier on the world
// timestep — so trajectories are preserved, only playback slows. Focus is the
// fuel: it drains while slowed, recharges at normal speed, and needs a minimum
// charge to (re)engage so it can't flicker at empty.
const BULLET_SCALE = 0.3; // world time-scale while bullet time is engaged
const BULLET_EASE = 8; // per-second rate the time-scale eases toward its target
const FOCUS_DRAIN = 1 / 2.6; // full meter lasts ~2.6s (mouse)
// Aiming a slow-motion cut with a tracked hand is much harder than with the
// mouse, so hand input drains the meter at half rate (~5.2s of bullet time).
// Regen is identical for both inputs.
const HAND_DRAIN_SCALE = 0.5;
const FOCUS_REGEN = 1 / 5; // and refills in ~5s
const FOCUS_MIN_START = 0.25; // charge required to engage (hysteresis)

// The punch ("smash"): a fist thrust at the camera (a click with the mouse)
// detonates a golden blast that slices every file on screen and knocks bombs
// clear without detonating them. It spends the whole focus meter, so it
// competes with bullet time for the same resource.
const PUNCH_COST = 0.9; // focus required; the punch drains it to 0

// Cut juice. Hit-stop is the classic action-game trick: the WORLD freezes for
// a few hundredths of a second on impact while the blade keeps moving, which
// the brain reads as "that hit had weight". Cut power normalizes the swipe's
// speed so faster swings fling halves harder, flash a longer slash streak,
// and sound sharper (1 at POWER_SPEED px/s, clamped).
const HIT_STOP_TIME = 0.05; // seconds of hit-stop per slice
const HIT_STOP_SCALE = 0.12; // world time-scale during hit-stop
const PUNCH_HIT_STOP = 0.09; // the smash freezes a bit longer
const POWER_SPEED = 1500; // px/s of tip speed that counts as power 1
const POWER_MIN = 0.6;
const POWER_MAX = 1.8;
// A flying half can be sliced AGAIN (shredded into confetti, no score) once
// it has visibly separated — the same swing that cut the file must not
// instantly vaporize both halves.
const RESLICE_MIN_AGE = 0.15;
const RESLICE_RADIUS = 0.55; // half's hit circle, as a fraction of the file's

// Slicing a bomb doesn't cut straight to the game-over card: the world drops
// into deep slow motion for a beat so the explosion + shockwave play out
// cinematically, then the killcam replay takes over behind the overlay.
const DEATH_SCALE = 0.3; // world time-scale during the death linger
const DEATH_LINGER = 1.6; // real seconds before the run actually ends
const MISS_LINGER = 0.5; // shorter beat when the last life is a missed file

// Killcam: the last few seconds of play loop behind the game-over overlay in
// slow motion (the ReplayBuffer records every rendered Scene).
const REPLAY_SPEED = 0.45; // footage-seconds advanced per real second
const REPLAY_HOLD = 0.35; // footage-seconds frozen on the last frame per loop

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
/** Ease 0..1 with zero slope at both ends (no abrupt dial kicks). */
const smoothstep = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
/** Where `p` sits inside a dial's ramp window, 0 before → 1 after. */
const inWindow = (p: number, [from, to]: readonly [number, number]) =>
  clamp01((p - from) / (to - from));

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** Sound hooks the game fires on events; implemented by the AudioEngine. */
export interface GameSounds {
  /**
   * A file was cut. `intensity` (~1 nominal) is the swipe's normalized power;
   * faster swings may sound brighter/louder.
   */
  slice(intensity?: number): void;
  bomb(): void;
  /** Bullet time engaged/released — drives the muffled low-pass + whoosh. */
  bulletTime?(active: boolean): void;
  /** The punch blast landed. */
  punch?(): void;
  /** Gained a life (bonus heart / score milestone). */
  lifeUp?(): void;
  /** Lost a life (bomb or missed file). */
  hurt?(): void;
}

/**
 * One player-controlled blade. Each has its own inertial tip (a damped spring
 * chasing its pointer slot), its own visible/collision trail, and a color. In
 * single-blade play there is one; the two-swords mode runs two independently —
 * either may slice files, but scoring and combo are shared (co-op).
 */
interface Blade {
  pos: Vec2 | null; // inertial tip; null while its pointer is absent
  vel: Vec2;
  trail: BladePoint[];
  color: string;
  /** Where/when the pointer vanished — fuels the dropout bridge cut. */
  lastSeen: BladePoint | null;
  /** This frame's cut is a dropout bridge → pad the collision circles. */
  bridged: boolean;
}

/**
 * The imperative game core. It runs a requestAnimationFrame loop, reads the
 * player's blade tip from a PointerSource each frame, steps physics, resolves
 * blade/file collisions, and hands a Scene snapshot to a Renderer. React owns
 * nothing inside the loop — it only observes GameState via onState and controls
 * lifecycle (start/stop). The renderer and input are both behind interfaces, so
 * the core never depends on Pixi, MediaPipe, or Web Audio directly.
 */
export class Game {
  private files: FileObject[] = [];
  private effects: EffectInstance[] = [];
  private pops: ScorePop[] = [];
  private blades: Blade[] = []; // one per pointer slot, created lazily on first read
  private lastPoints: NormalizedPoint[] = []; // this frame's pointer slots (gestures)
  private nextId = 1;
  private spawnTimer = 0;
  private heartCooldown = 0; // world-seconds until another heart may spawn
  private legendCooldown = LEGEND_FIRST_DELAY; // world-seconds until a legend may roll
  private legendsUsed = new Set<string>(); // legend ids already shown this run
  private elapsed = 0; // seconds since this run started; drives difficulty
  private comboCount = 0; // files sliced in the current swipe
  private comboTimer = 0; // seconds left before the current swipe closes
  private comboViaPunch = false; // the current swipe includes punch-cleared files
  private nextExtraLife = EXTRA_LIFE_EVERY; // score threshold for the next life
  private lastFrame = 0;
  private rafId = 0;
  private running = false;
  private mode: GameMode = "classic";
  private width = 0;
  private height = 0;
  // Bullet time / death linger / killcam. `timeScale` multiplies the world
  // timestep each frame (the blade always runs on real time); `dying` counts
  // down the slow-motion beat after a bomb; `replaying` switches the loop from
  // simulating to feeding recorded scenes back to the renderer.
  private timeScale = 1;
  private bulletActive = false;
  private focus = 1;
  /** The guided First Lesson is running: no auto-spawn, no life loss, frozen
   *  difficulty, pinned focus. Set by startTraining, cleared by start. */
  private training = false;
  private dying = 0;
  private hitStop = 0; // seconds of world micro-freeze left (cut impact)
  private hurt = 0; // seconds of red "lost a life" flash left
  private replay = new ReplayBuffer();
  private replayClock = 0;
  private replaying = false;
  private state: GameState = {
    phase: "menu",
    mode: "classic",
    score: 0,
    lives: START_LIVES,
    level: 1,
    focus: 1,
    filesSliced: 0,
    bestCombo: 0,
  };

  constructor(
    private pointer: PointerSource,
    private readonly onState: (s: GameState) => void,
    private readonly renderer: Renderer,
    private readonly sounds?: GameSounds,
    /** Optional semantic-event sink (achievements). Decoupled like `sounds`. */
    private readonly events?: GameEvents,
  ) {}

  /** Update the play-area size (CSS pixels). Called on mount and resize. */
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.renderer.resize(width, height);
  }

  /** Start a run. Reuses the previous mode when called without one (Play again). */
  start(mode: GameMode = this.mode): void {
    this.mode = mode;
    this.files = [];
    this.effects = [];
    this.pops = [];
    this.blades = [];
    this.spawnTimer = 0;
    this.heartCooldown = 0;
    this.legendCooldown = LEGEND_FIRST_DELAY;
    this.legendsUsed = new Set();
    this.elapsed = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboViaPunch = false;
    this.nextExtraLife = EXTRA_LIFE_EVERY;
    this.timeScale = 1;
    this.bulletActive = false;
    this.focus = 1;
    this.training = false; // a real run; startTraining flips this on afterwards
    this.dying = 0;
    this.hitStop = 0;
    this.hurt = 0;
    this.replay.reset();
    this.replayClock = 0;
    this.replaying = false;
    this.state = {
      phase: "playing",
      mode,
      score: 0,
      lives: START_LIVES,
      level: 1,
      focus: 1,
      filesSliced: 0,
      bestCombo: 0,
    };
    this.emit();
    this.events?.emit({
      type: "runStart",
      mode,
      twoSwords: this.blades.length >= 2,
    });
    this.running = true;
    this.lastFrame = performance.now();
    // Cancel any in-flight frame before scheduling a fresh one. On "Play again"
    // after a game over the killcam loop is still running (running stays true, a
    // frame is already queued); without this we'd end up with two concurrent
    // rAF loops and the restarted run would tick at ~2× speed.
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /**
   * Swap the live input source (mouse ⇄ hand) without interrupting the run.
   * The caller owns starting the new source and stopping the old one; here we
   * only re-point and drop the blade list so its slot count (1 for mouse/one
   * hand, 2 for two-swords) and stable colors re-sync to the new source on the
   * next frame. Balance that keys off `pointer.kind` (e.g. focus drain) follows
   * automatically.
   */
  setPointer(pointer: PointerSource): void {
    this.pointer = pointer;
    this.blades = [];
    this.lastPoints = [];
  }

  /** Suspend the loop WITHOUT resetting the run (unlike stop/start) — used while
   *  a modal like the camera-permission overlay is up. Resume with resume(). */
  pause(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /** Resume a paused run. Re-baselines the frame clock so the pause doesn't
   *  surface as one giant dt. No-op unless a run is actually in progress. */
  resume(): void {
    if (this.running || this.state.phase !== "playing") return;
    this.running = true;
    this.lastFrame = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private emit(): void {
    this.onState({ ...this.state });
  }

  private frame = (now: number) => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);
    const dt = Math.min((now - this.lastFrame) / 1000, 1 / 30);
    this.lastFrame = now;

    if (this.replaying) {
      this.playReplay(dt);
      return;
    }

    // Read the pointer exactly once per frame: the punch/gesture flags are
    // consumable one-frame triggers, so a second read() would swallow them.
    this.lastPoints = this.pointer.read();
    // Forward any confirmed easter-egg gesture to the event sink (§2.7). The
    // recogniser + hold/cooldown live in the tracker; here we only relay.
    for (const p of this.lastPoints) {
      if (p.gesture) this.events?.emit({ type: "gesture", id: p.gesture });
      // A fist-thrust is a "punch attempt" whether or not it has the focus to
      // blast — fuels the double fist-bump secret (a real blast drains the meter).
      if (p.punch) this.events?.emit({ type: "punchAttempt" });
    }

    // `dt` is real time (drives the blade, focus, and the death countdown);
    // `wdt` is world time — everything the player perceives as "the game"
    // (physics, spawning, effects, combo window, difficulty) runs on it, so
    // bullet time slows the whole world coherently while the blade stays live.
    this.updateBulletTime(dt);
    let wdt = dt * this.timeScale;
    // Hit-stop: the world micro-freezes on a cut while the blade stays live.
    if (this.hitStop > 0) {
      wdt *= HIT_STOP_SCALE;
      this.hitStop -= dt;
    }
    this.hurt = Math.max(0, this.hurt - dt);
    this.elapsed += wdt;
    this.updateLevel();

    this.updateBlade(now, dt);
    if (this.dying === 0) {
      this.handlePunch();
      if (!this.training) this.spawn(wdt); // the lesson places its own files
    }
    this.step(wdt);
    if (this.dying === 0) this.collide();
    this.updateCombo(wdt);
    this.effects = advanceEffects(this.effects, wdt);
    this.pops = advancePops(this.pops, wdt);
    this.render(dt);

    if (this.dying > 0) {
      this.dying -= dt;
      if (this.dying <= 0) this.gameOver();
    }
  };

  // --- Bullet time -------------------------------------------------------------

  /**
   * Resolve this frame's world time-scale. An open palm engages bullet time
   * while focus lasts (with a minimum charge to re-engage, so it can't
   * stutter at empty); a death linger overrides it with a deeper slow-down.
   * The scale eases toward its target rather than snapping — the slow-down
   * "swooshes" in over a few frames.
   */
  private updateBulletTime(dt: number): void {
    const wantsSlow =
      this.dying === 0 &&
      this.lastPoints.some((p) => p.present && p.palmOpen);
    const wasActive = this.bulletActive;
    this.bulletActive = wantsSlow
      ? this.focus > (wasActive ? 0 : FOCUS_MIN_START)
      : false;
    if (this.bulletActive !== wasActive) {
      this.sounds?.bulletTime?.(this.bulletActive);
      this.events?.emit({ type: "bulletTime", active: this.bulletActive });
    }

    if (this.training) {
      // The lesson pins the meter full so slowing time and the super strike are
      // always ready — no drain, no empty beat.
      this.focus = 1;
    } else {
      const drain =
        FOCUS_DRAIN * (this.pointer.kind === "hand" ? HAND_DRAIN_SCALE : 1);
      const prevFocus = this.focus;
      this.focus = this.bulletActive
        ? Math.max(0, this.focus - drain * dt)
        : Math.min(1, this.focus + FOCUS_REGEN * dt);
      // Held bullet time drained to the last drop — the "Running on Empty" beat.
      if (this.bulletActive && this.focus === 0 && prevFocus > 0) {
        this.events?.emit({ type: "focusEmpty" });
      }
    }
    this.emitFocus();

    const target =
      this.dying > 0 ? DEATH_SCALE : this.bulletActive ? BULLET_SCALE : 1;
    this.timeScale += (target - this.timeScale) * Math.min(1, BULLET_EASE * dt);
  }

  /** Push focus to the HUD, quantized so React isn't re-rendered every frame. */
  private emitFocus(): void {
    const q = Math.round(this.focus * 20) / 20;
    if (q !== this.state.focus) {
      this.state.focus = q;
      this.emit();
    }
  }

  // --- Punch ("smash") ---------------------------------------------------------

  /** Fire the punch blast if any slot punched this frame and focus is charged. */
  private handlePunch(): void {
    for (let i = 0; i < this.lastPoints.length; i++) {
      const p = this.lastPoints[i];
      if (!p?.present || !p.punch) continue;
      if (this.focus < PUNCH_COST) {
        this.pops.push(makePop(
          this.blades[i]?.pos ?? { x: this.width / 2, y: this.height / 2 },
          "⚡ LOW",
          "#8b93a7",
        ));
        continue;
      }
      const origin = this.blades[i]?.pos ?? {
        x: this.width / 2,
        y: this.height / 2,
      };
      this.executePunch({ x: origin.x, y: origin.y });
      return; // one blast per frame, even in two-swords mode
    }
  }

  /**
   * The smash itself: spend the meter, detonate the blast, slice every live
   * file radially away from the impact (they all score and feed one combo),
   * and knock bombs clear WITHOUT detonating them — the punch is the panic
   * button that safely clears the screen.
   */
  private executePunch(origin: Vec2): void {
    if (!this.training) this.focus = 0; // the lesson keeps the meter full
    this.emitFocus();
    this.sounds?.punch?.();
    this.hitStop = PUNCH_HIT_STOP; // the smash lands with extra weight
    this.effects.push(
      createPunchEffect(origin, Math.min(this.width, this.height) * 0.09),
    );

    let smashed = 0;
    let bombsCleared = 0;
    for (const f of this.files) {
      const def = KINDS[f.kind];
      if (def.hazard) {
        this.effects.push(createPuffEffect(f));
        bombsCleared += 1;
        continue;
      }
      // A legend caught in the blast detonates its own effect + payout (the
      // Joker's −10 is unavoidable collateral). It scores/combos via
      // sliceLegend, so it stays out of the `smashed` file tally.
      if (f.kind === "legend") {
        f.sliced = true;
        this.sliceLegend(f, 1.4, true);
        continue;
      }
      f.sliced = true;
      // Cut ALONG the radius + 90°, so the halves open radially away from the
      // blast (makeHalves flings halves perpendicular to the cut line).
      const cutAngle =
        Math.atan2(f.pos.y - origin.y, f.pos.x - origin.x) + Math.PI / 2;
      this.effects.push(createSliceEffect(f, cutAngle, 1.4)); // blast-grade cut
      this.addScore(def.score);
      this.pops.push(makePop(f.pos, `+${def.score}`, POP_SCORE));
      this.events?.emit({
        type: "slice",
        kind: f.kind,
        viaPunch: true,
        atEdge: false,
        lives: this.state.lives,
        scoreTotal: this.state.score,
      });
      if (def.grantsLife) this.gainLife(f.pos); // smashed hearts still count
      smashed += 1;
      this.state.filesSliced += 1;
    }
    this.files = [];
    if (smashed > 0) {
      this.comboCount += smashed;
      this.comboTimer = COMBO_WINDOW;
      this.comboViaPunch = true; // a swipe that included a punch is "tainted"
      this.state.bestCombo = Math.max(this.state.bestCombo, this.comboCount);
    }
    this.pops.push(makePop(origin, "SMASH!", POP_BIG, true));
    this.events?.emit({
      type: "punch",
      smashed,
      bombsCleared,
      scoreTotal: this.state.score,
    });
  }

  // --- Blade input -----------------------------------------------------------

  private updateBlade(now: number, dt: number): void {
    const points = this.lastPoints;
    // Size the blade list to the pointer's fixed slot count on the first frame;
    // each slot keeps a stable color (white solo, distinct colors in two-swords).
    while (this.blades.length < points.length) {
      const i = this.blades.length;
      this.blades.push({
        pos: null,
        vel: { x: 0, y: 0 },
        trail: [],
        color: points.length <= 1 ? SOLO_COLOR : DUAL_COLORS[i % DUAL_COLORS.length],
        lastSeen: null,
        bridged: false,
      });
    }

    for (let i = 0; i < this.blades.length; i++) {
      const blade = this.blades[i];
      const p = points[i];
      if (p?.present) {
        const tx = p.x * this.width;
        const ty = p.y * this.height;
        if (!blade.pos) {
          // Just (re)acquired the pointer: snap to it so the blade doesn't
          // sweep across the screen from a stale position.
          this.bridgeDropout(blade, tx, ty, now);
          blade.pos = { x: tx, y: ty };
          blade.vel = { x: 0, y: 0 };
        } else {
          this.integrateBlade(blade, tx, ty, dt);
        }
        blade.trail.push({ x: blade.pos.x, y: blade.pos.y, t: now });
      } else {
        if (blade.pos) {
          blade.lastSeen = { x: blade.pos.x, y: blade.pos.y, t: now };
        }
        blade.pos = null;
        blade.vel = { x: 0, y: 0 };
      }
      while (blade.trail.length && now - blade.trail[0].t > TRAIL_MS) {
        blade.trail.shift();
      }
    }
  }

  /**
   * The dropout bridge: a swipe fast enough to blur the camera image makes
   * the tracker lose the hand mid-swing, so the blade vanishes on one side of
   * a file and re-appears past it — the player visibly crossed the file, but
   * no trail segment ever did. If the gap is short and the implied speed is a
   * genuine swing, splice the vanish point back into the trail (timestamp
   * clamped into the ribbon window so ageing doesn't drop it this frame):
   * this frame's ordinary last-segment collision then cuts along the jump,
   * and the ribbon briefly draws the bridged streak. Hand input only.
   */
  private bridgeDropout(blade: Blade, tx: number, ty: number, now: number): void {
    const seen = blade.lastSeen;
    blade.lastSeen = null;
    if (!seen || this.pointer.kind !== "hand") return;
    const gap = now - seen.t;
    if (gap <= 0 || gap > BRIDGE_MS) return;
    const dist = Math.hypot(tx - seen.x, ty - seen.y);
    if (dist / (gap / 1000) < SLICE_SPEED) return;
    blade.bridged = true; // pad collision circles for this frame's cut
    blade.trail.push({
      x: seen.x,
      y: seen.y,
      // Keep it inside the trail window: updateBlade ages out points older
      // than TRAIL_MS right after this, and collide() runs later this frame.
      t: Math.max(seen.t, now - TRAIL_MS + 25),
    });
  }

  /**
   * Step a blade-tip spring toward its fingertip. A damped spring gives the
   * tip mass: it accelerates into a swing and overshoots slightly on stops.
   * Integrated in fixed sub-steps so it stays stable at any frame rate.
   */
  private integrateBlade(blade: Blade, tx: number, ty: number, dt: number): void {
    const pos = blade.pos!;
    const vel = blade.vel;
    const omega = 2 * Math.PI * BLADE_FREQ;
    const steps = Math.max(1, Math.ceil(dt / BLADE_SUBSTEP));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const ax = omega * omega * (tx - pos.x) - 2 * BLADE_DAMP * omega * vel.x;
      const ay = omega * omega * (ty - pos.y) - 2 * BLADE_DAMP * omega * vel.y;
      vel.x += ax * h;
      vel.y += ay * h;
      pos.x += vel.x * h;
      pos.y += vel.y * h;
    }
  }

  /** The blade's cutting radius (px) — pads collisions, drawn as the tip ring. */
  private bladeRadius(): number {
    return Math.min(this.width, this.height) * BLADE_RADIUS_FRAC;
  }

  /** A blade's most recent segment, if its tip moved fast enough to cut. */
  private activeCut(blade: Blade): (Segment & { speed: number }) | null {
    const trail = blade.trail;
    if (trail.length < 2) return null;
    const a = trail[trail.length - 2];
    const b = trail[trail.length - 1];
    const dt = (b.t - a.t) / 1000 || 1 / 60;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const speed = dist / dt;
    if (speed < SLICE_SPEED) return null;
    return { ax: a.x, ay: a.y, bx: b.x, by: b.y, speed };
  }

  /**
   * The blade's actual path through a file: the contiguous run of recent trail
   * points inside the file's (padded) circle, plus one point on each side so
   * the polyline fully crosses it. This is what makes the cut edge follow the
   * real swipe — curves and all — instead of an idealized straight line. Empty
   * when the blade crossed the whole file between two frames (no trail point
   * landed inside); the effect then falls back to the straight cut.
   */
  private cutPathThrough(blade: Blade, f: FileObject): Vec2[] {
    const pad = f.radius * 1.4;
    const trail = blade.trail;
    const inside = (p: BladePoint) =>
      Math.hypot(p.x - f.pos.x, p.y - f.pos.y) <= pad;

    let end = -1;
    for (let j = trail.length - 1; j >= 0; j--) {
      if (inside(trail[j])) {
        end = j;
        break;
      }
    }
    if (end < 0) return [];
    let start = end;
    while (start > 0 && inside(trail[start - 1])) start--;

    const from = Math.max(0, start - 1);
    const to = Math.min(trail.length - 1, end + 1);
    const path: Vec2[] = [];
    for (let j = from; j <= to; j++) {
      const p = trail[j];
      const prev = path[path.length - 1];
      // Skip sub-pixel steps so the mask polygon stays well-conditioned.
      if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 1) {
        path.push({ x: p.x, y: p.y });
      }
    }
    return path.length >= 2 ? path : [];
  }

  /**
   * The angle the cut runs along — the blade's *swing* direction, not its last
   * single-frame step. We walk back through the trail from the tip until we've
   * covered `CUT_DIR_LEN` of travel (or run out), so spring jitter on any one
   * frame can't twist the cut: the document splits the way the sword moved.
   */
  private cutAngle(blade: Blade): number {
    const trail = blade.trail;
    const b = trail[trail.length - 1];
    let ax = b.x;
    let ay = b.y;
    for (let i = trail.length - 2; i >= 0; i--) {
      ax = trail[i].x;
      ay = trail[i].y;
      if (Math.hypot(b.x - ax, b.y - ay) >= CUT_DIR_LEN) break;
    }
    return Math.atan2(b.y - ay, b.x - ax);
  }

  // --- Difficulty ------------------------------------------------------------

  /** 0 at the start of a run, 1 once it has ramped to peak difficulty. */
  private progress(): number {
    // The lesson freezes difficulty so its files behave predictably (see
    // startTraining): everything stays at the gentle start-of-run pace.
    if (this.training) return 0;
    return Math.min(this.elapsed / RAMP_TIME, 1);
  }

  private updateLevel(): void {
    const level = 1 + Math.floor(this.progress() * (MAX_LEVEL - 1));
    if (level !== this.state.level) {
      this.state.level = level;
      this.emit();
    }
  }

  // --- Spawning & physics ----------------------------------------------------

  private spawn(dt: number): void {
    this.heartCooldown = Math.max(0, this.heartCooldown - dt);
    this.legendCooldown = Math.max(0, this.legendCooldown - dt);
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    const p = this.progress();
    this.spawnTimer = lerp(
      SPAWN_INTERVAL_START,
      SPAWN_INTERVAL_END,
      smoothstep(inWindow(p, SPAWN_WINDOW)),
    );

    // Soft cap: if the sky is already crowded, skip this spawn entirely —
    // pile-ups read as unfair, not as difficulty.
    const room = MAX_LIVE - this.files.length;
    if (room <= 0) return;

    // Items per spawn grows 1 -> MAX_BATCH inside the batch window; the
    // fractional part is a chance for one extra, so the count climbs smoothly
    // rather than jumping.
    const base = 1 + smoothstep(inWindow(p, BATCH_WINDOW)) * (MAX_BATCH - 1);
    let count = Math.floor(base);
    if (Math.random() < base - count) count += 1;
    count = Math.min(count, room);
    // Bonus hearts never come in packs: at most one per batch, and a fresh
    // heart starts a cooldown before the next may roll at all.
    let heartAllowed = this.heartCooldown <= 0;
    for (let i = 0; i < count; i++) {
      const kind = this.spawnOne(heartAllowed);
      if (kind === "heart") {
        heartAllowed = false;
        this.heartCooldown = HEART_COOLDOWN;
      }
    }

    this.maybeSpawnLegend();
  }

  /**
   * Roll a legendary artifact (game/legends.ts). Eligible only when a legend
   * isn't already live (one at a time), its cooldown has elapsed, the run has
   * warmed up, and at least one legend hasn't been used this run — then a
   * `LEGEND_CHANCE` roll decides. Works in both classic and kids mode.
   */
  private maybeSpawnLegend(): void {
    if (this.training || this.dying > 0) return;
    if (LEGENDS.length === 0) return; // no artifacts dropped in yet
    if (this.legendCooldown > 0) return;
    if (this.progress() < LEGEND_MIN_PROGRESS) return;
    if (this.files.length >= MAX_LIVE) return;
    if (this.files.some((f) => f.kind === "legend")) return; // one at a time
    const pool = LEGENDS.filter((l) => !this.legendsUsed.has(l.id));
    if (pool.length === 0) return; // each legend appears at most once per run
    if (Math.random() >= LEGEND_CHANCE) return;

    const legend = pool[Math.floor(Math.random() * pool.length)];
    this.launchFile("legend", 1, legend.id);
    this.legendsUsed.add(legend.id);
    this.legendCooldown = LEGEND_COOLDOWN;
  }

  /**
   * DEV-only preview hook: launch a legend right now, bypassing the cadence /
   * once-per-run gates, so the effects can be inspected on demand. Picks a
   * random legend of the given effect (or any). Wired to keys 1–5 in GameScreen
   * behind `import.meta.env.DEV`; never reachable in a production build.
   */
  forceSpawnLegend(effect?: LegendEffect): void {
    const list = effect ? LEGENDS.filter((l) => l.effect === effect) : LEGENDS;
    const legend = list[Math.floor(Math.random() * list.length)];
    if (legend) this.launchFile("legend", 1, legend.id);
  }

  private spawnOne(allowHeart: boolean): FileKind {
    const kind = pickKind(this.progress(), this.mode, allowHeart);
    this.launchFile(kind);
    return kind;
  }

  /**
   * Launch one file of a given kind on the canonical diagonal arc. `fastX`
   * multiplies the lateral speed — the lesson uses it so a file can't be caught
   * without slowing time (phase II). Shared by the auto-spawner and the lesson.
   */
  private launchFile(kind: FileKind, fastX = 1, legendId?: string): void {
    const w = this.width;
    const h = this.height;
    const isLegend = kind === "legend";
    const radius = Math.min(w, h) * 0.06 * (isLegend ? LEGEND_RADIUS_SCALE : 1);
    const fromX = w * (0.1 + Math.random() * 0.8);
    const spawnY = h + radius;

    // Pick a random apex height inside the progress-dependent band, then
    // solve for the launch speed that reaches it: at the top vy = 0, so
    // rise = vy^2 / (2g) -> vy = -sqrt(2 g rise). Independent of the
    // time-scale, since scaling time preserves apex height. Legends override
    // this with a consistently high, readable arc — the reward should hang in
    // clear air, not skim the floor.
    const p = this.progress();
    const minApex = lerp(APEX_MIN[0], APEX_MIN[1], p);
    const maxApex = lerp(APEX_MAX[0], APEX_MAX[1], p);
    const apexFrac = isLegend
      ? 0.72 + Math.random() * 0.2
      : minApex + Math.random() * (maxApex - minApex);
    const rise = spawnY - h * (1 - apexFrac);
    const vy = -Math.sqrt(2 * GRAVITY * rise);

    // Diagonal "edge -> opposite edge" arc, as in the canonical game: aim at a
    // target on the opposite half. Airtime back to launch height is 2|vy|/g;
    // it's the same in trajectory-time at any speed, so the target is hit
    // regardless of the difficulty time-scale.
    const airtime = (2 * Math.abs(vy)) / GRAVITY;
    const targetX =
      fromX < w / 2
        ? w * (0.55 + Math.random() * 0.4) // launched left -> land right
        : w * (0.05 + Math.random() * 0.4); // launched right -> land left
    const vx = ((targetX - fromX) / airtime) * fastX;

    this.files.push({
      id: this.nextId++,
      pos: { x: fromX, y: spawnY },
      vel: { x: vx, y: vy },
      radius,
      rotation: 0,
      // Legends spin gently so the artifact stays readable in the air.
      spin: (Math.random() - 0.5) * (isLegend ? 1.2 : 4),
      kind,
      sliced: false,
      ...(legendId ? { legendId } : {}),
    });
  }

  // --- Guided lesson (see lesson.ts) ------------------------------------------

  /**
   * Begin the First Lesson. The normal run loop runs, but in `training` the
   * engine neither auto-spawns (§spawn) nor ends (§loseLife), difficulty is
   * frozen (§progress) and focus is pinned full (§updateBulletTime) so slowing
   * time and the super strike are always available. The lesson controller
   * places files with `spawnTraining` and reads the same slice/bulletTime/punch
   * events the achievements sink gets. Call `start()` afterwards for the real run.
   */
  startTraining(): void {
    this.start("classic");
    this.training = true;
    this.files = []; // no auto-spawned file lingers into phase I
  }

  /** Lesson-only: launch `count` files of one kind. `fast` makes them cross too
   *  quickly to cut without slowing time. */
  spawnTraining(kind: FileKind, count: number, fast = false): void {
    for (let i = 0; i < count; i++) this.launchFile(kind, fast ? 2.4 : 1);
  }

  /** Lesson-only: clear every live file (between phases / on finish). */
  clearFiles(): void {
    this.files = [];
  }

  /** Number of live (unsliced) files on screen — the lesson uses it to tell a
   *  cleared wave from a half-cut one. */
  liveFileCount(): number {
    return this.files.length;
  }

  private step(dt: number): void {
    const h = this.height;
    // Slow-motion at the start, ramping to full speed over the speed window.
    // Scaling the timestep uniformly keeps trajectories identical — only the
    // playback rate changes.
    const edt =
      dt *
      lerp(
        SPEED_START,
        SPEED_END,
        smoothstep(inWindow(this.progress(), SPEED_WINDOW)),
      );
    for (const f of this.files) {
      f.vel.y += GRAVITY * edt;
      f.pos.x += f.vel.x * edt;
      f.pos.y += f.vel.y * edt;
      f.rotation += f.spin * edt;
    }

    // A live file that falls back off the bottom costs a life (hazards don't).
    const survivors: FileObject[] = [];
    for (const f of this.files) {
      const offBottom = f.pos.y - f.radius > h;
      // In the lesson a file that leaves ANY edge is simply gone (no life cost
      // — see loseLife) so `liveFileCount` tracks what's actually in view and
      // the lesson can re-arm a phase whose file drifted off (Lesson.tick).
      if (this.training) {
        const offScreen =
          offBottom ||
          f.pos.y + f.radius < 0 ||
          f.pos.x + f.radius < 0 ||
          f.pos.x - f.radius > this.width;
        if (!offScreen) survivors.push(f);
        continue;
      }
      if (offBottom) {
        // Missing a legend (a bonus — and the Joker you'd WANT to miss) never
        // costs a life; nor does a hazard falling away.
        if (!f.sliced && !KINDS[f.kind].hazard && f.kind !== "legend") {
          // Anchor the loss effect where the file escaped, kept on screen.
          this.loseLife({ x: f.pos.x, y: h - 60 });
        }
        continue;
      }
      survivors.push(f);
    }
    this.files = survivors;
  }

  // --- Collision & scoring ---------------------------------------------------

  private collide(): void {
    // Each blade cuts independently this frame; slices from either share the
    // combo/score (co-op). A file already removed by one blade won't be seen by
    // the next, since we replace this.files as soon as a blade lands a hit.
    const bladeR = this.bladeRadius();
    for (let i = 0; i < this.blades.length; i++) {
      if (!this.running || this.dying > 0) return; // a bomb may have ended the run mid-loop
      const blade = this.blades[i];
      // Consume the bridge flag every frame so it can't leak onto a later cut.
      const pad = blade.bridged ? BRIDGE_PAD : 1;
      blade.bridged = false;
      // A fist doesn't cut — winding up a punch must not slice a bomb.
      if (this.lastPoints[i]?.fist) continue;
      const cut = this.activeCut(blade);
      if (!cut) continue;
      // Collide on the precise last segment, but split along the swing direction.
      const cutAngle = this.cutAngle(blade);
      // Normalized swipe power: fast swings make cuts look/sound more violent.
      const power = Math.min(
        POWER_MAX,
        Math.max(POWER_MIN, cut.speed / POWER_SPEED),
      );
      // Was the cutting hand right at the frame edge? (fuels "Edge Case").
      const pt = this.lastPoints[i];
      const atEdge =
        !!pt && (pt.x < 0.03 || pt.x > 0.97 || pt.y < 0.03 || pt.y > 0.97);

      let hit = false;
      const survivors: FileObject[] = [];
      for (const f of this.files) {
        if (
          !f.sliced &&
          segmentHitsCircle(cut, f.pos.x, f.pos.y, f.radius * pad + bladeR)
        ) {
          hit = true;
          f.sliced = true;
          // Legends detonate their own per-effect explosion + payout — never a
          // generic slice, never halves, never a life change.
          if (f.kind === "legend") {
            this.sliceLegend(f, power, false);
            continue;
          }
          const def = KINDS[f.kind];
          this.effects.push(
            createSliceEffect(f, cutAngle, power, this.cutPathThrough(blade, f)),
          );

          if (def.hazard) {
            // A bomb costs a life (and kills the current swipe's combo);
            // only the LAST life ends the run — with the full cinematic
            // DEATH_LINGER so the explosion plays out before the killcam.
            this.pops.push(makePop(f.pos, "BOOM", "#ff5252"));
            this.sounds?.bomb();
            this.comboCount = 0;
            this.comboTimer = 0;
            this.comboViaPunch = false;
            this.loseLife(f.pos, DEATH_LINGER, "bomb");
          } else {
            this.sounds?.slice(power);
            this.hitStop = HIT_STOP_TIME;
            this.addScore(def.score);
            this.pops.push(makePop(f.pos, `+${def.score}`, POP_SCORE));
            this.events?.emit({
              type: "slice",
              kind: f.kind,
              viaPunch: false,
              atEdge,
              lives: this.state.lives,
              scoreTotal: this.state.score,
            });
            if (def.grantsLife) this.gainLife(f.pos);
            this.comboCount += 1;
            this.comboTimer = COMBO_WINDOW;
            this.state.filesSliced += 1;
            this.state.bestCombo = Math.max(this.state.bestCombo, this.comboCount);
          }
          // The sliced file leaves play; the slice effect now represents it.
          continue;
        }
        survivors.push(f);
      }
      if (hit) this.files = survivors;
      this.resliceHalves(cut);
    }
  }

  /**
   * Carving the debris: a flying half hit by a live cut bursts into paper
   * confetti. No score — it's pure feel — so it can't be farmed, but the
   * pieces stay "alive" under the blade instead of being untouchable ghosts.
   */
  private resliceHalves(cut: Segment): void {
    const bladeR = this.bladeRadius();
    const shreds: EffectInstance[] = [];
    for (const fx of this.effects) {
      if (!fx.halves.length || fx.age < RESLICE_MIN_AGE) continue;
      const rest = fx.halves.filter((h) => {
        if (
          !segmentHitsCircle(
            cut,
            h.pos.x,
            h.pos.y,
            fx.radius * RESLICE_RADIUS + bladeR,
          )
        ) {
          return true;
        }
        shreds.push(createHalfShredEffect(h.pos, fx.kind, fx.radius * 0.6));
        return false;
      });
      fx.halves = rest;
    }
    this.effects.push(...shreds);
  }

  /** Close the current swipe once it goes quiet; award the combo bonus. */
  private updateCombo(dt: number): void {
    if (this.comboTimer <= 0) return;
    this.comboTimer -= dt;
    if (this.comboTimer > 0) return;

    if (this.comboCount >= COMBO_MIN) {
      // Bonus equals the number of files sliced in the swipe.
      this.addScore(this.comboCount);
      const at = { x: this.width / 2, y: this.height * 0.3 };
      this.effects.push(createComboBurst(at, this.comboCount));
      this.pops.push({
        pos: at,
        text: `Combo ×${this.comboCount}  +${this.comboCount}`,
        color: POP_BIG,
        age: 0,
        ttl: 1.1,
        big: true,
      });
      this.events?.emit({
        type: "combo",
        count: this.comboCount,
        viaPunch: this.comboViaPunch,
        scoreTotal: this.state.score,
      });
    }
    this.comboCount = 0;
    this.comboViaPunch = false;
  }

  /**
   * Detonate a caught legendary artifact (game/legends.ts): its per-effect
   * explosion plus the payout. No halves, no life change — a legend explodes,
   * it is never cut, and neither catching nor missing one touches lives. A
   * positive catch feeds the combo + files-sliced stats and sounds a fanfare;
   * the Joker's −10 just stings. Shared by the blade (collide) and the smash
   * (executePunch), which passes `viaPunch`.
   */
  private sliceLegend(f: FileObject, power: number, viaPunch: boolean): void {
    const legend = f.legendId ? getLegend(f.legendId) : undefined;
    const effect = legend?.effect ?? "confetti";
    const score = legend?.score ?? 10;
    this.effects.push(createLegendEffect(f, effect, power));
    this.hitStop = HIT_STOP_TIME;
    this.addScore(score);
    if (score >= 0) {
      this.sounds?.lifeUp?.(); // a bright fanfare for a legendary catch
      this.pops.push(makePop(f.pos, `★ +${score}`, POP_LEGEND, true));
      this.comboCount += 1;
      this.comboTimer = COMBO_WINDOW;
      this.state.filesSliced += 1;
      this.state.bestCombo = Math.max(this.state.bestCombo, this.comboCount);
    } else {
      this.sounds?.hurt?.(); // the Joker's trick lands
      this.pops.push(makePop(f.pos, `${score}`, POP_JOKER, true));
    }
    this.events?.emit({
      type: "legend",
      id: legend?.id ?? f.legendId ?? "unknown",
      effect,
      score,
      viaPunch,
      scoreTotal: this.state.score,
    });
  }

  /** Add points and grant a bonus life on each EXTRA_LIFE_EVERY threshold. */
  private addScore(points: number): void {
    // Floored at zero so the Joker's −10 can't drive a negative total.
    this.state.score = Math.max(0, this.state.score + points);
    // Kids mode has no lives, so no bonus-life milestones.
    while (this.mode !== "kids" && this.state.score >= this.nextExtraLife) {
      this.nextExtraLife += EXTRA_LIFE_EVERY;
      this.gainLife({ x: this.width / 2, y: this.height * 0.42 }, "milestone");
    }
    this.emit();
  }

  /** +1 life (capped at MAX_LIVES) with a rising heart shower. */
  private gainLife(origin: Vec2, source: "heart" | "milestone" = "heart"): void {
    if (this.mode === "kids") return; // no lives to gain in endless mode
    if (this.state.lives >= MAX_LIVES) return; // full — just the points then
    this.state.lives += 1;
    this.emit();
    this.sounds?.lifeUp?.();
    this.effects.push(createLifeGainEffect(origin));
    this.pops.push(makePop(origin, "+1 ♥", "#7CFC00"));
    this.events?.emit({ type: "lifeGained", lives: this.state.lives, source });
  }

  /**
   * −1 life with a red screen flash and a sinking broken-heart burst. On the
   * last life the run ends after `linger` seconds of slow motion: the full
   * cinematic beat for a bomb (its explosion is on screen), a shorter one
   * for a missed file.
   */
  private loseLife(
    origin?: Vec2,
    linger = MISS_LINGER,
    cause: "bomb" | "miss" = "miss",
  ): void {
    if (this.training) return; // the lesson never costs a life
    if (this.mode === "kids") return; // endless: missing a file is harmless
    if (this.dying > 0) return; // the run is already ending
    this.state.lives = Math.max(0, this.state.lives - 1);
    this.emit();
    this.hurt = HURT_TIME;
    this.sounds?.hurt?.();
    const at = origin ?? { x: this.width / 2, y: this.height * 0.6 };
    this.effects.push(createLifeLossEffect(at));
    this.pops.push(makePop(at, "-1 ♥", "#ff5252"));
    this.events?.emit({ type: "lifeLost", cause, lives: this.state.lives });
    if (this.state.lives === 0) this.dying = linger;
  }

  private gameOver(): void {
    this.dying = 0;
    this.state.lives = 0;
    this.state.phase = "gameover";
    this.emit();
    this.events?.emit({
      type: "runEnd",
      mode: this.mode,
      score: this.state.score,
      level: this.state.level,
      twoSwords: this.blades.length >= 2,
    });
    // Hand the loop over to the killcam: recorded scenes loop in slow motion
    // behind the game-over overlay. `stop()` / `start()` end it as usual.
    this.replaying = !this.replay.empty;
    this.replayClock = 0;
    if (!this.replaying) {
      this.running = false;
      cancelAnimationFrame(this.rafId);
    }
  }

  // --- Killcam replay ----------------------------------------------------------

  /** Feed recorded scenes back to the renderer at REPLAY_SPEED, looping. */
  private playReplay(dt: number): void {
    this.replayClock += dt * REPLAY_SPEED;
    if (this.replayClock > this.replay.duration + REPLAY_HOLD) {
      this.replayClock = 0;
    }
    const scene = this.replay.at(this.replayClock);
    if (scene) this.renderer.render({ ...scene, replay: true, slowmo: 0 });
  }

  // --- Rendering -------------------------------------------------------------

  private render(dt: number): void {
    const scene = {
      width: this.width,
      height: this.height,
      files: this.files,
      effects: this.effects,
      pops: this.pops,
      trails: this.blades.map((b) => ({
        points: b.trail,
        color: b.color,
        tip: b.pos ? { x: b.pos.x, y: b.pos.y } : null,
        tipRadius: this.bladeRadius(),
      })),
      // Visual slow-mo intensity; the death linger dips below BULLET_SCALE and
      // clamps to a full grade.
      slowmo: Math.min(1, Math.max(0, (1 - this.timeScale) / (1 - BULLET_SCALE))),
      replay: false,
      hurt: this.hurt / HURT_TIME,
    };
    this.renderer.render(scene);
    this.replay.push(scene, dt); // killcam footage
  }
}

/** Distance from a circle center to a segment, compared against the radius.
 *  Exported for the menu scene (MenuDirector), which reuses the exact same
 *  blade-vs-circle test for its ambient files. */
export function segmentHitsCircle(
  s: Segment,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((cx - s.ax) * dx + (cy - s.ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = s.ax + t * dx;
  const py = s.ay + t * dy;
  return Math.hypot(cx - px, cy - py) <= r;
}
