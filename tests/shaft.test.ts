import { describe, expect, it } from "vitest";
import { SHAFT_MAX_SPEED, ShaftRide } from "../src/engine/shaft";
import { SHAFT } from "../src/world/korvette/layout";

function ride(r: ShaftRide, y: number, seconds = 30): { y: number; top: number } {
  let top = 0;
  for (let t = 0; t < seconds && !r.arrived(y); t += 1 / 60) {
    y = r.step(y, 1 / 60);
    top = Math.max(top, Math.abs(r.speed));
  }
  return { y, top };
}

describe("ShaftRide", () => {
  it("holds the rider at the deck they stepped in on", () => {
    const r = new ShaftRide(SHAFT);
    r.enter(28.02);
    expect(SHAFT.stops[r.target]!.name).toBe("Zentrale");
    expect(ride(r, 28.02).y).toBe(28);
  });

  it("pulls one deck up or down per request and stops level with the floor", () => {
    const r = new ShaftRide(SHAFT);
    r.enter(4);
    r.request(1, 4);
    const up = ride(r, 4);
    expect(up.y).toBe(9);
    expect(up.top).toBeLessThanOrEqual(SHAFT_MAX_SPEED + 1e-6);
    r.request(-1, up.y);
    r.request(-1, up.y - 0.5);
    expect(ride(r, up.y - 0.5).y).toBe(0);
  });

  it("adds a deck when asked again on the way", () => {
    const r = new ShaftRide(SHAFT);
    r.enter(0);
    r.request(1, 0);
    r.request(1, 1);
    r.request(1, 2);
    expect(ride(r, 2).y).toBe(19.5);
  });

  it("turns round mid-ride and never leaves the shaft's ends", () => {
    const r = new ShaftRide(SHAFT);
    r.enter(50);
    r.request(1, 50);
    expect(ride(r, 50).y).toBe(50);
    r.goTo(1);
    let y = 50;
    for (let i = 0; i < 120; i++) y = r.step(y, 1 / 60);
    r.request(1, y);
    const back = ride(r, y);
    expect(back.y).toBeGreaterThan(y);
    expect(SHAFT.stops.map((s) => s.y)).toContain(back.y);
    r.enter(0);
    r.request(-1, 0);
    expect(ride(r, 0).y).toBe(0);
  });

  it("reaches every stop directly", () => {
    for (let i = 0; i < SHAFT.stops.length; i++) {
      const r = new ShaftRide(SHAFT);
      r.enter(28);
      r.goTo(i);
      expect(ride(r, 28).y).toBe(SHAFT.stops[i]!.y);
    }
  });
});
