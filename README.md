# PDF Ninja

Slice office documents instead of fruit — a fast, juicy browser game you can
play with your **mouse** or, for the full experience, with your **hand via the
webcam** (gesture tracking runs entirely on-device). Built in the spirit of
Fruit Ninja, themed around office documents and a moonlit ninja dojo.

> Originally built end-to-end during a 24-hour "AI Build Day" hackathon, where
> it won **Best Design**. This is the open-source, fully client-side release —
> no backend, no accounts, no tracking; everything runs and is stored in your
> browser.

**▶ Play:** _(add your GitHub Pages URL here)_

## Features

- 🥷 **Slice with your hand** — point your finger and swing; open your palm to
  slow time; punch the camera for a super strike. Powered by MediaPipe hand
  tracking, on-device (video never leaves your machine).
- 🖱️ **Or play with the mouse** — no camera required, nothing to set up.
- 💥 Physics-based slicing, combos, bullet-time focus, and legendary artifact
  bonus items with signature explosions.
- 🏆 **Achievements** ("The Seal Wall") and **personal records**, stored locally.
- 🎵 A self-contained soundtrack (synth + koto menu themes); optional "Drive"
  mode where you can drop in your own tracks.
- 🎨 Custom design system — fonts, iconography, and hand-drawn art.

## Controls

| Action | Mouse | Hand (webcam) |
| --- | --- | --- |
| Slice | hold + move the cursor | point your index finger and swing |
| Focus (slow time) | hold **Shift** | open your palm flat |
| Super strike (KI full) | press **Space** | punch toward the camera |

## Run it locally

Requires Node 22+.

```bash
npm run setup     # install web dependencies
npm run dev       # Vite dev server → http://localhost:5173
```

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run setup` | Install dependencies |
| `npm run dev` / `npm run start` | Vite dev server (hot reload) |
| `npm run build` | Production build → `dist/` |
| `npm test` | Unit tests (Vitest) |

The webcam feature needs a **secure context** — `localhost` (dev) and HTTPS
(any real deploy, including GitHub Pages) both qualify.

## Deploy to GitHub Pages

The build is fully static. A workflow is included at
[`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):

1. In your repo: **Settings → Pages → Build and deployment → Source =
   "GitHub Actions"**.
2. Push to `main`. The workflow builds the client and publishes it.

It auto-detects the right base path — a project site
(`https://<user>.github.io/<repo>/`), a user/org site (a `<user>.github.io`
repo), or a custom domain (add a `public/CNAME`) all work. Client routing
uses the URL hash, so deep links work with no server-side rewrites.

## Tech stack

- **React** (Vite) + **Zustand** + **React Router** — app shell & state
- **PixiJS** — WebGL rendering, particles, effects
- **MediaPipe Tasks Vision** — on-device webcam hand/gesture tracking
- **Vitest** — tests

The codebase is documented as it was built: architecture decisions live in
[`docs/adr/`](docs/adr/). A few describe the hackathon's original backend (auth,
ranked leaderboard, cloud deploy), which was removed for this client-only
release — see the git history.

## License & credits

Source code is [MIT](LICENSE). Bundled fonts, icons, and menu music keep their
own licenses (SIL OFL, CC BY) — see [CREDITS.md](CREDITS.md) for full
attribution.
