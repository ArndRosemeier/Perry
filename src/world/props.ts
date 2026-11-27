import * as THREE from "three";
import { type Builder, DEG, arcSlab, polar, transform } from "../engine/builder";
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

/** A desk console with a sloped screen panel; its operator sits at +Z. */
export function console_(c: Ctx, x: number, y: number, z: number, ry: number, o: { w?: number; variant?: number; tall?: boolean } = {}): void {
  const { b, M, kit } = c;
  const w = o.w ?? 1.5;
  const v = o.variant ?? 0;
  b.at(x, y, z, ry, () => {
    b.block(M.consoleBody, w, 0.72, 0.62, 0, 0, -0.06);
    b.block(M.trim, w + 0.04, 0.08, 0.7, 0, 0, -0.06, 0, { collide: false });
    // keyboard shelf, sloping toward the operator
    b.add(new THREE.BoxGeometry(w, 0.06, 0.5), M.consoleTop, transform(0, 0.78, 0.2, 0, 0.2), { collide: false });
    // screen housing
    const hh = o.tall ? 0.8 : 0.5;
    b.add(new THREE.BoxGeometry(w, hh, 0.14), M.consoleBody, transform(0, 0.78 + hh / 2, -0.26, 0, -0.26));
    const n = w > 1.2 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const sw = (w - 0.12) / n - 0.06;
      const sx = -w / 2 + 0.09 + sw / 2 + i * (sw + 0.06);
      kit.screens.quad(b, sw, hh - 0.12, transform(sx, 0.78 + hh / 2 + 0.018, -0.185, 0, -0.26), v * 3 + i);
    }
    // rows of keys and tell-tales
    const cols = Math.round(w / 0.16);
    for (let i = 0; i < cols; i++) {
      const kx = -w / 2 + 0.1 + (i * (w - 0.2)) / Math.max(1, cols - 1);
      const lit = (i * 7 + v * 3) % 5;
      const mat = lit === 0 ? M.lightAmber : lit === 1 ? M.lightCyan : lit === 2 ? M.lightGreen : M.rubber;
      b.add(new THREE.BoxGeometry(0.07, 0.025, 0.05), mat, transform(kx, 0.825, 0.12, 0, 0.2), { collide: false, uv: "keep" });
      b.add(new THREE.BoxGeometry(0.07, 0.025, 0.05), (i + v) % 4 === 0 ? M.lightRed : M.rubber, transform(kx, 0.805, 0.24, 0, 0.2), { collide: false, uv: "keep" });
    }
  });
}

/** A swivel seat facing +Z. */
export function seat(c: Ctx, x: number, y: number, z: number, ry: number, o: { command?: boolean } = {}): void {
  const { b, M } = c;
  const s = o.command ? 1.15 : 1;
  b.at(x, y, z, ry, () => {
    b.cyl(M.steel, 0.3 * s, 0.34 * s, 0.05, 0, 0, 0, { collide: false, segments: 16 });
    b.cyl(M.steel, 0.06, 0.06, 0.4, 0, 0.05, 0, { collide: false, segments: 8 });
    b.block(M.seat, 0.52 * s, 0.12, 0.52 * s, 0, 0.42, 0, 0, { collide: false, uv: "keep" });
    b.add(new THREE.BoxGeometry(0.5 * s, 0.75 * s, 0.1), M.seat, transform(0, 0.42 + 0.44 * s, -0.27 * s, 0, -0.14), { collide: false, uv: "keep" });
    b.block(M.trim, 0.07, 0.05, 0.4, -0.3 * s, 0.66, 0, 0, { collide: false, uv: "keep" });
    b.block(M.trim, 0.07, 0.05, 0.4, 0.3 * s, 0.66, 0, 0, { collide: false, uv: "keep" });
    if (o.command) b.block(M.seat, 0.34, 0.22, 0.1, 0, 1.5, -0.42, 0, { collide: false, uv: "keep" });
    b.collider(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 8), transform(0, 0.45, 0));
  });
}

/** A cargo container. */
export function crate(c: Ctx, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, mat?: THREE.Material): void {
  const { b, M } = c;
  const m = mat ?? M.crate;
  b.at(x, y, z, ry, () => {
    b.block(m, sx, sy, sz, 0, 0, 0);
    const e = 0.07;
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        b.block(M.trim, e, sy + 0.02, e, (dx * (sx - e + 0.02)) / 2, 0, (dz * (sz - e + 0.02)) / 2, 0, { collide: false });
      }
    }
    for (const yy of [0, sy - e]) {
      b.block(M.trim, sx + 0.03, e, e, 0, yy, (sz - e + 0.02) / 2, 0, { collide: false });
      b.block(M.trim, sx + 0.03, e, e, 0, yy, -(sz - e + 0.02) / 2, 0, { collide: false });
      b.block(M.trim, e, e, sz + 0.03, (sx - e + 0.02) / 2, yy, 0, 0, { collide: false });
      b.block(M.trim, e, e, sz + 0.03, -(sx - e + 0.02) / 2, yy, 0, 0, { collide: false });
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

/** A locker, front to +Z. */
export function locker(c: Ctx, x: number, y: number, z: number, ry: number, w = 0.6): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    b.block(M.consoleBody, w, 2.0, 0.5, 0, 0, 0);
    b.block(M.trim, 0.03, 1.9, 0.02, 0, 0.05, 0.255, 0, { collide: false, uv: "keep" });
    b.block(M.steel, 0.04, 0.16, 0.03, w * 0.18, 1.0, 0.26, 0, { collide: false, uv: "keep" });
    b.block(M.lightGreen, 0.05, 0.02, 0.02, -w * 0.3, 1.82, 0.255, 0, { collide: false, uv: "keep" });
  });
}

/** A table with a single column foot. */
export function table(c: Ctx, x: number, y: number, z: number, ry: number, sx: number, sz: number, h = 0.75): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    b.block(M.tableTop, sx, 0.05, sz, 0, h - 0.05, 0);
    b.block(M.trim, sx + 0.02, 0.03, sz + 0.02, 0, h - 0.08, 0, 0, { collide: false, uv: "keep" });
    b.cyl(M.steel, 0.07, 0.07, h - 0.08, 0, 0, 0, { segments: 10 });
    b.cyl(M.steel, 0.32, 0.36, 0.04, 0, 0, 0, { collide: false, segments: 14 });
  });
}

export function stool(c: Ctx, x: number, y: number, z: number): void {
  const { b, M } = c;
  b.cyl(M.steel, 0.05, 0.05, 0.42, x, y, z, { collide: false, segments: 8 });
  b.cyl(M.steel, 0.2, 0.22, 0.03, x, y, z, { collide: false, segments: 12 });
  b.cyl(M.seat, 0.21, 0.19, 0.08, x, y + 0.42, z, { segments: 14 });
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
  b.add(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.06), M.trim, m.clone().multiply(transform(0, 0, 0.03)), { collide: false, uv: "keep" });
  kit.screens.quad(b, w, h, m.clone().multiply(transform(0, 0, 0.065)), variant);
}

/** A run of pipe through points, with flanges at the joints. */
export function pipe(c: Ctx, pts: THREE.Vector3[], r: number, mat?: THREE.Material): void {
  const { b, M } = c;
  for (let i = 0; i < pts.length - 1; i++) {
    b.rod(mat ?? M.steel, pts[i]!, pts[i + 1]!, r, { segments: 12 });
    b.sphere(mat ?? M.steel, r * 1.02, pts[i + 1]!.x, pts[i + 1]!.y, pts[i + 1]!.z, { collide: false, segments: 10 });
  }
}

/** A sick-bay bed with a monitor arm. */
export function medBed(c: Ctx, x: number, y: number, z: number, ry: number, variant: number): void {
  const { b, M, kit } = c;
  b.at(x, y, z, ry, () => {
    b.block(M.consoleBody, 0.7, 0.55, 1.9, 0, 0, 0);
    b.block(M.paintWhite, 0.86, 0.12, 2.05, 0, 0.55, 0, 0, { uv: "keep" });
    b.block(M.fabric, 0.8, 0.06, 1.4, 0, 0.67, 0.28, 0, { collide: false, uv: "keep" });
    b.block(M.paintWhite, 0.55, 0.1, 0.4, 0, 0.67, -0.75, 0, { collide: false, uv: "keep" });
    // scanner arch over the bed
    b.add(arcSlab(0.55, 0.62, -90 * DEG, 90 * DEG, -0.15, 0.15, 14), M.wall, transform(0, 0.72, 0.1, 0, 0, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), { collide: false, uv: "keep" });
    b.block(M.lightCyan, 0.5, 0.02, 0.26, 0, 1.26, 0.1, 0, { collide: false, uv: "keep" });
    b.rod(M.steel, V(-0.5, 0, -1.0), V(-0.5, 1.5, -1.0), 0.03);
    kit.screens.quad(b, 0.6, 0.4, transform(-0.5, 1.55, -0.97, 0.35), variant);
    b.block(M.trim, 0.66, 0.46, 0.04, -0.5, 1.32, -1.0, 0.35, { collide: false, uv: "keep" });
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
