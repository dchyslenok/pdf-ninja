# 0008. Input abstraction layer

- **Status:** Accepted
- **Track:** Web
- **Priority:** P1
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0004, 0006

## Context and problem statement

Mouse and webcam gesture must both drive the same **blade**. The signature feature is gesture
control (ADR 0009/0010), but we must build and test without a webcam, and the game logic must
not care which device is producing the blade. How do we abstract input so sources are
interchangeable? This ADR is grounded in the working PoC (`/lab/pdf-ninja`,
`src/tracking/PointerSource.ts`), whose input seam is proven.

## Decision drivers

- **Device-agnostic game logic.** Slice detection (ADR 0007) should consume one blade stream,
  never DOM events or tracker landmarks directly.
- **Pointer as dev path & fallback.** Development, CI, and no-camera users need a mouse blade
  behaviourally interchangeable with the gesture blade.
- **Simple, per-frame pull.** The loop reads input once per frame (ADR 0006); no cross-thread
  buffering.
- **Carry gestures, not just a point.** Palm-open (bullet-time), fist, and punch must ride the
  same stream (ADR 0010).

## Considered options

- **A unified `PointerSource` interface the loop pulls once per frame (chosen)** — as in the PoC.
- **Game reads DOM / tracker directly** — couples logic to devices; can't test headless; can't
  swap mouse↔gesture. Rejected.
- **Two separate code paths (a mouse game and a gesture game)** — duplicated, divergent
  behaviour and double the tuning. Rejected.
- **A timestamped sample *buffer* drained by a fixed step** — considered, but the loop is
  variable-timestep (ADR 0006) and pulls once per frame, so a buffer adds nothing. Rejected.

## Decision

A single **`PointerSource`** interface, exactly as proven in the PoC:

```ts
interface PointerSource {
  readonly kind: "hand" | "mouse";
  start(): Promise<void>;
  read(): NormalizedPoint[];   // latest slots; MUST be called exactly once per frame
  stop(): void;
}

type NormalizedPoint = {
  x: number; y: number;        // 0..1, already un-mirrored to match the preview
  present: boolean;
  palmOpen?: boolean; fist?: boolean; punch?: boolean;  // gesture flags (ADR 0010)
  gesture?: string;            // one-frame easter-egg trigger
};
```

Key properties (all from the PoC):

- **Normalized `0..1` coordinates, not world coordinates.** The game maps them to canvas pixels
  trivially (`tx = x·width`), so there is **no viewport transform** and no dependency on renderer
  internals (ADR 0004).
- **No timestamp, no speed on the sample.** The game stamps each point with `performance.now()`
  when it appends to the blade trail and **derives speed** from consecutive timestamps for the
  slice-speed gate (ADR 0007). Keeping the source dumb makes all sources identical to the game.
- **Per-frame pull, no buffer.** `read()` returns the latest cached slots and **must be called
  exactly once per frame** — `punch`/`gesture` are **consumable one-frame triggers** cleared on
  read. The array is a **fixed set of slots** (1 solo, 2 for two-swords); an absent hand is a slot
  with `present:false`, so downstream code never special-cases hand count.
- **`kind` is used only for balance** (the PoC halves the focus-drain in hand mode); mechanics are
  input-agnostic.

Implementations: **`HandTracker`** (ADR 0009), **`MousePointer`** (Space→`palmOpen`, click→`punch`,
`pointerleave`→`present:false`), and **`CalibratedPointer`** — a **decorator** that wraps an
already-started source and applies the reach calibration (ADR 0010), so calibration composes with
any source without the game knowing. For headless tests (ADR 0016) a **fake/scripted
`PointerSource`** replays a canned point stream — the same seam that makes the loop testable.

## Consequences

- **Good:** Game logic is fully input-agnostic; mouse dev/fallback and gesture share one path and
  one tuning; calibration and tests slot in as a decorator / fake source; coordinate mapping is a
  single multiply; no buffering machinery.
- **Bad / trade-offs:** The "call `read()` exactly once per frame" contract is load-bearing
  (consumable triggers) — a second read drops a punch; the fixed-slot array must be sized up front
  for two-swords; gesture flags couple the sample shape to ADR 0010's gesture set.
- **Follow-ups:** ADR 0009 implements `HandTracker`; ADR 0010 defines the calibration decorator,
  smoothing, mirroring, and the gesture flags; ADR 0016 adds the scripted source.

## Research / open questions

- Grounded in the working PoC (`src/tracking/PointerSource.ts`, `MousePointer.ts`, `HandTracker.ts`,
  `calibration.ts` `CalibratedPointer`).
- Open (non-blocking): whether the scripted test source needs to replay gesture flags too — decide
  when writing input tests (ADR 0016).
