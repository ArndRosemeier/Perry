import * as THREE from "three";
import { arcSlab } from "../../engine/builder";
import type { CellSpec } from "../../engine/cells";
import { railing, rounded } from "../props";
import { spaceJet } from "../vehicles";
import { liningAt, stop } from "./layout";
import {
  COOL,
  DEG,
  type GCtx,
  K,
  TAU,
  V,
  box,
  chunk,
  finish,
  floorLine,
  lamp,
  materialOf,
  onLining,
  place,
  polar,
  proto,
  radialLine,
  ringHall,
  sign,
  transform,
} from "./parts";
import { lobby, lobbyPortals } from "./shaft";

const S = stop("jets");
const Y = S.y;
const H = 16;
const CORE = 14;
const LOBBY_H = 4.6;
const RING = 104;
const COUNT = 14;
const DOORS = [0, 90, 180, 270].map((d) => ({ a: d * DEG, w: 4.6, h: 3.8 }));

/**
 * Deck 4: one of the two Space-Jet hangars of the cutaway (14 of the 28 jets stand here). A
 * ring hall round the core, 400 m across and 16 m high; every jet stands on its own pad, its
 * ramp toward the core, and has its own launch lock in the hull behind it.
 */
export function jetsSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  return [
    {
      id: "jets:lobby",
      boxes: [box(0, Y + LOBBY_H / 2, 0, CORE * 2 + 1, LOBBY_H + 0.4, CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < CORE + 0.5,
      portals: lobbyPortals(() => "jets", CORE, Y, DOORS),
      build: () => {
        const c = make("jets", 2201);
        lobby(c, S, CORE, LOBBY_H, DOORS);
        return finish(c, "jets:lobby");
      },
    },
    {
      id: "jets",
      boxes: [box(0, Y + H / 2, 0, 470, H + 2, 470)],
      contains: (p) => Math.hypot(p.x, p.z) >= CORE + 0.5,
      portals: [],
      build: () => buildJets(make("jets", 2202)),
    },
  ];
}

function padProto(c: GCtx) {
  return proto(c, "jetPad", (pc) => {
    const { b, M, G } = pc;
    // the pad: a turntable plate in a ring, lights round its edge
    b.add(arcSlab(0, 18.5, 0, TAU, 0, 0.05, 96), M.hangarDeck, undefined, { uvScale: 4 });
    b.add(arcSlab(18.5, 19.2, 0, TAU, 0, 0.06, 96), M.trim, undefined, K);
    b.add(arcSlab(19.2, 19.7, 0, TAU, 0, 0.02, 96), M.paintYellow, undefined, K);
    b.add(arcSlab(6.0, 6.25, 0, TAU, 0.05, 0.06, 64), M.trim, undefined, K);
    for (let i = 0; i < 24; i++) {
      const p = polar(18.85, (i * 15) * DEG, 0.06);
      b.add(new THREE.BoxGeometry(0.5, 0.02, 0.18), M.lightCyan, transform(p.x, p.y, p.z, i * 15 * DEG), K);
    }
    // a mobile work platform on the left of the ramp
    b.at(-9.5, 0, 9, 0.5, () => {
      for (const dx of [-1.1, 1.1]) for (const dz of [-1.6, 1.6]) b.block(M.paintYellow, 0.16, 5.2, 0.16, dx, 0.5, dz, 0, K);
      b.block(M.paintYellow, 2.6, 0.18, 3.6, 0, 5.6, 0, 0, K);
      b.block(M.deck, 2.5, 0.06, 3.5, 0, 5.78, 0, 0, K);
      b.block(M.paintYellow, 2.8, 0.25, 3.8, 0, 0.35, 0, 0, K);
      for (const dx of [-1.2, 1.2]) for (const dz of [-1.7, 1.7]) b.cyl(M.rubber, 0.22, 0.22, 0.3, dx, 0, dz, { collide: false, segments: 12 });
      railing(pc, V(-1.25, 5.84, -1.75), V(1.25, 5.84, -1.75));
      railing(pc, V(-1.25, 5.84, -1.75), V(-1.25, 5.84, 1.75));
      railing(pc, V(1.25, 5.84, -1.75), V(1.25, 5.84, 1.75));
      // stair up its back
      for (let k = 0; k < 14; k++) b.block(M.steel, 1.0, 0.05, 0.3, 1.9, 0.6 + k * 0.37, -1.4 + k * 0.2, 0, K);
      b.rod(M.paintYellow, V(1.4, 0.5, -1.6), V(1.4, 5.7, 1.2), 0.06, { segments: 6 });
      b.rod(M.paintYellow, V(2.4, 0.5, -1.6), V(2.4, 5.7, 1.2), 0.06, { segments: 6 });
      b.collider(new THREE.BoxGeometry(2.8, 6, 3.8), transform(0, 3, 0));
    });
    // a fuel and power column with its hose to the jet
    b.at(10, 0, 7.5, -0.6, () => {
      b.add(rounded(1.4, 2.4, 0.9, 0.12), G.machine, transform(0, 1.2, 0), K);
      b.add(rounded(1.2, 0.5, 0.05, 0.03), M.consoleTop, transform(0, 1.8, 0.46), K);
      pc.kit.screens.quad(b, 1.05, 0.4, transform(0, 1.8, 0.49), 5);
      b.block(M.paintOrange, 1.42, 0.12, 0.92, 0, 2.4, 0, 0, K);
      b.rod(M.rubber, V(0, 1.4, 0.45), V(-0.6, 0.15, 2.5), 0.08, { segments: 8 });
      b.rod(M.rubber, V(-0.6, 0.15, 2.5), V(-3.6, 0.15, 3.5), 0.08, { segments: 8 });
      b.rod(M.rubber, V(-3.6, 0.15, 3.5), V(-4.6, 3.6, 2.6), 0.08, { segments: 8 });
      b.collider(new THREE.BoxGeometry(1.5, 2.6, 1.0), transform(0, 1.3, 0));
    });
    // a tool cart
    b.at(-7, 0, -12, 1.1, () => {
      b.add(rounded(1.6, 0.9, 0.8, 0.06), M.paintRed, transform(0, 0.7, 0), K);
      b.add(rounded(1.65, 0.06, 0.85, 0.02), M.gunmetal, transform(0, 1.18, 0), K);
      for (const dx of [-0.6, 0.6]) for (const dz of [-0.3, 0.3]) b.cyl(M.rubber, 0.1, 0.1, 0.12, dx, 0.12, dz, { collide: false, segments: 10 });
      for (let k = 0; k < 4; k++) b.block(M.gunmetal, 1.4, 0.02, 0.01, 0, 0.4 + k * 0.17, 0.405, 0, K);
      b.collider(new THREE.BoxGeometry(1.6, 1.2, 0.8), transform(0, 0.6, 0));
    });
  });
}

function jetProtos(c: GCtx) {
  const hi = proto(c, "jet30", (pc) => {
    spaceJet(pc, 30);
    // the hull overhead, the struts and the lowered ramp are solid; the space under the hull is free
    pc.b.collider(new THREE.CylinderGeometry(15, 13, 6.2, 24), transform(0, 7.6, 0));
    for (let i = 0; i < 4; i++) {
      const p = polar(9.6, 45 * DEG + i * 90 * DEG, 0);
      pc.b.collider(new THREE.CylinderGeometry(0.7, 0.7, 4.6, 8), transform(p.x, 2.3, p.z));
    }
    pc.b.collider(new THREE.BoxGeometry(3, 2.5, 11), transform(0, 1.6, 7.5));
  });
  const hull = materialOf(hi.group, "jetHull") ?? c.M.white;
  const rim = materialOf(hi.group, "jetRim") ?? c.M.trim;
  const glass = materialOf(hi.group, "glass") ?? c.M.glassDark;
  const lo = proto(c, "jet30lo", (pc) => {
    const { b } = pc;
    // far away: the same silhouette in a few hundred triangles
    const prof = [V(0, 4.4, 0), V(6, 4.0, 0), V(15, 6.2, 0), V(14.2, 8.4, 0), V(7, 10.2, 0), V(4.2, 10.6, 0)].map((p) => new THREE.Vector2(p.x, p.y));
    b.add(new THREE.LatheGeometry(prof, 32), hull, undefined, { uv: "keep", collide: false });
    b.add(new THREE.CylinderGeometry(15.15, 15.15, 0.8, 32, 1, true), rim, transform(0, 6.4, 0), K);
    b.add(new THREE.SphereGeometry(4.2, 16, 8, 0, TAU, 0, Math.PI / 2), glass, transform(0, 10.4, 0), K);
    for (let i = 0; i < 4; i++) {
      const p = polar(9.6, 45 * DEG + i * 90 * DEG, 0);
      b.add(new THREE.CylinderGeometry(0.35, 0.45, 4.6, 6), pc.M.strut, transform(p.x, 2.3, p.z), K);
    }
  });
  return { hi, lo };
}

function buildJets(c: GCtx) {
  const { M, G } = c;
  ringHall(c, { y: Y, h: H, rCore: CORE, doors: DOORS, sectors: 10 });
  const pads: THREE.Matrix4[] = [];
  const jets: THREE.Matrix4[] = [];
  for (let i = 0; i < COUNT; i++) {
    const a = ((i + 0.5) * TAU) / COUNT;
    const p = polar(RING, a, Y);
    const m = transform(p.x, Y, p.z, a + Math.PI);
    pads.push(m);
    jets.push(m);
    const cc = chunk(c);
    // the lane from the pad to the hull's launch lock, and the lock itself
    radialLine(cc, a - 0.9 * DEG, RING + 20, liningAt(Y) - 4, Y, 0.3);
    radialLine(cc, a + 0.9 * DEG, RING + 20, liningAt(Y) - 4, Y, 0.3);
    radialLine(cc, a, CORE + 8, RING - 21, Y, 0.18, M.paintWhite);
    const hatchY = Y + 8;
    const hm = onLining(hatchY, a, 0.5);
    cc.b.add(new THREE.BoxGeometry(32, 13.5, 0.6), G.bulkhead, hm, { collide: false, uvScale: 4 });
    for (const [dx, dy, w, h] of [
      [0, 7, 33, 0.5],
      [0, -7, 33, 0.5],
      [-16.4, 0, 0.5, 14],
      [16.4, 0, 0.5, 14],
    ] as const) {
      cc.b.add(new THREE.BoxGeometry(w, h, 0.4), M.hazard, hm.clone().multiply(transform(dx, dy, 0.35)), { collide: false, uvScale: 1 });
    }
    cc.b.add(new THREE.BoxGeometry(0.2, 13, 0.1), M.lightAmber, hm.clone().multiply(transform(0, 0, 0.36)), K);
    cc.kit.signs.plate(cc.b, "STARTSCHLEUSE", `Space-Jet ${i + 1}`, hm.clone().multiply(transform(0, 8.4, 0.5)), 7, "warn");
    // a gantry crane over the pad, on two rails from the ceiling
    for (const s of [-1, 1]) {
      const q0 = polar(RING - 24, a + s * 11 * DEG, Y + H - 2);
      const q1 = polar(RING + 24, a + s * 11 * DEG, Y + H - 2);
      cc.b.rod(G.girder, q0, q1, 0.35, { segments: 6 });
    }
    lamp(c, polar(RING, a, Y + H - 2.5), { color: COOL, intensity: 700, distance: 46 });
    lamp(c, polar(RING + 40, a, Y + H - 2.5), { color: COOL, intensity: 500, distance: 40 });
  }
  const pad = padProto(c);
  place(c, "jetPads", [{ proto: pad, maxDistance: 260 }], pads);
  const { hi, lo } = jetProtos(c);
  place(c, "spaceJets", [{ proto: hi, maxDistance: 150 }, { proto: lo, maxDistance: 900 }], jets);
  // painted rings and the deck's name
  floorLine(c, CORE + 6, Y, 0.3, 0, TAU);
  floorLine(c, RING - 24, Y, 0.25, 0, TAU, M.paintWhite);
  floorLine(c, RING + 24, Y, 0.25, 0, TAU, M.paintWhite);
  for (const d of DOORS) sign(c, "DECK 4  ·  SPACE-JET-HANGAR", "Hangar A · 14 Space-Jets", polar(CORE + 1.05, d.a, Y + 5.4), d.a, 6);
  for (let i = 0; i < 12; i++) lamp(c, polar(CORE + 10, (i * 30 + 15) * DEG, Y + H - 2.5), { color: COOL, intensity: 400, distance: 34 });
  return finish(c, "jets");
}
