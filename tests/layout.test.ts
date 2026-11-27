import { describe, expect, it } from "vitest";
import { CY, DECKS, LINING_R, R, RAMP, deckAt, hullUnderside, insideHull, radiusAt, rampHeight } from "../src/world/korvette/layout";

describe("Korvette layout", () => {
  it("is a 60 m sphere whose lower pole hangs over the apron", () => {
    expect(R * 2).toBe(60);
    expect(hullUnderside(0)).toBe(CY - R);
    expect(radiusAt(CY)).toBe(R);
    expect(insideHull(0, CY, 0)).toBe(true);
    expect(insideHull(0, CY, R + 0.1)).toBe(false);
  });

  it("stacks its decks without overlap, inside the hull lining", () => {
    for (let i = 0; i < DECKS.length; i++) {
      const d = DECKS[i]!;
      expect(d.n).toBe(i + 1);
      if (i > 0) expect(d.y).toBeGreaterThanOrEqual(DECKS[i - 1]!.y + DECKS[i - 1]!.h);
      expect(d.y + d.h).toBeLessThanOrEqual(CY + LINING_R);
      // every deck has a usable floor around the shaft
      expect(radiusAt(d.y, LINING_R)).toBeGreaterThan(8);
      expect(deckAt(d.y + 1)?.n).toBe(d.n);
    }
  });

  it("runs the ramp from the apron up to deck 1", () => {
    expect(rampHeight(RAMP.z1)).toBe(0);
    expect(rampHeight(RAMP.z0)).toBe(DECKS[0]!.y);
    expect(rampHeight(RAMP.z1 + 5)).toBe(0);
    const slope = DECKS[0]!.y / (RAMP.z1 - RAMP.z0);
    expect(Math.atan(slope) * (180 / Math.PI)).toBeLessThan(20);
  });
});
