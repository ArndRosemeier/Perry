import * as THREE from "three";
import { DEG, TAU, arcSlab, cylinderUv, floorDisc, polar, scaleUv, sphereZone, transform } from "../../engine/builder";
import { Rng } from "../../engine/rng";
import { canvas, texture } from "../../engine/textures";
import type { Ctx } from "../props";
import {
  arcRailing,
  bunk,
  ceilingPanel,
  ceilingRing,
  console_,
  crate,
  crateStack,
  floorRing,
  floorStripe,
  locker,
  medBed,
  pipe,
  railing,
  rounded,
  seat,
  stool,
  table,
  tank,
  wallScreen,
} from "../props";
import { shift, spaceJet } from "../vehicles";
import { CY, DECKS, type Deck, LINING_R, RAMP, SHAFT_R, SHAFT_WALL, hullUnderside, radiusAt } from "./layout";
import { arcWall, radialWall } from "./walls";

/** A lamp the lighting rig may place a real light at. */
export interface LightSpot {
  deck: number;
  position: THREE.Vector3;
  color: number;
  intensity: number;
  distance: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const WARM = 0xffe8c8;
const COOL = 0xd6ebff;

interface Shell {
  c: Ctx;
  lights: LightSpot[];
  rng: Rng;
}

function lamp(s: Shell, deck: Deck, r: number, aDeg: number, o: { color?: number; intensity?: number; distance?: number; drop?: number } = {}): void {
  const p = polar(r, aDeg * DEG, deck.y + deck.h - (o.drop ?? 0.55));
  s.lights.push({ deck: deck.n, position: p, color: o.color ?? WARM, intensity: o.intensity ?? 26, distance: o.distance ?? 13 });
}

/** Floor, ceiling, hull lining and the shaft's section for one deck. */
function shell(s: Shell, deck: Deck, o: { floorMat?: THREE.Material; notch?: boolean; lining?: THREE.Material; ceiling?: boolean } = {}): void {
  const { b, M } = s.c;
  const rf = radiusAt(deck.y, LINING_R + 0.2);
  const floorMat = o.floorMat ?? M.deck;
  if (o.notch) {
    // deck 1: the boarding ramp comes up through a slot that runs out to the rim
    const shape = new THREE.Shape();
    const half = RAMP.cheek;
    const edge = Math.asin(half / rf);
    const n = 96;
    for (let i = 0; i <= n; i++) {
      const a = edge + ((TAU - 2 * edge) * i) / n;
      const x = rf * Math.sin(a);
      const z = rf * Math.cos(a);
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }
    shape.lineTo(-half, -RAMP.z0);
    shape.lineTo(half, -RAMP.z0);
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, SHAFT_R, 0, TAU, true);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 48 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, deck.y - 0.3, 0);
    b.add(g, floorMat);
  } else {
    b.add(floorDisc(rf, deck.y, 0.3, [{ kind: "circle", x: 0, z: 0, r: SHAFT_R }]), floorMat);
  }
  if (o.ceiling !== false) {
    const rc = radiusAt(deck.y + deck.h, LINING_R + 0.2);
    b.add(floorDisc(Math.max(rc, rf * 0.2), deck.y + deck.h + 0.25, 0.25, [{ kind: "circle", x: 0, z: 0, r: SHAFT_R + SHAFT_WALL }]), M.ceiling, undefined, { collide: true });
  }
  // inner lining of the hull: the deck's outer wall
  const top = o.ceiling === false ? LINING_R : deck.y + deck.h + 0.3 - CY;
  const zone = sphereZone(LINING_R, deck.y - 0.35 - CY, Math.min(top, LINING_R), true, 0, TAU, 128, o.ceiling === false ? 28 : 10);
  scaleUv(zone, 1 / 2.4);
  b.add(zone, o.lining ?? M.wall, transform(0, CY, 0), { uv: "keep", collide: false });
  // skirting where floor meets lining
  // (on deck 1 it stops at the ramp's slot, or it would hang across the boarding ramp at head height)
  const gap = o.notch ? Math.asin((RAMP.cheek + 0.3) / rf) : 0;
  b.add(arcSlab(rf - 0.5, rf - 0.2, gap, TAU - gap, deck.y, deck.y + 0.02, 128), M.trim, undefined, { collide: false, uv: "keep" });

  // the antigrav shaft: a tube with two doorways on every deck
  const tubeR = SHAFT_R + SHAFT_WALL / 2;
  const doorH = 2.3;
  const sectionH = 2.55;
  arcWall(s.c, M.wallBlue, tubeR, SHAFT_WALL, 0, TAU, deck.y, sectionH, [
    { a: 0, w: 1.7, h: doorH },
    { a: Math.PI, w: 1.7, h: doorH },
  ]);
  const next = DECKS[deck.n];
  const tubeTop = next ? next.y : deck.y + sectionH + 0.25;
  const g = arcSlab(SHAFT_R, SHAFT_R + SHAFT_WALL, 0, TAU, deck.y + sectionH, tubeTop, 40);
  cylinderUv(g, 2.4);
  b.add(g, M.wallBlue, undefined, { uv: "keep" });
  // deck number over each doorway, outside and inside
  for (const a of [0, Math.PI]) {
    const out = polar(SHAFT_R + SHAFT_WALL + 0.03, a, deck.y + sectionH + 0.32);
    s.c.kit.signs.plate(b, `DECK ${deck.n}`, deck.name, transform(out.x, out.y, out.z, a), 1.5, "deck");
    const ins = polar(SHAFT_R - 0.03, a, deck.y + sectionH + 0.32);
    s.c.kit.signs.plate(b, `DECK ${deck.n}`, deck.name, transform(ins.x, ins.y, ins.z, a + Math.PI), 1.3, "deck");
  }
  // a glowing ring inside the shaft at floor level
  b.add(arcSlab(SHAFT_R - 0.04, SHAFT_R, 25 * DEG, 155 * DEG, deck.y - 0.12, deck.y - 0.02, 16), M.lightCyan, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(SHAFT_R - 0.04, SHAFT_R, 205 * DEG, 335 * DEG, deck.y - 0.12, deck.y - 0.02, 16), M.lightCyan, undefined, { collide: false, uv: "keep" });
  floorRing(s.c, SHAFT_R + SHAFT_WALL + 0.55, deck.y, 0.1, M.paintYellow);
}

/** The shaft's parts that belong to no single deck: its foot, its light strips, its cap. */
function shaftCommon(s: Shell): void {
  const { b, M } = s.c;
  const bottom = hullUnderside(SHAFT_R + 0.3) - 0.2;
  const g = arcSlab(SHAFT_R, SHAFT_R + SHAFT_WALL, 0, TAU, bottom, DECKS[0]!.y, 40);
  cylinderUv(g, 2.4);
  b.add(g, M.wallBlue, undefined, { uv: "keep" });
  const last = DECKS[DECKS.length - 1]!;
  const top = last.y + 2.8;
  // four light strips the whole height of the shaft, between the doorways
  for (const aDeg of [55, 125, 235, 305]) {
    const p = polar(SHAFT_R - 0.025, aDeg * DEG, 0);
    b.block(M.trim, 0.2, top - bottom, 0.05, p.x, bottom, p.z, aDeg * DEG, { collide: false, uv: "keep" });
    const q = polar(SHAFT_R - 0.055, aDeg * DEG, 0);
    b.block(M.lightCool, 0.1, top - bottom - 0.2, 0.02, q.x, bottom + 0.1, q.z, aDeg * DEG, { collide: false, uv: "keep" });
  }
  // cap with the field projector
  b.add(arcSlab(0, SHAFT_R + SHAFT_WALL + 0.25, 0, TAU, top, top + 0.3, 40), M.trim, undefined, { uv: "keep" });
  b.cyl(M.steel, 0.9, 1.2, 0.35, 0, top - 0.35, 0, { collide: false, segments: 24 });
  b.cyl(M.lightCyan, 0.8, 0.8, 0.04, 0, top - 0.39, 0, { collide: false, segments: 24 });
}

// ---------------------------------------------------------------------------
// Deck 1: loading room with the ground lock
// ---------------------------------------------------------------------------
function deck1(s: Shell, lining: THREE.Material): void {
  const { c, rng } = s;
  const { b, M, kit } = c;
  const d = DECKS[0]!;
  const y = d.y;
  shell(s, d, { notch: true, lining });
  const rf = radiusAt(y, LINING_R);
  // the well the ramp comes up through
  for (const sx of [-1, 1]) {
    railing(c, V(sx * (RAMP.cheek + 0.12), y, RAMP.z0 + 0.1), V(sx * (RAMP.cheek + 0.12), y, rf - 0.35));
    floorStripe(c, V(sx * (RAMP.cheek + 0.45), y, RAMP.z0 - 0.4), V(sx * (RAMP.cheek + 0.45), y, rf - 0.5), 0.14, M.hazard);
    // keeps anyone on the deck out of the gap beside the lock's cheeks
    b.collider(arcSlab(rf - 0.5, rf + 0.3, sx > 0 ? 13 * DEG : -30 * DEG, sx > 0 ? 30 * DEG : -13 * DEG, y, y + 2.4, 6));
  }
  floorStripe(c, V(-RAMP.cheek - 0.5, y, RAMP.z0 - 0.4), V(RAMP.cheek + 0.5, y, RAMP.z0 - 0.4), 0.14, M.hazard);
  // cargo: containers lashed down around the room, a loader, a control desk
  for (const [aDeg, n] of [
    [95, 3],
    [150, 2],
    [205, 3],
    [262, 2],
  ] as const) {
    const p = polar(7.6, aDeg * DEG, y);
    crateStack(c, rng, p.x, y, p.z, aDeg * DEG + Math.PI / 2, n);
  }
  const loader = polar(6.2, 300 * DEG, y);
  b.at(loader.x, y, loader.z, 30 * DEG, () => {
    b.block(M.paintYellow, 1.3, 0.35, 2.3, 0, 0.22, 0);
    b.block(M.trim, 1.2, 0.5, 0.7, 0, 0.57, -0.75);
    b.block(M.seat, 0.5, 0.5, 0.12, 0, 0.9, -0.45, 0, { collide: false, uv: "keep" });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 14), M.rubber, transform(sx * 0.6, 0.22, sz * 0.8, 0, 0, Math.PI / 2), { collide: false, uv: "keep" });
    b.block(M.steel, 0.1, 1.5, 0.1, -0.4, 0.4, 1.1, 0, { collide: false });
    b.block(M.steel, 0.1, 1.5, 0.1, 0.4, 0.4, 1.1, 0, { collide: false });
    b.block(M.steel, 1.1, 0.06, 0.9, 0, 0.42, 1.55, 0, { collide: false });
    b.block(M.lightAmber, 0.12, 0.08, 0.12, 0, 1.08, -0.75, 0, { collide: false, uv: "keep" });
  });
  const desk = polar(5.2, 232 * DEG, y);
  console_(c, desk.x, y, desk.z, 232 * DEG + Math.PI, { w: 1.4, variant: 5, tall: true });
  // deck plan beside the shaft door
  const plan = polar(SHAFT_R + SHAFT_WALL + 0.035, 62 * DEG, y + 1.55);
  wallScreen(c, transform(plan.x, plan.y, plan.z, 62 * DEG), 0.9, 0.62, 5);
  kit.signs.plate(b, "ANTIGRAVSCHACHT", "Leertaste auf · C ab", transform(...polar(SHAFT_R + SHAFT_WALL + 0.035, -62 * DEG, y + 1.6).toArray(), -62 * DEG), 1.2, "warn");
  // lights
  ceilingRing(c, 6.2, y + d.h, 0.3);
  for (const aDeg of [60, 150, 240, 330]) lamp(s, d, 6.2, aDeg, { intensity: 20, distance: 11 });
  ceilingPanel(c, 0, y + d.h, 3.6, 0, 1.6, 0.5);
  s.lights.push({ deck: 1, position: V(0, y + 2.6, 7.5), color: WARM, intensity: 16, distance: 9 });
}

// ---------------------------------------------------------------------------
// Deck 2: hangar
// ---------------------------------------------------------------------------
function deck2(s: Shell): void {
  const { c, rng } = s;
  const { b, M, kit } = c;
  const d = DECKS[1]!;
  const y = d.y;
  shell(s, d, { floorMat: M.hangarDeck });
  const rf = radiusAt(y, LINING_R);
  const top = y + d.h;

  // roof frames: radial beams and two ring beams, with light bars between
  for (let i = 0; i < 12; i++) {
    const a = i * 30 * DEG + 15 * DEG;
    b.at(0, 0, 0, a, () => b.block(M.trim, 0.3, 0.5, 22.4, 0, top - 0.5, 2.6 + 11.2, 0, { collide: false }));
  }
  for (const r of [9, 17]) b.add(arcSlab(r - 0.15, r + 0.15, 0, TAU, top - 0.45, top, 72), M.trim, undefined, { collide: false, uv: "keep" });
  for (let i = 0; i < 12; i++) {
    const a = i * 30;
    const p = polar(13, a * DEG, top);
    ceilingPanel(c, p.x, top, p.z, a * DEG, 1.0, 5.2, M.lightCool);
  }
  for (let i = 0; i < 8; i++) lamp(s, d, 12.5, i * 45 + 22, { color: COOL, intensity: 90, distance: 26, drop: 1.0 });

  // the Korvette's boat: a 14 m Space-Jet, on its pad
  const jet = polar(10.9, 90 * DEG, y);
  b.at(jet.x, y, jet.z, -90 * DEG, () => spaceJet(c, 14, { name: "K-21 / SJ" }));
  floorRing(c, 7.7, y, 0.16, M.paintYellow);
  b.at(jet.x, 0, jet.z, 0, () => {
    b.add(arcSlab(7.5, 7.66, 0, TAU, y + 0.002, y + 0.014, 72), M.paintYellow, undefined, { collide: false });
    b.add(arcSlab(0.9, 1.05, 0, TAU, y + 0.002, y + 0.014, 32), M.paintWhite, undefined, { collide: false });
  });
  // the hangar gate behind it: warning band on the deck, beacons, signs
  b.add(arcSlab(rf - 1.6, rf - 0.6, 66 * DEG, 114 * DEG, y + 0.002, y + 0.014, 24), M.hazard, undefined, { collide: false });
  for (const aDeg of [64, 116]) {
    const p = polar(rf - 0.9, aDeg * DEG, y);
    b.cyl(M.trim, 0.12, 0.16, 2.4, p.x, y, p.z, { segments: 10 });
    b.cyl(M.lightAmber, 0.16, 0.16, 0.22, p.x, y + 2.4, p.z, { collide: false, segments: 12 });
    s.lights.push({ deck: 2, position: V(p.x * 0.96, y + 2.5, p.z * 0.96), color: 0xffa630, intensity: 10, distance: 8 });
  }
  const gate = polar(rf - 1.75, 90 * DEG, y + 3.4);
  kit.signs.plate(b, "HANGARTOR", "Beiboot · Space-Jet 14 m", transform(gate.x + 1.3, gate.y + 2.2, gate.z, -90 * DEG, 0.5), 3.4, "warn");

  // two of the four rescue boats, in their cradles
  for (const [i, aDeg] of [322, 348].entries()) {
    const p = polar(14.6, aDeg * DEG, y);
    b.at(p.x, y, p.z, aDeg * DEG + Math.PI / 2, () => {
      b.add(new THREE.CapsuleGeometry(1.25, 4.2, 10, 24), M.paintWhite, transform(0, 1.75, 0, 0, Math.PI / 2), { uv: "keep" });
      b.add(new THREE.CylinderGeometry(1.27, 1.27, 0.5, 24, 1, true), M.paintOrange, transform(0, 1.75, 0.8, 0, Math.PI / 2), { collide: false, uv: "keep" });
      b.add(new THREE.CylinderGeometry(1.262, 1.262, 0.34, 24, 1, true, -0.5, 1.0), M.glassDark, transform(0, 1.75, 2.0, 0, Math.PI / 2), { collide: false, uv: "keep" });
      b.add(new THREE.CylinderGeometry(0.55, 0.75, 0.5, 16), M.trim, transform(0, 1.75, -3.55, 0, Math.PI / 2), { collide: false, uv: "keep" });
      b.add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), M.lightAmber, transform(0, 1.75, -3.81, 0, Math.PI / 2), { collide: false, uv: "keep" });
      for (const z of [-1.6, 1.6]) {
        b.block(M.strut, 2.6, 0.5, 0.35, 0, 0, z);
        b.block(M.strut, 0.3, 0.9, 0.35, -1.05, 0.4, z, 0, { collide: false });
        b.block(M.strut, 0.3, 0.9, 0.35, 1.05, 0.4, z, 0, { collide: false });
      }
      kit.signs.plate(b, `RETTUNGSBOOT ${i + 1}`, "10 Personen", transform(-1.27, 1.9, -0.6, -Math.PI / 2), 1.5, "warn");
    });
  }

  // the Shift, parked ready to roll
  const sh = polar(11.5, 262 * DEG, y);
  b.at(sh.x, y, sh.z, 262 * DEG + Math.PI * 0.6, () => shift(c));
  floorStripe(c, polar(8.2, 246 * DEG, y), polar(15.2, 250 * DEG, y), 0.12);
  floorStripe(c, polar(8.2, 278 * DEG, y), polar(15.2, 274 * DEG, y), 0.12);

  // store rooms under a mezzanine
  const a0 = 150 * DEG;
  const a1 = 216 * DEG;
  const rIn = 11.4;
  const h = 3.1;
  arcWall(c, M.wall, rIn, 0.25, a0, a1, y, h, [
    { a: 168 * DEG, w: 1.5, label: "LAGER 1", sub: "Ersatzteile", signs: "in" },
    { a: 198 * DEG, w: 1.5, label: "LAGER 2", sub: "Proviant", signs: "in" },
  ]);
  radialWall(c, M.wall, a0, rIn, rf - 0.2, y, h);
  radialWall(c, M.wall, a1, rIn, rf - 0.2, y, h);
  radialWall(c, M.wall, 183 * DEG, rIn, rf - 0.2, y, h);
  b.add(arcSlab(rIn - 0.4, rf + 0.3, a0 - 0.01, a1 + 0.01, y + h, y + h + 0.22, 28), M.hangarDeck, undefined, {});
  arcRailing(c, rIn - 0.3, a0, a1, y + h + 0.22);
  for (const [aDeg, v] of [
    [159, 0],
    [174, 1],
    [191, 2],
    [207, 3],
  ] as const) {
    const p = polar(15.6, aDeg * DEG, y);
    crateStack(c, rng, p.x, y, p.z, aDeg * DEG + Math.PI / 2 + v * 0.1, 2);
    const q = polar(14.5, aDeg * DEG, y + h + 0.22);
    if (v % 2 === 0) crateStack(c, rng, q.x, q.y, q.z, aDeg * DEG, 2);
  }
  for (const aDeg of [166, 200]) {
    const p = polar(14, aDeg * DEG, y + h - 0.02);
    ceilingPanel(c, p.x, p.y, p.z, aDeg * DEG, 0.4, 2.4);
    s.lights.push({ deck: 2, position: V(p.x, y + h - 0.5, p.z), color: WARM, intensity: 14, distance: 8 });
  }

  // loose cargo and service gear on the open deck
  for (const [aDeg, r, n] of [
    [22, 13.5, 3],
    [40, 16, 2],
    [232, 16.3, 2],
    [298, 16.5, 2],
  ] as const) {
    const p = polar(r, aDeg * DEG, y);
    crateStack(c, rng, p.x, y, p.z, aDeg * DEG + Math.PI / 2, n);
  }
  // fuel cart beside the jet
  const cart = polar(6.2, 48 * DEG, y);
  b.at(cart.x, y, cart.z, 20 * DEG, () => {
    b.block(M.paintOrange, 1.1, 0.25, 2.0, 0, 0.3, 0);
    b.add(new THREE.CapsuleGeometry(0.42, 1.0, 8, 16), M.steel, transform(0, 0.98, 0, 0, Math.PI / 2), { uv: "keep" });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), M.rubber, transform(sx * 0.55, 0.2, sz * 0.7, 0, 0, Math.PI / 2), { collide: false, uv: "keep" });
  });
  pipe(c, [V(cart.x + 0.3, y + 0.9, cart.z + 0.8), V(cart.x + 1.4, y + 0.3, cart.z + 1.6), V(jet.x - 4.2, y + 0.2, jet.z + 2.6)], 0.045, M.rubber);
  // hangar control desk by the shaft
  const desk = polar(4.6, 315 * DEG, y);
  console_(c, desk.x, y, desk.z, 315 * DEG, { w: 1.8, variant: 2, tall: true });
  seat(c, ...polar(3.8, 315 * DEG, y).toArray(), 315 * DEG + Math.PI);
}

// ---------------------------------------------------------------------------
// Deck 3: engine room
// ---------------------------------------------------------------------------

/** A pipe bent round the ship's axis at radius `r`, from angle a0 to a1, at height y. */
function arcPipe(c: Ctx, r: number, y: number, a0: number, a1: number, pr: number, mat?: THREE.Material): void {
  const g = new THREE.TorusGeometry(r, pr, 12, Math.max(8, Math.round(((a1 - a0) * r) / 0.6)), a1 - a0);
  g.rotateX(-Math.PI / 2);
  g.rotateY(a0 - Math.PI / 2);
  g.translate(0, y, 0);
  c.b.add(g, mat ?? c.M.steel, undefined, { collide: false, uv: "keep" });
}

/** A cable tray round the axis: an open steel channel with a bundle of cables in it. */
function arcTray(c: Ctx, r: number, y: number, a0: number, a1: number, cables = 5): void {
  const { b, M } = c;
  const segs = Math.max(6, Math.round(((a1 - a0) * r) / 1.0));
  b.add(arcSlab(r - 0.3, r + 0.3, a0, a1, y - 0.04, y, segs), M.gunmetal, undefined, { collide: false, uv: "keep" });
  for (const s of [-1, 1]) b.add(arcSlab(r + s * 0.3 - 0.02, r + s * 0.3 + 0.02, a0, a1, y - 0.04, y + 0.12, segs), M.gunmetal, undefined, { collide: false, uv: "keep" });
  const cols = [M.rubber, M.paintOrange, M.rubber, M.paintRed, M.rubber, M.fabricBlue];
  for (let i = 0; i < cables; i++) arcPipe(c, r - 0.22 + (0.44 * i) / Math.max(1, cables - 1), y + 0.045, a0, a1, 0.04, cols[i % cols.length]);
  // hangers every few metres
  const n = Math.max(1, Math.round(((a1 - a0) * r) / 2.5));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    for (const s of [-1, 1]) {
      const p = polar(r + s * 0.3, a, y);
      b.rod(M.gunmetal, p, V(p.x, y + 0.6, p.z), 0.015, { segments: 6 });
    }
  }
}

/** A tall equipment cabinet, front to +Z: dark frame, white doors, a strip of status lights. */
function cabinet(c: Ctx, x: number, y: number, z: number, ry: number, w: number, h: number, d: number, v: number): void {
  const { b, M } = c;
  const k = { collide: false, uv: "keep" } as const;
  b.at(x, y, z, ry, () => {
    b.block(M.gunmetal, w, h, d, 0, 0, 0, 0, { uv: "keep" });
    const doors = w > 1.2 ? 2 : 1;
    const dw = (w - 0.06 - 0.02 * (doors - 1)) / doors;
    for (let i = 0; i < doors; i++) {
      const dx = -w / 2 + 0.03 + dw / 2 + i * (dw + 0.02);
      b.add(rounded(dw, h - 0.2, 0.03, 0.01, 2), (i + v) % 3 === 2 ? M.gunmetal : M.shell, transform(dx, h / 2 + 0.04, d / 2), k);
      // vents and a status column
      for (let j = 0; j < 4; j++) b.add(new THREE.BoxGeometry(dw * 0.6, 0.012, 0.01), M.rubber, transform(dx, 0.3 + j * 0.05, d / 2 + 0.017), k);
      const lit = (i + v) % 4;
      b.add(new THREE.BoxGeometry(0.012, h * 0.35, 0.006), lit === 0 ? M.lightAmber : lit === 1 ? M.lightGreen : M.lightCyan, transform(dx + dw / 2 - 0.05, h * 0.62, d / 2 + 0.017), k);
    }
    b.add(new THREE.BoxGeometry(w, 0.05, d + 0.04), M.gunmetal, transform(0, h + 0.025, 0), k);
  });
}

/** A horizontal vessel on saddles, axis along local Z. */
function vessel(c: Ctx, x: number, y: number, z: number, ry: number, r: number, len: number, mat: THREE.Material): void {
  const { b, M } = c;
  b.at(x, y, z, ry, () => {
    const cy = r + 0.35;
    b.add(new THREE.CylinderGeometry(r, r, len, 40), mat, transform(0, cy, 0, 0, Math.PI / 2), { uv: "keep" });
    for (const s of [-1, 1]) b.sphere(mat, r, 0, cy, (s * len) / 2, { collide: false, segments: 32, scale: [1, 1, 0.45] });
    for (const f of [-0.32, 0.32]) {
      b.block(M.gunmetal, r * 1.7, cy - r * 0.4, 0.35, 0, 0, f * len, 0, { collide: false, uv: "keep" });
      b.add(new THREE.TorusGeometry(r + 0.02, 0.05, 8, 40), M.gunmetal, transform(0, cy, f * len), { collide: false, uv: "keep" });
    }
    for (const f of [-0.1, 0.1]) b.add(new THREE.TorusGeometry(r + 0.015, 0.03, 6, 40), M.trim, transform(0, cy, f * len), { collide: false, uv: "keep" });
    // nozzles on top
    for (const f of [-0.3, 0.3]) {
      b.cyl(M.steel, 0.2, 0.2, 0.5, 0, cy + r - 0.1, f * len, { collide: false, segments: 16 });
      b.cyl(M.gunmetal, 0.3, 0.3, 0.08, 0, cy + r + 0.35, f * len, { collide: false, segments: 20 });
    }
  });
}

function deck3(s: Shell): { glow: THREE.Mesh[] } {
  const { c } = s;
  const { b, M, kit } = c;
  const d = DECKS[2]!;
  const y = d.y;
  const h = d.h;
  const top = y + h;
  shell(s, d);
  const rf = radiusAt(y, LINING_R) - 0.15;
  const glow: THREE.Mesh[] = [];
  const k = { collide: false, uv: "keep" } as const;

  const lobby = 6.4;
  arcWall(c, M.wall, lobby, 0.3, 0, TAU, y, h, [
    { a: 0, w: 2.4, h: 2.6, label: "REAKTORHALLE", sub: "Haupt-Kernfusionsreaktor", signs: "in" },
    { a: 117.5 * DEG, w: 2.0, label: "LINEARTRIEBWERK", sub: "Kalup-Konverter 1 bis 3", signs: "in" },
    { a: 250 * DEG, w: 2.0, label: "LEBENSERHALTUNG", sub: "Klima · Wasser · Luft", signs: "in" },
  ]);
  for (const aDeg of [70, 205, 295]) radialWall(c, M.wall, aDeg * DEG, lobby + 0.15, rf, y, h, 0.3);
  ceilingRing(c, 4.3, top, 0.26);
  for (const aDeg of [70, 190, 310]) lamp(s, d, 4.3, aDeg, { intensity: 16, distance: 9 });

  // overhead services in every hall: cable trays and pipe runs round the ship
  for (const [a0, a1] of [
    [-62, 67],
    [73, 202],
    [208, 292],
  ] as const) {
    arcTray(c, 8.2, top - 0.45, a0 * DEG, a1 * DEG, 6);
    arcTray(c, 25.2, top - 0.5, a0 * DEG, a1 * DEG, 5);
    for (const [r, dy, pr, mat] of [
      [9.4, 0.55, 0.16, M.steel],
      [9.85, 0.55, 0.12, M.paintWhite],
      [24.0, 0.6, 0.2, M.steel],
      [24.5, 0.6, 0.14, M.paintYellow],
      [24.9, 0.6, 0.14, M.fabricBlue],
    ] as const) arcPipe(c, r, top - dy, a0 * DEG, a1 * DEG, pr, mat);
  }

  // --- reactor hall (295° .. 70°) ------------------------------------------
  // The main fusion reactor stands in a shaft that runs through the deck: its vessel fills the
  // room's height, ring coils hold the field, four primary loops carry heat to exchangers.
  const rr = 16.0;
  const rp = polar(rr, 0, y);
  const vr = 3.4;
  b.at(rp.x, y, rp.z, 0, () => {
    // pit collar and pedestal
    b.cyl(M.gunmetal, 5.2, 5.4, 0.25, 0, 0, 0, { segments: 64 });
    b.add(new THREE.TorusGeometry(5.2, 0.06, 8, 96), M.lightAmber, transform(0, 0.27, 0, 0, Math.PI / 2), k);
    // vessel: a sphere that runs on into the decks above and below
    b.sphere(M.steel, vr, 0, 3.0, 0, { segments: 64 });
    b.cyl(M.steel, 2.4, 2.4, h - 3.0, 0, 3.0, 0, { segments: 48 });
    b.cyl(M.gunmetal, 2.9, 2.9, 0.35, 0, h - 0.35, 0, { collide: false, segments: 48 });
    // ring coils round the vessel
    for (const [yy, rad] of [
      [1.1, 3.3],
      [3.0, 3.72],
      [4.9, 3.3],
    ] as const) {
      b.add(new THREE.TorusGeometry(rad, 0.34, 16, 80), M.gunmetal, transform(0, yy, 0, 0, Math.PI / 2), { uv: "keep" });
      b.add(new THREE.TorusGeometry(rad + 0.3, 0.06, 8, 80), M.copper, transform(0, yy, 0, 0, Math.PI / 2), k);
    }
    // poloidal coils: eight half-hoops over the vessel
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * 45 * DEG;
      b.add(new THREE.TorusGeometry(3.95, 0.16, 10, 40, Math.PI), M.shell, transform(0, 3.0, 0, a, 0, Math.PI / 2), k);
      const p = polar(4.1, a + Math.PI / 2, 0);
      b.cyl(M.gunmetal, 0.22, 0.32, 1.4, p.x, 0, p.z, { segments: 16 });
    }
    // six columns carry the coil frame to the ceiling
    for (let i = 0; i < 6; i++) {
      const p = polar(4.8, i * 60 * DEG + 30 * DEG, 0);
      b.cyl(M.gunmetal, 0.22, 0.22, h, p.x, 0, p.z, { segments: 20 });
      for (const yy of [1.1, 3.0, 4.9]) b.rod(M.gunmetal, V(p.x, yy, p.z), V(p.x * 0.78, yy, p.z * 0.78), 0.09, { segments: 10 });
    }
    // gallery round the vessel at coil height, reached by a ladder
    b.add(arcSlab(5.0, 6.1, 0, TAU, 2.55, 2.65, 96), M.gunmetal, undefined, { ...k, collide: true });
    for (let i = 0; i < 32; i++) {
      const p = polar(6.05, (i / 32) * TAU, 2.65);
      b.rod(M.steel, p, V(p.x, p.y + 1.0, p.z), 0.025, { segments: 6 });
    }
    arcPipe(c, 6.05, 3.65, 0, TAU, 0.035, M.steel);
    arcPipe(c, 6.05, 3.15, 0, TAU, 0.02, M.steel);
    const lad = polar(6.2, 200 * DEG, 0);
    for (const dx of [-0.25, 0.25]) b.rod(M.steel, V(lad.x + dx, 0, lad.z), V(lad.x + dx, 3.6, lad.z), 0.025, { segments: 6 });
    for (let j = 1; j < 9; j++) b.rod(M.steel, V(lad.x - 0.25, j * 0.3, lad.z), V(lad.x + 0.25, j * 0.3, lad.z), 0.018, { segments: 6 });
    // the plasma window: a band of light at the equator
    const core = new THREE.Mesh(new THREE.CylinderGeometry(vr + 0.012, vr + 0.012, 0.22, 96, 1, true), M.lightCyan.clone());
    core.position.set(0, 3.0, 0);
    core.name = "reactorGlow";
    b.extra(core);
    glow.push(core);
  });
  b.collider(new THREE.CylinderGeometry(6.2, 6.2, h, 24), transform(rp.x, y + h / 2, rp.z));
  b.at(rp.x, 0, rp.z, 0, () => floorRing(c, 6.6, y, 0.3, M.hazard));
  s.lights.push({ deck: 3, position: V(rp.x - 6.5, y + 3.4, rp.z - 3), color: 0x62e8ff, intensity: 50, distance: 16 });
  s.lights.push({ deck: 3, position: V(rp.x + 6.5, y + 3.4, rp.z - 3), color: 0x62e8ff, intensity: 50, distance: 16 });

  // primary loops: from the vessel to four heat exchangers, then up into the services
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const ex = V(rp.x + sx * 9.0, y, rp.z + sz * 3.2);
    vessel(c, ex.x, y, ex.z, 0, 1.15, 5.4, M.paintWhite);
    const cy = y + 1.5;
    pipe(c, [V(rp.x + sx * 3.9, cy + 0.4, rp.z + sz * 1.2), V(rp.x + sx * 6.6, cy + 0.4, rp.z + sz * 1.2), V(ex.x - sx * 0.6, cy + 0.4, ex.z - sz * 1.4)], 0.32, M.steel);
    pipe(c, [V(ex.x, y + 2.9, ex.z + sz * 1.6), V(ex.x, top - 0.9, ex.z + sz * 1.6), V(ex.x, top - 0.9, rp.z + sz * 7.5)], 0.22, M.paintYellow);
    // coolant pump beside each exchanger
    const pp = V(ex.x + sx * 2.1, y, ex.z);
    b.cyl(M.gunmetal, 0.55, 0.6, 0.3, pp.x, y, pp.z, { segments: 28 });
    b.cyl(M.paintWhite, 0.45, 0.45, 1.3, pp.x, y + 0.3, pp.z, { segments: 28 });
    b.cyl(M.gunmetal, 0.3, 0.45, 0.5, pp.x, y + 1.6, pp.z, { collide: false, segments: 28 });
    pipe(c, [V(pp.x, y + 1.0, pp.z), V(ex.x + sx * 1.0, y + 1.0, pp.z)], 0.14, M.steel);
  }

  // reactor control: a curved desk of three stations facing the vessel
  for (const [i, aDeg] of [-14, 0, 14].entries()) {
    const p = polar(9.4, aDeg * DEG, y);
    console_(c, p.x, y, p.z, aDeg * DEG + Math.PI, { w: 1.9, variant: i, tall: true });
    seat(c, ...polar(8.6, aDeg * DEG, y).toArray(), aDeg * DEG);
  }
  // power distribution: double rows of cabinets along both side walls, with an aisle between
  for (const [aDeg, side] of [
    [295, 1],
    [70, -1],
  ] as const) {
    b.at(0, 0, 0, aDeg * DEG, () => {
      for (let r = 8.2; r < 24.2; r += 1.25) {
        cabinet(c, side * 0.85, y, r, (side * Math.PI) / 2, 1.2, 2.6, 0.9, Math.round(r * 3));
        if (r > 10 && r < 22) cabinet(c, side * 3.05, y, r, (-side * Math.PI) / 2, 1.2, 2.3, 0.8, Math.round(r * 5));
      }
      // busbars overhead feeding the rows
      for (const dx of [0.85, 3.05]) b.block(M.copper, 0.16, 0.1, 15.5, side * dx, y + 2.9, 16.2, 0, k);
    });
  }
  kit.signs.plate(b, "ENERGIEVERTEILUNG", "Sammelschienen A · B", transform(...polar(7.0, 293 * DEG, y + 2.9).toArray(), 293 * DEG + Math.PI / 2), 1.6, "warn");
  // reserve reactor at the outer wall
  const res = polar(22.8, 0, y);
  b.at(res.x, y, res.z, 0, () => {
    b.cyl(M.gunmetal, 2.0, 2.2, 0.4, 0, 0, 0, { segments: 48 });
    b.sphere(M.steel, 1.7, 0, 2.2, 0, { segments: 48 });
    b.add(new THREE.TorusGeometry(1.95, 0.22, 12, 64), M.gunmetal, transform(0, 2.2, 0, 0, Math.PI / 2), { uv: "keep" });
    b.add(new THREE.TorusGeometry(1.75, 0.03, 6, 64), M.lightAmber, transform(0, 2.2, 0, 0, Math.PI / 2), k);
    b.cyl(M.steel, 0.5, 0.5, h - 3.8, 0, 3.8, 0, { collide: false, segments: 24 });
  });
  kit.signs.plate(b, "ERSATZREAKTOR", "", transform(res.x, y + 4.5, res.z - 2.05, Math.PI), 1.3, "warn");
  for (const [r, aDeg] of [
    [11, -32],
    [11, 32],
    [21, -24],
    [21, 24],
  ] as const) {
    const p = polar(r, aDeg * DEG, top);
    ceilingPanel(c, p.x, top, p.z, aDeg * DEG, 0.4, 3.0, M.lightCool);
    lamp(s, d, r, aDeg, { color: COOL, intensity: 44, distance: 17 });
  }

  // --- linear drive hall (70° .. 205°) --------------------------------------
  // Three Kalup converters fill the hall from the lobby wall to the hull; their emitter ducts
  // run out through the hull into the ring bulge. Service walkways run between them.
  const r0 = 9.0;
  const len = 15.4;
  const kr = 2.25;
  for (const [i, aDeg] of [98, 137, 176].entries()) {
    b.at(0, 0, 0, aDeg * DEG, () => {
      const cy = y + 2.85;
      const along = (rad: number, l: number, rr2: number, mat: THREE.Material, o: { open?: boolean; collide?: boolean; rr1?: number } = {}) =>
        b.add(new THREE.CylinderGeometry(rr2, o.rr1 ?? rr2, l, 64, 1, o.open ?? false), mat, transform(0, cy, rad, 0, Math.PI / 2), { collide: o.collide ?? false, uv: "keep" });
      // casing in sections: white shells between dark field rings
      along(r0 + len / 2, len, kr, M.gunmetal, { collide: true });
      const sections = 6;
      for (let k2 = 0; k2 < sections; k2++) {
        const sl = len / sections;
        along(r0 + sl * (k2 + 0.5), sl - 0.5, kr + 0.08, M.shell);
        along(r0 + sl * k2 + 0.05, 0.14, kr + 0.22, M.gunmetal);
      }
      along(r0 + len - 0.05, 0.14, kr + 0.22, M.gunmetal);
      // longitudinal stiffeners and cable conduits along the casing
      for (let j = 0; j < 8; j++) {
        const a = (j / 8) * TAU + TAU / 16;
        const px = Math.cos(a) * (kr + 0.14);
        const py = Math.sin(a) * (kr + 0.14);
        if (py < -1.2) continue;
        b.rod(M.gunmetal, V(px, cy + py, r0 + 0.2), V(px, cy + py, r0 + len - 0.2), 0.07, { segments: 8 });
      }
      for (const sx of [-1, 1]) b.rod(M.paintOrange, V(sx * (kr + 0.32), cy - 0.4, r0 + 0.5), V(sx * (kr + 0.32), cy - 0.4, r0 + len - 0.5), 0.06, { segments: 10 });
      // inner face: the field emitter behind a ring, glowing
      along(r0 - 0.12, 0.3, kr + 0.1, M.gunmetal);
      const end = new THREE.Mesh(new THREE.CircleGeometry(kr - 0.25, 64), new THREE.MeshStandardMaterial({ name: "kalupFace", color: "#05070a", emissive: "#ffffff", emissiveMap: kalupFace(), emissiveIntensity: 2.0, roughness: 0.4, metalness: 0.5 }));
      end.position.set(0, cy, r0 - 0.28);
      end.rotation.y = Math.PI;
      end.name = "kalupGlow";
      b.extra(end);
      glow.push(end);
      // outer end: the emitter duct narrows into the hull wall
      along(r0 + len + 1.3, 2.6, kr * 0.75, M.gunmetal, { rr1: kr });
      along(r0 + len + 3.0, 1.2, kr * 0.75, M.steel, { collide: true });
      // saddles and access hatches
      for (const f of [0.15, 0.5, 0.85]) {
        const z = r0 + f * len;
        b.block(M.gunmetal, kr * 1.9, cy - y - kr * 0.55, 0.6, 0, y, z);
        b.add(rounded(1.0, 0.8, 0.06, 0.03), M.gunmetal, transform(kr + 0.1, cy + 0.5, z, Math.PI / 2), k);
        b.add(new THREE.BoxGeometry(0.4, 0.012, 0.01), M.lightAmber, transform(kr + 0.14, cy + 0.95, z, Math.PI / 2), k);
      }
      // feed from the reactor, down from the ceiling tray into the converter
      pipe(c, [V(0, top - 0.45, r0 + 1.5), V(0, cy + kr, r0 + 1.5)], 0.28, M.paintYellow);
      pipe(c, [V(0.8, top - 0.45, r0 + 3.0), V(0.8, cy + kr - 0.15, r0 + 3.0)], 0.18, M.steel);
      pipe(c, [V(-0.8, top - 0.45, r0 + 3.0), V(-0.8, cy + kr - 0.15, r0 + 3.0)], 0.18, M.steel);
      // a service walkway along one side, its rail toward the converter
      b.block(M.gunmetal, 0.9, 0.04, len - 2, kr + 1.05, y, r0 + len / 2, 0, k);
      kit.signs.plate(b, `KALUP ${i + 1}`, "Lineartriebwerk", transform(kr + 0.16, cy + 1.3, r0 + 1.3, Math.PI / 2), 1.4, "warn");
      const lp = polar(r0 - 1.4, aDeg * DEG, y + 2.6);
      s.lights.push({ deck: 3, position: lp, color: 0x5aa8ff, intensity: 26, distance: 10 });
    });
    for (const off of [-19.5, 19.5]) {
      if ((i === 0 && off < 0) || (i === 2 && off > 0)) continue;
      const p = polar(17, (aDeg + off) * DEG, top);
      ceilingPanel(c, p.x, top, p.z, (aDeg + off) * DEG, 0.4, 3.6, M.lightCool);
      lamp(s, d, 17, aDeg + off, { color: COOL, intensity: 40, distance: 16 });
    }
  }
  // transformer cabinets in the wide gaps between the converters, toward the hull
  for (const aDeg of [117.5, 156.5]) {
    b.at(0, 0, 0, aDeg * DEG, () => {
      for (const r of [19.5, 21.0, 22.5]) cabinet(c, 0, y, r, Math.PI / 2, 1.3, 2.4, 0.9, Math.round(r));
      vessel(c, 0, y, 15.2, 0, 0.7, 2.6, M.paintWhite);
    });
  }
  for (const [aDeg, side] of [
    [70, 1],
    [205, -1],
  ] as const) {
    b.at(0, 0, 0, aDeg * DEG, () => {
      for (let r = 9.5; r < 23; r += 1.35) cabinet(c, side * 0.8, y, r, (side * Math.PI) / 2, 1.25, 2.6, 0.9, Math.round(r * 7));
    });
  }
  // drive control in the bay between converters 2 and 3, looking out along them
  const kd = polar(8.6, 156.5 * DEG, y);
  console_(c, kd.x, y, kd.z, 156.5 * DEG + Math.PI, { w: 1.8, variant: 4, tall: true });
  seat(c, ...polar(7.8, 156.5 * DEG, y).toArray(), 156.5 * DEG);

  // --- life support (205° .. 295°) ------------------------------------------
  // tanks along the hull, air handlers and recyclers in front of them, ducts overhead
  for (let i = 0; i < 5; i++) {
    const a = (216 + i * 17) * DEG;
    const p = polar(22.6, a, y);
    tank(c, p.x, y, p.z, 1.35, 5.0, M.paintWhite, M.lightGreen);
    pipe(c, [V(p.x, y + 4.9, p.z), V(p.x, top - 0.6, p.z), polar(19.5, a, top - 0.6)], 0.14);
    if (i < 4) {
      const q = polar(18.2, a + 8.5 * DEG, y);
      b.at(q.x, y, q.z, a + 8.5 * DEG + Math.PI, () => {
        // air handler: a white box with a fan grille and a duct up into the ceiling
        b.add(rounded(2.2, 2.4, 1.6, 0.05, 2), M.shell, transform(0, 1.2, 0), { uv: "keep" });
        b.add(new THREE.CylinderGeometry(0.7, 0.7, 0.05, 40), M.gunmetal, transform(0, 1.3, 0.8, 0, Math.PI / 2), k);
        for (let j = 0; j < 6; j++) b.add(new THREE.BoxGeometry(1.3, 0.03, 0.02), M.trim, transform(0, 0.8 + j * 0.2, 0.83), k);
        b.add(rounded(1.0, top - y - 2.4, 0.7, 0.04, 2), M.gunmetal, transform(0, 2.4 + (top - y - 2.4) / 2, -0.2), k);
      });
    }
  }
  b.add(arcSlab(19.3, 20.3, 210 * DEG, 290 * DEG, top - 1.1, top - 0.5, 32), M.shell, undefined, k);
  b.add(arcSlab(14.6, 15.4, 210 * DEG, 290 * DEG, top - 0.9, top - 0.45, 32), M.shell, undefined, k);
  // bioreactor columns: glass tubes with a green glow, linked by a manifold
  for (let i = 0; i < 4; i++) {
    const p = polar(12.8, (224 + i * 16) * DEG, y);
    b.cyl(M.gunmetal, 0.62, 0.72, 0.45, p.x, y, p.z, { segments: 32 });
    b.cyl(M.gunmetal, 0.64, 0.64, 0.35, p.x, y + 3.0, p.z, { collide: false, segments: 32 });
    pipe(c, [V(p.x, y + 3.35, p.z), V(p.x, top - 0.7, p.z)], 0.1, M.steel);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 2.5, 32), M.lightGreen.clone());
    col.position.set(p.x, y + 1.7, p.z);
    col.name = "bioGlow";
    b.extra(col);
    glow.push(col);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 2.55, 40, 1, true), M.glass);
    tube.position.set(p.x, y + 1.72, p.z);
    tube.renderOrder = 4;
    b.extra(tube);
    b.collider(new THREE.CylinderGeometry(0.65, 0.65, 3, 10), transform(p.x, y + 1.5, p.z));
    s.lights.push({ deck: 3, position: V(p.x * 0.93, y + 2, p.z * 0.93), color: 0x58ff9a, intensity: 8, distance: 7 });
  }
  arcPipe(c, 12.8, y + 0.3, 222 * DEG, 274 * DEG, 0.12, M.steel);
  const ld = polar(8.6, 250 * DEG, y);
  console_(c, ld.x, y, ld.z, 250 * DEG + Math.PI, { w: 1.9, variant: 7, tall: true });
  // water recyclers along the side walls
  for (const [aDeg, side] of [
    [205, 1],
    [295, -1],
  ] as const) {
    b.at(0, 0, 0, aDeg * DEG, () => {
      vessel(c, side * 1.4, y, 12.5, 0, 0.85, 4.2, M.shell);
      for (const r of [16.2, 17.5]) cabinet(c, side * 0.8, y, r, (side * Math.PI) / 2, 1.2, 2.4, 0.9, Math.round(r * 3));
    });
  }
  // maintenance hatch to the ring bulge
  const hatch = polar(rf - 0.35, 250 * DEG, y);
  b.at(hatch.x, y, hatch.z, 250 * DEG + Math.PI, () => {
    b.block(M.gunmetal, 2.3, 2.6, 0.5, 0, 0, 0, 0, { uv: "keep" });
    b.add(rounded(1.7, 2.2, 0.08, 0.06), M.shell, transform(0, 1.2, 0.26), k);
    b.add(new THREE.TorusGeometry(0.32, 0.045, 10, 32), M.gunmetal, transform(0, 1.2, 0.34), k);
    b.add(new THREE.BoxGeometry(0.5, 0.02, 0.01), M.lightRed, transform(0, 2.42, 0.28), k);
    kit.signs.plate(b, "RINGWULST", "Wartungsschacht · gesperrt", transform(0, 2.95, 0.26), 1.6, "warn");
  });
  for (const aDeg of [228, 272]) {
    const p = polar(11, aDeg * DEG, top);
    ceilingPanel(c, p.x, top, p.z, aDeg * DEG, 0.4, 3.0, M.lightCool);
    lamp(s, d, 11, aDeg, { color: COOL, intensity: 40, distance: 16 });
    lamp(s, d, 20, aDeg, { color: COOL, intensity: 40, distance: 16 });
  }
  return { glow };
}

// ---------------------------------------------------------------------------
// Deck 4: main control room and the rooms around it
// ---------------------------------------------------------------------------
export interface PanoramaSlot {
  radius: number;
  y0: number;
  y1: number;
  /** Arcs of the wall the screen covers: [from, to] in radians. */
  arcs: [number, number][];
}

function deck4(s: Shell): { panorama: PanoramaSlot; holo: THREE.Object3D } {
  const { c } = s;
  const { b, M, kit } = c;
  const d = DECKS[3]!;
  const y = d.y;
  const h = d.h;
  shell(s, d);
  const rf = radiusAt(y + h, LINING_R) - 0.2;

  // --- the Zentrale: a round room about the shaft, its wall one panorama screen
  const zr = 11;
  arcWall(c, M.wallBlue, zr, 0.3, 0, TAU, y, h, [
    { a: 90 * DEG, w: 2.2, h: 2.4, label: "ZENTRALE", sub: "Hauptzentrale", signs: "out", style: "deck" },
    { a: 270 * DEG, w: 2.2, h: 2.4, label: "ZENTRALE", sub: "Hauptzentrale", signs: "out", style: "deck" },
  ]);
  const gap = Math.asin(1.45 / zr);
  const panorama: PanoramaSlot = {
    radius: zr - 0.17,
    y0: y + 1.05,
    y1: y + 3.55,
    arcs: [
      [90 * DEG + gap, 270 * DEG - gap],
      [270 * DEG + gap, 450 * DEG - gap],
    ],
  };
  for (const [a0, a1] of panorama.arcs) {
    b.add(arcSlab(zr - 0.24, zr - 0.15, a0, a1, y + 0.95, y + 1.05, 40), M.trim, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(zr - 0.24, zr - 0.15, a0, a1, y + 3.55, y + 3.65, 40), M.trim, undefined, { collide: false, uv: "keep" });
    // ledge with tell-tales under the screen
    b.add(arcSlab(zr - 0.5, zr - 0.15, a0, a1, y + 0.82, y + 0.95, 40), M.consoleBody, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(zr - 0.5, zr - 0.47, a0 + 0.02, a1 - 0.02, y + 0.86, y + 0.9, 40), M.lightCyan, undefined, { collide: false, uv: "keep" });
  }
  // the ring of stations facing the screen, as in the cutaway of the 60 m boat
  const stations: [number, string][] = [
    [30, "STEUERUNG"],
    [60, "ASTROGATION"],
    [120, "ORTUNG"],
    [150, "FUNK"],
    [210, "MASCHINEN"],
    [240, "SCHUTZSCHIRME"],
    [300, "WAFFEN"],
    [330, "POSITRONIK"],
  ];
  stations.forEach(([aDeg], i) => {
    const p = polar(7.6, aDeg * DEG, y);
    console_(c, p.x, y, p.z, aDeg * DEG + Math.PI, { w: 2.5, variant: i, tall: true });
    seat(c, ...polar(6.6, aDeg * DEG, y).toArray(), aDeg * DEG);
  });
  // commander and first officer, a step up, behind the ring
  b.add(arcSlab(SHAFT_R + SHAFT_WALL + 0.9, 5.2, 12 * DEG, 78 * DEG, y, y + 0.16, 16), M.wallBlue, undefined, {});
  b.add(arcSlab(SHAFT_R + SHAFT_WALL + 0.9, 5.2, 282 * DEG, 348 * DEG, y, y + 0.16, 16), M.wallBlue, undefined, {});
  for (const aDeg of [45, 315]) {
    seat(c, ...polar(4.1, aDeg * DEG, y + 0.16).toArray(), aDeg * DEG, { command: true });
    const p = polar(4.75, (aDeg + 14) * DEG, y + 0.16);
    b.block(M.consoleBody, 0.5, 0.9, 0.36, p.x, y + 0.16, p.z, aDeg * DEG, {});
    kit.screens.quad(b, 0.42, 0.26, transform(p.x, y + 1.08, p.z, (aDeg + 14) * DEG + Math.PI, -1.1), aDeg);
  }
  b.add(arcSlab(5.2, 5.26, 12 * DEG, 78 * DEG, y + 0.02, y + 0.12, 16), M.lightCyan, undefined, { collide: false, uv: "keep" });
  b.add(arcSlab(5.2, 5.26, 282 * DEG, 348 * DEG, y + 0.02, y + 0.12, 16), M.lightCyan, undefined, { collide: false, uv: "keep" });
  // the 3-D screen: a holo tank at the front of the room
  const hp = polar(9.1, 0, y);
  b.cyl(M.consoleBody, 1.0, 1.2, 0.75, hp.x, y, hp.z, { segments: 28 });
  b.cyl(M.trim, 1.08, 1.08, 0.08, hp.x, y + 0.75, hp.z, { collide: false, segments: 28 });
  b.cyl(M.lightCyan, 0.92, 0.92, 0.02, hp.x, y + 0.83, hp.z, { collide: false, segments: 28 });
  const holo = new THREE.Group();
  holo.position.set(hp.x, y + 1.75, hp.z);
  holo.name = "holo";
  b.extra(holo);
  // chart table at the back
  const tp = polar(8.3, 180 * DEG, y);
  b.at(tp.x, y, tp.z, 0, () => {
    b.block(M.consoleBody, 2.6, 0.85, 1.3, 0, 0, 0);
    b.block(M.trim, 2.75, 0.07, 1.45, 0, 0.85, 0, 0, { collide: false });
    kit.screens.quad(b, 2.5, 1.2, transform(0, 0.925, 0, 0, -Math.PI / 2), 4);
  });
  // floor guide rings and the ceiling: a shallow lit dome over the stations
  b.add(arcSlab(9.4, 9.47, 0, TAU, y + 0.002, y + 0.012, 72), M.lightCyan, undefined, { collide: false, uv: "keep" });
  ceilingRing(c, 3.6, y + h, 0.2, M.lightCool);
  ceilingRing(c, 6.9, y + h, 0.16, M.lightCool);
  ceilingRing(c, 10.2, y + h, 0.12, M.lightBlue);
  for (let i = 0; i < 8; i++) {
    b.at(0, 0, 0, (i * 45 + 22.5) * DEG, () => b.block(M.trim, 0.16, 0.2, 6.6, 0, y + h - 0.2, 6.9, 0, { collide: false, uv: "keep" }));
  }
  for (const aDeg of [45, 135, 225, 315]) lamp(s, d, 6.2, aDeg, { color: 0xbfdcff, intensity: 15, distance: 11 });

  // --- ring corridor ---------------------------------------------------------
  const cOut = 13.95;
  arcWall(c, M.wall, cOut, 0.3, 0, TAU, y, h, [
    { a: 45 * DEG, w: 1.6, label: "FUNKZENTRALE", sub: "Hyperfunk · Ortung", signs: "in" },
    { a: 135 * DEG, w: 1.6, label: "KRANKENSTATION", sub: "Medo-Station", signs: "in" },
    { a: 180 * DEG, w: 2.0, label: "HAUPTSCHLEUSE", sub: "Personenschleuse", signs: "in", style: "warn" },
    { a: 225 * DEG, w: 1.6, label: "LABOR", sub: "Wissenschaftliche Abteilung", signs: "in" },
    { a: 315 * DEG, w: 1.6, label: "BORDPOSITRONIK", sub: "Rechenzentrum", signs: "in" },
  ]);
  ceilingRing(c, 12.5, y + h, 0.22);
  for (let i = 0; i < 6; i++) lamp(s, d, 12.5, i * 60 + 10, { intensity: 12, distance: 9 });
  floorRing(c, 12.5, y, 0.08, M.paintWhite);

  const roomOut = 23.2;
  // outer wall of the rooms, with a gap for the lock corridor
  arcWall(c, M.wall, roomOut, 0.3, 195 * DEG, 525 * DEG, y, h);
  for (const aDeg of [15, 75, 105, 165, 195, 255, 285, 345]) {
    const far = aDeg === 165 || aDeg === 195 ? rf : roomOut - 0.15;
    radialWall(c, M.wall, aDeg * DEG, cOut + 0.15, far, y, h, 0.3);
  }
  const roomLights = (a0: number, a1: number, color = COOL) => {
    const mid = (a0 + a1) / 2;
    for (const [r, da] of [
      [16.6, -12],
      [16.6, 12],
      [20.6, 0],
    ] as const) {
      const p = polar(r, (mid + da) * DEG, y + h);
      ceilingPanel(c, p.x, y + h, p.z, (mid + da) * DEG, 0.5, 1.8, color === COOL ? M.lightCool : M.lightWarm);
    }
    lamp(s, d, 17.2, mid - 12, { color, intensity: 22, distance: 12 });
    lamp(s, d, 20.2, mid + 12, { color, intensity: 22, distance: 12 });
  };

  // radio room (15° .. 75°)
  roomLights(15, 75);
  for (const [i, aDeg] of [24, 36, 54, 66].entries()) {
    const p = polar(22.2, aDeg * DEG, y);
    console_(c, p.x, y, p.z, aDeg * DEG + Math.PI, { w: 2.0, variant: 3 + i * 2, tall: true });
    seat(c, ...polar(21.25, aDeg * DEG, y).toArray(), aDeg * DEG);
  }
  const hf = polar(18.2, 45 * DEG, y);
  b.cyl(M.consoleBody, 0.9, 1.05, 1.1, hf.x, y, hf.z, { segments: 24 });
  b.cyl(M.steel, 0.35, 0.5, h - 1.1, hf.x, y + 1.1, hf.z, { segments: 16 });
  for (let k = 0; k < 5; k++) b.add(new THREE.TorusGeometry(0.62 - k * 0.04, 0.05, 8, 28), k % 2 ? M.copper : M.lightCyan, transform(hf.x, y + 1.5 + k * 0.45, hf.z, 0, Math.PI / 2), { collide: false, uv: "keep" });
  kit.signs.plate(b, "HYPERFUNK", "Sender · Empfänger", transform(...polar(17.25, 45 * DEG, y + 0.6).toArray(), 45 * DEG + Math.PI), 1.1, "warn");
  for (const [aDeg, side] of [
    [15, 1],
    [75, -1],
  ] as const) {
    b.at(0, 0, 0, aDeg * DEG, () => wallScreen(c, transform(side * 0.16, y + 1.7, 18.6, (side * Math.PI) / 2), 3.0, 1.5, aDeg));
  }

  // sick bay (105° .. 165°)
  roomLights(105, 165);
  for (const [i, aDeg] of [114, 127, 143, 156].entries()) {
    const p = polar(21.2, aDeg * DEG, y);
    medBed(c, p.x, y, p.z, aDeg * DEG + Math.PI, 9 + i);
  }
  b.at(0, 0, 0, 105 * DEG, () => {
    for (let k = 0; k < 4; k++) locker(c, 0.42, y, 15.2 + k * 0.75, Math.PI / 2, 0.7);
    wallScreen(c, transform(0.16, y + 1.6, 20.0, Math.PI / 2), 1.8, 1.1, 14);
  });
  b.at(0, 0, 0, 165 * DEG, () => {
    console_(c, -0.6, y, 16.2, -Math.PI / 2, { w: 1.6, variant: 6 });
    seat(c, -1.5, y, 16.2, Math.PI / 2);
  });
  const mt = polar(16.2, 135 * DEG, y);
  table(c, mt.x, y, mt.z, 135 * DEG, 1.6, 0.8, 0.9);
  // the Medo-Roboter on its post between the beds
  const mr = polar(19.0, 135 * DEG, y);
  b.cyl(M.consoleBody, 0.42, 0.5, 0.35, mr.x, y, mr.z, { segments: 24 });
  b.cyl(M.steel, 0.09, 0.09, 1.25, mr.x, y + 0.35, mr.z, { segments: 12, collide: false });
  b.sphere(M.paintWhite, 0.3, mr.x, y + 1.78, mr.z, { collide: false });
  b.add(new THREE.TorusGeometry(0.31, 0.025, 8, 28), M.lightCyan, transform(mr.x, y + 1.78, mr.z, 0, Math.PI / 2), { collide: false, uv: "keep" });
  for (const da of [-55, 55]) {
    const hand = polar(19.0 + 0.75, (135 + da * 0.05) * DEG, 0);
    b.rod(M.steel, V(mr.x, y + 1.5, mr.z), V(mr.x + (da > 0 ? 0.55 : -0.55), y + 1.15, mr.z + (hand.z - mr.z) * 0.4), 0.025);
  }
  b.at(mr.x, 0, mr.z, 0, () => floorRing(c, 0.75, y, 0.05));

  // main lock corridor (165° .. 195°): out to the personnel lock in the hull
  floorStripe(c, polar(14.4, 180 * DEG, y), polar(rf - 2.2, 180 * DEG, y), 0.12);
  const lock = polar(rf - 0.45, 180 * DEG, y);
  b.at(lock.x, y, lock.z, 0, () => {
    b.block(M.trim, 4.4, 3.0, 0.7, 0, 0, 0);
    b.block(M.hullDark, 1.25, 2.4, 0.12, -0.64, 0.1, 0.36, 0, { collide: false });
    b.block(M.hullDark, 1.25, 2.4, 0.12, 0.64, 0.1, 0.36, 0, { collide: false });
    b.block(M.hazard, 2.9, 0.16, 0.05, 0, 2.55, 0.4, 0, { collide: false });
    b.block(M.lightRed, 0.7, 0.07, 0.04, 0, 2.82, 0.37, 0, { collide: false, uv: "keep" });
    kit.signs.plate(b, "HAUPTSCHLEUSE", "verriegelt · Bodenbetrieb", transform(0, 3.35, 0.37), 2.0, "warn");
    kit.screens.quad(b, 0.4, 0.3, transform(1.75, 1.4, 0.37), 6);
  });
  for (const r of [17, 22, 26.5]) {
    const p = polar(r, 180 * DEG, y + h);
    ceilingPanel(c, p.x, y + h, p.z, 0, 1.6, 0.4);
  }
  lamp(s, d, 18, 180, { intensity: 14, distance: 10 });
  lamp(s, d, 25, 180, { intensity: 14, distance: 10 });
  // space suits racked along the corridor
  b.at(0, 0, 0, 195 * DEG, () => {
    for (let k = 0; k < 5; k++) locker(c, 0.42, y, 24 + k * 0.8, Math.PI / 2, 0.75);
  });

  // laboratory (195° .. 255°)
  roomLights(195, 255);
  for (const aDeg of [212, 238]) {
    const p = polar(18.6, aDeg * DEG, y);
    b.at(p.x, y, p.z, aDeg * DEG, () => {
      table(c, 0, 0, 0, 0, 1.1, 3.4, 0.92);
      for (let k = 0; k < 4; k++) {
        const vz = -1.3 + k * 0.85;
        b.cyl(M.steel, 0.07, 0.09, 0.05, 0.2, 0.92, vz, { collide: false, segments: 10 });
        const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.26, 10), (k % 2 ? M.lightGreen : M.lightAmber).clone());
        vial.position.set(0.2, 1.1, vz);
        b.extra(vial);
        b.block(M.consoleBody, 0.3, 0.28, 0.3, -0.25, 0.92, vz + 0.3, 0, { collide: false, uv: "keep" });
      }
    });
  }
  const sp = polar(21.6, 225 * DEG, y);
  b.cyl(M.trim, 0.8, 0.9, 0.5, sp.x, y, sp.z, { segments: 20 });
  b.cyl(M.trim, 0.82, 0.82, 0.3, sp.x, y + 2.8, sp.z, { collide: false, segments: 20 });
  const spGlow = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), M.lightAmber.clone());
  spGlow.position.set(sp.x, y + 1.6, sp.z);
  b.extra(spGlow);
  const spTube = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 2.3, 24, 1, true), M.glass);
  spTube.position.set(sp.x, y + 1.65, sp.z);
  spTube.renderOrder = 4;
  b.extra(spTube);
  b.collider(new THREE.CylinderGeometry(0.8, 0.8, 3, 10), transform(sp.x, y + 1.5, sp.z));
  s.lights.push({ deck: 4, position: V(sp.x * 0.95, y + 1.8, sp.z * 0.95), color: 0xffb040, intensity: 6, distance: 6 });
  b.at(0, 0, 0, 255 * DEG, () => {
    console_(c, -0.6, y, 17.5, -Math.PI / 2, { w: 2.0, variant: 10, tall: true });
    seat(c, -1.5, y, 17.5, Math.PI / 2);
    for (let k = 0; k < 3; k++) locker(c, -0.42, y, 20.4 + k * 0.7, -Math.PI / 2, 0.65);
  });
  b.at(0, 0, 0, 195 * DEG, () => wallScreen(c, transform(0.16, y + 1.7, 18.6, Math.PI / 2), 3.0, 1.5, 13));

  // ship's positronic brain (285° .. 345°)
  roomLights(285, 345);
  for (let i = 0; i < 9; i++) {
    const aDeg = 290 + i * 6.2;
    const p = polar(22.1, aDeg * DEG, y);
    b.at(p.x, y, p.z, aDeg * DEG + Math.PI, () => {
      b.block(M.consoleBody, 2.1, 3.1, 0.9, 0, 0, 0);
      for (let k = 0; k < 6; k++) {
        for (let j = 0; j < 7; j++) {
          const v = (i * 31 + k * 7 + j * 13) % 9;
          if (v > 4) continue;
          const mat = v === 0 ? M.lightAmber : v === 1 ? M.lightRed : v < 4 ? M.lightCyan : M.lightGreen;
          b.block(mat, 0.16, 0.05, 0.02, -0.78 + j * 0.26, 0.5 + k * 0.42, 0.46, 0, { collide: false, uv: "keep" });
        }
      }
      b.block(M.trim, 2.15, 0.1, 0.95, 0, 3.1, 0, 0, { collide: false });
    });
  }
  const core = polar(17.6, 315 * DEG, y);
  b.cyl(M.consoleBody, 1.3, 1.5, 0.9, core.x, y, core.z, { segments: 6 });
  b.cyl(M.trim, 1.38, 1.38, 0.08, core.x, y + 0.9, core.z, { collide: false, segments: 6 });
  for (let k = 0; k < 6; k++) {
    const a = k * 60 * DEG + 30 * DEG;
    const q = polar(1.24, a, 0);
    kit.screens.quad(b, 1.1, 0.55, transform(core.x + q.x, y + 0.5, core.z + q.z, a, -0.12), 2 + k * 3);
  }
  s.lights.push({ deck: 4, position: V(core.x, y + 2.2, core.z), color: 0x58d8ff, intensity: 12, distance: 9 });
  return { panorama, holo };
}

// ---------------------------------------------------------------------------
// Deck 5: fire control, mess, transmitter hall, cabins
// ---------------------------------------------------------------------------
function deck5(s: Shell): { field: THREE.Mesh } {
  const { c } = s;
  const { b, M, kit } = c;
  const d = DECKS[4]!;
  const y = d.y;
  const h = d.h;
  shell(s, d);

  // --- fire control centre, around the shaft -----------------------------------
  const fr = 8;
  arcWall(c, M.wallBlue, fr, 0.3, 0, TAU, y, h, [
    { a: 90 * DEG, w: 1.8, label: "FEUERLEITZENTRALE", sub: "Zutritt nur für Befugte", signs: "out", style: "warn" },
    { a: 270 * DEG, w: 1.8, label: "FEUERLEITZENTRALE", sub: "Zutritt nur für Befugte", signs: "out", style: "warn" },
  ]);
  for (const [i, aDeg] of [25, 60, 120, 155, 205, 240, 300, 335].entries()) {
    const p = polar(6.6, aDeg * DEG, y);
    console_(c, p.x, y, p.z, aDeg * DEG + Math.PI, { w: 1.9, variant: 7 + (i % 2) * 8, tall: true });
    seat(c, ...polar(5.7, aDeg * DEG, y).toArray(), aDeg * DEG);
  }
  for (const aDeg of [0, 180]) {
    const p = polar(fr - 0.17, aDeg * DEG, y + 2.2);
    wallScreen(c, transform(p.x, p.y, p.z, aDeg * DEG + Math.PI), 2.6, 1.3, 7);
  }
  ceilingRing(c, 5.0, y + h, 0.18, M.lightRed);
  ceilingRing(c, 3.4, y + h, 0.2, M.lightCool);
  lamp(s, d, 4.6, 45, { color: 0xff8a70, intensity: 11, distance: 9 });
  lamp(s, d, 4.6, 225, { color: 0xff8a70, intensity: 11, distance: 9 });

  // --- ring corridor -------------------------------------------------------------
  const cOut = 10.75;
  const cabins = 10;
  const cab0 = 135;
  const cabSpan = 170 / cabins;
  const doors = [
    { a: 0, w: 2.2, label: "MESSE", sub: "Mannschaftsmesse", signs: "in" as const },
    { a: 90 * DEG, w: 2.0, label: "TRANSMITTERHALLE", sub: "Materietransmitter", signs: "in" as const, style: "warn" as const },
  ];
  for (let i = 0; i < cabins; i++) {
    doors.push({ a: (cab0 + cabSpan * (i + 0.5)) * DEG, w: 1.0, label: `KABINE ${i + 1}`, sub: "", signs: "in" as const });
  }
  arcWall(c, M.wall, cOut, 0.25, 0, TAU, y, h, doors);
  ceilingRing(c, 9.4, y + h, 0.2);
  for (let i = 0; i < 6; i++) lamp(s, d, 9.4, i * 60 + 30, { intensity: 11, distance: 8 });
  floorRing(c, 9.4, y, 0.08, M.paintWhite);

  // --- mess (315° .. 45°) ----------------------------------------------------------
  const messOut = 21;
  arcWall(c, M.wall, messOut, 0.3, -45 * DEG, 45 * DEG, y, h);
  radialWall(c, M.wall, -45 * DEG, cOut + 0.12, messOut + 0.15, y, h, 0.3);
  radialWall(c, M.wall, 45 * DEG, cOut + 0.12, messOut + 0.15, y, h, 0.3);
  for (const [r, aDeg] of [
    [13.8, -24],
    [13.8, 24],
    [17.6, -30],
    [17.6, 0],
    [17.6, 30],
    [14.6, 0],
  ] as const) {
    const p = polar(r, aDeg * DEG, y);
    table(c, p.x, y, p.z, aDeg * DEG, 1.5, 0.9);
    for (const [dx, dz] of [
      [-0.5, 0.75],
      [0.5, 0.75],
      [-0.5, -0.75],
      [0.5, -0.75],
    ] as const) {
      const sa = aDeg * DEG;
      stool(c, p.x + dx * Math.cos(sa) + dz * Math.sin(sa), y, p.z - dx * Math.sin(sa) + dz * Math.cos(sa));
    }
    b.block(M.lightWarm, 0.12, 0.03, 0.12, p.x, y + 0.75, p.z, aDeg * DEG, { collide: false, uv: "keep" });
  }
  // galley counter with food dispensers on the outer wall
  b.add(arcSlab(messOut - 1.25, messOut - 0.15, -30 * DEG, 30 * DEG, y, y + 0.95, 20), M.consoleBody, undefined, { uv: "keep" });
  b.add(arcSlab(messOut - 1.32, messOut - 0.15, -30.3 * DEG, 30.3 * DEG, y + 0.95, y + 1.0, 20), M.tableTop, undefined, { collide: false, uv: "keep" });
  for (let i = 0; i < 6; i++) {
    const aDeg = -25 + i * 10;
    const p = polar(messOut - 0.45, aDeg * DEG, y + 1.0);
    b.block(M.steel, 0.9, 1.3, 0.5, p.x, p.y, p.z, aDeg * DEG, { collide: false });
    const q = polar(messOut - 0.71, aDeg * DEG, y + 1.75);
    kit.screens.quad(b, 0.5, 0.3, transform(q.x, q.y, q.z, aDeg * DEG + Math.PI), 2 + i);
    b.block(i % 2 ? M.lightGreen : M.lightAmber, 0.5, 0.05, 0.02, ...polar(messOut - 0.71, aDeg * DEG, y + 1.42).toArray(), aDeg * DEG, { collide: false, uv: "keep" });
  }
  b.at(0, 0, 0, 45 * DEG, () => wallScreen(c, transform(-0.16, y + 1.8, 16, -Math.PI / 2), 4.2, 1.9, 4));
  b.at(0, 0, 0, -45 * DEG, () => wallScreen(c, transform(0.16, y + 1.8, 16, Math.PI / 2), 4.2, 1.9, 12));
  for (const [r, aDeg] of [
    [14, -22],
    [14, 22],
    [18.5, 0],
  ] as const) {
    const p = polar(r, aDeg * DEG, y + h);
    ceilingPanel(c, p.x, y + h, p.z, aDeg * DEG, 2.2, 0.5);
    lamp(s, d, r, aDeg, { intensity: 24, distance: 12 });
  }

  // --- transmitter hall (55° .. 125°) --------------------------------------------------
  const tOut = 22;
  arcWall(c, M.wall, tOut, 0.3, 55 * DEG, 125 * DEG, y, h);
  radialWall(c, M.wall, 55 * DEG, cOut + 0.12, tOut + 0.15, y, h, 0.3);
  radialWall(c, M.wall, 125 * DEG, cOut + 0.12, tOut + 0.15, y, h, 0.3);
  const tp = polar(17.4, 90 * DEG, y);
  let field!: THREE.Mesh;
  b.at(tp.x, y, tp.z, 90 * DEG, () => {
    // platform, two pylons and the arch between them; the field stands in the arch
    b.block(M.trim, 5.2, 0.18, 3.4, 0, 0, 0);
    b.block(M.hazard, 5.2, 0.02, 0.3, 0, 0.18, -1.55, 0, { collide: false });
    b.block(M.hazard, 5.2, 0.02, 0.3, 0, 0.18, 1.55, 0, { collide: false });
    for (const sx of [-1, 1]) {
      b.block(M.consoleBody, 0.7, 2.6, 1.0, sx * 1.95, 0.18, 0);
      b.block(M.trim, 0.8, 0.2, 1.1, sx * 1.95, 2.78, 0, 0, { collide: false });
      for (let k = 0; k < 5; k++) b.block(M.lightBlue, 0.04, 0.3, 0.7, sx * 1.59, 0.5 + k * 0.45, 0, 0, { collide: false, uv: "keep" });
      b.add(new THREE.TorusGeometry(0.42, 0.07, 8, 20), M.copper, transform(sx * 1.95, 1.5, 0.52), { collide: false, uv: "keep" });
    }
    b.add(new THREE.TorusGeometry(1.95, 0.2, 12, 36, Math.PI), M.consoleBody, transform(0, 2.78, 0), { collide: false, uv: "keep" });
    b.add(new THREE.TorusGeometry(1.72, 0.05, 8, 36, Math.PI), M.lightBlue, transform(0, 2.78, 0), { collide: false, uv: "keep" });
    const shape = new THREE.Shape();
    shape.moveTo(-1.6, 0.2);
    shape.lineTo(1.6, 0.2);
    shape.lineTo(1.6, 2.78);
    shape.absarc(0, 2.78, 1.6, 0, Math.PI, false);
    shape.lineTo(-1.6, 0.2);
    field = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), new THREE.MeshBasicMaterial());
    field.name = "transmitterField";
    b.extra(field);
    b.collider(new THREE.BoxGeometry(3.2, 4.2, 0.2), transform(0, 2.1, 0));
  });
  s.lights.push({ deck: 5, position: V(tp.x - 1.6, y + 2.0, tp.z), color: 0x6a8cff, intensity: 30, distance: 11 });
  s.lights.push({ deck: 5, position: V(tp.x + 1.6, y + 2.0, tp.z), color: 0x6a8cff, intensity: 30, distance: 11 });
  // control desk and data banks
  const td = polar(13.2, 76 * DEG, y);
  console_(c, td.x, y, td.z, 76 * DEG + Math.PI, { w: 2.2, variant: 1, tall: true });
  seat(c, ...polar(12.3, 76 * DEG, y).toArray(), 76 * DEG);
  b.at(0, 0, 0, 125 * DEG, () => {
    for (let k = 0; k < 5; k++) {
      b.block(M.consoleBody, 0.8, 2.6, 1.4, -0.56, y, 13.2 + k * 1.55);
      for (let j = 0; j < 4; j++) b.block(j % 2 ? M.lightCyan : M.lightAmber, 0.02, 0.06, 1.0, -0.97, y + 0.6 + j * 0.5, 13.2 + k * 1.55, 0, { collide: false, uv: "keep" });
    }
  });
  kit.signs.plate(b, "SPEICHERBANK", "Transmitterdaten", transform(...polar(16, 123.2 * DEG, y + 2.95).toArray(), 125 * DEG - Math.PI / 2), 1.6);
  for (const [r, aDeg] of [
    [14, 72],
    [14, 108],
  ] as const) {
    const p = polar(r, aDeg * DEG, y + h);
    ceilingPanel(c, p.x, y + h, p.z, aDeg * DEG, 2.0, 0.5, M.lightCool);
    lamp(s, d, r, aDeg, { color: COOL, intensity: 20, distance: 12 });
  }

  // --- cabins (135° .. 305°) ---------------------------------------------------------------
  const cabOut = 17.2;
  arcWall(c, M.wall, cabOut, 0.25, cab0 * DEG, (cab0 + 170) * DEG, y, h);
  for (let i = 0; i <= cabins; i++) radialWall(c, M.wall, (cab0 + cabSpan * i) * DEG, cOut + 0.12, cabOut + 0.12, y, h, 0.2);
  for (let i = 0; i < cabins; i++) {
    const mid = (cab0 + cabSpan * (i + 0.5)) * DEG;
    b.at(0, 0, 0, mid, () => {
      // local frame: +Z runs out from the door, x across the cabin
      bunk(c, -1.05, y, 14.9, Math.PI / 2);
      locker(c, 1.25, y, 16.6, Math.PI, 0.6);
      locker(c, 0.6, y, 16.6, Math.PI, 0.6);
      b.block(M.tableTop, 0.6, 0.05, 1.3, 1.55, y + 0.74, 13.4, 0, {});
      b.block(M.consoleBody, 0.56, 0.74, 0.3, 1.55, y, 13.9, 0, { collide: false });
      kit.screens.quad(b, 0.7, 0.45, transform(1.82, y + 1.45, 13.4, -Math.PI / 2 - 0.02), i * 2 + 1);
      stool(c, 0.95, y, 13.3);
      ceilingPanel(c, 0.3, y + h, 14.2, 0, 0.4, 1.6);
      // a strip of carpet, so cabins do not look like corridors
      b.block(M.fabricBlue, 1.2, 0.012, 2.4, 0.35, y + 0.006, 13.6, 0, { collide: false, uv: "keep" });
    });
    const lp = polar(14, (cab0 + cabSpan * (i + 0.5)) * DEG, 0);
    s.lights.push({ deck: 5, position: V(lp.x, y + h - 0.6, lp.z), color: WARM, intensity: 9, distance: 6.5 });
  }
  return { field };
}

let kalupFaceTexture: THREE.CanvasTexture | null = null;

/** The field coil in the mouth of a Kalup converter: a bright core behind rings and vanes. */
function kalupFace(): THREE.CanvasTexture {
  if (kalupFaceTexture) return kalupFaceTexture;
  const made = texture(
    canvas(512, 512, (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w / 2);
      g.addColorStop(0, "#e8f6ff");
      g.addColorStop(0.16, "#7cc4ff");
      g.addColorStop(0.45, "#1d5fc4");
      g.addColorStop(0.8, "#0a2460");
      g.addColorStop(1, "#020818");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, w / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,4,12,0.85)";
      for (const [r, lw] of [[0.2, 7], [0.42, 10], [0.64, 12], [0.86, 14]] as const) {
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(cx, cy, (w / 2) * r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.lineWidth = 6;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * w * 0.1, cy + Math.sin(a) * w * 0.1);
        ctx.lineTo(cx + Math.cos(a) * w * 0.5, cy + Math.sin(a) * w * 0.5);
        ctx.stroke();
      }
    }),
    { repeat: false },
  );
  kalupFaceTexture = made;
  return made;
}

// ---------------------------------------------------------------------------
// Deck 6: pole dome with the heavy gun's mount and the observatory
// ---------------------------------------------------------------------------
function deck6(s: Shell): void {
  const { c } = s;
  const { b, M, kit } = c;
  const d = DECKS[5]!;
  const y = d.y;
  shell(s, d, { ceiling: false, lining: M.wallBlue });
  const top = CY + LINING_R;

  // dome ribs along the meridians, and a ring of light half way up
  const ribR = LINING_R - 0.12;
  const t0 = Math.asin((y - CY) / ribR);
  for (let i = 0; i < 12; i++) {
    const g = new THREE.TorusGeometry(ribR, 0.14, 6, 20, Math.PI / 2 - t0);
    g.rotateZ(t0);
    b.add(g, M.trim, transform(0, CY, 0, i * 30 * DEG + Math.PI / 2), { collide: false, uv: "keep" });
  }
  for (const yy of [y + 3.6, y + 7.6]) {
    const r = radiusAt(yy, LINING_R) - 0.1;
    b.add(arcSlab(r - 0.22, r, 0, TAU, yy - 0.12, yy + 0.12, 96), M.trim, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(r - 0.25, r - 0.2, 0, TAU, yy - 0.07, yy + 0.07, 96), M.lightCool, undefined, { collide: false, uv: "keep" });
  }
  for (let i = 0; i < 6; i++) lamp(s, d, 14, i * 60 + 30, { color: COOL, intensity: 70, distance: 22, drop: 3.6 });

  // the pole gun: breech and energy feed over the shaft's cap, on hydraulic rams
  const cap = y + 3.1;
  b.cyl(M.strut, 2.9, 3.3, 0.5, 0, cap, 0, { segments: 40 });
  b.cyl(M.steel, 1.7, 2.3, 1.6, 0, cap + 0.5, 0, { segments: 32 });
  b.cyl(M.hullDark, 1.5, 1.5, top - cap - 2.4, 0, cap + 2.1, 0, { segments: 32 });
  for (let k = 0; k < 6; k++) b.add(new THREE.TorusGeometry(1.58, 0.14, 10, 36), k % 2 ? M.copper : M.trim, transform(0, cap + 2.6 + k * 0.85, 0, 0, Math.PI / 2), { collide: false, uv: "keep" });
  for (let i = 0; i < 8; i++) {
    const p = polar(1.52, i * 45 * DEG, 0);
    b.block(M.lightAmber, 0.12, 2.6, 0.04, p.x, cap + 3.1, p.z, i * 45 * DEG, { collide: false, uv: "keep" });
  }
  b.cyl(M.strut, 2.6, 1.6, 0.9, 0, top - 1.1, 0, { collide: false, segments: 32 });
  for (let i = 0; i < 4; i++) {
    const a = (45 + i * 90) * DEG;
    const foot = polar(7.2, a, y);
    const head = polar(1.9, a, cap + 4.6);
    const mid = foot.clone().lerp(head, 0.55);
    b.cyl(M.strut, 0.7, 0.85, 0.4, foot.x, y, foot.z, { segments: 16 });
    b.rod(M.strut, foot.clone().add(V(0, 0.3, 0)), mid, 0.3, { segments: 14, collide: true });
    b.rod(M.chrome, mid, head, 0.18, { segments: 14 });
    b.sphere(M.trim, 0.36, head.x, head.y, head.z, { collide: false, segments: 12 });
  }
  s.lights.push({ deck: 6, position: V(3.2, cap + 3.4, 0), color: 0xffa838, intensity: 26, distance: 12 });
  s.lights.push({ deck: 6, position: V(-3.2, cap + 3.4, 0), color: 0xffa838, intensity: 26, distance: 12 });
  kit.signs.plate(b, "POLGESCHÜTZ", "Schweres Gegenpolgeschütz", transform(0, y + 3.0, SHAFT_R + SHAFT_WALL + 0.3, 0), 2.0, "warn");
  kit.signs.plate(b, "POLGESCHÜTZ", "Schweres Gegenpolgeschütz", transform(0, y + 3.0, -(SHAFT_R + SHAFT_WALL + 0.3), Math.PI), 2.0, "warn");

  // its power plant: four converter blocks, fed by heavy lines
  for (const [i, aDeg] of [0, 90, 180, 270].entries()) {
    const p = polar(13.5, aDeg * DEG, y);
    b.at(p.x, y, p.z, aDeg * DEG, () => {
      b.block(M.consoleBody, 3.4, 2.4, 2.2, 0, 0, 0);
      b.block(M.trim, 3.5, 0.14, 2.3, 0, 2.4, 0, 0, { collide: false });
      for (let k = 0; k < 4; k++) b.block(k % 2 ? M.lightAmber : M.lightCyan, 2.6, 0.07, 0.02, 0, 0.6 + k * 0.45, -1.11, 0, { collide: false, uv: "keep" });
      b.cyl(M.copper, 0.3, 0.3, 0.5, -1.0, 2.4, 0, { collide: false, segments: 12 });
      b.cyl(M.copper, 0.3, 0.3, 0.5, 1.0, 2.4, 0, { collide: false, segments: 12 });
      kit.signs.plate(b, `UMFORMER ${i + 1}`, "Energieversorgung Polgeschütz", transform(0, 1.95, -1.115, Math.PI), 1.7, "warn");
    });
    pipe(c, [polar(13.5, aDeg * DEG, y + 2.9).add(V(0, 0, 0)), polar(13.5, aDeg * DEG, y + 4.4), polar(2.4, aDeg * DEG, cap + 1.3)], 0.2, M.copper);
  }
  // walkway round the mount, fire-control repeaters
  floorRing(c, 8.4, y, 0.25, M.hazard);
  for (const [a0, a1] of [
    [20, 70],
    [110, 160],
    [200, 250],
    [290, 340],
  ] as const) arcRailing(c, 8.9, a0 * DEG, a1 * DEG, y);
  for (const [i, aDeg] of [135, 315].entries()) {
    const p = polar(10.6, aDeg * DEG, y);
    console_(c, p.x, y, p.z, aDeg * DEG, { w: 2.2, variant: 7 + i * 8, tall: true });
    seat(c, ...polar(11.5, aDeg * DEG, y).toArray(), aDeg * DEG + Math.PI);
  }

  // observatory: a reflector on a fork mount, under a port in the dome
  const op = polar(18.2, 45 * DEG, y);
  b.at(op.x, y, op.z, 45 * DEG, () => {
    b.cyl(M.trim, 1.3, 1.5, 0.4, 0, 0, 0, { segments: 24 });
    b.cyl(M.steel, 0.45, 0.6, 1.4, 0, 0.4, 0, { segments: 16 });
    for (const sx of [-1, 1]) b.block(M.strut, 0.2, 1.4, 0.5, sx * 0.75, 1.6, 0, 0, { collide: false });
    b.block(M.strut, 1.7, 0.25, 0.5, 0, 1.6, 0, 0, { collide: false });
    const tilt = -0.75;
    b.add(new THREE.CylinderGeometry(0.55, 0.55, 3.4, 24), M.paintWhite, transform(0, 2.9, -0.3, 0, tilt), { collide: false, uv: "keep" });
    b.add(new THREE.CylinderGeometry(0.6, 0.6, 0.3, 24), M.trim, transform(0, 2.9 + 1.55 * Math.cos(tilt), -0.3 + 1.55 * Math.sin(tilt), 0, tilt), { collide: false, uv: "keep" });
    b.add(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 12), M.trim, transform(0.5, 2.5, 0.6, 0, tilt), { collide: false, uv: "keep" });
    b.collider(new THREE.CylinderGeometry(1.2, 1.2, 3, 10), transform(0, 1.5, 0));
    console_(c, 2.4, 0, 0.6, -Math.PI / 2, { w: 1.5, variant: 4 });
    seat(c, 3.3, 0, 0.6, Math.PI / 2);
  });
  kit.signs.plate(b, "OBSERVATORIUM", "", transform(op.x - 2.2, y + 0.5, op.z - 2.2, 225 * DEG), 1.5);
  // spare barrels and tool chests
  const rng = s.rng;
  for (const [aDeg, n] of [
    [200, 3],
    [255, 2],
    [100, 2],
  ] as const) {
    const p = polar(19.5, aDeg * DEG, y);
    crateStack(c, rng, p.x, y, p.z, aDeg * DEG + Math.PI / 2, n);
  }
  void crate;
}

export interface Interior {
  lights: LightSpot[];
  glow: THREE.Mesh[];
  panorama: PanoramaSlot;
  holo: THREE.Object3D;
  transmitterField: THREE.Mesh;
}

/** Builds all six decks into the builder. `lining1` is the clipped lining material for deck 1. */
export function buildInterior(c: Ctx, lining1: THREE.Material): Interior {
  const s: Shell = { c, lights: [], rng: new Rng(4711) };
  shaftCommon(s);
  deck1(s, lining1);
  deck2(s);
  const { glow } = deck3(s);
  const { panorama, holo } = deck4(s);
  const { field } = deck5(s);
  deck6(s);
  return { lights: s.lights, glow, panorama, holo, transmitterField: field };
}
