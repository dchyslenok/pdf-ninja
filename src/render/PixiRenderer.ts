import {
  Application,
  Assets,
  ColorMatrixFilter,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
  type Filter,
} from "pixi.js";
import {
  AdvancedBloomFilter,
  GodrayFilter,
  ShockwaveFilter,
  ZoomBlurFilter,
} from "pixi-filters";
import { KINDS } from "../game/kinds";
import { LEGENDS, getLegend, type LegendEffect } from "../game/legends";
import type { FileKind, FileObject, ParticleShape, Vec2 } from "../game/types";
import type { MenuBackdropSpec, Renderer, Scene } from "./Renderer";

/**
 * PixiJS (WebGL) renderer. The game hands over a `Scene` of plain data each
 * frame; this class maps it onto a pooled Pixi scene graph and draws it with a
 * bloom glow on the blade and the "energetic" effects.
 *
 * Design notes:
 *  - Textures for each kind / particle are baked once at a canonical radius
 *    (`BAKE_R`); every sprite is then scaled by `radius / BAKE_R`, so on-screen
 *    size always matches the game's logical radii.
 *  - Display objects are pooled per layer and re-assigned every frame (the game
 *    is immediate-mode), which avoids per-frame allocation / GC churn.
 *  - DPR sharpness is handled by Pixi's `resolution` + `autoDensity`.
 */

// ───────────────────────────────────────────────────────────────────────────
// Visual configuration — tune the renderer's look here. Everything below is
// expressed in named constants; the drawing/baking code reads from these.
// ───────────────────────────────────────────────────────────────────────────

/** Canonical radius every texture is baked at; sprites scale by `radius / BAKE_R`. */
const BAKE_R = 64;

/** Half-plane size used to clip a slice half along its cut line. */
const MASK_BIG = 4000;

/** Shared font for baked file labels and the killcam badge. */
const FONT_FAMILY = "system-ui, sans-serif";

/** Display font for score pops — the ninja brush face used across the design. */
const DISPLAY_FONT = "'Shojumaru', 'Trebuchet MS', fantasy";

const COLORS = {
  paper: "#f4f6fb",
  ink: "#ffffff",
  bombBody: "#1a1a1a",
  bombGlyph: "#e23b3b",
} as const;

/** PixiJS Application options that aren't derived from the canvas/DPR at runtime. */
const APP = {
  fallbackWidth: 800,
  fallbackHeight: 600,
  antialias: true,
} as const;

/** Bloom applied to the glow layer (blade + fireworks/explosions). */
const BLOOM = {
  threshold: 0.25,
  bloomScale: 1.3,
  brightness: 1.1,
  blur: 6,
  quality: 4,
} as const;

/**
 * Game-field backdrop (the night-village artwork). It lives at the bottom of
 * `world`, so every screen-space effect — shake, shockwave ripple, bullet-time
 * desaturation, the killcam grade — treats it as part of the scene. The tint
 * multiplies it darker/cooler so white file icons stay readable on the bright
 * moon/lantern areas; overscan keeps screen shake from revealing the edges.
 */
const BG = {
  tint: 0xb4b8c8,
  overscan: 1.03,
} as const;

/**
 * The menu's living backdrop. Layers are indexed by depth tier (0 = sky …
 * 2 = foreground): nearer layers shift more with the pointer (`parallaxPx`),
 * need more overscan so the shift never reveals an edge, and push in slightly
 * harder on the Ken Burns cycle. The god rays filter the whole layer stack;
 * they hand their fullscreen pass over to the zoom blur during the outro so
 * the filter budget stays at bloom + one (see `applyScreenEffects`).
 */
const MENU = {
  parallaxPx: [8, 22, 44],
  overscan: [1.04, 1.08, 1.12],
  kenBurns: { zoom: 0.045, periodS: 26 },
  godray: {
    angle: 28,
    gain: 0.5,
    lacunarity: 2.4,
    alphaMax: 0.35,
    timeScale: 0.08,
  },
  tint: 0xc2c6d6, // slightly darker/cooler so DOM title/buttons stay readable
  dimColor: 0x05070f,
} as const;

/** The menu→game zoom-blur burst (outro). Inner radius keeps the center sharp. */
const ZOOM_BLUR = { innerRadius: 90 } as const;

/** The blade ribbon. Width/alpha ramp from tail (t=0) to fresh tip (t=1); the
 *  color comes per-ribbon from the scene (ember solo, distinct in two-swords).
 *  A white-hot core is over-struck on top (`coreWidth` of the outer width),
 *  reproducing the design katana's red-glow-around-a-bright-core look. */
const BLADE = {
  widthBase: 2,
  widthGain: 9,
  alphaBase: 0.4,
  alphaGain: 0.6,
  coreColor: 0xffece2, // warm white-hot, like the design trail's core
  coreWidth: 0.4, // core stroke width as a fraction of the outer ribbon
  coreAlphaGain: 0.5, // core alpha ramps 0→this toward the fresh tip
} as const;

/**
 * The pointer reticle at the blade tip, showing the EXACT cutting radius
 * (`BladeTrail.tipRadius`, the value the game pads collisions by). Ported from
 * the design's katana marker (`art-tmp/js/trail.js`): a soft round radial-glow
 * dot (its own baked gradient — crisp and circular, unlike the square-clipped
 * bloom halo), a bright white-hot core, and a gently pulsing ring of two thin
 * strokes. It lives on its OWN unfiltered layer above the bloomed trail, so the
 * ring stays sharp and the glow never picks up bloom's blocky square edge.
 * Visible even while hovering — it doubles as an aiming reticle.
 */
const POINTER = {
  /** Ring breath: radius ×= 1 + amp·sin(t/periodMs). */
  pulseAmp: 0.06,
  pulsePeriodMs: 260,
  /** Soft radial glow: diameter = tipRadius × glowScale, additive. */
  glowScale: 2.8,
  glowAlpha: 0.85,
  /** Ring: a hot inner stroke wrapped by a wider, fainter warm halo stroke. */
  ringInner: 2,
  ringInnerAlpha: 0.85,
  ringOuter: 4.5,
  ringOuterColor: 0xffb496, // warm light, like the design's outer ring
  ringOuterAlpha: 0.28,
  /** Bright white-hot core dot pinning the precise tip. */
  coreRadius: 3.5,
  coreAlpha: 1,
} as const;

/** Score-pop text. `bigScale` enlarges combo/smash pops (the design's `.float--big`). */
const POP = {
  fontSize: 28,
  bigScale: 1.6,
  shadowAlpha: 0.5,
  shadowBlur: 4,
} as const;

/** Procedural file-icon geometry, as fractions of BAKE_R / the icon's own size. */
const SHEET = {
  widthRatio: 1.5, // icon width  = BAKE_R * widthRatio
  heightRatio: 2, // icon height = BAKE_R * heightRatio
  foldRatio: 0.5, // folded corner = BAKE_R * foldRatio
  foldAlpha: 0.12, // darkening of the folded triangle
  badgeRatio: 0.28, // badge height = iconHeight * badgeRatio
  labelRatio: 0.6, // label font   = badgeHeight * labelRatio
} as const;

/** Bomb disc + warning glyph. Offsets/radii are fractions of BAKE_R. */
const BOMB = {
  glyph: "⚠",
  highlightAlpha: 0.18,
  highlightOffset: 0.3,
  highlightRadius: 0.22,
} as const;

/** Soft round spark particle: stacked translucent discs (bloom adds the glow). */
const SPARK = {
  layers: 3,
  shrink: 0.28, // each layer's radius is (1 - i*shrink) * BAKE_R
  alpha: 0.45,
} as const;

/** Paper-shred strip particle (file-shredder confetti), as fractions of BAKE_R. */
const PAPER_P = {
  widthRatio: 1.3,
  heightRatio: 1.8,
  cornerRatio: 0.18,
  foldRatio: 0.5,
  foldAlpha: 0.14,
} as const;

/** Square pixel block (image glitch burst). */
const PIXEL_P = { sizeRatio: 1.3, cornerRatio: 0.1 } as const;

/** Hollow shockwave ring outline (bomb explosion). */
const RING_P = { radiusRatio: 0.9, widthRatio: 0.14 } as const;

/** Four-point sparkle; `innerRatio` is the concave waist as a fraction of BAKE_R. */
const STAR_P = { innerRatio: 0.16 } as const;

/**
 * Slash streak: a long soft bar flashed along the cut line. Baked at 2×BAKE_R
 * length so a particle radius of R draws a streak 2R long; layered thinner
 * bars fake a hot core with soft edges (bloom does the rest).
 */
const SLASH_P = {
  lengthRatio: 2,
  thicknessRatio: 0.17,
  layers: 3,
  shrink: 0.26, // each layer is this much thinner
  alpha: 0.5,
} as const;

/** Spawn "pop": halves briefly overshoot their size right after the cut. */
const HALF_POP = { scale: 0.18, duration: 0.14 } as const;

/**
 * Curved-cut treatment. `extRadii` extends the blade path beyond the file (in
 * file radii) so the mask polygon fully crosses the texture. The hot edge is a
 * smoldering two-layer stroke along the cut: a soft under-glow in the kind's
 * ink colour, and a core that COOLS from white into that colour as it fades —
 * like a fresh cut losing heat.
 */
const CUT = {
  extRadii: 6,
  edgeWidth: 2.5,
  edgeAlpha: 0.9,
  edgeTtl: 0.45,
  underWidth: 5.5,
  underAlpha: 0.45,
  // Edge strokes are clipped to the body's rect (KindVisual.extents) — a line
  // hanging in the air past the artwork's corner reads as a glitch.
} as const;

/** Halves stay fully opaque, then dissolve over the last fraction of ttl. */
const HALF_FADE_TAIL = 0.35;

/** The "lost a life" wash: a red fullscreen flash that fades with scene.hurt. */
const HURT_FLASH = { color: 0xd32f2f, alpha: 0.26, ease: 1.4 } as const;

/** The armed-bomb pulse: a red additive glow breathing under the bloom. */
const BOMB_PULSE = {
  freq: 7, // rad/s
  tint: 0xff4433,
  radiusRatio: 1.2, // glow size vs the bomb's radius
  alphaBase: 0.22,
  alphaGain: 0.2,
} as const;

/** Score pops scale in fast (with a slight overshoot) instead of just fading. */
const POP_IN = { duration: 0.16, from: 0.5, overshoot: 1.12 } as const;

/**
 * Fullscreen shockwave riding any effect flagged `shockwave` (the bomb): the
 * whole scene ripples out of the blast origin. Params are CSS px; the shader
 * works in physical pixels, so everything is scaled by the renderer resolution
 * at draw time. The wave's amplitude fades to zero over `maxAge` of effect age.
 */
const SHOCK = {
  speed: 950, // px/s the ripple travels
  amplitude: 90, // peak pixel displacement at detonation
  wavelength: 200,
  brightness: 1.12,
  maxAge: 0.9, // seconds of effect age the wave (and screen shake) lasts
} as const;

/** Screen shake at detonation (px), decaying quadratically with the wave. */
const SHAKE_AMP = 14;

/** Colour grade for bullet time (world drains of colour) and the killcam. */
const GRADE = {
  slowmoDesat: -0.65, // saturation at full bullet time
  slowmoBright: 1.06, // slight lift so slow-mo reads "ethereal", not "dim"
  replayDesat: -0.5,
  replayContrast: 0.15,
} as const;

/** Killcam treatment: letterbox bars + a blinking badge in the top bar. */
const CINEMA = {
  barRatio: 0.09, // bar height as a fraction of screen height
  badge: "● REPLAY",
  fontSize: 18,
  color: "#ff5252",
  margin: 24,
  blinkMs: 900,
} as const;

/**
 * Ink droplet (document splatter): a solid core blob plus a few satellite
 * specks so the flung ink reads irregular. Offsets/radii are fractions of
 * BAKE_R; per-particle rotation in the renderer varies which way the specks point.
 */
const INK_P = {
  coreRatio: 0.55,
  specks: [
    [0.7, -0.2, 0.18],
    [-0.55, 0.45, 0.14],
    [0.2, 0.72, 0.12],
    [-0.72, -0.5, 0.1],
  ],
} as const;

const midpoint = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/**
 * Clip a polyline to the axis-aligned rect [-hw, hw] × [-hh, hh]
 * (Liang-Barsky per segment). Returns the visible sub-polylines: the input may
 * exit and re-enter the rect, so the result is a list of runs, each drawn with
 * its own moveTo.
 */
function clipPolylineToRect(path: Vec2[], hw: number, hh: number): Vec2[][] {
  const runs: Vec2[][] = [];
  let run: Vec2[] | null = null;

  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    let t0 = 0;
    let t1 = 1;
    // p·t <= q for each of the four rect borders.
    const edges: Array<[number, number]> = [
      [-dx, a.x + hw],
      [dx, hw - a.x],
      [-dy, a.y + hh],
      [dy, hh - a.y],
    ];
    let visible = true;
    for (const [p, q] of edges) {
      if (p === 0) {
        if (q < 0) {
          visible = false;
          break;
        }
        continue;
      }
      const r = q / p;
      if (p < 0) {
        if (r > t1) {
          visible = false;
          break;
        }
        if (r > t0) t0 = r;
      } else {
        if (r < t0) {
          visible = false;
          break;
        }
        if (r < t1) t1 = r;
      }
    }
    if (!visible) {
      run = null;
      continue;
    }
    const p0 = { x: a.x + dx * t0, y: a.y + dy * t0 };
    const p1 = { x: a.x + dx * t1, y: a.y + dy * t1 };
    if (!run || t0 > 0) {
      // Entering the rect (or a fresh gap): start a new visible run.
      run = [p0];
      runs.push(run);
    }
    run.push(p1);
    if (t1 < 1) run = null; // exited the rect: next segment starts a new run
  }
  return runs;
}

/** A grow-on-demand pool of display objects living in one layer. */
class Pool<T extends Container> {
  private items: T[] = [];
  private cursor = 0;
  constructor(
    private readonly layer: Container,
    private readonly make: () => T,
  ) {}

  /** Get the next pooled object for this frame, creating one if needed. */
  next(): T {
    let item = this.items[this.cursor];
    if (!item) {
      item = this.make();
      this.items.push(item);
      this.layer.addChild(item);
    }
    item.visible = true;
    this.cursor++;
    return item;
  }

  /** Hide everything not claimed this frame, then reset for the next one. */
  reset(): void {
    for (let i = this.cursor; i < this.items.length; i++) {
      this.items[i].visible = false;
    }
    this.cursor = 0;
  }
}

interface HalfNode extends Container {
  /** Masked content: the file texture + the hot cut edge. */
  content: Container;
  body: Sprite;
  edge: Graphics;
  clip: Graphics;
}

export class PixiRenderer implements Renderer {
  private app = new Application();
  private kindTex = new Map<FileKind, Texture>();
  /**
   * Per-kind sprite scale correction. Baked textures are drawn at BAKE_R so
   * their factor is 1; image-backed kinds (PNG/SVG assets of arbitrary pixel
   * size) get `2*BAKE_R / max(width, height)` so the asset's larger dimension
   * spans 2×radius on screen, matching the baked kinds' sizing.
   */
  private kindFit = new Map<FileKind, number>();
  private shapeTex = new Map<ParticleShape, Texture>();
  // Legendary avatars are keyed by their `LegendDef.id` (not FileKind): one
  // texture + fit-scale per avatar, with a procedural fallback for a
  // missing/failed image so the mechanic still plays offline.
  private legendTex = new Map<string, Texture>();
  private legendFit = new Map<string, number>();
  private legendFallbackTex!: Texture;

  // All game layers live in `world`, which screen-space effects act on:
  // shockwave warps + colour grades via `world.filters`, screen shake via its
  // position. The `cinema` overlay (killcam letterbox) sits above, unshaken.
  private world = new Container();
  private bgLayer = new Container(); // backdrop art, under everything
  private bgSprite: Sprite | null = null;
  private bgUrl: string | null = null;
  // The menu's parallax backdrop: between the game backdrop and the files, so
  // ambient files/effects/blade fly IN FRONT of the scenery. Only visible
  // while the scene carries a MenuFrame — game scenes hide it automatically.
  private menuLayer = new Container();
  private menuSprites: Array<{ sprite: Sprite; depth: number }> = [];
  private menuSpecKey: string | null = null;
  private godray: GodrayFilter | null = null;
  private zoomBlur: ZoomBlurFilter | null = null;
  private menuDim = new Graphics(); // intro/outro fade, above world
  private viewW: number = APP.fallbackWidth;
  private viewH: number = APP.fallbackHeight;
  private legendBackLayer = new Container(); // legend back-halo, behind files (soft, unbloomed)
  private legendAura = new Graphics(); // legend rays / wave rings (on the bloomed glow layer)
  private filesLayer = new Container();
  private fxLayer = new Container(); // halves + normal particles
  private glowLayer = new Container(); // glow particles + blade (bloomed)
  private popsLayer = new Container();
  private blade = new Graphics();
  private pointerLayer = new Container(); // reticle — above the trail, NOT bloomed
  private pointerGlow = new Container(); // pooled additive glow dots
  private pointerRing = new Graphics(); // crisp pulsing ring + white core
  private glowDotTex!: Texture; // soft round radial gradient for the tip glow
  private hurtFlash = new Graphics(); // above world, below the cinema overlay
  private cinema = new Container();
  private cinemaBars = new Graphics();
  private cinemaBadge!: Text;
  private colorFx = new ColorMatrixFilter();
  private shockPool: ShockwaveFilter[] = [];

  private filePool!: Pool<Sprite>;
  private legendBackPool!: Pool<Sprite>; // additive back-halo dots (unbloomed)
  private halfPool!: Pool<HalfNode>;
  private sparkPool!: Pool<Sprite>; // normal-blend particles (fxLayer)
  private glowPool!: Pool<Sprite>; // additive particles (glowLayer)
  private pointerGlowPool!: Pool<Sprite>; // additive reticle glow (pointerLayer, unfiltered)
  private popPool!: Pool<Text>;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  async init(): Promise<void> {
    await this.app.init({
      canvas: this.canvas,
      width: this.canvas.clientWidth || APP.fallbackWidth,
      height: this.canvas.clientHeight || APP.fallbackHeight,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true, // crisp on HiDPI without manual DPR math
      // Transparent canvas: with no backdrop set, the DOM camera preview
      // shows through (and remains the graceful fallback if the art fails).
      backgroundAlpha: 0,
      antialias: APP.antialias,
      autoStart: false, // the game owns the rAF loop; we render manually
      preference: "webgl",
    });

    this.viewW = this.canvas.clientWidth || APP.fallbackWidth;
    this.viewH = this.canvas.clientHeight || APP.fallbackHeight;

    this.bakeTextures();
    await this.loadImageKinds();
    await this.loadLegends();

    this.world.addChild(
      this.bgLayer,
      this.menuLayer,
      this.legendBackLayer,
      this.filesLayer,
      this.fxLayer,
      this.glowLayer,
      this.popsLayer,
      this.pointerLayer,
    );
    // The blade + the legend rays/wave rings share the bloomed glow layer.
    this.glowLayer.addChild(this.blade, this.legendAura);
    // Reticle layer: glow dots behind the crisp ring/core, above everything and
    // outside bloom so the ring reads sharp (see POINTER).
    this.pointerLayer.addChild(this.pointerGlow, this.pointerRing);

    this.cinemaBadge = new Text({
      text: CINEMA.badge,
      style: {
        fontFamily: FONT_FAMILY,
        fontSize: CINEMA.fontSize,
        fontWeight: "bold",
        fill: CINEMA.color,
        letterSpacing: 2,
      },
    });
    this.cinemaBadge.anchor.set(1, 0.5);
    this.cinema.addChild(this.cinemaBars, this.cinemaBadge);
    this.cinema.visible = false;

    this.app.stage.addChild(this.world, this.menuDim, this.hurtFlash, this.cinema);

    // Bloom only on the glow layer (blade + fireworks/explosions).
    this.glowLayer.filters = [new AdvancedBloomFilter({ ...BLOOM })];

    this.filePool = new Pool(this.filesLayer, () => this.makeSprite());
    this.legendBackPool = new Pool(this.legendBackLayer, () => this.makeSprite("add"));
    this.halfPool = new Pool(this.fxLayer, () => this.makeHalf());
    this.sparkPool = new Pool(this.fxLayer, () => this.makeSprite("normal"));
    this.glowPool = new Pool(this.glowLayer, () => this.makeSprite("add"));
    this.pointerGlowPool = new Pool(this.pointerGlow, () => this.makeSprite("add"));
    this.popPool = new Pool(this.popsLayer, () => this.makeText());
  }

  resize(width: number, height: number): void {
    this.viewW = width;
    this.viewH = height;
    this.app.renderer.resize(width, height);
    this.layoutBackdrop();
  }

  /** Load (or clear) the backdrop artwork. Mode-dependent: mouse runs get the
   *  art, hand runs pass null so the DOM camera preview shows through the
   *  transparent canvas. A failed load also leaves the canvas transparent. */
  async setBackground(url: string | null): Promise<void> {
    this.bgUrl = url;
    this.bgSprite?.destroy();
    this.bgSprite = null;
    if (!url) return;
    try {
      const tex = await Assets.load<Texture>(url);
      // A later call (e.g. switching to hand mode mid-load) supersedes this one.
      if (this.bgUrl !== url) return;
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.tint = BG.tint;
      this.bgSprite = s;
      this.bgLayer.addChild(s);
      this.layoutBackdrop();
    } catch (err) {
      console.warn("PixiRenderer: backdrop failed to load", err);
    }
  }

  /** Load (or unload) the menu's layered parallax backdrop. Layers keep their
   *  textures across menu↔game trips (returning to the menu is instant); the
   *  stack only draws while the scene carries a `MenuFrame`. */
  async setMenuBackdrop(spec: MenuBackdropSpec | null): Promise<void> {
    const key = spec ? JSON.stringify(spec) : null;
    if (key === this.menuSpecKey) return;
    this.menuSpecKey = key;
    for (const { sprite } of this.menuSprites) sprite.destroy();
    this.menuSprites = [];
    if (!spec) return;
    try {
      const layers = [...spec.layers].sort((a, b) => a.depth - b.depth);
      const textures = await Promise.all(
        layers.map((l) => Assets.load<Texture>(l.url)),
      );
      // A later call (or unload) supersedes this one.
      if (this.menuSpecKey !== key) return;
      layers.forEach((l, i) => {
        const s = new Sprite(textures[i]);
        s.anchor.set(0.5);
        s.tint = MENU.tint;
        s.alpha = l.alpha ?? 1;
        this.menuLayer.addChild(s);
        this.menuSprites.push({ sprite: s, depth: l.depth });
      });
      // God rays are created once, with the first backdrop, and live on the
      // menu layer only — game layers never pay for the pass.
      if (!this.godray) {
        this.godray = new GodrayFilter({
          angle: MENU.godray.angle,
          gain: MENU.godray.gain,
          lacunarity: MENU.godray.lacunarity,
          parallel: true,
        });
        this.menuLayer.filters = [this.godray];
      }
    } catch (err) {
      console.warn("PixiRenderer: menu backdrop failed to load", err);
    }
  }

  /** Cover-scale the backdrop to the current view. */
  private layoutBackdrop(): void {
    const s = this.bgSprite;
    if (!s || !s.texture.width || !s.texture.height) return;
    const k =
      Math.max(this.viewW / s.texture.width, this.viewH / s.texture.height) *
      BG.overscan;
    s.scale.set(k);
    s.position.set(this.viewW / 2, this.viewH / 2);
  }

  render(scene: Scene): void {
    this.drawMenu(scene);
    this.drawFiles(scene);
    this.drawEffects(scene);
    this.drawBlade(scene);
    this.drawPointer(scene);
    this.drawPops(scene);
    this.applyScreenEffects(scene);
    this.app.renderer.render(this.app.stage);
  }

  destroy(): void {
    // Tears down the GPU context and all pooled objects.
    this.app.destroy(false, { children: true, texture: true });
  }

  // --- Per-frame drawing -----------------------------------------------------

  /**
   * The menu's living backdrop, driven purely by `scene.menu`: cover-scale ×
   * per-depth overscan × a slow Ken Burns push-in, shifted by the smoothed
   * pointer parallax (nearer layers move more), lit by animated god rays, and
   * darkened by the intro/outro dim. Game scenes carry no MenuFrame, so the
   * whole stack hides itself and costs nothing in play.
   */
  private drawMenu(scene: Scene): void {
    const m = scene.menu;
    this.menuDim.clear();
    const active = !!m && this.menuSprites.length > 0;
    this.menuLayer.visible = active;
    if (!m) {
      if (this.godray) this.godray.enabled = false;
      return;
    }

    for (const { sprite: s, depth } of this.menuSprites) {
      if (!s.texture.width || !s.texture.height) continue;
      const tier = Math.min(2, Math.round(depth * 2));
      const cover = Math.max(
        this.viewW / s.texture.width,
        this.viewH / s.texture.height,
      );
      const kb =
        1 +
        MENU.kenBurns.zoom *
          (0.6 + 0.4 * depth) *
          0.5 *
          (1 - Math.cos((2 * Math.PI * m.drift) / MENU.kenBurns.periodS));
      s.scale.set(cover * MENU.overscan[tier] * kb);
      const shift = MENU.parallaxPx[tier];
      s.position.set(
        this.viewW / 2 - m.parallax.x * shift,
        this.viewH / 2 - m.parallax.y * shift,
      );
    }

    if (this.godray) {
      // The god rays yield their fullscreen pass to the outro's zoom blur so
      // the budget stays at bloom + one.
      this.godray.enabled = active && m.godray > 0.01 && !m.zoomBlur;
      if (this.godray.enabled) {
        this.godray.time = m.drift * MENU.godray.timeScale;
        this.godray.alpha = MENU.godray.alphaMax * m.godray;
      }
    }

    if (m.dim > 0.01) {
      this.menuDim
        .rect(0, 0, scene.width, scene.height)
        .fill({ color: MENU.dimColor, alpha: m.dim });
    }
  }

  private drawFiles(scene: Scene): void {
    const t = performance.now() / 1000;
    this.legendAura.clear(); // rebuilt below for whichever legend is live (if any)
    for (const f of scene.files) {
      const s = this.filePool.next();
      // Legends render their avatar (or the fallback) plus a signature aura.
      if (f.kind === "legend") {
        s.texture = this.legendTexture(f);
        s.position.set(f.pos.x, f.pos.y);
        s.rotation = f.rotation;
        s.scale.set(this.legendScale(f));
        s.alpha = 1;
        this.drawLegendAura(f, t);
        continue;
      }
      s.texture = this.kindTex.get(f.kind)!;
      s.position.set(f.pos.x, f.pos.y);
      s.rotation = f.rotation;
      s.scale.set(this.kindScale(f.kind, f.radius));
      s.alpha = 1;
      // Armed bombs breathe a red glow (additive, bloomed) — readable at a
      // glance and a little menacing. Phase-shifted per id so a batch of
      // bombs doesn't pulse in lockstep.
      if (KINDS[f.kind].hazard) {
        const pulse = 0.5 + 0.5 * Math.sin(t * BOMB_PULSE.freq + f.id * 1.7);
        const g = this.glowPool.next();
        g.texture = this.shapeTex.get("spark")!;
        g.tint = BOMB_PULSE.tint;
        g.position.set(f.pos.x, f.pos.y);
        g.rotation = 0;
        g.scale.set(
          ((f.radius * BOMB_PULSE.radiusRatio) / BAKE_R) * (0.9 + 0.2 * pulse),
        );
        g.alpha = BOMB_PULSE.alphaBase + BOMB_PULSE.alphaGain * pulse;
      }
    }
    this.filePool.reset();
    this.legendBackPool.reset(); // hides the halo when no legend is live
  }

  /**
   * A legend's idle aura, keyed by its effect (game/legends.ts) — the "wow" that
   * telegraphs a rare catch. A soft pulsing back-halo (behind the avatar) is
   * common to all; on top, on the bloomed glow layer: golden rotates a sunburst
   * of light rays; violet ripples concentric wave rings; confetti orbits rainbow
   * twinkles; fireworks crackles flickering sparks; the Joker wobbles an uneasy
   * twin-colour rim. `legendAura` is cleared once per frame in drawFiles; the
   * pooled sprites live on the same pools as the bomb pulse (reset with them).
   */
  private drawLegendAura(f: FileObject, t: number): void {
    const effect: LegendEffect =
      (f.legendId && getLegend(f.legendId)?.effect) || "confetti";
    const cx = f.pos.x;
    const cy = f.pos.y;
    const r = f.radius;
    const g = this.legendAura;
    const TAU = Math.PI * 2;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3 + f.id);

    const C: Record<LegendEffect, { halo: number; accent: number; rim: number }> = {
      golden: { halo: 0xffd76a, accent: 0xffe9a6, rim: 0xffcf4d },
      violet: { halo: 0xc58bff, accent: 0xb466ff, rim: 0xd9a6ff },
      confetti: { halo: 0xff8ad0, accent: 0x3bd6a0, rim: 0xffffff },
      fireworks: { halo: 0xffb066, accent: 0x5aa9ff, rim: 0xfff0c0 },
      joker: { halo: 0x8dff3a, accent: 0xb026ff, rim: 0x8dff3a },
    };
    const col = C[effect];
    const rimW = Math.max(1.5, r * 0.05);

    // Soft pulsing back-halo behind the avatar.
    const halo = this.legendBackPool.next();
    halo.texture = this.glowDotTex;
    halo.tint = effect === "joker" && f.id % 2 ? col.accent : col.halo;
    halo.position.set(cx, cy);
    halo.width = halo.height = r * (2.6 + 0.5 * pulse);
    halo.alpha = 0.4 + 0.18 * pulse;

    // Rim ring hugging the portrait.
    g.circle(cx, cy, r * 1.05).stroke({
      width: rimW,
      color: col.rim,
      alpha: 0.45 + 0.3 * pulse,
    });

    switch (effect) {
      case "golden": {
        const rays = 12;
        const rot = t * 0.5;
        const inner = r * 1.12;
        const outer = r * (2.7 + 0.2 * pulse);
        for (let i = 0; i < rays; i++) {
          const a = rot + (i / rays) * TAU;
          const bx = Math.cos(a);
          const by = Math.sin(a);
          const hw = outer * 0.03;
          g.poly([
            cx + bx * inner,
            cy + by * inner,
            cx + bx * outer + -by * hw,
            cy + by * outer + bx * hw,
            cx + bx * outer - -by * hw,
            cy + by * outer - bx * hw,
          ]).fill({ color: col.accent, alpha: 0.3 + 0.18 * (i % 2) });
        }
        break;
      }
      case "violet": {
        const waves = 3;
        for (let k = 0; k < waves; k++) {
          const phase = (t * 0.7 + k / waves) % 1;
          const rr = r * (1.05 + phase * 1.8);
          g.circle(cx, cy, rr).stroke({
            width: Math.max(1, r * 0.08 * (1 - phase)),
            color: col.accent,
            alpha: 0.5 * (1 - phase),
          });
        }
        break;
      }
      case "confetti": {
        const colors = [0xff4d6d, 0xffd23f, 0x3bd6a0, 0x3b9bff, 0xb466ff, 0xff8a3d];
        for (let i = 0; i < 6; i++) {
          const a = t * 1.2 + (i / 6) * TAU;
          const rr = r * (1.4 + 0.25 * Math.sin(t * 2 + i));
          const s = this.glowPool.next();
          s.texture = this.shapeTex.get("star")!;
          s.tint = colors[i];
          s.position.set(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          s.rotation = a;
          s.scale.set((r * 0.16) / BAKE_R);
          s.alpha = 0.6 + 0.4 * Math.sin(t * 4 + i);
        }
        break;
      }
      case "fireworks": {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + Math.sin(t * 3 + i * 1.7);
          const rr = r * (1.2 + 0.6 * Math.abs(Math.sin(t * 2.5 + i)));
          const s = this.glowPool.next();
          s.texture = this.shapeTex.get("spark")!;
          s.tint = i % 2 ? col.accent : col.halo;
          s.position.set(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          s.rotation = 0;
          s.scale.set((r * 0.22 * (0.6 + 0.4 * Math.sin(t * 6 + i))) / BAKE_R);
          s.alpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 5 + i));
        }
        break;
      }
      case "joker": {
        const jitter = r * 0.06;
        for (let k = 0; k < 2; k++) {
          const rr = r * (1.12 + 0.12 * Math.sin(t * 4 + k * Math.PI));
          g.circle(
            cx + Math.sin(t * 9 + k) * jitter,
            cy + Math.cos(t * 11 + k) * jitter,
            rr,
          ).stroke({ width: rimW, color: k ? col.accent : col.halo, alpha: 0.5 });
        }
        for (let i = 0; i < 4; i++) {
          const a = t * (i % 2 ? 1.5 : -1.5) + (i / 4) * TAU;
          const rr = r * (1.5 + 0.2 * Math.sin(t * 3 + i));
          const s = this.glowPool.next();
          s.texture = this.shapeTex.get("star")!;
          s.tint = i % 2 ? col.accent : col.halo;
          s.position.set(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          s.rotation = a * 2;
          s.scale.set((r * 0.15) / BAKE_R);
          s.alpha = 0.7;
        }
        break;
      }
    }
  }

  private drawEffects(scene: Scene): void {
    for (const fx of scene.effects) {
      // Halves hold full opacity and only dissolve over the effect's tail —
      // half-transparent paper mid-flight reads as a bug, not a fade-out.
      const fade = Math.max(
        0,
        Math.min(1, (1 - fx.age / fx.ttl) / HALF_FADE_TAIL),
      );

      // Halves overshoot their size for the first instant — the cut "pops".
      const pop =
        1 + HALF_POP.scale * Math.max(0, 1 - fx.age / HALF_POP.duration);
      for (const h of fx.halves) {
        const node = this.halfPool.next();
        node.position.set(h.pos.x, h.pos.y);
        node.rotation = h.rotation;
        node.alpha = fade;
        node.body.texture = this.kindTex.get(fx.kind)!;
        node.body.scale.set(this.kindScale(fx.kind, fx.radius) * pop);
        node.clip.clear();
        node.edge.clear();
        if (h.cutPath && h.cutPath.length >= 2) {
          // Curved cut: clip along the blade's ACTUAL path through the file
          // (stored in the half's local frame, so it stays glued to the
          // texture as the piece tumbles), and stroke a cooling "hot edge"
          // along it so the curve reads instantly.
          node.clip.rotation = 0;
          this.drawCutMask(node.clip, h.cutPath, h.side, fx.radius);
          if (fx.age < CUT.edgeTtl) {
            this.drawHotEdge(node.edge, h.cutPath, fx);
          }
        } else {
          // Straight fallback (punch blasts, single-frame fly-throughs). The
          // cut runs ALONG the blade direction (`cutAngle`), so the half-plane
          // boundary must lie on that axis: split on y=0 (a horizontal line)
          // then rotate by `cutAngle`. The two halves then open apart
          // perpendicular to the cut (the `perp` push in `makeHalves`). "left"
          // keeps the +perp side (y>=0), "right" the other.
          node.clip.rotation = h.cutAngle;
          node.clip
            .rect(
              -MASK_BIG,
              h.side === "left" ? 0 : -MASK_BIG,
              MASK_BIG * 2,
              MASK_BIG,
            )
            .fill(0xffffff);
        }
      }

      for (const p of fx.particles) {
        // Blend is per-particle when set (e.g. dark smoke in a glowing blast),
        // else the effect-wide default. Additive → glow layer (bloomed).
        const pool = (p.glow ?? fx.glow) ? this.glowPool : this.sparkPool;
        const s = pool.next();
        s.texture = this.shapeTex.get(p.shape)!;
        s.tint = p.color;
        s.position.set(p.pos.x, p.pos.y);
        s.rotation = p.rotation;
        s.scale.set(p.radius / BAKE_R);
        s.alpha = Math.max(0, 1 - p.age / p.ttl);
      }
    }
    this.halfPool.reset();
    this.sparkPool.reset();
    this.glowPool.reset();
  }

  private drawBlade(scene: Scene): void {
    const g = this.blade;
    g.clear();

    // Each blade is a bright core in its own color, tapering from the (old) tail
    // to the (fresh) tip, drawn per segment as a short quadratic so it stays
    // smooth. All ribbons share one Graphics; bloom on the glow layer adds the
    // surrounding glow.
    for (const trail of scene.trails) {
      const pts = trail.points;
      const n = pts.length;
      if (n >= 2) {
        for (let i = 1; i < n - 1; i++) {
          const t = i / n;
          const m0 = midpoint(pts[i - 1], pts[i]);
          const m1 = midpoint(pts[i], pts[i + 1]);
          const width = BLADE.widthBase + t * BLADE.widthGain;
          // Outer ribbon in the blade's colour (ember for the solo katana).
          g.moveTo(m0.x, m0.y)
            .quadraticCurveTo(pts[i].x, pts[i].y, m1.x, m1.y)
            .stroke({
              width,
              color: trail.color,
              alpha: BLADE.alphaBase + t * BLADE.alphaGain,
              cap: "round",
              join: "round",
            });
          // White-hot core over-struck on top — the design's bright centre line
          // that the coloured glow wraps (bloom on this layer does the rest).
          g.moveTo(m0.x, m0.y)
            .quadraticCurveTo(pts[i].x, pts[i].y, m1.x, m1.y)
            .stroke({
              width: width * BLADE.coreWidth,
              color: BLADE.coreColor,
              alpha: t * BLADE.coreAlphaGain,
              cap: "round",
              join: "round",
            });
        }
      }
    }
  }

  /**
   * The pointer reticle (see POINTER): a soft round radial-glow dot + white-hot
   * core + a gently pulsing two-stroke ring at each blade tip. Drawn on its own
   * unfiltered layer above the bloomed trail, so the ring stays crisp and the
   * glow is a clean circle rather than bloom's square-clipped halo. Drawn even
   * while hovering, so a stationary hand still sees where — and how wide — it cuts.
   */
  private drawPointer(scene: Scene): void {
    const g = this.pointerRing;
    g.clear();
    const pulse =
      1 + POINTER.pulseAmp * Math.sin(performance.now() / POINTER.pulsePeriodMs);

    for (const trail of scene.trails) {
      const tip = trail.tip;
      if (!tip) continue;
      const r = trail.tipRadius * pulse;

      // Soft round glow — its own radial gradient, tinted to the blade colour.
      const glow = this.pointerGlowPool.next();
      glow.texture = this.glowDotTex;
      glow.tint = trail.color;
      glow.position.set(tip.x, tip.y);
      glow.width = glow.height = trail.tipRadius * POINTER.glowScale * pulse;
      glow.alpha = POINTER.glowAlpha;

      // Pulsing ring: a hot inner stroke wrapped by a wider, fainter warm halo.
      g.circle(tip.x, tip.y, r).stroke({
        width: POINTER.ringOuter,
        color: POINTER.ringOuterColor,
        alpha: POINTER.ringOuterAlpha,
      });
      g.circle(tip.x, tip.y, r).stroke({
        width: POINTER.ringInner,
        color: trail.color,
        alpha: POINTER.ringInnerAlpha,
      });
      // Bright white-hot core pinning the precise tip.
      g.circle(tip.x, tip.y, POINTER.coreRadius).fill({
        color: 0xffffff,
        alpha: POINTER.coreAlpha,
      });
    }
    this.pointerGlowPool.reset();
  }


  private drawPops(scene: Scene): void {
    for (const pop of scene.pops) {
      const t = this.popPool.next();
      t.text = pop.text;
      t.style.fill = pop.color;
      t.position.set(pop.pos.x, pop.pos.y);
      t.alpha = Math.max(0, 1 - pop.age / pop.ttl);
      // Scale in fast with a slight overshoot, then settle — juicier than a
      // static label just fading away.
      const k = Math.min(1, pop.age / POP_IN.duration);
      const s =
        k < 1
          ? POP_IN.from + (POP_IN.overshoot - POP_IN.from) * k
          : 1 +
            (POP_IN.overshoot - 1) *
              Math.max(0, 1 - (pop.age - POP_IN.duration) / POP_IN.duration);
      // Combo/smash pops read larger (the design's `.float--big`).
      t.scale.set(s * (pop.big ? POP.bigScale : 1));
    }
    this.popPool.reset();
  }

  /**
   * The curved-cut mask: the blade path extended straight past both ends (so
   * it fully crosses the texture), closed into a polygon on this half's side.
   * The two halves use the same polyline with opposite closures, so their
   * masks are exactly complementary — no gap, no overlap. Sides match the
   * straight-cut convention: "left" keeps the +90° side of the travel
   * direction (where `makeHalves` flings it).
   */
  private drawCutMask(
    g: Graphics,
    path: Vec2[],
    side: "left" | "right",
    radius: number,
  ): void {
    const ext = radius * CUT.extRadii;
    const first = path[0];
    const last = path[path.length - 1];

    const d0x = path[1].x - first.x;
    const d0y = path[1].y - first.y;
    const l0 = Math.hypot(d0x, d0y) || 1;
    const start = { x: first.x - (d0x / l0) * ext, y: first.y - (d0y / l0) * ext };

    const dnx = last.x - path[path.length - 2].x;
    const dny = last.y - path[path.length - 2].y;
    const ln = Math.hypot(dnx, dny) || 1;
    const end = { x: last.x + (dnx / ln) * ext, y: last.y + (dny / ln) * ext };

    // Overall travel direction; +90° of it is the "left" closure side.
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const sgn = side === "left" ? 1 : -1;
    const px = (-dy / len) * MASK_BIG * sgn;
    const py = (dx / len) * MASK_BIG * sgn;

    const poly: number[] = [start.x, start.y];
    for (const q of path) poly.push(q.x, q.y);
    poly.push(end.x, end.y, end.x + px, end.y + py, start.x + px, start.y + py);
    g.poly(poly).fill(0xffffff);
  }

  /**
   * The smoldering cut edge: an under-glow in the kind's ink colour plus a hot
   * core that cools from white into that colour as the effect ages. Both fade
   * out over `CUT.edgeTtl`. The strokes are clipped to the sheet's rectangle
   * (in the half's local frame) — the capture path overshoots the file circle,
   * and a glowing line hanging past the paper's edge looks broken.
   */
  private drawHotEdge(
    g: Graphics,
    path: Vec2[],
    fx: { kind: FileKind; radius: number; age: number },
  ): void {
    // Per-kind body bounds (sheet, folder, polaroid…) come from the registry.
    const ext = KINDS[fx.kind].visual.extents;
    const runs = clipPolylineToRect(path, fx.radius * ext.hw, fx.radius * ext.hh);
    if (!runs.length) return;

    const t = fx.age / CUT.edgeTtl; // 0 fresh → 1 cooled
    const fade = 1 - t;
    const [r, gr, b] = this.kindRgb(fx.kind);
    const ink = (r << 16) | (gr << 8) | b;
    const mix = (a: number, c: number) => Math.round(a + (c - a) * t);
    const core = (mix(255, r) << 16) | (mix(255, gr) << 8) | mix(255, b);

    const trace = () => {
      for (const run of runs) {
        g.moveTo(run[0].x, run[0].y);
        for (let i = 1; i < run.length; i++) g.lineTo(run[i].x, run[i].y);
      }
    };
    trace();
    g.stroke({
      width: CUT.underWidth,
      color: ink,
      alpha: CUT.underAlpha * fade,
      cap: "round",
      join: "round",
    });
    trace();
    g.stroke({
      width: CUT.edgeWidth,
      color: core,
      alpha: CUT.edgeAlpha * fade,
      cap: "round",
      join: "round",
    });
  }

  /** The kind's badge colour as RGB components (parsed once, cached). */
  private kindRgbCache = new Map<FileKind, [number, number, number]>();

  private kindRgb(kind: FileKind): [number, number, number] {
    let c = this.kindRgbCache.get(kind);
    if (!c) {
      const hex = KINDS[kind].visual.fill;
      c = [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
      ];
      this.kindRgbCache.set(kind, c);
    }
    return c;
  }

  // --- Screen-space effects ----------------------------------------------------

  /**
   * Fullscreen treatments derived purely from the Scene, so they replay in the
   * killcam for free: shockwave warps + screen shake from any `shockwave`
   * effect, a desaturating grade as bullet time deepens, and the cinematic
   * letterbox while the killcam is up.
   */
  private applyScreenEffects(scene: Scene): void {
    const filters: Filter[] = [];
    const res = this.app.renderer.resolution;

    // Shockwaves + screen shake from live bomb detonations.
    let shake = 0;
    let n = 0;
    for (const fx of scene.effects) {
      if (!fx.shockwave || fx.age >= SHOCK.maxAge) continue;
      const k = 1 - fx.age / SHOCK.maxAge; // 1 at detonation -> 0 as it fades
      const f =
        this.shockPool[n] ??
        (this.shockPool[n] = new ShockwaveFilter({
          brightness: SHOCK.brightness,
          radius: -1,
        }));
      // The shader works in physical pixels; scale CSS-space params by DPR.
      f.center = { x: fx.origin.x * res, y: fx.origin.y * res };
      f.speed = SHOCK.speed * res;
      f.wavelength = SHOCK.wavelength * res;
      f.amplitude = SHOCK.amplitude * res * k;
      f.time = fx.age;
      filters.push(f);
      shake = Math.max(shake, SHAKE_AMP * k * k);
      n++;
    }
    if (shake > 0.3) {
      this.world.position.set(
        (Math.random() * 2 - 1) * shake,
        (Math.random() * 2 - 1) * shake,
      );
    } else {
      this.world.position.set(0, 0);
    }

    // The menu→game zoom-blur burst (outro): the whole world streaks radially
    // out of the confirm point. Same physical-pixel scaling as the shockwave.
    if (scene.menu?.zoomBlur) {
      const zb = scene.menu.zoomBlur;
      const f =
        this.zoomBlur ??
        (this.zoomBlur = new ZoomBlurFilter({
          innerRadius: ZOOM_BLUR.innerRadius,
        }));
      f.strength = zb.strength;
      f.center = { x: zb.center.x * res, y: zb.center.y * res };
      f.innerRadius = ZOOM_BLUR.innerRadius * res;
      filters.push(f);
    }

    // Colour grade: the world drains of colour as time slows (the bloomed
    // blade stays bright, which sells "you're fast, the world is frozen");
    // the killcam gets a flat filmic grade instead.
    if (scene.replay) {
      this.colorFx.reset();
      this.colorFx.saturate(GRADE.replayDesat, false);
      this.colorFx.contrast(GRADE.replayContrast, true);
      filters.push(this.colorFx);
    } else if (scene.slowmo > 0.01) {
      this.colorFx.reset();
      this.colorFx.saturate(GRADE.slowmoDesat * scene.slowmo, false);
      this.colorFx.brightness(1 + (GRADE.slowmoBright - 1) * scene.slowmo, true);
      filters.push(this.colorFx);
    }
    this.world.filters = filters.length ? filters : null;

    // "Lost a life": a red wash that fades out (eased so the first instant
    // stings and the tail is gentle). Recorded scenes replay it in the killcam.
    this.hurtFlash.clear();
    if (scene.hurt > 0.01) {
      this.hurtFlash.rect(0, 0, scene.width, scene.height).fill({
        color: HURT_FLASH.color,
        alpha: HURT_FLASH.alpha * Math.pow(scene.hurt, HURT_FLASH.ease),
      });
    }

    this.drawCinema(scene);
  }

  /** Letterbox bars + blinking "● REPLAY" badge while the killcam loops. */
  private drawCinema(scene: Scene): void {
    this.cinema.visible = scene.replay;
    if (!scene.replay) return;
    const bar = scene.height * CINEMA.barRatio;
    this.cinemaBars.clear();
    this.cinemaBars.rect(0, 0, scene.width, bar).fill(0x000000);
    this.cinemaBars.rect(0, scene.height - bar, scene.width, bar).fill(0x000000);
    this.cinemaBadge.position.set(scene.width - CINEMA.margin, bar / 2);
    this.cinemaBadge.alpha =
      0.55 + 0.45 * Math.sin((performance.now() / CINEMA.blinkMs) * Math.PI * 2);
  }

  // --- Pool factories --------------------------------------------------------

  private makeSprite(blend: "normal" | "add" = "normal"): Sprite {
    const s = new Sprite();
    s.anchor.set(0.5);
    s.blendMode = blend;
    return s;
  }

  private makeHalf(): HalfNode {
    const node = new Container() as HalfNode;
    node.content = new Container();
    node.body = new Sprite();
    node.body.anchor.set(0.5);
    node.edge = new Graphics();
    node.content.addChild(node.body, node.edge);
    node.clip = new Graphics();
    node.addChild(node.content, node.clip);
    node.content.mask = node.clip;
    return node;
  }

  private makeText(): Text {
    const t = new Text({
      text: "",
      style: {
        fontFamily: DISPLAY_FONT,
        fontSize: POP.fontSize,
        fontWeight: "bold",
        fill: COLORS.ink,
        align: "center",
        dropShadow: {
          color: "#000000",
          alpha: POP.shadowAlpha,
          blur: POP.shadowBlur,
          distance: 0,
          angle: 0,
        },
      },
    });
    t.anchor.set(0.5);
    return t;
  }

  /**
   * Load PNG/SVG assets for `body: "image"` kinds (in parallel) and compute
   * their fit scale. `bakeTextures` has already produced a procedural sheet
   * placeholder for each, so a missing/failed asset degrades gracefully —
   * offline the game just shows the labelled sheet instead.
   */
  private async loadImageKinds(): Promise<void> {
    const imageKinds = Object.values(KINDS).filter(
      (d) => d.visual.body === "image" && d.visual.src,
    );
    await Promise.all(
      imageKinds.map(async (def) => {
        try {
          const tex = await Assets.load<Texture>(def.visual.src!);
          this.kindTex.set(def.kind, tex);
          this.kindFit.set(def.kind, (BAKE_R * 2) / Math.max(tex.width, tex.height));
        } catch (err) {
          console.warn(`PixiRenderer: asset for "${def.kind}" failed, using placeholder`, err);
        }
      }),
    );
  }

  /** Sprite scale that maps this kind's texture onto a file of `radius`. */
  private kindScale(kind: FileKind, radius: number): number {
    return (radius / BAKE_R) * (this.kindFit.get(kind) ?? 1);
  }

  /**
   * Load every discovered legend avatar (game/legends.ts) in parallel and
   * compute its fit scale, exactly like `loadImageKinds`. A missing/failed
   * image degrades to the procedural `legendFallbackTex`, so the mechanic never
   * breaks — dropping the real avatars in later needs no renderer change.
   */
  private async loadLegends(): Promise<void> {
    await Promise.all(
      LEGENDS.map(async (l) => {
        try {
          const tex = await Assets.load<Texture>(l.src);
          // Avatars are arbitrary rectangles; crop each into the circular frame
          // once (cover-fit + circle mask) so it renders as a round portrait.
          this.legendTex.set(l.id, this.circularAvatar(tex));
          this.legendFit.set(l.id, 1); // baked at the canonical 2×BAKE_R
        } catch (err) {
          console.warn(`PixiRenderer: legend "${l.id}" asset failed, using placeholder`, err);
        }
      }),
    );
  }

  /**
   * Cover-crop an avatar into a circular portrait baked at 2×BAKE_R: the image
   * is scaled so its shorter side fills the disc (excess cropped) and clipped to
   * a circle, so any aspect ratio fits the frame with no letterboxing. Done once
   * at load; the file sprite then draws it like any other texture.
   */
  private circularAvatar(tex: Texture): Texture {
    const size = BAKE_R * 2;
    const container = new Container();
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5);
    sprite.position.set(size / 2, size / 2);
    sprite.scale.set(size / Math.max(1, Math.min(tex.width, tex.height)));
    const mask = new Graphics().circle(size / 2, size / 2, size / 2).fill(0xffffff);
    container.addChild(sprite, mask);
    container.mask = mask;
    const rt = this.app.renderer.generateTexture({
      target: container,
      frame: new Rectangle(0, 0, size, size),
      resolution: window.devicePixelRatio || 1,
    });
    container.destroy({ children: true });
    return rt;
  }

  /** The avatar texture for a legend file (its own, or the fallback). */
  private legendTexture(f: FileObject): Texture {
    return (f.legendId && this.legendTex.get(f.legendId)) || this.legendFallbackTex;
  }

  /** Sprite scale that maps a legend's avatar onto a file of its radius. */
  private legendScale(f: FileObject): number {
    const fit = (f.legendId && this.legendFit.get(f.legendId)) || 1;
    return (f.radius / BAKE_R) * fit;
  }

  // --- Texture baking --------------------------------------------------------

  private bakeTextures(): void {
    for (const kind of Object.keys(KINDS) as FileKind[]) {
      this.kindTex.set(kind, this.bakeKind(kind));
    }
    // Particle textures are baked white and tinted per particle at draw time.
    this.shapeTex.set("spark", this.bakeSpark());
    this.shapeTex.set("heart", this.bakeHeart("#ffffff"));
    this.shapeTex.set("paper", this.bakePaper());
    this.shapeTex.set("pixel", this.bakePixel());
    this.shapeTex.set("ring", this.bakeRing());
    this.shapeTex.set("star", this.bakeStar());
    this.shapeTex.set("ink", this.bakeInk());
    this.shapeTex.set("slash", this.bakeSlash());
    this.kindTex.set("heart", this.bakeHeart(KINDS.heart.visual.fill));
    this.glowDotTex = this.bakeGlowDot();
    this.legendFallbackTex = this.kindTex.get("legend")!;
  }

  private toTexture(c: Container): Texture {
    const tex = this.app.renderer.generateTexture(c);
    c.destroy({ children: true });
    return tex;
  }

  private bakeKind(kind: FileKind): Texture {
    const def = KINDS[kind];
    if (kind === "heart") return this.bakeHeart(def.visual.fill);
    if (kind === "legend") return this.bakeLegendFallback();
    if (def.visual.body === "disc") return this.bakeBomb();
    return this.bakeSheet(kind);
  }

  /**
   * Procedural stand-in for a legend whose avatar image is missing/failed: a
   * gold-rimmed portrait disc with a generic silhouette, so the item still
   * reads as a special "mystery legend" and every effect is fully visible.
   */
  private bakeLegendFallback(): Texture {
    const size = BAKE_R * 2;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const r = size / 2;
    // Portrait disc: a soft violet radial ground.
    const grad = ctx.createRadialGradient(r, r * 0.78, r * 0.15, r, r, r);
    grad.addColorStop(0, "#5b4a8c");
    grad.addColorStop(1, "#241f38");
    ctx.beginPath();
    ctx.arc(r, r, r * 0.93, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    // Head + shoulders silhouette.
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.arc(r, r * 0.82, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r, r * 1.55, r * 0.52, Math.PI, Math.PI * 2);
    ctx.fill();
    // Gold rim.
    ctx.beginPath();
    ctx.arc(r, r, r * 0.93, 0, Math.PI * 2);
    ctx.lineWidth = r * 0.08;
    ctx.strokeStyle = "#ffd76a";
    ctx.stroke();
    return Texture.from(canvas);
  }

  /** The procedural file icon: sheet + folded corner + format badge. */
  private bakeSheet(kind: FileKind): Texture {
    const def = KINDS[kind];
    const w = BAKE_R * SHEET.widthRatio;
    const h = BAKE_R * SHEET.heightRatio;
    const fold = BAKE_R * SHEET.foldRatio;
    const c = new Container();
    const g = new Graphics();

    g.poly([0, 0, w - fold, 0, w, fold, w, h, 0, h]).fill(COLORS.paper);
    g.poly([w - fold, 0, w, fold, w - fold, fold]).fill({
      color: 0x000000,
      alpha: SHEET.foldAlpha,
    });
    const badgeH = h * SHEET.badgeRatio;
    g.rect(0, h - badgeH, w, badgeH).fill(def.visual.fill);
    c.addChild(g);

    const label = new Text({
      text: def.visual.label,
      style: {
        fontFamily: FONT_FAMILY,
        fontSize: badgeH * SHEET.labelRatio,
        fontWeight: "bold",
        fill: COLORS.ink,
      },
    });
    label.anchor.set(0.5);
    label.position.set(w / 2, h - badgeH / 2);
    c.addChild(label);

    return this.toTexture(c);
  }

  private bakeBomb(): Texture {
    const c = new Container();
    const g = new Graphics();
    g.circle(0, 0, BAKE_R).fill(COLORS.bombBody);
    const off = -BAKE_R * BOMB.highlightOffset;
    g.circle(off, off, BAKE_R * BOMB.highlightRadius).fill({
      color: 0xffffff,
      alpha: BOMB.highlightAlpha,
    }); // a little top-left highlight
    c.addChild(g);
    const warn = new Text({
      text: BOMB.glyph,
      style: {
        fontFamily: FONT_FAMILY,
        fontSize: BAKE_R,
        fill: COLORS.bombGlyph,
      },
    });
    warn.anchor.set(0.5);
    c.addChild(warn);
    return this.toTexture(c);
  }

  private bakeHeart(color: string): Texture {
    const c = new Container();
    const g = new Graphics();
    const s = BAKE_R;
    g.moveTo(0, s * 0.35)
      .bezierCurveTo(s * 1.1, -s * 0.5, s * 0.65, -s * 1.05, 0, -s * 0.4)
      .bezierCurveTo(-s * 0.65, -s * 1.05, -s * 1.1, -s * 0.5, 0, s * 0.35)
      .fill(color);
    c.addChild(g);
    return this.toTexture(c);
  }

  private bakeSpark(): Texture {
    const c = new Container();
    // Layered translucent discs approximate a soft round particle; bloom does
    // the rest of the glow.
    for (let i = 0; i < SPARK.layers; i++) {
      const g = new Graphics();
      g.circle(0, 0, BAKE_R * (1 - i * SPARK.shrink)).fill({
        color: 0xffffff,
        alpha: SPARK.alpha,
      });
      c.addChild(g);
    }
    return this.toTexture(c);
  }

  /**
   * A soft round glow for the pointer tip — a true radial gradient (white-hot
   * centre → transparent edge) baked via Canvas 2D. Unlike the bloom filter's
   * downsampled halo, this is perfectly circular and crisp at any scale, so the
   * reticle glow never shows the square, blocky edge. Baked white; tinted to the
   * blade colour per frame.
   */
  private bakeGlowDot(): Texture {
    const size = BAKE_R * 2;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const r = size / 2;
    const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return Texture.from(canvas);
  }

  /** A paper-shred strip: rounded sheet with a faint folded corner (file motif). */
  private bakePaper(): Texture {
    const c = new Container();
    const g = new Graphics();
    const w = BAKE_R * PAPER_P.widthRatio;
    const h = BAKE_R * PAPER_P.heightRatio;
    const fold = BAKE_R * PAPER_P.foldRatio;
    g.roundRect(-w / 2, -h / 2, w, h, BAKE_R * PAPER_P.cornerRatio).fill(0xffffff);
    // Folded top-right corner, echoing the full file icon at confetti scale.
    g.poly([w / 2 - fold, -h / 2, w / 2, -h / 2 + fold, w / 2 - fold, -h / 2 + fold])
      .fill({ color: 0x000000, alpha: PAPER_P.foldAlpha });
    c.addChild(g);
    return this.toTexture(c);
  }

  /** A square pixel block for the image-glitch burst. */
  private bakePixel(): Texture {
    const c = new Container();
    const g = new Graphics();
    const s = BAKE_R * PIXEL_P.sizeRatio;
    g.roundRect(-s / 2, -s / 2, s, s, BAKE_R * PIXEL_P.cornerRatio).fill(0xffffff);
    c.addChild(g);
    return this.toTexture(c);
  }

  /** A hollow ring for expanding shockwaves; the particle's radius scales it. */
  private bakeRing(): Texture {
    const c = new Container();
    const g = new Graphics();
    g.circle(0, 0, BAKE_R * RING_P.radiusRatio).stroke({
      width: BAKE_R * RING_P.widthRatio,
      color: 0xffffff,
    });
    c.addChild(g);
    return this.toTexture(c);
  }

  /** A solid ink droplet with satellite specks (document splatter); tinted per particle. */
  private bakeInk(): Texture {
    const c = new Container();
    const g = new Graphics();
    g.circle(0, 0, BAKE_R * INK_P.coreRatio).fill(0xffffff);
    for (const [dx, dy, r] of INK_P.specks) {
      g.circle(BAKE_R * dx, BAKE_R * dy, BAKE_R * r).fill(0xffffff);
    }
    c.addChild(g);
    return this.toTexture(c);
  }

  /** The slash streak: layered rounded bars, hot core to soft edge. */
  private bakeSlash(): Texture {
    const c = new Container();
    for (let i = 0; i < SLASH_P.layers; i++) {
      const g = new Graphics();
      const w = BAKE_R * SLASH_P.lengthRatio * (1 - i * 0.1);
      const h = BAKE_R * SLASH_P.thicknessRatio * (1 - i * SLASH_P.shrink);
      g.roundRect(-w / 2, -h / 2, w, h, h / 2).fill({
        color: 0xffffff,
        alpha: SLASH_P.alpha,
      });
      c.addChild(g);
    }
    return this.toTexture(c);
  }

  /** A four-point sparkle / twinkle (concave star). */
  private bakeStar(): Texture {
    const c = new Container();
    const g = new Graphics();
    const o = BAKE_R;
    const i = BAKE_R * STAR_P.innerRatio;
    g.poly([0, -o, i, -i, o, 0, i, i, 0, o, -i, i, -o, 0, -i, -i]).fill(0xffffff);
    c.addChild(g);
    return this.toTexture(c);
  }
}
