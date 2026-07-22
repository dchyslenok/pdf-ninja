# Spoiler & Privacy Policy — Achievements social layer (spec §2.6, §5.5)

_(Historical — the online social layer (viewing other players' profiles, the shared leaderboard, and cross-device sync) was removed for the open-source client-only release. Achievements and records are now stored purely on-device (localStorage) and nothing is uploaded. §1, §2, §4 and §5 below describe the original online design; §3's on-device privacy guarantee still holds — strengthened, since now **no** achievement data leaves the device either.)_

> What is visible on another player's profile, what stays hidden, and what leaves the device.
> The catalog's mystery is its core value; this policy exists so the first veteran's profile does
> not become a spoiler wiki.

## 1. Visibility of another player's seals

Let *V* = the viewer, *P* = the profile owner, and consider one achievement *a*.

| a's layer | On **P's own** wall (V = P) | On **another** player's wall (V ≠ P) |
|---|---|---|
| onboarding / ladder / mastery (not secret) | name, description, date, progress | name, rarity, unlocked/locked (no progress detail) |
| secret **with hint**, unlocked by P | full name + "secret found" + date | **seal + rarity + "Secret found"**; name shown **only if V has also unlocked *a***, else `???` |
| secret **with hint**, locked for P | `???` + the riddle hint | not shown as locked detail — just counts toward "N of M secrets" |
| **full secret** (no hint), unlocked by P | full name + "secret found" + date | **seal + rarity + "Secret found"**; name/condition **never** revealed unless V also unlocked it |
| any secret, locked for P | `???` (+ hint if any) | contributes only to the "secrets found" tally, never its identity |

**Rule of thumb:** on someone else's wall you always see *that* they found a secret and how rare it
is (rumor fuel — spec §2.6 "slухи как механика"), but **never how to get it** unless you've earned it
yourself. Full secrets never leak their condition to anyone who hasn't found them. This is enforced
**server-side**: the `GET /api/players/:id/profile` response is redacted for V ≠ P before it leaves
the backend — the client is never sent the secret's name/condition it isn't entitled to.

## 2. What the profile shows (privacy — spec §2.6)

Only game-relevant identity and progress: **display name, avatar** (from Google, or a mask for
guests), **records** (best score/level per discipline), **seals opened (X/Y)**, **secrets found
(N/M)**, and the redacted collection per §1. Nothing that reads as an employee metric (no play-time
during work hours, no session timestamps beyond an achievement's own date).

- **Opt-out:** `player.hidden` (existing column) hides a profile from others — the existing
  `hidden → 404 to non-owners` rule is reused unchanged (`backend/src/routes/profile.ts:191-206`).
- Guests (anonymous users) appear with a mask avatar and their nick only.

## 3. What leaves the device (spec §1.4, §2.7 rule 4 — absolute)

- **The camera stream and every frame stay on the device.** MediaPipe hand tracking runs locally in
  the browser; the tracker transmits nothing. Verified in the audit: there is no upload path in
  `src/tracking/*` (PROJECT_AUDIT §1.4).
- **Nothing leaves the device at all.** In the client-only release there is no server: achievement
  unlocks (`{achievementId, unlockedAt}`) and lifetime **stats** (`totalScore, bestLevel, supers`)
  are stored in localStorage — never a video, image, landmark set, or gesture stream is transmitted.
- No PII is collected.

## 4. Integrity (proportionate — spec §1.4, §2.6, DESIGN_DECISIONS §I)

- **Score/level/super ladders** are derived server-side from validated runs → not forgeable for the
  leaderboard.
- **Gesture/behaviour secrets** are client-attested; the award endpoint validates the id against the
  catalog and rate-limits, so it cannot be used to inject arbitrary data. Forging a secret only
  populates the forger's own wall and carries no score-board value beyond the secret count — an
  accepted risk for a closed corporate audience.

## 5. Sync & offline (spec §2.6, §4)

Local and server progress **merge by union** — a seal is never revoked on conflict (two devices,
reinstall, account switch). Unlock time = the earliest seen. Gesture-secret grants **queue offline**
and flush on reconnect, so no unlock is lost. Progress is keyed per user id; guest and Google
progress are not mixed on the same device.
