import type { Scene } from "../render/Renderer";
import type { EffectInstance, Vec2 } from "./types";

/**
 * Killcam footage: a ring buffer of deep-cloned `Scene` snapshots covering the
 * last few seconds of play. Because the renderer is immediate-mode (it draws
 * whatever Scene it is handed, keeping no state of its own), replaying is just
 * feeding these recorded scenes back at a slower clock — halves, particles,
 * blade ribbons and even the fullscreen shockwave all re-play for free.
 *
 * Scenes must be cloned on capture: the game mutates files/effects/pops in
 * place every frame. Trail points are immutable after creation, so trails only
 * need their arrays copied.
 */

/** Seconds of gameplay the killcam keeps. */
const KEEP_SECONDS = 3.2;

interface Frame {
  scene: Scene;
  /** Real seconds this frame covered when it was captured. */
  dt: number;
}

export class ReplayBuffer {
  private frames: Frame[] = [];
  private total = 0; // seconds of footage stored

  reset(): void {
    this.frames = [];
    this.total = 0;
  }

  push(scene: Scene, dt: number): void {
    this.frames.push({ scene: cloneScene(scene), dt });
    this.total += dt;
    while (this.frames.length > 1 && this.total - this.frames[0].dt > KEEP_SECONDS) {
      this.total -= this.frames[0].dt;
      this.frames.shift();
    }
  }

  /** Seconds of footage currently stored. */
  get duration(): number {
    return this.total;
  }

  get empty(): boolean {
    return this.frames.length === 0;
  }

  /** The recorded frame at `clock` footage-seconds in (clamped to the end). */
  at(clock: number): Scene | null {
    if (!this.frames.length) return null;
    let t = 0;
    for (const f of this.frames) {
      t += f.dt;
      if (clock < t) return f.scene;
    }
    return this.frames[this.frames.length - 1].scene;
  }
}

const vec = (v: Vec2): Vec2 => ({ x: v.x, y: v.y });

function cloneEffect(fx: EffectInstance): EffectInstance {
  return {
    ...fx,
    origin: vec(fx.origin),
    halves: fx.halves.map((h) => ({ ...h, pos: vec(h.pos), vel: vec(h.vel) })),
    particles: fx.particles.map((p) => ({
      ...p,
      pos: vec(p.pos),
      vel: vec(p.vel),
    })),
  };
}

function cloneScene(s: Scene): Scene {
  return {
    width: s.width,
    height: s.height,
    slowmo: s.slowmo,
    replay: s.replay,
    hurt: s.hurt,
    files: s.files.map((f) => ({ ...f, pos: vec(f.pos), vel: vec(f.vel) })),
    effects: s.effects.map(cloneEffect),
    pops: s.pops.map((p) => ({ ...p, pos: vec(p.pos) })),
    // Trail points are never mutated once pushed; copying the array is enough.
    // The tip IS mutated in place by the blade spring, so clone it.
    trails: s.trails.map((t) => ({
      color: t.color,
      points: t.points.slice(),
      tip: t.tip ? vec(t.tip) : null,
      tipRadius: t.tipRadius,
    })),
  };
}
