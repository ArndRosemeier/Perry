import * as THREE from "three";
import { arcSlab, cylinderUv, floorDisc } from "../../engine/builder";
import type { CellSpec, PortalSpec } from "../../engine/cells";
import { shaftField } from "../effects";
import { DECK_NAMES, LOCK, SHAFT_DOORS, SHAFT_DOOR_H, SHAFT_DOOR_W, SHAFT_R, SHAFT_TOP, SHAFT_WALL, STOPS, type Stop, deckY } from "./layout";
import { COOL, DEG, type GCtx, K, V, box, chunk, doorPortal, drum, finish, floorLine, lamp, polar, sign, transform } from "./parts";

/** The ceiling of the lock hall, where the shaft's tube begins. */
export const SHAFT_FOOT = LOCK.top;

/** The state of the rider, for the shaft's field (set by the game every frame). */
export const fieldState = { flow: 0.25, riderY: 0, active: 0 };

const TUBE_IN = SHAFT_R;
const TUBE_MID = SHAFT_R + SHAFT_WALL / 2;
const TUBE_OUT = SHAFT_R + SHAFT_WALL;
/** Inner edge of the landings at the doorways (the field reaches to SHAFT_R - 0.3). */
const LANDING_IN = SHAFT_R - 0.45;

function doorsAt(): { a: number; w: number; h: number }[] {
  return SHAFT_DOORS.map((d) => ({ a: d * DEG, w: SHAFT_DOOR_W, h: SHAFT_DOOR_H }));
}

/**
 * The main antigrav shaft: a tube 10 m across from the lock hall's ceiling to the pole gun's
 * deck. It opens at every stop; at the other 34 decks it passes closed doors with their deck
 * numbers, so a ride shows how far it goes.
 */
export function shaftSpec(make: (area: string, seed: number) => GCtx): CellSpec {
  const portals: PortalSpec[] = [{ to: "lock", corners: [V(-TUBE_IN, SHAFT_FOOT, -TUBE_IN), V(TUBE_IN, SHAFT_FOOT, -TUBE_IN), V(TUBE_IN, SHAFT_FOOT, TUBE_IN), V(-TUBE_IN, SHAFT_FOOT, TUBE_IN)] }];
  for (const s of STOPS) {
    if (s.id === "lock") continue;
    for (const d of SHAFT_DOORS) portals.push({ to: `${s.id}:lobby`, corners: doorPortal(TUBE_IN, d * DEG, SHAFT_DOOR_W, s.y, SHAFT_DOOR_H) });
  }
  return {
    id: "shaft",
    boxes: [box(0, (SHAFT_FOOT + SHAFT_TOP) / 2, 0, TUBE_OUT * 2, SHAFT_TOP - SHAFT_FOOT, TUBE_OUT * 2)],
    contains: (p) => Math.hypot(p.x, p.z) < TUBE_IN + 0.1,
    priority: 2,
    portals,
    build: () => buildShaft(make("shaft", 4200)),
  };
}

function buildShaft(c0: GCtx) {
  const stopYs = STOPS.filter((s) => s.id !== "lock").map((s) => s.y);
  // the tube between stops, in pieces of about 60 m so the renderer can leave out what is off screen
  let from = SHAFT_FOOT;
  let c = chunk(c0);
  let chunkStart = from;
  const tube = (y0: number, y1: number) => {
    if (y1 - y0 < 0.01) return;
    const g = arcSlab(TUBE_IN, TUBE_MID, 0, Math.PI * 2, y0, y1, 64);
    cylinderUv(g, 3);
    c.b.add(g, c.G.bulkhead, undefined, { uv: "keep" });
  };
  for (const y of stopYs) {
    tube(from, y);
    // the doorways of the stop
    drum(c, (TUBE_IN + TUBE_MID) / 2, TUBE_MID - TUBE_IN, y, y + SHAFT_DOOR_H + 1.6, 0, Math.PI * 2, c.G.bulkhead, doorsAt());
    // a landing at each doorway, out into the field: the rider steps off onto it, level with the deck
    for (const d of SHAFT_DOORS) {
      const a = d * DEG;
      const half = (SHAFT_DOOR_W / 2 + 0.15) / TUBE_IN;
      c.b.add(arcSlab(LANDING_IN, TUBE_IN, a - half, a + half, y - 0.22, y, 6), c.M.trim, undefined, { uvScale: 2 });
      c.b.add(arcSlab(LANDING_IN - 0.012, LANDING_IN, a - half, a + half, y - 0.16, y - 0.06, 6), c.M.lightCyan, undefined, K);
    }
    from = y + SHAFT_DOOR_H + 1.6;
    if (from - chunkStart > 60) {
      c = chunk(c0);
      chunkStart = from;
    }
  }
  tube(from, SHAFT_TOP);

  // closed doors and deck numbers at every main deck the shaft passes without stopping
  for (let n = 2; n <= 42; n++) {
    const y = deckY(n);
    if (y < SHAFT_FOOT + 1 || y > SHAFT_TOP - 3) continue;
    const s = STOPS.find((st) => st.deck === n);
    const cc = chunk(c0);
    const sy = s ? s.y : y;
    if (!s) {
      for (const d of SHAFT_DOORS) {
        const a = d * DEG;
        const p = polar(TUBE_IN - 0.06, a, 0);
        // a sealed door: two leaves in a frame, with the seam lit
        cc.b.block(cc.M.trim, SHAFT_DOOR_W + 0.6, SHAFT_DOOR_H + 0.3, 0.12, p.x, y, p.z, a, K);
        const q = polar(TUBE_IN - 0.13, a, 0);
        cc.b.block(cc.M.wallBlue, SHAFT_DOOR_W - 0.1, SHAFT_DOOR_H - 0.1, 0.06, q.x, y + 0.05, q.z, a, K);
        const l = polar(TUBE_IN - 0.17, a, 0);
        cc.b.block(cc.M.lightCyan, 0.04, SHAFT_DOOR_H - 0.4, 0.02, l.x, y + 0.2, l.z, a, K);
      }
    }
    // the deck number over two of the doorways, and a ring of light at floor level
    for (const d of [45, 225]) {
      const p = polar(TUBE_IN - 0.05, d * DEG, sy + SHAFT_DOOR_H - 0.6);
      sign(cc, `DECK ${n}`, s ? s.name : DECK_NAMES[n] ?? "", p, d * DEG + Math.PI, 2.4, "deck");
    }
    cc.b.add(arcSlab(TUBE_IN - 0.06, TUBE_IN, 0, Math.PI * 2, sy - 0.18, sy - 0.04, 64), s ? cc.M.lightCyan : cc.M.lightCool, undefined, K);
  }

  // light strips the whole height, between the doorways
  const strips = chunk(c0);
  for (const aDeg of [45, 135, 225, 315]) {
    for (const off of [-9, 9]) {
      const a = (aDeg + off) * DEG;
      const p = polar(TUBE_IN - 0.04, a, 0);
      strips.b.block(strips.M.trim, 0.3, SHAFT_TOP - SHAFT_FOOT, 0.07, p.x, SHAFT_FOOT, p.z, a, K);
      const q = polar(TUBE_IN - 0.08, a, 0);
      strips.b.block(strips.M.lightCool, 0.12, SHAFT_TOP - SHAFT_FOOT - 0.4, 0.02, q.x, SHAFT_FOOT + 0.2, q.z, a, K);
    }
  }
  // the cap and its field projector
  strips.b.add(floorDisc(TUBE_OUT + 0.4, SHAFT_TOP + 0.6, 0.6, []), strips.M.trim, undefined, { uv: "keep" });
  strips.b.cyl(strips.M.steel, 2.4, 3.2, 0.6, 0, SHAFT_TOP - 0.6, 0, { collide: false, segments: 40 });
  strips.b.cyl(strips.M.lightCyan, 2.2, 2.2, 0.05, 0, SHAFT_TOP - 0.65, 0, { collide: false, segments: 40 });

  // the field, all the way up
  const field = shaftField({ radius: TUBE_IN - 0.25, y0: LOCK.y, y1: SHAFT_TOP });
  c0.extras.push(field.mesh);
  c0.ticks.push((dt) => field.update(dt, fieldState.flow, fieldState.riderY, fieldState.active));
  lamp(c0, V(0, SHAFT_TOP - 2, 0), { color: COOL, intensity: 40, distance: 20 });
  return finish(c0, "shaft");
}

/**
 * The lobby round the shaft at a stop: a ring room between the tube and a drum wall with
 * doorways out to the deck. Returns the portals out of it (the shaft's portals into it are
 * the shaft's).
 */
export function lobby(c: GCtx, s: Stop, rOut: number, h: number, doors: { a: number; w: number; h: number }[], o: { floor?: THREE.Material; wall?: THREE.Material } = {}): void {
  const { b, M, G } = c;
  const y = s.y;
  b.add(arcSlab(TUBE_OUT, rOut, 0, Math.PI * 2, y - 0.6, y, 96), o.floor ?? M.deck, undefined, { uvScale: 3.2 });
  b.add(arcSlab(TUBE_OUT, rOut + 0.5, 0, Math.PI * 2, y + h, y + h + 0.6, 96), M.ceiling, undefined, { uvScale: 2.4 });
  // the outer face of the shaft's tube, with its doorways
  drum(c, TUBE_MID + SHAFT_WALL / 4, SHAFT_WALL / 2, y, y + h, 0, Math.PI * 2, G.bulkhead, doorsAt());
  // the lobby's own wall, with the doorways out
  drum(c, rOut + 0.25, 0.5, y, y + h, 0, Math.PI * 2, o.wall ?? G.bulkhead, doors);
  // between the doorways: an information screen with lit strips beside it
  const between = doors.map((d, i) => {
    const n = doors[(i + 1) % doors.length]!;
    const span = (n.a - d.a + Math.PI * 4) % (Math.PI * 2) || Math.PI * 2;
    return d.a + span / 2;
  });
  for (const [i, a] of between.entries()) {
    const m = transform(...polar(rOut - 0.02, a, y + 1.9).toArray(), a + Math.PI);
    b.add(new THREE.BoxGeometry(2.6, 1.6, 0.08), M.gunmetal, m, K);
    c.kit.screens.quad(b, 2.4, 1.4, m.clone().multiply(transform(0, 0, 0.05)), 30 + i + s.deck);
    for (const side of [-1, 1]) b.add(new THREE.BoxGeometry(0.08, h - 0.6, 0.04), M.lightCool, m.clone().multiply(transform(side * 1.7, h / 2 - 1.9, 0.02)), K);
  }
  // light: a ring in the ceiling, a lit edge round the shaft
  const ringR = (TUBE_OUT + rOut) / 2;
  b.add(arcSlab(ringR - 0.35, ringR + 0.35, 0, Math.PI * 2, y + h - 0.08, y + h, 96), M.trim, undefined, K);
  b.add(arcSlab(ringR - 0.25, ringR + 0.25, 0, Math.PI * 2, y + h - 0.11, y + h - 0.07, 96), M.lightCool, undefined, K);
  floorLine(c, TUBE_OUT + 0.6, y, 0.14);
  b.add(arcSlab(TUBE_OUT, TUBE_OUT + 0.08, 0, Math.PI * 2, y + 0.01, y + 0.03, 96), M.lightCyan, undefined, K);
  for (const d of SHAFT_DOORS) {
    const a = d * DEG;
    const p = polar(TUBE_OUT + 0.03, a, y + SHAFT_DOOR_H + 0.55);
    sign(c, `DECK ${s.deck}`, s.name, p, a, 2.2, "deck");
  }
  for (let i = 0; i < 8; i++) lamp(c, polar(ringR, (i * 45 + 22.5) * DEG, y + h - 0.6), { color: COOL, intensity: 26, distance: 12 });
}

/** The portals from a lobby out through its doorways. */
export function lobbyPortals(to: (a: number) => string, rOut: number, y: number, doors: { a: number; w: number; h: number }[]): PortalSpec[] {
  return doors.map((d) => ({ to: to(d.a), corners: doorPortal(rOut + 0.5, d.a, d.w, y, d.h) }));
}
