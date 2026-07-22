# Research: Physics & slice detection

- **Feeds:** ADR [0007](../adr/0007-physics-and-slice-detection.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal
Decide how flying documents move through the air (custom ballistic math vs. a physics engine) and how the blade cutting them is detected. The bias is toward the simplest approach that ships a polished Fruit-Ninja-style demo within a 24h hackathon while staying testable.

## Questions to answer
- Do we need a physics engine (Matter.js, Planck.js/Box2D, Rapier) for the projectile arcs, or is hand-rolled ballistic motion enough?
- What are the trade-offs in bundle size, complexity, determinism, and testability?
- How do Fruit-Ninja clones detect a slice, and what is the simplest robust algorithm for us?
- How do we detect fast swipes (no tunnelling) and combos (multiple objects cut in one swipe)?
- What keeps the core logic as pure functions (ties to ADR 0016 testing)?

## Options considered
- **Physics engine (Matter.js / Planck.js / Rapier2d):** full rigid-body simulation with collisions, constraints, restitution.
- **Custom ballistic motion:** per-object `pos += vel*dt; vel.y += g*dt`. No inter-object collisions — objects are independent parabolas, exactly what Fruit Ninja does.
- **Slice detection:** blade trail as a polyline of recent pointer/hand samples; per-frame segment-vs-circle (or segment-vs-AABB) intersection against each object; optional swipe-speed threshold; combo = count of objects intersected during one continuous swipe.

## Findings

**Projectile motion — engine comparison (verified July 2026):**

| Option | Bundle (min / gzip) | Maintenance | Determinism | Fit for our need | Overkill? |
|---|---|---|---|---|---|
| **Custom ballistic** | ~0 KB (a few lines) | ours | Fully deterministic (fixed-`dt` integrator) | Perfect — arcs are independent parabolas, no object-object collisions | No |
| **Matter.js 0.20.0** | ~83 KB / ~26 KB | Low — last release ~2024, effectively stalled | Not guaranteed deterministic across runs | Works but adds a solver we never use | Yes |
| **Planck.js (`planck` 1.5.0)** | ~140 KB / ~35 KB | Active (published ~2026) | Box2D-style, more deterministic than Matter | Box2D port; heavier API for zero real collisions | Yes |
| **Rapier2d (WASM)** | hundreds of KB WASM | Active, fastest | Cross-platform deterministic | Massive perf we don't need for ~10 objects | Very |

We never simulate stacking, resting contacts, or object-object collisions — only "launch, arc, fall off-screen." A physics engine buys nothing here and costs bundle size, an async/WASM init step (Rapier), a fixed-timestep integration loop we'd write anyway, and harder unit testing. Custom motion is a handful of pure functions.

**Slice-detection algorithm (how Fruit-Ninja-likes do it):**
- **Blade trail** = ring buffer of the last N pointer/hand samples (e.g. 6–12), drawn as a fading polyline (the "swoosh").
- **Hit test** per frame: for each active object, test each recent trail segment against the object's collision shape. Objects are round-ish, so **segment-vs-circle** (distance from circle centre to the segment ≤ radius) is the standard, cheap, robust test; AABB is the fallback for boxy shapes. Testing *segments* (not just the current point) prevents tunnelling on fast swipes — the classic Fruit Ninja fast-swipe fix.
- **Swipe-speed threshold:** only count a cut if pointer speed over the segment exceeds a minimum, so slow drags / resting the hand don't slice. Speed = segment length / dt.
- **Combo detection:** count distinct objects whose shapes intersect the trail during one continuous swipe (pointer-down to pointer-up, or one gesture stroke); ≥2 → combo, award bonus. Just a set of object IDs hit before the swipe ends.
- **Testability (ADR 0016):** `segmentCircleIntersect(a, b, center, r)`, `swipeSpeed(a, b, dt)`, `integrate(obj, dt, g)`, and combo counting are all **pure functions** — trivially unit-tested with fixed inputs, no canvas/DOM. The webcam/pointer layer just feeds sample points into these.

## Recommendation
- **Projectile motion:** hand-rolled ballistic motion with a fixed-timestep integrator (gravity + initial velocity per object, no inter-object collisions). No physics engine. Keep integration in a pure `integrate(state, dt)` function; accumulate real frame time into fixed steps for determinism and stable replay/tests.
- **Slice detection:** blade trail as a short polyline of recent samples; per-frame **segment-vs-circle** intersection against each object, gated by a **swipe-speed threshold**; combo = number of distinct objects intersected within one swipe. All hit-test/geometry/motion logic lives in pure functions for unit testing.
- Revisit an engine only if a future feature genuinely needs collisions (e.g. debris that piles up) — not needed for the demo.

## Sources
- [matter-js on GitHub](https://github.com/liabru/matter-js) / [npm](https://www.npmjs.com/package/matter-js) (v0.20.0) — bundle size from the [Bundlephobia API](https://bundlephobia.com/package/matter-js@0.20.0): ~83 KB min, ~26 KB gzip.
- [planck on npm](https://www.npmjs.com/package/planck) (v1.5.0, active) / [Planck.js site](https://piqnt.com/planck.js/) — Box2D port.
- [Rapier / Dimforge](https://rapier.rs/docs/user_guides/javascript/getting_started_js/) and [2D physics benchmarks](https://napejs.org/benchmark.html) — WASM engine, fastest but heavyweight.
- [Baeldung — Circle / line-segment collision detection](https://www.baeldung.com/cs/circle-line-segment-collision-detection) — the segment-vs-circle math.
- [collidingScopes/fruit-ninja (webcam hand-tracking web clone)](https://github.com/collidingScopes/fruit-ninja) and [Building the Fruit Ninja Game](https://developers-codex.hashnode.dev/slicing-through-code-how-i-built-fruit-ninja) — trail-polyline + segment intersection + fast-swipe handling in practice.
