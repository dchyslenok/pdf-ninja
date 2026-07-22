# Research: Input abstraction layer

- **Feeds:** ADR [0008](../adr/0008-input-abstraction-layer.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal

Define one internal "blade pointer" signal that the game consumes, fed by pluggable
input sources (mouse, touch, webcam gesture) that are swappable and testable. Rendering,
physics, and slicing should never know which device is driving the blade.

## Questions to answer

- Does the browser already unify mouse + touch (+ pen) so we don't write three code paths?
- What is the minimal normalized signal every source must emit?
- How do we normalize coordinates across canvas resize, device pixel ratio (DPR), and a
  mirrored ("selfie") webcam?
- When several sources are live at once, which one wins?
- What is the smallest TS shape that keeps sources swappable and unit-testable?

## Options considered

1. **Separate handlers per device** (mouse listeners + touch listeners + gesture loop, each
   poking game state directly). Rejected: triple the code, hard to test, no single source of truth.
2. **Pointer Events for mouse/touch/pen only**, gesture bolted on separately. Better, but
   still two consumption paths in the game.
3. **One normalized `BladePointer` fed by interchangeable `InputSource`s** (recommended).
   Pointer Events collapses mouse/touch/pen into a single browser source; the gesture tracker
   is just one more source emitting the same normalized signal. The game reads only `BladePointer`.

## Findings

**Mouse + touch + pen are already unified by the browser.** The Pointer Events API
(`pointerdown`/`pointermove`/`pointerup`, plus `pointerType`, `pressure`, coalesced events)
is a hardware-agnostic superset of mouse events with wide modern-browser support. A single
`pointermove` handler on the canvas covers mouse, touchscreen, and stylus — no separate touch
code path needed. So we only ever write **two** sources: one `PointerInputSource` (browser) and
one `GestureInputSource` (webcam). Use `element.setPointerCapture(e.pointerId)` so a fast swipe
that leaves the canvas keeps streaming.

**The gesture source is just another source.** MediaPipe Hand Landmarker already returns landmark
`x,y` as fractions of the frame (0..1), independent of camera resolution. We pick one landmark
(index-fingertip #8), treat "hand present / fingertip tracked" as the `down` state, and compute
velocity by differencing successive normalized positions over their timestamps. That is exactly the
same signal shape a pointer produces — so gesture plugs into the identical interface.

**The normalized signal.** Every source emits the same event: normalized position in `0..1`
(origin top-left of the play area), an `active`/down flag, a timestamp, and optionally velocity
(the consumer can also derive velocity itself). Keeping coordinates in `0..1` means sources never
know pixels, canvas size, or DPR — normalization happens once, at the edges.

```ts
// One normalized sample, produced by every source.
export interface BladeSample {
  x: number;        // 0..1, left→right of play area
  y: number;        // 0..1, top→bottom of play area
  active: boolean;  // pressed / hand-tracked (blade "on")
  t: number;        // performance.now() ms — for velocity & arbitration
}

// A swappable, testable source. Emits normalized samples; owns its own listeners.
export interface InputSource {
  readonly id: string;              // "pointer" | "gesture" | "replay" (tests)
  start(emit: (s: BladeSample) => void): void;
  stop(): void;
}

// The single consumer the game reads. Holds current pos + derived velocity.
export interface BladePointer {
  readonly x: number;               // px in canvas space (denormalized on read)
  readonly y: number;
  readonly vx: number;              // px/ms
  readonly vy: number;
  readonly active: boolean;
  readonly source: string | null;   // which source last won
  update(s: BladeSample): void;      // arbitration + velocity happen here
}
```

**Mapping each source → `BladeSample`:**

| Source | position | active | velocity | timestamp |
|---|---|---|---|---|
| Pointer (mouse/touch/pen) | `(e.clientX-rect.left)/rect.width`, same for y | buttons down / touch contact (`pointerdown`→true, `pointerup`→false); mouse hover can stay active | derived by `BladePointer` | `e.timeStamp` |
| Gesture (webcam) | landmark #8 `x`,`y` (already 0..1) | hand detected & fingertip confident | derived | `performance.now()` |
| Replay (tests) | scripted array | scripted | derived | scripted |

**Coordinate-space normalization** (the only place pixels/DPR/mirroring exist):
- **Resize:** sources emit `0..1`; on read, `BladePointer` multiplies by the *current* canvas
  CSS size (`getBoundingClientRect()`), so window/canvas resizes need no source changes.
- **DPR:** size the canvas backing store to `cssSize * devicePixelRatio` and `ctx.scale(dpr,dpr)`
  once; game logic then works in CSS pixels. Normalized `0..1` is DPR-independent by construction.
- **Mirrored webcam:** the selfie feed is flipped horizontally for display, so flip the gesture x:
  `x = 1 - landmark.x`. (Also mirror the drawn `<video>` with `transform: scaleX(-1)` so the visual
  matches.) Do this inside `GestureInputSource` only; downstream code stays mirror-agnostic.

**Arbitration when multiple sources are live: last-active wins.** Each incoming `BladeSample`
carries a source id and timestamp; `BladePointer.update` accepts the newest sample and records its
source. If the current owner goes `active:false` (mouse up / hand lost), the next active sample from
any source takes over. This is stateless, needs no priority config, and matches user intent
(whatever they just moved is what they mean). Optional debounce (~150 ms) prevents flicker if two
sources jitter simultaneously. For a 24 h build this is the simplest correct rule.

## Recommendation

Build **one `BladePointer` consumer fed by `InputSource` plugins** emitting a normalized
`BladeSample` (`x,y` in 0..1, `active`, `t`). Ship two real sources — `PointerInputSource`
(covers mouse + touch + pen via Pointer Events, with pointer capture) and `GestureInputSource`
(MediaPipe fingertip, x mirrored) — plus a scripted `ReplayInputSource` for tests. Normalize
coordinates only at the edges: sources produce `0..1`; `BladePointer` denormalizes to CSS pixels
using the live canvas rect, with DPR handled once on the canvas. Arbitrate with **last-active-wins**.
Velocity is derived in `BladePointer` from successive samples, so slice detection has one code path
regardless of input device.

## Sources

- [Pointer events — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events)
- [PointerEvent — MDN](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent)
- [Pointer Events — W3C spec](https://w3c.github.io/pointerevents/)
- [Pointing the way forward — Chrome for Developers](https://developer.chrome.com/blog/pointer-events)
- [Unifying Touch and Mouse with Pointer Events — SitePoint](https://www.sitepoint.com/unifying-touch-and-mouse-with-pointer-events/)
- [MediaPipe Hand Landmarker (normalized 0..1 landmarks) — mediapipe.readthedocs.io](https://mediapipe.readthedocs.io/en/latest/solutions/hands.html)
- [MediaPipe Hand & Face tracking in JavaScript — sanderdesnaijer.com](https://www.sanderdesnaijer.com/blog/mediapipe-hand-face-tracking)
