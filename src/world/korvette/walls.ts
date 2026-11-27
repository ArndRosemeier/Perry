import * as THREE from "three";
import { DEG, TAU, arcSlab, cylinderUv, polar, transform } from "../../engine/builder";
import type { Ctx } from "../props";

export interface ArcDoor {
  /** Angle of the door's middle, radians. */
  a: number;
  /** Clear width in meters. */
  w: number;
  h?: number;
  /** Sign over the door: on the inner face, the outer face, or both. */
  label?: string;
  sub?: string;
  signs?: "in" | "out" | "both";
  style?: "door" | "deck" | "warn";
}

const WALL_UV = 2.4;

function arcPiece(c: Ctx, mat: THREE.Material, rIn: number, rOut: number, a0: number, a1: number, y0: number, y1: number, skirt = false): void {
  if (a1 - a0 < 1e-4 || y1 - y0 < 1e-4) return;
  const g = arcSlab(rIn, rOut, a0, a1, y0, y1);
  cylinderUv(g, WALL_UV);
  c.b.add(g, mat, undefined, { uv: "keep" });
  if (skirt) {
    c.b.add(arcSlab(rIn - 0.03, rIn, a0, a1, y0, y0 + 0.14), c.M.trim, undefined, { collide: false, uv: "keep" });
    c.b.add(arcSlab(rOut, rOut + 0.03, a0, a1, y0, y0 + 0.14), c.M.trim, undefined, { collide: false, uv: "keep" });
  }
}

/**
 * A curved wall on radius r (its middle), `t` thick, from angle a0 to a1, with door openings.
 * Each door gets jambs, a lintel, a light over it and its signs.
 */
export function arcWall(c: Ctx, mat: THREE.Material, r: number, t: number, a0: number, a1: number, y: number, h: number, doors: ArcDoor[] = []): void {
  const { b, kit } = c;
  const rIn = r - t / 2;
  const rOut = r + t / 2;
  const full = Math.abs(a1 - a0 - TAU) < 1e-6;
  // doors as angle intervals, in order from a0
  const norm = (a: number) => {
    let d = (a - a0) % TAU;
    if (d < 0) d += TAU;
    return a0 + d;
  };
  const list = doors.map((d) => ({ d, a: norm(d.a), half: Math.asin(Math.min(1, d.w / 2 / r)) })).sort((p, q) => p.a - q.a);
  let cursor = a0;
  let end = a1;
  if (full && list.length) {
    // start the wall after the first door so no piece wraps
    const first = list[0]!;
    cursor = first.a + first.half;
    end = first.a - first.half + TAU;
    list.push(list.shift()!);
    list[list.length - 1] = { ...first, a: first.a + TAU };
  }
  for (const e of list) {
    const dh = e.d.h ?? 2.25;
    arcPiece(c, mat, rIn, rOut, cursor, e.a - e.half, y, y + h, true);
    arcPiece(c, mat, rIn, rOut, e.a - e.half, e.a + e.half, y + dh, y + h);
    cursor = e.a + e.half;
    doorFrame(c, r, t, e.a, e.half, y, dh);
    const sy = Math.min(y + dh + 0.34, y + h - 0.22);
    if (e.d.label && h - dh > 0.5) {
      const where = e.d.signs ?? "both";
      if (where !== "out") {
        // a flat plate on a concave wall: stand it off by the wall's curve, or its ends sink in
        const pw = Math.min(1.5, e.d.w * 0.85);
        const p = polar(rIn - 0.03 - (pw * pw) / (8 * rIn), e.a, sy);
        kit.signs.plate(b, e.d.label, e.d.sub ?? "", transform(p.x, p.y, p.z, e.a + Math.PI), Math.min(1.5, e.d.w * 0.85), e.d.style ?? "door");
      }
      if (where !== "in") {
        const p = polar(rOut + 0.03, e.a, sy);
        kit.signs.plate(b, e.d.label, e.d.sub ?? "", transform(p.x, p.y, p.z, e.a), Math.min(1.5, e.d.w * 0.85), e.d.style ?? "door");
      }
    }
  }
  arcPiece(c, mat, rIn, rOut, cursor, end, y, y + h, true);
}

function doorFrame(c: Ctx, r: number, t: number, a: number, half: number, y: number, dh: number): void {
  const { b, M } = c;
  const d = t + 0.1;
  for (const s of [-1, 1]) {
    const p = polar(r, a + s * half, y);
    b.block(M.trim, 0.12, dh, d, p.x, y, p.z, a + s * half, { collide: false });
  }
  const g = arcSlab(r - d / 2, r + d / 2, a - half, a + half, y + dh - 0.02, y + dh + 0.1, 6);
  b.add(g, M.trim, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(r - d / 2 - 0.012, r + d / 2 + 0.012, a - half * 0.8, a + half * 0.8, y + dh + 0.02, y + dh + 0.06, 6), M.lightCyan, undefined, { collide: false, uv: "keep" });
  // threshold
  b.add(arcSlab(r - d / 2, r + d / 2, a - half, a + half, y + 0.001, y + 0.015, 6), M.steel, undefined, { collide: false, uv: "keep" });
}

export interface RadialDoor {
  /** Distance of the door's middle from the axis. */
  r: number;
  w: number;
  h?: number;
  label?: string;
  sub?: string;
}

/** A straight wall along a radius at angle `a`, from r0 to r1, with door openings. */
export function radialWall(c: Ctx, mat: THREE.Material, a: number, r0: number, r1: number, y: number, h: number, t = 0.25, doors: RadialDoor[] = []): void {
  const { b, M, kit } = c;
  b.at(0, 0, 0, a, () => {
    let cursor = r0;
    const piece = (z0: number, z1: number, y0: number, y1: number) => {
      if (z1 - z0 < 1e-3 || y1 - y0 < 1e-3) return;
      b.box(mat, t, y1 - y0, z1 - z0, 0, (y0 + y1) / 2, (z0 + z1) / 2, 0, { uvScale: WALL_UV });
    };
    for (const d of [...doors].sort((p, q) => p.r - q.r)) {
      const dh = d.h ?? 2.25;
      piece(cursor, d.r - d.w / 2, y, y + h);
      piece(d.r - d.w / 2, d.r + d.w / 2, y + dh, y + h);
      cursor = d.r + d.w / 2;
      for (const s of [-1, 1]) b.block(M.trim, t + 0.1, dh, 0.12, 0, y, d.r + (s * d.w) / 2, 0, { collide: false });
      b.block(M.trim, t + 0.1, 0.12, d.w, 0, y + dh - 0.02, d.r, 0, { collide: false });
      b.block(M.lightCyan, t + 0.124, 0.04, d.w * 0.8, 0, y + dh + 0.02, d.r, 0, { collide: false, uv: "keep" });
      if (d.label) {
        for (const s of [-1, 1]) {
          kit.signs.plate(b, d.label, d.sub ?? "", transform(s * (t / 2 + 0.03), y + dh + 0.34, d.r, (s * Math.PI) / 2), Math.min(1.5, d.w * 0.85));
        }
      }
    }
    piece(cursor, r1, y, y + h);
    for (const s of [-1, 1]) b.block(M.trim, 0.03, 0.14, r1 - r0, s * (t / 2 + 0.015), y, (r0 + r1) / 2, 0, { collide: false, uv: "keep" });
  });
}

export { DEG };
