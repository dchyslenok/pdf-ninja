# 0009. Hand-tracking library

- **Status:** Accepted
- **Track:** Gesture
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0003, 0008

## Context and problem statement

The signature feature is hand/gesture control via webcam. Which library gives usable accuracy
and latency **in the browser while the game renders** (ADR 0005/0006)? This was the highest-risk
decision — and the working PoC (`/lab/pdf-ninja`, `src/tracking/HandTracker.ts`) now serves as the
validating spike: it ships this stack and plays well. The tracker sits behind the `HandTracker`
`PointerSource` (ADR 0008), so the rest of the game is insulated and the mouse blade stays a full
fallback.

## Decision drivers

- **Latency & FPS under load.** Inference must keep up (~30 fps landmarks) *while* Pixi renders
  and the loop runs — perceived blade lag kills the feature.
- **Landmark quality.** We need a stable fingertip for the blade and a reliable palm-open / fist /
  punch signal for gestures (ADR 0010) — i.e. full 21-point landmarks, not a bounding box.
- **Self-contained & robust.** Prefer serving model + runtime as static assets (no inference
  server, resilient offline/first-load); actively maintained; main target browsers.
- **Main-thread budget.** Must not starve the game loop.

## Considered options

- **MediaPipe Tasks Vision — `HandLandmarker` (`@mediapipe/tasks-vision`) (chosen; shipped in the
  PoC)** — 21 landmarks/hand, WASM fileset + GPU delegate, `detectForVideo()` on a video frame.
- **TensorFlow.js `hand-pose-detection`** — wraps the same MediaPipe model but adds the TF.js
  runtime and extra layers. Rejected.
- **`@mediapipe/hands` (legacy Solutions API)** — superseded by Tasks Vision. Rejected.
- **Handtrack.js / bounding-box detectors** — no fingertip/pinch landmarks. Rejected.

## Decision

Adopt **MediaPipe Tasks Vision `HandLandmarker`** (`@mediapipe/tasks-vision`, the PoC uses
`0.10.14`) with the **GPU delegate**, `runningMode:"VIDEO"`, the `hand_landmarker` (float16) model,
running against the webcam `<video>` (`getUserMedia({facingMode:"user"})`, secure context). The
**index fingertip (landmark 8)** drives the blade; palm-open/fist/punch drive gestures (ADR 0010).
The `HandTracker` implements the `PointerSource` interface (ADR 0008); on any `start()` failure
(camera denied, model/network down) the app falls back to `MousePointer` — a zero-logic-change
switch.

Grounded in the PoC, with two deliberate choices:

- **Run inference on the main thread on its *own* `requestAnimationFrame` loop**, separate from the
  game loop, caching the latest result so the game's `read()` never blocks. This is proven
  sufficient in the PoC — **no Web Worker needed** (a worker/OffscreenCanvas is a fallback only if a
  target device struggles). Guard `detectForVideo` with a `video.currentTime` change check (it needs
  strictly-increasing timestamps). Throttle inference on menus (~15 Hz); run every frame in
  gameplay.
- **Self-host the model + WASM from our own origin.** The PoC loads them from CDNs
  (jsDelivr + `storage.googleapis.com`) and flags that as a first-load/offline pitfall — we improve
  on it by vendoring the assets for offline-demo reliability and CSP.

## Consequences

- **Good:** Best-in-class in-browser hands with full landmarks for blade + gestures; fully
  client-side (camera frames never leave the browser — a privacy invariant); main-thread + separate
  rAF is proven to hold up; isolated behind ADR 0008 so risk is contained.
- **Bad / trade-offs:** Adds WASM + model weight to the download (self-hosting trades CDN caching for
  reliability); GPU is shared with the renderer (watch contention, ADR 0005); poor lighting degrades
  accuracy — mitigated by calibration (ADR 0010) and the mouse fallback; the strictly-increasing
  timestamp requirement is an easy footgun.
- **Follow-ups:** Vendor the model/WASM (the PoC's CDN load is the one thing we change); tune the
  tracker confidence for fast swipes (ADR 0010 lowers presence/tracking to ~0.3); revisit a worker
  only if a device can't hold frame rate.

## Implementation note (2026-07-10)

The first implementation ships the model + WASM **from CDN** (jsDelivr `@mediapipe/tasks-vision@0.10.14/wasm`
and the GCS `hand_landmarker` float16 bucket), i.e. it keeps the PoC's loading and **defers the vendoring**
decided above. Rationale: for the hackathon demo the CDN path is zero-friction and the deploy target has
network; vendoring adds ~15 MB to the image and a small build/serve change for no demo-visible gain. No CSP
change is needed either way (Tasks-Vision's default build needs no cross-origin isolation). Vendoring stays
the accepted target — revisit if we need offline reliability or a CSP that restricts `connect-src`.

## Research / open questions

- Grounded in the working PoC (`src/tracking/HandTracker.ts`): `HandLandmarker` @ `tasks-vision
  0.10.14`, GPU delegate, VIDEO mode, landmark 8, main-thread rAF with cached results, menu throttle,
  left-to-right two-hand slot assignment.
- Open (non-blocking): exact vendored-asset hosting + cache headers; whether any target device needs
  a worker.
