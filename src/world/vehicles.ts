import * as THREE from "three";
import { DEG, TAU, polar, transform } from "../engine/builder";
import { panels } from "../engine/textures";
import type { Ctx } from "./props";

let jetHull: THREE.MeshStandardMaterial | null = null;
let jetGlass: THREE.MeshPhysicalMaterial | null = null;

function jetMaterials() {
  if (!jetHull) {
    const p = panels({ cols: 6, rows: 3, base: "#b9bfc6", vary: 0.1, seamWidth: 3, seam: "rgba(20,24,30,0.7)", rivets: true, grain: 7, wear: 0.1, roughBase: 0.42, seed: 91 });
    for (const t of [p.map, p.bumpMap, p.roughnessMap]) t.repeat.set(6, 2);
    jetHull = new THREE.MeshStandardMaterial({ name: "jetHull", ...p, bumpScale: 1.6, roughness: 1, metalness: 0.75 });
    jetGlass = new THREE.MeshPhysicalMaterial({ name: "jetGlass", color: "#bfe2f2", roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.28, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false });
  }
  return { hull: jetHull, glass: jetGlass! };
}

export interface SpaceJetOptions {
  /** Landing struts down and the ground lock's ramp out. */
  landed?: boolean;
  name?: string;
}

/**
 * A Space-Jet: the Terran disc-shaped scout, with its transparent control dome, the ring of
 * engine nozzles around the rim and telescopic landing struts. Built at the builder's origin,
 * standing on the ground, its ramp toward +Z. `d` is the diameter (30 m for the standard
 * type, 14 m for the boat a Korvette carries).
 */
export function spaceJet(c: Ctx, d: number, o: SpaceJetOptions = {}): void {
  const { b, M, kit } = c;
  const { hull, glass } = jetMaterials();
  const R = d / 2;
  const landed = o.landed !== false;
  const leg = landed ? d * 0.15 : 0;
  const h = d * 0.2;
  const y0 = leg;

  // body: a lens, flat underneath, with a rim that carries the engines
  const prof: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(R * 0.3, 0),
    new THREE.Vector2(R * 0.62, h * 0.12),
    new THREE.Vector2(R * 0.9, h * 0.34),
    new THREE.Vector2(R * 0.97, h * 0.4),
    new THREE.Vector2(R, h * 0.47),
    new THREE.Vector2(R, h * 0.55),
    new THREE.Vector2(R * 0.97, h * 0.62),
    new THREE.Vector2(R * 0.88, h * 0.68),
    new THREE.Vector2(R * 0.6, h * 0.86),
    new THREE.Vector2(R * 0.34, h),
    new THREE.Vector2(R * 0.3, h * 1.02),
    new THREE.Vector2(0.001, h * 1.02),
  ];
  b.add(new THREE.LatheGeometry(prof, 64), hull, transform(0, y0, 0), { uv: "keep" });
  // dark band around the rim and the nozzles in it
  b.cyl(M.trim, R * 1.004, R * 1.004, h * 0.06, 0, y0 + h * 0.48, 0, { collide: false, segments: 64, open: true });
  const nozzles = d > 20 ? 18 : 12;
  for (let i = 0; i < nozzles; i++) {
    const a = (i + 0.5) * (TAU / nozzles);
    const p = polar(R * 0.985, a, y0 + h * 0.51);
    const q = polar(R * 1.035, a, y0 + h * 0.51);
    b.rod(M.trim, p, q, d * 0.017, { segments: 12, r2: d * 0.021 });
    b.rod(M.lightAmber, polar(R * 1.03, a, y0 + h * 0.51), polar(R * 1.037, a, y0 + h * 0.51), d * 0.013, { segments: 10 });
  }
  // upper deck ring with ports, then the dome
  b.cyl(hull, R * 0.3, R * 0.33, h * 0.16, 0, y0 + h * 1.0, 0, { segments: 40 });
  b.cyl(M.glassDark, R * 0.305, R * 0.32, h * 0.07, 0, y0 + h * 1.05, 0, { collide: false, segments: 40, open: true });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R * 0.285, 40, 16, 0, TAU, 0, Math.PI / 2), glass);
  dome.scale.set(1, 0.8, 1);
  dome.position.set(0, y0 + h * 1.16, 0);
  dome.renderOrder = 5;
  b.extra(dome);
  b.collider(new THREE.SphereGeometry(R * 0.285, 12, 6, 0, TAU, 0, Math.PI / 2), transform(0, y0 + h * 1.16, 0));
  // inside the dome: seats and the pilot's console, enough to read as a cockpit
  const cy = y0 + h * 1.16;
  b.cyl(M.deck, R * 0.28, R * 0.28, 0.04, 0, cy - 0.02, 0, { collide: false, segments: 32 });
  for (const a of [0, 120 * DEG, 240 * DEG]) {
    const p = polar(R * 0.12, a, cy);
    b.block(M.seat, R * 0.06, R * 0.11, R * 0.06, p.x, cy, p.z, a, { collide: false, uv: "keep" });
    const q = polar(R * 0.2, a, cy);
    b.block(M.consoleBody, R * 0.13, R * 0.07, R * 0.05, q.x, cy, q.z, a, { collide: false, uv: "keep" });
    kit.screens.quad(b, R * 0.11, R * 0.045, transform(q.x, cy + R * 0.075, q.z, a + Math.PI, -0.5), Math.round(a * 3));
  }
  // top light and antenna
  b.rod(M.steel, new THREE.Vector3(0, cy + R * 0.22, 0), new THREE.Vector3(0, cy + R * 0.3, 0), R * 0.006);
  // underside: ground lock housing
  b.cyl(M.trim, R * 0.2, R * 0.17, h * 0.1, 0, y0 - h * 0.1, 0, { segments: 28 });
  b.cyl(M.lightCyan, R * 0.12, R * 0.12, 0.03, 0, y0 - h * 0.1 - 0.03, 0, { collide: false, segments: 28 });
  if (landed) {
    // four telescopic struts with pads
    for (let i = 0; i < 4; i++) {
      const a = 45 * DEG + i * 90 * DEG;
      const top = polar(R * 0.5, a, y0 + h * 0.1);
      const mid = polar(R * 0.6, a, y0 * 0.45);
      const foot = polar(R * 0.64, a, 0.12);
      b.rod(M.strut, top, mid, d * 0.014, { segments: 12, collide: true });
      b.rod(M.chrome, mid, foot, d * 0.009, { segments: 12, collide: true });
      b.cyl(M.strut, d * 0.035, d * 0.042, 0.12, foot.x, 0, foot.z, { segments: 16 });
      b.sphere(M.trim, d * 0.03, top.x, top.y, top.z, { collide: false, segments: 12, scale: [1, 0.6, 1] });
      b.rod(M.steel, polar(R * 0.36, a, y0 + h * 0.03), mid, d * 0.005, { segments: 8 });
    }
    // boarding ramp from the ground lock
    const rl = leg / Math.sin(22 * DEG);
    const rw = R * 0.16;
    b.add(new THREE.BoxGeometry(rw, 0.06, rl), M.deck, transform(0, leg / 2 - 0.03, R * 0.17 + (rl * Math.cos(22 * DEG)) / 2, 0, 22 * DEG), { uv: "world" });
    for (const s of [-1, 1]) {
      b.add(new THREE.BoxGeometry(0.03, 0.03, rl), M.lightWarm, transform((s * rw) / 2, leg / 2 + 0.02, R * 0.17 + (rl * Math.cos(22 * DEG)) / 2, 0, 22 * DEG), { collide: false, uv: "keep" });
    }
  }
  if (o.name) {
    for (const a of [0, Math.PI]) {
      const p = polar(R * 0.76, a + 0.5, y0 + h * 0.79);
      const slope = Math.atan2(h * 0.18, R * 0.28);
      kit.signs.plate(b, o.name, "", transform(p.x, p.y, p.z, a + 0.5, -Math.PI / 2 + slope), d * 0.12, "deck");
    }
  }
}

/**
 * A Shift: the tracked, flight-capable all-terrain vehicle the 60 m ships carry. About 7 m
 * long, facing +Z.
 */
export function shift(c: Ctx): void {
  const { b, M, kit } = c;
  // tracks
  for (const s of [-1, 1]) {
    b.block(M.rubber, 0.7, 0.75, 6.2, s * 1.55, 0.05, 0);
    for (let i = 0; i < 6; i++) b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.74, 14), M.trim, transform(s * 1.55, 0.42, -2.6 + i * 1.04, 0, 0, Math.PI / 2), { collide: false, uv: "keep" });
    b.block(M.hullDark, 0.8, 0.12, 6.4, s * 1.55, 0.82, 0, 0, { collide: false });
  }
  // hull with a sloped bow
  b.block(M.hullDark, 2.5, 1.0, 6.0, 0, 0.5, 0);
  b.add(new THREE.BoxGeometry(2.5, 0.08, 1.9), M.hullDark, transform(0, 1.22, 3.05, 0, 0.5), { collide: false });
  b.block(M.hullDark, 2.3, 0.75, 3.4, 0, 1.5, -0.6);
  // cabin glazing
  b.add(new THREE.BoxGeometry(2.1, 0.5, 0.06), M.glassDark, transform(0, 1.95, 1.14, 0, -0.25), { collide: false, uv: "keep" });
  for (const s of [-1, 1]) b.block(M.glassDark, 0.04, 0.34, 2.2, s * 1.16, 1.78, -0.5, 0, { collide: false, uv: "keep" });
  // turret and gun
  b.cyl(M.hullDark, 0.75, 0.85, 0.45, 0, 2.25, -0.9, { segments: 20 });
  b.rod(M.trim, new THREE.Vector3(0, 2.5, -0.5), new THREE.Vector3(0, 2.62, 2.4), 0.09, { segments: 12 });
  b.rod(M.copper, new THREE.Vector3(0, 2.61, 2.2), new THREE.Vector3(0, 2.63, 2.55), 0.13, { segments: 12 });
  // flight pods at the corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.cyl(M.steel, 0.3, 0.36, 0.5, sx * 1.0, 1.05, sz * 2.9, { collide: false, segments: 14 });
      b.cyl(M.lightCyan, 0.24, 0.24, 0.03, sx * 1.0, 1.03, sz * 2.9, { collide: false, segments: 14 });
    }
  }
  // lamps and a number
  for (const s of [-1, 1]) b.block(M.lightWarm, 0.3, 0.14, 0.04, s * 0.8, 1.0, 3.02, 0, { collide: false, uv: "keep" });
  for (const s of [-1, 1]) b.block(M.lightRed, 0.3, 0.1, 0.04, s * 0.8, 1.2, -3.02, 0, { collide: false, uv: "keep" });
  kit.signs.plate(b, "SHIFT 2", "", transform(1.27, 1.2, 0.4, Math.PI / 2), 1.3, "deck");
  kit.signs.plate(b, "SHIFT 2", "", transform(-1.27, 1.2, 0.4, -Math.PI / 2), 1.3, "deck");
}
