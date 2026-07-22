# Legendary artifacts — drop images here

Rare **legendary artifacts** (sacred scrolls, seals, cursed memos) that fly up
mid-run. Catching one doesn't slice it — it **detonates a signature effect** and
pays out instantly. Each appears **at most once per run** and only occasionally.
The game logic lives in [`../../game/legends.ts`](../../game/legends.ts).

## How to add one — just drop a file

Name the image **`<slug>.<effect>.<ext>`** and drop it in this folder. That's it —
it's auto-discovered at build time (`import.meta.glob`), no code change needed.

- **`slug`** — becomes the stable id (its once-per-run key) and a title-cased
  display name: `master-scroll` → "Master Scroll".
- **`effect`** — one of the five signature styles (see below). A missing/unknown
  effect segment defaults to `confetti`.
- **`ext`** — `png`, `jpg`, `jpeg`, `webp`, or `svg`. Square images look best
  (they're drawn on a disc); the longest side is fit to the item size.

### Effects & payout

| `effect`    | Look                                             | Score   |
| ----------- | ------------------------------------------------ | ------- |
| `golden`    | Regal gold flash + rotating sunburst light rays  | **+10** |
| `violet`    | Violet burst + a fullscreen wave ripple          | **+10** |
| `confetti`  | Festive multi-colour paper shower                | **+10** |
| `fireworks` | Layered radial firework bursts                   | **+10** |
| `joker`     | Sickly acid-green/purple burst — the trickster   | **−10** |

The **Joker** subtracts 10 points; it never costs a life, and missing any legend
(including the Joker) is always safe.

## Current roster

The bundled artifacts are original, hand-drawn SVGs (CC0 — do what you like with
them, and swap in your own any time):

| File                            | Effect    | Score   |
| ------------------------------- | --------- | ------- |
| `master-scroll.golden.svg`      | golden    | +10     |
| `shadow-seal.violet.svg`        | violet    | +10     |
| `paper-storm.confetti.svg`      | confetti  | +10     |
| `festival-scroll.fireworks.svg` | fireworks | +10     |
| `cursed-memo.joker.svg`         | joker     | **−10** |

Images are **cover-cropped into a round frame** at load (any aspect ratio fits —
the shorter side fills the disc, excess trimmed), so square images work best.
Rename the `<slug>.<effect>` part to re-assign any artifact's effect. If the
folder is empty the feature simply lies dormant (no legends spawn).

> DEV tip: in `npm run dev`, keys **1–5** force-spawn a legend of each effect
> (golden / violet / confetti / fireworks / joker) to preview the explosions.
> This hotkey is stripped from production builds (`import.meta.env.DEV`).
