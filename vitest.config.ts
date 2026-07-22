import { defineConfig } from "vitest/config";

// Web unit tests (ADR 0016). The pure input math — reach-calibration homography
// and the cover-crop remap (tracking/) — is where mapping bugs live, so it is
// tested in isolation. jsdom gives the calibration store its `localStorage`.
export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts"],
  },
});
