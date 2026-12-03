import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { type Obstacle, PADS, SHIPS, nearest } from "../src/world/traffic/airspace";
import { JET_TIMES, JetPad } from "../src/world/traffic/jets";
import { sphereClearance, sphereNozzles } from "../src/world/traffic/models";
import { GIANT } from "../src/world/giant/layout";
import { AirLanes, SphereShip } from "../src/world/traffic/sky";

/** Every point a flying thing passes, sampled along its day. */
function jetTrack(p: (typeof PADS)[number]): THREE.Vector3[] {
  const pad = new JetPad(new THREE.Vector3(p.x, 0, p.z), p.heading, 30, 0, p.inDir, p.outDir);
  const out: THREE.Vector3[] = [];
  for (let t = 0; t < JET_TIMES.gone; t += 0.25) {
    pad.update(t, 0.25);
    out.push(pad.position.clone());
  }
  return out;
}

function shipTrack(s: (typeof SHIPS)[number]): { p: THREE.Vector3; r: number }[] {
  const ship = new SphereShip(s.d, sphereClearance(s.d), s.from, s.to, 0, s.stand, sphereNozzles(100));
  const out: { p: THREE.Vector3; r: number }[] = [];
  for (let t = 0; t < ship.period; t += 0.5) {
    ship.update(t - ship.phase);
    if (!ship.visible) continue;
    // the ball's centre, and its radius
    out.push({ p: ship.position.clone().setY(ship.position.y + s.d / 2), r: s.d / 2 });
  }
  return out;
}

function laneTrack(): THREE.Vector3[][] {
  const air = new AirLanes(9);
  return air.lanes.map((l) => l.curve.getSpacedPoints(Math.ceil(l.length / 8)));
}

const report = (what: string, pts: THREE.Vector3[], margin: number, skip?: (o: Obstacle, p: THREE.Vector3) => boolean) => {
  let worst = { d: Infinity, o: "", p: new THREE.Vector3() };
  for (const p of pts) {
    const n = nearest(p, skip ? (o) => skip(o, p) : undefined);
    if (n.d < worst.d) worst = { d: n.d, o: n.o?.name ?? "", p };
  }
  if (worst.d < margin) console.log(`${what}: ${worst.d.toFixed(1)} m from ${worst.o} at ${worst.p.toArray().map((v) => v.toFixed(0))}`);
  return worst.d;
};

describe("airspace", () => {
  it("keeps the Gleiter lanes apart where they cross", () => {
    const lanes = laneTrack();
    for (let i = 0; i < lanes.length; i++) {
      for (let j = i + 1; j < lanes.length; j++) {
        let worst = Infinity;
        for (const a of lanes[i]!) for (const b of lanes[j]!) worst = Math.min(worst, a.distanceTo(b));
        if (worst < 30) console.log(`lanes ${i} and ${j}: ${worst.toFixed(1)} m`);
        expect(worst).toBeGreaterThan(30);
      }
    }
  });

  it("keeps Space-Jets clear of buildings", () => {
    const d = PADS.map((p) => report(`jet ${p.id}`, jetTrack(p), 30, (_o, q) => Math.hypot(q.x - p.x, q.z - p.z) < 40));
    for (const k of d) expect(k).toBeGreaterThan(30);
  });

  it("keeps the big ships clear of buildings", () => {
    for (const s of SHIPS) {
      const own = (o: Obstacle) => o.name.startsWith("field of the");
      const pts = shipTrack(s);
      let worst = Infinity;
      for (const { p, r } of pts) {
        const n = nearest(p, own);
        if (n.d - r < worst) {
          worst = n.d - r;
          if (worst < 40) console.log(`ship ${s.d}: ${worst.toFixed(1)} m from ${n.o?.name} at ${p.toArray().map((v) => v.toFixed(0))}`);
        }
      }
      expect(worst).toBeGreaterThan(40);
    }
  });

  it("keeps the Gleiter lanes clear of buildings, standing ships and the big ships' climb", () => {
    const lanes = laneTrack();
    const ships = SHIPS.flatMap(shipTrack);
    const bad: number[] = [];
    lanes.forEach((pts, i) => {
      if (report(`lane ${i}`, pts, 40) < 40) bad.push(i);
      let worst = Infinity;
      for (const p of pts) for (const s of ships) worst = Math.min(worst, p.distanceTo(s.p) - s.r);
      if (worst < 60) console.log(`lane ${i}: ${worst.toFixed(1)} m from a big ship's track`);
      if (worst < 60) bad.push(i);
    });
    expect(bad).toEqual([]);
  });

  it("keeps the Gleiter lanes apart from the Space-Jets' tracks", () => {
    const lanes = laneTrack();
    let all = Infinity;
    for (const p of PADS) {
      const jet = jetTrack(p);
      lanes.forEach((pts, i) => {
        let worst = Infinity;
        for (const a of pts) for (const b of jet) worst = Math.min(worst, a.distanceTo(b));
        if (worst < 40) console.log(`lane ${i} vs jet ${p.id}: ${worst.toFixed(1)} m`);
        all = Math.min(all, worst);
      });
    }
    expect(all).toBeGreaterThan(40);
  });

  it("keeps the big ships apart from each other and from the Space-Jets", () => {
    // tracks are compared as places, whatever the time: no two ever share a piece of sky
    const tracks = SHIPS.map(shipTrack);
    let worst = Infinity;
    for (const a of tracks[0]!) for (const b of tracks[1]!) worst = Math.min(worst, a.p.distanceTo(b.p) - a.r - b.r);
    expect(worst).toBeGreaterThan(100);
    for (const p of PADS) {
      const jet = jetTrack(p);
      let near = Infinity;
      for (const t of tracks) for (const s of t) for (const q of jet) near = Math.min(near, q.distanceTo(s.p) - s.r);
      expect(near).toBeGreaterThan(80);
    }
  });

  it("keeps the standing ships well apart from the Korvette, the TERRANIA and each other", () => {
    const fields = SHIPS.flatMap((s) => [s.from, s.to].map((f) => ({ f, r: s.d / 2 })));
    for (const { f, r } of fields) {
      // the Korvette (30 m) at the origin
      expect(Math.hypot(f.x, f.z) - r - 30).toBeGreaterThan(300);
      expect(Math.hypot(f.x - GIANT.x, f.z - GIANT.z) - GIANT.radius - r).toBeGreaterThan(250);
    }
    for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) expect(fields[i]!.f.distanceTo(fields[j]!.f) - fields[i]!.r - fields[j]!.r).toBeGreaterThan(150);
  });
});
