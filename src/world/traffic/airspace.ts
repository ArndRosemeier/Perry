import * as THREE from "three";
import { DEG } from "../../engine/builder";
import { GCY, GIANT } from "../giant/layout";
import { CY as KORVETTE_CY } from "../korvette/layout";
import { cityTowers, towerExtent } from "../spaceport";

/** The two pads where Space-Jets come and go: their heading, and the ways in and out. */
export const PADS = [
  { id: "pad1", x: 125, z: -25, heading: -90 * DEG, phase: 12, inDir: 70 * DEG, outDir: 150 * DEG },
  { id: "pad2", x: -120, z: -35, heading: 90 * DEG, phase: 125, inDir: -100 * DEG, outDir: -62 * DEG },
];

/** Fields of the big ships on the edge of the port, clear of the city's towers and the TERRANIA. */
export const SHIP_FIELDS = { a: new THREE.Vector3(560, 0, -330), b: new THREE.Vector3(-620, 0, 330), c: new THREE.Vector3(430, 0, 560), d: new THREE.Vector3(-700, 0, 80) };
/** The big ships: size and the two fields each goes between. */
export const SHIPS = [
  { d: 200, from: SHIP_FIELDS.a, to: SHIP_FIELDS.b, phase: 95, stand: 120 },
  { d: 100, from: SHIP_FIELDS.c, to: SHIP_FIELDS.d, phase: 300, stand: 90 },
];

/** Something in the way of flying things: an upright cylinder, or a ball. */
export type Obstacle = { name: string; kind: "column"; x: number; z: number; r: number; top: number } | { name: string; kind: "ball"; c: THREE.Vector3; r: number };

let cache: Obstacle[] | null = null;

/** Everything that stands up from the port and the city round it. */
export function obstacles(): Obstacle[] {
  if (cache) return cache;
  const out: Obstacle[] = [];
  out.push({ name: "TERRANIA", kind: "ball", c: new THREE.Vector3(GIANT.x, GCY, GIANT.z), r: GIANT.radius });
  // its landing struts reach out beyond the hull, low down
  out.push({ name: "TERRANIA struts", kind: "column", x: GIANT.x, z: GIANT.z, r: GIANT.radius * 1.12, top: 160 });
  out.push({ name: "Korvette", kind: "column", x: 0, z: 0, r: 34, top: KORVETTE_CY + 32 });
  // the terminal's arc, as columns along it
  for (let a = -52; a <= 52; a += 4) {
    const r = 169;
    out.push({ name: "terminal", kind: "column", x: Math.sin(a * DEG) * r, z: Math.cos(a * DEG) * r, r: 30, top: 38 });
  }
  out.push({ name: "depot", kind: "column", x: 70, z: -158, r: 32, top: 16 });
  for (const [x, z] of [
    [96, 44],
    [-104, 30],
    [150, -110],
  ]) out.push({ name: "parked jet", kind: "column", x: x!, z: z!, r: 17, top: 14 });
  for (const s of SHIPS) {
    for (const f of [s.from, s.to]) out.push({ name: `field of the ${s.d} m ship`, kind: "column", x: f.x, z: f.z, r: s.d * 0.52, top: s.d * 1.05 });
  }
  cityTowers().forEach((t, i) => {
    const e = towerExtent(t);
    out.push({ name: `tower ${i}`, kind: "column", x: t.x, z: t.z, r: e.r, top: e.top });
  });
  cache = out;
  return out;
}

/** Distance from p to an obstacle's surface (0 inside). */
export function distanceTo(o: Obstacle, p: THREE.Vector3): number {
  if (o.kind === "ball") return Math.max(0, p.distanceTo(o.c) - o.r);
  const h = Math.max(0, Math.hypot(p.x - o.x, p.z - o.z) - o.r);
  const v = Math.max(0, p.y - o.top);
  return Math.hypot(h, v);
}

/** The nearest obstacle to p (skipping those `skip` says to), and how far it is. */
export function nearest(p: THREE.Vector3, skip?: (o: Obstacle) => boolean): { o: Obstacle | null; d: number } {
  let best: Obstacle | null = null;
  let d = Infinity;
  for (const o of obstacles()) {
    if (skip?.(o)) continue;
    const k = distanceTo(o, p);
    if (k < d) {
      d = k;
      best = o;
    }
  }
  return { o: best, d };
}
