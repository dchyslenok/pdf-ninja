/**
 * Legendary artifacts — rare bonus items (sacred scrolls, seals, cursed memos)
 * that fly up mid-run. Unlike files they are never sliced into halves: catching
 * one detonates a signature effect and pays out instantly (+10, or −10 for the
 * Joker). Each legend can appear at most once per run (§Game.maybeSpawnLegend).
 *
 * Artifacts are auto-discovered from `src/assets/legends/` by filename, so
 * adding one is a pure drop-in — no code change. Name an image
 * `<slug>.<effect>.<ext>`:
 *
 *   master-scroll.golden.svg → id "master-scroll", golden glow, +10
 *   shadow-seal.violet.svg   → id "shadow-seal", violet wave, +10 ("Shadow Seal")
 *   cursed-memo.joker.svg     → id "cursed-memo",  Joker,       −10
 *
 * `effect` is one of LEGEND_EFFECTS; a missing/unknown segment defaults to
 * `confetti` (+10). The slug is the stable once-per-run key and a title-cased
 * display name. An empty folder simply yields no legends (feature dormant).
 */

/** The five signature explosion styles. `joker` is the −10 trickster. */
export const LEGEND_EFFECTS = [
  "golden", // regal gold flash + sunburst rays
  "violet", // violet burst + a fullscreen wave ripple
  "confetti", // festive multi-colour paper shower
  "fireworks", // layered radial firework bursts
  "joker", // the −10 trickster: sickly, unsettling
] as const;

export type LegendEffect = (typeof LEGEND_EFFECTS)[number];

export interface LegendDef {
  /** Stable slug — the once-per-run key and texture key. */
  id: string;
  /** Title-cased display name derived from the slug. */
  name: string;
  /** Resolved asset URL (bundled by Vite). */
  src: string;
  effect: LegendEffect;
  /** Points on catch: +10 for a legend, −10 for the Joker. */
  score: number;
}

const DEFAULT_EFFECT: LegendEffect = "confetti";
const GOOD_SCORE = 10;
const JOKER_SCORE = -10;

const isEffect = (s: string): s is LegendEffect =>
  (LEGEND_EFFECTS as readonly string[]).includes(s);

/** `ada-lovelace` / `ada_lovelace` → "Ada Lovelace". */
const titleCase = (slug: string): string =>
  slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/**
 * Derive a legend's identity from its filename (see the module header). Pure —
 * the unit tests pin the slug/effect/score rules here, away from the glob.
 */
export function parseLegendFilename(
  filename: string,
): Pick<LegendDef, "id" | "name" | "effect" | "score"> {
  const base = filename.split("/").pop() ?? filename;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base; // drop the extension
  const parts = stem.split(".");

  let effect = DEFAULT_EFFECT;
  let slug = stem;
  const last = parts[parts.length - 1]?.toLowerCase() ?? "";
  if (parts.length >= 2 && isEffect(last)) {
    effect = last;
    slug = parts.slice(0, -1).join(".");
  }

  return {
    id: slug.toLowerCase(),
    name: titleCase(slug),
    effect,
    score: effect === "joker" ? JOKER_SCORE : GOOD_SCORE,
  };
}

// Auto-discover artifacts at build time. `eager` + `?url` gives us `path → URL`
// with no async import, so LEGENDS is ready synchronously at module load.
const modules = import.meta.glob("../assets/legends/*.{png,jpg,jpeg,webp,svg}", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

/** Every discovered legend, deduped by id and stably ordered. */
export const LEGENDS: LegendDef[] = Object.entries(modules)
  .map(([path, src]) => ({ ...parseLegendFilename(path), src }))
  .filter((l, i, arr) => arr.findIndex((x) => x.id === l.id) === i)
  .sort((a, b) => a.id.localeCompare(b.id));

const byId = new Map(LEGENDS.map((l) => [l.id, l] as const));

export const getLegend = (id: string): LegendDef | undefined => byId.get(id);

export const LEGEND_IDS: string[] = LEGENDS.map((l) => l.id);
