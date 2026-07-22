# Credits & third-party licenses

PDF Ninja's own source code is under the [MIT License](LICENSE). The bundled
assets and dependencies below keep their own licenses — thank you to their
authors.

## Fonts — SIL Open Font License 1.1

Both fonts are open-source (Google Fonts), redistributed under the
**SIL OFL 1.1** — see [src/assets/fonts/LICENSE.md](src/assets/fonts/LICENSE.md).

| Font | Used for | Designer | Source |
| --- | --- | --- | --- |
| **Shojumaru** | display / titles | Astigmatic (AOETI) | [Google Fonts](https://fonts.google.com/specimen/Shojumaru) |
| **Rajdhani** | UI text | Indian Type Foundry | [Google Fonts](https://fonts.google.com/specimen/Rajdhani) |

## Icons — game-icons.net (CC BY 3.0)

Several in-game and UI glyphs are from [game-icons.net](https://game-icons.net/),
licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Attribution
to the individual icon authors on game-icons.net. Referenced in
`src/achievements/icons.ts`, `src/components/icons.tsx`, and
`src/screens/SettingsScreen.tsx`.

## Menu music — Kevin MacLeod (CC BY 4.0)

The **Classic** soundtrack's menu themes are by **Kevin MacLeod
(incompetech.com)**, licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribution is
required and is shown on the menu ("♪ Kevin MacLeod · incompetech.com") — keep
it if you change the UI.

- *Ishikari Lore* · *Ripples* · *Guzheng City* — see
  [`public/audio/menu/CREDITS.md`](public/audio/menu/CREDITS.md).

The in-game **Classic** bed and all sound effects are synthesized in code (Web
Audio) — no audio files, nothing to attribute.

## Drive-mode music — Pixabay (Pixabay Content License)

The **Drive** soundtrack is free high-energy music from
[Pixabay](https://pixabay.com/music/), used under the
[Pixabay Content License](https://pixabay.com/service/license-summary/) (free for
commercial use, no attribution required). Each file keeps its Pixabay author and
id in the filename; the roster is listed in
[`public/audio/drive/CREDITS.md`](public/audio/drive/CREDITS.md). Swap in your
own tracks any time.

## Original art (CC0)

The legendary-artifact images (`src/assets/legends/*.svg`), the favicon, and
the background art were made for this project and are released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) — public domain,
use them however you like.

## Key dependencies

- [React](https://react.dev/) & [React Router](https://reactrouter.com/) — MIT
- [Vite](https://vite.dev/) — MIT
- [PixiJS](https://pixijs.com/) & pixi-filters — MIT
- [Zustand](https://github.com/pmndrs/zustand) — MIT
- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (webcam
  hand tracking) — Apache-2.0

See each package's license in `node_modules` / its repository for full terms.
