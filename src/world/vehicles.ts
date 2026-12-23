import * as THREE from "three";
import { DEG, TAU, arcSlab, polar, transform } from "../engine/builder";
import { panels } from "../engine/textures";
import { type Ctx, console_, profileSlab, rounded, seat } from "./props";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const K = { collide: false, uv: "keep" } as const;

interface VehicleMaterials {
  hull: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  nozzle: THREE.MeshStandardMaterial;
  shift: THREE.MeshStandardMaterial;
  shiftDark: THREE.MeshStandardMaterial;
}

let vm: VehicleMaterials | null = null;

function mats(): VehicleMaterials {
  if (!vm) {
    const p = panels({ cols: 4, rows: 2, base: "#c4c9cf", vary: 0.05, seamWidth: 3, seam: "rgba(30,36,44,0.55)", rivets: true, grain: 6, wear: 0.06, roughBase: 0.36, seed: 91 });
    const r = panels({ cols: 8, rows: 1, base: "#80878f", vary: 0.06, seamWidth: 3, seam: "rgba(8,10,12,0.7)", grain: 8, wear: 0.1, roughBase: 0.4, seed: 92 });
    const s = panels({ cols: 2, rows: 2, base: "#68767f", vary: 0.05, seamWidth: 3, seam: "rgba(18,22,26,0.6)", rivets: true, grain: 9, wear: 0.14, roughBase: 0.5, seed: 93 });
    const sd = panels({ cols: 2, rows: 2, base: "#363d44", vary: 0.05, seamWidth: 3, seam: "rgba(8,10,12,0.6)", grain: 9, wear: 0.14, roughBase: 0.5, seed: 94 });
    const shift = new THREE.MeshStandardMaterial({ name: "shiftPaint", ...s, bumpScale: 1.4, roughness: 1, metalness: 0.45 });
    shift.userData.uvScale = 2.2;
    const shiftDark = new THREE.MeshStandardMaterial({ name: "shiftDark", ...sd, bumpScale: 1.4, roughness: 1, metalness: 0.6 });
    shiftDark.userData.uvScale = 2.2;
    vm = {
      hull: new THREE.MeshStandardMaterial({ name: "jetHull", ...p, bumpScale: 1.4, roughness: 1, metalness: 0.72 }),
      rim: new THREE.MeshStandardMaterial({ name: "jetRim", ...r, bumpScale: 1.4, roughness: 1, metalness: 0.8 }),
      glass: new THREE.MeshPhysicalMaterial({ name: "jetGlass", color: "#bfe2f2", roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.26, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false }),
      nozzle: new THREE.MeshStandardMaterial({ name: "jetNozzle", color: "#120c08", emissive: "#ff8a3a", emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.4 }),
      shift,
      shiftDark,
    };
    vm.nozzle.userData.castShadow = false;
    // a low sun mirrored in a whole flank would wash out the ship
    for (const m of [vm.hull, vm.rim])
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular = 0.55 * (1.0 - exp(-reflectedLight.directSpecular / 0.55));");
      };
  }
  return vm;
}

/** A lathe whose texture coordinates repeat nu times round and nv times along the profile. */
function lathe(pts: THREE.Vector2[], segs: number, nu: number, nv: number, phi0 = 0, phi = TAU): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(pts, segs, phi0, phi);
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nu, uv.getY(i) * nv);
  return g;
}

/** Points along a polyline, evenly spaced, so a lathe's panels come out the same size. */
function even(ctrl: [number, number][], n: number): THREE.Vector2[] {
  const path = new THREE.Path();
  path.moveTo(ctrl[0]![0], ctrl[0]![1]);
  for (let i = 1; i < ctrl.length; i++) path.lineTo(ctrl[i]![0], ctrl[i]![1]);
  return path.getSpacedPoints(n);
}

/** Smooth points through control points (centripetal spline), evenly spaced. */
function smooth(ctrl: [number, number][], n: number): THREE.Vector2[] {
  const c = new THREE.SplineCurve(ctrl.map(([x, y]) => new THREE.Vector2(x, y)));
  return c.getSpacedPoints(n);
}

/** Height on a profile ([r, y] pairs, r falling or rising) at radius r. */
function heightAt(prof: [number, number][], r: number): number {
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i]!;
    const [r1, y1] = prof[i + 1]!;
    if ((r - r0) * (r - r1) <= 0 && r0 !== r1) return y0 + ((y1 - y0) * (r - r0)) / (r1 - r0);
  }
  return prof[prof.length - 1]![1];
}

/** The lower hull's profile of a Space-Jet of diameter d: [radius, height above the hull's bottom]. */
function lowerProfile(d: number): [number, number][] {
  const R = d / 2;
  const h = d * 0.2;
  return [
    [0.001, 0],
    [R * 0.3, 0],
    [R * 0.62, h * 0.12],
    [R * 0.84, h * 0.27],
    [R * 0.93, h * 0.36],
    [R * 0.97, h * 0.4],
  ];
}

/** Height of a Space-Jet's landing legs: how far its hull's bottom stands over the ground when landed. */
export function jetLeg(d: number): number {
  return d * 0.15;
}

/** Where a Space-Jet's boarding ramp hinges (landed frame) and how steep it stands when open. */
export function jetRampHinge(d: number): { y: number; z: number; slope: number } {
  return { y: jetLeg(d) - d * 0.2 * 0.1, z: (d / 2) * 0.12, slope: 22 * DEG };
}

/** A Space-Jet's four landing legs, extended, in the landed frame (feet on the ground at y = 0). */
export function jetGear(c: Ctx, d: number): void {
  const { b, M } = c;
  const J = mats();
  const R = d / 2;
  const leg = jetLeg(d);
  const y0 = leg;
  const lower = lowerProfile(d);
  for (let i = 0; i < 4; i++) {
    const a = 45 * DEG + i * 90 * DEG;
    const rTop = R * 0.5;
    const yTop = y0 + heightAt(lower, rTop);
    b.at(0, 0, 0, a, () => {
      // gear bay door, folded down beside the strut
      b.add(rounded(d * 0.05, d * 0.004, d * 0.09, d * 0.0015), M.gunmetal, transform(0, yTop - d * 0.001, rTop + d * 0.01, 0, -0.12), K);
      const top = V(0, yTop - d * 0.008, rTop);
      const knee = V(0, leg * 0.48, R * 0.6);
      const foot = V(0, d * 0.012 + 0.08, R * 0.64);
      // upper housing, piston, a torque link, the ankle and the pad
      b.rod(M.strut, top, knee, d * 0.016, { segments: 16, collide: true });
      b.sphere(J.rim, d * 0.019, top.x, top.y, top.z, { collide: false, segments: 14 });
      b.cyl(J.rim, d * 0.019, d * 0.019, d * 0.012, knee.x, knee.y - d * 0.006, knee.z, { collide: false, segments: 16 });
      b.rod(M.chrome, knee, foot, d * 0.0095, { segments: 14, collide: true });
      const linkA = new THREE.Vector3().lerpVectors(top, knee, 0.72).add(V(0, 0, d * 0.022));
      const linkB = new THREE.Vector3().lerpVectors(knee, foot, 0.45).add(V(0, 0, d * 0.022));
      const linkM = new THREE.Vector3().lerpVectors(linkA, linkB, 0.5).add(V(0, 0, d * 0.02));
      b.rod(M.gunmetal, linkA, linkM, d * 0.003, { segments: 6 });
      b.rod(M.gunmetal, linkM, linkB, d * 0.003, { segments: 6 });
      b.sphere(M.gunmetal, d * 0.012, foot.x, foot.y, foot.z, { collide: false, segments: 12 });
      b.cyl(M.strut, d * 0.036, d * 0.044, d * 0.01, foot.x, 0.06, foot.z, { segments: 24 });
      b.cyl(J.rim, d * 0.03, d * 0.036, 0.06, foot.x, 0, foot.z, { collide: false, segments: 24 });
      // drag brace from the hull to the knee, and a hydraulic line down the strut
      b.rod(M.strut, V(0, y0 + heightAt(lower, R * 0.36) - d * 0.004, R * 0.36), new THREE.Vector3().lerpVectors(top, knee, 0.8), d * 0.007, { segments: 10 });
      b.rod(M.rubber, top.clone().add(V(d * 0.014, 0, 0)), knee.clone().add(V(d * 0.014, 0.05, 0)), d * 0.0022, { segments: 6 });
    });
  }
}

/** A Space-Jet's boarding ramp, lowered, in the landed frame. */
export function jetRamp(c: Ctx, d: number): void {
  const { b, M } = c;
  const J = mats();
  const R = d / 2;
  const h = d * 0.2;
  const y0 = jetLeg(d);
  // boarding ramp from the ground lock: a tread plate with side skirts, handrails, lights
  const hingeY = y0 - h * 0.1;
  const slope = 22 * DEG;
  const run = hingeY / Math.tan(slope);
  const rl = hingeY / Math.sin(slope);
  const rw = Math.max(1.3, R * 0.17);
  const z0 = R * 0.12;
  const along = (t: number, up = 0) => V(0, hingeY * (1 - t) + up, z0 + run * t);
  const m = transform(0, hingeY / 2, z0 + run / 2, 0, slope);
  b.add(rounded(rw, 0.08, rl, 0.03), M.deck, m.clone().multiply(transform(0, -0.04, 0)), { uv: "world" });
  for (const s of [-1, 1]) {
    b.add(rounded(0.06, 0.2, rl, 0.02), J.rim, m.clone().multiply(transform((s * (rw + 0.06)) / 2, -0.06, 0)), K);
    b.add(new THREE.BoxGeometry(0.02, 0.02, rl * 0.96), M.lightWarm, m.clone().multiply(transform((s * (rw - 0.1)) / 2, 0.005, 0)), K);
    const n = Math.max(2, Math.round(rl / 1.4));
    for (let j = 0; j <= n; j++) {
      const p = along(0.04 + (0.92 * j) / n).add(V((s * (rw + 0.02)) / 2, 0, 0));
      b.rod(M.chrome, p, p.clone().add(V(0, 0.95, 0)), 0.018, { segments: 8 });
    }
    b.rod(M.chrome, along(0.04, 0.95).add(V((s * (rw + 0.02)) / 2, 0, 0)), along(0.96, 0.95).add(V((s * (rw + 0.02)) / 2, 0, 0)), 0.024, { segments: 8 });
  }
  b.add(new THREE.CircleGeometry(R * 0.11, 32), M.lightWarm, transform(0, hingeY - 0.02, 0, 0, Math.PI / 2), K);
}

export interface SpaceJetOptions {
  /** Landing struts down and the ground lock's ramp out. */
  landed?: boolean;
  name?: string;
  /** Radius of an antigrav shaft through its middle: the hull is open there and the dome left unfurnished. */
  open?: number;
}

/**
 * A Space-Jet: the Terran disc-shaped scout, with its transparent control dome, the ring of
 * engine nozzles around the rim and telescopic landing struts. Built at the builder's origin,
 * standing on the ground, its ramp toward +Z. `d` is the diameter (30 m for the standard
 * type, 14 m for the boat a Korvette carries).
 */
export function spaceJet(c: Ctx, d: number, o: SpaceJetOptions = {}): void {
  const { b, M, kit } = c;
  const J = mats();
  const R = d / 2;
  const landed = o.landed !== false;
  const leg = landed ? jetLeg(d) : 0;
  const h = d * 0.2;
  const y0 = leg;
  const segs = 128;
  const around = Math.round((TAU * R) / 3.2);

  // --- lower hull: a flat centre, a cone and a curved outer band, each its own lathe so the
  // seams between them stay crisp; trim rings sit in the seams
  const lower = lowerProfile(d);
  if (o.open) lower[0] = [o.open, 0];
  const lowerParts: [number, number][][] = [lower.slice(0, 2), lower.slice(1, 3), lower.slice(2)];
  for (const part of lowerParts) {
    const pts = part.length > 2 ? smooth(part, 14) : even(part, 4);
    const len = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]!) : s), 0);
    b.add(lathe(pts, segs, around, Math.max(1, Math.round(len / 2.4))), J.hull, transform(0, y0, 0), { uv: "keep" });
  }
  for (const [r, y] of [lower[1]!, lower[2]!]) {
    b.add(new THREE.TorusGeometry(r, d * 0.0035, 6, segs), M.gunmetal, transform(0, y0 + y, 0, 0, Math.PI / 2), K);
  }

  // --- the rim: a dark band that carries the engines and the position lights
  const rimPts = smooth(
    [
      [R * 0.97, h * 0.4],
      [R * 0.995, h * 0.44],
      [R, h * 0.51],
      [R * 0.995, h * 0.58],
      [R * 0.97, h * 0.62],
    ],
    10,
  );
  b.add(lathe(rimPts, segs, around, 1), J.rim, transform(0, y0, 0), { uv: "keep" });
  const nozzles = d > 20 ? 18 : 12;
  const ny = y0 + h * 0.51;
  const nr = d * 0.0125;
  const bell = lathe(
    [
      new THREE.Vector2(nr * 0.55, 0),
      new THREE.Vector2(nr * 0.8, nr * 0.9),
      new THREE.Vector2(nr, nr * 1.6),
      new THREE.Vector2(nr * 0.88, nr * 1.62),
      new THREE.Vector2(nr * 0.46, nr * 0.2),
    ],
    24,
    1,
    1,
  );
  for (let i = 0; i < nozzles; i++) {
    const a = (i + 0.5) * (TAU / nozzles);
    b.at(0, 0, 0, a, () => {
      // fairing set into the rim, the bell pointing out, a faint glow in its throat
      b.add(rounded(nr * 3.0, h * 0.17, nr * 1.6, nr * 0.6), J.rim, transform(0, ny, R * 0.995), K);
      b.add(new THREE.TorusGeometry(nr * 1.08, nr * 0.12, 8, 24), M.gunmetal, transform(0, ny, R * 0.995 + nr * 0.8), K);
      b.add(bell.clone(), M.gunmetal, transform(0, ny, R * 0.99 + nr * 0.6, 0, Math.PI / 2), K);
      b.add(new THREE.CircleGeometry(nr * 0.62, 20), J.nozzle, transform(0, ny, R * 0.99 + nr * 0.85), K);
      // a cooling grille between this nozzle and the next
      for (let k = -2; k <= 2; k++) {
        const ga = 0.5 * (TAU / nozzles) + (k * d * 0.006) / R;
        const gp = polar(R * 1.0005, ga, ny);
        b.add(new THREE.BoxGeometry(d * 0.002, h * 0.07, d * 0.004), M.gunmetal, transform(gp.x, gp.y, gp.z, ga), K);
      }
    });
  }
  // position lights: red to port, green to starboard, white fore and aft
  for (const [aDeg, mat] of [
    [270, M.lightRed],
    [90, M.lightGreen],
    [0, M.lightCool],
    [180, M.lightCool],
  ] as const) {
    const p = polar(R * 1.002, aDeg * DEG, y0 + h * 0.6);
    b.sphere(mat, d * 0.006, p.x, p.y, p.z, { collide: false, segments: 12 });
  }

  // --- upper hull, in three bands up to the cupola ring
  const upper: [number, number][] = [
    [R * 0.97, h * 0.62],
    [R * 0.88, h * 0.68],
    [R * 0.75, h * 0.77],
    [R * 0.6, h * 0.86],
    [R * 0.45, h * 0.94],
    [R * 0.34, h],
  ];
  for (const part of [upper.slice(0, 2), upper.slice(1, 4), upper.slice(3)]) {
    const pts = part.length > 2 ? smooth(part, 12) : even(part, 3);
    const len = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]!) : s), 0);
    b.add(lathe(pts, segs, around, Math.max(1, Math.round(len / 2.4))), J.hull, transform(0, y0, 0), { uv: "keep" });
  }
  for (const [r, y] of [upper[1]!, upper[3]!]) {
    b.add(new THREE.TorusGeometry(r, d * 0.003, 6, segs), M.gunmetal, transform(0, y0 + y, 0, 0, Math.PI / 2), K);
  }
  const top = (r: number) => y0 + heightAt(upper, r);
  // two weapon turrets and four sensor blisters on the upper hull
  for (const aDeg of [90, 270]) {
    const r = R * 0.66;
    const p = polar(r, aDeg * DEG, top(r));
    b.at(p.x, p.y, p.z, aDeg * DEG, () => {
      b.cyl(J.rim, d * 0.03, d * 0.034, d * 0.008, 0, -d * 0.004, 0, { collide: false, segments: 24 });
      b.sphere(J.hull, d * 0.026, 0, d * 0.004, 0, { collide: false, segments: 20, scale: [1, 0.62, 1] });
      for (const s of [-1, 1]) b.rod(M.gunmetal, V(s * d * 0.007, d * 0.012, d * 0.012), V(s * d * 0.007, d * 0.014, d * 0.075), d * 0.0032, { segments: 10 });
      b.add(rounded(d * 0.02, d * 0.01, d * 0.014, d * 0.003), M.glassDark, transform(0, d * 0.02, d * 0.006), K);
    });
  }
  for (const aDeg of [30, 150, 210, 330]) {
    const r = R * 0.8;
    const p = polar(r, aDeg * DEG, top(r));
    b.sphere(M.gunmetal, d * 0.014, p.x, p.y - d * 0.003, p.z, { collide: false, segments: 16, scale: [1, 0.55, 1] });
    b.sphere(M.glassDark, d * 0.008, p.x, p.y + d * 0.002, p.z, { collide: false, segments: 12, scale: [1, 0.6, 1] });
  }
  // a crew hatch on the upper hull, toward the stern
  {
    const r = R * 0.52;
    const p = polar(r, 180 * DEG, top(r));
    const slope = Math.atan2(h * 0.08, R * 0.15);
    b.add(new THREE.CylinderGeometry(d * 0.03, d * 0.03, d * 0.003, 28), M.gunmetal, transform(p.x, p.y + d * 0.0005, p.z, 0, -slope), K);
    b.add(new THREE.TorusGeometry(d * 0.03, d * 0.0018, 6, 28), M.lightAmber, transform(p.x, p.y + d * 0.002, p.z, 0, Math.PI / 2 - slope), K);
  }

  // --- cupola ring with its window band, then the dome
  const ringR = R * 0.33;
  const ringY = y0 + h;
  b.cyl(J.rim, R * 0.31, ringR, h * 0.16, 0, ringY, 0, { segments: 64, open: !!o.open });
  b.cyl(M.glassDark, R * 0.3115, R * 0.326, h * 0.075, 0, ringY + h * 0.045, 0, { collide: false, segments: 64, open: true });
  for (let i = 0; i < 24; i++) {
    const a = (i * TAU) / 24;
    const p = polar(R * 0.319, a, ringY + h * 0.045);
    b.add(new THREE.BoxGeometry(d * 0.003, h * 0.075, d * 0.004), J.rim, transform(p.x, p.y + h * 0.0375, p.z, a, -0.12), K);
  }
  const domeR = R * 0.285;
  const cy = ringY + h * 0.16;
  b.add(new THREE.TorusGeometry(domeR, d * 0.006, 8, 64), J.rim, transform(0, cy, 0, 0, Math.PI / 2), K);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(domeR, 48, 18, 0, TAU, 0, Math.PI / 2), J.glass);
  dome.scale.set(1, 0.8, 1);
  dome.position.set(0, cy, 0);
  dome.renderOrder = 5;
  b.extra(dome);
  b.collider(new THREE.SphereGeometry(domeR, 12, 6, 0, TAU, 0, Math.PI / 2), transform(0, cy, 0));
  // the dome's frame: eight ribs to a crown ring
  const squash = new THREE.Matrix4().makeScale(1, 0.8, 1);
  for (let i = 0; i < 8; i++) {
    const rib = new THREE.TorusGeometry(domeR * 1.003, d * 0.0028, 6, 24, Math.PI / 2 - 0.16);
    const m = new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeRotationY(((i + (o.open ? 0.5 : 0)) * TAU) / 8)).multiply(squash);
    b.add(rib, J.rim, m, K);
  }
  const crownY = cy + domeR * 0.8 * Math.cos(0.16);
  const crownR = domeR * Math.sin(0.16);
  b.cyl(J.rim, crownR * 1.05, crownR * 1.15, d * 0.006, 0, crownY - d * 0.004, 0, { collide: false, segments: 24 });
  b.rod(M.steel, V(0, crownY, 0), V(0, crownY + d * 0.05, 0), d * 0.0018, { segments: 8 });
  b.sphere(M.lightRed, d * 0.003, 0, crownY + d * 0.051, 0, { collide: false, segments: 10 });

  // --- the control room under the dome: three stations round a centre column
  const k = Math.min(1, domeR / 4.2);
  if (!o.open) {
    b.cyl(M.deck, domeR * 0.99, domeR * 0.99, 0.04, 0, cy - 0.03, 0, { collide: false, segments: 48 });
    b.push(new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeScale(k, k, k)));
    for (const a of [0, 120 * DEG, 240 * DEG]) {
      const p = polar(1.6, a, 0);
      seat(c, p.x, 0, p.z, a, { command: a === 0 });
      const q = polar(2.5, a, 0);
      console_(c, q.x, 0, q.z, a + Math.PI, { w: 1.7, variant: Math.round(a * 3) % 8 });
    }
    b.cyl(M.gunmetal, 0.32, 0.38, 2.6, 0, 0, 0, { collide: false, segments: 24 });
    b.cyl(M.lightCyan, 0.33, 0.33, 0.04, 0, 1.2, 0, { collide: false, segments: 24 });
    b.pop();
  }

  // --- underside: landing gear bays, the ground lock, a lift beam emitter ring
  const lockR = R * 0.2;
  if (o.open) {
    b.cyl(J.rim, lockR, R * 0.17, h * 0.1, 0, y0 - h * 0.1, 0, { segments: 48, open: true });
    b.add(arcSlab(o.open, R * 0.171, 0, TAU, y0 - h * 0.1 - 0.02, y0 - h * 0.1 + 0.05, 64), M.gunmetal, undefined, { uv: "world" });
  } else {
    b.cyl(J.rim, lockR, R * 0.17, h * 0.1, 0, y0 - h * 0.1, 0, { segments: 48 });
    b.cyl(M.gunmetal, R * 0.15, R * 0.15, 0.02, 0, y0 - h * 0.1 - 0.01, 0, { collide: false, segments: 48 });
  }
  b.add(new THREE.TorusGeometry(R * 0.158, d * 0.0025, 6, 48), M.lightCyan, transform(0, y0 - h * 0.1 - (o.open ? 0.02 : 0.01), 0, 0, Math.PI / 2), K);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (TAU / 8);
    const p = polar(R * 0.42, a, y0 + heightAt(lower, R * 0.42) - 0.01);
    b.cyl(M.lightWarm, d * 0.008, d * 0.008, 0.02, p.x, p.y - 0.02, p.z, { collide: false, segments: 12 });
  }
  if (landed) {
    jetGear(c, d);
    jetRamp(c, d);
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
  const S = mats();
  const tw = 0.74;
  // --- running gear: sprocket and idler wrapped in track, road wheels, return rollers, treads
  for (const s of [-1, 1]) {
    const x = s * 1.52;
    for (const [z, r] of [
      [3.0, 0.42],
      [-3.15, 0.42],
    ] as const) {
      b.add(new THREE.CylinderGeometry(r + 0.06, r + 0.06, tw, 28), M.rubber, transform(x, 0.48, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(r * 0.62, r * 0.62, tw + 0.04, 20), M.gunmetal, transform(x, 0.48, z, 0, 0, Math.PI / 2), K);
      for (let k = 0; k < 8; k++) {
        const a = (k * TAU) / 8;
        b.add(new THREE.BoxGeometry(tw + 0.05, 0.05, 0.06), M.gunmetal, transform(x, 0.48 + Math.sin(a) * r * 0.62, z + Math.cos(a) * r * 0.62, 0, a), K);
      }
    }
    b.block(M.rubber, tw, 0.08, 6.15, x, 0.0, -0.075, 0, { collide: false });
    b.block(M.rubber, tw, 0.08, 6.15, x, 0.88, -0.075, 0, { collide: false });
    for (let z = -3.05; z <= 2.95; z += 0.24) {
      b.block(M.gunmetal, tw + 0.02, 0.04, 0.09, x, -0.005, z, 0, { collide: false, uv: "keep" });
      b.block(M.gunmetal, tw + 0.02, 0.04, 0.09, x, 0.94, z, 0, { collide: false, uv: "keep" });
    }
    for (let i = 0; i < 5; i++) {
      const z = -2.2 + i * 1.08;
      b.add(new THREE.CylinderGeometry(0.34, 0.34, tw - 0.06, 24), M.rubber, transform(x, 0.42, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.26, 0.26, tw - 0.02, 24), S.shiftDark, transform(x, 0.42, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.09, 0.11, tw + 0.04, 12), M.chrome, transform(x, 0.42, z, 0, 0, Math.PI / 2), K);
    }
    for (const z of [-1.1, 1.0]) b.add(new THREE.CylinderGeometry(0.11, 0.11, tw - 0.1, 14), M.gunmetal, transform(x, 0.82, z, 0, 0, Math.PI / 2), K);
    // armoured side skirt over the upper run, with a stripe and step plates
    b.add(
      profileSlab(
        [
          [-3.42, 0.6],
          [3.02, 0.6],
          [3.5, 0.95],
          [3.28, 1.22],
          [-3.42, 1.22],
        ],
        0.08,
        0.02,
      ),
      S.shift,
      transform(s * 1.93, 0, 0),
    );
    b.add(new THREE.BoxGeometry(0.012, 0.08, 5.6), M.paintOrange, transform(s * 1.976, 0.98, -0.2), K);
    for (const z of [-2.4, 1.6]) b.add(rounded(0.12, 0.05, 0.5, 0.015), M.gunmetal, transform(s * 1.99, 0.66, z), K);
  }
  b.collider(new THREE.BoxGeometry(3.95, 1.25, 7.0), transform(0, 0.62, -0.05));

  // --- hull between the tracks, a fender deck over them
  b.add(
    profileSlab(
      [
        [-3.35, 0.32],
        [2.85, 0.32],
        [3.62, 0.95],
        [3.55, 1.22],
        [2.45, 1.52],
        [-3.2, 1.52],
        [-3.48, 1.25],
      ],
      2.3,
      0.04,
    ),
    S.shift,
  );
  b.add(rounded(3.98, 0.1, 6.75, 0.04), S.shiftDark, transform(0, 1.26, -0.1), { collide: false });
  // stowage bins and a spare-track rack on the rear fenders
  for (const s of [-1, 1]) {
    b.add(rounded(0.7, 0.42, 1.4, 0.05), S.shiftDark, transform(s * 1.55, 1.52, -2.4), {});
    b.add(new THREE.BoxGeometry(0.5, 0.012, 0.04), M.lightAmber, transform(s * 1.55, 1.735, -1.72), K);
    for (const z of [-1.2, -0.95, -0.7]) b.add(rounded(0.66, 0.05, 0.18, 0.015), M.gunmetal, transform(s * 1.55, 1.34, z), K);
  }

  // --- cabin: sloped front with a wraparound windscreen, side windows, a rear door
  const cab: [number, number][] = [
    [-2.62, 1.5],
    [1.82, 1.5],
    [1.05, 2.62],
    [-2.3, 2.62],
    [-2.62, 2.36],
  ];
  b.add(profileSlab(cab, 2.42, 0.06), S.shift, transform(0, 0, 0));
  b.add(profileSlab([[-2.2, 2.6], [0.95, 2.6], [0.85, 2.7], [-2.1, 2.7]], 2.2, 0.03), S.shiftDark, undefined, { collide: false });
  const fdz = 1.05 - 1.82;
  const fdy = 2.62 - 1.5;
  const flen = Math.hypot(fdz, fdy);
  const tilt = -Math.asin(-fdz / flen);
  const glassAt = (t: number, x: number, w: number, hgt: number) => {
    const p = V(x, 1.5 + fdy * t, 1.82 + fdz * t);
    const n = V(0, -fdz, fdy).normalize().multiplyScalar(0.075);
    b.add(rounded(w, hgt, 0.04, 0.05), M.glassDark, transform(p.x + n.x, p.y + n.y, p.z + n.z, 0, tilt), K);
  };
  glassAt(0.56, -0.56, 1.0, flen * 0.62);
  glassAt(0.56, 0.56, 1.0, flen * 0.62);
  b.add(rounded(0.08, flen * 0.66, 0.06, 0.02), S.shiftDark, transform(0, 1.5 + fdy * 0.56 + 0.05, 1.82 + fdz * 0.56 + 0.06, 0, tilt), K);
  for (const s of [-1, 1]) {
    b.add(
      profileSlab(
        [
          [-1.95, 1.78],
          [0.98, 1.78],
          [0.55, 2.44],
          [-1.95, 2.44],
        ],
        0.03,
        0.01,
      ),
      M.glassDark,
      transform(s * 1.215, 0, 0),
      K,
    );
    b.add(rounded(0.03, 0.66, 0.08, 0.01), S.shiftDark, transform(s * 1.225, 2.11, -0.6), K);
    kit.signs.plate(b, "SHIFT 2", "", transform(s * 1.226, 1.62, -1.2, (s * Math.PI) / 2), 1.0, "deck");
  }
  // rear door with a window and a grab handle, a step below it
  b.add(rounded(1.2, 0.84, 0.05, 0.05), S.shiftDark, transform(0, 1.98, -2.7), K);
  b.add(rounded(0.62, 0.26, 0.03, 0.04), M.glassDark, transform(0, 2.2, -2.73), K);
  b.add(rounded(0.36, 0.04, 0.05, 0.015), M.chrome, transform(0.3, 1.86, -2.745), K);
  b.add(rounded(1.2, 0.06, 0.35, 0.02), M.gunmetal, transform(0, 0.36, -3.45), K);

  // --- roof: a low turret with a twin emitter gun and a sensor head, hatch, antennas, beacon
  b.at(0, 2.7, -1.1, 0, () => {
    b.cyl(M.gunmetal, 0.82, 0.86, 0.1, 0, 0, 0, { collide: false, segments: 40 });
    b.sphere(S.shift, 0.78, 0, 0.08, 0, { collide: false, segments: 36, scale: [1, 0.36, 1.1] });
    b.add(rounded(0.62, 0.3, 0.5, 0.08), S.shiftDark, transform(0, 0.28, 0.55), K);
    for (const s of [-1, 1]) {
      b.rod(M.gunmetal, V(s * 0.16, 0.28, 0.7), V(s * 0.16, 0.3, 2.3), 0.065, { segments: 14 });
      b.rod(S.shiftDark, V(s * 0.16, 0.3, 2.1), V(s * 0.16, 0.3, 2.42), 0.095, { segments: 14 });
      b.add(new THREE.TorusGeometry(0.06, 0.012, 6, 16), M.lightCyan, transform(s * 0.16, 0.3, 2.425), K);
    }
    b.add(rounded(0.34, 0.2, 0.26, 0.05), S.shiftDark, transform(0.42, 0.42, -0.1), K);
    b.add(rounded(0.24, 0.1, 0.02, 0.03), M.glassDark, transform(0.42, 0.44, 0.035), K);
    b.rod(M.steel, V(-0.45, 0.25, -0.5), V(-0.45, 1.6, -0.55), 0.012, { segments: 6 });
  });
  b.cyl(S.shiftDark, 0.34, 0.36, 0.06, 0.55, 2.7, 0.45, { collide: false, segments: 24 });
  b.rod(M.steel, V(-0.9, 2.7, -2.0), V(-0.9, 3.9, -2.05), 0.01, { segments: 6 });
  b.add(rounded(0.7, 0.08, 0.14, 0.03), M.lightAmber, transform(0, 2.76, 0.62), K);

  // --- antigrav pods at the four corners, glowing underneath
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p = V(sx * 2.15, 1.0, sz * 2.5 - 0.1);
      b.add(new THREE.CapsuleGeometry(0.17, 0.5, 8, 20), S.shiftDark, transform(p.x - Math.sign(p.x) * 0.05, p.y, p.z, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 20), M.lightCyan, transform(p.x - Math.sign(p.x) * 0.05, p.y - 0.165, p.z), K);
    }
  }

  // --- lights, tow eyes, a number on the bow
  for (const s of [-1, 1]) {
    b.add(rounded(0.5, 0.18, 0.12, 0.04), S.shiftDark, transform(s * 0.72, 1.08, 3.62, 0, -0.25), K);
    b.add(rounded(0.42, 0.1, 0.04, 0.03), M.lightWarm, transform(s * 0.72, 1.08, 3.68, 0, -0.25), K);
    b.add(rounded(0.3, 0.12, 0.04, 0.03), M.lightRed, transform(s * 0.85, 1.42, -3.39, 0, -0.8), K);
    b.add(new THREE.TorusGeometry(0.09, 0.03, 8, 16), M.gunmetal, transform(s * 0.7, 0.5, 3.2, 0, Math.PI / 2 - 0.9), K);
  }
}

/** A small electric service car of the port, facing +Z: white body, orange band, beacon bar. Long ones carry a flatbed. */
export function serviceCar(c: Ctx, long = false): void {
  const { b, M } = c;
  const len = long ? 5.4 : 3.4;
  const f = len / 2;
  const w = 1.72;
  const cabBack = long ? f - 2.15 : -f + 0.3;
  // body: one rounded profile from bumper to roof
  b.add(
    profileSlab(
      [
        [-f, 0.32],
        [f - 0.05, 0.32],
        [f + 0.05, 0.5],
        [f, 0.78],
        [f - 0.55, 0.86],
        [f - 0.95, 1.72],
        [cabBack + 0.15, 1.78],
        [cabBack, 1.6],
        [cabBack, 0.95],
        ...(long ? ([[-f, 0.95]] as [number, number][]) : []),
      ],
      w,
      0.07,
    ),
    M.white,
  );
  // glazing: windscreen and side windows set just proud of the body
  const sz = f - 0.55;
  const ez = f - 0.95;
  const tilt = Math.atan2(ez - sz, 1.72 - 0.86);
  b.add(rounded(w - 0.16, 0.86, 0.03, 0.05), M.glassDark, transform(0, 1.29 + 0.034, (sz + ez) / 2 + 0.075, 0, tilt), K);
  b.add(
    profileSlab(
      [
        [cabBack + 0.15, 1.08],
        [f - 0.62, 1.08],
        [f - 0.88, 1.62],
        [cabBack + 0.2, 1.64],
      ],
      w + 0.012,
      0.01,
    ),
    M.glassDark,
    undefined,
    K,
  );
  // orange band along the waist, a dark rubbing strip, the beacon bar
  b.add(profileSlab([[-f + 0.02, 0.66], [f - 0.02, 0.66], [f + 0.02, 0.74], [-f + 0.02, 0.74]], w + 0.012, 0.004), M.paintOrange, undefined, K);
  b.add(profileSlab([[-f + 0.02, 0.36], [f, 0.36], [f + 0.06, 0.48], [-f + 0.02, 0.48]], w + 0.02, 0.01), M.gunmetal, undefined, K);
  b.add(rounded(1.0, 0.1, 0.2, 0.04), M.gunmetal, transform(0, 1.82, (cabBack + ez) / 2), K);
  for (const s of [-1, 1]) b.add(rounded(0.3, 0.07, 0.15, 0.03), M.lightAmber, transform(s * 0.25, 1.89, (cabBack + ez) / 2), K);
  // wheels in dark arches, with hubs
  for (const sz2 of [-1, 1]) {
    const z = sz2 * (f - 0.72);
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 28), M.rubber, transform(s * 0.76, 0.31, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.25, 20), M.chrome, transform(s * 0.77, 0.31, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 12), M.gunmetal, transform(s * 0.775, 0.31, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.TorusGeometry(0.38, 0.05, 8, 24, Math.PI), M.gunmetal, transform(s * 0.84, 0.32, z, s * (Math.PI / 2)), K);
    }
  }
  // lamps front and back
  for (const s of [-1, 1]) {
    b.add(rounded(0.36, 0.1, 0.05, 0.03), M.lightWarm, transform(s * 0.6, 0.74, f + 0.005), K);
    b.add(rounded(0.26, 0.1, 0.05, 0.03), M.lightRed, transform(s * 0.68, 0.8, -f - 0.005), K);
  }
  if (long) {
    // flatbed with side rails, two lashed containers
    b.add(rounded(w - 0.04, 0.08, len - 2.4, 0.02), M.gunmetal, transform(0, 0.99, -f + (len - 2.4) / 2 + 0.05), K);
    for (const s of [-1, 1]) b.rod(M.chrome, V(s * 0.82, 1.3, -f + 0.15), V(s * 0.82, 1.3, cabBack - 0.15), 0.02, { segments: 8 });
    b.add(rounded(1.4, 0.95, 1.25, 0.04), M.crate, transform(0, 1.5, cabBack - 0.85), { uv: "world" });
    b.add(rounded(1.4, 0.75, 1.1, 0.04), M.crateBlue, transform(0, 1.4, cabBack - 2.15), { uv: "world" });
    for (const z of [cabBack - 0.85, cabBack - 2.15]) b.add(new THREE.BoxGeometry(1.44, 0.03, 0.05), M.paintYellow, transform(0, z === cabBack - 0.85 ? 1.99 : 1.79, z), K);
  }
}

/** A fuel bowser: a small tractor and a deuterium tank trailer, facing +Z. */
export function bowser(c: Ctx): void {
  const { b, M, kit } = c;
  // tractor
  b.at(0, 0, 3.9, 0, () => serviceCar(c));
  b.rod(M.gunmetal, V(0, 0.55, 2.2), V(0, 0.55, 1.2), 0.06, { segments: 10 });
  // trailer chassis
  b.add(rounded(1.6, 0.2, 5.6, 0.04), M.gunmetal, transform(0, 0.62, -1.6));
  for (const z of [-3.2, -2.3]) {
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 28), M.rubber, transform(s * 0.98, 0.4, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.31, 20), M.chrome, transform(s * 0.985, 0.4, z, 0, 0, Math.PI / 2), K);
    }
  }
  b.add(rounded(2.2, 0.08, 1.9, 0.03), M.gunmetal, transform(0, 0.88, -2.75), K);
  // the tank: white, an orange band, saddles, a walkway with a rail and a ladder
  b.add(new THREE.CapsuleGeometry(1.0, 3.6, 12, 32), M.white, transform(0, 1.85, -1.6, 0, Math.PI / 2));
  for (const z of [-2.85, -0.35]) b.add(new THREE.CylinderGeometry(1.012, 1.012, 0.2, 32, 1, true), M.paintOrange, transform(0, 1.85, z, 0, Math.PI / 2), K);
  for (const z of [-3.2, -0.2]) b.add(new THREE.CylinderGeometry(1.03, 1.03, 0.12, 32, 1, true), M.gunmetal, transform(0, 1.85, z, 0, Math.PI / 2), K);
  b.add(rounded(0.6, 0.05, 3.0, 0.02), M.gunmetal, transform(0, 2.88, -1.6), K);
  for (const z of [-2.9, -1.6, -0.3]) b.rod(M.chrome, V(0.3, 2.9, z), V(0.3, 3.75, z), 0.02, { segments: 8 });
  b.rod(M.chrome, V(0.3, 3.75, -2.9), V(0.3, 3.75, -0.3), 0.022, { segments: 8 });
  for (const s of [-1, 1]) b.rod(M.chrome, V(s * 0.22, 0.9, -3.95), V(s * 0.22, 2.9, -3.3), 0.02, { segments: 8 });
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    b.rod(M.chrome, V(-0.22, 0.9 + 2 * t, -3.95 + 0.65 * t), V(0.22, 0.9 + 2 * t, -3.95 + 0.65 * t), 0.015, { segments: 6 });
  }
  b.cyl(M.gunmetal, 0.25, 0.25, 0.14, -0.2, 2.82, -2.3, { collide: false, segments: 20 });
  // valve cabinet and hose reel on the side
  b.add(rounded(0.2, 0.7, 1.0, 0.04), M.gunmetal, transform(1.05, 1.05, -2.6), K);
  b.add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 24), M.paintYellow, transform(1.08, 1.12, -1.35, 0, 0, Math.PI / 2), K);
  b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.24, 24), M.rubber, transform(1.08, 1.12, -1.35, 0, 0, Math.PI / 2), K);
  kit.signs.plate(b, "DEUTERIUM", "Vorsicht · tiefkalt", transform(1.03, 1.9, -1.6, Math.PI / 2), 2.0, "warn");
  kit.signs.plate(b, "DEUTERIUM", "Vorsicht · tiefkalt", transform(-1.03, 1.9, -1.6, -Math.PI / 2), 2.0, "warn");
}
