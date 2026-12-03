import * as THREE from "three";
import { transform } from "../../engine/builder";
import type { Ctx } from "../props";
import { Path } from "./path";

/**
 * The apron's service roads: two-lane roads on the yellow taxi lines (the line is their centre),
 * spurs to the landing fields, and stands where vehicles stop and work. Traffic keeps right.
 *
 * Every route runs: from a stand along its way out to a road node, along the roads (each leg on
 * its right-hand lane), and in from a node to the next stand.
 */
const V = (x: number, z: number) => new THREE.Vector3(x, 0, z);

export const LANE = 1.9;
export const ROAD_HALF = 3.9;

export const NODES: Record<string, THREE.Vector3> = {
  FW: V(-70, 104),
  FE: V(70, 104),
  CW: V(-70, 70),
  CM: V(-12, 70),
  CP: V(30, 70),
  CE: V(70, 70),
  E1: V(70, -25),
  E2: V(70, -70),
  E3: V(70, -110),
  ED: V(70, -134),
  W1: V(-70, 30),
  W2: V(-70, -35),
  SW: V(-20, -70),
};

const EDGES: [string, string][] = [
  ["FW", "FE"],
  ["FW", "CW"],
  ["FE", "CE"],
  ["CW", "CM"],
  ["CM", "CP"],
  ["CP", "CE"],
  ["CE", "E1"],
  ["E1", "E2"],
  ["E2", "E3"],
  ["E3", "ED"],
  ["CW", "W1"],
  ["W1", "W2"],
  ["E2", "SW"],
];

export interface Stand {
  id: string;
  /** Where the vehicle stops and which way it faces. */
  pos: THREE.Vector3;
  yaw: number;
  /** Road node it is reached from, and the way in from there. */
  inNode: string;
  inPts: THREE.Vector3[];
  /** Road node it leaves to, and the way out to there. */
  outNode: string;
  outPts: THREE.Vector3[];
  /** Vehicles are hidden while parked here (the depot hall). */
  hidden?: boolean;
}

/** The right-hand side of a heading u (Y up): facing -Z, right is +X. */
export function rightOf(u: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(-u.z, 0, u.x);
}

/**
 * A spur with a turning loop at its end: drive `len` metres out from the node on the right-hand
 * lane, turn round (toward the left) and stop on the way back, facing the node.
 */
function loopStand(id: string, node: string, dir: THREE.Vector3, len: number, width = 9, back = 5): Stand {
  const n = NODES[node]!;
  const u = dir.clone().normalize();
  const r = rightOf(u);
  const at = (along: number, side: number) => n.clone().addScaledVector(u, along).addScaledVector(r, side);
  const far = -(LANE + width);
  return {
    id,
    pos: at(len - back, far),
    yaw: Math.atan2(-u.x, -u.z),
    inNode: node,
    inPts: [at(8, LANE), at(len, LANE), at(len + 7, LANE), at(len + 7, far), at(len, far)],
    outNode: node,
    outPts: [at(Math.max(10, len - 16), far), at(8, -LANE)],
  };
}

export const STANDS: Stand[] = [
  {
    id: "depot",
    pos: V(70 + LANE, -156),
    yaw: Math.PI,
    inNode: "ED",
    inPts: [V(70 + LANE, -144)],
    outNode: "ED",
    outPts: [V(70 - LANE, -150), V(70 - LANE, -142)],
    hidden: true,
  },
  {
    // beside the Korvette's ramp: the cargo train stops here and the robots unload it
    id: "cargo",
    pos: V(14, 42),
    yaw: -Math.PI / 2,
    inNode: "CP",
    inPts: [V(32, 64), V(32, 48), V(28, 42)],
    outNode: "CM",
    outPts: [V(-2, 42), V(-12, 46), V(-14, 62)],
  },
  {
    // the terminal's kerb, on the front road's terminal side
    id: "kerb",
    pos: V(34, 110.6),
    yaw: Math.PI / 2,
    inNode: "FW",
    inPts: [V(14, 104 + LANE), V(24, 110.6)],
    outNode: "FE",
    outPts: [V(46, 110.6), V(56, 104 + LANE)],
  },
  loopStand("pad1", "E1", V(1, 0), 32),
  loopStand("pad2", "W2", V(-1, 0), 30),
  loopStand("sj7", "CE", V(1, 0), 10),
  loopStand("sj12", "W1", V(-1, 0), 12),
  loopStand("sj3", "E3", V(1, 0), 50),
  loopStand("south", "SW", V(-1, 0), 6),
];

export function stand(id: string): Stand {
  return STANDS.find((s) => s.id === id)!;
}

/** Shortest chain of nodes between two nodes. */
function nodePath(a: string, b: string): string[] {
  const dist = new Map<string, number>([[a, 0]]);
  const prev = new Map<string, string>();
  const open = new Set(Object.keys(NODES));
  while (open.size) {
    let u: string | null = null;
    for (const k of open) if (dist.has(k) && (u === null || dist.get(k)! < dist.get(u)!)) u = k;
    if (u === null) break;
    open.delete(u);
    if (u === b) break;
    for (const [p, q] of EDGES) {
      const v = p === u ? q : q === u ? p : null;
      if (!v || !open.has(v)) continue;
      const d = dist.get(u)! + NODES[u]!.distanceTo(NODES[v]!);
      if (d < (dist.get(v) ?? Infinity)) {
        dist.set(v, d);
        prev.set(v, u);
      }
    }
  }
  const out = [b];
  while (out[0] !== a) {
    const p = prev.get(out[0]!);
    if (!p) break;
    out.unshift(p);
  }
  return out;
}

/** The corners of the right-hand lane along a chain of nodes (each leg offset, corners joined). */
function laneCorners(chain: string[]): THREE.Vector3[] {
  const pts = chain.map((k) => NODES[k]!);
  if (pts.length < 2) return pts.map((p) => p.clone());
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const dIn = i > 0 ? pts[i]!.clone().sub(pts[i - 1]!).normalize() : null;
    const dOut = i < pts.length - 1 ? pts[i + 1]!.clone().sub(pts[i]!).normalize() : null;
    const off = (d: THREE.Vector3) => rightOf(d).multiplyScalar(LANE);
    if (dIn && dOut) {
      // where the two offset legs meet
      const a = pts[i]!.clone().add(off(dIn));
      const b = pts[i]!.clone().add(off(dOut));
      const cross = dIn.x * dOut.z - dIn.z * dOut.x;
      if (Math.abs(cross) < 1e-3) out.push(a);
      else {
        const t = ((b.x - a.x) * dOut.z - (b.z - a.z) * dOut.x) / cross;
        out.push(a.addScaledVector(dIn, t));
      }
    } else out.push(pts[i]!.clone().add(off((dIn ?? dOut)!)));
  }
  return out;
}

/** The route from one stand to the next, as one path. */
export function route(from: Stand, to: Stand): Path {
  const chain = nodePath(from.outNode, to.inNode);
  const lane = laneCorners(chain);
  // out of the depot hall, the vehicle starts where the way out begins (it was hidden)
  const head = from.hidden ? from.outPts : [from.pos, ...from.outPts];
  return new Path([...head, ...lane, ...to.inPts, to.pos], 9);
}

/** The painted roads: white edge lines and the spurs' own yellow centre lines. */
export function paintRoads(c: Ctx): void {
  const { b, M } = c;
  const line = (a: THREE.Vector3, bb: THREE.Vector3, w: number, mat: THREE.Material, dash = 0) => {
    const d = bb.clone().sub(a);
    const len = d.length();
    const yaw = Math.atan2(d.x, d.z);
    if (!dash) {
      b.add(new THREE.BoxGeometry(w, 0.012, len), mat, transform((a.x + bb.x) / 2, 0.011, (a.z + bb.z) / 2, yaw), { collide: false });
      return;
    }
    for (let s = 0; s + dash < len; s += dash * 2) {
      const p = a.clone().addScaledVector(d, (s + dash / 2) / len);
      b.add(new THREE.BoxGeometry(w, 0.012, dash), mat, transform(p.x, 0.011, p.z, yaw), { collide: false });
    }
  };
  for (const [p, q] of EDGES) {
    const a = NODES[p]!;
    const bb = NODES[q]!;
    const u = bb.clone().sub(a).normalize();
    const r = rightOf(u);
    // edge lines stop short of the junctions
    const a1 = a.clone().addScaledVector(u, ROAD_HALF + 1);
    const b1 = bb.clone().addScaledVector(u, -(ROAD_HALF + 1));
    for (const s of [-1, 1]) {
      const o = r.clone().multiplyScalar(s * ROAD_HALF);
      line(a1.clone().add(o), b1.clone().add(o), 0.16, M.paintWhite);
    }
    // spurs and roads off the taxi lines get their own dashed centre line
    const onTaxi = (Math.abs(a.z - bb.z) < 0.1 && [104, 70, -70].includes(a.z)) || (Math.abs(a.x - bb.x) < 0.1 && Math.abs(Math.abs(a.x) - 70) < 0.1);
    if (!onTaxi) line(a1, b1, 0.16, M.paintYellow, 3);
  }
  // zebra crossings where the roads cross the walkway from the gate to the ramp
  for (const z of [104, 70]) {
    for (let k = -3; k <= 3; k++) b.add(new THREE.BoxGeometry(0.5, 0.012, ROAD_HALF * 2 - 0.4), M.paintWhite, transform(k * 0.9, 0.012, z), { collide: false });
  }
  // and where the cargo train crosses it below the ramp
  for (let k = -3; k <= 3; k++) b.add(new THREE.BoxGeometry(0.5, 0.012, 5.6), M.paintWhite, transform(k * 0.9, 0.012, 42), { collide: false });
  // the stands' spurs: a yellow line along the way in
  for (const s of STANDS) {
    if (s.hidden || s.id === "cargo" || s.id === "kerb") continue;
    const pts = [NODES[s.inNode]!, ...s.inPts.slice(1, 3)];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const bb = pts[i + 1]!;
      const u = bb.clone().sub(a).normalize();
      line(a.clone().addScaledVector(u, i === 0 ? ROAD_HALF + 1 : 0), bb, 0.14, M.paintYellow, 2);
    }
    // a parking box where it stops
    const fwd = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    const side = rightOf(fwd);
    const box = (dx: number, dz: number, w: number, l: number, yaw: number) => {
      const p = s.pos.clone().addScaledVector(side, dx).addScaledVector(fwd, dz);
      b.add(new THREE.BoxGeometry(w, 0.012, l), M.paintWhite, transform(p.x, 0.012, p.z, yaw), { collide: false });
    };
    for (const sd of [-1, 1]) box(sd * 1.6, 0, 0.14, 9.5, s.yaw);
    box(0, 4.75, 3.34, 0.14, s.yaw);
  }
}
