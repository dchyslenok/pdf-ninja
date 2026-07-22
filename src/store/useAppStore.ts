import { create } from "zustand";
import {
  loadProfile,
  saveProfile,
  clearProfile,
  loadSettings,
  saveSettings,
  SETTINGS_VERSION,
} from "../lib/storage";
import type { Profile } from "../lib/storage";
import type { GameState, GameMode } from "../game/types";
import type { MusicMode } from "../audio/AudioEngine";

// Single Zustand store for React-side app/session state (ADR 0003).
// Split into slices; the 60 fps game simulation lives in the engine
// buffer, NOT here — only discrete, human-reactable state belongs in
// this store. `session` and `score` are scaffolded for the game track.

export type InputMode = "hand" | "mouse";
export type LeadingHand = "left" | "right";

export interface SoundState {
  ambience: boolean;
  sfx: boolean;
  volume: number;
  music: boolean; // in-game soundtrack on/off
  musicMode: MusicMode; // "drive" (real tracks) | "classic" (synth bed)
  muted: boolean; // in-game HUD master mute — silences all buses at once
}

// Empty-hand (webcam) calibration; the gesture pipeline reads this (ADR 0010).
export interface HandState {
  sensitivity: number; // 0–100: how far a swing must travel to cut
  hand: LeadingHand; // leading hand
  twoSwords: boolean; // track two hands → dual blades (camera mode)
}

export interface SettingsState {
  mode: InputMode;
  sound: SoundState;
  hand: HandState;
}

export interface SessionState {
  status: "idle" | "countdown" | "playing" | "paused" | "gameover";
  mode: GameMode;
}

export interface ScoreState {
  score: number;
  level: number;
  lives: number;
  focus: number;
  filesSliced: number;
  bestCombo: number;
}

export interface AppState {
  settings: SettingsState;
  setMode(mode: InputMode): void;
  setAmbience(on: boolean): void;
  setSfx(on: boolean): void;
  setVolume(volume: number): void;
  setMusic(on: boolean): void;
  setMusicMode(mode: MusicMode): void;
  setMuted(on: boolean): void;
  setHandSensitivity(sensitivity: number): void;
  setLeadingHand(hand: LeadingHand): void;
  setTwoSwords(on: boolean): void;

  profile: Profile | null;
  createGuest(nick: string): void;
  signOutGuest(): void;

  ui: { authOpen: boolean };
  openAuth(): void;
  closeAuth(): void;

  session: SessionState;
  score: ScoreState;
  // Engine→React bridge (ADR 0003): the game core pushes a GameState snapshot
  // (only on change, focus quantized) which this adapter maps into the slices.
  // No per-frame simulation data lives here.
  setGameState(gs: GameState): void;
}

const stored = loadSettings();

export const useAppStore = create<AppState>((set, get) => ({
  // ---- settings: chosen weapon + sound (persisted) ----
  settings: {
    // "hand" (webcam) is the default weapon; "mouse" is opt-in.
    mode: stored.mode === "mouse" ? "mouse" : "hand",
    sound: {
      // Lobby ambience (moonlit wind + embers) on by default, like sfx/music;
      // it still arms on the first user gesture to satisfy autoplay policy.
      ambience: stored.sound?.ambience ?? true,
      sfx: stored.sound?.sfx ?? true,
      volume: Number.isFinite(stored.sound?.volume)
        ? (stored.sound!.volume as number)
        : 60,
      // In-game soundtrack on by default; "drive" (the high-energy playlist) is
      // the default mode, "classic" is the self-contained synth + koto option.
      music: stored.sound?.music ?? true,
      musicMode: stored.sound?.musicMode === "classic" ? "classic" : "drive",
      // HUD master mute is off by default; persisted so a reload honours it.
      muted: !!stored.sound?.muted,
    },
    hand: {
      sensitivity: Number.isFinite(stored.hand?.sensitivity)
        ? (stored.hand!.sensitivity as number)
        : 55,
      hand: stored.hand?.hand === "left" ? "left" : "right",
      twoSwords: !!stored.hand?.twoSwords, // off by default — opt-in
    },
  },
  setMode(mode) {
    set((s) => ({ settings: { ...s.settings, mode } }));
    persistSettings(get);
  },
  setAmbience(on) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, ambience: on } },
    }));
    persistSettings(get);
  },
  setSfx(on) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, sfx: on } },
    }));
    persistSettings(get);
  },
  setVolume(volume) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, volume } },
    }));
    persistSettings(get);
  },
  setMusic(on) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, music: on } },
    }));
    persistSettings(get);
  },
  setMusicMode(mode) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, musicMode: mode } },
    }));
    persistSettings(get);
  },
  setMuted(on) {
    set((s) => ({
      settings: { ...s.settings, sound: { ...s.settings.sound, muted: on } },
    }));
    persistSettings(get);
  },
  setHandSensitivity(sensitivity) {
    set((s) => ({
      settings: { ...s.settings, hand: { ...s.settings.hand, sensitivity } },
    }));
    persistSettings(get);
  },
  setLeadingHand(hand) {
    set((s) => ({
      settings: { ...s.settings, hand: { ...s.settings.hand, hand } },
    }));
    persistSettings(get);
  },
  setTwoSwords(on) {
    set((s) => ({
      settings: { ...s.settings, hand: { ...s.settings.hand, twoSwords: on } },
    }));
    persistSettings(get);
  },

  // ---- profile: semi-anonymous guest (this browser only) ----
  profile: loadProfile(),
  createGuest(nick) {
    const profile: Profile = {
      nick,
      kind: "guest",
      createdAt: new Date().toISOString(),
    };
    saveProfile(profile);
    set({ profile });
  },
  signOutGuest() {
    clearProfile();
    set({ profile: null });
  },

  // ---- ui: transient overlay state ----
  ui: { authOpen: false },
  openAuth() {
    set((s) => ({ ui: { ...s.ui, authOpen: true } }));
  },
  closeAuth() {
    set((s) => ({ ui: { ...s.ui, authOpen: false } }));
  },

  // ---- session / score: driven by the engine via setGameState (ADR 0003) ----
  session: { status: "idle", mode: "classic" },
  score: { score: 0, level: 1, lives: 3, focus: 1, filesSliced: 0, bestCombo: 0 },
  setGameState(gs) {
    set({
      // "menu" is the engine's pre-run idle; the route (not a phase) owns the
      // real menu, so it maps to idle here.
      session: { status: gs.phase === "menu" ? "idle" : gs.phase, mode: gs.mode },
      score: {
        score: gs.score,
        level: gs.level,
        lives: gs.lives,
        focus: gs.focus,
        filesSliced: gs.filesSliced,
        bestCombo: gs.bestCombo,
      },
    });
  },
}));

function persistSettings(get: () => AppState): void {
  const { settings } = get();
  saveSettings({
    mode: settings.mode,
    sound: settings.sound,
    hand: settings.hand,
    v: SETTINGS_VERSION,
  });
}
