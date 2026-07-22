# DESIGN_DECISIONS — Achievements module (Phase 1)

> Mandated by `docs/reference/achievements-module-universal.md` §2 and §5.2. Each
> decision: **context → options → choice → rationale** (industry practice, project
> data, or a measurement). Grounded in `PROJECT_AUDIT.md`. The catalog lives in
> `CATALOG.md`; the visibility/privacy rules in `SPOILER_PRIVACY_POLICY.md`.

---

## A. Architecture (spec §2.1)

**A1. Decoupling — reuse the pre-built event sink.**
Context: the game core already fires semantic events into an injected `GameEvents` sink
(`src/game/events.ts`, PROJECT_AUDIT §1.1). Options: (a) add a new event bus; (b) subscribe to
Zustand; (c) implement `GameEvents`. Choice: **(c)** — the module *is* the sink implementation
(`AchievementEngine implements GameEvents`), passed as `Game`'s 5th constructor arg at
`GameScreen.tsx:203`. Rationale: zero game-core changes; matches the established `GameSounds`
inversion of control; Zustand is too lossy (no live combo, quantized focus). **Decoupling proof:**
adding an achievement edits only `src/achievements/catalog.ts` — the game never learns what an
achievement is.

**A2. Declarative catalog.**
An achievement is data: `{id, layer, rarity, icon, name, desc, secret?, hint?, ladder?, step?,
stat?, target?, rule?}`. Conditions are **predicates over events + lifetime stats**, not code
branches in the game. Counter ladders declare `{stat, target}` and are checked generically; event/
gesture secrets declare a `rule(event, stats, ctx)` predicate evaluated by the engine. Rationale:
the universal spec's core principle; keeps the catalog reviewable as a table (`CATALOG.md`).

**A3. Two separate state stores.**
`stats` (lifetime counters — the source of truth for conditions) is kept **separate** from
`unlocked` (what's been earned + when + the moment-capsule context). Rationale: spec §2.1; lets us
recompute/retro-check unlocks from stats without conflating "progress" with "reward". Mirrors the
prototype (`art-tmp/js/achievements.js`). Both stores live in localStorage.

**A4. Idempotency & robustness.**
`grant(id)` is a no-op if already unlocked (exactly-once). Storage reads are try/caught and degrade
to an empty, in-memory state with a one-line console notice — **a corrupt save never crashes the
game** (PROJECT_AUDIT §1.1; spec §4). A schema `v` field enables migration. **Writes happen at
event boundaries, never inside the rAF frame body** — the engine buffers stat mutations and flushes
to localStorage on run-end and on unlock, honouring the 33.3 ms frame budget (PROJECT_AUDIT §1.1).

---

## B. Economy measurement (spec §2.3, §1.2) — thresholds are measured, not invented

Method (no telemetry pipeline exists, PROJECT_AUDIT assumptions): read the scoring model from
`src/game/kinds.ts` + `Game.ts` and compute expected per-run yield, cross-checked by local
playtest.

Model: files score **1 pt** (pdf/doc/img) or **2 pt** (zip/photo/heart), bombs **0**
(`kinds.ts:78-155`); a swipe of **≥3 files within 0.4 s** adds a bonus equal to the file count
(`Game.ts:952-954`); a bonus life every 100 pts. Spawn interval ramps **2.4 s → 0.5 s** over 120 s,
batches **1 → 2**, soft cap 6 live files (`Game.ts:83-95`). A full 120 s run presents ≈130–150 files.

Result:
- **Novice run** (dies ~30–45 s, level ~3, ~50 % hit rate, rare combos): **≈ 20–80 pts**.
- **Skilled full run** (survives to level 10, high hit rate, frequent combos): **≈ 150–300 pts**.
- **Levels** are time-gated: `level = 1 + floor(progress·9)`, `progress = elapsed/120 s` — **L3 ≈
  27 s, L5 ≈ 53 s, L10 = the full 120 s** survived.

Threshold calibration (lifetime, cumulative unless noted):
| Ladder | Stat | Steps | Justification |
|---|---|---|---|
| Shredder | `totalScore` | 500 / 2 500 / 10 000 | I ≈ a handful of runs (one session); II ≈ ~15–40 runs; III = a long-haul epic. Non-linear step ×5 (spec: nonlinearly growing). |
| Night Runner | `bestLevel` (max) | 3 / 5 | Survive ≈27 s / ≈53 s in a single run. L10 reserved for the `sensei` mastery secret. |

These match the design prototype and are re-checked here against the measured model; any playtest
adjustment is recorded back into this section (spec §2.3).

---

## C. Catalog shape — secrets are the centre of gravity (spec §2.2, §7.4)

Choice: **21 achievements**, of which **11 are secret (52 %)** and only **5 are ladders** — secrets
outnumber ladders 2:1, satisfying the "≥50 % hidden" and "secrets are the centre of gravity"
principle. Layer split: **3 onboarding, 5 ladder, 2 mastery, 11 secret**
(7 of the 11 secrets carry a riddle hint; 4 are *full* secrets with no hint at all). Of the 11
secrets, **8 use project-unique inputs** (gesture/camera/time) rather than counter variations —
exceeding the "≥50 % of secrets must be unique" completion criterion (spec §7.4). Full table +
predicates in `CATALOG.md`.

Rarity scale `common < rare < epic < legendary` drives badge treatment and sort. Naming is in the
clan/dojo voice (spec §1.2 tone). Onboarding covers one achievement per key mechanic a player must
learn: **first cut** (slicing), **profile** (identity), **first super** (the focus/super system).

---

## D. Delivery (spec §2.4) & design (spec §2.5)

**D1. Toast on unlock — no gameplay pause.**
A slim toast in the **bottom-right quiet zone** (PROJECT_AUDIT §1.3), `aria-live=polite`, **max 2
on screen**, the rest queued; overflow is shown as a batch on the next results screen. **The
signature ritual is one katana blade-sweep across the seal** (the same blade that cuts files) —
one expressive moment, not a particle storm. Rarity escalates the copy and dwell time
(common/rare 4.2 s → legendary 5.6 s), benchmarked on the Xbox rare-achievement flow. Reduced-motion
replaces the sweep with a plain fade (spec §2.5; codebase already has a global reduced-motion
kill-switch, PROJECT_AUDIT §1.3).

**D2. Results screen = "unfinished business", not an epitaph.**
The game-over overlay (`GameScreen.tsx:416-450`) gains: (1) a batch of **seals earned this run**,
and (2) a mandatory **"Next goal"** — the nearest locked, measurable, non-secret achievement with a
progress bar. This is the primary "one more run" hook (spec §2.4). Kids mode has no game-over, so its
results hook is the collection screen instead.

**D3. Collection screen — "The Seal Wall".**
Replaces the `/achievements` placeholder (`App.tsx:23`). Sections by layer; each tile shows
open / locked-with-progress / secret-as-"???". A summary "X of Y · secrets found N of M", the pinned
next goal, and lived-rarity ("found by N of the clan") on every tile — including hidden ones, as
rumor fuel. An empty wall reads as an **invitation** ("every seal awaits its first cut"), not a
scold (spec §2.4). Follows the project's "quiet screen" template (ambient bg + Escape + back button).

**D4. Badge = the clan seal.**
An octagonal cut-steel plate (the project's existing seal shape, `leaderboard.css:257`) with a
rarity edge/glow and a vector glyph; locked secret shows a `?`. No `border-radius`; uses the
signature `clip-path` bevel. Ported verbatim in spirit from `art-tmp` so it looks native.

**D5. Icons — vector, no external runtime assets.**
Glyphs are inline SVG paths (game-icons.net, **CC BY 3.0** — authors Lorc, Delapouite, Darkzaitzev;
attribution recorded in the catalog source header), consistent with the project's inline-SVG icon
system (`icons.tsx`). No network fetch, no image files.

**D6. Quality quotas.** Text contrast ≥ 4.5:1 (uses the project's `--moon-text`/`--moon-2` ramp,
already compliant), visible `:focus-visible` ring, reduced-motion variants, and — if an unlock sound
is added — it is quieter than gameplay sfx and follows the master mute (deferred; the ritual is
visual for v1).

**D2-note (real likeness).** The "heart → CEO avatar" gag from the spec's examples is **not** shipped
with a real person's image (no recorded consent, PROJECT_AUDIT §1.4). The `heart` secret ships with a
maskot/clan-crest reward instead; a consent-gated avatar swap is a documented follow-up.

---

## E. Balance & anti-inflation (spec §2.3)

After the ~first-minute onboarding burst, unlock frequency drops sharply (target ≈ 2–3 per session,
calibrated to a ~1–3 min run). No achievement rewards a behaviour flagged harmful in
PROJECT_AUDIT §1.2 (no AFK/time-stalling thresholds, no "die on purpose to grind", re-sliced halves
score nothing by design). Ladder steps grow ×5 (non-linear). Ladder thresholds are revisited after
playtest and the measurement (§B) is attached here.

---

## F. Gesture / behaviour secrets (spec §2.7) — designed within the real capability map

Grounded strictly in the tracker audit (PROJECT_AUDIT §1.4): the classifier already fires
`thumbsUp, fingerGun, peace, middleFinger, wave, still` and detects `fist`/`palmOpen`/`atEdge`; all
static poses are hold-to-confirm (600 ms) + per-id cooldown (2500 ms). **We reuse these — no second
model, no extra inference pass** (spec §2.7 rule 5). Design rules honoured:

1. **Reliability > wit.** Every gesture secret keys off an *already-debounced* `gesture` event or an
   `atEdge`/`still` signal, so it inherits the hold+cooldown anti-false-positive machinery. Secrets
   that resemble game inputs (fist ≈ super) are keyed off the *confirmed gesture id*, not raw poses.
   We add a per-secret in-run cooldown and require the pose *outside* the act of cutting where it
   could misfire.
2. **Two-hand gestures** (`heart`, "two shadows" both-hands) require `numHands=2`, which the shipping
   build does **not** enable (`GameScreen.tsx:180`). Decision: these two secrets are authored and
   wired to fire from the existing `heart`/two-slot signals, but are **flagged "requires two-hand
   mode"** in the catalog and are honestly unreachable until the two-hand PR flips `maxHands` — we do
   **not** fake them (spec §2.7 rule 2; §4 alternative-input honesty).
3. **Appropriateness.** `middleFinger` → "Corporate Policy Violation" is shipped as the game joking
   *with* the player (a mock reprimand), consistent with the corporate-but-playful tone
   (PROJECT_AUDIT §1.2/§1.4). No insult, no real-person likeness.
4. **Privacy absolute.** Recognition is on-device and nothing leaves the device — unlocks are stored
   locally (SPOILER_PRIVACY_POLICY). No frame/video leaves the device — verified, no upload path.
5. **No perf cost.** Same landmark frame, existing classifier; the engine's gesture handling is O(1)
   map lookups. No new model.
6. **Observable grant** (rumor fuel): each gesture secret's toast runs the full blade-sweep ritual so
   a colleague nearby sees the reaction.

Gesture/behaviour secrets shipped (see CATALOG for predicates): `night-shift` (after-midnight),
`optimist` (thumbs-up right after losing), `corporate` (middle finger), `meeting-mode` (hand still
10 s mid-game), `moon-salute` (kneel/greet — via a `wave`/gesture before the fight), `paper-storm`
(3 supers in one run), `lantern` (a full run in camera mode). Two-hand-gated: `two-shadows`, `heart`.

---

## G. Social layer (spec §2.6) — proportionate to a closed clan

_(Historical — the online social layer described in this section (server profiles, shared leaderboard, cross-device sync) was removed for the open-source client-only release; achievements and records are now purely local.)_

**G1. Player profile.** Extends the existing `GET /api/players/:userId/profile`
(`profile.ts:191-206`): add the viewer-appropriate achievement collection + a secrets-found count.
Reachable from a leaderboard row and from your own wall ("see the clan").

**G2. Leaderboard.** Beyond score, surface **social achievement metrics**: total seals opened and
secrets found. A separate **"Explorers" ranking by secrets found** rewards a different player type
than the score board (spec §2.6). v1 adds the counts to the existing board response and an explorers
sort; the full separate screen is a documented follow-up.

**G3. Spoiler policy** — full rules in `SPOILER_PRIVACY_POLICY.md`. Summary: on **your own** wall you
see everything; on **another** player's wall an unlocked secret shows its **seal + rarity + "secret
found"** but **not its name, condition, or hint** unless *you have also unlocked it*; full secrets
(no-hint) never reveal their condition to anyone who hasn't earned them. This protects the catalog's
mystery — the core value — from being turned into a spoiler wiki by the first veteran profile.

**G4. Privacy.** Only game-relevant data is shown (name, avatar, records, awards, secret count);
`player.hidden` opts a user out of being viewed (existing hidden→404 rule reused); no "hours played
in work time" or any metric readable as employee evaluation (spec §2.6).

**G5. Sync / merge.** Local progress and the server profile converge by **union** — an achievement
is never taken away on conflict (two devices, reinstall): `merged = local ∪ server`, unlock time =
the earliest of the two. Gesture-secret grants queue **offline** and flush when the network returns,
so no unlock is lost (spec §2.6, §4). Client is source-of-truth for gesture/behaviour secrets;
server is source-of-truth for score/level/super ladders (derived from validated runs, §I).

---

## H. Retroactivity (spec §2.4)

On engine init and after each stat change, `checkLadders()` grants any counter achievement whose
stat already meets its target and grants it **without toast spam** on init (silent retro-grant),
toasting only genuinely fresh unlocks during play. New achievements shipped in an update are picked
up the same way for a player with old progress (spec §4).

---

## I. Data integrity (spec §2.6, §1.4) — proportionate

_(Historical — the client-only release has no server, so there is no server-side derivation or
anti-cheat; all progress is local and unranked. The original proportionate stance is kept below for
context.)_

- **Score/level/super ladders**: awarded/derived **server-side** from already-anti-cheated run data
  (`runs.ts` + `anticheat.ts`), so they cannot be forged for leaderboard value.
- **Gesture/behaviour secrets**: client-attested (the id is posted on unlock). Forging one only
  populates the forger's own wall; it carries no score-board value beyond the secret count, which we
  accept for a closed corporate audience (spec §1.4 "proportionate"). The award endpoint validates
  the id against the catalog and rate-limits, so it can't be used to spam arbitrary data.

---

## J. Edge cases addressed (spec §4) — see TEST_CHECKLIST for verification

Corrupt/incompatible storage → degrade + notice (A4);
interrupted session → stats persisted on key events, not only at end (A4); alternative input modes →
non-gesture achievements reachable in both mouse & hand modes, gesture ones honestly flagged (F2);
locale/timezone for time conditions → `night-shift` uses the device local clock, documented; update-
added achievements → retroactive check (H); gesture shown by accident / tracker drop mid-pose →
inherited hold+cooldown (F1).
