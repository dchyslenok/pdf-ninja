/**
 * A PointerSource produces one or more "blade tip" positions over time, in
 * normalized coordinates where (0,0) is top-left and (1,1) is bottom-right of
 * the play area. The game maps these to canvas pixels and builds a blade trail
 * per slot — one blade for a single hand/mouse, two for the "two swords" mode.
 *
 * This abstraction lets the game run from either a webcam hand tracker
 * (HandTracker) or the mouse (MousePointer) without the game knowing which.
 */
export interface NormalizedPoint {
  /** 0..1, left to right (already un-mirrored to match what the player sees). */
  x: number;
  /** 0..1, top to bottom. */
  y: number;
  /** True while a tip is detected this frame (e.g. a hand is visible). */
  present: boolean;
  /**
   * True while this hand shows an open palm (all four fingers extended) — the
   * bullet-time gesture. Sources that can't detect it omit the field; the
   * mouse fallback maps it to holding Space.
   */
  palmOpen?: boolean;
  /**
   * True while this hand is a fist (all four fingers curled). The game keeps
   * the blade from cutting while it's set, so winding up a punch can't
   * accidentally slice a bomb.
   */
  fist?: boolean;
  /**
   * One-frame trigger: the hand punched at the camera (a fist whose on-screen
   * span ballooned within a beat). Consumed by `read()` — reported true
   * exactly once per punch. The mouse fallback maps it to a click.
   */
  punch?: boolean;
  /**
   * One-frame trigger: a confirmed easter-egg gesture (held past its debounce
   * and off cooldown). Consumed by `read()` — reported exactly once. Only the
   * hand tracker produces these; used to key achievement secrets. The recogniser
   * runs on the SAME landmark frame as tracking — no second model (§2.7). See
   * `GestureId` in `game/events.ts`.
   */
  gesture?: import("../game/events").GestureId;
}

export interface PointerSource {
  /**
   * What physically drives the blade. The game stays input-agnostic for
   * mechanics, but uses this for BALANCE: tracked-hand aim is harder, so some
   * costs (e.g. bullet-time focus drain) are tuned per input kind.
   */
  readonly kind: "hand" | "mouse";
  /** Begin producing positions. Resolves once the source is ready. */
  start(): Promise<void>;
  /**
   * Latest tip positions, one per blade slot; called once per game frame. The
   * array length is fixed for the lifetime of the source (1 for a single
   * blade, 2 for two-swords mode); absent slots report `present: false`.
   */
  read(): NormalizedPoint[];
  /** Release resources (camera stream, model, listeners). */
  stop(): void;
}
