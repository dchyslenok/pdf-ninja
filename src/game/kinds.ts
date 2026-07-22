import type { FileKind, GameMode } from "./types";
// Image-backed kinds import their art so Vite hashes it and rewrites the URL for
// any deploy base path (works on GitHub Pages project subpaths too).
import zipSrc from "../assets/kinds/zip.svg";
import photoSrc from "../assets/kinds/photo.png";

/**
 * Data-driven registry of file "kinds". Everything kind-specific — how it looks,
 * what slicing it is worth, whether it's a hazard, which slice effect it spawns,
 * and when/how often it appears — lives here as data, so adding a new kind is a
 * single entry plus (optionally) a new effect factory in `effects.ts`. The game
 * core and the renderer both read these defs instead of branching on the kind.
 */

/** Which slice effect a kind spawns. Implemented in `effects.ts`. */
export type SliceEffectType =
  | "halves" // two clipped halves fly apart + a small splatter (default file)
  | "burst" // a colourful particle splatter, no halves
  | "shred" // halves + paper-shred confetti + ink splatter (document)
  | "ink" // halves + a spray of red/black/blue ink droplets (document)
  | "glitch" // RGB pixel burst with channel split, glowing (image)
  | "hearts" // a shower of hearts + star twinkles (bonus kind), glowing
  | "fireworks" // a bright radial burst with stars, drawn with glow
  | "explosion"; // fiery burst + shockwave ring for bombs, drawn with glow

export interface KindVisual {
  /** Badge / particle colour. */
  fill: string;
  /** Short format label drawn on the sheet ("PDF"); empty for non-sheet kinds. */
  label: string;
  /**
   * How the body is drawn. "sheet" is the procedural file icon; "disc" is a
   * solid badge (bomb/heart); "image" is an SVG/PNG asset loaded from `src` —
   * adding an image kind is this entry plus a file in `public/kinds/`. Image
   * kinds fall back to the procedural sheet (fill + label) if the asset fails
   * to load, so the game never breaks offline.
   */
  body: "sheet" | "disc" | "image";
  /** Asset URL for `body: "image"` (PNG or SVG, served from `public/`). */
  src?: string;
  /**
   * The body's half-extents as fractions of the file radius (the sprite's max
   * dimension spans 2×radius). Everything that must stay ON the artwork —
   * hot-edge clipping, bleed droplets — reads these, so per-kind geometry
   * lives here instead of hardcoded sheet ratios.
   */
  extents: { hw: number; hh: number };
}

export interface KindDef {
  kind: FileKind;
  visual: KindVisual;
  /** Slicing this costs a life (bomb); the last life ends the run. */
  hazard: boolean;
  /** Slicing this grants +1 life, up to the game's cap (bonus heart). */
  grantsLife?: boolean;
  /** Points awarded for slicing (0 for hazards). */
  score: number;
  sliceEffect: SliceEffectType;
  /** Earliest run progress (0..1) at which this kind may spawn. */
  available(progress: number): boolean;
  /**
   * Relative spawn weight once available, as a function of progress. Hazards are
   * weighted as an absolute probability; non-hazards share the remaining mass by
   * relative weight. See `pickKind`.
   */
  weight(progress: number): number;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

/** The procedural sheet icon's half-extents (1.5 × 2 × BAKE_R, slightly inset). */
const SHEET_EXTENTS = { hw: 0.73, hh: 0.97 } as const;
const DISC_EXTENTS = { hw: 0.9, hh: 0.9 } as const;

export const KINDS: Record<FileKind, KindDef> = {
  pdf: {
    kind: "pdf",
    visual: { fill: "#e23b3b", label: "PDF", body: "sheet", extents: SHEET_EXTENTS },
    hazard: false,
    score: 1,
    sliceEffect: "ink",
    available: () => true,
    weight: () => 3,
  },
  doc: {
    kind: "doc",
    visual: { fill: "#2b6cb0", label: "DOC", body: "sheet", extents: SHEET_EXTENTS },
    hazard: false,
    score: 1,
    sliceEffect: "ink",
    available: (p) => p > 0.15,
    weight: () => 1,
  },
  img: {
    kind: "img",
    visual: { fill: "#2f9e6f", label: "IMG", body: "sheet", extents: SHEET_EXTENTS },
    hazard: false,
    score: 1,
    sliceEffect: "glitch",
    available: (p) => p > 0.35,
    weight: () => 1,
  },
  zip: {
    kind: "zip",
    // SVG-backed: a zippered folder. Extents follow the 128×100 art (the max
    // dimension spans 2×radius), slightly inset.
    visual: {
      fill: "#f2b93b",
      label: "ZIP",
      body: "image",
      src: zipSrc,
      extents: { hw: 0.97, hh: 0.76 },
    },
    hazard: false,
    score: 2,
    sliceEffect: "shred",
    available: (p) => p > 0.3,
    weight: () => 0.8,
  },
  photo: {
    kind: "photo",
    // PNG-backed: a polaroid. Extents follow the 220×256 art.
    visual: {
      fill: "#79c4f2",
      label: "PIC",
      body: "image",
      src: photoSrc,
      extents: { hw: 0.83, hh: 0.97 },
    },
    hazard: false,
    score: 2,
    sliceEffect: "halves",
    available: (p) => p > 0.2,
    weight: () => 0.9,
  },
  heart: {
    kind: "heart",
    visual: { fill: "#ff4d8d", label: "", body: "disc", extents: DISC_EXTENTS },
    hazard: false,
    grantsLife: true,
    score: 2,
    sliceEffect: "hearts",
    // A rare bonus kind that shows up once the game has warmed up.
    available: (p) => p > 0.25,
    weight: (p) => clamp((p - 0.25) * 0.4, 0, 0.18),
  },
  bomb: {
    kind: "bomb",
    visual: { fill: "#1a1a1a", label: "", body: "disc", extents: DISC_EXTENTS },
    hazard: true,
    score: 0,
    sliceEffect: "explosion",
    // Bombs only after the game warms up. The ramp is steeper and peaks
    // higher than before: late difficulty comes from speed + bomb frequency,
    // not from crowding the screen (the game caps simultaneous items).
    available: (p) => p > 0.1,
    weight: (p) => clamp((p - 0.1) * 0.45, 0, 0.25),
  },
  // Rare legendary artifact. It NEVER spawns through pickKind
  // (available/weight are 0) — the game launches it on its own rare, once-each
  // schedule (§Game.maybeSpawnLegend) and detonates a per-legend effect
  // (createLegendEffect) instead of the generic slice, so this KindDef only
  // exists so `KINDS[f.kind]` lookups resolve. The artifact texture + aura are
  // keyed per-legend in the renderer; `visual` here is just the fallback disc.
  legend: {
    kind: "legend",
    visual: { fill: "#f5c451", label: "", body: "disc", extents: DISC_EXTENTS },
    hazard: false,
    score: 10,
    sliceEffect: "burst",
    available: () => false,
    weight: () => 0,
  },
};

export const kindColor = (kind: FileKind): string => KINDS[kind].visual.fill;

/**
 * Pick a kind for a spawn, gated by progress and mode. Kinds whose `weight` is a
 * small fraction (hazards, bonus hearts) are treated as an absolute probability
 * rolled first; the rest share what remains by relative weight. Kids mode skips
 * hazards entirely. `allowHeart: false` skips the bonus-heart roll — the game
 * uses it to keep hearts from arriving in packs (one per batch + a cooldown).
 */
export function pickKind(
  progress: number,
  mode: GameMode,
  allowHeart = true,
): FileKind {
  const defs = Object.values(KINDS).filter(
    (d) => d.available(progress) && !(mode === "kids" && d.hazard),
  );

  // Special kinds (hazards + bonuses) are rolled as absolute probabilities.
  for (const d of defs) {
    if (d.kind === "heart" && !allowHeart) continue;
    if ((d.hazard || d.kind === "heart") && Math.random() < d.weight(progress)) {
      return d.kind;
    }
  }

  // Everything else: weighted pick over the common kinds.
  const common = defs.filter((d) => !d.hazard && d.kind !== "heart");
  const total = common.reduce((sum, d) => sum + d.weight(progress), 0);
  let r = Math.random() * total;
  for (const d of common) {
    r -= d.weight(progress);
    if (r <= 0) return d.kind;
  }
  return "pdf";
}
