# 0010. Gesture to input mapping and calibration

- **Status:** Accepted
- **Track:** Gesture
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0008, 0009

## Context and problem statement

Given hand landmarks from the tracker (ADR 0009), how do we turn them into a responsive, natural
blade behind the `HandTracker` `PointerSource` (ADR 0008) — choosing the blade point, smoothing
the jitter without adding lag, mirroring, activation gestures, mapping the reachable region to the
play field, and handling dropouts? This ADR is grounded in the working PoC
(`/lab/pdf-ninja`, `src/tracking/HandTracker.ts`, `OneEuroFilter.ts`, `calibration.ts`), whose
gesture feel is proven; the constants below are its values.

## Decision drivers

- **Low latency *and* low jitter.** Raw landmarks are noisy; naive smoothing adds lag that ruins
  fast swipes — we need both, plus a small lead to counter residual lag.
- **Full-field reachability without fatigue**, and the reach plane **tilts** relative to the sensor,
  so a per-axis box drifts at the corners.
- **Natural (mirrored) control**; robust to 1–2 frame tracking dropouts.
- **Deterministic mapping** — mapping + filtering are pure functions replayable in tests (ADR 0016).

## Considered options

- **Blade point:** index **fingertip** (chosen) · palm center · midpoint.
- **Smoothing:** **One Euro filter + a short lead** (chosen — adaptive, low lag) · EMA · Kalman.
- **Activation:** **always-on blade + gesture flags** (chosen — no pinch-to-engage) · pinch-to-arm.
- **Field mapping:** **DLT homography** (chosen — corrects the tilted reach plane) · axis-aligned
  reach box (drifts at corners) · raw full-frame (fatiguing).

## Decision

- **Blade point & mirroring:** the **index fingertip (landmark 8)**, mirrored — mirroring is **two
  coupled halves**: `x → 1 − x` in code **and** CSS `scaleX(-1)` on the preview (change one only and
  controls invert). A per-frame **cover-crop remap** maps landmarks (normalized to the full camera
  frame) into the `object-fit:cover` visible region so the cursor sits on the previewed finger.
- **Smoothing:** a **One Euro filter** with `minCutoff ≈ 1.2`, `beta ≈ 0.85` (cutoff =
  `minCutoff + beta·|velocity|`). **`beta` runs hot on purpose:** filter lag during a violent swing
  cuts the measured path's corners (another way a visually-hit file survives), and hot beta costs
  nothing at rest. A short **latency lead** (`≈0.045 s`, output led by the filter's own smoothed
  derivative, clamped `0..1`) counters residual lag without overshooting the cut radius on reversals.
- **Activation = always-on blade + gesture flags** (no pinch to engage): `palmOpen` (four non-thumb
  fingers extended, ratio test, 3-frame debounce) → **bullet-time**; `fist` → **cut-inhibit**;
  `punch` = a held fist whose wrist→middle-MCP span balloons `≥1.35×` within ~240 ms, held ≥110 ms,
  wrist drift ≤1.1 spans, 700 ms cooldown (depth inferred from on-screen span — no depth camera).
- **Dropout handling:** a **presence grace (~80 ms)** keeps reporting the last tip through a 1–2
  frame miss; past grace, presence drops, gestures clear, and the **One Euro filters reset** so
  re-acquire *snaps* rather than sweeps (the game mirrors this by snapping its blade spring, ADR
  0007). This complements the tracker's lowered presence/tracking confidence (~0.3) for fast swipes.
- **Reach calibration = a DLT homography, not a reach box.** Mandatory on first hand start when no
  saved mapping exists (versioned `localStorage["pdfninja:calib3"]`; a version bump forces
  recalibration). Capture 5 dwell points (center + 4 corners) + a verify step; solve a homography
  (h8 pinned to 1, 8×8 Gauss-Jordan with partial pivoting) sending captured corners → screen corners,
  **eased outward** (`≈0.04`) so play needs less stretch than calibration. Guards: spans ≥ 0.2,
  strictly-convex quad, non-singular → else identity fallback. Applied per-frame by the
  **`CalibratedPointer` decorator** in the tracker's output space (post-mirror, post-cover, post-1€),
  so it composes with any source (ADR 0008).
- **Easter-egg gestures** ride the **same landmark frame (no second model)** — thumbsUp / fingerGun /
  peace / wave / still + a two-hand heart — each **hold-to-confirm (~0.6 s) + cooldown (~2.5 s)** to
  survive false positives (a fist resembles a punch wind-up). Emitted as the consumable `gesture`
  flag (ADR 0008).

## Consequences

- **Good:** Responsive, natural, low-fatigue control that lands fast swipes; the homography fixes
  corner drift a box can't; dropouts don't produce phantom sweeps; mapping + filter are pure and
  unit-testable; gesture recognition reuses the same landmarks (cheap).
- **Bad / trade-offs:** Several interacting knobs (`minCutoff`/`beta`/lead, presence grace, tracker
  confidence, slice-speed gate ADR 0007) must be tuned **together**; calibration is a **mandatory**
  first-run step (with a verify) — friction we accept for accuracy; gesture false-positives need the
  hold+cooldown discipline; homography needs a convex, well-spread capture or it falls back to
  identity.
- **Follow-ups:** Co-tune the knobs on target hardware; version the calibration store and migrate on
  bump; replay-test mapping+filter with the scripted source (ADR 0016); keep the gesture set behind
  hold-to-confirm.

## Research / open questions

- Grounded in the working PoC (`src/tracking/HandTracker.ts`, `OneEuroFilter.ts`, `calibration.ts`):
  One Euro `1.2/0.85`, lead `0.045 s`, presence grace `80 ms`, homography calibration, palmOpen/fist/
  punch, easter-egg gestures.
- Open (tuning, non-blocking): final knob values per hardware; whether to persist multiple calibration
  profiles; predictive extrapolation beyond the current lead.
