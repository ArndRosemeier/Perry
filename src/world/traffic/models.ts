import * as THREE from "three";
import { Builder, DEG, TAU, cylinderUv, polar, transform } from "../../engine/builder";
import { hullMaterial, paintHull, ringBulgeProfile } from "../hull";
import { type Ctx, profileSlab, rounded } from "../props";
import { bowser, jetGear, jetRamp, jetRampHinge, serviceCar, spaceJet } from "../vehicles";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const K = { collide: false, uv: "keep" } as const;

/** Draws one model into a fresh builder and returns it as a group (meshes merged per material). */
export function model(c: Ctx, name: string, draw: (c: Ctx) => void): THREE.Group {
  const b = new Builder();
  b.collide = false;
  draw({ ...c, b });
  return b.build(name).group;
}

/** Size of a cargo box the robots carry: 0.9 long (x), 0.55 high, 0.6 deep. */
export const BOX = { x: 0.9, y: 0.55, z: 0.6 };

/** A cargo box: ribbed body, a dark frame, two grips, a coloured door end. */
export function cargoBox(c: Ctx, mat: THREE.Material): void {
  const { b, M } = c;
  const { x: sx, y: sy, z: sz } = BOX;
  b.add(rounded(sx, sy, sz, 0.03), mat, transform(0, sy / 2, 0), { uv: "world", uvScale: 1.2 });
  for (const yy of [0.03, sy - 0.03]) b.add(rounded(sx + 0.02, 0.05, sz + 0.02, 0.015), M.gunmetal, transform(0, yy, 0), K);
  for (const s of [-1, 1]) {
    b.add(rounded(0.04, 0.06, 0.24, 0.015), M.gunmetal, transform(s * (sx / 2 + 0.012), sy * 0.62, 0), K);
    b.add(new THREE.BoxGeometry(0.006, 0.05, sz * 0.8), M.paintYellow, transform(s * (sx / 2 + 0.003), sy * 0.3, 0), K);
  }
}

/** Length of a cargo trailer from drawbar eye to its rear, and where its boxes sit. */
export const TRAILER = { length: 4.6, bed: 0.72, slots: [-0.95, 0.15, 1.25].map((z) => z - 2.6) };

/** A low cargo trailer, its drawbar eye at the origin, trailing toward -Z. */
export function trailer(c: Ctx): void {
  const { b, M } = c;
  const L = TRAILER.length;
  // drawbar and turntable
  b.rod(M.gunmetal, V(0, 0.5, 0), V(0, 0.5, -0.9), 0.05, { segments: 10 });
  for (const s of [-1, 1]) b.rod(M.gunmetal, V(0, 0.5, -0.4), V(s * 0.55, 0.52, -0.95), 0.035, { segments: 8 });
  b.add(new THREE.TorusGeometry(0.06, 0.02, 6, 12), M.steel, transform(0, 0.5, 0.02, 0, Math.PI / 2), K);
  // bed: a deck plate in a white frame with an orange band, stake pockets and low rails
  const z0 = -0.95;
  const z1 = -L;
  const zc = (z0 + z1) / 2;
  const len = z0 - z1;
  b.add(rounded(1.7, 0.2, len, 0.04), M.gunmetal, transform(0, 0.58, zc));
  b.add(rounded(1.62, 0.04, len - 0.08, 0.015), M.deck, transform(0, 0.69, zc), { uv: "world", uvScale: 1.6 });
  for (const s of [-1, 1]) {
    b.add(profileSlab([[z1, 0.46], [z0, 0.46], [z0, 0.7], [z1, 0.7]], 0.08, 0.02), M.white, transform(s * 0.86, 0, 0));
    b.add(new THREE.BoxGeometry(0.012, 0.05, len - 0.1), M.paintOrange, transform(s * 0.905, 0.6, zc), K);
    for (let z = z1 + 0.25; z < z0; z += 0.9) b.add(rounded(0.05, 0.3, 0.06, 0.012), M.gunmetal, transform(s * 0.86, 0.85, z), K);
    b.rod(M.chrome, V(s * 0.86, 0.98, z1 + 0.2), V(s * 0.86, 0.98, z0 - 0.2), 0.018, { segments: 8 });
  }
  // two axles under the rear half, wheels in dark guards
  for (const z of [-2.9, -3.75]) {
    for (const s of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.22, 24), M.rubber, transform(s * 0.72, 0.3, z, 0, 0, Math.PI / 2), K);
      b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.23, 18), M.chrome, transform(s * 0.73, 0.3, z, 0, 0, Math.PI / 2), K);
    }
  }
  for (const z of [-1.4]) for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 22), M.rubber, transform(s * 0.68, 0.26, z, 0, 0, Math.PI / 2), K);
  // rear lamps and reflectors
  for (const s of [-1, 1]) {
    b.add(rounded(0.22, 0.08, 0.04, 0.02), M.lightRed, transform(s * 0.68, 0.58, z1 - 0.02), K);
    b.add(rounded(0.1, 0.05, 0.03, 0.01), M.lightAmber, transform(s * 0.9, 0.58, z1 + 0.3), K);
  }
}

/** The cargo tug: the port's small tractor, its hitch at the origin's rear, facing +Z. Its length is 3.4 m. */
export function tug(c: Ctx): void {
  c.b.at(0, 0, 1.75, 0, () => serviceCar(c));
  c.b.rod(c.M.gunmetal, V(0, 0.5, 0.2), V(0, 0.5, -0.05), 0.06, { segments: 10 });
}

/** A fuel bowser, its centre at the origin, facing +Z. */
export function fuelBowser(c: Ctx): void {
  c.b.at(0, 0, 0.3, 0, () => bowser(c));
}

/**
 * An antigravity cargo platform: a flat deck that floats a metre and a half over the ground on
 * four field emitters, with a driver's console at the front and a container lashed on.
 */
export function platform(c: Ctx, loaded: boolean): void {
  const { b, M } = c;
  const w = 3.0;
  const l = 6.2;
  // the deck: a thick slab with chamfered skirts, an orange keyline, a tread plate on top
  b.add(
    profileSlab(
      [
        [-l / 2, 0.1],
        [l / 2 - 0.3, 0.1],
        [l / 2, 0.36],
        [l / 2, 0.6],
        [-l / 2, 0.6],
        [-l / 2 - 0.12, 0.4],
      ],
      w,
      0.05,
    ),
    M.white,
  );
  b.add(profileSlab([[-l / 2 + 0.05, 0.42], [l / 2 - 0.05, 0.42], [l / 2 - 0.05, 0.48], [-l / 2 + 0.05, 0.48]], w + 0.012, 0.004), M.paintOrange, undefined, K);
  b.add(rounded(w - 0.2, 0.04, l - 0.5, 0.015), M.deck, transform(0, 0.61, -0.1), { uv: "world", uvScale: 1.6 });
  // four emitters under the corners, their faces glowing
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - 0.55);
      const z = sz * (l / 2 - 0.8);
      b.cyl(M.gunmetal, 0.5, 0.42, 0.14, x, -0.03, z, { segments: 24, collide: false });
      b.cyl(M.lightCyan, 0.36, 0.36, 0.02, x, -0.045, z, { segments: 24, collide: false });
    }
  }
  // console and windbreak at the front, beacons on the corners, rails along the sides
  b.add(rounded(1.2, 0.95, 0.45, 0.06), M.gunmetal, transform(0, 1.08, l / 2 - 0.45, 0, -0.1));
  b.add(rounded(1.0, 0.04, 0.32, 0.02), M.consoleTop, transform(0, 1.56, l / 2 - 0.52, 0, -0.5), K);
  b.add(new THREE.BoxGeometry(0.8, 0.012, 0.16), M.lightCyan, transform(0, 1.585, l / 2 - 0.5, 0, -0.5), K);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.add(rounded(0.16, 0.12, 0.16, 0.04), M.lightAmber, transform(sx * (w / 2 - 0.12), 0.68, sz * (l / 2 - 0.15)), K);
    b.rod(M.chrome, V(sx * (w / 2 - 0.08), 1.25, -l / 2 + 0.3), V(sx * (w / 2 - 0.08), 1.25, l / 2 - 1.0), 0.03, { segments: 8 });
    for (const z of [-l / 2 + 0.3, -0.2, l / 2 - 1.0]) b.rod(M.chrome, V(sx * (w / 2 - 0.08), 0.6, z), V(sx * (w / 2 - 0.08), 1.25, z), 0.025, { segments: 8 });
  }
  if (loaded) {
    // a container, strapped down
    const mat = M.crateBlue;
    b.add(rounded(2.3, 1.9, 3.6, 0.04), mat, transform(0, 0.62 + 0.95, -0.7), { uv: "world", uvScale: 1.6 });
    for (const z of [-2.1, 0.7]) b.add(new THREE.BoxGeometry(2.34, 1.94, 0.06), M.paintYellow, transform(0, 0.62 + 0.97, z), K);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(rounded(0.14, 0.14, 0.14, 0.02), M.trim, transform(sx * 1.12, 0.67, -0.7 + sz * 1.76), K);
  }
}

/**
 * A Gleiter: the small antigravity car of Terrania's air lanes. A smooth teardrop body under a
 * glazed canopy, about 5.4 m long, facing +Z, its belly at the origin.
 */
export function gleiter(c: Ctx, paint: THREE.Material): void {
  const { b, M } = c;
  const body = new THREE.SphereGeometry(1, 40, 20);
  b.add(body, paint, new THREE.Matrix4().compose(V(0, 0.62, 0), new THREE.Quaternion(), V(1.15, 0.55, 2.7)), { uv: "keep" });
  b.add(new THREE.SphereGeometry(1, 32, 14, 0, TAU, 0, Math.PI / 2), M.glassDark, new THREE.Matrix4().compose(V(0, 0.86, 0.3), new THREE.Quaternion(), V(0.86, 0.5, 1.5)), K);
  b.add(new THREE.TorusGeometry(1, 0.025, 6, 48), M.trim, new THREE.Matrix4().compose(V(0, 0.62, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), V(1.16, 2.71, 1)), K);
  // stub fins with the position lights, a glowing emitter under the belly, a tail lamp
  for (const s of [-1, 1]) {
    b.add(rounded(0.9, 0.08, 0.7, 0.03), paint, transform(s * 1.2, 0.5, -1.4, 0, 0, s * -0.12), K);
    b.sphere(s < 0 ? M.lightRed : M.lightGreen, 0.07, s * 1.62, 0.46, -1.45, K);
  }
  b.add(new THREE.CircleGeometry(0.55, 24), M.lightCyan, transform(0, 0.1, -0.2, 0, Math.PI / 2), K);
  b.sphere(M.lightCool, 0.08, 0, 0.7, -2.68, K);
}

let shipMat: THREE.MeshStandardMaterial | null = null;

/**
 * A spherical ship of the fleet, `d` metres across, standing on its telescopic legs (or with
 * them drawn in, `legs` = false): hull, ring bulge with its engine nozzles, the pole dome.
 * The legs are built apart (`sphereShipLegs`) so they can be drawn in while it flies.
 * Built with its lower pole at the origin.
 */
export function sphereShip(c: Ctx, d: number): void {
  const { b, M } = c;
  const R = d / 2;
  if (!shipMat) {
    const rows = [];
    for (let lat = -60; lat <= 60; lat += 10) {
      if (Math.abs(lat) < 8) continue;
      rows.push({ lat: lat + 2, count: Math.round(70 * Math.cos(lat * DEG)), lit: 0.35, h: 0.8 });
    }
    const maps = paintHull({
      seed: 77,
      width: 2048,
      height: 1024,
      base: [150, 156, 164],
      platesAround: 64,
      plateRows: 36,
      hatches: 60,
      bands: [
        { lat: 0, half: 4, shade: 0.3 },
        { lat: 30, half: 0.5, shade: 0.35 },
        { lat: -30, half: 0.5, shade: 0.35 },
      ],
      windowRows: rows,
      markings: [],
      gates: [{ angle: 0, y0: -0.5, y1: -0.38, width: 0.3 }],
    });
    shipMat = hullMaterial(maps, "shipHull");
    shipMat.bumpScale = 2.4;
  }
  const hull = new THREE.SphereGeometry(R, 96, 64);
  b.add(hull, shipMat, transform(0, R, 0), { uv: "keep" });
  const ring = new THREE.LatheGeometry(ringBulgeProfile(R, R * 0.07, R * 0.045), 96).toNonIndexed();
  ring.computeVertexNormals();
  cylinderUv(ring, R * 0.12);
  b.add(ring, M.hullDark, transform(0, R, 0), { uv: "keep" });
  // impulse nozzles: pushing sideways out of the ring's face, and down-and-out under it
  for (const nz of sphereNozzles(d)) {
    const inner = nz.pos.clone().addScaledVector(nz.dir, -R * 0.05);
    b.rod(M.trim, inner, nz.pos, R * (nz.kind === "lift" ? 0.03 : 0.035), { segments: 16, r2: R * (nz.kind === "lift" ? 0.036 : 0.04) });
    b.rod(M.lightAmber, nz.pos.clone().addScaledVector(nz.dir, -R * 0.004), nz.pos.clone().addScaledVector(nz.dir, R * 0.002), R * 0.02, { segments: 14 });
  }
  // the pole gun's dome and a ring of lamps round the lower pole
  b.sphere(M.hullDark, R * 0.12, 0, d - R * 0.03, 0, { segments: 24, scale: [1, 0.55, 1] });
  for (let i = 0; i < 12; i++) {
    const p = polar(R * 0.25, (i * TAU) / 12, R - Math.sqrt(R * R - (R * 0.25) ** 2) - 0.2);
    b.sphere(M.lightWarm, R * 0.012, p.x, p.y, p.z, { segments: 10 });
  }
}

/** One impulse nozzle of a sphere ship, in its frame (lower pole at the origin): mouth and the way its jet points. */
export interface Nozzle {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  /** "side" pushes the ship sideways, "lift" up (and a little inward). */
  kind: "side" | "lift";
}

/** A sphere ship's nozzles round its ring: as many side as lift nozzles, alternating. */
export function sphereNozzles(d: number): Nozzle[] {
  const R = d / 2;
  const n = d >= 150 ? 16 : 12;
  const out: Nozzle[] = [];
  const down = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * (TAU / n);
    out.push({ pos: polar(R * 1.104, a, R), dir: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), kind: "side" });
    const b = i * (TAU / n);
    down.set(Math.sin(b) * 0.36, -1, Math.cos(b) * 0.36).normalize();
    out.push({ pos: polar(R * 1.035, b, R * 0.93), dir: down.clone(), kind: "lift" });
  }
  return out;
}

/** Height of a sphere ship's lower pole over the ground while it stands on its legs. */
export function sphereClearance(d: number): number {
  return d * 0.04;
}

/** A sphere ship's landing legs, extended, in the ship's frame with the ground at y = -clearance. */
export function sphereShipLegs(c: Ctx, d: number): void {
  const { b, M } = c;
  const R = d / 2;
  const g = -sphereClearance(d);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * (TAU / 8);
    const rTop = R * 0.55;
    const top = polar(rTop, a, R - Math.sqrt(R * R - rTop * rTop) + R * 0.04);
    const foot = polar(R * 0.72, a, g + R * 0.03);
    const mid = top.clone().lerp(foot, 0.5);
    b.rod(M.strut, top, mid, R * 0.035, { segments: 14 });
    b.rod(M.steel, mid, foot, R * 0.024, { segments: 14 });
    b.cyl(M.strut, R * 0.07, R * 0.085, R * 0.025, foot.x, g, foot.z, { segments: 20 });
  }
}

/** The Space-Jet in its three moving parts: the body (gear up), the legs and the ramp. */
export function jetParts(c: Ctx, d: number): { body: THREE.Group; gear: THREE.Group; ramp: THREE.Group } {
  const body = model(c, "jetBody", (cc) => spaceJet(cc, d, { landed: false }));
  const gear = model(c, "jetGear", (cc) => jetGear(cc, d));
  // the ramp with its hinge at the origin, so it can swing
  const h = jetRampHinge(d);
  const ramp = model(c, "jetRamp", (cc) => {
    cc.b.push(transform(0, -h.y, -h.z));
    jetRamp(cc, d);
    cc.b.pop();
  });
  return { body, gear, ramp };
}

export { DEG };
