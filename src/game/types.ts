export interface Vec2 {
  x: number;
  y: number;
}

/** A falling object the player slices. For now: a PDF (and other) file icon. */
export interface FileObject {
  id: number;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  rotation: number;
  spin: number;
  kind: FileKind;
  sliced: boolean;
  /**
   * For `kind: "legend"` only — which legendary artifact this instance is (its
   * `LegendDef.id`). The renderer keys the artifact texture + aura off it and the
   * game core reads its score/effect from the legend registry. Absent for files.
   */
  legendId?: string;
}

/**
 * The "fruits" of PDF Ninja are file icons. `pdf` is the core target; other
 * kinds vary scoring/visuals or act as the "bomb" you must avoid slicing.
 * Behaviour for each kind is declared data-driven in `kinds.ts`. `zip` and
 * `photo` are image-backed kinds (SVG / PNG assets in `public/kinds/`).
 */
export type FileKind =
  | "pdf"
  | "doc"
  | "img"
  | "zip"
  | "photo"
  | "heart"
  | "bomb"
  | "legend"; // rare legendary artifact — see game/legends.ts

export interface BladePoint extends Vec2 {
  /** performance.now() timestamp, used to age out the trail and gauge speed. */
  t: number;
}

/**
 * One blade's ribbon for a frame: its trail points (oldest first) and the CSS
 * color the renderer strokes it in. Single-blade play has one of these; the
 * "two swords" mode has two, drawn in distinct colors so each player can tell
 * their blade apart.
 */
export interface BladeTrail {
  points: BladePoint[];
  color: string;
  /** The live inertial tip, or null while this blade's pointer is absent. */
  tip: Vec2 | null;
  /**
   * The blade's cutting radius around the tip (px). The renderer draws it as
   * an outlined circle and the game pads every collision test by it, so the
   * ring the player sees IS the area that cuts.
   */
  tipRadius: number;
}

/**
 * Shape a particle is drawn as; the renderer maps this to a baked texture.
 *  - `spark` soft round glow  - `heart` bonus heart
 *  - `paper` tumbling paper shred (file-shredder confetti)
 *  - `pixel` square block (digital/image glitch burst)
 *  - `ring`  expanding shockwave outline (pair with `grow`)
 *  - `star`  four-point sparkle / twinkle
 *  - `ink`   solid ink droplet with satellite specks (document splatter)
 *  - `slash` long soft streak flashed along the cut line (rotate to the cut)
 */
export type ParticleShape =
  | "spark"
  | "heart"
  | "paper"
  | "pixel"
  | "ring"
  | "star"
  | "ink"
  | "slash";

export interface Particle {
  pos: Vec2;
  vel: Vec2;
  radius: number;
  color: string;
  shape: ParticleShape;
  rotation: number;
  spin: number;
  /** Drag applied to velocity each second (0 = none). Lets sparks ease out. */
  drag: number;
  /** Radius growth in px/s (0 = constant). Drives expanding shockwave rings. */
  grow: number;
  /** Multiplier on the shared gravity (1 = normal, 0 = floats — e.g. rings). */
  gravity: number;
  /**
   * Per-particle blend override: `true` draws it additively (glow), `false`
   * normally. When undefined the renderer falls back to the effect's `glow`
   * flag. Lets one effect mix glowing fire with dark, normal-blend smoke.
   */
  glow?: boolean;
  /** Seconds lived / lifetime; the renderer fades by this. */
  age: number;
  ttl: number;
}

/** One of the two pieces a sliced file splits into. */
export interface FileHalf {
  pos: Vec2;
  vel: Vec2;
  rotation: number;
  spin: number;
  /** Cut direction in the half's local frame; the body is clipped along it. */
  cutAngle: number;
  /** Which side of the cut line this half keeps. */
  side: "left" | "right";
  /**
   * The blade's actual path through the file, in the half's local frame (px,
   * ordered along the swing; both halves share the array and never mutate it).
   * When present the renderer clips along this polyline — the cut edge follows
   * the real swipe, curves and all. Absent → straight cut along `cutAngle`
   * (punch blasts, single-frame fly-throughs).
   */
  cutPath?: Vec2[];
}

/**
 * A transient slice burst: optional flying halves + a particle splatter,
 * fading over its ttl. `glow` asks the renderer to draw it additively (for
 * fireworks/explosions). Purely cosmetic — never affects scoring/lives.
 */
export interface EffectInstance {
  kind: FileKind;
  radius: number;
  /** Where the slice happened; anchors screen-space effects (shockwave, shake). */
  origin: Vec2;
  halves: FileHalf[];
  particles: Particle[];
  glow: boolean;
  /**
   * Asks the renderer to warp the whole scene with a shockwave rippling out of
   * `origin` (plus a screen shake) for the effect's early life. Set by the bomb
   * explosion. Still purely cosmetic — descriptor only, engine-agnostic.
   */
  shockwave?: boolean;
  /**
   * Ink palette the flying halves "bleed" while they tumble: `advanceEffects`
   * keeps dripping droplet particles from each half for the effect's early
   * life. Documents literally bleed ink when cut.
   */
  bleed?: string[];
  age: number;
  ttl: number;
}

/** Floating "+1" (or "BOOM"/"Combo") that drifts up and fades after a slice. */
export interface ScorePop {
  pos: Vec2;
  text: string;
  color: string;
  age: number;
  ttl: number;
  /** Big beats (combo bonus, smash) render larger — the design's `.float--big`. */
  big?: boolean;
}

export type GamePhase = "menu" | "playing" | "gameover";

/**
 * "classic": Fruit Ninja rules — lives, bombs, game over.
 * "kids": relaxed endless mode — no lives, no bombs, never ends.
 */
export type GameMode = "classic" | "kids";

export interface GameState {
  phase: GamePhase;
  mode: GameMode;
  score: number;
  lives: number;
  /** Difficulty tier shown in the HUD; rises as the run progresses. */
  level: number;
  /**
   * Bullet-time fuel, 0..1: drains while the world is slowed (open palm /
   * Space) and recharges at normal speed. Quantized before emission so the
   * HUD meter doesn't re-render React on every frame.
   */
  focus: number;
  /** Files sliced this run — a headline stat on the results card. */
  filesSliced: number;
  /** Highest combo reached this run — a headline stat on the results card. */
  bestCombo: number;
}
