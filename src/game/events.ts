import type { LegendEffect } from "./legends";
import type { FileKind, GameMode } from "./types";

/**
 * Semantic game events fired by the imperative core at the "game fact" sites
 * mapped in PROJECT_AUDIT §1.1. This is the achievements module's only contact
 * with the game — the same decoupling pattern as `GameSounds`: the core fires
 * into an injected sink and never imports the module. Adding an achievement
 * touches `src/achievements/catalog.ts` only, never the game.
 *
 * Gesture recognition (the raw poses) happens in `HandTracker`; the core simply
 * forwards a confirmed gesture as a `gesture` event so the engine can key
 * secrets off it. Nothing here knows what an "achievement" is.
 */
export type GestureId =
  | "heart" // two-hand ❤ (needs two hands)
  | "thumbsUp" // 👍
  | "fingerGun" // 🔫
  | "peace" // ✌
  | "middleFinger" // 🖕
  | "wave" // 👋 hand oscillation
  | "still"; // hand held motionless

export type GameEvent =
  | { type: "runStart"; mode: GameMode; twoSwords: boolean }
  | {
      type: "slice";
      kind: FileKind;
      viaPunch: boolean;
      atEdge: boolean;
      lives: number;
      scoreTotal: number;
    }
  | { type: "combo"; count: number; viaPunch: boolean; scoreTotal: number }
  // A legendary artifact was caught (or the −10 Joker). `score` is the
  // payout (±); `viaPunch` if it was cleared by the smash. See game/legends.ts.
  | {
      type: "legend";
      id: string;
      effect: LegendEffect;
      score: number;
      viaPunch: boolean;
      scoreTotal: number;
    }
  | { type: "lifeGained"; lives: number; source: "heart" | "milestone" }
  | { type: "lifeLost"; cause: "bomb" | "miss"; lives: number }
  | { type: "punch"; smashed: number; bombsCleared: number; scoreTotal: number }
  // A detected fist-thrust, fired even when focus is too low to blast — so a
  // "double fist-bump" is reachable (the blast itself spends the whole meter).
  | { type: "punchAttempt" }
  | { type: "bulletTime"; active: boolean }
  | { type: "focusEmpty" }
  | { type: "gesture"; id: GestureId }
  | {
      type: "runEnd";
      mode: GameMode;
      score: number;
      level: number;
      twoSwords: boolean;
    };

/** The sink the game fires events into. Implemented by `AchievementEngine`. */
export interface GameEvents {
  emit(event: GameEvent): void;
}
