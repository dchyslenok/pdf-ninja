import { KINDS } from "./kinds";
import type { LegendEffect } from "./legends";
import type {
  EffectInstance,
  FileHalf,
  FileKind,
  FileObject,
  Particle,
  ParticleShape,
  ScorePop,
  Vec2,
} from "./types";

/**
 * Engine-agnostic slice effects. Factories build an `EffectInstance` (flying
 * halves + a particle splatter) from a sliced file; `advanceEffects` steps their
 * purely-cosmetic physics. The renderer only draws the descriptors — nothing
 * here knows about Canvas or Pixi — so effects survive a renderer swap and stay
 * unit-testable.
 */

const GRAVITY = 1100; // px/s^2, matches the game's gravity so halves feel right
const TAU = Math.PI * 2;

/** Off-white of the file sheet; reused for paper-shred confetti. */
const PAPER = "#f4f6fb";

/** Classic pen-ink palette sprayed when a document is sliced (red/black/blue). */
const INK_COLORS = ["#e23b3b", "#14171f", "#2b6cb0"];


const rand = (min: number, max: number) => min + Math.random() * (max - min);

// A curved cut torques the pieces: the blade dragging around an arc should
// visibly twist what it carves. `pathTurn` sums the signed turning angle along
// the cut polyline (clamped); halves gain extra spin in the bend's direction,
// the piece on the inside of the curve more than the outside.
const MAX_TURN = 1.2; // radians of accumulated bend that count
const TURN_SPIN_INSIDE = 3.2; // extra spin per radian, inside of the bend
const TURN_SPIN_OUTSIDE = 1.8; // …and outside

/** Total signed turning angle along a polyline, clamped to ±MAX_TURN. */
function pathTurn(path: Vec2[]): number {
  let turn = 0;
  for (let i = 2; i < path.length; i++) {
    const a1 = Math.atan2(
      path[i - 1].y - path[i - 2].y,
      path[i - 1].x - path[i - 2].x,
    );
    const a2 = Math.atan2(path[i].y - path[i - 1].y, path[i].x - path[i - 1].x);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turn += d;
  }
  return Math.max(-MAX_TURN, Math.min(MAX_TURN, turn));
}

function makeParticle(
  origin: Vec2,
  color: string,
  opts: {
    shape?: ParticleShape;
    speed: number;
    radius: number;
    ttl: number;
    drag?: number;
    grow?: number;
    gravity?: number;
    glow?: boolean;
    cone?: { angle: number; spread: number };
  },
): Particle {
  const angle = opts.cone
    ? opts.cone.angle + rand(-opts.cone.spread, opts.cone.spread)
    : Math.random() * TAU;
  const s = opts.speed * rand(0.4, 1);
  return {
    pos: { x: origin.x, y: origin.y },
    vel: { x: Math.cos(angle) * s, y: Math.sin(angle) * s },
    radius: opts.radius,
    color,
    shape: opts.shape ?? "spark",
    rotation: Math.random() * TAU,
    spin: rand(-6, 6),
    drag: opts.drag ?? 0,
    grow: opts.grow ?? 0,
    gravity: opts.gravity ?? 1,
    glow: opts.glow,
    age: 0,
    ttl: opts.ttl,
  };
}

function makeParticles(
  origin: Vec2,
  color: string,
  count: number,
  opts: Parameters<typeof makeParticle>[2],
): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) out.push(makeParticle(origin, color, opts));
  return out;
}

/**
 * Two clipped halves of the file. The cut line runs ALONG the blade's swing
 * (`worldCutAngle`); the halves are flung apart perpendicular to it (`perp`).
 * `cutAngle` is stored in the half's local frame so the renderer's mask, which
 * also rotates by the file's own rotation, lands the cut on the world swing.
 * A gentle counter-spin lets them tumble without scrambling the cut instantly.
 * `power` (the swipe's speed, ~1 nominal) scales how violently they separate.
 * `cutPathWorld` is the blade's actual path through the file (world px): it is
 * converted into the file's local frame and stored on both halves so the
 * renderer clips along the real, possibly curved, swipe.
 */
function makeHalves(
  f: FileObject,
  worldCutAngle: number,
  power: number,
  cutPathWorld?: Vec2[],
): FileHalf[] {
  const localCut = worldCutAngle - f.rotation;
  const perp = worldCutAngle + Math.PI / 2;
  const push = 165 * (0.75 + 0.5 * power);
  const turn =
    cutPathWorld && cutPathWorld.length >= 3 ? pathTurn(cutPathWorld) : 0;

  // World → the file's local frame (un-translate, un-rotate). The halves'
  // containers rotate with the piece, so a path stored locally stays glued to
  // the texture as the halves tumble. Straight cuts (punch blasts,
  // single-frame fly-throughs) synthesize a two-point path so every cut —
  // curved or not — gets the same hot edge / bleed treatment.
  let cutPath: Vec2[];
  if (cutPathWorld && cutPathWorld.length >= 2) {
    const c = Math.cos(-f.rotation);
    const s = Math.sin(-f.rotation);
    cutPath = cutPathWorld.map((p) => {
      const dx = p.x - f.pos.x;
      const dy = p.y - f.pos.y;
      return { x: dx * c - dy * s, y: dx * s + dy * c };
    });
  } else {
    const L = f.radius * 1.6;
    cutPath = [
      { x: Math.cos(localCut + Math.PI) * L, y: Math.sin(localCut + Math.PI) * L },
      { x: Math.cos(localCut) * L, y: Math.sin(localCut) * L },
    ];
  }
  const half = (side: "left" | "right"): FileHalf => {
    const dir = side === "left" ? 1 : -1;
    // The piece on the inside of the bend picks up more of the blade's twist.
    const inside = (turn > 0) === (side === "left");
    return {
      pos: { x: f.pos.x, y: f.pos.y },
      vel: {
        x: f.vel.x + Math.cos(perp) * push * dir,
        y: f.vel.y + Math.sin(perp) * push * dir,
      },
      rotation: f.rotation,
      spin:
        f.spin * 0.5 +
        dir * (0.8 + 0.8 * power) +
        turn * (inside ? TURN_SPIN_INSIDE : TURN_SPIN_OUTSIDE),
      cutAngle: localCut,
      side,
      cutPath,
    };
  };
  return [half("left"), half("right")];
}

/**
 * The bright streak flashed along the cut line — the "you just cut this"
 * signature. A long baked bar rotated to the swing, stretching outward and
 * gone in a blink; drawn additively so bloom makes it sizzle.
 */
function makeSlash(f: FileObject, angle: number, power: number): Particle {
  return {
    pos: { x: f.pos.x, y: f.pos.y },
    vel: { x: 0, y: 0 },
    radius: f.radius * (1.1 + 0.5 * power),
    color: "#ffffff",
    shape: "slash",
    rotation: angle,
    spin: 0,
    drag: 0,
    grow: f.radius * 7, // keeps stretching along the swing as it fades
    gravity: 0,
    glow: true,
    age: 0,
    ttl: 0.15,
  };
}

/**
 * Build the slice effect a kind declares (`KindDef.sliceEffect`). Adding a new
 * effect type means adding a case here and the matching value in `kinds.ts`.
 * `power` is the swipe's normalized speed (~1 nominal, capped by the game):
 * fast cuts fling halves harder, throw debris farther, and flash a longer
 * slash streak — the cut *feels* like the swing that made it.
 */
export function createSliceEffect(
  f: FileObject,
  worldCutAngle: number,
  power = 1,
  cutPath?: Vec2[],
): EffectInstance {
  const def = KINDS[f.kind];
  const color = def.visual.fill;
  const boost = 0.7 + 0.5 * power; // debris speed multiplier
  const base = {
    kind: f.kind,
    radius: f.radius,
    origin: { x: f.pos.x, y: f.pos.y },
    age: 0,
  };
  const slash = makeSlash(f, worldCutAngle, power);

  switch (def.sliceEffect) {
    case "halves":
      return {
        ...base,
        halves: makeHalves(f, worldCutAngle, power, cutPath),
        bleed: [color],
        particles: [
          slash,
          ...makeParticles(f.pos, color, 12, {
            speed: 260 * boost,
            radius: 3.5,
            ttl: 0.6,
            drag: 1.5,
          }),
        ],
        glow: false,
        ttl: 0.9,
      };

    case "burst":
      return {
        ...base,
        halves: [],
        particles: [
          slash,
          ...makeParticles(f.pos, color, 22, {
            speed: 320 * boost,
            radius: 4,
            ttl: 0.7,
            drag: 1.2,
          }),
        ],
        glow: false,
        ttl: 0.8,
      };

    case "shred":
      // File-shredder confetti: clean halves fly apart, then a shower of
      // tumbling paper strips (white + the badge color) with a little ink
      // splatter — slicing a document literally shreds it.
      return {
        ...base,
        halves: makeHalves(f, worldCutAngle, power, cutPath),
        bleed: [color, PAPER],
        particles: [
          slash,
          ...makeParticles(f.pos, PAPER, 11, {
            shape: "paper",
            speed: 300 * boost,
            radius: 7,
            ttl: 1.1,
            drag: 1.2,
          }),
          ...makeParticles(f.pos, color, 6, {
            shape: "paper",
            speed: 320 * boost,
            radius: 6,
            ttl: 1,
            drag: 1.3,
          }),
          // Ink dust streaks along the cut line (both ways) so the debris
          // follows the blade's path instead of puffing out symmetrically.
          ...makeParticles(f.pos, color, 5, {
            speed: 300 * boost,
            radius: 3,
            ttl: 0.5,
            drag: 2,
            cone: { angle: worldCutAngle, spread: 0.45 },
          }),
          ...makeParticles(f.pos, color, 5, {
            speed: 300 * boost,
            radius: 3,
            ttl: 0.5,
            drag: 2,
            cone: { angle: worldCutAngle + Math.PI, spread: 0.45 },
          }),
        ],
        glow: false,
        ttl: 1.2,
      };

    case "ink": {
      // Slicing a document punctures it like a pen: red, black, and blue ink
      // sprays out along the blade's swing — fine droplets flung both ways down
      // the cut line, plus a few fat blobs that arc out and splatter the screen.
      const spray = (ink: string): Particle[] => [
        ...makeParticles(f.pos, ink, 5, {
          shape: "ink",
          speed: 460 * boost,
          radius: 3,
          ttl: 0.7,
          drag: 1.4,
          gravity: 0.7,
          cone: { angle: worldCutAngle, spread: 0.5 },
        }),
        ...makeParticles(f.pos, ink, 5, {
          shape: "ink",
          speed: 460 * boost,
          radius: 3,
          ttl: 0.7,
          drag: 1.4,
          gravity: 0.7,
          cone: { angle: worldCutAngle + Math.PI, spread: 0.5 },
        }),
        // Fat blobs: slower, bigger, the splats that land across the screen.
        ...makeParticles(f.pos, ink, 3, {
          shape: "ink",
          speed: 240 * boost,
          radius: 7,
          ttl: 0.95,
          drag: 2,
          gravity: 0.95,
        }),
      ];
      return {
        ...base,
        halves: makeHalves(f, worldCutAngle, power, cutPath),
        bleed: INK_COLORS,
        particles: [slash, ...INK_COLORS.flatMap(spray)],
        glow: false,
        ttl: 1,
      };
    }

    case "glitch":
      // Digital burst: the image shatters into RGB pixel blocks with a channel
      // split, drawn additively under bloom for a neon glitch pop.
      return {
        ...base,
        halves: [],
        particles: [
          slash,
          ...makeParticles(f.pos, "#ff3b6b", 8, {
            shape: "pixel",
            speed: 300 * boost,
            radius: 5,
            ttl: 0.7,
            drag: 1.6,
          }),
          ...makeParticles(f.pos, "#3bd6a0", 8, {
            shape: "pixel",
            speed: 300 * boost,
            radius: 5,
            ttl: 0.7,
            drag: 1.6,
          }),
          ...makeParticles(f.pos, "#3b9bff", 8, {
            shape: "pixel",
            speed: 300 * boost,
            radius: 5,
            ttl: 0.7,
            drag: 1.6,
          }),
          ...makeParticles(f.pos, "#ffffff", 6, {
            shape: "pixel",
            speed: 360 * boost,
            radius: 4,
            ttl: 0.6,
            drag: 1.8,
          }),
        ],
        glow: true,
        ttl: 0.8,
      };

    case "hearts":
      // Magical bonus shower: hearts plus twinkling stars, glowing under bloom.
      return {
        ...base,
        halves: [],
        particles: [
          ...makeParticles(f.pos, color, 14, {
            shape: "heart",
            speed: 220,
            radius: 9,
            ttl: 1.1,
            drag: 1.8,
          }),
          ...makeParticles(f.pos, "#fff3b0", 8, {
            shape: "star",
            speed: 280,
            radius: 6,
            ttl: 0.9,
            drag: 1.6,
          }),
        ],
        glow: true,
        ttl: 1.2,
      };

    case "fireworks":
      return {
        ...base,
        halves: [],
        particles: [
          ...makeParticles(f.pos, color, 30, {
            speed: 360,
            radius: 3,
            ttl: 0.9,
            drag: 2.2,
          }),
          ...makeParticles(f.pos, "#fff3b0", 12, {
            shape: "star",
            speed: 300,
            radius: 5,
            ttl: 0.8,
            drag: 2,
          }),
        ],
        glow: true,
        ttl: 1,
      };

    case "explosion": {
      // A layered detonation: a blinding flash collapses, twin shockwaves race
      // out, a dense fireball blooms, fast embers arc away under gravity, and
      // dark smoke (normal blend) lingers after the fire burns out. The
      // `shockwave` flag additionally warps the whole scene from the renderer.
      const R = f.radius;
      return {
        ...base,
        shockwave: true,
        halves: [],
        particles: [
          // Blinding flash core — full size on frame one, collapses fast.
          ...makeParticles(f.pos, "#fff6e0", 1, {
            speed: 0,
            radius: R * 1.7,
            grow: -R * 5,
            gravity: 0,
            ttl: 0.14,
            glow: true,
          }),
          // Twin shockwaves: a fast tight ring, then a slower, wider one.
          ...makeParticles(f.pos, "#ffd54a", 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.5,
            grow: 1200,
            gravity: 0,
            ttl: 0.33,
            glow: true,
          }),
          ...makeParticles(f.pos, "#ff7043", 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.4,
            grow: 650,
            gravity: 0,
            ttl: 0.55,
            glow: true,
          }),
          // Fireball body — dense red/orange, light gravity, eased by drag.
          ...makeParticles(f.pos, "#ff5722", 26, {
            speed: 330,
            radius: 7,
            ttl: 0.7,
            drag: 1.8,
            gravity: 0.3,
            glow: true,
          }),
          ...makeParticles(f.pos, "#ffb300", 18, {
            speed: 280,
            radius: 5,
            ttl: 0.6,
            drag: 2,
            gravity: 0.3,
            glow: true,
          }),
          // Fast embers that fling out far and fall under full gravity.
          ...makeParticles(f.pos, "#fff3b0", 16, {
            speed: 540,
            radius: 3,
            ttl: 0.95,
            drag: 0.5,
            gravity: 1,
            glow: true,
          }),
          // Dark smoke puffs — normal blend, grow and rise, outlive the fire.
          ...makeParticles(f.pos, "#3a3330", 12, {
            speed: 150,
            radius: 10,
            ttl: 1.1,
            drag: 1.6,
            grow: 70,
            gravity: -0.18,
            glow: false,
          }),
        ],
        glow: true,
        ttl: 1.15,
      };
    }
  }
}

// ── Legendary-avatar explosions ────────────────────────────────────────────
// The five signature payoffs when a legend is caught (game/legends.ts). All are
// built from the same particle primitives the slice effects use, so the
// renderer needs no new drawing code — they flow through the existing
// glow/shockwave/particle pipeline. They carry no halves: a legend detonates,
// it is never cut into pieces.

/** Regal gold. */
const GOLD = {
  flash: "#fff6e0",
  ring: "#ffd76a",
  ray: "#ffe9a6",
  spark: "#ffcf4d",
  ember: "#fff3b0",
} as const;

/** Violet, with the fullscreen wave riding on top. */
const VIOLET = {
  flash: "#f3e8ff",
  ring: "#c58bff",
  spark: "#a95bff",
  deep: "#7b2ff7",
} as const;

/** Festive confetti palette (normal-blend paper reads solid). */
const CONFETTI = ["#ff4d6d", "#ffd23f", "#3bd6a0", "#3b9bff", "#b466ff", "#ff8a3d"];

/** Sickly Joker palette: acid green + electric purple, with dark flecks. */
const JOKER = {
  acid: "#8dff3a",
  purple: "#b026ff",
  fleck: "#20242b",
  flash: "#e6ffcf",
} as const;

/**
 * A sunburst of light rays: `count` `slash` beams anchored at the origin at
 * even angles, stretching outward as they fade (a big positive `grow`). Drawn
 * additively so bloom makes them radiant — the rays of the golden burst.
 */
function makeRays(
  origin: Vec2,
  color: string,
  count: number,
  opts: { radius: number; grow: number; ttl: number },
): Particle[] {
  const out: Particle[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      pos: { x: origin.x, y: origin.y },
      vel: { x: 0, y: 0 },
      radius: opts.radius,
      color,
      shape: "slash",
      rotation: (i / count) * Math.PI + rand(-0.05, 0.05), // slash is 2-sided → half turn covers all
      spin: rand(-0.6, 0.6),
      drag: 0,
      grow: opts.grow,
      gravity: 0,
      glow: true,
      age: 0,
      ttl: opts.ttl,
    });
  }
  return out;
}

/**
 * Build the explosion a caught legend detonates, keyed by its `effect`. `power`
 * (the swipe's normalized speed) scales how far debris flings, as in the slice
 * effects. Never produces halves — a legend explodes, it is not cut.
 */
export function createLegendEffect(
  f: FileObject,
  effect: LegendEffect,
  power = 1,
): EffectInstance {
  const at = { x: f.pos.x, y: f.pos.y };
  const R = f.radius;
  const boost = 0.75 + 0.5 * power;
  const base = {
    kind: "legend" as FileKind,
    radius: R,
    origin: at,
    halves: [] as FileHalf[],
    age: 0,
  };

  switch (effect) {
    case "golden":
      // A blinding gold flash, twin rings, a full sunburst of light rays, and a
      // fountain of gold stars + sparks — it arrives like a sunrise.
      return {
        ...base,
        particles: [
          ...makeParticles(at, GOLD.flash, 1, {
            speed: 0,
            radius: R * 2.1,
            grow: -R * 6,
            gravity: 0,
            ttl: 0.18,
            glow: true,
          }),
          ...makeParticles(at, GOLD.ring, 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.5,
            grow: 1150,
            gravity: 0,
            ttl: 0.5,
            glow: true,
          }),
          ...makeParticles(at, GOLD.flash, 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.35,
            grow: 700,
            gravity: 0,
            ttl: 0.7,
            glow: true,
          }),
          ...makeRays(at, GOLD.ray, 12, { radius: R * 1.3, grow: R * 9, ttl: 0.45 }),
          ...makeParticles(at, GOLD.spark, 30, {
            shape: "star",
            speed: 360 * boost,
            radius: 7,
            ttl: 1,
            drag: 1.7,
            gravity: 0.35,
            glow: true,
          }),
          ...makeParticles(at, GOLD.ember, 24, {
            speed: 480 * boost,
            radius: 4,
            ttl: 0.85,
            drag: 1.2,
            gravity: 0.6,
            glow: true,
          }),
        ],
        glow: true,
        ttl: 1.2,
      };

    case "violet":
      // A violet burst wrapped in a fullscreen wave: the `shockwave` warp IS the
      // wave, layered with concentric violet rings rippling out of the artifact.
      return {
        ...base,
        shockwave: true,
        particles: [
          ...makeParticles(at, VIOLET.flash, 1, {
            speed: 0,
            radius: R * 1.9,
            grow: -R * 5.5,
            gravity: 0,
            ttl: 0.18,
            glow: true,
          }),
          ...makeParticles(at, VIOLET.ring, 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.5,
            grow: 900,
            gravity: 0,
            ttl: 0.55,
            glow: true,
          }),
          ...makeParticles(at, VIOLET.spark, 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.4,
            grow: 560,
            gravity: 0,
            ttl: 0.8,
            glow: true,
          }),
          ...makeParticles(at, VIOLET.deep, 1, {
            shape: "ring",
            speed: 0,
            radius: R * 0.3,
            grow: 340,
            gravity: 0,
            ttl: 1,
            glow: true,
          }),
          ...makeParticles(at, VIOLET.spark, 28, {
            speed: 380 * boost,
            radius: 5,
            ttl: 0.9,
            drag: 1.6,
            gravity: 0.3,
            glow: true,
          }),
          ...makeParticles(at, VIOLET.flash, 14, {
            shape: "star",
            speed: 300 * boost,
            radius: 6,
            ttl: 0.8,
            drag: 1.8,
            glow: true,
          }),
        ],
        glow: true,
        ttl: 1.1,
      };

    case "confetti":
      // A festive shower: dense multi-colour paper strips tumbling under gravity
      // (normal blend so they read solid), lifted by a few glowing star twinkles.
      return {
        ...base,
        particles: [
          ...CONFETTI.flatMap((c) =>
            makeParticles(at, c, 9, {
              shape: "paper",
              speed: 420 * boost,
              radius: 6,
              ttl: 1.3,
              drag: 1.1,
              gravity: 0.85,
            }),
          ),
          ...makeParticles(at, "#fff3b0", 12, {
            shape: "star",
            speed: 340 * boost,
            radius: 6,
            ttl: 0.9,
            drag: 1.6,
            glow: true,
          }),
        ],
        glow: false,
        ttl: 1.4,
      };

    case "fireworks": {
      // Layered fireworks: several coloured radial bursts detonating at slight
      // offsets, star twinkles, and fast embers arcing away — a finale, glowing.
      const shells = ["#ff5a5a", "#ffd23f", "#3bd6a0", "#5aa9ff", "#ff7ae0"];
      const bursts = shells.flatMap((c, i) => {
        const ox = rand(-R * 0.6, R * 0.6);
        const oy = rand(-R * 0.6, R * 0.6);
        const o = { x: at.x + ox, y: at.y + oy };
        return [
          ...makeParticles(o, c, 18, {
            speed: (300 + i * 30) * boost,
            radius: 4,
            ttl: 0.8 + i * 0.06,
            drag: 2,
            gravity: 0.25,
            glow: true,
          }),
          ...makeParticles(o, "#fff3b0", 6, {
            shape: "star",
            speed: 260 * boost,
            radius: 5,
            ttl: 0.7,
            drag: 1.9,
            glow: true,
          }),
        ];
      });
      return {
        ...base,
        particles: [
          ...makeParticles(at, GOLD.flash, 1, {
            speed: 0,
            radius: R * 1.5,
            grow: -R * 5,
            gravity: 0,
            ttl: 0.14,
            glow: true,
          }),
          ...bursts,
          ...makeParticles(at, "#fff6e0", 16, {
            speed: 520 * boost,
            radius: 3,
            ttl: 1,
            drag: 0.7,
            gravity: 1,
            glow: true,
          }),
        ],
        glow: true,
        ttl: 1.3,
      };
    }

    case "joker": {
      // The −10 trickster: a sickly acid-green + electric-purple burst under a
      // fullscreen wave, with dark flecks raining down — it should feel WRONG.
      return {
        ...base,
        shockwave: true,
        particles: [
          ...makeParticles(at, JOKER.flash, 1, {
            speed: 0,
            radius: R * 1.7,
            grow: -R * 5,
            gravity: 0,
            ttl: 0.16,
            glow: true,
          }),
          ...makeParticles(at, JOKER.acid, 20, {
            speed: 360 * boost,
            radius: 5,
            ttl: 0.85,
            drag: 1.7,
            gravity: 0.4,
            glow: true,
          }),
          ...makeParticles(at, JOKER.purple, 18, {
            shape: "star",
            speed: 320 * boost,
            radius: 6,
            ttl: 0.9,
            drag: 1.8,
            gravity: 0.3,
            glow: true,
          }),
          // Dark flecks (normal blend) rain down heavy — the mischief settling.
          ...makeParticles(at, JOKER.fleck, 14, {
            shape: "paper",
            speed: 300 * boost,
            radius: 5,
            ttl: 1.1,
            drag: 1.2,
            gravity: 1.2,
            glow: false,
          }),
        ],
        glow: true,
        ttl: 1.15,
      };
    }
  }
}

/**
 * The punch ("smash") blast: a golden flash, twin expanding rings, and a radial
 * spray of stars/sparks, plus the fullscreen `shockwave` warp — fired when the
 * player punches at the camera. Files it destroys spawn their own slice
 * effects on top, so the screen erupts. `kind` only keys half textures and
 * there are no halves here.
 */
export function createPunchEffect(origin: Vec2, radius: number): EffectInstance {
  const at = { x: origin.x, y: origin.y };
  return {
    kind: "pdf",
    radius,
    origin: at,
    shockwave: true,
    halves: [],
    particles: [
      // Collapsing golden flash at the point of impact.
      ...makeParticles(at, "#fff6e0", 1, {
        speed: 0,
        radius: radius * 2,
        grow: -radius * 6,
        gravity: 0,
        ttl: 0.16,
      }),
      // Twin rings racing across the screen.
      ...makeParticles(at, "#ffd54a", 1, {
        shape: "ring",
        speed: 0,
        radius: radius * 0.6,
        grow: 1500,
        gravity: 0,
        ttl: 0.4,
      }),
      ...makeParticles(at, "#ffffff", 1, {
        shape: "ring",
        speed: 0,
        radius: radius * 0.4,
        grow: 850,
        gravity: 0,
        ttl: 0.6,
      }),
      // Star sparkle + ember spray thrown out radially.
      ...makeParticles(at, "#fff3b0", 14, {
        shape: "star",
        speed: 520,
        radius: 6,
        ttl: 0.8,
        drag: 1.6,
        gravity: 0.4,
      }),
      ...makeParticles(at, "#ffd54a", 22, {
        speed: 620,
        radius: 4,
        ttl: 0.7,
        drag: 1.2,
        gravity: 0.6,
      }),
    ],
    glow: true,
    age: 0,
    ttl: 1,
  };
}

/**
 * A soft grey puff for a bomb knocked clear by the punch: it leaves play
 * harmlessly (no detonation), so the smash is a safe screen-clear.
 */
export function createPuffEffect(f: FileObject): EffectInstance {
  return {
    kind: f.kind,
    radius: f.radius,
    origin: { x: f.pos.x, y: f.pos.y },
    halves: [],
    particles: makeParticles(f.pos, "#8b93a7", 10, {
      speed: 220,
      radius: 7,
      ttl: 0.5,
      drag: 2,
      grow: 30,
      gravity: 0.2,
    }),
    glow: false,
    age: 0,
    ttl: 0.5,
  };
}

/**
 * A flying half that got sliced AGAIN bursts into confetti — the re-slice is
 * pure juice (no score), rewarding players who keep carving the debris.
 */
export function createHalfShredEffect(
  origin: Vec2,
  kind: FileKind,
  radius: number,
): EffectInstance {
  const color = KINDS[kind].visual.fill;
  return {
    kind,
    radius,
    origin: { x: origin.x, y: origin.y },
    halves: [],
    particles: [
      ...makeParticles(origin, PAPER, 7, {
        shape: "paper",
        speed: 280,
        radius: 5,
        ttl: 0.7,
        drag: 1.4,
      }),
      ...makeParticles(origin, color, 4, {
        shape: "paper",
        speed: 300,
        radius: 4,
        ttl: 0.6,
        drag: 1.5,
      }),
      ...makeParticles(origin, "#ffffff", 4, {
        speed: 240,
        radius: 2.5,
        ttl: 0.4,
        drag: 1.6,
      }),
    ],
    glow: false,
    age: 0,
    ttl: 0.7,
  };
}

/**
 * A golden star salute for landing a combo — the reward should erupt, not
 * just print text. Scales with the combo size.
 */
export function createComboBurst(origin: Vec2, combo: number): EffectInstance {
  const n = Math.min(26, 8 + combo * 3);
  return {
    kind: "pdf", // no halves — kind only keys half textures
    radius: 40,
    origin: { x: origin.x, y: origin.y },
    halves: [],
    particles: [
      ...makeParticles(origin, "#ffd54a", n, {
        shape: "star",
        speed: 340,
        radius: 6,
        ttl: 0.9,
        drag: 1.8,
        gravity: 0.25,
      }),
      ...makeParticles(origin, "#fff3b0", n, {
        speed: 280,
        radius: 3.5,
        ttl: 0.7,
        drag: 1.6,
        gravity: 0.2,
      }),
    ],
    glow: true,
    age: 0,
    ttl: 1,
  };
}

/** Gaining a life: a rising shower of green/pink hearts with twinkles. */
export function createLifeGainEffect(origin: Vec2): EffectInstance {
  return {
    kind: "heart",
    radius: 40,
    origin: { x: origin.x, y: origin.y },
    halves: [],
    particles: [
      ...makeParticles(origin, "#7CFC00", 10, {
        shape: "heart",
        speed: 200,
        radius: 7,
        ttl: 1,
        drag: 1.6,
        gravity: -0.25, // floats up — life rises
      }),
      ...makeParticles(origin, "#ff4d8d", 8, {
        shape: "heart",
        speed: 160,
        radius: 5,
        ttl: 0.9,
        drag: 1.5,
        gravity: -0.2,
      }),
      ...makeParticles(origin, "#fff3b0", 8, {
        shape: "star",
        speed: 240,
        radius: 5,
        ttl: 0.8,
        drag: 1.8,
        gravity: 0,
      }),
    ],
    glow: true,
    age: 0,
    ttl: 1.1,
  };
}

/** Losing a life: dark broken hearts sinking under gravity + a red spray. */
export function createLifeLossEffect(origin: Vec2): EffectInstance {
  return {
    kind: "heart",
    radius: 40,
    origin: { x: origin.x, y: origin.y },
    halves: [],
    particles: [
      ...makeParticles(origin, "#e23b3b", 9, {
        shape: "heart",
        speed: 240,
        radius: 7,
        ttl: 0.9,
        drag: 1.2,
        gravity: 1.2, // sinks — life drains
      }),
      ...makeParticles(origin, "#7a1020", 7, {
        shape: "heart",
        speed: 180,
        radius: 5,
        ttl: 0.8,
        drag: 1.2,
        gravity: 1.3,
      }),
      ...makeParticles(origin, "#ff8a80", 8, {
        speed: 300,
        radius: 3,
        ttl: 0.5,
        drag: 1.8,
        gravity: 0.6,
      }),
    ],
    glow: false,
    age: 0,
    ttl: 1,
  };
}

/** Droplets per second each flying half bleeds (effects with a `bleed` palette). */
const BLEED_RATE = 9;

/** Advance halves + particles for every live effect and drop the expired ones. */
export function advanceEffects(
  effects: EffectInstance[],
  dt: number,
): EffectInstance[] {
  for (const fx of effects) {
    fx.age += dt;
    // Bleeding: tumbling halves keep dripping ink for the effect's early life,
    // trailing the pieces — the document is "alive", not a static sprite. When
    // the half knows its cut path, drops seep from the actual cut edge
    // (transformed by the piece's current pose), not from its centre.
    if (fx.bleed && fx.age < fx.ttl * 0.75) {
      for (const h of fx.halves) {
        if (Math.random() < BLEED_RATE * dt) {
          let origin = h.pos;
          if (h.cutPath?.length) {
            const q = h.cutPath[Math.floor(Math.random() * h.cutPath.length)];
            // Keep the drop on the artwork: the path overshoots the body.
            const ext = KINDS[fx.kind].visual.extents;
            const hw = fx.radius * ext.hw;
            const hh = fx.radius * ext.hh;
            const qx = Math.max(-hw, Math.min(hw, q.x));
            const qy = Math.max(-hh, Math.min(hh, q.y));
            const c = Math.cos(h.rotation);
            const s = Math.sin(h.rotation);
            origin = {
              x: h.pos.x + qx * c - qy * s,
              y: h.pos.y + qx * s + qy * c,
            };
          }
          const drop = makeParticle(
            origin,
            fx.bleed[Math.floor(Math.random() * fx.bleed.length)],
            {
              shape: "ink",
              speed: 50,
              radius: rand(2, 3.6),
              ttl: 0.5,
              drag: 0.5,
              gravity: 1.1,
            },
          );
          // Inherit some of the half's motion so drops trail behind the piece.
          drop.vel.x += h.vel.x * 0.35;
          drop.vel.y += h.vel.y * 0.35;
          fx.particles.push(drop);
        }
      }
    }
    for (const h of fx.halves) {
      h.vel.y += GRAVITY * dt;
      h.pos.x += h.vel.x * dt;
      h.pos.y += h.vel.y * dt;
      h.rotation += h.spin * dt;
    }
    for (const p of fx.particles) {
      p.age += dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vel.x *= k;
      p.vel.y = p.vel.y * k + GRAVITY * p.gravity * dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.rotation += p.spin * dt;
      if (p.grow) p.radius = Math.max(0, p.radius + p.grow * dt);
    }
  }
  return effects.filter((fx) => fx.age < fx.ttl);
}

/** Advance floating score pops (drift up, fade) and drop the expired ones. */
export function advancePops(pops: ScorePop[], dt: number): ScorePop[] {
  for (const pop of pops) {
    pop.age += dt;
    pop.pos.y -= 45 * dt;
  }
  return pops.filter((p) => p.age < p.ttl);
}

export function makePop(
  origin: Vec2,
  text: string,
  color: string,
  big = false,
): ScorePop {
  return { pos: { x: origin.x, y: origin.y }, text, color, age: 0, ttl: 0.8, big };
}
