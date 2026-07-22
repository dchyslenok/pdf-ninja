import type { GestureId } from "../game/events";
import type { IconKey, Rarity } from "./icons";

/**
 * Declarative achievement catalog — the single source of truth. Adding an
 * achievement means adding one entry here; the game core never learns about it
 * (PROJECT_AUDIT §1.1, DESIGN_DECISIONS §A2). Conditions are declared as data
 * (`stat/target` for ladders, a `Trigger` descriptor for everything else) and
 * interpreted generically by `AchievementEngine` (engine.ts).
 *
 * Catalog & spoiler design live in docs/achievements/CATALOG.md and
 * SPOILER_PRIVACY_POLICY.md. 20 seals: 3 onboarding · 5 ladder · 2 mastery · 10 secret.
 */

export type Layer = "onboarding" | "ladder" | "mastery" | "secret";

/** How a non-ladder achievement is triggered. Each maps to a real GameEvent
 *  member (events.ts) or a client fact — see CATALOG.md. */
export type Trigger =
  | { kind: "firstSlice" } // first `slice` ever — first-cut
  | { kind: "firstPunch" } // first `punch` ever — first-super
  | { kind: "profile" } // a player profile exists — named-shadow
  | { kind: "gesture"; id: GestureId } // corporate / meeting(still) / moon(wave) / heart
  | { kind: "punchesPerRun"; n: number } // paper-storm
  | { kind: "refillWithin"; ms: number } // iaijutsu: focusEmpty -> punch within ms
  | { kind: "noHitLevel"; level: number } // untouchable: reach level, no life lost
  | { kind: "runEndLevelNoSuper"; level: number } // sensei
  | { kind: "runEndCamLevel"; level: number } // lantern: full cam run
  | { kind: "twoSwords" } // two-shadows: runStart.twoSwords
  | { kind: "nightRun" } // night-shift: runStart at local hour < 6
  | { kind: "thumbsAfterLoss" } // optimist: thumbsUp in post-runEnd window
  | { kind: "allOthers" }; // the-crest: every other seal unlocked

export interface Achievement {
  id: string;
  layer: Layer;
  rarity: Rarity;
  icon: IconKey;
  name: string;
  desc: string;
  /** Lived rarity seed (how many of the clan hold it). Mocked until the social
   *  layer serves real counts (DESIGN_DECISIONS §S / PROJECT_AUDIT assumptions). */
  foundBy?: number;

  // --- ladder (counter) ---
  ladder?: string; // chain key; only the next step is visible
  step?: number; // 1-based position in the chain
  stat?: StatKey; // lifetime stat the target is measured against
  target?: number;

  // --- secret / event-driven ---
  secret?: boolean;
  hint?: string | null; // string = riddle; null = full secret (no hint)
  trigger?: Trigger;

  // --- honesty flags (DESIGN_DECISIONS §F, CATALOG feasibility notes) ---
  requiresTwoHands?: boolean; // unreachable until numHands=2 is enabled
  camOnly?: boolean; // needs camera input; unreachable in mouse mode
}

/** Lifetime counters — mirror the server `stats` table 1:1 (PROJECT_AUDIT §1.1). */
export type StatKey = "totalScore" | "bestLevel" | "supers";

/** Mocked clan size for lived-rarity display until the backend serves it. */
export const TOTAL_NINJAS = 41;

export const CATALOG: Achievement[] = [
  // --- onboarding: one per key mechanic, first minutes ---
  {
    id: "first-cut",
    layer: "onboarding",
    rarity: "common",
    icon: "katana",
    foundBy: 39,
    name: "First Cut",
    desc: "Slash your first document",
    trigger: { kind: "firstSlice" },
  },
  {
    id: "named-shadow",
    layer: "onboarding",
    rarity: "common",
    icon: "ninja-head",
    foundBy: 33,
    name: "Named Shadow",
    desc: "Create your ninja profile",
    trigger: { kind: "profile" },
  },
  {
    id: "first-super",
    layer: "onboarding",
    rarity: "common",
    icon: "power-lightning",
    foundBy: 31,
    name: "Way of the Storm",
    desc: "Unleash a super strike",
    trigger: { kind: "firstPunch" },
  },

  // --- progression ladders: next step only is visible; thresholds §B ---
  {
    id: "shredder-1",
    ladder: "shredder",
    step: 1,
    layer: "ladder",
    rarity: "common",
    icon: "scroll-unfurled",
    foundBy: 28,
    name: "Shredder I",
    desc: "Cut 500 points worth of paper",
    stat: "totalScore",
    target: 500,
  },
  {
    id: "shredder-2",
    ladder: "shredder",
    step: 2,
    layer: "ladder",
    rarity: "rare",
    icon: "scroll-unfurled",
    foundBy: 17,
    name: "Shredder II",
    desc: "Cut 2 500 points worth of paper",
    stat: "totalScore",
    target: 2500,
  },
  {
    id: "shredder-3",
    ladder: "shredder",
    step: 3,
    layer: "ladder",
    rarity: "epic",
    icon: "scroll-unfurled",
    foundBy: 6,
    name: "Shredder III",
    desc: "Cut 10 000 points worth of paper",
    stat: "totalScore",
    target: 10000,
  },
  {
    id: "night-1",
    ladder: "night",
    step: 1,
    layer: "ladder",
    rarity: "common",
    icon: "moon-orbit",
    foundBy: 22,
    name: "Night Runner I",
    desc: "Reach level 3 in one night",
    stat: "bestLevel",
    target: 3,
  },
  {
    id: "night-2",
    ladder: "night",
    step: 2,
    layer: "ladder",
    rarity: "rare",
    icon: "moon-orbit",
    foundBy: 9,
    name: "Night Runner II",
    desc: "Reach level 5 in one night",
    stat: "bestLevel",
    target: 5,
  },

  // --- mastery: impossible by accident (skill only) ---
  {
    id: "untouchable",
    layer: "mastery",
    rarity: "epic",
    icon: "heart-armor",
    foundBy: 5,
    name: "Untouchable",
    desc: "Reach level 3 without losing a life",
    trigger: { kind: "noHitLevel", level: 3 },
  },
  {
    id: "iaijutsu",
    layer: "mastery",
    rarity: "legendary",
    icon: "quick-slash",
    foundBy: 2,
    name: "Iaijutsu",
    desc: "Refill your KI from empty to a full super within 15 seconds",
    trigger: { kind: "refillWithin", ms: 15000 },
  },

  // --- secrets: the centre of gravity (10 of 20) ---
  {
    id: "paper-storm",
    layer: "secret",
    rarity: "rare",
    icon: "tornado",
    secret: true,
    foundBy: 7,
    name: "Paper Storm",
    desc: "Three super strikes in a single night",
    hint: "Why stop cutting when nothing is left to cut?",
    trigger: { kind: "punchesPerRun", n: 3 },
  },
  {
    id: "meeting-mode",
    layer: "secret",
    rarity: "rare",
    icon: "meditation",
    secret: true,
    foundBy: 11,
    name: "Meeting Mode",
    desc: "Hold perfectly still mid-game",
    hint: "Perfect stillness — like you're really listening.",
    trigger: { kind: "gesture", id: "still" },
    camOnly: true,
  },
  {
    id: "night-shift",
    layer: "secret",
    rarity: "rare",
    icon: "moon-bats",
    secret: true,
    foundBy: 8,
    name: "Night Shift",
    desc: "Play after midnight",
    hint: "The blade cuts deepest after midnight.",
    trigger: { kind: "nightRun" },
  },
  {
    id: "corporate",
    layer: "secret",
    rarity: "epic",
    icon: "fist",
    secret: true,
    foundBy: 4,
    name: "Corporate Policy Violation",
    desc: "Show the camera a gesture best kept private",
    hint: "Some gestures were never meant for the camera…",
    trigger: { kind: "gesture", id: "middleFinger" },
    camOnly: true,
  },
  {
    id: "optimist",
    layer: "secret",
    rarity: "rare",
    icon: "thumb-up",
    secret: true,
    foundBy: 6,
    name: "Professional Optimism",
    desc: "Give a thumbs-up right after losing",
    hint: "Lose everything, then smile.",
    trigger: { kind: "thumbsAfterLoss" },
    camOnly: true,
  },
  {
    id: "moon-salute",
    layer: "secret",
    rarity: "rare",
    icon: "kneeling",
    secret: true,
    foundBy: 5,
    name: "Moon Salute",
    desc: "Greet the moon",
    hint: "Greet the moon.",
    trigger: { kind: "gesture", id: "wave" },
    camOnly: true,
  },
  {
    id: "two-shadows",
    layer: "secret",
    rarity: "epic",
    icon: "crossed-swords",
    secret: true,
    foundBy: 3,
    name: "Two Shadows",
    desc: "Fight with both hands at once",
    hint: "One hand was never the limit.",
    trigger: { kind: "twoSwords" },
    requiresTwoHands: true,
    camOnly: true,
  },
  // full secrets — no hint at all (real condition revealed once found)
  {
    id: "lantern",
    layer: "secret",
    rarity: "epic",
    icon: "asian-lantern",
    secret: true,
    foundBy: 2,
    name: "Lantern Keeper",
    desc: "Play a whole night in camera mode",
    hint: null,
    trigger: { kind: "runEndCamLevel", level: 8 },
    camOnly: true,
  },
  {
    id: "heart",
    layer: "secret",
    rarity: "legendary",
    icon: "heart-armor",
    secret: true,
    foundBy: 1,
    name: "Clan Heart",
    desc: "Make a two-hand heart at the camera",
    hint: null,
    trigger: { kind: "gesture", id: "heart" },
    requiresTwoHands: true,
    camOnly: true,
  },
  {
    id: "sensei",
    layer: "secret",
    rarity: "legendary",
    icon: "samurai-helmet",
    secret: true,
    foundBy: 0,
    name: "Sensei",
    desc: "Reach level 10 without a single super strike",
    hint: null,
    trigger: { kind: "runEndLevelNoSuper", level: 10 },
  },
  // the capstone: unlock everything else
  {
    id: "the-crest",
    layer: "secret",
    rarity: "legendary",
    icon: "shinto-shrine",
    secret: true,
    foundBy: 1,
    name: "The Crest",
    desc: "Unlock every other seal on the wall",
    hint: null,
    trigger: { kind: "allOthers" },
  },
];

/** Fast id → achievement lookup. */
export const BY_ID: Record<string, Achievement> = Object.fromEntries(
  CATALOG.map((a) => [a.id, a]),
);
