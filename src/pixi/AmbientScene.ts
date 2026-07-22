import {
  Application,
  Container,
  Sprite,
  Graphics,
  Texture,
  type Ticker,
} from "pixi.js";

// ============================================================
// PDF Ninja — ambient WebGL scene (PixiJS).
// Ash flakes, rising embers, interaction bursts and the katana
// cursor trail, rendered on a transparent canvas above the art.
// Numbers ported 1:1 from the design prototype (docs/EFFECTS.md,
// art-tmp/js/main.js + trail.js). ADR 0004/0005.
//
// The scene owns the render loop and eases the parallax pointer,
// invoking `onParallax(px, py)` each frame so the DOM art/fog/
// vignette layers can offset in lockstep with the particles.
// ============================================================

const rand = (a: number, b: number) => a + Math.random() * (b - a);

const ASH_BASE = 30; // baked pentagon reference radius
const ASH_VARIANTS = 8;
const TRAIL_TTL = 320; // ms a trail point stays alive
const TRAIL_WIDTH = 7;
const TRAIL_CORE = 2.5;
const DOT = 5.5; // blade-point radius
const RING = 15; // finger-friendly outline radius
const BURST_CAP = 140;

interface AshVariant {
  texture: Texture;
  vertex: { x: number; y: number };
}

interface BurstOrigin {
  x: number;
  y: number;
}

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

export interface AmbientSceneOptions {
  onParallax?: (px: number, py: number) => void;
  ash?: boolean;
  embers?: boolean;
}

// hsl(hue, 100%, 66%) → 0xRRGGBB, for tinting the white ember glow
function hueTint(hue: number): number {
  const h = hue / 360;
  const s = 1;
  const l = 0.66;
  const q = l + s * Math.min(l, 1 - l);
  const p = 2 * l - q;
  const hk = (n: number) => {
    let t = (h + n) % 1;
    if (t < 0) t += 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const r = Math.round(hk(1 / 3) * 255);
  const g = Math.round(hk(0) * 255);
  const b = Math.round(hk(-1 / 3) * 255);
  return (r << 16) | (g << 8) | b;
}

function radialTexture(size: number, stops: [number, string][]): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grd = ctx.createRadialGradient(
    size / 2, size / 2, 0,
    size / 2, size / 2, size / 2
  );
  for (const [o, color] of stops) grd.addColorStop(o, color);
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

// Bake one irregular pentagon (white, tintable) + record vertex #1
// (where the smolder glow pins), matching the prototype's silhouette.
function bakeAshVariant(): AshVariant {
  const stretch = rand(0.5, 0.9);
  const pts = Array.from({ length: 5 }, (_, k) => {
    const ang = (k / 5) * Math.PI * 2 + rand(-0.45, 0.45);
    const r = ASH_BASE * rand(0.5, 1.25);
    return [Math.cos(ang) * r, Math.sin(ang) * r * stretch];
  });
  const maxR = ASH_BASE * 1.3;
  const pad = 2;
  const half = maxR + pad;
  const size = Math.ceil(half * 2);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(half, half);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
  ctx.closePath();
  ctx.fill();
  return { texture: Texture.from(canvas), vertex: { x: pts[1][0], y: pts[1][1] } };
}

class Ember {
  scene: AmbientScene;
  isBurst: boolean;
  sprite: Sprite;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 0;
  size = 0;
  depth = 0;
  phase = 0;
  freq = 0;
  hue = 0;

  constructor(scene: AmbientScene, burst?: BurstOrigin) {
    this.scene = scene;
    this.isBurst = !!burst;
    this.sprite = new Sprite(scene.emberTex);
    this.sprite.anchor.set(0.5);
    this.sprite.blendMode = "add";
    this.reset(true, burst);
  }
  reset(init = false, burst: BurstOrigin | null = null) {
    const { W, H } = this.scene;
    if (burst) {
      this.x = burst.x + rand(-14, 14);
      this.y = burst.y + rand(-8, 8);
      this.vx = rand(-0.9, 0.9);
      this.vy = rand(-2.4, -0.7);
      this.life = this.maxLife = rand(0.6, 1.4);
    } else {
      this.x = rand(-10, W + 10);
      this.y = Math.random() < 0.6 ? rand(H * 0.5, H * 1.02) : rand(0, H * 0.5);
      this.vx = rand(-0.2, 0.3);
      this.vy = rand(-0.45, -0.1);
      this.life = this.maxLife = rand(3, 8);
    }
    if (init && !burst) this.life = rand(0, this.maxLife);
    this.size = burst ? rand(0.8, 2.2) : rand(0.5, 1.6);
    this.depth = rand(0.3, 1);
    this.phase = rand(0, Math.PI * 2);
    this.freq = rand(6, 7);
    this.hue = rand(8, 26);
    this.sprite.tint = hueTint(this.hue);
  }
  step(dt: number, t: number) {
    const { W } = this.scene;
    this.x += this.vx + Math.sin(t * 1.7 + this.phase) * 0.22;
    this.y += this.vy;
    this.vy *= 0.999;
    this.life -= dt;
    const off = this.y < -12 || this.x < -12 || this.x > W + 12;
    if (this.isBurst) {
      if (off) this.life = 0;
    } else if (this.life <= 0 || off) {
      this.reset();
    }
  }
  apply(t: number, px: number, py: number, gain: number) {
    const flicker = 0.55 + 0.45 * Math.sin(t * this.freq + this.phase * 5);
    const a =
      Math.min(1, this.life / (this.maxLife * 0.3)) *
      Math.min(1, (this.maxLife - this.life) / 0.25 + 0.2) *
      flicker * gain;
    if (a <= 0.02) {
      this.sprite.visible = false;
      return;
    }
    const r = this.size * (1 + this.depth) * 2.8;
    this.sprite.visible = true;
    this.sprite.alpha = Math.min(1, a);
    this.sprite.position.set(
      this.x + px * this.depth * 18,
      this.y + py * this.depth * 13
    );
    this.sprite.scale.set((r * 2) / this.scene.emberTexSize);
  }
}

class Ash {
  scene: AmbientScene;
  container: Container;
  flake: Sprite;
  glow: Sprite | null;
  x = 0;
  y = 0;
  vy = 0;
  vx = 0;
  big = false;
  smolder = false;
  sizeBase = 0;
  depth = 0;
  rot = 0;
  vrot = 0;
  alpha = 0;
  phase = 0;
  s = 0;

  constructor(scene: AmbientScene) {
    this.scene = scene;
    const variant = scene.ashVariants[Math.floor(Math.random() * scene.ashVariants.length)];
    this.container = new Container();
    this.flake = new Sprite(variant.texture);
    this.flake.anchor.set(0.5);
    this.flake.tint = 0x929cb0;
    this.container.addChild(this.flake);
    this.glow = null;
    this.reset(true);
    if (this.smolder) {
      this.glow = new Sprite(scene.emberTex);
      this.glow.anchor.set(0.5);
      this.glow.blendMode = "add";
      this.glow.tint = 0xffa060;
      this.glow.position.set(variant.vertex.x, variant.vertex.y);
      // displayed glow radius = s*2.15 → local scale below is combined
      // with container scale (s/ASH_BASE) at apply() time.
      this.glow.scale.set((2.15 * ASH_BASE * 2) / scene.emberTexSize);
      this.container.addChild(this.glow);
    }
  }
  reset(init = false) {
    const { W, H } = this.scene;
    this.x = rand(-20, W + 20);
    this.y = init ? rand(-20, H + 20) : rand(-30, -10);
    this.vy = rand(0.14, 0.5);
    this.vx = rand(-0.28, 0.18);
    if (init) {
      // a minority are larger charred fragments; the smaller flakes
      // smolder more often, so embers read as many small glowing scraps.
      this.big = Math.random() < 0.16;
      this.smolder = Math.random() < (this.big ? 0.34 : 0.5);
    }
    this.sizeBase = this.big ? rand(3.6, 5.8) : rand(1.2, 3.0);
    this.depth = rand(0.25, 1);
    this.rot = rand(0, Math.PI * 2);
    this.vrot = rand(-0.02, 0.02);
    this.alpha = rand(0.14, 0.4);
    this.phase = rand(0, Math.PI * 2);
    this.s = this.sizeBase * (0.6 + this.depth * 0.6);
  }
  step(t: number) {
    const { W, H } = this.scene;
    this.x += this.vx + Math.sin(t * 0.9 + this.phase) * 0.3;
    this.y += this.vy;
    this.rot += this.vrot;
    if (this.y > H + 24 || this.x < -40 || this.x > W + 40) this.reset();
  }
  apply(t: number, px: number, py: number) {
    this.container.position.set(
      this.x + px * this.depth * 22,
      this.y + py * this.depth * 15
    );
    this.container.rotation = this.rot + Math.sin(t + this.phase) * 0.35;
    this.container.scale.set(this.s / ASH_BASE);
    this.flake.alpha = this.alpha;
    if (this.glow) {
      const pulse = 0.3 + 0.7 * Math.abs(Math.sin(t * 2.4 + this.phase * 3));
      this.glow.alpha = Math.min(1, 0.62 * pulse * this.alpha * 2.9);
    }
  }
}

interface BoundListeners {
  onMove: (e: PointerEvent) => void;
  onDown: (e: PointerEvent) => void;
  onBlur: () => void;
  onVis: () => void;
}

export class AmbientScene {
  app: Application | null = null;
  reduced: boolean;
  pointer = { tx: 0, ty: 0, x: 0, y: 0 };
  cursor: { x: number | null; y: number | null } = { x: null, y: null };
  trailPts: TrailPoint[] = [];
  time = 0;
  onParallax: ((px: number, py: number) => void) | null = null;

  W = 0;
  H = 0;
  emberTexSize = 64;
  emberTex!: Texture;
  dotTex!: Texture;
  ashVariants: AshVariant[] = [];
  ashLayer!: Container;
  emberLayer!: Container;
  burstLayer!: Container;
  fx!: Graphics;
  dot!: Sprite;
  embers: Ember[] = [];
  ashes: Ash[] = [];
  bursts: Ember[] = [];

  private _bound: Partial<BoundListeners> = {};
  private _destroyRequested = false;
  private _destroyed = false;

  constructor() {
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  async init(
    container: HTMLElement,
    { onParallax, ash = true, embers = true }: AmbientSceneOptions = {}
  ): Promise<this> {
    this.onParallax = onParallax ?? null;
    if (this.reduced) return this; // no motion, no canvas churn

    const app = new Application();
    await app.init({
      backgroundAlpha: 0,
      resizeTo: container,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    // React StrictMode may unmount before this async init resolves.
    if (this._destroyRequested) {
      app.destroy(true, { children: true, texture: true });
      return this;
    }
    this.app = app;
    container.appendChild(app.canvas);

    this.W = app.screen.width;
    this.H = app.screen.height;

    // baked textures
    this.emberTexSize = 64;
    this.emberTex = radialTexture(this.emberTexSize, [
      [0, "rgba(255,255,255,1)"],
      [0.35, "rgba(255,255,255,0.5)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.dotTex = radialTexture(64, [
      [0, "rgba(255,240,232,0.95)"],
      [0.35, "rgba(255,90,45,0.8)"],
      [1, "rgba(255,60,25,0)"],
    ]);
    this.ashVariants = ash ? Array.from({ length: ASH_VARIANTS }, bakeAshVariant) : [];

    // layers (child order = stacking): ash → embers → bursts → trail → dot
    this.ashLayer = new Container();
    this.emberLayer = new Container();
    this.burstLayer = new Container();
    this.fx = new Graphics();
    this.fx.blendMode = "add";
    this.dot = new Sprite(this.dotTex);
    this.dot.anchor.set(0.5);
    this.dot.blendMode = "add";
    this.dot.visible = false;
    app.stage.addChild(this.ashLayer, this.emberLayer, this.burstLayer, this.fx, this.dot);

    // populate — counts from the initial viewport area
    const area = this.W * this.H;
    const emberCount = Math.round(Math.max(16, Math.min(38, area / 42000)));
    const ashCount = Math.round(Math.max(44, Math.min(110, area / 14000)));
    this.embers = embers
      ? Array.from({ length: emberCount }, () => {
          const e = new Ember(this);
          this.emberLayer.addChild(e.sprite);
          return e;
        })
      : [];
    this.ashes = ash
      ? Array.from({ length: ashCount }, () => {
          const a = new Ash(this);
          this.ashLayer.addChild(a.container);
          return a;
        })
      : [];
    this.bursts = [];

    this._installListeners();
    app.ticker.add(this._tick, this);
    return this;
  }

  _installListeners() {
    const onMove = (e: PointerEvent) => {
      this.pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      this.cursor.x = e.clientX;
      this.cursor.y = e.clientY;
      this.trailPts.push({ x: e.clientX, y: e.clientY, t: this.time * 1000 });
    };
    const onDown = (e: PointerEvent) => {
      this.cursor.x = e.clientX;
      this.cursor.y = e.clientY;
    };
    const onBlur = () => { this.cursor.x = this.cursor.y = null; };
    const onVis = () => {
      if (document.hidden) this.app?.ticker.stop();
      else this.app?.ticker.start();
    };
    this._bound = { onMove, onDown, onBlur, onVis };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
  }

  _tick(ticker: Ticker) {
    if (this._destroyed || !this.app) return;
    const dtMS = ticker.deltaMS;
    const dt = Math.min(dtMS / 1000, 0.05);
    this.time += dtMS / 1000;
    const t = this.time;

    // keep the field spread over the current viewport after a resize
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    if (sw !== this.W || sh !== this.H) {
      const kx = sw / this.W;
      const ky = sh / this.H;
      for (const p of [...this.ashes, ...this.embers]) { p.x *= kx; p.y *= ky; }
      this.W = sw;
      this.H = sh;
    }

    // eased parallax pointer, shared with the DOM art layers
    this.pointer.x += (this.pointer.tx - this.pointer.x) * 0.045;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * 0.045;
    const px = -this.pointer.x;
    const py = -this.pointer.y;
    if (this.onParallax) this.onParallax(px, py);

    for (const a of this.ashes) { a.step(t); a.apply(t, px, py); }
    for (const e of this.embers) { e.step(dt, t); e.apply(t, px, py, 0.75); }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.step(dt, t);
      b.apply(t, px, py, 1);
      if (b.life <= 0) {
        this.burstLayer.removeChild(b.sprite);
        b.sprite.destroy();
        this.bursts.splice(i, 1);
      }
    }

    this._drawTrail();
  }

  _drawTrail() {
    const g = this.fx;
    g.clear();
    const now = this.time * 1000;

    // blade-point marker + finger-friendly ring (drawn even when idle)
    if (this.cursor.x !== null && this.cursor.y !== null) {
      const pulse = 1 + 0.07 * Math.sin(now / 260);
      const { x, y } = this.cursor;
      g.circle(x, y, RING * pulse).stroke({ width: 1.8, color: 0xff6e3c, alpha: 0.8 });
      g.circle(x, y, RING * pulse).stroke({ width: 4, color: 0xffb496, alpha: 0.25 });
      this.dot.visible = true;
      this.dot.position.set(x, y);
      this.dot.scale.set((DOT * 2.4 * pulse) / 32);
    } else {
      this.dot.visible = false;
    }

    while (this.trailPts.length && now - this.trailPts[0].t > TRAIL_TTL) {
      this.trailPts.shift();
    }
    if (this.trailPts.length >= 2) {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < this.trailPts.length; i++) {
          const p0 = this.trailPts[i - 1];
          const p1 = this.trailPts[i];
          const age = (now - p1.t) / TRAIL_TTL;
          const a = (1 - age) * (pass ? 0.9 : 0.45);
          const width = (1 - age) * (pass ? TRAIL_CORE : TRAIL_WIDTH);
          const color = pass ? 0xffebe1 : 0xff4623;
          g.moveTo(p0.x, p0.y).lineTo(p1.x, p1.y);
          g.stroke({ width, color, alpha: a, cap: "round", join: "round" });
        }
      }
    }
  }

  /** Spark burst from a UI interaction, in client (screen) coordinates. */
  burst(x: number, y: number, n: number) {
    if (this.reduced || !this.app || this._destroyed) return;
    for (let i = 0; i < n; i++) {
      const e = new Ember(this, { x, y });
      this.burstLayer.addChild(e.sprite);
      this.bursts.push(e);
    }
    if (this.bursts.length > BURST_CAP) {
      const excess = this.bursts.splice(0, this.bursts.length - BURST_CAP);
      for (const b of excess) { this.burstLayer.removeChild(b.sprite); b.sprite.destroy(); }
    }
  }

  destroy() {
    this._destroyRequested = true;
    if (this.reduced || !this.app) return;
    this._destroyed = true;
    const { onMove, onDown, onBlur, onVis } = this._bound;
    if (onMove) window.removeEventListener("pointermove", onMove);
    if (onDown) window.removeEventListener("pointerdown", onDown);
    if (onBlur) window.removeEventListener("blur", onBlur);
    if (onVis) document.removeEventListener("visibilitychange", onVis);
    this.app.destroy(true, { children: true, texture: true });
    this.app = null;
  }
}
