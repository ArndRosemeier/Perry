import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BODY, type BodyId, mu, position } from "../src/space/bodies";
import { type Controls, Flight, MAX_SPEED, standoff } from "../src/space/flight";

const PAD = { x: 96, z: 44, yaw: -2.2 };
const still: Controls = { pitch: 0, yaw: 0, roll: 0, lift: 0, thrust: 0 };

/** Flies until `done`, checking on the way that nothing jumps; returns the seconds it took. */
function fly(f: Flight, done: () => boolean, most: number, c: Controls = still, dt = 1 / 20): number {
  let t = 0;
  for (; t < most && !done(); t += dt) {
    f.update(dt, c);
    expect(Number.isFinite(f.p.x + f.v.x + f.q.x)).toBe(true);
    expect(f.v.length()).toBeLessThan(MAX_SPEED * 1.01);
  }
  expect(done()).toBe(true);
  return t;
}
const heard = (f: Flight, e: string) => f.events.includes(e as never);

describe("the Space-Jet", () => {
  it("lifts off with the field and sets down again by hand", () => {
    const f = new Flight(PAD);
    fly(f, () => f.alt > 60, 40, { ...still, lift: 1 });
    expect(heard(f, "liftoff")).toBe(true);
    expect(f.gear).toBeLessThan(0.7);
    fly(f, () => f.phase === "landed", 90, { ...still, lift: -1 });
    expect(f.portPosition()!.y).toBeCloseTo(0, 3);
  });

  it("flies to Luna on its own, lands there, and comes back to its pad", () => {
    const f = new Flight(PAD);
    f.goTo("luna");
    const out = fly(f, () => heard(f, "arrived"), 260);
    expect(out).toBeGreaterThan(40);
    expect(f.ref).toBe("luna");
    expect(Math.abs(f.p.length() - standoff(BODY.luna))).toBeLessThan(5e5);
    expect(f.land()).toBe(true);
    fly(f, () => f.phase === "landed", 260);
    expect(f.slopeAt(f.p)).toBeLessThan(0.06);
    expect(f.up().dot(new THREE.Vector3(0, 1, 0).applyQuaternion(f.q))).toBeGreaterThan(0.9999);
    f.events.length = 0;
    f.goTo("terra");
    fly(f, () => heard(f, "arrived"), 260);
    f.land();
    fly(f, () => f.phase === "landed", 260);
    const at = f.portPosition()!;
    expect(Math.hypot(at.x - PAD.x, at.z - PAD.z)).toBeLessThan(0.1);
    expect(at.y).toBeCloseTo(0, 2);
  });

  it("reaches every body by linear flight and comes out in front of it", () => {
    for (const id of ["mars", "venus", "merkur", "titan", "pluto", "sol", "zeut", "saturn", "io"] as BodyId[]) {
      const f = new Flight(PAD);
      f.goTo("luna");
      fly(f, () => f.auto?.stage === "align" || f.auto?.stage === "cruise", 90);
      f.goTo(id);
      f.events.length = 0;
      fly(f, () => heard(f, "arrived"), 90, still, 1 / 10);
      const d = f.p.length();
      expect(f.ref).toBe(id);
      expect(d).toBeGreaterThan(standoff(BODY[id]) * 1.1);
      expect(d).toBeLessThan(standoff(BODY[id]) * 1.6);
      expect(f.toward(id).normalize().dot(f.forward())).toBeGreaterThan(0.99);
    }
  });

  it("lands on Mars, Venus, Titan and little Phobos", () => {
    for (const id of ["mars", "venus", "titan", "phobos"] as BodyId[]) {
      const f = new Flight(PAD);
      f.phase = "flight";
      f.ref = id;
      f.local = false;
      f.p.copy(position(id, 0)).normalize().multiplyScalar(-standoff(BODY[id]));
      f.auto = null;
      f.gear = 0;
      f.update(0.01, still);
      expect(f.ref).toBe(id);
      expect(f.land()).toBe(true);
      fly(f, () => f.phase === "landed", 300, still, 1 / 15);
      expect(f.wet).toBe(false);
    }
  });

  it("never goes through the ground, however it is flown", () => {
    const f = new Flight(PAD);
    fly(f, () => f.alt > 3000, 120, { ...still, lift: 1 });
    f.throttle = 1;
    for (let i = 0; i < 900; i++) {
      f.update(1 / 20, { ...still, pitch: 0.6, thrust: 1, yaw: 0.2 });
      expect(f.p.length() - f.floorAt(f.p)).toBeGreaterThan(-0.5);
    }
  });

  it("orbits in free fall without losing height", () => {
    const f = new Flight(PAD);
    f.phase = "flight";
    f.ref = "mars";
    f.local = false;
    const r = BODY.mars.radius * 1.5;
    f.p.set(r, 0, 0);
    f.v.set(0, 0, Math.sqrt(mu(BODY.mars) / r));
    f.free = true;
    f.alt = r - BODY.mars.radius;
    f.warp = 1000;
    const period = 2 * Math.PI * Math.sqrt(r ** 3 / mu(BODY.mars));
    let t = 0;
    while (t < period) {
      f.update(1 / 60, still);
      t += 1000 / 60;
      expect(Math.abs(f.p.length() / r - 1)).toBeLessThan(0.01);
    }
    expect(f.p.angleTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(0.05);
  });
});
