import type {
  BladeTrail,
  EffectInstance,
  FileObject,
  ScorePop,
  Vec2,
} from "../game/types";

/**
 * Per-frame menu-scene parameters. Present ONLY on scenes produced by the
 * MenuDirector — game scenes never carry it, so the killcam ReplayBuffer and
 * every in-game path are untouched. Plain data, like everything in Scene: the
 * renderer derives the parallax backdrop, god rays, and transition treatments
 * from it with no state of its own.
 */
export interface MenuFrame {
  /** Smoothed pointer offset driving the parallax, -1..1 each axis. */
  parallax: Vec2;
  /** Seconds since the menu came up — the Ken Burns + god-ray clock. */
  drift: number;
  /** God-ray light-shaft intensity 0..1 (0 disables the filter pass). */
  godray: number;
  /** Fullscreen darkening 0..1 for the intro/outro fades. */
  dim: number;
  /** The menu→game zoom-blur burst; set only during the outro. */
  zoomBlur?: { strength: number; center: Vec2 };
}

/**
 * The menu's layered parallax backdrop. Layers are cover-scaled and sorted by
 * `depth` (0 = farthest sky … 1 = nearest foreground); deeper layers get more
 * parallax shift, overscan, and Ken Burns zoom.
 */
export interface MenuBackdropSpec {
  layers: Array<{ url: string; depth: number; alpha?: number }>;
}

/**
 * Everything the game wants drawn in a frame, in canvas-pixel coordinates. The
 * game hands this snapshot over; how it becomes pixels is the renderer's
 * business. This is the one contract between the simulation and the graphics
 * backend — the game never touches Pixi (or any engine) directly.
 */
export interface Scene {
  width: number;
  height: number;
  files: FileObject[];
  effects: EffectInstance[];
  pops: ScorePop[];
  /** One ribbon per blade (one normally, two in the "two swords" mode). */
  trails: BladeTrail[];
  /**
   * Bullet-time intensity 0..1 (0 = normal speed). Drives the renderer's
   * colour grade — the world desaturates as time slows; the blade stays vivid.
   */
  slowmo: number;
  /** True while the killcam replay plays; adds the cinematic treatment. */
  replay: boolean;
  /**
   * "Just lost a life" flash intensity 1→0; the renderer washes the screen
   * red and lets it fade. Recorded scenes replay it in the killcam.
   */
  hurt: number;
  /**
   * Menu-scene frame parameters (parallax, god rays, transition dim/zoom).
   * Absent on game scenes — its presence is what switches the renderer's
   * menu backdrop on.
   */
  menu?: MenuFrame;
}

/**
 * A graphics backend. The current implementation is `PixiRenderer` (WebGL/WebGPU
 * via PixiJS); the seam keeps a Canvas2D or future backend a drop-in swap.
 */
export interface Renderer {
  /** Async one-time setup (create GPU context, bake textures). */
  init(): Promise<void>;
  /** Resize the drawing surface to CSS pixels (DPR handled internally). */
  resize(width: number, height: number): void;
  /** Draw one frame. */
  render(scene: Scene): void;
  /** Release GPU resources. */
  destroy(): void;
  /**
   * Optional: a persistent backdrop artwork drawn under all game layers,
   * cover-scaled to the screen, or null for a transparent canvas (hand mode —
   * the DOM camera preview shows through). Living inside the world container
   * it rides every screen-space effect — shake, shockwave ripple, slow-mo
   * grade, killcam.
   */
  setBackground?(url: string | null): void;
  /**
   * Optional: the menu's layered parallax backdrop, or null to unload it.
   * Independent of `setBackground` (the in-game backdrop): the menu layers
   * only draw while the scene carries a `MenuFrame`, so the two never fight.
   */
  setMenuBackdrop?(spec: MenuBackdropSpec | null): void;
}
