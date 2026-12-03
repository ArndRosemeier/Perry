import * as THREE from "three";
import { DEG, TAU, arcSlab, cylinderUv, polar, profileX, transform } from "../../engine/builder";
import { hullMaterial, paintHull, ringBulgeProfile } from "../hull";
import type { Ctx } from "../props";
import { railing } from "../props";
import { CY, DECKS, R, RAMP, SHAFT_R, hullUnderside } from "./layout";

/**
 * The planes that cut the ground lock's opening out of the hull and its lining: a fragment is
 * dropped where it lies inside all of them (three's `clipIntersection`).
 */
export function rampClipPlanes(): THREE.Plane[] {
  const x = (RAMP.cheek + RAMP.cheekOuter) / 2;
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -x),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), -x),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), RAMP.z0 - 0.3),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -RAMP.cutZ),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -RAMP.cutY),
  ];
}

function inRampCut(x: number, y: number, z: number, grow: number): boolean {
  return Math.abs(x) < RAMP.cheekOuter + grow && z > RAMP.z0 - 0.3 - grow && z < RAMP.cutZ + grow && y < RAMP.cutY + grow;
}

/** The hull as a collision shell, with the ground lock and the pole opening left out. */
function hullCollider(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(R, 120, 80).toNonIndexed();
  g.translate(0, CY, 0);
  const pos = g.getAttribute("position");
  const keep: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    let cut = false;
    let pole = true;
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(i + k);
      const y = pos.getY(i + k);
      const z = pos.getZ(i + k);
      if (inRampCut(x, y, z, 0.05)) cut = true;
      if (!(y < CY && Math.hypot(x, z) < SHAFT_R + 0.3)) pole = false;
    }
    if (cut || pole) continue;
    for (let k = 0; k < 3; k++) keep.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(keep, 3));
  return out;
}

export function buildExterior(c: Ctx): { hull: THREE.Mesh; clip: THREE.Plane[] } {
  const { b, M, kit } = c;
  const clip = rampClipPlanes();

  // --- hull -------------------------------------------------------------
  const hangar = DECKS[1]!;
  const maps = paintHull({
    seed: 21,
    base: [142, 148, 156],
    platesAround: 56,
    plateRows: 30,
    hatches: 46,
    bands: [
      { lat: 0, half: 4.5, shade: 0.22 },
      { lat: 62, half: 0.6, shade: 0.3 },
      { lat: -58, half: 0.6, shade: 0.3 },
    ],
    windowRows: [
      { lat: 21, count: 54, lit: 0.45, h: 1.0 },
      { lat: -9, count: 40, lit: 0.3, h: 1.0 },
      { lat: 47, count: 30, lit: 0.4, h: 1.0 },
    ],
    markings: [
      { angle: 0.42, lat: 33, text: "K-21", size: 9, emblem: true },
      { angle: 0.42 + Math.PI, lat: 33, text: "K-21", size: 9, emblem: true },
      { angle: -0.5, lat: -27, text: "SOLARE FLOTTE", size: 2.6 },
      { angle: -0.5 + Math.PI, lat: -27, text: "SOLARE FLOTTE", size: 2.6 },
    ],
    gates: [{ angle: 90 * DEG, y0: (hangar.y + 0.6 - CY) / R, y1: (hangar.y + 6.4 - CY) / R, width: 44 * DEG }],
  });
  const hullMat = hullMaterial(maps, "korvetteHull");
  hullMat.clippingPlanes = clip;
  hullMat.clipIntersection = true;
  hullMat.clipShadows = true;
  hullMat.shadowSide = THREE.DoubleSide;
  const poleCut = Math.asin((SHAFT_R + 0.28) / R);
  const hull = new THREE.Mesh(new THREE.SphereGeometry(R, 160, 110, 0, TAU, 0, Math.PI - poleCut), hullMat);
  hull.position.y = CY;
  hull.name = "korvetteHull";
  hull.castShadow = true;
  hull.receiveShadow = true;
  b.extra(hull);
  b.collider(hullCollider());

  // --- equatorial ring bulge with its 18 field projectors -----------------
  const ring = new THREE.LatheGeometry(ringBulgeProfile(R, 2.7, 1.9), 144);
  const ringG = ring.toNonIndexed();
  ringG.computeVertexNormals();
  cylinderUv(ringG, 5);
  b.add(ringG, M.hullDark, transform(0, CY, 0), { uv: "keep" });
  for (const s of [-1, 1]) {
    b.add(arcSlab(R + 0.55, R + 2.2, 0, TAU, CY + s * 1.9 - 0.06, CY + s * 1.9 + 0.06, 144), M.trim, undefined, { collide: false, uv: "keep" });
  }
  for (let i = 0; i < 18; i++) {
    const a = i * (TAU / 18) + 10 * DEG;
    const p0 = polar(R + 2.2, a, CY);
    const p1 = polar(R + 3.25, a, CY);
    b.rod(M.trim, p0, p1, 1.05, { segments: 20, r2: 1.2 });
    b.rod(M.steel, polar(R + 3.2, a, CY), polar(R + 3.42, a, CY), 1.22, { segments: 20, r2: 1.12 });
    b.rod(M.consoleTop, polar(R + 3.3, a, CY), polar(R + 3.44, a, CY), 0.95, { segments: 20 });
    b.rod(M.lightAmber, polar(R + 3.36, a, CY), polar(R + 3.45, a, CY), 0.34, { segments: 14 });
    // lower thrust nozzle under the bulge
    const q = polar(R + 1.3, a + 10 * DEG, CY - 1.9);
    b.cyl(M.trim, 0.5, 0.72, 0.9, q.x, q.y - 0.9, q.z, { collide: false, segments: 16 });
    b.cyl(M.consoleTop, 0.6, 0.6, 0.04, q.x, q.y - 0.92, q.z, { collide: false, segments: 16 });
  }

  // --- pole gun turret --------------------------------------------------
  b.sphere(M.hullDark, 3.4, 0, CY + R - 0.9, 0, { scale: [1, 0.55, 1], segments: 32 });
  b.cyl(M.trim, 3.5, 3.7, 0.3, 0, CY + R - 1.35, 0, { collide: false, segments: 40 });
  b.cyl(M.steel, 0.55, 0.75, 2.6, 0, CY + R + 0.6, 0, { collide: false, segments: 18 });
  b.cyl(M.copper, 0.68, 0.68, 0.25, 0, CY + R + 2.6, 0, { collide: false, segments: 18 });
  b.cyl(M.steel, 0.4, 0.5, 1.3, 0, CY + R + 2.85, 0, { collide: false, segments: 18 });

  // --- twelve telescopic landing struts ------------------------------------
  for (let i = 0; i < 12; i++) {
    const a = 15 * DEG + i * 30 * DEG;
    const rTop = 16.5;
    const top = polar(rTop, a, hullUnderside(rTop) + 0.25);
    const foot = polar(25.2, a, 0.55);
    const mid = top.clone().lerp(foot, 0.52);
    b.rod(M.strut, top, mid, 0.5, { segments: 18, collide: true });
    b.rod(M.chrome, mid, foot, 0.33, { segments: 18, collide: true });
    b.rod(M.trim, mid.clone().lerp(top, 0.04), mid.clone().lerp(foot, 0.03), 0.56, { segments: 18 });
    // foot: ball joint and pad
    b.sphere(M.trim, 0.55, foot.x, foot.y, foot.z, { segments: 16 });
    b.cyl(M.strut, 1.25, 1.55, 0.3, foot.x, 0, foot.z, { segments: 24 });
    b.cyl(M.trim, 0.9, 1.25, 0.16, foot.x, 0.3, foot.z, { collide: false, segments: 24 });
    // fairing where the strut leaves the hull
    const fair = polar(rTop - 0.6, a, hullUnderside(rTop - 0.6) - 0.2);
    b.sphere(M.hullDark, 1.5, fair.x, fair.y, fair.z, { scale: [1, 0.5, 1], segments: 20, collide: false });
    // hydraulic brace
    const braceTop = polar(12.4, a, hullUnderside(12.4) + 0.2);
    const braceFoot = top.clone().lerp(foot, 0.4);
    b.rod(M.steel, braceTop, braceFoot, 0.14, { segments: 10 });
    b.rod(M.chrome, braceTop.clone().lerp(braceFoot, 0.55), braceFoot, 0.09, { segments: 10 });
  }

  // --- antigrav shaft mouth at the lower pole --------------------------------
  const poleY = hullUnderside(SHAFT_R + 0.3);
  b.add(arcSlab(SHAFT_R, SHAFT_R + 0.75, 0, TAU, poleY - 0.28, poleY + 0.12, 48), M.trim, undefined, { uv: "keep" });
  b.add(arcSlab(SHAFT_R + 0.06, SHAFT_R + 0.3, 0, TAU, poleY - 0.31, poleY - 0.27, 48), M.lightCyan, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(SHAFT_R + 0.75, SHAFT_R + 1.5, 0, TAU, poleY - 0.1, poleY + 0.25, 48), M.hullDark, undefined, { collide: false, uv: "keep" });
  // the landing field's mark on the apron under it
  b.add(arcSlab(SHAFT_R - 0.15, SHAFT_R + 0.05, 0, TAU, 0.004, 0.016, 48), M.lightCyan, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(SHAFT_R + 0.45, SHAFT_R + 0.6, 0, TAU, 0.004, 0.014, 48), M.paintYellow, undefined, { collide: false, uv: "keep" });

  // --- ground lock: collar, cheeks and the boarding ramp ----------------------
  const { z0, z1, y0, halfWidth, cheek, cheekOuter, cutZ } = RAMP;
  const lip = 0.18;
  for (const s of [-1, 1]) {
    // side cheek: follows the hull's curve below, the deck and the notch above
    const pts: [number, number][] = [];
    for (let z = z0 - 0.55; z <= cutZ + 0.3; z += 0.4) pts.push([z, hullUnderside(Math.hypot(z, cheekOuter)) - lip]);
    pts.push([cutZ + 0.3, RAMP.cutY + 0.15]);
    pts.push([10.6, RAMP.cutY + 0.15]);
    // (5 mm under the deck's face and 1 cm into the ramp's slot, so no face is shared with the floor)
    pts.push([10.6, y0 - 0.005]);
    pts.push([z0 - 0.55, y0 - 0.005]);
    b.add(profileX(pts, s * (cheek - 0.01), s * cheekOuter), M.hullDark, undefined, {});
    // light strip along the cheek, at shoulder height over the ramp
    const l0 = new THREE.Vector3(s * (cheek - 0.02), y0 - 0.55, z0 + 0.4);
    const l1 = new THREE.Vector3(s * (cheek - 0.02), y0 - 0.55 - 1.3, 10.4);
    const mid = l0.clone().add(l1).multiplyScalar(0.5);
    b.add(new THREE.BoxGeometry(0.03, 0.09, l0.distanceTo(l1)), M.lightWarm, transform(mid.x, mid.y, mid.z, 0, Math.atan2(l0.y - l1.y, l1.z - l0.z)), { collide: false, uv: "keep" });
  }
  // inner end under the deck, and the lintel over the outer end
  b.block(M.hullDark, cheekOuter * 2, y0 - 0.005 - hullUnderside(z0) + lip, 0.3, 0, hullUnderside(z0) - lip, z0 - 0.4);
  b.block(M.hullDark, cheekOuter * 2, 0.3, 0.75, 0, RAMP.cutY - 0.12, cutZ + 0.05);
  kit.signs.plate(b, "K-21  BODENSCHLEUSE", "Deck 1 · Verladeraum", transform(0, RAMP.cutY + 0.42, cutZ + 0.46, 0, -0.38), 2.6, "deck");

  // the ramp itself
  const run = z1 - z0;
  const len = Math.hypot(run, y0);
  const pitch = Math.atan2(y0, run);
  const rampM = (dx: number, lift: number, along = 0.5) => {
    const z = z0 + run * along;
    const y = y0 * (1 - along);
    return transform(dx, y + lift * Math.cos(pitch), z + lift * Math.sin(pitch), 0, pitch);
  };
  b.add(new THREE.BoxGeometry(halfWidth * 2, 0.24, len), M.deck, rampM(0, -0.12), {});
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(0.2, 0.34, len), M.trim, rampM(s * (halfWidth + 0.1), -0.1), { collide: false });
    b.add(new THREE.BoxGeometry(0.05, 0.03, len - 0.4), M.lightWarm, rampM(s * (halfWidth - 0.12), 0.012), { collide: false, uv: "keep" });
    // handrail on the open part of the ramp
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const za = 11.2 + ((z1 - 0.4 - 11.2) * i) / steps;
      const zb = 11.2 + ((z1 - 0.4 - 11.2) * (i + 1)) / steps;
      railing(c, new THREE.Vector3(s * (halfWidth + 0.05), y0 * (1 - (za - z0) / run), za), new THREE.Vector3(s * (halfWidth + 0.05), y0 * (1 - (zb - z0) / run), zb));
    }
  }
  // treads across the ramp
  for (let i = 1; i < 28; i++) {
    b.add(new THREE.BoxGeometry(halfWidth * 2 - 0.5, 0.016, 0.07), M.trim, rampM(0, 0.008, i / 28), { collide: false, uv: "keep" });
  }
  b.add(new THREE.BoxGeometry(halfWidth * 2, 0.02, 0.5), M.hazard, rampM(0, 0.01, 0.975), { collide: false });
  // hydraulic legs that carry the ramp
  for (const s of [-1, 1]) {
    for (const along of [0.48, 0.74]) {
      const z = z0 + run * along;
      const y = y0 * (1 - along) - 0.2;
      b.rod(M.strut, new THREE.Vector3(s * 1.9, y, z), new THREE.Vector3(s * 2.0, y * 0.45, z + 0.5), 0.13, { segments: 12 });
      b.rod(M.chrome, new THREE.Vector3(s * 2.0, y * 0.45, z + 0.5), new THREE.Vector3(s * 2.05, 0.08, z + 0.95), 0.08, { segments: 12 });
      b.cyl(M.strut, 0.3, 0.36, 0.08, s * 2.05, 0, z + 0.95, { collide: false, segments: 14 });
    }
  }
  // flood lamps under the hull that light the foot of the ramp
  for (const s of [-1, 1]) {
    const p = new THREE.Vector3(s * 4.2, hullUnderside(Math.hypot(4.2, 15.5)) - 0.1, 15.5);
    b.block(M.trim, 0.9, 0.16, 0.5, p.x, p.y - 0.14, p.z, 0, { collide: false, uv: "keep" });
    b.block(M.lightWarm, 0.78, 0.03, 0.38, p.x, p.y - 0.17, p.z, 0, { collide: false, uv: "keep" });
  }
  return { hull, clip };
}
