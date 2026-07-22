# CLAUDE.md

Guidance for Claude Code (claude.ai/code) when working in this repository.

## What this is

**PDF Ninja** — a browser game in the spirit of Fruit Ninja, but you slice
office documents (PDFs, docs, spreadsheets, …) instead of fruit, themed around a
moonlit ninja dojo. The signature feature: control the game with your **hand and
gestures via the webcam** (on-device hand/pose tracking), as well as the mouse.

Originally built end-to-end in a 24-hour "AI Build Day" hackathon (it won Best
Design). This is the open-source, **fully client-side** release: no backend, no
accounts, no network calls — scores, personal records, achievements, and
settings all live in the browser (`localStorage`).

## Structure

The whole game is a single client-side React SPA (Vite) + Zustand + React Router
+ PixiJS at the repo root, with MediaPipe webcam hand-tracking. There is no
backend and no server code.

- `src/game/` — the engine: game loop, physics, slicing, spawn/kinds,
  effects, legends, events. Framework-agnostic; pushes state snapshots out.
- `src/render/` — the PixiJS renderer (the only WebGL layer).
- `src/tracking/` — input sources: `MousePointer` and the MediaPipe
  `HandTracker`, behind a common `PointerSource` interface.
- `src/screens/` — the React screens/routes (start, game, settings,
  achievements, records).
- `src/audio/` — synthesized SFX + music engine and the shared soundtrack.
- `src/achievements/` — the local achievements engine ("The Seal Wall").
- `src/store/`, `src/lib/` — Zustand store and `localStorage` helpers.
- `src/assets/`, `src/styles/` — design system: fonts, art, tokens, CSS.
- `public/` — static assets served as-is (menu music, favicon).

## How we work

- **Research first**, then **write an ADR** for each accepted decision. All docs
  are in **English**. ADRs live in [`docs/adr/`](docs/adr/) (MADR-style).
- **Testing is a first-class concern** — hold a high quality bar (Vitest).
- **All changes ship via pull request.** Never push directly to `main` — branch,
  open a PR, and merge it.

Note: some ADRs describe the hackathon's original backend (auth, ranked
leaderboard, cloud deploy). That was removed for the open-source release; those
records are kept as history.

## Local development

Requires Node 22+.

```bash
npm run setup     # install web dependencies
npm run dev       # Vite dev server → http://localhost:5173
```

The webcam feature needs a secure context: `localhost` in dev, HTTPS in a real
deploy.

## Testing

**Vitest** is the runner. From the repo root:

```bash
npm test                         # unit tests (jsdom)
npm --prefix web run typecheck   # tsc --noEmit
```

Tests cover the pure/decidable seams — the game's kinds/effects/legends
registries, the audio soundtrack plan, achievements logic, and storage — where
the real bugs live.

## Build & deploy

```bash
npm run build     # → dist/  (static; deployable to any static host)
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs typecheck +
tests + build on every PR. A GitHub Pages deploy workflow
([`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml))
publishes `main`. The Vite `base` path is configurable via `VITE_BASE`
(the deploy workflow sets it from the repo name); all runtime asset URLs derive
from `import.meta.env.BASE_URL`, and routing uses the URL hash, so both root and
project-subpath hosting work with no server-side rewrites.

## Assets & licensing

Source is MIT. Bundled fonts (SIL OFL), icons (game-icons.net, CC BY 3.0), and
menu music (Kevin MacLeod, CC BY 4.0) keep their own licenses — see
[`CREDITS.md`](CREDITS.md). Keep the on-screen Kevin MacLeod credit if you touch
the menu. **Drive** music mode ships with no tracks; add your own free/open
ones (see [`public/audio/drive/CREDITS.md`](public/audio/drive/CREDITS.md)).
Never commit copyrighted media to `public/` — it is served to everyone.
