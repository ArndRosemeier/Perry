import * as THREE from "three";
import { arcSlab, floorDisc } from "../../engine/builder";
import type { CellSpec } from "../../engine/cells";
import { OUTSIDE } from "../../engine/cells";
import { crate, crateStack, railing } from "../props";
import { serviceCar, shift } from "../vehicles";
import { LOCK, SHAFT_R, SHAFT_WALL, STOPS } from "./layout";
import { COOL, DEG, type GCtx, K, TAU, V, WARM, box, finish, floorLine, lamp, place, polar, proto, radialLine, sign, transform } from "./parts";
import { SHAFT_FOOT } from "./shaft";

const Y = LOCK.y;
const RI = LOCK.rIn;
const RO = LOCK.rOut;
const TOP = SHAFT_FOOT;
const HALF = LOCK.doorHalf;
const DH = LOCK.doorH;

/**
 * The ground lock under the lower pole: a drum hall 76 m across and 35 m high, its floor 12 m
 * over the apron. The boarding ramp comes up through an 8 m thick wall into it; Shifts and
 * cargo stand ready, a bridge crane runs over it, and the main shaft rises from the middle of
 * its floor (the cutaway's decks 1 and 2: cargo holds, Shifts, ground locks).
 */
export function lockSpec(make: (area: string, seed: number) => GCtx): CellSpec {
  const zIn = Math.sqrt(RI * RI - HALF * HALF);
  return {
    id: "lock",
    boxes: [box(0, (Y + TOP) / 2, 0, RO * 2 + 1, TOP - Y + 1, RO * 2 + 1)],
    contains: (p) => Math.hypot(p.x, p.z) < RI + 0.2 || (Math.abs(p.x) < HALF && p.z > 0 && p.z < RO + 0.3 && p.y < Y + DH + 0.5),
    portals: [{ to: OUTSIDE, corners: [V(-HALF, Y, RO), V(HALF, Y, RO), V(HALF, Y + DH, RO), V(-HALF, Y + DH, RO)] }],
    build: () => buildLock(make("lock", 1101), zIn),
  };
}

function buildLock(c: GCtx, zIn: number) {
  const { b, M, G } = c;
  // --- floor, with the field's ring in the middle ---
  b.add(floorDisc(RI + 0.3, Y, 0.8, []), G.bigDeck, undefined, { uvScale: 6 });
  b.add(arcSlab(SHAFT_R - 0.1, SHAFT_R + 0.35, 0, TAU, Y, Y + 0.03, 96), M.trim, undefined, K);
  b.add(arcSlab(SHAFT_R + 0.05, SHAFT_R + 0.2, 0, TAU, Y + 0.03, Y + 0.045, 96), M.lightCyan, undefined, K);
  b.add(arcSlab(0, SHAFT_R - 0.1, 0, TAU, Y + 0.005, Y + 0.02, 64), M.consoleTop, undefined, K);
  floorLine(c, SHAFT_R + 1.4, Y, 0.3, 0, TAU, M.hazard);
  floorLine(c, 14, Y, 0.25, 0, TAU);
  floorLine(c, 30, Y, 0.25, 0, TAU);
  // a lane from the lock to the shaft
  for (const s of [-1, 1]) radialLine(c, s * 0.12, SHAFT_R + 2, RI, Y, 0.25, M.paintWhite);
  for (let i = 0; i < 12; i++) radialLine(c, (i * 30 + 15) * DEG, 14, 30, Y, 0.18);

  // --- drum wall with pilasters, and the lock's passage out through it ---
  const gap = Math.asin(HALF / RI);
  const g = arcSlab(RI, RI + 0.6, gap, TAU - gap, Y, TOP, 120);
  b.add(g, G.bulkhead, undefined, { uvScale: 4 });
  for (let i = 0; i < 24; i++) {
    const a = (i * 15 + 7.5) * DEG;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < gap + 3 * DEG) continue;
    const p = polar(RI - 0.5, a, 0);
    b.block(G.girder, 1.0, TOP - Y, 1.0, p.x, Y, p.z, a, { collide: false, uvScale: 3 });
    const q = polar(RI - 1.02, a, 0);
    b.block(M.lightCool, 0.16, 8, 0.04, q.x, Y + 6, q.z, a, K);
  }
  // a gallery round the wall at 22 m, with its railing
  b.add(arcSlab(RI - 4, RI, gap + 2 * DEG, TAU - gap - 2 * DEG, Y + 9.6, Y + 10, 120), M.deck, undefined, { uvScale: 3 });
  b.add(arcSlab(RI - 4, RI - 3.9, gap + 2 * DEG, TAU - gap - 2 * DEG, Y + 9.0, Y + 9.6, 120), M.trim, undefined, K);
  for (let i = 0; i < 36; i++) {
    const a0 = gap + 2 * DEG + ((TAU - 2 * gap - 4 * DEG) * i) / 36;
    const a1 = gap + 2 * DEG + ((TAU - 2 * gap - 4 * DEG) * (i + 1)) / 36;
    railing(c, polar(RI - 3.95, a0, Y + 10), polar(RI - 3.95, a1, Y + 10));
    if (i % 3 === 0) b.rod(G.girder, polar(RI - 3.6, a0, Y + 9.6), polar(RI - 0.4, a0, Y + 6.5), 0.16, { segments: 8 });
  }
  // the wall above the doorway
  b.add(arcSlab(RI, RI + 0.6, -gap, gap, Y + DH, TOP, 12), G.bulkhead, undefined, { uvScale: 4 });
  // the passage: walls, roof, the lock's two great leaves drawn back into the sides
  for (const s of [-1, 1]) {
    b.block(G.bulkhead, 1, DH, RO - zIn + 0.6, s * (HALF + 0.5), Y, (zIn + RO) / 2, 0, { uvScale: 4 });
    b.block(M.hazard, 0.12, DH, 0.6, s * (HALF - 0.06), Y, RO - 1.2, 0, { uv: "keep", uvScale: 1, collide: false });
    // frames standing 10 cm proud of the passage walls
    b.block(M.trim, 0.6, DH + 0.6, 0.8, s * (HALF + 0.2), Y, RO - 0.4, 0, K);
    b.block(M.trim, 0.6, DH + 0.6, 0.8, s * (HALF + 0.2), Y, zIn + 0.2, 0, K);
    for (let k = 0; k < 4; k++) b.block(M.lightWarm, 0.06, 0.12, RO - zIn - 3, s * (HALF - 0.03), Y + 2.5 + k * 3, (zIn + RO) / 2, 0, K);
  }
  b.block(G.bulkhead, HALF * 2 + 2, 1.2, RO - zIn + 0.6, 0, Y + DH, (zIn + RO) / 2, 0, { uvScale: 4 });
  b.block(M.trim, HALF * 2, 0.4, 0.6, 0, Y + DH - 0.4, RO - 0.3, 0, K);
  b.block(G.bigDeck, HALF * 2, 0.8, RO - zIn + 0.4, 0, Y - 0.8, (zIn + RO) / 2, 0, { uvScale: 6 });
  // door tracks across the floor and the threshold
  for (const z of [RO - 2.2, RO - 0.9]) b.block(M.steel, HALF * 2, 0.02, 0.24, 0, Y, z, 0, K);
  b.block(M.hazard, HALF * 2, 0.02, 0.8, 0, Y, RO - 0.4, 0, { ...K, uv: "world" });
  sign(c, "TERRANIA  ·  BODENSCHLEUSE 1", "Schlachtschiff der STARDUST-Klasse", V(0, Y + DH + 2.4, zIn - 0.6), Math.PI, 9);
  sign(c, "TERRANIA  ·  BODENSCHLEUSE 1", "Schlachtschiff der STARDUST-Klasse", V(0, Y + DH + 2.4, RO + 0.05), 0, 9);

  // --- ceiling: the floor of the cargo hold above, on girders, with the shaft's mouth ---
  b.add(floorDisc(RI + 0.6, TOP + 1.2, 1.2, [{ kind: "circle", x: 0, z: 0, r: SHAFT_R }]), M.ceiling, undefined, { uvScale: 4 });
  for (let i = 0; i < 16; i++) {
    const a = i * 22.5 * DEG;
    const p = polar((SHAFT_R + 2 + RI) / 2, a, 0);
    b.add(new THREE.BoxGeometry(0.3, 2.2, RI - SHAFT_R - 2), G.girder, transform(p.x, TOP - 1.1, p.z, a), { collide: false, uvScale: 3 });
    b.add(new THREE.BoxGeometry(1.0, 0.18, RI - SHAFT_R - 2), G.girder, transform(p.x, TOP - 2.1, p.z, a), { collide: false, uvScale: 3 });
    const q = polar((SHAFT_R + 4 + RI) / 2, a + 11.25 * DEG, 0);
    b.add(new THREE.BoxGeometry(1.4, 0.3, RI - SHAFT_R - 8), M.trim, transform(q.x, TOP - 0.15, q.z, a + 11.25 * DEG), K);
    b.add(new THREE.BoxGeometry(1.1, 0.04, RI - SHAFT_R - 9), M.lightCool, transform(q.x, TOP - 0.31, q.z, a + 11.25 * DEG), K);
  }
  for (const r of [16, 28]) b.add(arcSlab(r - 0.15, r + 0.15, 0, TAU, TOP - 2.2, TOP, 96), G.girder, undefined, { collide: false, uv: "keep" });
  // collar of the shaft's mouth
  b.add(arcSlab(SHAFT_R, SHAFT_R + SHAFT_WALL + 1.2, 0, TAU, TOP - 1.6, TOP, 64), M.trim, undefined, { uv: "keep" });
  b.add(arcSlab(SHAFT_R + 0.2, SHAFT_R + 0.6, 0, TAU, TOP - 1.66, TOP - 1.6, 64), M.lightCyan, undefined, K);
  sign(c, "HAUPTSCHACHT", "Antigrav · alle Decks", V(0, TOP - 3.2, SHAFT_R + SHAFT_WALL + 1.3), 0, 4);
  sign(c, "HAUPTSCHACHT", "Antigrav · alle Decks", V(0, TOP - 3.2, -SHAFT_R - SHAFT_WALL - 1.3), Math.PI, 4);

  // --- a deck directory on a stand facing the lock ---
  b.at(0, Y, 10, 0, () => {
    b.block(M.gunmetal, 3.6, 0.2, 0.6, 0, 0, 0, 0, K);
    b.block(M.gunmetal, 0.25, 4.6, 0.25, -1.5, 0, 0, 0);
    b.block(M.gunmetal, 0.25, 4.6, 0.25, 1.5, 0, 0, 0);
    b.block(M.consoleTop, 3.4, 3.8, 0.12, 0, 0.9, 0, 0, K);
  });
  STOPS.forEach((s, i) => sign(c, `${i}  ·  DECK ${s.deck}`, s.name, V(0, Y + 4.35 - i * 0.43, 10.08), 0, 1.7, "door"));

  // --- Shifts in a row, ready to drive out ---
  const shiftP = proto(c, "shift", (pc) => {
    shift(pc);
    pc.b.collider(new THREE.BoxGeometry(3.6, 2.6, 7.4), transform(0, 1.3, 0));
  });
  const ms: THREE.Matrix4[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (-115 + i * 15) * DEG;
    const p = polar(25, a, Y);
    ms.push(transform(p.x, Y, p.z, a + Math.PI));
  }
  place(c, "shifts", [{ proto: shiftP, maxDistance: 400 }], ms);
  for (let i = 0; i < 5; i++) {
    const a = (-115 + i * 15) * DEG;
    floorLine(c, 25, Y, 9, a - 4 * DEG, a + 4 * DEG, M.paintWhite);
    const p = polar(25, a, Y + 0.02);
    b.add(new THREE.BoxGeometry(4.2, 0.012, 7.8), G.bigDeck, transform(p.x, Y + 0.022, p.z, a), K);
  }

  // --- cargo on the other side, and service cars ---
  crateStack(c, c.rng, -20, Y, -14, 0.4, 6);
  crateStack(c, c.rng, -26, Y, -4, 1.2, 5);
  crateStack(c, c.rng, -14, Y, -24, 2.1, 6);
  crateStack(c, c.rng, 22, Y, -16, -0.7, 5);
  crateStack(c, c.rng, 27, Y, -2, -1.4, 4);
  for (let i = 0; i < 4; i++) crate(c, 10 + i * 2.6, Y, -30 + i * 0.5, 0.2, 2.4, 2.4, 6, i % 2 ? M.crateBlue : M.crate);
  b.at(12, Y, 18, 2.4, () => serviceCar(c, true));
  b.at(-11, Y, 20, -2.0, () => serviceCar(c));

  // --- a bridge crane on rails across the hall ---
  const railY = TOP - 4;
  for (const z of [-22, 22]) {
    const half = Math.sqrt(RI * RI - z * z);
    b.block(G.girder, half * 2, 1.2, 0.9, 0, railY, z, 0, { collide: false, uvScale: 3 });
    b.block(M.steel, half * 2, 0.15, 0.3, 0, railY + 1.2, z, 0, K);
  }
  const bx = -8;
  b.block(M.paintYellow, 2.2, 1.6, 46, bx, railY + 1.35, 0, 0, K);
  b.block(M.trim, 2.4, 0.2, 46, bx, railY + 1.25, 0, 0, K);
  b.block(M.paintYellow, 3.2, 1.4, 4, bx, railY - 0.1, 6, 0, K);
  for (const dz of [-0.6, 0.6]) b.rod(M.steel, V(bx + 0.4, railY - 0.1, 6 + dz), V(bx + 0.4, Y + 7, 6 + dz), 0.03, { segments: 6 });
  b.block(M.paintYellow, 1.4, 1.2, 1.6, bx + 0.4, Y + 5.8, 6, 0, K);
  b.rod(M.steel, V(bx + 0.4, Y + 5.8, 6), V(bx + 0.4, Y + 5.0, 6), 0.12, { segments: 10 });
  b.block(M.hazard, 1.0, 0.3, 0.3, bx + 0.4, Y + 4.7, 6, 0, { ...K, uv: "world" });

  // --- lamps ---
  for (let i = 0; i < 8; i++) lamp(c, polar(18, i * 45 * DEG, TOP - 2.5), { color: COOL, intensity: 260, distance: 36 });
  for (let i = 0; i < 12; i++) lamp(c, polar(33, (i * 30 + 15) * DEG, Y + 8), { color: WARM, intensity: 90, distance: 20 });
  lamp(c, V(0, Y + 9, RO - 2), { color: WARM, intensity: 160, distance: 26 });
  lamp(c, V(0, Y + 6, 0), { color: 0x62e8ff, intensity: 50, distance: 16 });
  return finish(c, "lock");
}
