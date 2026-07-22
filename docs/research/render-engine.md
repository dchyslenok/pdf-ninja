# Research: Concrete render engine

- **Feeds:** ADR [0005](../adr/0005-concrete-render-engine.md), [0004](../adr/0004-render-layer-boundary.md), [0006](../adr/0006-game-loop-and-simulation-architecture.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal
Pick the concrete 2D rendering technology that implements the `GameRenderer` port for a Fruit-Ninja-style
game. It must hold 60 fps with many sprites plus particle/slice FX on a mid-range laptop *while* webcam
hand-tracking inference runs concurrently, integrate cleanly with React + Vite + TypeScript, and be
wrappable behind the thin swappable adapter that ADR 0004 mandates.

## Questions to answer
- Canvas2D vs WebGL: is there enough perf headroom to share the machine with inference?
- Which option ships the smallest bundle and best TypeScript/Vite DX for a 24h build?
- Does it have a mature, drop-in particle system for slice/juice FX?
- Does it stay out of the way of inference running in a Web Worker (no main-thread contention it forces)?
- Can it sit behind a thin `GameRenderer` adapter without leaking framework concepts?

## Options considered
- **Raw Canvas2D** — hand-rolled draw loop, no dependency.
- **PixiJS v8** — WebGL2/WebGPU 2D renderer, no game-logic opinions.
- **Phaser 3 / Phaser 4** — full 2D game engine (renderer + scenes + physics + input + audio).
- **Three.js** — WebGL/WebGPU 3D engine, usable for 2D via orthographic camera.

## Findings

Verified versions (July 2026): **PixiJS 8.19.x**, **Phaser 4.1 "Salusa"** (WebGL2 rewrite, released
Apr 2026) and legacy **Phaser 3.90**, **Three.js r185** (`three@0.185.1`).

| Option | Bundle (gzip, core) | WebGL/Canvas | Maturity/maintenance | License | Particle/FX support | TS support | DX (React+Vite, 24h) | Fit |
|---|---|---|---|---|---|---|---|---|
| **Canvas2D** | 0 KB | Canvas2D only (CPU compositing) | N/A (browser API) | — | None — build it yourself | Native DOM types | Trivial to start, but FX/perf work is all on you | Poor |
| **PixiJS v8** | ~150 KB, tree-shakeable | WebGL2 default + WebGPU + Canvas fallback | Very active (8.18/8.19 shipped Jun 2026) | MIT | First-class: `ParticleContainer` (~1M particles @60fps on M3), `@spd789562/particle-emitter` for v8 | Written in TS, excellent types | Imperative API, no framework lock-in; easy to mount in a React ref | **Best** |
| **Phaser 4** | Small w/ tree-shaking (ESM, all TS) but full engine is heavier | WebGL2 (new node-based renderer; WebGPU groundwork only) | Active but very new (4.0 Apr 2026) — young, thinner community answers | MIT | Built-in particle emitter + physics/scenes/input | Rewritten in TS | Opinionated engine (scene/game loop) fights ADR 0006's own loop and the thin adapter | Fair |
| **Phaser 3** | ~1 MB (monolithic, weak tree-shaking) | WebGL + Canvas fallback | Mature, huge ecosystem, but v3-era | MIT | Mature built-in particles | Good typings (community-maintained) | Same engine-owns-everything friction; large bundle | Fair |
| **Three.js** | ~155 KB | WebGL + WebGPU | Very active (r185) | MIT | No 2D game particle system out of the box | Ships types | 3D-first; 2D sprite/slice work is unnatural overhead | Poor |

**Perf headroom & inference:** the game shares CPU/GPU with hand-tracking inference. Canvas2D composites
on the CPU/main thread, so heavy sprite + particle counts contend directly with inference on the main
thread — the weakest headroom. WebGL2 engines (PixiJS, Phaser 4) offload compositing to the GPU, leaving
CPU budget for the render loop while inference runs in a Web Worker. PixiJS v8's `ParticleContainer`
(benchmarked at 1M particles / 200K sprites @60fps on an M3) gives by far the most margin for slice FX;
a mid laptop is well under that ceiling. None of these engines forces work onto the inference worker —
inference stays isolated in its own Worker and posts blade coordinates back to the render loop.

**React + Vite + TS:** PixiJS is a pure renderer with an imperative API — you mount a canvas into a React
ref, run your own loop, and never adopt `@pixi/react`. That is exactly what a thin `GameRenderer` adapter
(ADR 0004) wants: no framework concepts leak. Phaser wants to own the game loop, scenes, and input,
which duplicates and fights ADR 0006's simulation architecture and makes the adapter thicker.

## Recommendation
**PixiJS v8 (8.19.x).** It is a focused WebGL2 renderer (not a full engine), so it drops cleanly behind a
thin `GameRenderer` adapter without importing a competing game loop or scene system; its `ParticleContainer`
gives enormous perf headroom for slice/juice FX on a mid laptop while inference runs in a Worker; and its
~150 KB tree-shakeable bundle and native TS types make it the lowest-friction fit for React + Vite + TS in
a 24h build. **Fallback:** if a sprite/particle need is unexpectedly awkward in Pixi, drop to raw Canvas2D
behind the same adapter for the MVP (simplest, zero-dep, accept the perf ceiling); Phaser 4 is a distant
second only if we later want its batteries-included scene/physics tooling. Risk: PixiJS WebGPU is still
advised for non-production, so pin the **WebGL2** renderer explicitly.

## Sources
- [PixiJS v8 launches](https://pixijs.com/blog/pixi-v8-launches)
- [PixiJS Update — v8.16.0](https://pixijs.com/blog/8.16.0)
- [PixiJS Update — June 2026](https://pixijs.com/blog/june-2026)
- [PixiJS Renderers guide](https://pixijs.com/8.x/guides/components/renderers)
- [ParticleContainer — the new speed demon in PixiJS v8](https://pixijs.com/blog/particlecontainer-v8)
- [pixi-v8-particle-emitter (@spd789562)](https://github.com/spd789562/pixi-v8-particle-emitter)
- [Phaser 3 vs Phaser 4: what changed](https://phaser.io/news/2026/05/phaser-3-vs-phaser-4)
- [Phaser 4 renderer: faster, cleaner, built for modern games](https://phaser.io/news/2026/04/phaser-4-renderer-faster-cleaner-and-built-for-modern-games)
- [Phaser 4 released — GameFromScratch](https://gamefromscratch.com/phaser-4-released/)
- [three — npm](https://www.npmjs.com/package/three)
- [What's new in Three.js (2026)](https://www.utsubo.com/blog/threejs-2026-what-changed)
