# Spike: Gesture / hand-tracking in the browser

- **Feeds:** ADR [0009](../adr/0009-hand-tracking-library.md), [0010](../adr/0010-gesture-input-mapping-and-calibration.md)
- **Status:** Desk research done — live latency/FPS numbers pending a coded spike
- **Time-box:** ~3–4 h — run this **before** the game core; it is the highest-risk, most-differentiating piece.

## Goal

Decide the hand-tracking library from real numbers, not docs. Prove we can drive a "blade" from the
webcam at playable latency **while the game renders**, and know the fallback path if we can't.

## Questions to answer

- **Latency** — camera frame → landmark → on-screen blade position (ms)?
- **Frame rate** — inference FPS on a mid laptop; does it hold with the render loop running too?
- **Accuracy / jitter** — how noisy are the landmarks; what smoothing is needed (e.g. one-euro filter)?
- **Runtime** — WASM vs WebGL/WebGPU backend; bundle size; model load time; worker vs main thread.
- **Ergonomics** — one hand vs two; mirroring; how a "slice" reads from motion.
- **UX** — camera-permission flow; behaviour with no camera / permission denied.

## Candidates

- **MediaPipe Tasks Vision (HandLandmarker)**
- **TensorFlow.js Handpose / hand-pose-detection**
- (note any other worth a look)

## Method

- Minimal page: webcam → landmarks → dot following the index fingertip, over a moving target.
- Measure latency/FPS with the same instrumentation for each candidate on the same machine.
- Note DX and integration friction (does it play nicely with the render loop / a web worker?).

## Findings

> **These are desk figures** from official docs, npm metadata, and community reports (verified July 2026).
> They set expectations and rank the candidates; the coded spike must confirm the real **camera → landmark
> → on-screen** latency and sustained inference FPS *while the game render loop runs* on our target mid laptop.

### Comparison table (published sources, not yet machine-measured)

| Candidate | Approx latency / FPS (published) | Model size | Runtime / backend | Maintenance | DX |
|---|---|---|---|---|---|
| **MediaPipe Tasks Vision — `HandLandmarker`** (`@mediapipe/tasks-vision` **0.10.35**, updated Jul 2026) | Pixel-6 model inference **~17 ms CPU / ~12 ms GPU** per frame → desktop iGPU realistically **~30–60 FPS**; tracking-between-frames keeps latency low in `VIDEO`/`LIVE_STREAM` mode | `hand_landmarker.task` float16 **7.82 MB** (palm-detector + landmark model bundled); WASM+JS runtime ~2–3 MB | WASM (SIMD + threads) with **WebGL** GPU delegate via OffscreenCanvas; **WebGPU for vision tasks still an open feature request**, not shipped | **Actively maintained** by Google AI Edge; canonical/supported path | Clean async API (`createFromModelPath`, `detectForVideo(video, ts)`), TS types, runs in a **web worker** |
| **TF.js `hand-pose-detection`** (`@tensorflow-models/hand-pose-detection` **2.0.1**, last publish **Oct 2023**) — `mediapipe` runtime | Same underlying MediaPipe Hands model, so similar inference class, but goes through the **legacy** `@mediapipe/hands` **0.4.x** solution which Google has **deprecated** | ~6–12 MB depending on lite/full model | WASM+GPU via the old `@mediapipe/hands` solutions API (CDN `solutionPath`) | **Stale (~2.75 yr no release)**; wraps a **deprecated** MediaPipe Legacy Solution | Extra abstraction layer; needs `@tensorflow/tfjs-core` + the mediapipe CDN path |
| **TF.js `hand-pose-detection`** — `tfjs` runtime | Portable but **slower** than the MediaPipe/WASM path; more sensitive to backend choice (WebGL fastest, WASM+XNNPACK fallback for weak GPUs) | full/lite variants, similar range | Pure TF.js: **WebGL** (default) / **WASM** / experimental WebGPU backend | Same stale package; TF.js core itself still maintained | Backend juggling, warm-up cost; most flexible cross-device |

### Notes per question

- **Latency / FPS.** Published model inference is single-digit-to-~17 ms per frame on a *phone*; a mid laptop iGPU
  should clear 30 FPS comfortably and often hit 60. The real risk is **contention** — hand inference and the game's
  canvas/physics render loop competing for GPU/main-thread time. This is exactly what the coded spike must measure;
  desk numbers cannot.
- **WASM vs WebGL/WebGPU.** Tasks Vision runs WASM (SIMD+threads) for the graph and a **WebGL** delegate for GPU
  inference via OffscreenCanvas. **WebGPU is not yet available for MediaPipe vision tasks** (still a tracked feature
  request as of early 2025), so don't design around it for the hackathon. GPU delegate needs a cross-origin-isolated
  page (COOP/COEP headers) to unlock WASM threads — a deploy detail to verify against our nginx config.
- **Bundle & model size.** Runtime code ~2–3 MB + a **7.82 MB** model download on first load. Host the `.task`
  file ourselves (or let it cache from Google's CDN) and show a one-time "loading hand tracking…" state.
- **Model load time.** The heavy part is WASM init + model fetch/compile; it can jank the main thread. Mitigation:
  do it in a **web worker** and gate the game behind a short loader.
- **Main-thread vs web-worker.** Tasks Vision **can run entirely in a web worker** (proven pattern; note a historical
  iOS-17 OffscreenCanvas quirk). For a smooth game this is the preferred architecture: worker does capture→inference,
  posts landmarks to the main thread which owns rendering.
- **Jitter & smoothing.** Raw landmarks jitter frame-to-frame. Standard fix is a **1€ (one-euro) filter** on the
  driving point (index fingertip / palm centroid): adaptive low-pass that smooths when still and stays responsive when
  fast. Good starting constants: **`min_cutoff ≈ 1.0 Hz`, `beta ≈ 0.007`** (lower `min_cutoff` = less jitter at rest,
  higher `beta` = less lag when slicing fast). ~30 lines of JS; no dependency needed.
- **One hand vs two.** Set **`numHands: 1`** for the blade — searching for a second hand wastes cycles. Two-hand
  (dual blade) is a stretch goal, not v1.
- **Mirroring.** Webcam feed must be **horizontally mirrored** (selfie view) so the on-screen blade tracks the user's
  hand intuitively; flip the video via CSS/`ctx.scale(-1,1)` and flip the landmark x accordingly (`x' = 1 - x`).
- **Slice gesture.** Simplest reliable signal is **fingertip velocity** (distance travelled between smoothed frames) —
  fast swipes cut, slow moves don't. Avoids fragile per-frame pose classification; leave open/closed-hand detection as
  optional polish.
- **Camera-permission / no-camera UX.** `getUserMedia` requires a **secure context** (our HTTPS deploy is fine;
  `localhost` also counts) and an explicit user gesture. Handle three states: (1) **granted** → gesture mode;
  (2) **denied / dismissed** → toast + auto-fall back to mouse/touch; (3) **no camera / unsupported / worker+SIMD
  unavailable** → mouse/touch. Never hard-block the game on the camera.

## Recommendation

**Pick: MediaPipe Tasks Vision `HandLandmarker` (`@mediapipe/tasks-vision`).** It is the actively maintained, Google-supported
path (0.10.35, updated **July 2026**), has a clean typed async API, runs in a **web worker**, and ships one bundled
7.82 MB model with low published per-frame latency. The TF.js `hand-pose-detection` alternative is effectively a wrapper
over the **deprecated** legacy `@mediapipe/hands` solution and has had **no release since Oct 2023** — for a 24-hour build
we don't want to bet the signature feature on a stale abstraction. (Keep the `tfjs`-runtime backend only as a mental
fallback if a target device can't run the WASM/WebGL delegate; it is more portable but slower.)

**Architecture to prototype in the spike:**
1. Web worker: `getUserMedia` → `HandLandmarker.detectForVideo` in `VIDEO` mode, `numHands: 1`, GPU delegate.
2. Post the index-fingertip point to the main thread; apply a **1€ filter** (`min_cutoff 1.0`, `beta 0.007`).
3. Main thread owns render; derive "slice" from **smoothed fingertip velocity**. Mirror the coordinate space.
4. Serve cross-origin-isolated (COOP/COEP) so WASM threads/GPU are available; verify against our nginx image.
5. Instrument **camera→blade latency** and **inference FPS with the render loop running** — the numbers this doc defers.

**Fallback-to-mouse plan (must exist before gesture mode ships):** the game is built **input-agnostic** — the blade
consumes a single normalized `{x, y}` + velocity stream. Gesture mode and **mouse/touch** (`pointermove`) both feed that
same stream, so mouse control is the always-available default and the source of truth for gameplay. Gesture is a
progressive enhancement layered on top: if the camera is denied, absent, the model fails to load, or FPS is unplayable,
we silently drop to pointer input with a small "gesture unavailable — using mouse" notice. This guarantees a shippable,
demoable game even if the webcam path underperforms on the demo machine.

## Sources

- [MediaPipe Hand landmarks detection guide (Google AI Edge)](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker) — model architecture, Pixel-6 latency (~17 ms CPU / ~12 ms GPU), tracking-between-frames, 21 landmarks.
- [Hand landmarks detection guide for Web / JS (Google AI Edge)](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js) — `@mediapipe/tasks-vision` API, `numHands`, `VIDEO`/`LIVE_STREAM` modes.
- [`@mediapipe/tasks-vision` on npm](https://www.npmjs.com/package/@mediapipe/tasks-vision) — version 0.10.35 (updated Jul 2026), actively maintained.
- [`hand_landmarker.task` float16 model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) — measured Content-Length 7,819,105 bytes (~7.82 MB).
- [WebGPU support for Vision Tasks · MediaPipe issue #5826](https://github.com/google-ai-edge/mediapipe/issues/5826) — WebGPU not yet available for vision tasks; currently WebGL via OffscreenCanvas.
- [Running `@mediapipe/tasks-vision` in a web worker (ankdev.me)](https://ankdev.me/blog/how-to-run-mediapipe-task-vision-in-a-web-worker) — worker offload pattern.
- [tasks-vision in Web Workers / iOS 17 OffscreenCanvas · MediaPipe issue #5292](https://github.com/google-ai-edge/mediapipe/issues/5292) — worker + OffscreenCanvas caveat.
- [`@tensorflow-models/hand-pose-detection` on npm](https://www.npmjs.com/package/@tensorflow-models/hand-pose-detection) — version 2.0.1, last publish Oct 2023 (stale).
- [tfjs-models hand-pose-detection README](https://github.com/tensorflow/tfjs-models/blob/master/hand-pose-detection/README.md) — MediaPipe vs tfjs runtimes; MediaPipe runtime depends on `@mediapipe/hands` (legacy solution).
- [3D Hand Pose with MediaPipe and TensorFlow.js (TensorFlow Blog)](https://blog.tensorflow.org/2021/11/3D-handpose.html) — MediaPipe (WASM+GPU) vs tfjs runtime trade-offs, lite/full models.
- [1€ Filter (Casiez, Roussel, Vogel)](https://gery.casiez.net/1euro/) — adaptive low-pass smoothing; `min_cutoff`/`beta` tuning.
