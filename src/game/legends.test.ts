import { describe, expect, it } from "vitest";
import { createLegendEffect } from "./effects";
import {
  LEGENDS,
  LEGEND_EFFECTS,
  parseLegendFilename,
  type LegendEffect,
} from "./legends";
import type { FileObject } from "./types";

/**
 * The legend registry's rules live in the pure filename parser, and the five
 * explosion factories carry a couple of hard invariants (no halves; the "wave"
 * effects flag a shockwave). Both are tested here, away from the game loop /
 * renderer where they're consumed.
 */

describe("parseLegendFilename", () => {
  it("splits <slug>.<effect> and title-cases the display name", () => {
    expect(parseLegendFilename("master-scroll.golden.png")).toEqual({
      id: "master-scroll",
      name: "Master Scroll",
      effect: "golden",
      score: 10,
    });
    expect(parseLegendFilename("ada-lovelace.violet.webp")).toEqual({
      id: "ada-lovelace",
      name: "Ada Lovelace",
      effect: "violet",
      score: 10,
    });
    // underscores are word separators for the name too
    expect(parseLegendFilename("mvp_2019.confetti.jpg").name).toBe("Mvp 2019");
  });

  it("gives the Joker a −10 payout", () => {
    const j = parseLegendFilename("jester.joker.png");
    expect(j.effect).toBe("joker");
    expect(j.score).toBe(-10);
  });

  it("is case-insensitive on the effect segment", () => {
    expect(parseLegendFilename("Boss.GOLDEN.png").effect).toBe("golden");
  });

  it("defaults to confetti (+10) when the effect is missing or unknown", () => {
    expect(parseLegendFilename("mystery.png")).toMatchObject({
      effect: "confetti",
      score: 10,
    });
    expect(parseLegendFilename("weird.bogus.png")).toMatchObject({
      effect: "confetti",
      score: 10,
    });
  });

  it("strips any directory prefix from the path", () => {
    expect(
      parseLegendFilename("../assets/legends/master-scroll.golden.svg").id,
    ).toBe("master-scroll");
  });
});

describe("LEGENDS registry", () => {
  it("discovers the bundled legendary artifacts", () => {
    // The five signature effects each ship as an artifact in the folder.
    expect(LEGENDS.length).toBeGreaterThanOrEqual(5);
  });

  it("only ever holds well-formed, uniquely-identified legends", () => {
    const ids = new Set<string>();
    for (const l of LEGENDS) {
      expect(l.id).toBeTruthy();
      expect(ids.has(l.id)).toBe(false); // no duplicate ids
      ids.add(l.id);
      expect(LEGEND_EFFECTS).toContain(l.effect);
      expect(l.score).toBe(l.effect === "joker" ? -10 : 10);
      expect(l.src).toBeTruthy();
    }
  });
});

describe("createLegendEffect", () => {
  const file = (): FileObject => ({
    id: 1,
    pos: { x: 200, y: 150 },
    vel: { x: 0, y: 0 },
    radius: 48,
    rotation: 0,
    spin: 0,
    kind: "legend",
    sliced: false,
  });

  it("never produces halves — a legend explodes, it is not cut", () => {
    for (const effect of LEGEND_EFFECTS) {
      const fx = createLegendEffect(file(), effect);
      expect(fx.halves).toEqual([]);
      expect(fx.kind).toBe("legend");
      expect(fx.particles.length).toBeGreaterThan(0);
      expect(fx.ttl).toBeGreaterThan(0);
    }
  });

  it("rides the fullscreen wave for the violet and joker effects", () => {
    const wave: LegendEffect[] = ["violet", "joker"];
    for (const effect of LEGEND_EFFECTS) {
      const fx = createLegendEffect(file(), effect);
      expect(!!fx.shockwave).toBe(wave.includes(effect));
    }
  });

  it("draws the golden effect additively (glow) with radiating ray streaks", () => {
    const fx = createLegendEffect(file(), "golden");
    expect(fx.glow).toBe(true);
    expect(fx.particles.some((p) => p.shape === "slash")).toBe(true);
  });
});
