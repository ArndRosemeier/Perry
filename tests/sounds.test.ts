import { describe, expect, it } from "vitest";
import { muffle } from "../src/world/sounds";

describe("muffle", () => {
  it("leaves a sound in the listener's own space alone", () => {
    expect(muffle("korvette:3", "korvette:3")).toEqual({ gain: 1, cutoff: 20000 });
  });

  it("dulls a sound through one deck, more through two, and cuts it beyond", () => {
    const one = muffle("korvette:3", "korvette:4");
    const two = muffle("korvette:3", "korvette:5");
    expect(one.gain).toBeLessThan(0.5);
    expect(two.gain).toBeLessThan(one.gain);
    expect(two.cutoff).toBeLessThan(one.cutoff);
    expect(muffle("korvette:1", "korvette:6").gain).toBe(0);
  });

  it("is symmetric", () => {
    for (const [a, b] of [
      ["outside", "korvette:1"],
      ["outside", "giant:lock"],
      ["giant:shaft", "giant:kalup"],
      ["giant:zentrale", "giant:engines"],
      ["korvette:2", "korvette:4"],
    ] as const) {
      expect(muffle(a, b)).toEqual(muffle(b, a));
    }
  });

  it("keeps the big ship's decks apart, and the port out of them", () => {
    expect(muffle("giant:kalup", "giant:jets").gain).toBe(0);
    expect(muffle("outside", "giant:crew").gain).toBe(0);
    expect(muffle("korvette:3", "giant:zentrale").gain).toBe(0);
  });
});
