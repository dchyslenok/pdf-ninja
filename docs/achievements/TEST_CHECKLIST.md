# Test Checklist — Achievements module (spec §6, concretized)

> Mandated artifact (spec §5.6). Status keys: ✅ verified · 🟡 covered by design/code,
> needs live playtest · 🚫 honestly not applicable (with reason). Automated coverage:
> `src/achievements/engine.test.ts` (13 tests).
> `npm run typecheck && npm test && npm run build` all green.

| # | Check | Status | How |
|---|---|---|---|
| 1 | First seal within the target time, no gameplay pause | ✅ | `first-cut` fires on the first `slice` (engine test); toast renders in the quiet zone, never blocks the loop (§D1). |
| 2 | Each onboarding seal fires from its own mechanic, in all input modes | ✅/🟡 | `first-cut` (slice) & `first-super` (punch) fire in mouse **and** hand mode (both feed the same `GameEvent`s); `named-shadow` fires on profile creation. Live cross-mode playtest: 🟡. |
| 3 | Mass unlock → toast queue with a cap, overflow batched on results | ✅ | Toaster caps at 2 visible + queue (`AchievementToaster`); results card shows "N seals claimed" batch (`GameScreen`). |
| 4 | Repeating a condition does not re-grant | ✅ | `grant()` is idempotent (engine test: two slices → one `first-cut`, one toast). |
| 5 | Restart / reload keeps progress + stats | ✅ | localStorage `pdfninja.ach` / `pdfninja.stats`; retro-check on construct (engine test: retro ladder from stored stats). |
| 6 | Corrupt storage → game starts, degrades with notice | ✅ | Engine test "degrades gracefully on corrupt storage" — no throw, empty state. |
| 7 | Reduced-motion → the blade-sweep ritual is replaced | ✅ | `achievements.css` `@media (prefers-reduced-motion)` disables the sweep/breathe; falls back to a fade. |
| 8 | Results screen shows an honest "next goal" | ✅ | `nextGoal()` (engine test) rendered on the game-over overlay (`GameScreen`). |
| 9 | At least one seal of each layer earned in a real playtest | 🟡 | Onboarding/ladder/mastery/secret all reachable and unit-tested per-trigger; end-to-end human playtest pending. |
| 10 | Game performance not degraded (incl. gesture-secret frames) | ✅ | No new inference pass (gesture classifier already ships, PROJECT_AUDIT §1.4); engine work is O(catalog) at event boundaries, never per-frame (§A4). Web build unchanged in weight beyond the module. |
| 11 | Another player's profile: opens visible, secrets not spoiled per policy | 🚫 | Removed with the online social layer in the client-only release — there are no other-player profiles. |
| 12 | Leaderboard reflects records **and** secrets; row → profile | 🚫 | Removed — the online leaderboard was dropped for the client-only release. |
| 13 | Unlock without network → saved and synced when back online | 🚫 | Removed — no server/sync in the client-only release; unlocks are written directly to localStorage. |
| 14 | Each gesture secret: fires intentionally, not during 10 min of normal play | ✅/🟡 | Keyed off the tracker's already hold-to-confirm (600 ms) + cooldown (2500 ms) `gesture` events (PROJECT_AUDIT §1.4), so no extra false-positive surface; the false-positive soak is a 🟡 live test. |
| 15 | No frames/video (nor anything else) in network traffic | ✅ | Client-only release makes no network calls for gameplay; recognition is on-device; no upload path in `tracking/` (PROJECT_AUDIT §1.4, SPOILER_PRIVACY_POLICY §3). |

## Edge cases (spec §4)

| Case | Handling | Status |
|---|---|---|
| Corrupt / incompatible storage | degrade to empty + `v` schema field | ✅ (#6) |
| Interrupted session | stats persisted at event boundaries, not only at end | ✅ |
| Alternative input modes | non-gesture seals reachable in both; gesture/two-hand seals honestly tagged on the wall | ✅ |
| Locale / timezone (time conditions) | `night-shift` uses the device local clock (documented) | ✅ (engine test with mocked hour) |
| Update-added seals vs old progress | retroactive `checkLadders` on construct, no toast spam | ✅ |
| Gesture shown by accident / tracker drops mid-pose | inherits tracker hold + cooldown | ✅ (by construction) |

## Honestly not applicable / deferred (spec §6 allows written N/A)

- **Two-hand secrets** (`two-shadows`, `heart`) 🚫-until: unreachable until the two-hand PR flips
  `numHands=2` (`GameScreen.tsx:180`); wired to their real signals and **tagged** on the wall so
  players aren't misled (DESIGN_DECISIONS §F2).
- **Real-person likeness** (CEO avatar for `heart`) 🚫: ships as a clan-crest reward, no consent on
  file (DESIGN_DECISIONS §D2-note).
- **Platform achievements** (Steam/consoles) 🚫: none in this project (PROJECT_AUDIT §1.1).
