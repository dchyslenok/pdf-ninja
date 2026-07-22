# Research: Game loop & simulation architecture

- **Feeds:** ADR [0006](../adr/0006-game-loop-and-simulation-architecture.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal

Decide how to structure the simulation inside the web engine layer so that gameplay is deterministic, testable, and smooth at any refresh rate, and buildable within a 24h hackathon. Cover the timestep strategy, the entity model, and how spawning/difficulty scales for a Fruit-Ninja-like slicing game.

## Questions to answer

- Fixed vs variable vs fixed-update+interpolated-render timestep — which, and why?
- Why does determinism matter for slice detection and automated tests?
- How do we survive tab-blur / huge frame deltas without a "spiral of death"?
- ECS vs simple OO/array-of-entities at our scope (a few dozen flying documents)?
- How do Fruit-Ninja-likes structure waves, spawn rate, and the difficulty curve?

## Options considered

- **Timestep:** (a) variable dt everywhere; (b) pure fixed timestep locked to render; (c) fixed-update accumulator with interpolated render.
- **Entity model:** (a) full ECS (e.g. bitecs/miniplex); (b) plain OO classes; (c) array/pool of plain data objects updated by free functions.
- **Spawning:** (a) constant Zen-style spam; (b) time-scaled continuous spawner; (c) discrete scripted waves with a difficulty ramp.

## Findings

**1) Timestep — use fixed-update + interpolated render.** The canonical reference is Gaffer On Games' *Fix Your Timestep!*: advance the simulation in a fixed `dt` (e.g. 1/120 s or 1/60 s) driven by an **accumulator**, and render by interpolating between the previous and current simulation state with `alpha = accumulator / dt` ([Gaffer](https://gafferongames.com/post/fix_your_timestep/)). The loop is driven by `requestAnimationFrame`, which hands you a high-resolution timestamp; you compute `frameTime = now - last`, add it to the accumulator, and drain it in fixed steps (`while (acc >= dt) { step(dt); acc -= dt; }`). This is exactly the structure Isaac Sukin documents for JS (`MainLoop.js`) and Aleksandr Hovhannisyan reproduces ([Sukin](https://isaacsukin.com/news/2015/01/detailed-explanation-javascript-game-loops-and-timing), [Hovhannisyan](https://www.aleksandrhovhannisyan.com/blog/javascript-game-loop/)).

- *Why not variable dt:* physics/motion become framerate-dependent and non-reproducible — a fast 144Hz machine and a throttled laptop diverge, and results change run to run. That breaks both fairness and tests.
- *Why not fixed-locked-to-render:* couples simulation rate to the monitor; on a 144Hz display you either over-simulate or stutter. Interpolated render decouples the two so motion is smooth at any refresh while the sim stays at a constant rate.

**Determinism matters for slice detection & tests.** A blade slice is a swept segment tested against document hitboxes *per fixed step*. With a fixed `dt` the set of steps between two blade samples is identical on every machine and every replay, so collision/slice outcomes are reproducible. This lets us write unit tests that feed a scripted sequence of blade points + spawns and assert exact hits/misses and score — no flaky timing. Keep the fixed step **decoupled from rendering and from wall-clock randomness** (seed the RNG) for full determinism.

**Tab-blur / large delta — clamp before accumulating.** `rAF` pauses in background tabs; on return `frameTime` can be seconds, producing hundreds of back-to-back steps — the *spiral of death* (sim can't finish a frame's steps before the next frame is due) ([Gaffer](https://gafferongames.com/post/fix_your_timestep/), [Sukin](https://isaacsukin.com/news/2015/01/detailed-explanation-javascript-game-loops-and-timing)). Two standard guards: (1) clamp the incoming frame time, `frameTime = Math.min(now - last, 250ms)`, before adding to the accumulator; (2) optionally cap steps-per-frame as a backstop. Also listen to `visibilitychange` and pause the loop on blur so a backgrounded game simply freezes rather than fast-forwards.

**2) Entity model — plain OO / array-of-entities, not ECS.** ECS pays off at thousands–millions of entities and cache-heavy workloads; sources agree OO is the right call for small-to-medium games and faster to build and debug ([Wikipedia: ECS](https://en.wikipedia.org/wiki/Entity_component_system), [ECS vs OOP](https://www.daydreamsoft.com/blog/ecs-vs-oop-in-large-scale-games-choosing-the-right-architecture-for-performance-and-scalability)). We have a few dozen flying documents — ECS would be architectural overhead we cannot justify in 24h. **Recommendation:** a flat `entities[]` array of plain objects/classes (`{pos, vel, rot, angVel, kind, sliced, alive}`) updated by a small set of systems-as-functions (`integrate`, `detectSlices`, `cull`). Use an **object pool** to avoid GC churn from constant spawn/destroy. This gives most of ECS's data-oriented cleanliness (data + free functions over it) with none of the framework cost.

**3) Spawning & difficulty — time-scaled continuous spawner with occasional waves.** Fruit-Ninja-likes ramp the *speed and frequency* of throws (and bomb probability) as the session progresses; Classic ramps gradually, Arcade ramps fast then plateaus (~max chaos by 30s) and even eases slightly near the end to give a strong finish, while Zen is constant spam ([FunHub guide](https://funhub1.com/blog/master-fruit-ninja-guide), [FN analytics](https://medium.com/@bowhowdy/balancing-fruit-fruit-ninja-mini-game-analytics-be9ceb7663b8)). Throws come in *waves* of 1–5 objects launched together on parabolic arcs. **Practical model:** drive difficulty from elapsed time `t`; interpolate a `spawnInterval` down (e.g. 1.4s → 0.5s), a `waveSize` up (1 → 4), an `upwardSpeed` up, and a `bombChance` up (0 → ~0.15), each clamped at a cap reached around 45–60s so the game stabilizes instead of becoming impossible. Launch objects from below the screen with randomized x, upward velocity, and gravity so they arc through the play area. Everything reads from one tunable difficulty table for easy balancing.

## Recommendation

- **Loop:** `requestAnimationFrame` + accumulator, **fixed `dt` = 1/120 s** for the sim, **interpolated render** with `alpha`. Clamp `frameTime` to 250 ms and pause on `visibilitychange`.
- **Determinism:** fixed step + seeded RNG; slice detection runs inside the fixed step so outcomes are reproducible and unit-testable via scripted input.
- **Entities:** flat `entities[]` of plain objects + pooling; systems as pure-ish functions. No ECS.
- **Spawning:** single time-driven spawner reading a difficulty table (spawn interval ↓, wave size ↑, speed ↑, bomb chance ↑), all capped ~45–60s. Waves of 1–5 objects on gravity arcs.

## Sources

- [Fix Your Timestep! — Gaffer On Games](https://gafferongames.com/post/fix_your_timestep/)
- [A Detailed Explanation of JavaScript Game Loops and Timing — Isaac Sukin (MainLoop.js)](https://isaacsukin.com/news/2015/01/detailed-explanation-javascript-game-loops-and-timing)
- [Performant Game Loops in JavaScript — Aleksandr Hovhannisyan](https://www.aleksandrhovhannisyan.com/blog/javascript-game-loop/)
- [Entity component system — Wikipedia](https://en.wikipedia.org/wiki/Entity_component_system)
- [ECS vs OOP in Large-Scale Games — Daydreamsoft](https://www.daydreamsoft.com/blog/ecs-vs-oop-in-large-scale-games-choosing-the-right-architecture-for-performance-and-scalability)
- [Master Fruit Ninja Guide — FunHub](https://funhub1.com/blog/master-fruit-ninja-guide)
- [Balancing Fruit — Fruit Ninja Mini Game Analytics — Andrew Saul](https://medium.com/@bowhowdy/balancing-fruit-fruit-ninja-mini-game-analytics-be9ceb7663b8)
