import * as THREE from "three";
import { arcSlab, cylinderUv } from "../../engine/builder";
import type { CellSpec, PortalSpec } from "../../engine/cells";
import { ringBulgeProfile } from "../hull";
import { crateStack, railing, rounded } from "../props";
import { liningAt, stop } from "./layout";
import {
  COOL,
  DEG,
  type GCtx,
  K,
  TAU,
  V,
  WARM,
  box,
  doorPortal,
  drum,
  finish,
  floorLine,
  lamp,
  liningBand,
  onLining,
  place,
  polar,
  proto,
  radialLine,
  radialPortal,
  ringCeiling,
  ringFloor,
  sectorBox,
  sign,
  transform,
  wall,
} from "./parts";
import { lobby } from "./shaft";

const S = stop("boats");
const Y = S.y;
const H = 70;
const CORE = 20;
const LOBBY_H = 5;
const BAYS = 6;
const SPAN = TAU / BAYS;
/** Where the boats stand, and the gates between bays. */
const BOAT_R = 214;
const GATE = { r0: 150, r1: 196, h: 32 };
const DOORS = Array.from({ length: BAYS }, (_, k) => ({ a: (k + 0.5) * SPAN, w: 5, h: 4 }));

const bayId = (k: number) => `boats:${((k % BAYS) + BAYS) % BAYS}`;

/** The bay a point's angle falls in. */
function bayOf(p: THREE.Vector3): number {
  const a = (Math.atan2(p.x, p.z) + TAU) % TAU;
  return Math.floor(a / SPAN);
}

/**
 * Decks 14 to 17: the lower hangar of the 60 m boats (six of the cutaway's twelve Kaulquappen).
 * Six bays, 70 m high, divided by bulkheads with gates between them; each boat stands on its
 * struts in front of its own launch lock in the hull, with a service tower at its side.
 */
export function boatsSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  const specs: CellSpec[] = [
    {
      id: "boats:lobby",
      boxes: [box(0, Y + LOBBY_H / 2, 0, CORE * 2 + 1, LOBBY_H + 0.4, CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < CORE + 0.5,
      portals: DOORS.map((d, k) => ({ to: bayId(k), corners: doorPortal(CORE + 0.5, d.a, d.w, Y, d.h) })),
      build: () => {
        const c = make("boats", 3300);
        lobby(c, S, CORE, LOBBY_H, DOORS);
        return finish(c, "boats:lobby");
      },
    },
  ];
  for (let k = 0; k < BAYS; k++) {
    const portals: PortalSpec[] = [{ to: bayId(k + 1), corners: radialPortal((k + 1) * SPAN, GATE.r0, GATE.r1, Y, Y + GATE.h) }];
    specs.push({
      id: bayId(k),
      boxes: [sectorBox(0, 392, k * SPAN, (k + 1) * SPAN, Y - 0.5, Y + H)],
      contains: (p) => Math.hypot(p.x, p.z) >= CORE + 0.5 && bayOf(p) === k,
      portals,
      build: () => buildBay(make("boats", 3301 + k), k),
    });
  }
  return specs;
}

/** A Kaulquappe: the 60 m sphere boat, standing on its twelve struts, lock closed. */
function boatProtos(c: GCtx) {
  const R = 30;
  const CY = 32;
  const under = (r: number) => CY - Math.sqrt(Math.max(0, R * R - r * r));
  const hull = (pc: GCtx, segs: number, rings: number) => {
    const g = new THREE.SphereGeometry(R, segs, rings);
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 7);
    pc.b.add(g, pc.G.boatHull, transform(0, CY, 0), { uv: "keep", collide: false });
    const ring = new THREE.LatheGeometry(ringBulgeProfile(R, 2.7, 1.9), segs).toNonIndexed();
    ring.computeVertexNormals();
    cylinderUv(ring, 5);
    pc.b.add(ring, pc.M.hullDark, transform(0, CY, 0), K);
  };
  const hi = proto(c, "kaulquappe", (pc) => {
    const { b, M } = pc;
    hull(pc, 128, 72);
    for (const s of [-1, 1]) b.add(arcSlab(R + 0.55, R + 2.2, 0, TAU, CY + s * 1.9 - 0.06, CY + s * 1.9 + 0.06, 128), M.trim, undefined, K);
    for (let i = 0; i < 18; i++) {
      const a = i * (TAU / 18) + 10 * DEG;
      b.rod(M.trim, polar(R + 2.2, a, CY), polar(R + 3.25, a, CY), 1.05, { segments: 18, r2: 1.2 });
      b.rod(M.consoleTop, polar(R + 3.25, a, CY), polar(R + 3.4, a, CY), 0.95, { segments: 18 });
      b.rod(M.lightAmber, polar(R + 3.32, a, CY), polar(R + 3.42, a, CY), 0.34, { segments: 12 });
    }
    // rows of lit ports
    for (const [lat, n] of [
      [21, 54],
      [-9, 40],
      [47, 30],
    ] as const) {
      const y = CY + R * Math.sin(lat * DEG);
      const r = R * Math.cos(lat * DEG) + 0.02;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const p = polar(r, a, y);
        b.add(new THREE.BoxGeometry(0.9, 0.5, 0.06), (i * 7) % 5 < 2 ? M.lightWarm : M.consoleTop, transform(p.x, p.y, p.z, a, -lat * DEG), K);
      }
    }
    // pole turret
    b.sphere(M.hullDark, 3.4, 0, CY + R - 0.9, 0, { scale: [1, 0.55, 1], segments: 28, collide: false });
    b.cyl(M.steel, 0.55, 0.75, 2.6, 0, CY + R + 0.6, 0, { collide: false, segments: 16 });
    // twelve telescopic landing struts
    for (let i = 0; i < 12; i++) {
      const a = 15 * DEG + i * 30 * DEG;
      const top = polar(16.5, a, under(16.5) + 0.25);
      const foot = polar(25.2, a, 0.55);
      const mid = top.clone().lerp(foot, 0.52);
      b.rod(M.strut, top, mid, 0.5, { segments: 14 });
      b.rod(M.chrome, mid, foot, 0.33, { segments: 14 });
      b.sphere(M.trim, 0.55, foot.x, foot.y, foot.z, { segments: 12, collide: false });
      b.cyl(M.strut, 1.25, 1.55, 0.3, foot.x, 0, foot.z, { segments: 20, collide: false });
      const fair = polar(15.9, a, under(15.9) - 0.2);
      b.sphere(M.hullDark, 1.5, fair.x, fair.y, fair.z, { scale: [1, 0.5, 1], segments: 16, collide: false });
      b.collider(new THREE.CylinderGeometry(0.6, 0.6, mid.distanceTo(foot) + 0.4, 6), new THREE.Matrix4().compose(mid.clone().lerp(foot, 0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), foot.clone().sub(mid).normalize()), V(1, 1, 1)));
    }
    // ground lock, closed
    b.cyl(M.trim, 3.2, 2.8, 0.6, 0, under(3) - 0.5, 0, { segments: 32, collide: false });
    b.cyl(M.lightCyan, 2.6, 2.6, 0.03, 0, under(3) - 0.52, 0, { segments: 32, collide: false });
    b.collider(new THREE.SphereGeometry(R, 16, 12), transform(0, CY, 0));
  });
  const lo = proto(c, "kaulquappeLo", (pc) => {
    hull(pc, 40, 24);
    for (let i = 0; i < 12; i++) {
      const a = 15 * DEG + i * 30 * DEG;
      const top = polar(16.5, a, under(16.5) + 0.25);
      const foot = polar(25.2, a, 0.55);
      pc.b.rod(pc.M.strut, top, foot, 0.45, { segments: 6, collide: false });
    }
  });
  return { hi, lo };
}

/** A service tower beside a boat: a lattice of girders with a lift and walkways out to the hull. */
function towerProto(c: GCtx) {
  return proto(c, "serviceTower", (pc) => {
    const { b, M, G } = pc;
    const h = 46;
    for (const dx of [-2.5, 2.5]) for (const dz of [-2.5, 2.5]) b.block(G.girder, 0.5, h, 0.5, dx, 0, dz, 0, { uvScale: 3 });
    for (let y = 0; y < h; y += 4) {
      for (const [ax, az, len, ry] of [
        [0, -2.5, 5, 0],
        [0, 2.5, 5, 0],
        [-2.5, 0, 5, Math.PI / 2],
        [2.5, 0, 5, Math.PI / 2],
      ] as const) {
        b.block(G.girder, len, 0.3, 0.3, ax, y + 3.7, az, ry, K);
        const p0 = V(ax - (ry ? 0 : 2.4), y, az - (ry ? 2.4 : 0));
        const p1 = V(ax + (ry ? 0 : 2.4), y + 3.8, az + (ry ? 2.4 : 0));
        b.rod(G.girder, p0, p1, 0.08, { segments: 5 });
      }
    }
    b.block(M.paintYellow, 2.4, 2.8, 2.4, 0, 18, 0, 0, K);
    b.add(new THREE.BoxGeometry(2.2, 2.6, 0.02), M.glass, transform(0, 19.4, 1.21), K);
    for (const yy of [17, 31]) {
      b.block(M.deck, 6, 0.25, 6, 0, yy, 0, 0, K);
      b.block(M.deck, 2.4, 0.25, 12, 0, yy, 8.5, 0, K);
      railing(pc, V(-1.2, yy + 0.25, 3), V(-1.2, yy + 0.25, 14.5));
      railing(pc, V(1.2, yy + 0.25, 3), V(1.2, yy + 0.25, 14.5));
      b.block(M.lightWarm, 0.08, 0.05, 11, -1.1, yy + 0.25, 8.5, 0, K);
    }
    b.block(M.lightRed, 0.4, 0.4, 0.4, 0, h, 0, 0, K);
    b.collider(new THREE.BoxGeometry(5.5, h, 5.5), transform(0, h / 2, 0));
  });
}

function buildBay(c: GCtx, k: number) {
  const { b, M, G } = c;
  const a0 = k * SPAN;
  const a1 = (k + 1) * SPAN;
  const am = (a0 + a1) / 2;
  const rf = liningAt(Y) + 0.6;
  const rc = liningAt(Y + H) + 0.6;
  ringFloor(c, Y, CORE + 0.5, rf, a0, a1);
  ringCeiling(c, Y + H, CORE + 1, rc, a0, a1, { girderEvery: 5 * DEG, girderH: 3, ringEvery: 30 });
  liningBand(c, Y - 0.7, Y + H + 1.3, a0, a1, { ribEvery: 4 * DEG, ribDepth: 1.6 });
  // core wall with this bay's door
  drum(c, CORE + 0.75, 0.5, Y, Y + H, a0, a1, G.bulkhead, [DOORS[k]!]);
  // the bulkhead at this bay's start, with its gate (the next bay builds the other one)
  for (const a of [a0, a1]) {
    const own = a === a0;
    const face = own ? 0.4 : -0.4;
    const off = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(face);
    const seg = (r0: number, r1: number, y0: number, y1: number) => {
      const p0 = polar(r0, a, y0).add(off);
      const p1 = polar(r1, a, y0).add(off);
      wall(c, p0, p1, y1 - y0, 0.8, G.bulkhead);
    };
    seg(CORE + 1, GATE.r0, Y, Y + H);
    seg(GATE.r0, GATE.r1, Y + GATE.h, Y + H);
    seg(GATE.r1, liningAt(Y + H) + 1, Y, Y + H);
    // the gate's frame and its warning edge
    for (const r of [GATE.r0, GATE.r1]) {
      const p = polar(r, a, Y).add(off.clone().multiplyScalar(1.6));
      b.block(M.hazard, 1.2, GATE.h, 0.4, p.x, Y, p.z, a + Math.PI / 2, { uv: "world", uvScale: 1, collide: false });
    }
    const pm = polar((GATE.r0 + GATE.r1) / 2, a, Y + GATE.h).add(off.clone().multiplyScalar(1.6));
    b.block(M.hazard, 0.4, 1.2, GATE.r1 - GATE.r0, pm.x, Y + GATE.h - 1.2, pm.z, a, { uv: "world", uvScale: 1, collide: false });
    // pilasters up the bulkhead
    for (let r = CORE + 12; r < liningAt(Y + H) - 6; r += 22) {
      if (r > GATE.r0 - 3 && r < GATE.r1 + 3) continue;
      const p = polar(r, a, Y).add(off.clone().multiplyScalar(1.8));
      b.block(G.girder, 1.2, H, 1.0, p.x, Y, p.z, a, { collide: false, uvScale: 3 });
      b.block(M.lightCool, 0.3, 14, 0.05, p.x + off.x * 1.4, Y + 8, p.z + off.z * 1.4, a, K);
    }
    sign(c, "TOR", "Durchfahrt Beiboote", polar((GATE.r0 + GATE.r1) / 2, a, Y + GATE.h + 3).add(off.clone().multiplyScalar(2.5)), own ? a - Math.PI / 2 : a + Math.PI / 2, 12, "warn");
  }
  // the boat on its pad, ramp side toward the core
  const p = polar(BOAT_R, am, Y);
  b.at(p.x, Y, p.z, 0, () => {
    b.add(arcSlab(0, 27, 0, TAU, 0, 0.05, 96), M.hangarDeck, undefined, { uvScale: 5 });
    b.add(arcSlab(27, 28, 0, TAU, 0, 0.06, 96), M.trim, undefined, K);
    b.add(arcSlab(28, 28.6, 0, TAU, 0, 0.02, 96), M.paintYellow, undefined, K);
    for (let i = 0; i < 36; i++) {
      const q = polar(27.5, i * 10 * DEG, 0.06);
      b.add(new THREE.BoxGeometry(0.7, 0.02, 0.2), M.lightCyan, transform(q.x, q.y, q.z, i * 10 * DEG), K);
    }
  });
  const { hi, lo } = boatProtos(c);
  place(c, `boat${k}`, [{ proto: hi, maxDistance: 380 }, { proto: lo, maxDistance: 1400 }], [transform(p.x, Y, p.z, am + Math.PI)]);
  const tp = polar(BOAT_R - 20, am + 13 * DEG, Y);
  place(c, `tower${k}`, [{ proto: towerProto(c), maxDistance: 600 }], [transform(tp.x, Y, tp.z, am + Math.PI / 2 + 0.4)]);
  // the launch lock in the hull behind the boat
  const lockY = Y + 34;
  const lm = onLining(lockY, am, 0.6);
  b.add(new THREE.BoxGeometry(70, 64, 0.8), G.bulkhead, lm, { collide: false, uvScale: 5 });
  for (const x of [-17.5, 0, 17.5]) b.add(new THREE.BoxGeometry(0.6, 64, 0.3), M.trim, lm.clone().multiply(transform(x, 0, 0.5)), K);
  for (const [dx, dy, w, h] of [
    [0, 32.4, 71, 1.2],
    [0, -32.4, 71, 1.2],
    [-35.4, 0, 1.2, 66],
    [35.4, 0, 1.2, 66],
  ] as const) {
    b.add(new THREE.BoxGeometry(w, h, 0.5), M.hazard, lm.clone().multiply(transform(dx, dy, 0.4)), { collide: false, uvScale: 1.5 });
  }
  c.kit.signs.plate(b, `STARTSCHLEUSE ${k + 1}`, "Kaulquappe · 60 m", lm.clone().multiply(transform(0, 36, 0.6)), 14, "warn");
  // floor: the lane out, the boat's number, cargo and a control booth
  radialLine(c, am - 2.5 * DEG, CORE + 4, BOAT_R - 30, Y, 0.4);
  radialLine(c, am + 2.5 * DEG, CORE + 4, BOAT_R - 30, Y, 0.4);
  floorLine(c, GATE.r0 - 6, Y, 0.3, a0 + 1 * DEG, a1 - 1 * DEG, M.paintWhite);
  const cs = polar(110, am - 18 * DEG, Y);
  crateStack(c, c.rng, cs.x, Y, cs.z, am, 7);
  const cs2 = polar(132, am + 20 * DEG, Y);
  crateStack(c, c.rng, cs2.x, Y, cs2.z, am + 1, 5);
  const bp = polar(70, am + 16 * DEG, Y);
  b.at(bp.x, Y, bp.z, am + Math.PI, () => {
    b.add(rounded(8, 3.4, 5, 0.3), M.shell, transform(0, 1.7, 0), { uv: "keep" });
    b.add(new THREE.BoxGeometry(7.4, 1.6, 0.06), M.glassDark, transform(0, 2.3, 2.5), K);
    b.block(M.lightCyan, 7.6, 0.06, 0.06, 0, 3.0, 2.52, 0, K);
    b.block(M.gunmetal, 8.2, 0.3, 5.2, 0, 3.4, 0, 0, K);
    c.kit.signs.plate(b, "HANGARLEITSTAND", "", transform(0, 3.9, 2.55), 4);
  });
  sign(c, `HANGAR ${k + 1}  ·  KAULQUAPPE K-${k + 1}`, "Deck 14–17 · Beiboothangar", polar(CORE + 1.05, am, Y + 6.5), am, 8);
  // lamps: floods from the ceiling over the boat, and along the lane
  for (const r of [70, 140, BOAT_R, BOAT_R + 50]) {
    for (const s of [-1, 1]) lamp(c, polar(r, am + s * 12 * DEG, Y + H - 4), { color: COOL, intensity: 3200, distance: 95 });
  }
  lamp(c, polar(CORE + 6, am, Y + 4), { color: WARM, intensity: 120, distance: 18 });
  return finish(c, bayId(k));
}
