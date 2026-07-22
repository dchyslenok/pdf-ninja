import { describe, expect, it } from "vitest";
import { musicPlan, lobbyWindOn } from "./soundtrack";
import type { SoundSettings } from "../lib/storage";

const base: SoundSettings = {
  ambience: true,
  sfx: true,
  volume: 60,
  music: true,
  musicMode: "drive",
  muted: false,
};

describe("musicPlan — what the music path plays per scene", () => {
  it("plays the drive playlist in the lobby and in-game", () => {
    expect(musicPlan("menu", base)).toBe("drive");
    expect(musicPlan("game", base)).toBe("drive");
  });

  it("Classic mode: koto theme in the lobby, synth bed in-game", () => {
    const classic = { ...base, musicMode: "classic" as const };
    expect(musicPlan("menu", classic)).toBe("koto");
    expect(musicPlan("game", classic)).toBe("synth");
  });

  it("is 'none' when music is off, regardless of mode/scene", () => {
    expect(musicPlan("menu", { ...base, music: false })).toBe("none");
    expect(musicPlan("game", { ...base, music: false, musicMode: "classic" })).toBe("none");
  });

  it("does not depend on mute (mute is applied separately, seamlessly)", () => {
    expect(musicPlan("menu", { ...base, muted: true })).toBe("drive");
  });

  it("defaults an absent mode to classic (koto in the lobby)", () => {
    expect(musicPlan("menu", { ...base, musicMode: undefined })).toBe("koto");
    expect(musicPlan("game", { ...base, musicMode: undefined })).toBe("synth");
  });
});

describe("lobbyWindOn — the wind is the music-off bed", () => {
  it("sings only when ambience is on and music is off and not muted", () => {
    expect(lobbyWindOn({ ...base, music: false })).toBe(true);
  });

  it("steps aside while music plays", () => {
    expect(lobbyWindOn({ ...base, music: true })).toBe(false);
  });

  it("is silent when muted or ambience is off", () => {
    expect(lobbyWindOn({ ...base, music: false, muted: true })).toBe(false);
    expect(lobbyWindOn({ ...base, music: false, ambience: false })).toBe(false);
  });
});
