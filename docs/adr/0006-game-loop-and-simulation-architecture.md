# 0006. Game loop and simulation architecture

- **Status:** Proposed (open — PoC-grounded leaning below; finalize alongside implementation)
- **Track:** Web
- **Priority:** P1
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0004, 0005

## Context and problem statement

How is the simulation structured inside the engine layer — timestep, entity model, and how it
drives the `Renderer` (ADR 0004)? The loop must stay smooth under variable frame times (webcam
inference load, GC), survive tab switches without a catch-up burst, and — crucially — support
the game's **time-based juice**: a difficulty ramp, bullet-time, hit-stop, and a death slow-mo.
Full input-determinism is **not** required: "replay" is a **visual killcam** (recorded frames),
not an input replay (ADR 0007/0016), so we don't need a fixed-step deterministic core to get it.

## Decision drivers

- **Time-scale juice.** Difficulty ramp, bullet-time, hit-stop, and death slow-mo should fall out
  of *one* mechanism, without distorting trajectories.
- **Smoothness & robustness.** Motion must look right under jitter; a slow frame or tab switch
  must not cascade.
- **Simplicity.** A hackathon-sized sim — plain data and ordered steps, not a full ECS.
- **Determinism is a non-goal** (the killcam doesn't need it) — but we keep time/RNG injectable so
  a seed can be *added* later if we want reproducible tests (ADR 0016).

## Considered options

- **Variable timestep on `rAF` + a four-clock time-scale model (chosen leaning)** — as proven in
  the PoC; time-scaling gives ramp/bullet-time/hit-stop/slow-mo for free.
- **Fixed-timestep + accumulator + interpolated render** ("Fix Your Timestep") — textbook for
  determinism + refresh-rate independence, but the PoC didn't need it: it adds prev/curr
  interpolation bookkeeping and an accumulator footgun for benefits (input-determinism) we don't
  require. Reserve it only if reproducible physics tests become a hard requirement.
- **Fixed timestep, no interpolation** — deterministic but stutters when refresh and `dt` don't
  divide evenly.

## Decision

> **Open decision.** The direction below is our PoC-grounded leaning, not a committed choice —
> exact clamps, the system set/order, and whether to add a seed are expected to change during
> implementation. This ADR stays `Proposed`.

Leaning: a **variable-timestep loop on `requestAnimationFrame`, outside React** (ADR 0003), with a
time-scale model rather than a fixed step:

1. Each tick, `dt = min((now − last)/1000, 1/30)` — the only clamp guards tab-away spikes; **no
   accumulator, no render interpolation** (so ADR 0004 needs no interpolated view).
2. **Four clocks** (PoC `Game.ts`): real `dt` → **world** `wdt = dt·timeScale` (×`HIT_STOP_SCALE
   ≈0.12` during hit-stop) → **effective** `edt = wdt·speedRamp` (used inside physics/spawn) →
   **replay** `dt·REPLAY_SPEED`. Blade spring, focus meter, and the death countdown run on **real
   dt**; physics, spawning, effects, and combo run on **world dt**. This single trick implements the
   difficulty ramp, bullet-time, hit-stop, and death slow-mo *without* distorting launch arcs
   (spawns are solved from an apex, so they're time-scale invariant — ADR 0007).
3. The **only fixed substep** is the blade spring, sub-stepped at `1/240` for stability (ADR 0007).

**Simulation model:** plain arrays, **not** an ECS — `files`, `effects`, `pops`, `blades`. Systems
are ordered method calls in `frame()`: read pointer (once) → update bullet-time → update blade →
spawn/punch → `step()` (integrate + lifetime) → `collide` → update combo → advance effects/pops →
build `Scene` + `render`. Spawning uses a single `progress = min(elapsed/RAMP_TIME, 1)` on world
time driving staggered smoothstep windows (speed, spawn interval, batch) with soft caps
(`MAX_LIVE`, `MAX_BATCH`).

**RNG/determinism:** the PoC uses `Math.random` directly and is **not** input-deterministic; that's
acceptable because the killcam records `Scene` snapshots (deep-cloned, replayed at `REPLAY_SPEED`),
not inputs. We keep the seam to inject a seeded RNG later **iff** we decide we want reproducible
sims for tests (ADR 0016).

**Lifecycle:** start/stop tied to mount, not to React renders; the `dt` clamp absorbs tab-away
gaps.

## Consequences

- **Good:** Simple (no accumulator/interpolation machinery); the four-clock model yields ramp +
  bullet-time + hit-stop + slow-mo from one mechanism; robust to jitter/tab-away via the `dt` clamp.
- **Bad / trade-offs:** Not input-deterministic, so reproducible physics tests would require adding
  a seed (deferred to ADR 0016); variable `dt` means every integrator must be time-scale invariant
  (the apex-solved launch is); no interpolation, so visual smoothness rides on `rAF` cadence (fine
  in the PoC).
- **Follow-ups:** ADR 0007 owns the integrator + slice test run inside `step()`; ADR 0008 feeds the
  once-per-frame pointer read; ADR 0016 decides whether to add a seed for deterministic tests.

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`): `Game.ts` (`frame`, the four clocks, `step`,
  spawn ramp), `replay.ts` (the killcam ring buffer), and GAME-CORE.md §§1–5.
- Open: final `dt` clamp and per-window ramp constants; whether to add a seeded RNG — decide during
  implementation.
