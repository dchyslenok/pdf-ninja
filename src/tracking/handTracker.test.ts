import { describe, expect, it } from "vitest";
import { coverCrop } from "./HandTracker";

// The camera preview fills the window with `object-fit: cover`, but MediaPipe
// landmarks are normalized to the FULL frame. coverCrop returns the per-side
// crop insets (one axis always 0, since the crop is centered) used to remap a
// landmark into the visible region so the cursor lands on the previewed finger.
describe("coverCrop", () => {
  it("crops nothing when the frame and window share an aspect ratio", () => {
    expect(coverCrop(1600, 900, 800, 450)).toEqual({ cx: 0, cy: 0 });
  });

  it("crops the sides when the frame is wider than the window", () => {
    // 16:9 frame in a 1:1 window → only the horizontal middle is visible.
    const { cx, cy } = coverCrop(1600, 900, 600, 600);
    expect(cy).toBe(0);
    expect(cx).toBeGreaterThan(0);
    // viewAR/camAR = (1)/(16/9) = 0.5625 → cx = (1 - 0.5625)/2.
    expect(cx).toBeCloseTo((1 - 0.5625) / 2, 6);
  });

  it("crops top and bottom when the frame is taller than the window", () => {
    // 3:4 frame in a 16:9 window → only the vertical middle is visible.
    const { cx, cy } = coverCrop(720, 960, 1600, 900);
    expect(cx).toBe(0);
    expect(cy).toBeGreaterThan(0);
  });

  it("returns no crop for degenerate dimensions", () => {
    expect(coverCrop(0, 0, 800, 600)).toEqual({ cx: 0, cy: 0 });
    expect(coverCrop(1280, 720, 0, 600)).toEqual({ cx: 0, cy: 0 });
  });
});
