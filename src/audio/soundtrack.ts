/**
 * App-level soundtrack controller. One shared {@link AudioEngine} lives above
 * the routes so music plays continuously across the menu↔game boundary — a
 * screen change rolls the drive playlist to a fresh track (FlatOut-style)
 * rather than restarting from silence.
 *
 * The two decision functions ({@link musicPlan}, {@link lobbyWindOn}) are pure
 * so they can be unit-tested without a Web Audio context (jsdom has none).
 */

import { AudioEngine } from "./AudioEngine";
import { useAppStore } from "../store/useAppStore";
import type { SoundSettings } from "../lib/storage";

/** The single engine instance shared by every screen. */
export const audioEngine = new AudioEngine();

/** Create/resume the AudioContext. Must be called from a user gesture. */
export function unlockAudio(): void {
  audioEngine.unlock();
}

/**
 * What the musicGain/koto path should play for a scene, given the sound prefs.
 * Mute is handled separately (via `setMuted`, which keeps the scheduler running
 * for a seamless unmute), so it does not appear here.
 *
 * - `drive` — the bring-your-own-tracks playlist, in the lobby and in-game
 *   alike (the engine falls back to `synth` when the folder is empty).
 * - `koto` — the looped menu theme (Classic mode, menu only).
 * - `synth` — the pentatonic bed (Classic mode, in-game only).
 * - `none` — music turned off.
 */
export function musicPlan(
  scene: "menu" | "game",
  sound: SoundSettings,
): "drive" | "synth" | "koto" | "none" {
  if (!sound.music) return "none";
  if ((sound.musicMode ?? "classic") === "drive") return "drive";
  return scene === "menu" ? "koto" : "synth";
}

/**
 * The synthesized wind/ember ambience is the *music-off* lobby bed: it only
 * sings when music is silent, so the menu never stacks two beds. Master mute
 * silences it too.
 */
export function lobbyWindOn(sound: SoundSettings): boolean {
  return !sound.muted && !!sound.ambience && !sound.music;
}

/**
 * Apply the shared soundtrack for a screen from the current store settings.
 * Idempotent within a scene; a scene change advances the drive track.
 */
export function enterScene(scene: "menu" | "game"): void {
  const sound = useAppStore.getState().settings.sound;
  audioEngine.setMuted(!!sound.muted);
  audioEngine.setSfxEnabled(sound.sfx ?? true);
  audioEngine.playScene(scene, musicPlan(scene, sound));
}
