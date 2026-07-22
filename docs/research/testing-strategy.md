# Research: Testing strategy

- **Feeds:** ADR [0016](../adr/0016-testing-strategy.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal

Define one testing approach across web, backend and the hard-to-test parts (gesture/vision, render/physics, fps budget) that is genuinely testable yet pragmatic for a 24-hour hackathon. The bar is "high quality where it protects the demo", not "100% coverage everywhere". Pick concrete, currently-maintained (July 2026) tools per layer and name the minimum test set to build first.

## Questions to answer

- Unit/integration runner: Vitest or Jest for a Vite + TS web app and an Express + TS backend?
- What game logic can be made pure and unit-tested (physics, slice intersection, scoring, difficulty, input normalization)?
- E2E: which flows matter, and how do we run them against the Docker container?
- How do we test the gesture pipeline **without a real camera** and deterministically?
- How do we measure and gate an fps / frame-time budget?
- How do we test the backend (routes, zod validation) against a real Postgres?
- What coverage expectation is realistic for a hackathon?

## Options considered

- **Runner:** Vitest 4.x vs Jest 30.x. Jest needs `ts-jest`/babel and ESM workarounds; Vitest reuses the Vite config/transform pipeline, is ESM/TS-native, and is the 2026 default recommendation for new Vite projects. Vitest also runs fine for the Node/Express side.
- **E2E:** Playwright vs Cypress. Playwright has multi-browser, a built-in `request` API client, trace viewer, and a fake-camera path via Chromium flags — better fit for both UI flows and the webcam feature.
- **Gesture testing:** (a) real webcam — non-deterministic, CI-hostile; (b) feed a `.y4m` video via Chromium `--use-file-for-fake-video-capture` — real but flaky, Chrome-only, still runs live inference; (c) **mock at the input-abstraction boundary** — inject a scripted landmark stream. Chose (c) as primary, (b) as a thin smoke test.
- **Backend DB:** Testcontainers (throwaway Postgres per run) vs the existing `compose.yml` db vs an in-memory fake. Testcontainers gives isolation without hand-managed state; the compose db is the zero-setup fallback.

## Findings

### Runner — Vitest (web + backend)
Vitest **4.1.10** is current (4.1 shipped Mar 2026, aligned with Vite 8; 5.0 is in beta — stay on 4.x). Use it for both projects: web with `environment: 'jsdom'` (or `happy-dom`) + `@testing-library/react` for components; backend with the default `node` environment. One runner, one mental model, one coverage tool (`vitest --coverage`, v8 provider).

### What to unit-test — pure game logic
Design the simulation as pure functions so tests need no canvas, no RAF, no camera. High-value units:
- **Projectile/physics math** — `step(state, dt)`: gravity, position/velocity integration; deterministic given a fixed `dt`.
- **Slice / segment intersection** — does blade segment `(p0→p1)` cross a document's hitbox/polygon this frame? Table-driven cases (hit, miss, tangent, endpoint-on-edge).
- **Scoring & combos** — points, multi-slice combos, streak decay.
- **Difficulty curve** — spawn rate / speed as a function of elapsed time or score; assert monotonicity and clamps.
- **Input normalization** — raw landmark (mirrored, 0..1) → game-space blade point + velocity; smoothing (e.g. one-euro filter) as a pure transform over a frame array.

### E2E — Playwright
Playwright **1.60** (May 2026, Chromium 147). Test the golden path: **menu → play (scripted input) → game over → submit score → leaderboard shows it**. Drive input through the mock landmark hook (see below), not a real mouse-slice, so the run is deterministic. Run against the shipped artifact: `docker compose up --build` (serves on `:8080`) and point `webServer`/`baseURL` at `http://localhost:8080`, so E2E exercises the same container CI/deploy builds.

### Testing the gesture pipeline without a camera
Put a seam in the input layer (per ADR 0008): the game consumes a `LandmarkSource` that emits `{landmarks, timestamp}` frames. In production it wraps MediaPipe `@mediapipe/tasks-vision` **0.10.35** (HandLandmarker); in tests inject a **scripted/recorded landmark stream** (a JSON array of frames captured once from a real hand, or synthesized swipe paths). This tests smoothing, normalization, gesture→slice mapping, and the game's reaction **deterministically and camera-free**. Keep one optional Playwright smoke test using Chromium `--use-fake-ui-for-media-stream` + `--use-file-for-fake-video-capture=swipe.y4m` to prove the real getUserMedia→MediaPipe wiring loads — but gate the game logic on the mocked stream, not this.

### Performance — fps / frame-time budget
Budget: **≥ 55 fps (frame time ≤ ~18 ms) on a mid laptop**, gesture end-to-end latency target ≤ ~100 ms (from the gesture spike). Measure in a Playwright run: instrument the loop to record per-frame `performance.now()` deltas into a buffer, run ~10 s of scripted play, read the array via `page.evaluate`, assert p95 frame time and dropped-frame count. Additionally micro-bench the hot pure functions with `vitest bench`. Gate softly: fail CI only on a large regression (e.g. p95 > 25 ms), warn otherwise — real fps varies by CI hardware.

### Backend — routes + zod + real Postgres
Two layers: (1) **unit** the zod schemas (valid/invalid payloads → parse result) — fast, no I/O. (2) **integration** with Supertest against the Express app bound to an ephemeral port, hitting a real Postgres from **Testcontainers `@testcontainers/postgresql` 12.x** (migrations applied in `beforeAll`, truncate between tests). If Docker-in-CI is awkward, fall back to the existing `compose.yml` db via `DATABASE_URL`. Mock Google OAuth token verification at the boundary (inject a fake verifier) so auth-guarded routes are testable without real Google.

### Test pyramid

| Layer | Tool | What |
|---|---|---|
| Unit (game) | Vitest 4.1 | physics/`step`, slice intersection, scoring/combo, difficulty curve, input normalization + smoothing |
| Unit (backend) | Vitest 4.1 | zod schema validation, pure helpers |
| Component (web) | Vitest + @testing-library/react | menu / HUD / leaderboard render + interactions |
| Integration (backend) | Vitest + Supertest + Testcontainers Postgres 12 | route → validation → DB, with mocked OAuth verifier |
| Gesture (deterministic) | Vitest, scripted landmark stream via `LandmarkSource` seam | smoothing, gesture→slice mapping, game reaction |
| Perf | Playwright + Performance API (+ `vitest bench`) | p95 frame time / dropped frames over 10 s scripted play |
| E2E | Playwright 1.60 vs `:8080` container | menu → play → game over → score submit → leaderboard; 1 fake-camera smoke test |

## Recommendation

**Stack:** Vitest 4.1 (both projects) + @testing-library/react + Supertest + @testcontainers/postgresql 12 + Playwright 1.60; v8 coverage. Enforce testability by making the input layer a `LandmarkSource` seam and the simulation a set of pure functions.

**Build first (minimum set), in order:**
1. Pure game-logic units: slice/segment intersection, `step` physics, scoring — these protect the core mechanic and are cheap.
2. Input normalization + smoothing over a scripted landmark stream (unblocks camera-free gesture testing).
3. Backend: zod validation units + one Supertest integration test for `POST score` and `GET leaderboard` against Testcontainers Postgres.
4. One Playwright golden-path E2E against the `:8080` container.
5. Perf harness (p95 frame time) once the loop is stable — warn-only gate at first.

**Coverage expectation (hackathon):** no global % gate. Aim ~80% on the pure game-logic and validation modules (where bugs silently break scoring/data), best-effort elsewhere; rely on the single E2E + perf check for integration confidence. Keep CI fast (< ~2 min) so tests actually get run during the 24 h.

## Sources

- [Vitest 4.1 release](https://vitest.dev/blog/vitest-4-1.html) · [Vitest blog](https://vitest.dev/blog) · [vitest on npm](https://www.npmjs.com/package/vitest) · [Vitest runner comparisons](https://vitest.dev/guide/comparisons.html)
- [Playwright release notes](https://playwright.dev/docs/release-notes) · [Playwright 1.60 (May 2026)](https://currents.dev/posts/pw-1.60.0) · [Playwright browsers](https://playwright.dev/docs/browsers)
- [Fake video capture with Playwright](https://daviddalbusco.com/blog/fake-video-capture-with-playwright/) · [Simulating webcam access in Playwright](https://medium.com/@sap7deb/simulating-webcam-access-in-playwright-testing-web-apps-with-mocked-media-stream-and-device-f403dbbcb166) · [Inject webcam data via Y4M (Mar 2026)](https://medium.com/@bshet768/dynamically-inject-webcam-data-in-playwright-tests-using-y4m-d96fdea2545c)
- [@mediapipe/tasks-vision on npm](https://www.npmjs.com/package/@mediapipe/tasks-vision)
- [@testcontainers/postgresql on npm](https://www.npmjs.com/package/@testcontainers/postgresql) · [Testcontainers for Node.js — PostgreSQL](https://node.testcontainers.org/modules/postgresql/)
- [Node.js testing 2026: Jest vs Vitest vs Supertest](https://www.hirenodejs.com/blog/nodejs-testing-jest-vitest-2026) · [JS testing frameworks 2026 (TestDino)](https://testdino.com/blog/javascript-testing-frameworks)
