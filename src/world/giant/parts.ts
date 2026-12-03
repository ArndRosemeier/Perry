import * as THREE from "three";
import { Builder, DEG, TAU, arcSlab, cylinderUv, polar, scaleUv, sphereZone, transform } from "../../engine/builder";
import type { CellContent } from "../../engine/cells";
import { InstanceSet, instanceCollision } from "../../engine/instances";
import type { LightSpotLike } from "../../engine/lighting";
import { Rng } from "../../engine/rng";
import type { Kit } from "../kit";
import type { Materials } from "../materials";
import type { Ctx } from "../props";
import { FRAME, GCY, LINING, liningAt } from "./layout";

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const K = { collide: false, uv: "keep" } as const;
export const WARM = 0xffe8c8;
export const COOL = 0xd6ebff;

/** Extra materials of the big ship's interior. */
export interface GiantMaterials {
  /** Hull lining: big ribbed panels. */
  lining: THREE.MeshStandardMaterial;
  /** Floors of the hangars, with big plates. */
  bigDeck: THREE.MeshStandardMaterial;
  /** Structural steel of girders and frames. */
  girder: THREE.MeshStandardMaterial;
  /** Painted bulkheads, Terran blue-grey. */
  bulkhead: THREE.MeshStandardMaterial;
  /** Machine casings, warm grey enamel. */
  machine: THREE.MeshStandardMaterial;
  /** Dark machine parts. */
  machineDark: THREE.MeshStandardMaterial;
  /** Conduits glowing with field energy. */
  energy: THREE.MeshStandardMaterial;
  /** The Kaulquappe's hull. */
  boatHull: THREE.MeshStandardMaterial;
}

/** What one area of the big ship is built with. */
export interface GCtx extends Ctx {
  G: GiantMaterials;
  rng: Rng;
  /** Lamps the light pool may use, in world space. */
  lights: LightSpotLike[];
  /** The light-pool group these lamps belong to (the area's id). */
  area: string;
  sets: InstanceSet[];
  /** Every builder of the cell, merged at the end (the first is `b`). */
  builders: Builder[];
  ticks: ((dt: number) => void)[];
  extras: THREE.Object3D[];
}

export function newCtx(M: Materials, G: GiantMaterials, kit: Kit, area: string, seed: number): GCtx {
  const b = new Builder();
  b.castShadow = false;
  return { b, M, G, kit, rng: new Rng(seed), lights: [], area, sets: [], builders: [b], ticks: [], extras: [] };
}

/** A further builder for a part of the cell, so the renderer can leave it out when it is off screen. */
export function chunk(c: GCtx): GCtx {
  const b = new Builder();
  b.castShadow = false;
  b.collide = c.b.collide;
  c.builders.push(b);
  return { ...c, b };
}

/** Merges all builders of a cell into its content. */
export function finish(c: GCtx, name: string): CellContent {
  const group = new THREE.Group();
  group.name = name;
  const cols: THREE.BufferGeometry[] = [];
  c.builders.forEach((b, i) => {
    const built = b.build(`${name}#${i}`);
    for (const m of built.group.children) (m as THREE.Mesh).matrixAutoUpdate = false;
    group.add(built.group);
    if (built.collision) cols.push(built.collision);
  });
  for (const s of c.sets) group.add(s.object);
  for (const e of c.extras) group.add(e);
  let collision: THREE.BufferGeometry | null = null;
  if (cols.length) {
    collision = cols.length === 1 ? cols[0]! : mergeAll(cols);
    collision.applyMatrix4(FRAME);
  }
  return { group, collision, lights: c.lights, sets: c.sets, tick: c.ticks.length ? (dt) => c.ticks.forEach((t) => t(dt)) : undefined };
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.getAttribute("position").count;
  const arr = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    const a = g.getAttribute("position").array as Float32Array;
    arr.set(a, o);
    o += a.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  return out;
}

/** A lamp the light pool may light (position in the ship's frame). */
export function lamp(c: GCtx, p: THREE.Vector3, o: { color?: number; intensity?: number; distance?: number } = {}): void {
  c.lights.push({ deck: c.area, position: p.clone().applyMatrix4(FRAME), color: o.color ?? WARM, intensity: o.intensity ?? 60, distance: o.distance ?? 24 });
}

/**
 * A rib of the hull's frame on the inside of the lining: an I-section that follows the sphere
 * from y0 to y1 at angle a. `depth` is how far it stands in, `width` its flange.
 */
export function meridianRib(c: GCtx, a: number, y0: number, y1: number, depth: number, width: number, mat?: THREE.Material): void {
  const steps = Math.max(1, Math.ceil((y1 - y0) / 4));
  const s = Math.sin(a);
  const co = Math.cos(a);
  const at = (y: number, inset: number) => {
    const r = liningAt(y, LINING - inset);
    return V(r * s, y, r * co);
  };
  const m = mat ?? c.G.girder;
  for (let i = 0; i < steps; i++) {
    const ya = y0 + ((y1 - y0) * i) / steps;
    const yb = y0 + ((y1 - y0) * (i + 1)) / steps;
    for (const [inset, w, d] of [
      [depth / 2, 0.26, depth],
      [depth - 0.09, width, 0.18],
    ] as const) {
      const pa = at(ya, inset);
      const pb = at(yb, inset);
      const dir = pb.clone().sub(pa);
      const len = dir.length() + 0.02;
      dir.normalize();
      const mid = pa.clone().add(pb).multiplyScalar(0.5);
      const inward = V(-mid.x, GCY - mid.y, -mid.z).normalize();
      const across = dir.clone().cross(inward).normalize();
      const up = across.clone().cross(dir).normalize();
      const mtx = new THREE.Matrix4().makeBasis(across, up, dir).setPosition(mid);
      c.b.add(new THREE.BoxGeometry(w, d, len), m, mtx, { collide: false, uvScale: 3 });
    }
  }
}

/** The inside of the hull between two heights over a sector, with its frame ribs. */
export function liningBand(c: GCtx, y0: number, y1: number, a0: number, a1: number, o: { ribEvery?: number; ribDepth?: number; mat?: THREE.Material; noRibs?: boolean } = {}): void {
  const span = a1 - a0;
  const zone = sphereZone(LINING, y0 - GCY, y1 - GCY, true, a0, a1, Math.max(24, Math.round((TAU * LINING) / 7)), Math.max(2, Math.ceil((y1 - y0) / 5)));
  scaleUv(zone, 1 / 9);
  c.b.add(zone, o.mat ?? c.G.lining, transform(0, GCY, 0), { uv: "keep", collide: true });
  if (o.noRibs) return;
  const every = o.ribEvery ?? 5 * DEG;
  const n = Math.max(1, Math.round(span / every));
  for (let i = 0; i <= n; i++) {
    const a = a0 + (span * i) / n;
    if (Math.abs(span - TAU) < 1e-6 && i === n) break;
    meridianRib(c, a, y0, y1, o.ribDepth ?? 1.1, 0.9);
  }
}

/** A floor over a ring sector, top at y. */
export function ringFloor(c: GCtx, y: number, rIn: number, rOut: number, a0: number, a1: number, mat?: THREE.Material, uvScale = 6): void {
  const seg = Math.max(8, Math.ceil(((a1 - a0) * rOut) / 3));
  const g = arcSlab(rIn, rOut, a0, a1, y - 0.6, y, seg);
  c.b.add(g, mat ?? c.G.bigDeck, undefined, { uvScale });
}

/**
 * A hall's ceiling over a ring sector: the deck above on radial girders, with ring girders
 * every `ringEvery` m and light troughs between the girders.
 */
export function ringCeiling(c: GCtx, y: number, rIn: number, rOut: number, a0: number, a1: number, o: { girderEvery?: number; girderH?: number; troughs?: boolean; ringEvery?: number } = {}): void {
  const { b, M, G } = c;
  const seg = Math.max(8, Math.ceil(((a1 - a0) * rOut) / 3));
  const slab = arcSlab(rIn, rOut, a0, a1, y, y + 1.2, seg);
  b.add(slab, M.ceiling, undefined, { uvScale: 5, collide: false });
  const gh = o.girderH ?? 1.6;
  const every = o.girderEvery ?? 6 * DEG;
  const n = Math.max(1, Math.round((a1 - a0) / every));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const len = rOut - rIn;
    const mid = (rIn + rOut) / 2;
    const p = polar(mid, a, 0);
    // I-girder: web and two flanges
    b.add(new THREE.BoxGeometry(0.22, gh, len), G.girder, transform(p.x, y - gh / 2, p.z, a), { collide: false, uvScale: 3 });
    b.add(new THREE.BoxGeometry(0.8, 0.14, len), G.girder, transform(p.x, y - gh + 0.07, p.z, a), { collide: false, uvScale: 3 });
    if (o.troughs !== false && i < n) {
      // a light trough along the middle of the bay between two girders
      const am = a + (a1 - a0) / n / 2;
      const q = polar(mid, am, 0);
      b.add(new THREE.BoxGeometry(1.3, 0.3, len - 6), M.trim, transform(q.x, y - 0.15, q.z, am), K);
      b.add(new THREE.BoxGeometry(1.0, 0.04, len - 7), M.lightCool, transform(q.x, y - 0.31, q.z, am), K);
    }
  }
  // ring girders
  const re = o.ringEvery ?? 24;
  for (let r = rIn + re; r < rOut - 4; r += re) {
    b.add(arcSlab(r - 0.11, r + 0.11, a0, a1, y - gh, y, Math.ceil(((a1 - a0) * r) / 3)), G.girder, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(r - 0.4, r + 0.4, a0, a1, y - gh, y - gh + 0.14, Math.ceil(((a1 - a0) * r) / 3)), G.girder, undefined, { collide: false, uv: "keep" });
  }
}

/** A wall on a circle (core walls, drums), with uv along the arc. Doorways are left open. */
export function drum(c: GCtx, r: number, t: number, y0: number, y1: number, a0: number, a1: number, mat: THREE.Material, doors: { a: number; w: number; h: number }[] = [], collide = true): void {
  // split the circle at every door
  const cuts: [number, number][] = [];
  const sorted = doors.map((d) => ({ a0: d.a - d.w / 2 / r, a1: d.a + d.w / 2 / r, h: d.h })).sort((x, y) => x.a0 - y.a0);
  let from = a0;
  // a full ring: a door straddling its start also closes its end early
  let end = a1;
  if (a1 - a0 > TAU - 1e-6) for (const d of sorted) if (d.a0 < a0) end = Math.min(end, a1 + d.a0 - a0);
  for (const d of sorted) {
    if (d.a0 > from) cuts.push([from, d.a0]);
    // lintel over the door
    const g = arcSlab(r - t / 2, r + t / 2, d.a0, d.a1, y0 + d.h, y1, 4);
    cylinderUv(g, 3);
    c.b.add(g, mat, undefined, { uv: "keep", collide });
    from = d.a1;
  }
  if (from < end) cuts.push([from, end]);
  for (const [s, e] of cuts) {
    const g = arcSlab(r - t / 2, r + t / 2, s, e, y0, y1, Math.max(2, Math.ceil(((e - s) * r) / 2.5)));
    cylinderUv(g, 3);
    c.b.add(g, mat, undefined, { uv: "keep", collide });
  }
  // frames round the doorways
  for (const d of sorted) {
    for (const a of [d.a0, d.a1]) {
      const p = polar(r, a, 0);
      c.b.block(c.M.trim, 0.35, d.h + 0.3, t + 0.3, p.x, y0, p.z, a, K);
    }
    const am = (d.a0 + d.a1) / 2;
    const p = polar(r, am, 0);
    // a little below the wall's own lintel face, so the two never share a plane
    c.b.block(c.M.trim, (d.a1 - d.a0) * r + 0.7, 0.38, t + 0.3, p.x, y0 + d.h - 0.03, p.z, am, K);
    // the floor through the doorway: the floors either side end at the wall's faces, so without
    // this the opening is a trench the feet drop into (collision top flush with the floors,
    // the visible plate a hair lower, under the sill)
    if (collide) {
      c.b.collider(arcSlab(r - t / 2 - 0.02, r + t / 2 + 0.02, d.a0, d.a1, y0 - 0.3, y0, 4));
      c.b.add(arcSlab(r - t / 2, r + t / 2, d.a0, d.a1, y0 - 0.3, y0 - 0.002, 4), c.M.trim, undefined, K);
    }
    c.b.block(c.M.hazard, (d.a1 - d.a0) * r, 0.024, t + 0.3, p.x, y0, p.z, am, K);
  }
}

/** A flat wall between two points on the floor, with uv along it. */
export function wall(c: GCtx, a: THREE.Vector3, b: THREE.Vector3, h: number, t: number, mat: THREE.Material, collide = true): void {
  const d = b.clone().sub(a);
  const len = d.length();
  const m = transform((a.x + b.x) / 2, a.y + h / 2, (a.z + b.z) / 2, Math.atan2(d.x, d.z) + Math.PI / 2);
  c.b.add(new THREE.BoxGeometry(len, h, t), mat, m, { collide, uvScale: 3 });
}

/** Painted ring and radial lines on a hangar floor. */
export function floorLine(c: GCtx, r: number, y: number, w: number, a0 = 0, a1 = TAU, mat?: THREE.Material): void {
  c.b.add(arcSlab(r - w / 2, r + w / 2, a0, a1, y + 0.004, y + 0.016, Math.max(8, Math.ceil(((a1 - a0) * r) / 2))), mat ?? c.M.paintYellow, undefined, K);
}

export function radialLine(c: GCtx, a: number, r0: number, r1: number, y: number, w: number, mat?: THREE.Material): void {
  // a little lower than the ring lines (floorLine), so where they cross the ring line shows
  const p = polar((r0 + r1) / 2, a, y + 0.0075);
  c.b.add(new THREE.BoxGeometry(w, 0.011, r1 - r0), mat ?? c.M.paintYellow, transform(p.x, p.y, p.z, a), K);
}

/** A sign plate on the wall at a point, facing angle `face` (0 = +Z). */
export function sign(c: GCtx, text: string, sub: string, p: THREE.Vector3, face: number, width = 2.4, style: "door" | "deck" | "warn" = "deck"): void {
  c.kit.signs.plate(c.b, text, sub, transform(p.x, p.y, p.z, face), width, style);
}

/** Whether a point (in the ship's frame) is inside a box given by its centre and size. */
export function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): THREE.Box3 {
  return new THREE.Box3(V(cx - sx / 2, cy - sy / 2, cz - sz / 2), V(cx + sx / 2, cy + sy / 2, cz + sz / 2));
}

/** A box round a ring sector (for cell bounds). */
export function sectorBox(rIn: number, rOut: number, a0: number, a1: number, y0: number, y1: number): THREE.Box3 {
  const bx = new THREE.Box3();
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    bx.expandByPoint(polar(rIn, a, y0));
    bx.expandByPoint(polar(rOut, a, y1));
  }
  return bx;
}

/** The four corners of a doorway in a circular wall (a portal). */
export function doorPortal(r: number, a: number, w: number, y0: number, h: number): THREE.Vector3[] {
  const c = polar(r, a, 0);
  const t = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(w / 2);
  return [V(c.x - t.x, y0, c.z - t.z), V(c.x + t.x, y0, c.z + t.z), V(c.x + t.x, y0 + h, c.z + t.z), V(c.x - t.x, y0 + h, c.z - t.z)];
}

/** A radial opening (between two sectors of a hall) as a portal. */
export function radialPortal(a: number, r0: number, r1: number, y0: number, y1: number): THREE.Vector3[] {
  return [polar(r0, a, y0), polar(r1, a, y0), polar(r1, a, y1), polar(r0, a, y1)];
}

export { DEG, TAU, polar, transform };

// ---------------------------------------------------------------------------
// Prototypes for instancing
// ---------------------------------------------------------------------------

interface Proto {
  group: THREE.Group;
  collision: THREE.BufferGeometry | null;
}

const protos = new Map<string, Proto>();

/**
 * A prototype built once with its own builder (in its own frame) and kept for every cell that
 * places copies of it. Only its explicit colliders count for collision.
 */
export function proto(c: GCtx, name: string, fn: (pc: GCtx) => void): Proto {
  const had = protos.get(name);
  if (had) return had;
  const b = new Builder();
  b.castShadow = false;
  b.collide = false;
  const pc: GCtx = { ...c, b, builders: [b], sets: [], lights: [], ticks: [], extras: [] };
  fn(pc);
  const built = b.build(`proto:${name}`);
  const p = { group: built.group, collision: built.collision };
  protos.set(name, p);
  return p;
}

/**
 * Places copies of a prototype (with levels of detail) as one instance set of the cell, and
 * adds their colliders to the cell's collision.
 */
export function place(c: GCtx, name: string, levels: { proto: Proto; maxDistance: number }[], matrices: THREE.Matrix4[], cells?: string[]): InstanceSet {
  const set = new InstanceSet(name, levels.map((l) => ({ proto: l.proto.group, maxDistance: l.maxDistance })), matrices, cells, FRAME);
  c.sets.push(set);
  const col = instanceCollision(levels[0]!.proto.collision, matrices);
  if (col) c.b.collider(col);
  return set;
}

/**
 * A frame on the inside of the lining at height y and angle a, `inset` meters in: X along the
 * circle, Y up the surface, Z pointing into the ship. For hatches, panels and signs on the hull.
 */
export function onLining(y: number, a: number, inset = 0): THREE.Matrix4 {
  const r = liningAt(y, LINING - inset);
  const p = V(r * Math.sin(a), y, r * Math.cos(a));
  const inward = V(-p.x, GCY - p.y, -p.z).normalize();
  const across = V(Math.cos(a), 0, -Math.sin(a));
  const up = inward.clone().cross(across).normalize();
  if (up.y < 0) up.negate();
  const x = up.clone().cross(inward).normalize();
  return new THREE.Matrix4().makeBasis(x, up, inward).setPosition(p);
}

/** Finds a material by name in a built prototype. */
export function materialOf(group: THREE.Object3D, name: string): THREE.Material | null {
  let found: THREE.Material | null = null;
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!found && m.isMesh && !Array.isArray(m.material) && m.material.name === name) found = m.material;
  });
  return found;
}

/**
 * A ring hall round the core: floor, girdered ceiling, the hull's lining with its ribs, and the
 * core's wall with doorways. Built in `sectors` pieces so the renderer can leave out those
 * behind the viewer.
 */
export function ringHall(c: GCtx, o: { y: number; h: number; rCore: number; doors: { a: number; w: number; h: number }[]; sectors?: number; floor?: THREE.Material; ribEvery?: number; girderEvery?: number }): void {
  const n = o.sectors ?? 8;
  const rf = liningAt(o.y) + 0.6;
  const rc = liningAt(o.y + o.h) + 0.6;
  for (let k = 0; k < n; k++) {
    const a0 = (k * TAU) / n;
    const a1 = ((k + 1) * TAU) / n;
    const cc = chunk(c);
    ringFloor(cc, o.y, o.rCore + 0.5, rf, a0, a1, o.floor);
    ringCeiling(cc, o.y + o.h, o.rCore + 1, rc, a0, a1, { girderEvery: o.girderEvery });
    liningBand(cc, o.y - 0.7, o.y + o.h + 1.3, a0, a1, { ribEvery: o.ribEvery });
  }
  drum(c, o.rCore + 0.75, 0.5, o.y, o.y + o.h, 0, TAU, c.G.bulkhead, o.doors);
}
