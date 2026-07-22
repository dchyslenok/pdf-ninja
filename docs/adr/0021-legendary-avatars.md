# 0021. Legendary-artifact bonus items

- **Status:** Accepted
- **Track:** Web
- **Priority:** P2
- **Deciders:** Dmytro
- **Date:** 2026-07-10
- **Depends on:** [0006](0006-game-loop-and-simulation-architecture.md), [0007](0007-physics-and-slice-detection.md)

## Context and problem statement

We want a fun, crowd-triggering surprise: rare **legendary artifacts** (scrolls, seals,
cursed memos) that fly up mid-run. Unlike files, they are not sliced into halves — catching
one **detonates a spectacular effect** and pays out instantly (+10; the Joker pays −10). They
must appear rarely and **at most once each per run**. Anyone should be able to add or swap art
over time, so adding one must need **no code change**. The question is how to fit this onto
the existing data-driven game without special-casing the core, and how content lands.

## Decision drivers

- Reuse the existing seams (kind registry, pure effect factories, decoupled event sink) —
  don't branch the game loop or renderer per-item.
- Content is drop-in: non-engineers add an artifact by putting a file in a folder.
- Robust offline / pre-art: an empty folder or a failed image must not break play.
- Effects are the payoff — they must look great, using the particle pipeline we already have.

## Considered options

- **A. One `FileKind` per artifact** — explodes the union type and the `KINDS` record; every
  new artifact is a code edit. Rejected.
- **B. Single `legend` kind + a separate registry, artifacts keyed by id** — one `legend`
  `FileKind`; a `FileObject.legendId` names which artifact; identity/score/effect live in a
  registry auto-built from the assets folder. Chosen.
- **Content: a hand-edited manifest** vs **filename convention (auto-discovered)**. Chose the
  **filename convention** — `<slug>.<effect>.<ext>`, resolved by `import.meta.glob` — so a
  drop-in needs zero code.

## Decision

A single `legend` `FileKind` that **never** spawns through `pickKind` (`available`/`weight`
are 0); the game launches legends on their own rare, once-each schedule
(`Game.maybeSpawnLegend`) and detonates a **per-legend** effect (`createLegendEffect`) instead
of the generic slice. Identity is data: `src/game/legends.ts` builds `LEGENDS` from
`import.meta.glob('../assets/legends/*')`, parsing each filename `<slug>.<effect>.<ext>` into
`{ id, name, effect, score }` (`joker` → −10, else +10; unknown/missing effect → `confetti`).
The renderer keys the artifact texture + an effect-specific idle **aura** (golden sunburst rays,
violet wave rings, confetti/fireworks twinkles, an uneasy Joker wobble) off `legendId`, with a
procedural fallback portrait if an image is missing. Catching (or smashing) a legend scores its
payout, fires a new `legend` game event, and never changes lives; **missing one never costs a
life** either. Works in both classic and kids modes.

## Consequences

- **Good:** New artifacts are pure drop-ins (name + drop the file). The core stays data-driven —
  one kind, one effect factory, one event. Effects reuse the existing glow/shockwave/particle
  pipeline, so the renderer needs no new drawing primitives. Degrades gracefully: empty folder
  ⇒ dormant; failed image ⇒ fallback portrait.
- **Bad / trade-offs:** `legendId` is a stringly-typed side-channel on `FileObject` (only valid
  for the `legend` kind). Bundled artifacts are small SVGs (Pixi v8 loads these fine). The
  imperative spawn/scoring path isn't unit-tested (consistent with the rest of `Game`); the pure
  registry + effect factories are.
- **Follow-ups:** Swap in your own artifact art any time. A future achievement could hang off the
  `legend` event (e.g. "caught a golden legend").

## Research / open questions

Grounded in the shipped game architecture (ADRs 0006/0007) rather than a separate spike. Open:
final roster of legends and per-artifact effect assignment (owned by content, not code).
