# 0016. Testing strategy

- **Status:** Accepted
- **Track:** Cross-cutting
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0001

## Context and problem statement

Testing is a first-class concern (CLAUDE.md), but the budget is short and some surfaces
(webcam/gesture, rendering, performance) are impractical to automate. What do we test, with what
tooling, and how do we get high ROI from the architecture's seams? The PoC (`/lab/pdf-ninja`) shows
what is cheaply testable and what is not — notably that the sim is **not** input-deterministic.

## Decision drivers

- **First-class testing on a short budget** → spend effort where it catches the most real bugs.
- **Exploit the seams.** A mock `Renderer` (ADR 0004), a fake `PointerSource` (ADR 0008), and pure
  helpers let the game **logic** run headless — the PoC already ran a 500-run headless economy sim
  this way.
- **One runner across projects.**
- **CI-friendly, no webcam / GPU.**

## Considered options

- **Runner:** **Vitest** (chosen — Vite-native; the app uses Vite; fast, ESM/TS; jsdom for the web).
- **E2E:** a **thin Playwright smoke** (chosen) · none · a heavy suite.

## Decision

**Vitest is the single test runner** (Vite-native). The
pyramid, weighted to where the architecture makes tests cheap:

- **Pure logic (highest value):** the deterministic *helpers* — `segmentHitsCircle`, the apex/launch
  solve, `updateCombo`, `pickKind` weight distributions, cut-path/geometry (`pathTurn`,
  `clipPolylineToRect`), the One Euro filter and calibration homography (ADR 0007/0010). These are
  pure and fully testable today.
- **Headless sim:** drive the loop with a **fake `PointerSource`** (ADR 0008) against a mock/null
  `Renderer` (ADR 0004) to assert scoring/spawn/economy behaviour (as the PoC's econ-sim did).
- **Web component:** React Testing Library for the discrete-state screens (menu/HUD/records,
  ADR 0003) — **not** the game canvas.
- **E2E smoke (thin):** Playwright — app boots, a scripted **mouse** slice scores. Gesture E2E is
  out of scope (no camera in CI); it's covered by fake-source unit tests + manual play-testing.

**Determinism caveat (from the PoC).** The sim uses `Math.random` and is **not** input-deterministic;
"replay" is a **visual killcam** (recorded `Scene` snapshots), not an input replay. So *full*
reproducible-sim tests require **adding a seeded RNG** — the loop keeps the injectable seam for it
(ADR 0006), but we only pay for it if we decide such tests are worth it. Everything above needs no
seed. **Deliberately not automated:** rendered pixels (mock the renderer), real webcam/gesture and
frame-rate/perf (manual + the ADR 0009 spike). Command: `npm test`.

## Consequences

- **Good:** One runner; the pure helpers (the game's real complexity) test fast and headless; the
  econ-sim pattern is proven; a boot smoke guards the happy path.
- **Bad / trade-offs:** Full deterministic-sim tests aren't free (need a seed the PoC lacked); no
  automated gesture/visual/perf coverage (a manual gap we accept).
- **Follow-ups:** Add the web Vitest config (+ RTL, Playwright) and the **fake `PointerSource`** test
  helper; keep CLAUDE.md's Testing section current; decide per-case whether a seeded RNG is worth it.

## Research / open questions

- Grounded in the PoC seams (mock `Renderer`, fake `PointerSource`, pure helpers) and its headless
  econ-sim (`scratchpad/econ-sim2.mjs`, 500 runs/profile).
- Open (non-blocking): whether/where to add a seeded RNG for reproducible sims.
