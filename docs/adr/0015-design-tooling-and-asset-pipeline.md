# 0015. Design tooling and asset pipeline

- **Status:** Accepted
- **Track:** Design
- **Priority:** P1
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0001

## Context and problem statement

Design is a separate project (ADR 0001) producing document-themed shapes/sprites and product
branding. How are those assets **authored**, in what **format**, and how are they **handed to the
Web project** without coupling the two builds — while staying crisp on any DPI, small to download,
and theme-able? The working PoC (`/lab/pdf-ninja`) shows the pragmatic answer is **procedural-first**.

## Decision drivers

- **Procedural-first is cheapest and sharpest.** Most game shapes + particles can be drawn in code
  and **baked once to a GPU texture**, which is crisp at any DPI, tiny in bytes, and needs no artist.
- **Real art only where it earns it.** Branding, menu layers, and a few document kinds want authored
  vector/raster or AI-generated art — but must **degrade gracefully** if an asset is missing.
- **Decoupled projects (ADR 0001).** `design/` must not sit inside `web/`'s build graph.
- **Theme-able**, small download, hackathon speed + the "AI-built" story.

## Considered options

- **Procedural-first (bake code-drawn shapes to textures) + authored/AI art as the exception
  (chosen)** — the PoC approach.
- **Author every sprite in a vector tool** — crisp but slow to produce and heavier to ship; wasteful
  for shapes a few lines of `Graphics` draw. Rejected as the default.
- **PNG/WebP raster-only** — loses crispness and theming. Rejected.

## Decision

**Procedural-first.** Game kinds and particles are drawn once with Pixi `Graphics`/`Text` and
captured via `generateTexture` (PoC bakes at `BAKE_R=64`; sprites scale by `radius/BAKE_R`) — no
authored asset needed for most of them. Kinds are a **data registry** (`KINDS` with
`available(progress)`/`weight(progress)`), so new content is a **data entry, not a code branch**, and
each kind's `extents` is the single source of truth for "stay-on-the-artwork" geometry (cut hot-edge,
bleed — ADR 0007). **SFX are synthesized** (no binary audio).

**Authored / AI art is the exception, with fallback.** Where real art earns it — branding, menu
layers (the PoC's `art/*.svg`), and image-backed kinds (`zip.svg`, `photo.png`) — author it as **SVG**
in a vector tool (source of truth in `design/`) or generate it with AI, run an **`optimize` step**
(SVGO; WebP for perf-critical raster), and **commit web-ready assets** (e.g. `public/` /
`src/assets/`), consumed via Vite. Image kinds load via `Assets.load` **with graceful fallback to
the procedural sheet** if the asset fails. Icons use `currentColor` for theming.

This keeps `design/` and `web/` **decoupled** (ADR 0001): `design/` owns sources + the export script;
`web/` consumes committed outputs — no cross-project build. Sprites are drawn from baked textures
(ADR 0005), so there is no per-frame SVG cost.

## Consequences

- **Good:** Most visuals cost nothing to produce and are crisp + tiny (baked textures); real art is
  isolated and fails soft; a new kind is a data entry; projects stay decoupled; theming via
  `currentColor`.
- **Bad / trade-offs:** Procedural art has a ceiling — anything painterly needs authored/AI assets;
  committed exports can drift from sources (manual export step) and add repo weight; the bake step +
  `extents` must be kept in sync with the art.
- **Follow-ups:** Stand up `design/` (the ADR 0001 follow-up) for the authored/AI pieces + an
  `optimize` script; keep the `KINDS` registry + `extents` as the content seam; introduce a sprite
  atlas only if batched draws demand it (ADR 0005).

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`): texture baking in `src/render/PixiRenderer.ts`
  (`BAKE_R=64`, `generateTexture`), the `KINDS` data registry + `extents` in `src/game/kinds.ts`,
  image-kind fallback, `art/*.svg` menu layers, synthesized SFX.
- Open (non-blocking): which document kinds warrant authored/AI art vs procedural; Figma vs Inkscape
  as the vector source of truth — decide when `design/` is stood up.
