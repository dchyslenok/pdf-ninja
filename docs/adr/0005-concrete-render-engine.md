# 0005. Concrete render engine

- **Status:** Accepted
- **Track:** Web
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0004

## Context and problem statement

ADR 0004 defines a swappable `GameRenderer` port. Which rendering technology implements it?
**Rich visual effects are a core pillar of this product** — juicy slices, particle bursts,
glowing blade trails, shaders/filters, additive blend modes — so the engine must deliver those
at 60 fps, *and* it must coexist with concurrent webcam hand-tracking inference (ADR 0009),
keep good DX for a fast build, and fit the port (be a *renderer*, not a framework that owns the
loop/state).

## Decision drivers

- **Effects are the pillar.** Batched sprites, particle systems, filters/shaders, blend modes,
  and glow/trail effects at 60 fps are what makes the demo shine — this needs **WebGL**, not
  CPU-rasterized Canvas2D.
- **Build on the target platform from day one.** Effects should be designed on the engine we
  ship, not retrofitted after a Canvas2D prototype (which would force a rewrite).
- **Fits the port (ADR 0004).** Must be a renderer, leaving the loop/state to ADR 0006.
- **Concurrency with webcam inference.** Hand tracking (ADR 0009) also uses the GPU; we must
  budget and measure contention, not assume the GPU is free.
- **DX & ecosystem** for particles/filters; bundle size is a secondary concern given the payoff.

## Considered options

- **PixiJS v8 — WebGL 2D renderer (chosen)** — fast batched 2D, a mature effects ecosystem
  (`pixi-filters`, blend modes). It's a *renderer*, not a game framework, so it slots cleanly
  behind the port. The PoC pins `preference:"webgl"` (WebGPU is a later option to evaluate).
- **Canvas2D** — zero-dep and simplest, but its effects ceiling (no shaders, weak particle
  perf, CPU-bound) is too low for a product whose pillar *is* effects; choosing it would force a
  mid-project rewrite. Still useful as a trivial mock/test renderer behind the port (ADR 0016).
- **Phaser** — full game framework; wants to own the loop and state, conflicting with ADR
  0004/0006. Rejected.
- **Three.js** — 3D engine; overkill for a 2D slicer. Rejected.

## Decision

**Adopt PixiJS v8 (WebGL) as the render engine from the start**, implemented as the `Renderer`
adapter behind ADR 0004's port and drawing the plain per-frame `Scene`. The proven PoC shape:

- **Sprite pooling** — a grow-on-demand `Pool<T>` with a per-frame cursor for files, halves,
  spark/glow particles, and score pops; objects are re-assigned, never created on the hot path.
- **Texture baking** — every kind + particle shape is drawn once with `Graphics`/`Text` and
  captured via `generateTexture` (PoC `BAKE_R=64`); sprites scale by `radius/BAKE_R`. Image-backed
  kinds load via `Assets.load` with **graceful fallback to the procedural sheet**.
- **Effects via `pixi-filters`** — `AdvancedBloomFilter` on a **dedicated glow layer** (not the
  whole scene), plus `ShockwaveFilter`/`ColorMatrixFilter` for hits and `GodrayFilter`/
  `ZoomBlurFilter` for the menu. Screen-space effects are derived purely from the `Scene`.
- **`backgroundAlpha:0`** so the DOM webcam preview shows through in hand mode; DPR via
  `resolution + autoDensity` (ADR 0004). Pixi is bundled (self-hosted), not CDN-loaded.

We choose the target platform up front — rather than Canvas2D-first — because effects are central
and cheaper to build right on WebGL than to port later. **GPU contention with the hand-tracking
delegate (ADR 0009) is a managed risk, not a reason to avoid WebGL:** the PoC ran inference on the
**main thread on its own rAF** (separate from the render loop) and it held up, with only a menu-time
inference throttle (~15 Hz); a Web Worker/OffscreenCanvas or WASM delegate is a fallback if a target
device struggles, alongside particle-budget caps. (Interpolation, if any, is the loop's concern —
ADR 0006, still open; the PoC uses none.)

## Consequences

- **Good:** A high visual ceiling from day one (the product's pillar); no mid-project rewrite; a
  mature particle/filter ecosystem; still behind the port, so headless-testable (Canvas2D/mock
  stand-in) and replaceable as insurance (ADR 0004).
- **Bad / trade-offs:** Larger bundle and more API surface than Canvas2D; the GPU is shared with
  inference, so contention must be watched (ADR 0009); WebGL context-loss handling is needed; a
  **HiDPI pitfall** — `pixi-filters` shockwave/zoom params are in *physical* pixels and must be
  multiplied by `renderer.resolution` or HiDPI gets a half-size effect (PoC `PixiRenderer.ts`).
- **Follow-ups:** Build the Pixi adapter + an FPS/frame-time overlay; **benchmark Pixi with the
  webcam pipeline running** and record numbers in `docs/research/`; keep the effects budget tuned;
  evaluate WebGPU later (PoC ships WebGL).

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`, `src/render/PixiRenderer.ts`): `pixi.js@8` +
  `pixi-filters`, `preference:"webgl"`, `backgroundAlpha:0`, `Pool<T>` sprite pooling, texture
  baking at `BAKE_R=64`, bloom on a glow layer, and the HiDPI resolution-scaling of filter params.
- Open (to benchmark, non-blocking): measured frame budget of Pixi **plus** MediaPipe inference
  on target hardware, whether any device needs inference off the main thread, and WebGPU vs WebGL.
