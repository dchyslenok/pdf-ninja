# PROJECT_AUDIT — Achievements module (Phase 0)

_(Historical — this is a point-in-time survey of the codebase as it was during development. The backend (Express/Postgres/Better Auth), Google auth, the online leaderboard, server-side anti-cheat, and cross-device sync described below were **removed** for the open-source client-only release; achievements, scores and records are now purely local (localStorage). The client-side facts — game loop, the `GameEvents` sink, slicing, tracker, design — still hold.)_

> Mandated by `docs/reference/achievements-module-universal.md` §1. This is the
> factual survey the achievements design is built on. Every claim is grounded in
> code with `file:line` citations. Where a fact could not be established it is
> marked **unknown** with the assumption taken.
>
> **Headline:** the codebase was pre-architected for this module. `src/game/events.ts`
> already defines a `GameEvents` sink and a fully-typed `GameEvent` union, and the
> game core already fires an event at *every* game fact. Integration is additive —
> no game-core, renderer, or physics file needs to change.

---

## 1.1 Technical audit

### Stack & architecture
- **Web** (`package.json`): React 19, React Router 7, Zustand 5, PixiJS 8 (+`pixi-filters`),
  `@mediapipe/tasks-vision` 0.10, Vite build, Vitest. Plain CSS with custom-property design
  tokens — no CSS framework, no CSS Modules.
- **Backend** (`backend/package.json`): Express 5, TypeScript ESM (`.js` import specifiers),
  Drizzle ORM 0.45 (node-postgres), Better Auth 1.6 (Google + anonymous), Vitest + supertest.
- **How subsystems are added**: the game core uses **constructor dependency injection** for
  cross-cutting concerns — `GameSounds` (`src/game/Game.ts:189-205`) and `GameEvents`
  (`Game.ts:281-282`, optional 5th constructor arg) are injected sinks the core fires into but
  never imports. The achievements module follows the same inversion of control. On the backend,
  each domain is one `express.Router()` in `backend/src/routes/*.ts`, mounted in
  `backend/src/index.ts:67-76`. Client persistence is thin localStorage wrappers in
  `src/lib/storage.ts`.

### Game loop
- `requestAnimationFrame`, owned by the imperative core (not the Pixi ticker — the renderer is
  `autoStart:false`, `src/render/PixiRenderer.ts:466`). Loop: `Game.start()` →
  `Game.frame` (`src/game/Game.ts:333,345-399`), re-scheduling itself each frame.
- **Budget**: browser rAF cadence (≈60 Hz). `dt` is real and **clamped to 33.3 ms** (`1/30`,
  `Game.ts:348`) as a spiral-of-death guard. The blade spring sub-steps at a fixed `1/240` s
  (`Game.ts:41`). **Achievement work must stay off the hot path** — event handling is O(catalog)
  bookkeeping and must never allocate/persist per frame (see §2.4 / DESIGN_DECISIONS §D3).

### Event model — **the integration channel already exists**
- `src/game/events.ts`: `interface GameEvents { emit(event: GameEvent): void }` (`:52-54`) and
  a discriminated `GameEvent` union (`:23-49`). The core calls `this.events?.emit({...})` at each
  fact site. There is **no** general pub/sub bus, `mitt`, or observer registry — this single
  injected sink is the intended and only contact surface. Its own docstring (`events.ts:6-8`):
  *"the achievements module's only contact with the game … Adding an achievement touches
  `src/achievements/catalog.ts` only, never the game."*
- Zustand (`src/store/useAppStore.ts`) is the *other* channel, but coarse and lossy
  (HUD snapshot only, `focus` quantized, no live combo, no per-slice kind). **Not** suitable as
  the achievements source; the event sink is.
- **The one gap**: the sink is not passed in yet. `src/screens/GameScreen.tsx:203` builds
  `new Game(pointer, onState, renderer, audioRef.current!)` — 4 args, no `events`. Wiring = build
  an engine implementing `GameEvents` and pass it as arg 5.

### Points of game facts — the hook map
All from `src/game/Game.ts`. Payloads defined in `events.ts:23-49`. `scoreTotal`/`lives`
reflect state *after* the mutation at the site.

| Semantic fact | Event | Site | Payload |
|---|---|---|---|
| Run starts (after countdown) | `runStart` | `Game.ts:326-330` | `{mode, twoSwords}` |
| File sliced by blade | `slice` | `Game.ts:893-900` | `{kind, viaPunch:false, atEdge, lives, scoreTotal}` |
| File cleared by super | `slice` | `Game.ts:505-512` | `{kind, viaPunch:true, atEdge:false, lives, scoreTotal}` |
| Combo closes (≥3) | `combo` | `Game.ts:965-970` | `{count, viaPunch, scoreTotal}` |
| Super strike fired | `punch` | `Game.ts:525-530` | `{smashed, bombsCleared, scoreTotal}` |
| Fist-thrust attempt (any focus) | `punchAttempt` | `Game.ts:365` | — |
| Life lost | `lifeLost` | `Game.ts:1019` | `{cause:"bomb"\|"miss", lives}` |
| Life gained | `lifeGained` | `Game.ts:996` | `{lives, source:"heart"\|"milestone"}` |
| Bullet-time toggled | `bulletTime` | `Game.ts:420` | `{active}` |
| Focus drained to 0 in bullet-time | `focusEmpty` | `Game.ts:431` | — |
| Easter-egg gesture confirmed | `gesture` | `Game.ts:362` | `{id: GestureId}` |
| Game over | `runEnd` | `Game.ts:1028-1033` | `{mode, score, level, twoSwords}` |

Derived facts (no dedicated event — compute in the handler):
- **Bomb sliced** → `lifeLost{cause:"bomb"}` (a bomb does *not* emit `slice`; `Game.ts:878-887`).
- **Heart sliced** → `slice{kind:"heart"}` then `lifeGained{source:"heart"}`.
- **Level up** → no event; read `level` off `slice`/`combo` payloads' surrounding state or the
  store's `score.level` (`useAppStore.ts`), or take it from `runEnd.level`.
- **Score total** → carried on every `slice`/`combo`/`punch` as `scoreTotal`.

### Level / difficulty / energy
- **No "KI" resource** by that name — the energy is **`focus`** (0..1, `Game.ts:258`), shown in the
  HUD labelled "KI". Drains during bullet-time (open palm / Shift), regens otherwise
  (`updateBulletTime`, `Game.ts:410-438`).
- **Super strike = the "punch"/"smash"** (fist-thrust at camera / Space / click). Costs `0.9` focus,
  drains the meter (`Game.ts:140,480`); `handlePunch`→`executePunch` (`Game.ts:452-531`).
- **Levels are time-driven, not score-driven**: `progress()=min(elapsed/120s,1)`,
  `level=1+floor(progress*9)`, `MAX_LEVEL=10` (`Game.ts:83,708-718`). Lives `START=3, MAX=5`;
  bonus life every 100 pts (`Game.ts:67-68,113,980-983`). **Kids mode**: no lives, no bombs,
  never ends (`types.ts:159-161`).

### Slicing mechanic
- Input is abstracted behind `PointerSource.read(): NormalizedPoint[]`
  (`src/tracking/PointerSource.ts:10-43`) — one point per blade slot, `x,y∈[0..1]`, flags
  `present, palmOpen, fist, punch, gesture`. Read once per frame (`Game.ts:358`).
- A cut registers when the blade tip's speed ≥ `600 px/s` (`activeCut`, `Game.ts:635-645`); hit test
  in `collide()` (`Game.ts:837-915`, segment-vs-circle `Game.ts:1086-1100`).

### Storage of progress
- Client only, via `src/lib/storage.ts`: safe `read/write` wrappers, keys
  `pdfninja.profile / .settings / .best` (`:5-7`). No Zustand `persist`, no IndexedDB. Calibration
  has its own key `pdfninja:calib3` (`src/tracking/calibration.ts:38`).
- Server (`backend/src/db/schema.ts`): a `stats` table already exists —
  `{userId, totalScore (bigint), bestLevel, supers, updatedAt}` (`schema.ts:205-215`), written
  server-side in the run-finish transaction (`runs.ts:168-211`). This is a ready source of truth
  for ladder conditions. There is **no achievements table yet**.
- **Multiple devices/profiles**: yes — a Google user can play on several browsers; a guest
  (anonymous Better Auth user) is per-browser. Sync/rollback is discussed in DESIGN_DECISIONS §S.

### Existing saves / migrations
- Client: ad-hoc JSON per key, no schema version field today. The module introduces its own
  versioned envelope (DESIGN_DECISIONS §D3), it does **not** touch existing keys.
- Server: Drizzle SQL migrations in `backend/drizzle/`, generated by
  `npm --prefix backend run db:generate`, **applied at startup** (`backend/src/db/migrate.ts:7-10`,
  called from `index.ts:102` and every test `beforeAll`). Next migration is `0005`.

### UI layer
- React DOM for all chrome; PixiJS only for the game canvas + menu ambient scene. Routing in
  `src/App.tsx:15-30`; **a `/achievements` route already exists as a `Placeholder`**
  (`App.tsx:23`, title "Wall of Seals"), the menu nav entry and `AchievementsIcon` are already live
  (`src/screens/StartScreen.tsx:29`, `src/components/icons.tsx:150-152`).
- **No portal/overlay framework** — surfaces reimplement with shared conventions. Existing toast:
  `.toast` fixed bottom-center, `role=status aria-live=polite`, z-index 30
  (`src/styles/components.css:654-680`), two ad-hoc instances (menu, game). The **game-over
  overlay** is an inline dialog in `GameScreen.tsx:416-450` (z-index 70) showing score + a
  `.gostat` row — the natural home for a run-end achievements summary + "next goal".
- **Quiet zones** during play (from the HUD layout, `src/styles/game.css`): HUD pinned top,
  hint pinned bottom, play field centre kept clear. Bottom-right / bottom band is free for toasts.

### Localization
- **Single language (English), no i18n library.** All strings are inline JSX literals; voice is
  "ninja/clan/forge" ("Join the clan", "The Ascent", "Wall of Seals"). Achievement copy stays
  inline in the same voice. Introducing i18n would be a new dependency — out of scope.

### Platform achievement systems
- **None** (no Steam / Game Center / consoles). The module is self-contained; the only external
  system is our own backend. No bridge/sync problem.

### Input as a sensor — capability map (for gesture secrets, §2.7)
- **Stack**: MediaPipe Tasks Vision `HandLandmarker`, `.task` float16 model, GPU delegate,
  `runningMode:"VIDEO"`, loaded from CDN (`src/tracking/HandTracker.ts:1-16,350-357`).
- **A single-frame gesture classifier already ships** and already fires `gesture` events to the
  game. Confirmed recognizers in `HandTracker.ts`: `thumbsUp` (`:270-272`), `fingerGun` (`:275`),
  `peace` (`:277`), `middleFinger` (`:279`), two-hand `heart` (`isHeart`, `:284-291`), behavioural
  `still` (3 s motionless, `:611-625`) and `wave` (`:627-650`). `fist` and `palmOpen` are detected
  and surfaced on the point (`:225-238`) but used for gameplay (bullet-time / cut-suppression), not
  emitted as `GestureId`s. All static poses are **hold-to-confirm** `GESTURE_HOLD_MS=600` with a
  per-id `GESTURE_COOLDOWN_MS=2500` (`:107-108`) — anti-false-positive machinery already built.
- **Hands**: `HandLandmarker` configured `numHands = maxHands` (default 1), but the only call site
  passes **1** (`GameScreen.tsx:180`). Two-hand gestures (`heart`, "two hands present") are coded
  but **cannot fire today**; enabling them = construct with `2` (+ a second-hand inference cost).
- **Landmarks**: normalized 21-point 2D per hand (z, `worldLandmarks`, and `handedness` are
  available from the model but currently unused). Position→blade uses index fingertip (landmark 8),
  one-euro filtered, velocity-led (`:475-551`).
- **Reliability caveats**: 2D distance-from-wrist ratios → scale/rotation invariant in-plane but
  degrade on tilt/foreshortening; left/right not distinguished (handedness unread). `atEdge`
  (hand at play-area border) is already computed and carried on `slice` events (`Game.ts:861`).
- **Privacy**: inference is fully on-device; only the reduced `NormalizedPoint` (and, upstream, the
  semantic `gesture` id) leaves the tracker. No frames/video are transmitted (see §1.4).

---

## 1.2 Game-design audit

- **Core loop / skill vs luck**: slicing under time pressure; skill = swing speed, precision,
  combo chaining, focus/super management, not losing lives. Spawns are pseudo-random (luck), so
  **mastery achievements key on skill signals** (no-damage runs, super-less runs, combo size,
  fast focus fills), never on lucky spawns.
- **Session structure**: a run is 3 lives (classic), difficulty ramps over 120 s to level 10, ends
  at Game Over. **Natural pause = the game-over overlay** — that is where the run-end summary and
  "next goal" live. Kids mode never ends (achievements requiring `runEnd` are honestly
  unreachable there; catalog notes the mode caveat).
- **Existing meta-progression**: per-browser best score and lifetime `stats` (`storage.ts`,
  localStorage). Achievements **complement** these — they reward variety and mastery, not just peak
  score, and reuse `stats` for ladder thresholds rather than duplicating counters.
- **Economy of numbers (measured)**: see DESIGN_DECISIONS §B for the measurement method and the
  novice/skilled per-run figures used to calibrate ladder thresholds. Levels are time-gated
  (≤10/run), which bounds the `bestLevel` ladder.
- **Behaviours harmful to the game** (achievements must never reward): stalling/AFK to farm time,
  suicide to trigger a "lose then…" condition as a grind, re-slicing halves (scores nothing by
  design, `Game.ts:922-944`), spamming supers. The catalog avoids thresholds that incentivise these.
- **Audience & tone**: a closed corporate hackathon audience (colleagues). Tone: playful,
  self-aware office/ninja humour; provocative gags (e.g. a rude gesture → mock "policy violation")
  are acceptable *as the game joking with the player*, per §1.4, never as insult.

---

## 1.3 Design audit

- **Tokens** (`src/styles/tokens.css:12-44`) — the module inherits these, introduces no new base
  colours: `--ink #060810`, `--steel #16244a`, `--steel-dim #0d1526`, `--moonlight #7fa8d8`,
  `--moon-text #dfe9ff`, `--ember #ff3018`, `--ember-soft #ff5533`, `--ember-hot #ffb199`,
  `--ember-deep #b22212`, plus the `--moon-*`/`--ui-*` text ramp and `--flash #fff2ec`.
- **Type**: `--font-display 'Shojumaru'` (headings/scores, weight 400), `--font-ui 'Rajdhani'`
  (labels, uppercase + wide tracking). Fonts vendored in `src/assets/fonts/`.
- **Signature shape**: not `border-radius` — **beveled "cut-steel" `clip-path` polygons** with a
  1.5px inset `::before` fill (border-gradient trick), and an **octagonal seal** (30/70 polygon)
  already used for leaderboard medals (`leaderboard.css:257,267`). The achievement badge is exactly
  this octagonal clan seal — it looks native, not a generic medal.
- **Brand metaphor for the badge & ritual** (§2.5): the game's world is a night dojo where you cut
  documents with a katana; the achievement artefact is a forged **clan seal**, and the grant ritual
  is **one blade-sweep across the seal** (the same katana that cuts files). Wall = "The Seal Wall".
- **Icon system**: inline SVG React components (`icons.tsx`), recolour via `currentColor`,
  `aria-hidden`. Seal glyphs are added as vector paths — no external assets, consistent with the
  project (the design PoC uses game-icons.net CC-BY silhouettes; see DESIGN_DECISIONS §D5 for
  licensing).
- **Quiet zones**: covered in §1.1 (UI layer).
- **Accessibility already in the codebase**: global reduced-motion kill-switch
  (`base.css:65-72`), `:focus-visible` ember ring (`base.css:52-55`), `.sr-only` + an `<h1
  class=sr-only>` per screen, consistent ARIA (`role=dialog/status/tablist/progressbar`,
  `aria-live`), and a full focus-trap modal to copy (`AuthModal.tsx:43-97`). **The module must meet
  or exceed this bar.**

---

## 1.4 Identity & social-contour audit

- **Auth & profile** (`backend/src/auth.ts:85-144`): Better Auth with **Google** (scopes
  `openid,email,profile`) and an **anonymous** plugin (nick-only guests, ADR 0020). Per user we
  have `id, name, email, image` (Google avatar), `isAnonymous` (`schema.ts:27-38`). **No `domain`
  column** — derive from `email` if needed. `requireAuth` takes identity from the session, never the
  body (`middleware.ts:15-20`). On signup a `player` (unique nick) + zeroed `stats` row are seeded
  (`auth.ts:47-75,129-131`) — the seed point for any per-user achievement row.
- **Backend for social features**: exists. Template for reading another player is
  `GET /api/players/:userId/profile` with the **hidden→404** privacy rule (`profile.ts:191-206`);
  the leaderboard already handles `hidden`, `authorized` (Google vs guest), and `prov`
  (`leaderboard.ts`). This is what the "view a colleague's collection" feature extends.
- **Data integrity / cheating**: closed corporate circle → moderate threat. The project already
  runs **server-side anti-cheat** on ranked runs (`backend/src/routes/anticheat.ts`, applied in
  `runs.ts:122-162`). Achievements adopt a **proportionate** stance (DESIGN_DECISIONS §I): score/
  level/super ladders are *derived server-side from validated run data* and cannot be forged;
  gesture/behaviour secrets are client-attested (forging one only spoils your own wall — no
  leaderboard value beyond a secret count) and rate-limited.
- **Privacy** (absolute rule): the camera stream and frames **never leave the device** — MediaPipe
  runs locally; only `NormalizedPoint`/`gesture` ids cross the tracker boundary, and only an unlocked
  achievement **id** reaches the server. Verified: `HandTracker` posts nothing; there is no upload
  path. No new PII is collected; the profile shows only name/avatar/records/awards already exposed
  by the leaderboard, and `player.hidden` lets a user opt out of being viewed.
- **Community culture**: closed clan → word-of-mouth about secrets is the main growth channel;
  humour must stay corporate-appropriate ("the game jokes *with* you"). Real people's likeness
  (e.g. a CEO avatar) is **not** used without explicit recorded consent — the catalog uses a
  maskot/silhouette fallback instead (see DESIGN_DECISIONS §D2 note on `heart`/`corporate`).

---

## Assumptions log (facts marked unknown)
- **Economy numbers**: no telemetry pipeline exists; novice/skilled per-run figures are obtained by
  *simulation + local playtest* (method in DESIGN_DECISIONS §B), not production data. Assumption:
  the design-prototype thresholds (`totalScore` 500/2500/10000, `bestLevel` 3/5) are a sane starting
  point and are re-checked against the measurement before shipping.
- **CEO/real-likeness consent** for the "heart → CEO avatar" gag: **not obtained** → the catalog
  ships the maskot/silhouette fallback and leaves the real-avatar swap as a consent-gated follow-up.
- **`TOTAL_NINJAS` / lived-rarity counts**: the design prototype mocks these; production serves them
  from the backend `stats`/awards aggregate. Assumption: a `foundBy` count endpoint is provided by
  the social layer (DESIGN_DECISIONS §S).
