import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { GestureId } from "../game/events";
import { OneEuroFilter } from "./OneEuroFilter";
import type { NormalizedPoint, PointerSource } from "./PointerSource";

// MediaPipe ships its WASM runtime and model weights as static assets. We pull
// them from the public CDN/storage buckets so there is nothing to vendor.
// Pin the WASM version to the installed @mediapipe/tasks-vision package.
const WASM_BASE =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// Tracking confidence. At MediaPipe's defaults (0.5) a fast swipe often drops
// the hand mid-motion — the blur makes the tracker unsure and it declares the
// hand gone, which is exactly when the player is cutting. Lower presence /
// tracking thresholds keep the lock through the blur; initial detection stays
// at the default so we don't hallucinate hands that aren't there. (The game
// additionally bridges the dropouts that still happen — see BRIDGE_MS in
// Game.ts.)
const MIN_DETECTION_CONFIDENCE = 0.5;
const MIN_PRESENCE_CONFIDENCE = 0.3;
const MIN_TRACKING_CONFIDENCE = 0.3;

// Landmark index 8 is the tip of the index finger — that's our blade tip.
// See MediaPipe hand landmark topology. (Alternative: Pose Landmarker wrist
// landmarks for whole-arm swipes — https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker)
const INDEX_FINGER_TIP = 8;

// Open-palm ("bullet time") gesture. A finger counts as extended when its tip
// is meaningfully farther from the wrist than its PIP joint; an open palm is
// all four non-thumb fingers extended. Distance ratios are scale/rotation
// invariant, so this works anywhere in the frame.
const WRIST = 0;
const FINGER_PIP_TIP: ReadonlyArray<readonly [number, number]> = [
  [6, 8], // index
  [10, 12], // middle
  [14, 16], // ring
  [18, 20], // pinky
];
const PALM_EXTEND_RATIO = 1.15; // tip/PIP wrist-distance ratio to count as extended
const PALM_DEBOUNCE = 3; // consecutive detection frames to flip the gesture

// Punch ("smash") gesture: a fist thrust AT the camera. Depth is read from the
// hand's on-screen size — the wrist→middle-MCP span balloons as the fist
// approaches the lens — so no depth camera is needed.
//
// To fire, ALL of these must hold (each guards a distinct false positive):
//  - span samples are collected ONLY while the fist is closed, and the history
//    resets the moment it opens — so collapsing an open palm into a fist
//    mid-gesture can't smuggle palm-era samples into the growth window;
//  - the fist must have been held for PUNCH_MIN_FIST_MS before triggering — a
//    fist that has *just* formed (noisy transition frames) can't fire;
//  - the span must grow by PUNCH_GROWTH within PUNCH_WINDOW_MS;
//  - the wrist must stay roughly in place: lateral travel over the window may
//    not exceed PUNCH_MAX_DRIFT hand-spans. A real punch is size growth with
//    little x/y translation; a hand swiping across the frame is the opposite.
const MIDDLE_MCP = 9;
const FIST_CURL_RATIO = 1.05; // tip/PIP ratio below this = finger curled
const PUNCH_GROWTH = 1.35; // span must grow 35%…
const PUNCH_WINDOW_MS = 240; // …within this window…
const PUNCH_MIN_FIST_MS = 110; // …inside a fist already held this long
const PUNCH_MAX_DRIFT = 1.1; // max wrist travel over the window, in hand-spans
const PUNCH_COOLDOWN_MS = 700; // refractory period between punches

// 1€ filter knobs (normalized coords, seconds). Low minCutoff kills jitter while
// the hand hovers; beta loosens the cutoff during fast swipes so the blade keeps
// up. Retune these to trade steadiness against lag. Beta is tuned high on
// purpose: filter lag during a violent swipe cuts the measured path's corners —
// another way a "visually hit" file survives — while jitter at rest is governed
// by minCutoff alone, so a hot beta costs nothing when hovering.
const MIN_CUTOFF = 1.2;
const BETA = 0.85;

// Forward prediction: camera exposure + inference + the 1€ filter stack up to
// roughly 2–3 camera frames of latency, which players read as the cursor
// trailing the finger mid-swipe. Lead the filtered tip by its own SMOOTHED
// velocity (the filter's derivative estimate — near zero while hovering, so
// this costs no jitter at rest) over a small horizon. Keep the horizon short:
// too long and direction reversals overshoot past the blade's cutting radius.
const LEAD_S = 0.045;

// Camera resolution request. Many devices default getUserMedia to 640×480,
// which both starves the landmark model of pixels and (being 4:3) maximizes
// the cover-crop mismatch on wide screens. `ideal` degrades gracefully on
// cameras that can't provide it.
const CAM_WIDTH = 1280;
const CAM_HEIGHT = 720;

// Keep reporting the last tip for a short grace period after detection drops, so
// a one- or two-frame miss doesn't blink the blade out.
const PRESENCE_GRACE_MS = 80;

// Easter-egg gesture recognition (§2.7). Classified from the SAME landmark frame
// as tracking — no second model, O(21) per hand. RELIABILITY > wit: a pose must
// be HELD past GESTURE_HOLD_MS and is cooldown-debounced, so a transient pose
// flashed mid-swipe (or a curled hand mid-slice) can't fire — the primary
// defense against gesture false positives during play.
const THUMB_TIP = 4;
const THUMB_MCP = 2;
const FINGER_EXT_RATIO = 1.15; // tip/PIP wrist-distance ratio to count extended
const THUMB_EXT_RATIO = 1.1;
const GESTURE_HOLD_MS = 600; // a pose must be held this long to confirm
const GESTURE_COOLDOWN_MS = 2500; // refractory period per gesture id
// "Still" (In a Meeting): fingertip motion under this (normalized/frame) for
// STILL_HOLD_MS straight.
const STILL_EPS = 0.012;
const STILL_HOLD_MS = 3000;
// "Wave": >= this many horizontal direction reversals within WAVE_WINDOW_MS,
// spanning at least WAVE_SPAN of the frame width.
const WAVE_WINDOW_MS = 1500;
const WAVE_REVERSALS = 3;
const WAVE_SPAN = 0.14;
// Two-hand ❤: index tips near each other on top, thumb tips near each other
// below, forming a closed loop.
const HEART_TIP_GAP = 0.13;

/** One tracked blade slot: smoothed cached tip + its own 1€ filters. */
interface Slot {
  point: NormalizedPoint;
  filterX: OneEuroFilter;
  filterY: OneEuroFilter;
  lastSeenMs: number;
  /** Debounced open-palm state + streak counter toward flipping it. */
  palmOpen: boolean;
  palmStreak: number;
  /**
   * Hand-span/wrist samples for punch detection. Only collected while the
   * fist is closed (cleared otherwise) and pruned to the detection window.
   */
  spans: Array<{ t: number; span: number; x: number; y: number }>;
  lastPunchMs: number;
  /** Punch fired since the last read(); consumed (one-frame trigger). */
  punchPending: boolean;
  // --- Easter-egg gesture recognition state (§2.7) ---
  /** The pose currently being held and when it started (hold-to-confirm). */
  heldGesture: GestureId | null;
  heldSince: number;
  /** Last-fired timestamp per gesture id (cooldown). */
  gestureCooldown: Partial<Record<GestureId, number>>;
  /** Confirmed gesture since the last read(); consumed (one-frame trigger). */
  gesturePending: GestureId | null;
  /** Motionless streak start (for "still"), and last tip for velocity/wave. */
  stillSince: number;
  lastTip: { x: number; y: number } | null;
  /** Recent x samples for wave detection. */
  waveSamples: Array<{ t: number; x: number }>;
  /** Last cover-remapped (pre-filter) tip — the finger as seen in the
   *  preview; surfaced by getDebug() for the ?debug=track overlay. */
  debugMapped: { x: number; y: number } | null;
  /** Last TRUE image-space tip (un-mirrored, un-cropped, pre-filter) — drawn
   *  over the raw frame in the debug PiP to separate landmark-model error
   *  from display-mapping error. */
  debugRaw: { x: number; y: number } | null;
}

type Landmark = { x: number; y: number };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * The camera preview fills the window with `object-fit: cover` (styles.css),
 * but MediaPipe landmarks are normalized to the FULL camera frame. Under cover
 * the frame is center-cropped to the window's aspect, so mapping raw landmarks
 * straight onto the screen puts the cursor off the finger the player sees —
 * by up to ~12% of the screen for a 4:3 camera on a 16:9 window, and by a
 * different amount on every device/window shape. This computes the crop
 * insets (fractions of the frame hidden on EACH side; one axis is always 0
 * since the crop is centered), so tips can be remapped into the visible
 * region and land exactly on the previewed finger everywhere.
 *
 * The centered crop is symmetric, so it commutes with the CSS mirror — the
 * remap can safely run after un-mirroring x.
 */
export function coverCrop(
  camW: number,
  camH: number,
  viewW: number,
  viewH: number,
): { cx: number; cy: number } {
  if (!(camW > 0 && camH > 0 && viewW > 0 && viewH > 0)) {
    return { cx: 0, cy: 0 };
  }
  const camAR = camW / camH;
  const viewAR = viewW / viewH;
  if (camAR > viewAR) {
    // Frame wider than the window: the sides are cropped away.
    return { cx: (1 - viewAR / camAR) / 2, cy: 0 };
  }
  // Frame taller than the window: top and bottom are cropped away.
  return { cx: 0, cy: (1 - camAR / viewAR) / 2 };
}

/** Snapshot returned by HandTracker.getDebug() (the ?debug=track overlay). */
export interface TrackingDebug {
  camW: number;
  camH: number;
  viewW: number;
  viewH: number;
  cx: number;
  cy: number;
  slots: Array<{
    present: boolean;
    /** Cover-remapped raw tip — the finger as seen in the preview. */
    mapped: { x: number; y: number } | null;
    /** True image-space tip (un-mirrored, un-cropped) — for the raw-frame PiP. */
    raw: { x: number; y: number } | null;
    /** The filtered + velocity-led point the game consumes (pre-calibration). */
    out: { x: number; y: number };
  }>;
}

/** Squared distance of landmark `i` from the wrist. */
function wristDist2(hand: Landmark[], i: number): number {
  const dx = hand[i].x - hand[WRIST].x;
  const dy = hand[i].y - hand[WRIST].y;
  return dx * dx + dy * dy;
}

/** True when all four non-thumb fingertips sit well past their PIP joints. */
function isOpenPalm(hand: Landmark[]): boolean {
  const ratio2 = PALM_EXTEND_RATIO * PALM_EXTEND_RATIO;
  return FINGER_PIP_TIP.every(
    ([pip, tip]) => wristDist2(hand, tip) > wristDist2(hand, pip) * ratio2,
  );
}

/** True when all four non-thumb fingertips are curled back toward the wrist. */
function isFist(hand: Landmark[]): boolean {
  const ratio2 = FIST_CURL_RATIO * FIST_CURL_RATIO;
  return FINGER_PIP_TIP.every(
    ([pip, tip]) => wristDist2(hand, tip) < wristDist2(hand, pip) * ratio2,
  );
}

/** Per-finger extension flags [thumb, index, middle, ring, pinky]. */
interface Fingers {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}
function fingersExtended(hand: Landmark[]): Fingers {
  const ext = (pip: number, tip: number) =>
    wristDist2(hand, tip) > wristDist2(hand, pip) * FINGER_EXT_RATIO * FINGER_EXT_RATIO;
  return {
    thumb:
      wristDist2(hand, THUMB_TIP) >
      wristDist2(hand, THUMB_MCP) * THUMB_EXT_RATIO * THUMB_EXT_RATIO,
    index: ext(6, 8),
    middle: ext(10, 12),
    ring: ext(14, 16),
    pinky: ext(18, 20),
  };
}

/**
 * Classify a single hand into an easter-egg pose (or null). Poses are chosen to
 * be visually distinct from the game poses (point/open/fist) so hold-to-confirm
 * plus the cooldown make accidental firing during play very unlikely.
 */
function classifyPose(hand: Landmark[]): GestureId | null {
  const f = fingersExtended(hand);
  // thumbs-up: only the thumb, pointing upward (tip above the wrist).
  if (f.thumb && !f.index && !f.middle && !f.ring && !f.pinky) {
    if (hand[THUMB_TIP].y < hand[WRIST].y) return "thumbsUp";
    return null;
  }
  // finger-gun: thumb + index only.
  if (f.thumb && f.index && !f.middle && !f.ring && !f.pinky) return "fingerGun";
  // peace: index + middle only (thumb free).
  if (f.index && f.middle && !f.ring && !f.pinky) return "peace";
  // 🖕: middle only.
  if (f.middle && !f.index && !f.ring && !f.pinky) return "middleFinger";
  return null;
}

/** Two-hand ❤: index tips together on top, thumb tips together below. */
function isHeart(a: Landmark[], b: Landmark[]): boolean {
  const gap = (i: number) => Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
  const indexGap = gap(8);
  const thumbGap = gap(THUMB_TIP);
  const indexY = (a[8].y + b[8].y) / 2;
  const thumbY = (a[THUMB_TIP].y + b[THUMB_TIP].y) / 2;
  return indexGap < HEART_TIP_GAP && thumbGap < HEART_TIP_GAP && indexY < thumbY;
}

/**
 * Webcam hand tracker built on MediaPipe Tasks Vision (HandLandmarker).
 *
 * Owns the camera <video> element and runs detection on its own rAF loop,
 * caching the latest tip(s) so the game's read() is cheap and synchronous.
 * The x axis is un-mirrored so it matches the mirrored on-screen camera preview.
 *
 * `maxHands` blades are tracked (1 normally, 2 for the "two swords" mode). When
 * two hands are visible they are assigned to slots left-to-right by on-screen
 * x, which keeps each player's blade (and color) stable as long as they don't
 * cross past each other.
 */
export class HandTracker implements PointerSource {
  readonly kind = "hand" as const;
  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private rafId = 0;
  private lastVideoTime = -1;
  private readonly slots: Slot[];
  // Detection throttle: on the menu ~15Hz is plenty for a cursor (the scene
  // lerps between updates), and inference is the expensive part. 0 = every
  // camera frame (gameplay). Kept under PRESENCE_GRACE_MS so presence never
  // flickers from throttling alone.
  private minDetectIntervalMs = 0;
  private lastDetectMs = -Infinity;
  private pausedByHost = false;
  /** Latest cover-crop insets (see coverCrop) — for the debug overlay. */
  private crop = { cx: 0, cy: 0 };

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly maxHands: number = 1,
  ) {
    this.slots = Array.from({ length: maxHands }, () => ({
      point: { x: 0.5, y: 0.5, present: false },
      filterX: new OneEuroFilter(MIN_CUTOFF, BETA),
      filterY: new OneEuroFilter(MIN_CUTOFF, BETA),
      lastSeenMs: -Infinity,
      palmOpen: false,
      palmStreak: 0,
      spans: [],
      lastPunchMs: -Infinity,
      punchPending: false,
      heldGesture: null,
      heldSince: 0,
      gestureCooldown: {},
      gesturePending: null,
      stillSince: 0,
      lastTip: null,
      waveSamples: [],
      debugMapped: null,
      debugRaw: null,
    }));
  }

  async start(): Promise<void> {
    const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
    this.landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: this.maxHands,
      minHandDetectionConfidence: MIN_DETECTION_CONFIDENCE,
      minHandPresenceConfidence: MIN_PRESENCE_CONFIDENCE,
      minTrackingConfidence: MIN_TRACKING_CONFIDENCE,
    });

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: CAM_WIDTH },
        height: { ideal: CAM_HEIGHT },
        // A slicing game lives and dies on latency: at 30fps the tip is a
        // whole extra frame (~33ms) behind the finger through a fast swipe.
        // Ask for 60 where the camera can give it; `ideal` degrades on those
        // that can't. (The detection loop is rAF-gated, so a 60fps feed just
        // means fresher frames — never more inference than the display needs.)
        frameRate: { ideal: 60 },
      },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();

    this.loop();
  }

  read(): NormalizedPoint[] {
    // Punch + gesture are one-frame triggers: report once, then clear.
    return this.slots.map((s) => {
      if (!s.punchPending && !s.gesturePending) return s.point;
      const out: NormalizedPoint = { ...s.point };
      if (s.punchPending) {
        out.punch = true;
        s.punchPending = false;
      }
      if (s.gesturePending) {
        out.gesture = s.gesturePending;
        s.gesturePending = null;
      }
      return out;
    });
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.landmarker?.close();
    this.landmarker = null;
    this.stream = null;
  }

  /** Throttle inference to at most one detection per `ms` (0 = every frame).
   *  The menu runs ~66ms (≈15Hz); the game resets to 0 on start. */
  setDetectionInterval(ms: number): void {
    this.minDetectIntervalMs = ms;
  }

  /**
   * Geometry snapshot for the ?debug=track overlay: camera/view dimensions,
   * the active cover-crop insets, and per-slot the cover-remapped RAW tip
   * (pre-filter — where the finger appears in the preview) next to the
   * filtered+led output the game consumes. Read-only; unlike read() it
   * consumes nothing, so overlay polling can't eat punch/gesture triggers.
   */
  getDebug(): TrackingDebug {
    return {
      camW: this.video.videoWidth,
      camH: this.video.videoHeight,
      viewW: this.video.clientWidth,
      viewH: this.video.clientHeight,
      cx: this.crop.cx,
      cy: this.crop.cy,
      slots: this.slots.map((s) => ({
        present: s.point.present,
        mapped: s.debugMapped,
        raw: s.debugRaw,
        out: { x: s.point.x, y: s.point.y },
      })),
    };
  }

  /** Suspend the detection loop, keeping the camera stream + model warm for a
   *  fast resume (used while the tab is hidden on the menu). */
  pause(): void {
    if (this.pausedByHost) return;
    this.pausedByHost = true;
    cancelAnimationFrame(this.rafId);
  }

  resume(): void {
    if (!this.pausedByHost) return;
    this.pausedByHost = false;
    if (this.landmarker) this.loop();
  }

  private loop = () => {
    this.rafId = requestAnimationFrame(this.loop);
    const lm = this.landmarker;
    if (!lm || this.video.readyState < 2) return;

    // detectForVideo requires a strictly increasing timestamp.
    if (this.video.currentTime === this.lastVideoTime) return;

    const nowMs = performance.now();
    // Menu-time throttle: skip inference (the expensive part) between ticks.
    if (nowMs - this.lastDetectMs < this.minDetectIntervalMs) return;
    this.lastDetectMs = nowMs;
    this.lastVideoTime = this.video.currentTime;
    const result: HandLandmarkerResult = lm.detectForVideo(this.video, nowMs);

    // The visible crop of the frame changes with the camera's native aspect
    // AND the window shape (resize!), so recompute per frame — it's cheap.
    // clientWidth/Height are live because the <video> is pinned inset:0.
    const { cx, cy } = coverCrop(
      this.video.videoWidth,
      this.video.videoHeight,
      this.video.clientWidth,
      this.video.clientHeight,
    );
    this.crop = { cx, cy };
    const mapX = (x: number) => clamp01((x - cx) / (1 - 2 * cx));
    const mapY = (y: number) => clamp01((y - cy) / (1 - 2 * cy));

    // Collect detected hands (index tip + open-palm test), un-mirror x (the
    // preview is flipped via CSS), remap into the cover-cropped visible
    // region (see coverCrop), and order them left-to-right so slot
    // assignment is stable.
    const hands = (result.landmarks ?? [])
      .filter((hand) => Boolean(hand?.[INDEX_FINGER_TIP]))
      .map((hand) => ({
        x: mapX(1 - hand[INDEX_FINGER_TIP].x),
        y: mapY(hand[INDEX_FINGER_TIP].y),
        rawX: hand[INDEX_FINGER_TIP].x,
        rawY: hand[INDEX_FINGER_TIP].y,
        open: isOpenPalm(hand),
        fist: isFist(hand),
        pose: classifyPose(hand),
        span: Math.hypot(
          hand[MIDDLE_MCP].x - hand[WRIST].x,
          hand[MIDDLE_MCP].y - hand[WRIST].y,
        ),
        wristX: hand[WRIST].x,
        wristY: hand[WRIST].y,
        raw: hand as Landmark[],
      }))
      .sort((a, b) => a.x - b.x)
      .slice(0, this.maxHands);

    // Two-hand ❤ takes precedence over each hand's single-hand pose.
    const heart =
      hands.length >= 2 && isHeart(hands[0].raw, hands[1].raw);

    const tSec = nowMs / 1000;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const hand = hands[i];
      if (hand) {
        // Debounce the gesture: only flip after PALM_DEBOUNCE agreeing frames,
        // so a single noisy detection can't flicker bullet time on and off.
        slot.palmStreak = hand.open === slot.palmOpen ? 0 : slot.palmStreak + 1;
        if (slot.palmStreak >= PALM_DEBOUNCE) {
          slot.palmOpen = hand.open;
          slot.palmStreak = 0;
        }
        // Punch: only a HELD fist accumulates samples (opening the hand — or
        // the noisy palm→fist transition — resets the window), and the wrist
        // must stay put while the span balloons. See the constants above for
        // what each guard rejects.
        if (!hand.fist) {
          slot.spans.length = 0;
        } else {
          slot.spans.push({
            t: nowMs,
            span: hand.span,
            x: hand.wristX,
            y: hand.wristY,
          });
          while (nowMs - slot.spans[0].t > PUNCH_WINDOW_MS) {
            slot.spans.shift();
          }
          const base = slot.spans[0];
          const drift = Math.hypot(hand.wristX - base.x, hand.wristY - base.y);
          if (
            nowMs - base.t >= PUNCH_MIN_FIST_MS &&
            hand.span >= base.span * PUNCH_GROWTH &&
            drift <= hand.span * PUNCH_MAX_DRIFT &&
            nowMs - slot.lastPunchMs > PUNCH_COOLDOWN_MS
          ) {
            slot.punchPending = true;
            slot.lastPunchMs = nowMs;
            slot.spans.length = 0; // restart the window after firing
          }
        }
        // The 1€ filter de-jitters the tip before the game ever sees it; the
        // output then leads by the filter's smoothed velocity to shave the
        // camera+inference latency off fast swipes (see LEAD_S).
        const fx = slot.filterX.filter(hand.x, tSec);
        const fy = slot.filterY.filter(hand.y, tSec);
        slot.point = {
          x: clamp01(fx + slot.filterX.velocity * LEAD_S),
          y: clamp01(fy + slot.filterY.velocity * LEAD_S),
          present: true,
          palmOpen: slot.palmOpen,
          fist: hand.fist,
        };
        slot.debugMapped = { x: hand.x, y: hand.y };
        slot.debugRaw = { x: hand.rawX, y: hand.rawY };
        slot.lastSeenMs = nowMs;
        // Easter-egg gestures (§2.7): heart (two-hand) beats a single-hand pose.
        this.recognizeGesture(slot, hand.pose, i === 0 && heart, hand.x, nowMs);
      } else if (nowMs - slot.lastSeenMs <= PRESENCE_GRACE_MS) {
        // Brief miss: hold the last smoothed tip rather than blinking out.
        slot.point = { ...slot.point, present: true };
      } else {
        // Truly gone — drop presence and reset filters so re-acquisition snaps
        // to the new position instead of sweeping across the screen.
        slot.point = {
          ...slot.point,
          present: false,
          palmOpen: false,
          fist: false,
        };
        slot.palmOpen = false;
        slot.palmStreak = 0;
        slot.spans.length = 0;
        slot.punchPending = false;
        slot.filterX.reset();
        slot.filterY.reset();
        // A dropped hand resets gesture holds so they don't "chatter" across a
        // dropout (edge case §4); cooldowns persist to avoid re-fire on re-grab.
        slot.heldGesture = null;
        slot.stillSince = 0;
        slot.lastTip = null;
        slot.waveSamples.length = 0;
        slot.debugMapped = null;
        slot.debugRaw = null;
      }
    }
  };

  /**
   * Hold-to-confirm gesture pipeline for one slot, run once per detection frame.
   * A static pose must be held GESTURE_HOLD_MS; "still" and "wave" are behavioral
   * and time-based. Every gesture is cooldown-debounced. Only one gesture is
   * emitted per frame — an explicit pose wins over still/wave.
   */
  private recognizeGesture(
    slot: Slot,
    pose: GestureId | null,
    heart: boolean,
    x: number,
    nowMs: number,
  ): void {
    const held: GestureId | null = heart ? "heart" : pose;
    // Static-pose hold.
    if (held !== slot.heldGesture) {
      slot.heldGesture = held;
      slot.heldSince = nowMs;
    }
    if (held && nowMs - slot.heldSince >= GESTURE_HOLD_MS && this.fire(slot, held, nowMs)) {
      slot.heldGesture = null; // require release+reform before it can fire again
      return;
    }

    // "Still": near-zero fingertip motion sustained.
    const tip = { x, y: slot.point.y };
    const moved = slot.lastTip
      ? Math.hypot(x - slot.lastTip.x, tip.y - slot.lastTip.y)
      : Infinity;
    slot.lastTip = { x, y: tip.y };
    if (moved < STILL_EPS) {
      if (slot.stillSince === 0) slot.stillSince = nowMs;
      else if (nowMs - slot.stillSince >= STILL_HOLD_MS && this.fire(slot, "still", nowMs)) {
        slot.stillSince = 0;
        return;
      }
    } else {
      slot.stillSince = 0;
    }

    // "Wave": several horizontal direction reversals over a short window.
    slot.waveSamples.push({ t: nowMs, x });
    while (slot.waveSamples.length && nowMs - slot.waveSamples[0].t > WAVE_WINDOW_MS) {
      slot.waveSamples.shift();
    }
    const s = slot.waveSamples;
    if (s.length >= 4) {
      let reversals = 0;
      let lo = s[0].x;
      let hi = s[0].x;
      let dir = 0;
      for (let k = 1; k < s.length; k++) {
        const d = Math.sign(s[k].x - s[k - 1].x);
        if (d !== 0 && d !== dir) {
          if (dir !== 0) reversals++;
          dir = d;
        }
        lo = Math.min(lo, s[k].x);
        hi = Math.max(hi, s[k].x);
      }
      if (reversals >= WAVE_REVERSALS && hi - lo >= WAVE_SPAN) {
        if (this.fire(slot, "wave", nowMs)) slot.waveSamples.length = 0;
      }
    }
  }

  /** Emit a gesture if it's off cooldown; returns whether it fired. */
  private fire(slot: Slot, id: GestureId, nowMs: number): boolean {
    if (nowMs - (slot.gestureCooldown[id] ?? -Infinity) < GESTURE_COOLDOWN_MS) {
      return false;
    }
    slot.gestureCooldown[id] = nowMs;
    slot.gesturePending = id;
    return true;
  }
}
