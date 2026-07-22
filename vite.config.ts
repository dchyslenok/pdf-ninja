import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// PDF Ninja is a fully client-side game — no backend, no API. The dev server
// just serves the SPA; the production build is static and ships to any static
// host. `base` defaults to "/" (root hosting, custom domain, or local preview);
// for a GitHub Pages *project* site served from https://<user>.github.io/<repo>/
// the deploy workflow sets VITE_BASE="/<repo>/". All runtime asset URLs are
// derived from import.meta.env.BASE_URL, so both cases work unchanged.
export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    host: true, // listen on 0.0.0.0 so the dev server is reachable over the LAN
  },
});
