# Research: Design tooling & asset pipeline

- **Feeds:** ADR [0015](../adr/0015-design-tooling-and-asset-pipeline.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal

Decide how design assets (document-themed icons, blade/slice FX, UI, branding) are authored, stored,
and delivered to the game in a 24 h hackathon. Keep the pipeline coordinated with the render engine
(ADR [0005](../adr/0005-concrete-render-engine.md), assumed PixiJS v8): crisp vector UI where it helps,
fast GPU-batched sprites where it matters, and near-zero manual busywork.

## Questions to answer

- Authoring tool: Figma vs Illustrator vs Inkscape for icons/branding? Is AI image-gen appropriate for hackathon art?
- Source vs delivery formats: when SVG, when raster (PNG/WebP/AVIF), and when a packed texture atlas earns its keep?
- Optimization: SVGO for vectors; WebP/AVIF for raster; retina/DPR sizing so nothing looks soft.
- Repo location: where assets live in the Design subproject and how the Web (Vite) build consumes them.
- MVP asset list: the smallest realistic set to ship a polished demo.

## Options considered

- **Authoring:** Figma (browser, collaborative, plugin ecosystem, SVG/PNG export) vs Adobe Illustrator
  (best-in-class vector, licensed/heavy) vs Inkscape (free, offline, capable but slower UX).
- **AI image-gen:** text-to-image (Midjourney/DALL·E-class) for backgrounds and hero art vs hand-drawn
  vector icons.
- **Delivery:** loose PNGs vs a single packed **texture atlas** (spritesheet + JSON) vs SVG rendered at runtime.
- **Atlas tooling:** PixiJS **AssetPack** (build-integrated) vs **free-tex-packer** (GUI/CLI, free) vs
  TexturePacker (paid, free tier) vs manual sprites.

## Findings

**Authoring — Figma.** Zero install, real-time collaboration (critical when 2-3 people touch design in
a 24 h sprint), clean SVG + PNG @1x/@2x/@3x export, and a plugin ecosystem. Illustrator is overkill and
gated on licenses; Inkscape is a fine free fallback but slower and single-player. **Pick Figma.**

**AI image-gen — yes, but scoped.** Use it for *non-interactive, low-precision* art: the background
plate, splash/menu art, texture accents. Do **not** use it for the sliceable document sprites, the
blade, or UI — those need exact silhouettes, transparent edges, and on-brand product iconography that
generators fumble (inconsistent style, dirty alpha, wrong proportions). Rule of thumb: AI for the
canvas behind the game, human vector for anything the player touches or that carries the brand.

**Source vs delivery.** Author everything as **SVG** (vector = one source, any resolution, tiny diffs).
Deliver in two lanes:

- **UI / HUD (DOM/React layer):** ship SVG as-is (inline or `<img>`). Crisp at every DPR, no atlas needed.
- **Game canvas (PixiJS):** the engine draws GPU textures, so rasterize sprites to **WebP** (with PNG
  fallback) and pack them into **one texture atlas**. An atlas is worth it once you have more than a
  handful of sprites drawn every frame: a single bind + PixiJS auto-batching keeps draw calls low and
  holds 60 fps while webcam inference runs (the 0005/0009 constraint). For the MVP that means one atlas
  (~1-2048px) covering all document types + blade + particles.

**Optimization.** Run **SVGO 4.0.1** on every exported SVG (note: v4 keeps `viewBox`/`<title>` by
default — good for scaling and a11y). For raster, **WebP** is the safe universal win (~25-35% smaller
than PNG, transparency, ~100% browser support in 2026); **AVIF** compresses further but is best reserved
for the large static background, not the many small alpha sprites. Author sprites at **@2x** so retina/
high-DPR screens stay sharp; render the engine at `resolution = window.devicePixelRatio`.

**Repo & build.** Design is a standalone subproject. Keep editable sources out of the web bundle and
commit only exports the game consumes:

- `design/` — Figma exports, working `.svg` sources, raw AI renders (source of truth, not bundled).
- `src/assets/` — the game-ready outputs: UI `.svg` files + the generated atlas (`.webp` + `.json`).

Vite handles both lanes natively: `import icon from './x.svg'` and `import.meta.glob`, with hashed
output URLs. Generate the atlas with a build step so it is reproducible and never hand-edited.

**Atlas tooling.** **PixiJS AssetPack** (latest **v1.7.0**) is the best fit: it is built for the PixiJS
spritesheet format, runs as a **Vite plugin** or CLI, and its `texturePacker` + `texturePackerCompress`
pipes pack the atlas *and* emit WebP/AVIF via Sharp in one pass — folder in, atlas out, zero manual
repacking as art churns. **free-tex-packer** (free, has a Pixi export preset and a CLI) is the no-config
fallback if AssetPack integration eats time. PixiJS's `Assets.load()` then consumes the atlas JSON directly.

### Asset type x source x delivery x tool

| Asset type            | Source format        | Delivery format               | Tool                              |
|-----------------------|----------------------|-------------------------------|-----------------------------------|
| Document sprites (PDF/DOC/XLS)| Figma SVG    | WebP frames in **atlas** + JSON| Figma -> SVGO -> AssetPack        |
| Blade / slice trail   | Figma SVG            | WebP in atlas (or drawn Graphics)| Figma -> AssetPack              |
| Slice / juice particles| Figma SVG           | WebP in atlas                 | Figma -> AssetPack                |
| Background plate       | AI image-gen         | AVIF (PNG/WebP fallback)      | AI gen -> squoosh/AssetPack       |
| Logo / branding        | Figma SVG            | SVG (DOM) + PNG @2x            | Figma -> SVGO                     |
| UI / HUD (score, buttons)| Figma SVG          | SVG (DOM/React)               | Figma -> SVGO                     |

### Pipeline steps (source -> game-ready)

1. **Author** in Figma (vector icons/UI/branding); generate the background with AI, clean up in Figma.
2. **Export** SVG (icons/UI) and PNG @2x (sprites that go to the canvas) into `design/`.
3. **Optimize** SVGs with SVGO; large statics to AVIF/WebP (squoosh or AssetPack compress).
4. **Pack** canvas sprites into one atlas via AssetPack (Vite plugin) -> `atlas.webp` + `atlas.json`.
5. **Consume** in Web: UI SVGs imported directly by Vite; atlas loaded through PixiJS `Assets.load()`.

## Recommendation

- **Tooling:** Figma for all interactive/brand art; AI image-gen only for the background/splash;
  **SVGO 4** for vectors; **PixiJS AssetPack 1.7** (Vite plugin) to pack + compress the atlas, with
  **free-tex-packer** as the zero-setup fallback.
- **Pipeline:** SVG is the single source of truth. Two delivery lanes — SVG straight to the DOM/React
  UI layer, and a single WebP texture atlas (built step, PNG fallback, @2x) for the PixiJS canvas.
  Sources in `design/`; game-ready outputs in `src/assets/`.
- **MVP asset set (hackathon-scoped):** (1) 3-4 document sprites — PDF, DOC, spreadsheet, plus one
  "bomb"/hazard doc; (2) one blade/slice trail; (3) one slice-burst particle + a paper-shred bit;
  (4) one background plate; (5) the product logo; (6) minimal UI — score number, start button, game-over
  panel. One atlas holds items 1-3; the rest ship as SVG/AVIF. Everything else is post-MVP polish.

## Sources

- [PixiJS Assets guide](https://pixijs.com/8.x/guides/components/assets)
- [PixiJS Spritesheet API](https://pixijs.download/dev/docs/assets.Spritesheet.html)
- [PixiJS AssetPack — TexturePacker pipe](https://pixijs.io/assetpack/docs/guide/pipes/texture-packer/)
- [PixiJS AssetPack — Compression pipe (WebP/AVIF via Sharp)](https://pixijs.io/assetpack/docs/guide/pipes/compress/)
- [PixiJS AssetPack releases (v1.7.0)](https://github.com/pixijs/assetpack/releases)
- [PixiJS v8 releases / v8.19.0 update](https://pixijs.com/blog/8.13.0)
- [free-tex-packer (free, Pixi export)](https://www.free-tex-packer.com/app/)
- [SVGO repository (v4)](https://github.com/svg/svgo)
- [SVGO site & v4 docs](https://svgo.dev/)
