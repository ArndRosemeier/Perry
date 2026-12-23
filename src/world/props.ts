import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { type Builder, arcSlab, polar, transform } from "../engine/builder";
import type { Rng } from "../engine/rng";
import type { Kit } from "./kit";
import type { Materials } from "./materials";

/** What every prop needs: the builder it is added to, the materials and the texture sheets. */
export interface Ctx {
  b: Builder;
  M: Materials;
  kit: Kit;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A box with rounded edges, centred on its origin. */
export function rounded(w: number, h: number, d: number, r: number, segments = 4): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, segments, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
}

/** A side profile (in the Z-Y plane, as [z, y] pairs, counter-clockwise) extruded `w` wide along X, centred, with soft edges. */
export function profileSlab(points: [number, number][], w: number, bevel = 0.012): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i]![0], points[i]![1]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12 });
  // shape x -> world z, shape y -> world y, extrusion -> world x
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
  g.translate(w / 2 - bevel, 0, 0);
  return g;
}

/** Points along a quadratic curve, for smooth profiles. */
function curve(p0: [number, number], c: [number, number], p1: [number, number], n = 6): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return out;
}

/**
 * A workstation in the modern fit-out: a sculpted white desk on a dark pedestal, a glass touch
 * surface and a slim display on a stem. Its operator sits at +Z.
 */
export function console_(c: Ctx, x: number, y: number, z: number, ry: number, o: { w?: number; variant?: number; tall?: boolean; bare?: boolean } = {}): void {
  const { b, M, kit } = c;
  const w = o.w ?? 1.5;
  const v = o.variant ?? 0;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    // pedestal, set back so feet fit under the desk, with a light line along the floor
    b.add(rounded(w - 0.34, 0.62, 0.34, 0.04), M.gunmetal, transform(0, 0.35, -0.16), k);
    b.add(rounded(w - 0.22, 0.05, 0.46, 0.02), M.gunmetal, transform(0, 0.025, -0.14), k);
    b.add(new THREE.BoxGeometry(w - 0.3, 0.008, 0.01), M.lightCyan, transform(0, 0.012, 0.092), k);
    // the desk: a slab with a rounded front lip, rising a little toward the back
    const prof: [number, number][] = [[-0.38, 0.66], [0.26, 0.66], ...curve([0.26, 0.66], [0.37, 0.66], [0.36, 0.73], 5), ...curve([0.36, 0.73], [0.35, 0.775], [0.3, 0.78], 4), [-0.3, 0.865], ...curve([-0.3, 0.865], [-0.39, 0.875], [-0.38, 0.8], 4)];
    b.add(profileSlab(prof, w), M.shell, undefined, k);
    // glass touch surface with its interface, inset in the desk's top
    const tilt = Math.atan2(0.085, 0.6);
    b.add(new THREE.BoxGeometry(w - 0.18, 0.006, 0.5), M.consoleTop, transform(0, 0.8245, -0.005, 0, tilt), k);
    kit.screens.quad(b, w - 0.26, 0.42, transform(0, 0.8285, -0.005, 0, tilt - Math.PI / 2), v * 3 + 2);
    // slim display(s) on stems
    const hh = o.tall ? 0.62 : 0.44;
    const n = w > 1.3 ? 2 : 1;
    const gap = 0.05;
    const sw = (w - 0.1 - gap * (n - 1)) / n;
    for (let i = 0; i < n && !o.bare; i++) {
      const sx = -w / 2 + 0.05 + sw / 2 + i * (sw + gap);
      const yaw = n === 2 ? (i === 0 ? 0.08 : -0.08) : 0;
      const cyD = 0.98 + hh / 2;
      b.add(rounded(0.07, 0.2, 0.04, 0.015), M.gunmetal, transform(sx, 0.92, -0.33), k);
      const m = transform(sx, cyD, -0.31, yaw, -0.1);
      b.add(rounded(sw, hh, 0.035, 0.014), M.gunmetal, m, k);
      kit.screens.quad(b, sw - 0.03, hh - 0.03, m.clone().multiply(transform(0, 0, 0.0185)), v * 3 + i);
    }
    b.collider(new THREE.BoxGeometry(w, 0.9, 0.74), transform(0, 0.45, -0.01));
  });
}

/** A swivel seat facing +Z: moulded shell, cushions, armrests, one column. */
export function seat(c: Ctx, x: number, y: number, z: number, ry: number, o: { command?: boolean } = {}): void {
  const { b, M } = c;
  const s = o.command ? 1.12 : 1;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    b.cyl(M.gunmetal, 0.27 * s, 0.3 * s, 0.035, 0, 0, 0, { ...k, segments: 40 });
    b.cyl(M.chrome, 0.045, 0.05, 0.36, 0, 0.035, 0, { ...k, segments: 24 });
    b.add(rounded(0.54 * s, 0.07, 0.52 * s, 0.03), M.shell, transform(0, 0.43, 0), k);
    b.add(rounded(0.5 * s, 0.07, 0.48 * s, 0.032), M.cushion, transform(0, 0.495, 0.01), k);
    const back = transform(0, 0.47 + 0.34 * s, -0.27 * s, 0, -0.13);
    b.add(rounded(0.52 * s, 0.68 * s, 0.06, 0.03), M.shell, back, k);
    b.add(rounded(0.44 * s, 0.6 * s, 0.05, 0.024), M.cushion, back.clone().multiply(transform(0, 0.01, 0.045)), k);
    for (const side of [-1, 1]) {
      b.add(rounded(0.06, 0.04, 0.36, 0.018), M.shell, transform(side * 0.29 * s, 0.68, 0.02), k);
      b.add(rounded(0.03, 0.2, 0.05, 0.012), M.gunmetal, transform(side * 0.29 * s, 0.57, -0.08), k);
    }
    if (o.command) b.add(rounded(0.32, 0.18, 0.08, 0.035), M.cushion, transform(0, 1.36, -0.44, 0, -0.13), k);
    b.collider(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 8), transform(0, 0.45, 0));
  });
}

/** A cargo container: ribbed sides in a frame, cast corner fittings, a door end with locking bars. */
export function crate(c: Ctx, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, mat?: THREE.Material): void {
  const { b, M } = c;
  const m = mat ?? M.crate;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    b.block(m, sx - 0.04, sy - 0.04, sz - 0.04, 0, 0.02, 0);
    const e = 0.06;
    const hx = (sx - e) / 2;
    const hz = (sz - e) / 2;
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) b.block(M.gunmetal, e, sy, e, dx * hx, 0, dz * hz, 0, k);
    for (const yy of [0, sy - e]) {
      for (const dz of [-1, 1]) b.block(M.gunmetal, sx - 2 * e, e, e, 0, yy, dz * hz, 0, k);
      for (const dx of [-1, 1]) b.block(M.gunmetal, e, e, sz - 2 * e, dx * hx, yy, 0, 0, k);
      // corner castings
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) b.add(rounded(0.1, 0.09, 0.1, 0.012), M.trim, transform(dx * (sx / 2 - 0.045), yy + e / 2, dz * (sz / 2 - 0.045)), k);
    }
    // door end (+X): two leaves, four locking bars with handles
    b.add(new THREE.BoxGeometry(0.008, sy - 2 * e, 0.012), M.gunmetal, transform(sx / 2 - 0.016, sy / 2, 0), k);
    for (const f of [-0.36, -0.14, 0.14, 0.36]) {
      const bz = f * (sz - 2 * e);
      b.add(new THREE.CylinderGeometry(0.012, 0.012, sy - 2 * e - 0.04, 6), M.steel, transform(sx / 2 - 0.004, sy / 2, bz), k);
      b.add(new THREE.BoxGeometry(0.02, 0.025, 0.12), M.steel, transform(sx / 2 + 0.002, sy * 0.45, bz + (f < 0 ? 0.05 : -0.05)), k);
    }
  });
}

/** A loose stack of containers around a point. */
export function crateStack(c: Ctx, rng: Rng, x: number, y: number, z: number, ry: number, count: number): void {
  const mats = [c.M.crate, c.M.crate, c.M.crateBlue, c.M.crateOrange];
  c.b.at(x, y, z, ry, () => {
    let px = 0;
    for (let i = 0; i < count; i++) {
      const sx = rng.pick([1.2, 1.6, 2.4]);
      const sy = rng.pick([1.0, 1.2, 1.3]);
      const sz = rng.pick([1.2, 1.2, 1.6]);
      crate(c, px + sx / 2, 0, rng.range(-0.12, 0.12), rng.range(-0.05, 0.05), sx, sy, sz, rng.pick(mats));
      if (rng.chance(0.45)) crate(c, px + sx / 2 + rng.range(-0.1, 0.1), sy, rng.range(-0.1, 0.1), rng.range(-0.2, 0.2), Math.min(sx, 1.2), 0.9, 1.1, rng.pick(mats));
      px += sx + 0.12;
    }
  });
}

/** A straight railing between two floor points. */
export function railing(c: Ctx, a: THREE.Vector3, bPt: THREE.Vector3, o: { height?: number; glass?: boolean } = {}): void {
  const { b, M } = c;
  const h = o.height ?? 1.05;
  const d = new THREE.Vector3().subVectors(bPt, a);
  const len = d.length();
  const n = Math.max(1, Math.round(len / 1.4));
  for (let i = 0; i <= n; i++) {
    const p = a.clone().addScaledVector(d, i / n);
    b.rod(M.steel, p, p.clone().add(V(0, h, 0)), 0.03, { segments: 8 });
  }
  const up = V(0, h, 0);
  b.rod(M.steel, a.clone().add(up), bPt.clone().add(up), 0.035, { segments: 8 });
  b.rod(M.steel, a.clone().add(V(0, h * 0.55, 0)), bPt.clone().add(V(0, h * 0.55, 0)), 0.02, { segments: 6 });
  b.rod(M.steel, a.clone().add(V(0, h * 0.1, 0)), bPt.clone().add(V(0, h * 0.1, 0)), 0.02, { segments: 6 });
  const mid = a.clone().add(bPt).multiplyScalar(0.5);
  const ry = Math.atan2(d.x, d.z);
  b.collider(new THREE.BoxGeometry(0.08, h + 0.3, len), transform(mid.x, mid.y + (h + 0.3) / 2, mid.z, ry));
}

/** A railing along an arc at radius r. */
export function arcRailing(c: Ctx, r: number, a0: number, a1: number, y: number): void {
  const n = Math.max(2, Math.round((Math.abs(a1 - a0) * r) / 1.4));
  for (let i = 0; i < n; i++) {
    const p = polar(r, a0 + ((a1 - a0) * i) / n, y);
    const q = polar(r, a0 + ((a1 - a0) * (i + 1)) / n, y);
    railing(c, p, q);
  }
}

/** A two-tier bunk along +X, its open side to +Z. */
export function bunk(c: Ctx, x: number, y: number, z: number, ry: number): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    for (const yy of [0.35, 1.35]) {
      b.block(M.trim, 2.05, 0.08, 0.9, 0, yy, 0, 0, { collide: false });
      b.block(M.fabric, 1.95, 0.14, 0.82, 0, yy + 0.08, 0, 0, { collide: false, uv: "keep" });
      b.block(M.fabricBlue, 1.2, 0.05, 0.84, 0.36, yy + 0.2, 0, 0, { collide: false, uv: "keep" });
      b.block(M.paintWhite, 0.45, 0.1, 0.6, -0.72, yy + 0.2, 0, 0, { collide: false, uv: "keep" });
    }
    // corner posts, a head board and a foot rail: an open frame, so the bunks read from the door
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) b.block(M.steel, 0.06, 2.1, 0.06, dx * 1.03, 0, dz * 0.43, 0, { collide: false, uv: "keep" });
      for (const yy of [0.35, 1.35]) b.block(dx < 0 ? M.consoleBody : M.steel, 0.04, dx < 0 ? 0.5 : 0.05, 0.8, dx * 1.03, yy + (dx < 0 ? 0.08 : 0.42), 0, 0, { collide: false, uv: "keep" });
    }
    // ladder to the upper bunk
    for (const dx of [0.62, 0.92]) b.block(M.steel, 0.035, 1.5, 0.035, dx, 0, 0.47, 0, { collide: false, uv: "keep" });
    for (const yy of [0.3, 0.6, 0.9, 1.2]) b.block(M.steel, 0.3, 0.03, 0.035, 0.77, yy, 0.47, 0, { collide: false, uv: "keep" });
    b.block(M.lightWarm, 0.5, 0.03, 0.06, -0.6, 1.2, -0.38, 0, { collide: false, uv: "keep" });
    b.block(M.lightWarm, 0.5, 0.03, 0.06, -0.6, 2.05, -0.38, 0, { collide: false, uv: "keep" });
    b.collider(new THREE.BoxGeometry(2.1, 2.1, 0.92), transform(0, 1.05, 0));
  });
}

/** A locker, front to +Z: a white composite door with a recessed grip and a status light. */
export function locker(c: Ctx, x: number, y: number, z: number, ry: number, w = 0.6): void {
  const { b, M } = c;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    b.block(M.gunmetal, w, 2.0, 0.5, 0, 0, 0, 0, { uv: "keep" });
    b.add(rounded(w - 0.04, 1.9, 0.04, 0.012), M.shell, transform(0, 1.0, 0.25), k);
    b.add(rounded(0.025, 0.42, 0.02, 0.008), M.gunmetal, transform(w * 0.33, 1.05, 0.272), k);
    b.add(new THREE.BoxGeometry(0.06, 0.006, 0.005), M.lightCyan, transform(-w * 0.3, 1.82, 0.272), k);
  });
}

/** A table with a single column foot. */
export function table(c: Ctx, x: number, y: number, z: number, ry: number, sx: number, sz: number, h = 0.75): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    b.add(rounded(sx, 0.05, sz, 0.024), M.shell, transform(0, h - 0.025, 0), { uv: "keep" });
    b.cyl(M.gunmetal, 0.06, 0.08, h - 0.05, 0, 0, 0, { segments: 24 });
    b.cyl(M.gunmetal, 0.3, 0.34, 0.03, 0, 0, 0, { collide: false, segments: 40 });
  });
}

export function stool(c: Ctx, x: number, y: number, z: number): void {
  const { b, M } = c;
  b.cyl(M.chrome, 0.04, 0.04, 0.42, x, y, z, { collide: false, segments: 20 });
  b.cyl(M.gunmetal, 0.19, 0.21, 0.025, x, y, z, { collide: false, segments: 32 });
  b.add(new THREE.CylinderGeometry(0.2, 0.18, 0.07, 32), M.cushion, transform(x, y + 0.455, z), { uv: "keep" });
}

/** An upright tank with bands and a gauge. */
export function tank(c: Ctx, x: number, y: number, z: number, r: number, h: number, mat?: THREE.Material, glowMat?: THREE.Material): void {
  const { b, M } = c;
  b.cyl(mat ?? M.steel, r, r, h - r * 0.6, x, y + 0.1, z, { segments: 24 });
  b.sphere(mat ?? M.steel, r, x, y + h - r * 0.5, z, { collide: false, scale: [1, 0.5, 1] });
  b.cyl(M.trim, r * 1.08, r * 1.08, 0.1, x, y, z, { collide: false, segments: 24 });
  for (const f of [0.3, 0.62]) b.cyl(M.trim, r * 1.03, r * 1.03, 0.07, x, y + h * f, z, { collide: false, segments: 24 });
  if (glowMat) b.cyl(glowMat, r * 1.035, r * 1.035, 0.05, x, y + h * 0.46, z, { collide: false, segments: 24 });
}

/** A flush ceiling light panel (also returns nothing: lights are placed by the deck). */
export function ceilingPanel(c: Ctx, x: number, y: number, z: number, ry: number, sx: number, sz: number, mat?: THREE.Material): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    b.block(M.trim, sx + 0.12, 0.06, sz + 0.12, 0, -0.06, 0, 0, { collide: false, uv: "keep" });
    b.block(mat ?? M.lightWarm, sx, 0.03, sz, 0, -0.085, 0, 0, { collide: false, uv: "keep" });
  });
}

/** A light ring under a ceiling. */
export function ceilingRing(c: Ctx, r: number, y: number, width = 0.22, mat?: THREE.Material, a0 = 0, a1 = Math.PI * 2): void {
  const { b, M } = c;
  b.add(arcSlab(r - width / 2 - 0.05, r + width / 2 + 0.05, a0, a1, y - 0.06, y), M.trim, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(r - width / 2, r + width / 2, a0, a1, y - 0.09, y - 0.055), mat ?? M.lightWarm, undefined, { collide: false, uv: "keep" });
}

/** A wall screen with a frame, facing +Z of its placement. */
export function wallScreen(c: Ctx, m: THREE.Matrix4, w: number, h: number, variant: number): void {
  const { b, M, kit } = c;
  b.add(rounded(w + 0.06, h + 0.06, 0.05, 0.02), M.gunmetal, m.clone().multiply(transform(0, 0, 0.025)), { collide: false, uv: "keep" });
  kit.screens.quad(b, w, h, m.clone().multiply(transform(0, 0, 0.0505)), variant);
}

/** A run of pipe through points, with flanges at the joints. */
export function pipe(c: Ctx, pts: THREE.Vector3[], r: number, mat?: THREE.Material): void {
  const { b, M } = c;
  for (let i = 0; i < pts.length - 1; i++) {
    b.rod(mat ?? M.steel, pts[i]!, pts[i + 1]!, r, { segments: 20 });
    if (i < pts.length - 2) b.sphere(mat ?? M.steel, r * 1.02, pts[i + 1]!.x, pts[i + 1]!.y, pts[i + 1]!.z, { collide: false, segments: 20 });
    // flanges at both ends of every run
    for (const e of [pts[i]!, pts[i + 1]!]) {
      const dir = new THREE.Vector3().subVectors(pts[i + 1]!, pts[i]!).normalize().multiplyScalar(0.04);
      b.rod(M.gunmetal, e.clone().sub(dir), e.clone().add(dir), r * 1.35, { segments: 20 });
    }
  }
}

/** A sick-bay bed: a white moulded bed on a pedestal, a scanner arch, a monitor on an arm. */
export function medBed(c: Ctx, x: number, y: number, z: number, ry: number, variant: number): void {
  const { b, M, kit } = c;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    b.add(rounded(0.5, 0.5, 1.3, 0.06), M.gunmetal, transform(0, 0.27, 0), { uv: "keep" });
    b.add(rounded(0.86, 0.12, 2.05, 0.05), M.shell, transform(0, 0.6, 0), { uv: "keep" });
    b.add(rounded(0.78, 0.07, 1.5, 0.035), M.cushion, transform(0, 0.69, 0.22), k);
    b.add(rounded(0.55, 0.1, 0.36, 0.045), M.cushion, transform(0, 0.71, -0.75), k);
    // scanner arch over the bed
    b.add(new THREE.TorusGeometry(0.6, 0.05, 12, 40, Math.PI), M.shell, transform(0, 0.66, 0.1, 0, 0, 0), k);
    b.add(new THREE.TorusGeometry(0.555, 0.008, 6, 40, Math.PI), M.lightCyan, transform(0, 0.66, 0.1, 0, 0, 0), k);
    b.rod(M.gunmetal, V(-0.55, 0, -1.0), V(-0.55, 1.45, -1.0), 0.025, { segments: 12 });
    const m = transform(-0.5, 1.55, -0.95, 0.35);
    b.add(rounded(0.62, 0.42, 0.03, 0.012), M.gunmetal, m, k);
    kit.screens.quad(b, 0.58, 0.38, m.clone().multiply(transform(0, 0, 0.016)), variant);
  });
}

/** A floor line (paint), lying just above the deck. */
export function floorStripe(c: Ctx, a: THREE.Vector3, bPt: THREE.Vector3, width: number, mat?: THREE.Material): void {
  const { b, M } = c;
  const d = new THREE.Vector3().subVectors(bPt, a);
  const mid = a.clone().add(bPt).multiplyScalar(0.5);
  b.box(mat ?? M.paintYellow, width, 0.012, d.length(), mid.x, mid.y + 0.008, mid.z, Math.atan2(d.x, d.z), { collide: false });
}

/** A floor ring (paint). */
export function floorRing(c: Ctx, r: number, y: number, width: number, mat?: THREE.Material, a0 = 0, a1 = Math.PI * 2): void {
  c.b.add(arcSlab(r - width / 2, r + width / 2, a0, a1, y + 0.002, y + 0.014), mat ?? c.M.paintYellow, undefined, { collide: false });
}
