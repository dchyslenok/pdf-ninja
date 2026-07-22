import { beforeEach, describe, expect, it } from "vitest";
import { loadSettings, SETTINGS_KEY, SETTINGS_VERSION } from "./storage";

describe("loadSettings — settings migration", () => {
  beforeEach(() => localStorage.clear());

  it("returns an empty object when nothing is stored (no phantom write)", () => {
    expect(loadSettings()).toEqual({});
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull();
  });

  it("v1: turns lobby ambience on for pre-version installs saved as off", () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ sound: { ambience: false, sfx: true, volume: 60 } }),
    );

    const s = loadSettings();
    expect(s.sound?.ambience).toBe(true);
    expect(s.v).toBe(SETTINGS_VERSION);
    // ...and the migration is persisted so it runs only once.
    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY)!);
    expect(persisted.sound.ambience).toBe(true);
    expect(persisted.v).toBe(SETTINGS_VERSION);
  });

  it("leaves other sound prefs untouched while migrating", () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ sound: { ambience: false, sfx: false, volume: 25 } }),
    );

    const s = loadSettings();
    expect(s.sound).toMatchObject({ ambience: true, sfx: false, volume: 25 });
  });

  it("does not re-migrate (honours a later explicit off) once at current version", () => {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ sound: { ambience: false }, v: SETTINGS_VERSION }),
    );

    expect(loadSettings().sound?.ambience).toBe(false);
  });
});
