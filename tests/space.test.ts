import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { AU, BODIES, BODY, EPOCH, PORT, TERRA_SUN, orientation, place, position, ruler } from "../src/space/bodies";
import { GRID, buildChunk, chunkIndex, cubeDir, heightAt } from "../src/space/terrain";
import { SUN_DIRECTION } from "../src/world/sky";

describe("the solar system", () => {
  it("puts every planet at its distance from the sun, near the ecliptic", () => {
    for (const b of BODIES) {
      if (!b.elements) continue;
      const [a, e, i] = b.elements;
      const p = position(b.id, 0);
      expect(p.length() / AU).toBeGreaterThan(a * (1 - e) * 0.999);
      expect(p.length() / AU).toBeLessThan(a * (1 + e) * 1.001);
      expect(Math.abs(p.y) / p.length()).toBeLessThanOrEqual(Math.sin((i * Math.PI) / 180) + 1e-6);
    }
  });

  it("agrees with the almanac: Terra's longitude at the March equinox of 2000 is 180° from the sun's", () => {
    const t = (Date.UTC(2000, 2, 20, 7, 35) - EPOCH) / 1000;
    const p = position("terra", t);
    const lon = (Math.atan2(-p.z, p.x) * 180) / Math.PI;
    expect(Math.abs(Math.abs(lon) - 180)).toBeLessThan(0.1);
  });

  it("goes round in the right time", () => {
    const a = position("terra", 0).normalize();
    expect(a.angleTo(position("terra", 365.256 * 86400).normalize())).toBeLessThan(0.002);
    const m0 = position("luna", 0).sub(position("terra", 0));
    const m1 = position("luna", 27.3217 * 86400).sub(position("terra", 27.3217 * 86400));
    expect(m0.angleTo(m1)).toBeLessThan(1e-4);
  });

  it("keeps the sun over Terrania where the port's sky has it, at any date", () => {
    for (const t of [0, 1e6, 8e6, 2e7]) {
      const sun = position("terra", t).negate().normalize().applyQuaternion(orientation("terra", t).invert());
      expect(sun.angleTo(TERRA_SUN)).toBeLessThan(1e-6);
      expect(sun.applyQuaternion(PORT.q.clone().invert()).angleTo(SUN_DIRECTION)).toBeLessThan(1e-4);
    }
  });

  it("turns moons' faces to their planets", () => {
    for (const b of BODIES) {
      if (!b.moon) continue;
      const t = 12345;
      const toward = position(b.parent!, t).sub(position(b.id, t)).normalize().applyQuaternion(orientation(b.id, t).invert());
      expect(toward.angleTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-6);
    }
  });

  it("knows whose pull rules", () => {
    expect(ruler(position("terra", 0).add(new THREE.Vector3(1e7, 0, 0)), 0)).toBe("terra");
    expect(ruler(position("luna", 0).add(new THREE.Vector3(3e6, 0, 0)), 0)).toBe("luna");
    expect(ruler(new THREE.Vector3(3e10, 0, 0), 0)).toBe("sol");
  });
});

describe("the ground", () => {
  it("covers the sphere with six sides that face outward", () => {
    const d: [number, number, number] = [0, 0, 0];
    for (let f = 0; f < 6; f++) {
      const at = (u: number, v: number) => (cubeDir(f, u, v, d), new THREE.Vector3(...d));
      const n = at(0.1, 0).sub(at(0, 0)).cross(at(0, 0.1).sub(at(0, 0)));
      expect(n.dot(at(0, 0))).toBeGreaterThan(0);
    }
  });

  it("builds chunks whose normals point up and whose heights match the height at a point", () => {
    const c = buildChunk({ id: 1, body: "mars", face: 4, level: 12, x: 1000, y: 2000 });
    const up = new THREE.Vector3(...c.centre).normalize();
    for (let i = 0; i < 33 * 33; i += 40) expect(new THREE.Vector3().fromArray(c.normal, i * 3).dot(up)).toBeGreaterThan(0.2);
    const p = new THREE.Vector3().fromArray(c.position, 0).add(new THREE.Vector3(...c.centre));
    expect(Math.abs(p.length() - BODY.mars.radius - heightAt("mars", p))).toBeLessThan(40);
    expect(Math.max(...chunkIndex())).toBe((GRID + 1) ** 2 + 4 * (GRID + 1) - 1);
  });

  it("lies level round the port, just below its own ground", () => {
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(PORT.q);
    for (const r of [0, 1500, 4000]) {
      const h = heightAt("terra", PORT.origin.clone().addScaledVector(side, r)) - (PORT.origin.length() - BODY.terra.radius);
      expect(h).toBeLessThan(-0.5);
      expect(h).toBeGreaterThan(-3);
    }
    expect(place(0, 0).x).toBe(1);
  });
});
