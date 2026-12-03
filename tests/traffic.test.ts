import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Path, Trail } from "../src/world/traffic/path";
import { NODES, ROAD_HALF, STANDS, route } from "../src/world/traffic/roads";

describe("Path", () => {
  it("rounds corners and keeps its length close to the polyline's", () => {
    const p = new Path([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 50), new THREE.Vector3(50, 0, 50)], 8);
    expect(p.length).toBeGreaterThan(90);
    expect(p.length).toBeLessThan(100);
    // the bend asks for a lower speed than the straights
    expect(p.speedLimit(50)).toBeLessThan(p.speedLimit(10));
    const mid = p.at(p.length / 2);
    expect(mid.distanceTo(new THREE.Vector3(0, 0, 50))).toBeGreaterThan(1);
  });

  it("gives headings along +Z as 0 and along +X as π/2", () => {
    const p = new Path([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 20)]);
    expect(p.heading(10)).toBeCloseTo(0);
    const q = new Path([new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 0, 0)]);
    expect(q.heading(10)).toBeCloseTo(Math.PI / 2);
  });
});

describe("Trail", () => {
  it("finds points behind its head along where it went", () => {
    const t = new Trail(new THREE.Vector3(0, 0, 0), 0, 20);
    for (let z = 0; z <= 10; z += 0.5) t.push(new THREE.Vector3(0, 0, z));
    const p = t.behind(new THREE.Vector3(0, 0, 10), 4, new THREE.Vector3());
    expect(p.z).toBeCloseTo(6, 1);
  });
});

describe("roads", () => {
  it("connects every stand with every other", () => {
    for (const a of STANDS) {
      for (const b of STANDS) {
        if (a === b) continue;
        const p = route(a, b);
        expect(Number.isFinite(p.length)).toBe(true);
        expect(p.length).toBeGreaterThan(5);
        expect(p.length).toBeLessThan(1200);
        for (const q of p.points) expect(Number.isFinite(q.x + q.z)).toBe(true);
      }
    }
  });

  it("keeps routes off the Korvette's landing field and out of the TERRANIA's walkway", () => {
    // the Gleitband runs from 52 m out from the Korvette toward the big ship (south-west)
    const dir = new THREE.Vector3(-470, 0, -640).normalize();
    for (const a of STANDS) {
      for (const b of STANDS) {
        if (a === b) continue;
        for (const q of route(a, b).points) {
          const r = Math.hypot(q.x, q.z);
          expect(r).toBeGreaterThan(36);
          const along = q.x * dir.x + q.z * dir.z;
          const across = Math.abs(q.x * dir.z - q.z * dir.x);
          if (along > 50) expect(across).toBeGreaterThan(6);
        }
      }
    }
  });

  it("drives on the right-hand lane", () => {
    // from the kerb in front of the terminal, eastward along the front road: right is +Z
    const p = route(STANDS.find((s) => s.id === "sj12")!, STANDS.find((s) => s.id === "kerb")!);
    const fw = NODES.FW!;
    // somewhere on the front road west of the walkway, heading east
    const i = p.points.findIndex((q) => Math.abs(q.z - fw.z) < ROAD_HALF && q.x > -40 && q.x < -20);
    expect(i).toBeGreaterThan(0);
    expect(p.points[i]!.z).toBeGreaterThan(fw.z);
  });
});
