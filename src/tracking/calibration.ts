import type { NormalizedPoint, PointerSource } from "./PointerSource";

/**
 * Hand-reach calibration. The camera frame is larger than a seated player's
 * comfortable reach: stretching a tracked fingertip to the frame's corners is
 * tiring, which makes screen corners effectively unreachable in play. The
 * calibration screen (ui/CalibrationScreen.tsx) measures where the player's
 * comfortable reach actually lands in the tracker's output space, and
 * `CalibratedPointer` remaps that region onto the full screen. After
 * calibrating, screen corners cost a small reach, not a full stretch.
 *
 * The mapping is a full HOMOGRAPHY (projective transform), not an
 * axis-aligned box. The player's comfortable "reach plane" is a plane in 3D
 * that is almost never parallel to the camera sensor (the arm pivots around
 * the shoulder; a laptop camera looks up from the hinge), and a tilted plane
 * projects as a homography — a per-axis box fits the center and drifts
 * toward the corners, which reads as "tracking is off at the edges". Fitting
 * the four corner captures exactly also absorbs any landmark bias the model
 * itself has near the frame edges, at the points where it was measured.
 *
 * Calibration lives in the SAME space the game consumes (post-mirroring,
 * post-cover-remap, post-1€-filter), so the wrapper composes with any
 * PointerSource and the tracker internals stay untouched.
 */
export interface Calibration {
  /** Row-major 3×3 projective map, tracker space → screen space (h[8] = 1). */
  h: number[];
}

/** Pass-through mapping — used when the player skips calibration. */
export const IDENTITY_CALIBRATION: Calibration = {
  h: [1, 0, 0, 0, 1, 0, 0, 0, 1],
};

// v3: the mapping model changed from an axis-aligned box to a homography —
// earlier saves don't validate and force a one-time recalibration. (v1→v2 was
// the cover-crop remap changing what coordinates mean.)
const STORAGE_KEY = "pdfninja:calib3";

/** The saved calibration, or null when none exists (→ first start calibrates). */
export function loadCalibration(): Calibration | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Calibration;
    if (!Array.isArray(c.h) || c.h.length !== 9) return null;
    if (!c.h.every((n) => typeof n === "number" && Number.isFinite(n))) {
      return null;
    }
    if (c.h[8] === 0) return null;
    return c;
  } catch {
    return null;
  }
}

export function saveCalibration(c: Calibration): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
  } catch {
    // Storage unavailable (private mode): calibration just won't persist.
  }
}

/** Forget the saved mapping; the next hand start runs calibration again. */
export function clearCalibration(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Remap one point through the calibration homography — the mapping
 *  CalibratedPointer applies per frame; exported so the calibration verify
 *  step can preview it. */
export function applyCalibration(
  p: { x: number; y: number },
  c: Calibration,
): { x: number; y: number } {
  const h = c.h;
  const w = h[6] * p.x + h[7] * p.y + h[8];
  if (!(Math.abs(w) > 1e-9)) return { x: clamp01(p.x), y: clamp01(p.y) };
  return {
    x: clamp01((h[0] * p.x + h[1] * p.y + h[2]) / w),
    y: clamp01((h[3] * p.x + h[4] * p.y + h[5]) / w),
  };
}

interface Pt {
  x: number;
  y: number;
}

/** Map slightly past the captured reach so play needs LESS stretch than
 *  calibration did (the captured extremes land just outside the screen). */
const EASE = 0.04;
/** The captured reach quad must span at least this much on both axes. */
const MIN_SPAN = 0.2;

/**
 * Solve the homography mapping four source points onto four destination
 * points (DLT, h8 pinned to 1, Gauss-Jordan with partial pivoting). Null when
 * the system is singular — e.g. three captures nearly collinear.
 */
function solveHomography(src: Pt[], dst: Pt[]): number[] | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) {
      if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    }
    if (Math.abs(A[p][c]) < 1e-9) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  h.push(1);
  return h;
}

/** Signed area × 2 of triangle abc — sign gives the turn direction. */
function cross(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** All four turns of the quad must agree in direction (strictly convex). */
function isConvex(q: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
    if (Math.abs(c) < 1e-4) return false;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

/**
 * The calibration from the five captures ([center, TL, TR, BR, BL] — the
 * center is pedagogical only): a homography sending each captured corner to
 * its screen corner, eased `EASE` outward so play needs less stretch than
 * calibration did. Null when the captures are degenerate (spans under
 * MIN_SPAN or a non-convex quad — the player barely moved, or captures
 * crossed); the caller falls back to the identity mapping.
 */
export function computeCalibration(pts: Array<Pt | undefined>): Calibration | null {
  const [, tl, tr, br, bl] = pts;
  if (!tl || !tr || !br || !bl) return null;
  const sx = (tr.x + br.x) / 2 - (tl.x + bl.x) / 2;
  const sy = (bl.y + br.y) / 2 - (tl.y + tr.y) / 2;
  if (sx < MIN_SPAN || sy < MIN_SPAN) return null;
  const quad = [tl, tr, br, bl];
  if (!isConvex(quad)) return null;
  const h = solveHomography(quad, [
    { x: -EASE, y: -EASE },
    { x: 1 + EASE, y: -EASE },
    { x: 1 + EASE, y: 1 + EASE },
    { x: -EASE, y: 1 + EASE },
  ]);
  return h ? { h } : null;
}

/**
 * A PointerSource decorator that remaps the wrapped source's reach region
 * onto the full [0,1]² play area. Gestures and presence pass through
 * untouched; in two-swords mode both slots share the one calibration (it was
 * captured by a single hand, but a shared mapping is the sane default for
 * co-op).
 *
 * The inner source is expected to be ALREADY started — the calibration UI
 * needs it live before the wrapper exists — so App never calls `start()` on
 * the wrapper; it exists only to satisfy the contract.
 */
export class CalibratedPointer implements PointerSource {
  readonly kind: "hand" | "mouse";

  constructor(
    private readonly inner: PointerSource,
    private readonly calib: Calibration,
  ) {
    this.kind = inner.kind;
  }

  start(): Promise<void> {
    return this.inner.start();
  }

  read(): NormalizedPoint[] {
    return this.inner.read().map((p) => {
      if (!p.present) return p;
      return { ...p, ...applyCalibration(p, this.calib) };
    });
  }

  stop(): void {
    this.inner.stop();
  }
}
