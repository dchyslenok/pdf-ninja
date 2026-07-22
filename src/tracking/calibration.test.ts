import { beforeEach, describe, expect, it } from "vitest";
import {
  applyCalibration,
  CalibratedPointer,
  clearCalibration,
  computeCalibration,
  IDENTITY_CALIBRATION,
  loadCalibration,
  saveCalibration,
  type Calibration,
} from "./calibration";
import type { NormalizedPoint, PointerSource } from "./PointerSource";

// A comfortable-reach square well inside the frame: corners span 0.4 on each
// axis (past MIN_SPAN) and form a convex quad — a valid capture.
const REACH: Array<{ x: number; y: number }> = [
  { x: 0.5, y: 0.5 }, // center (pedagogical, ignored)
  { x: 0.3, y: 0.3 }, // TL
  { x: 0.7, y: 0.3 }, // TR
  { x: 0.7, y: 0.7 }, // BR
  { x: 0.3, y: 0.7 }, // BL
];

describe("applyCalibration", () => {
  it("passes a point through the identity map (clamped to 0..1)", () => {
    expect(applyCalibration({ x: 0.42, y: 0.9 }, IDENTITY_CALIBRATION)).toEqual({
      x: 0.42,
      y: 0.9,
    });
    // Out-of-range inputs are clamped, never negative / >1.
    expect(applyCalibration({ x: -1, y: 2 }, IDENTITY_CALIBRATION)).toEqual({
      x: 0,
      y: 1,
    });
  });

  it("falls back to clamped identity on a degenerate (w≈0) homography", () => {
    const bad: Calibration = { h: [1, 0, 0, 0, 1, 0, 0, 0, 0] }; // h[8]=0 → w=0
    expect(applyCalibration({ x: 0.3, y: 0.6 }, bad)).toEqual({ x: 0.3, y: 0.6 });
  });
});

describe("computeCalibration", () => {
  it("maps the captured reach quad onto the (eased) full screen", () => {
    const calib = computeCalibration(REACH)!;
    expect(calib).not.toBeNull();
    // The captured center lands back at the screen center.
    const c = applyCalibration({ x: 0.5, y: 0.5 }, calib);
    expect(c.x).toBeCloseTo(0.5, 5);
    expect(c.y).toBeCloseTo(0.5, 5);
    // Captured corners map just past the screen corners (eased outward) → clamp
    // to the actual corners, so reach corners are comfortably reachable in play.
    expect(applyCalibration({ x: 0.3, y: 0.3 }, calib)).toEqual({ x: 0, y: 0 });
    expect(applyCalibration({ x: 0.7, y: 0.7 }, calib)).toEqual({ x: 1, y: 1 });
    // A point at the captured mid-right edge stays on the right, vertically centered.
    const midR = applyCalibration({ x: 0.7, y: 0.5 }, calib);
    expect(midR.x).toBe(1);
    expect(midR.y).toBeCloseTo(0.5, 5);
  });

  it("rejects a too-small reach (span under MIN_SPAN → null)", () => {
    const tiny = [
      { x: 0.5, y: 0.5 },
      { x: 0.48, y: 0.48 },
      { x: 0.52, y: 0.48 },
      { x: 0.52, y: 0.52 },
      { x: 0.48, y: 0.52 },
    ];
    expect(computeCalibration(tiny)).toBeNull();
  });

  it("rejects a non-convex capture (crossed corners → null)", () => {
    // Swap TR and BR so the quad self-intersects.
    const crossed = [REACH[0], REACH[1], REACH[3], REACH[2], REACH[4]];
    expect(computeCalibration(crossed)).toBeNull();
  });

  it("returns null when a corner capture is missing", () => {
    expect(computeCalibration([REACH[0], REACH[1], undefined, REACH[3], REACH[4]])).toBeNull();
  });
});

describe("calibration persistence", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips a saved calibration", () => {
    expect(loadCalibration()).toBeNull();
    const calib = computeCalibration(REACH)!;
    saveCalibration(calib);
    expect(loadCalibration()).toEqual(calib);
    clearCalibration();
    expect(loadCalibration()).toBeNull();
  });

  it("rejects malformed saved data", () => {
    localStorage.setItem("pdfninja:calib3", "not json");
    expect(loadCalibration()).toBeNull();
    localStorage.setItem("pdfninja:calib3", JSON.stringify({ h: [1, 2, 3] }));
    expect(loadCalibration()).toBeNull();
    localStorage.setItem(
      "pdfninja:calib3",
      JSON.stringify({ h: [1, 0, 0, 0, 1, 0, 0, 0, 0] }), // h[8]=0
    );
    expect(loadCalibration()).toBeNull();
  });
});

describe("CalibratedPointer", () => {
  const makeInner = (points: NormalizedPoint[]): PointerSource => ({
    kind: "hand",
    start: async () => {},
    read: () => points,
    stop: () => {},
  });

  it("remaps present points and passes gestures/absent slots through", () => {
    const calib = computeCalibration(REACH)!;
    const inner = makeInner([
      { x: 0.5, y: 0.5, present: true, palmOpen: true, punch: true },
      { x: 0.3, y: 0.7, present: false },
    ]);
    const wrapped = new CalibratedPointer(inner, calib);
    const [a, b] = wrapped.read();
    // Present point is remapped but keeps its gesture flags.
    expect(a.present).toBe(true);
    expect(a.palmOpen).toBe(true);
    expect(a.punch).toBe(true);
    expect(a.x).toBeCloseTo(0.5, 5);
    expect(a.y).toBeCloseTo(0.5, 5);
    // Absent slot passes through untouched (raw coords, not remapped).
    expect(b).toEqual({ x: 0.3, y: 0.7, present: false });
    expect(wrapped.kind).toBe("hand");
  });
});
