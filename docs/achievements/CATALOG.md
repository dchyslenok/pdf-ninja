# Achievement Catalog — spec (Phase 1 artifact)

> The catalog as a readable document. The same data lives as code in
> `src/achievements/catalog.ts` (single source of truth). Every trigger maps to a real member
> of the `GameEvent` union (`src/game/events.ts`) or a client fact — see PROJECT_AUDIT §1.1.
> Icons: game-icons.net, CC BY 3.0 (Lorc, Delapouite, Darkzaitzev).
>
> **21 achievements — 3 onboarding · 5 ladder · 2 mastery · 11 secret (52 % hidden, 2× the ladders).**
> Secrets show as `???` until earned; **full secrets** (hint = —) never show even a riddle.

## Onboarding — the first minutes (one per key mechanic)

| id | name | rarity | condition (predicate) | trigger event |
|---|---|---|---|---|
| `first-cut` | First Cut | common | first `slice` ever | `slice` |
| `named-shadow` | Named Shadow | common | a local player profile exists (nick) | client (profile created / present on init) |
| `first-super` | Way of the Storm | common | first super strike ever | `punch` |

## Ladder — next step only visible; thresholds from DESIGN_DECISIONS §B

| id | name | rarity | condition | stat | target | trigger |
|---|---|---|---|---|---|---|
| `shredder-1` | Shredder I | common | lifetime score ≥ 500 | `totalScore` | 500 | stat change (`runEnd`) / retro |
| `shredder-2` | Shredder II | rare | lifetime score ≥ 2 500 | `totalScore` | 2 500 | stat change / retro |
| `shredder-3` | Shredder III | epic | lifetime score ≥ 10 000 | `totalScore` | 10 000 | stat change / retro |
| `night-1` | Night Runner I | common | best level reached ≥ 3 | `bestLevel` | 3 | stat change (`runEnd`) / retro |
| `night-2` | Night Runner II | rare | best level reached ≥ 5 | `bestLevel` | 5 | stat change / retro |

## Mastery — impossible by accident (skill only)

| id | name | rarity | condition | trigger |
|---|---|---|---|---|
| `untouchable` | Untouchable | epic | reach level 3 in a run without losing a life | `slice`/`combo` while `level≥3 && livesLostThisRun===0` |
| `iaijutsu` | Iaijutsu | legendary | refill focus from empty to a full super within 15 s | `punch` within 15 s of a `focusEmpty` |

## Secret — the centre of gravity (10; `†` = uses a project-unique input; `‡` = requires two-hand mode)

| id | name | rarity | hint (shown as ???) | real condition | trigger |
|---|---|---|---|---|---|
| `paper-storm` | Paper Storm | rare | "Why stop cutting when nothing is left to cut?" | 3 super strikes in one run | `punch` #3 this run |
| `meeting-mode` †| Meeting Mode | rare | "Perfect stillness — like you're really listening." | hold your hand motionless mid-game (tracker `still`) | `gesture:still` |
| `night-shift` †| Night Shift | rare | "The blade cuts deepest after midnight." | start a run between 00:00 and 06:00 local | `runStart` at local hour < 6 |
| `corporate` †| Corporate Policy Violation | epic | "Some gestures were never meant for the camera…" | show the camera the middle finger | `gesture:middleFinger` |
| `optimist` †| Professional Optimism | rare | "Lose everything, then smile." | thumbs-up right after a game over (cam mode) | `gesture:thumbsUp` within the post-`runEnd` window |
| `moon-salute` †| Moon Salute | rare | "Greet the moon." | wave at the camera during a run | `gesture:wave` |
| `two-shadows` †‡| Two Shadows | epic | "One hand was never the limit." | play with both hands (two-sword mode) | `runStart.twoSwords === true` |
| `lantern` †| Lantern Keeper | epic | — (full secret) | play a full run (level ≥ 8) in camera mode | `runEnd` while cam mode & `level≥8` |
| `heart` ‡| Clan Heart | legendary | — (full secret) | make a two-hand heart at the camera | `gesture:heart` |
| `sensei` | Sensei | legendary | — (full secret) | reach level 10 without a single super strike | `runEnd` with `level≥10 && supersThisRun===0` |

## The capstone (secret, legendary)

| id | name | rarity | condition | trigger |
|---|---|---|---|---|
| `the-crest` | The Crest | legendary | unlock **every other** seal on the wall | on any grant, if all non-`the-crest` ids are unlocked |

> Count reconciliation (matches `src/achievements/catalog.ts`): onboarding 3 + ladder 5 +
> mastery 2 + secret 11 = **21**. Secret layer (11): `paper-storm, meeting-mode, night-shift,
> corporate, optimist, moon-salute, two-shadows, lantern, heart, sensei, the-crest`. 11/21 = 52 %
> hidden, 2× the 5 ladders. ✅

### Feasibility & mode notes (spec §4, §2.7)
- `two-shadows`, `heart` — **require two-hand tracking** (`numHands=2`), not enabled in the shipping
  build (`GameScreen.tsx:180`). Wired to their real signals, but honestly **unreachable until the
  two-hand PR**; the collection screen tags them so players aren't misled.
- `meeting-mode, corporate, optimist, moon-salute` — **camera mode only** (gesture inputs); in mouse
  mode they cannot fire and are honestly unreachable (spec §4 alternative-input honesty).
- `optimist` — fires from a post-`runEnd` gesture window polled by the game-over overlay in cam mode
  (the main loop stops reading the pointer during the death replay, so the overlay owns the read —
  no double-read).
- `night-shift` uses the **device local clock**; documented for timezone edge (spec §4).
- Ladder stats (`totalScore, bestLevel, supers`) are tracked locally (localStorage) and accumulate
  across runs (PROJECT_AUDIT §1.1).
