import * as THREE from "three";
import { arcSlab, cylinderUv, scaleUv, sphereZone } from "../../engine/builder";
import type { CellSpec } from "../../engine/cells";
import { bunk, console_, locker, medBed, railing, rounded, seat, stool, table } from "../props";
import { GCY, LINING, SHAFT_TOP, liningAt, stop } from "./layout";
import {
  COOL,
  DEG,
  type GCtx,
  K,
  TAU,
  V,
  WARM,
  box,
  chunk,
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
  ringHall,
  sign,
  transform,
} from "./parts";
import { lobby, lobbyPortals } from "./shaft";

const DOORS = [0, 90, 180, 270].map((d) => ({ a: d * DEG, w: 4.6, h: 3.8 }));
const CORE = 14;

// ---------------------------------------------------------------------------
// Deck 39: the hangar of the 80 fighters and 110 three-man destroyers
// ---------------------------------------------------------------------------

const FS = stop("fighters");
const FY = FS.y;
const FH = 15;
/** The craft stand in five rings, their noses out toward the launch locks. */
const F_RINGS: { r: number; n: number; kind: "fighter" | "destroyer" }[] = [
  { r: 52, n: 16, kind: "fighter" },
  { r: 84, n: 26, kind: "fighter" },
  { r: 116, n: 38, kind: "fighter" },
  { r: 150, n: 50, kind: "destroyer" },
  { r: 186, n: 60, kind: "destroyer" },
];

export function fighterSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  const rOut = liningAt(FY) + 1;
  return [
    {
      id: "fighters:lobby",
      boxes: [box(0, FY + 2.4, 0, CORE * 2 + 1, 5, CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < CORE + 0.5,
      portals: lobbyPortals(() => "fighters", CORE, FY, DOORS),
      build: () => {
        const c = make("fighters", 6600);
        lobby(c, FS, CORE, 4.6, DOORS);
        return finish(c, "fighters:lobby");
      },
    },
    {
      id: "fighters",
      boxes: [box(0, FY + FH / 2, 0, rOut * 2, FH + 2, rOut * 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= CORE + 0.5,
      portals: [],
      build: () => buildFighters(make("fighters", 6601)),
    },
  ];
}

/** Wings, fins: a flat outline (x, z pairs) extruded `t` thick, lying in the X-Z plane. */
function plate(pts: [number, number][], t: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0]![0], -pts[0]![1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i]![0], -pts[i]![1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 2 });
  g.rotateX(Math.PI / 2);
  g.translate(0, t / 2, 0);
  return g;
}

/** A body of revolution along +Z from radii at stations (z, r). */
function body(stations: [number, number][], seg = 24): THREE.BufferGeometry {
  const pts = stations.map(([z, r]) => new THREE.Vector2(Math.max(0.001, r), z));
  const g = new THREE.LatheGeometry(pts, seg);
  g.rotateX(Math.PI / 2);
  return g;
}

let nozzleMat: THREE.MeshStandardMaterial | null = null;
/** Drive nozzles of parked craft: idling, a faint glow, not the field energy's blaze. */
function nozzle(): THREE.MeshStandardMaterial {
  if (!nozzleMat) {
    nozzleMat = new THREE.MeshStandardMaterial({ color: "#0b1219", emissive: "#3f9dd8", emissiveIntensity: 0.55, roughness: 0.4, metalness: 0.6 });
    nozzleMat.name = "craftNozzle";
  }
  return nozzleMat;
}

function fighterProto(c: GCtx, lo: boolean) {
  return proto(c, lo ? "fighterLo" : "fighter", (pc) => {
    const { b, M } = pc;
    const seg = lo ? 10 : 28;
    const y = 2.1;
    // fuselage, nose to +Z
    const fus = body(
      [
        [-6.2, 0.6],
        [-5.6, 1.0],
        [-3, 1.15],
        [1, 1.05],
        [4, 0.7],
        [6.2, 0.18],
        [6.6, 0.0],
      ],
      seg,
    );
    fus.scale(1, 0.75, 1);
    b.add(fus, M.white, transform(0, y, 0), K);
    // delta wings with dog-tooth tips, and a dark leading strip
    b.add(plate([[0.6, 2.4], [6.2, -3.6], [6.4, -5.4], [0.6, -5.6], [-0.6, -5.6], [-6.4, -5.4], [-6.2, -3.6], [-0.6, 2.4]], 0.22), M.white, transform(0, y - 0.25, 0), K);
    if (!lo) {
      for (const s of [-1, 1]) {
        b.add(new THREE.BoxGeometry(0.6, 0.26, 1.6), M.paintRed, transform(s * 5.6, y - 0.25, -4.4), K);
        b.add(new THREE.BoxGeometry(0.3, 0.3, 2.2), M.gunmetal, transform(s * 6.35, y - 0.25, -3.4), K);
        b.rod(M.gunmetal, V(s * 6.35, y - 0.25, -2.3), V(s * 6.35, y - 0.25, 0.4), 0.09, { segments: 8, collide: false });
      }
      // twin fins
      for (const s of [-1, 1]) {
        const fin = new THREE.BoxGeometry(0.12, 1.7, 2.4);
        fin.translate(0, 0.85, 0);
        // sweep the fin's top back
        const pos = fin.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 1) pos.setZ(i, pos.getZ(i) - 1.1);
        fin.computeVertexNormals();
        b.add(fin, M.white, transform(s * 1.25, y + 0.45, -4.6, 0, 0, -s * 0.32), K);
      }
    }
    // canopy
    const can = new THREE.SphereGeometry(0.75, seg, lo ? 6 : 12, 0, TAU, 0, Math.PI / 2);
    can.scale(1, 0.7, 2.4);
    b.add(can, M.glassDark, transform(0, y + 0.55, 1.6), K);
    // engines
    for (const s of [-1, 1]) {
      b.add(body([[-6.4, 0.55], [-6.0, 0.62], [-2, 0.62], [-1.2, 0.4]], seg), M.trim, transform(s * 1.25, y - 0.1, 0), K);
      b.add(new THREE.CircleGeometry(0.45, seg), nozzle(), transform(s * 1.25, y - 0.1, -6.42, Math.PI), K);
    }
    // landing gear
    if (!lo) {
      for (const [x, z] of [[0, 3.2], [-2.4, -2.4], [2.4, -2.4]] as const) {
        b.rod(M.steel, V(x, 0.3, z), V(x, y - 0.6, z), 0.09, { segments: 8, collide: false });
        b.cyl(M.rubber, 0.3, 0.3, 0.22, x, 0.0, z, { segments: 14, collide: false });
      }
    }
    if (!lo) b.collider(new THREE.BoxGeometry(12.8, 2.6, 13), transform(0, y, 0));
  });
}

function destroyerProto(c: GCtx, lo: boolean) {
  return proto(c, lo ? "destroyerLo" : "destroyer", (pc) => {
    const { b, M, G } = pc;
    const seg = lo ? 10 : 28;
    const y = 2.6;
    // a heavier wedge: flat body, swept wing roots, three-seat canopy, one big drive
    const hull = body(
      [
        [-9, 1.4],
        [-8.4, 2.1],
        [-4, 2.4],
        [2, 2.1],
        [6, 1.2],
        [8.6, 0.3],
        [9, 0],
      ],
      seg,
    );
    hull.scale(1.25, 0.6, 1);
    b.add(hull, G.boatHull, transform(0, y, 0), { uv: "keep", collide: false });
    b.add(plate([[1.4, 3], [8.2, -5.2], [8.2, -7.6], [1.6, -8.6], [-1.6, -8.6], [-8.2, -7.6], [-8.2, -5.2], [-1.4, 3]], 0.36), G.boatHull, transform(0, y - 0.2, 0), K);
    const can = new THREE.SphereGeometry(1.1, seg, lo ? 6 : 12, 0, TAU, 0, Math.PI / 2);
    can.scale(1.2, 0.6, 2.8);
    b.add(can, M.glassDark, transform(0, y + 1.0, 2.4), K);
    b.add(body([[-9.4, 1.3], [-8.8, 1.5], [-5, 1.5], [-4, 1.0]], seg), M.trim, transform(0, y, 0), K);
    b.add(new THREE.CircleGeometry(1.05, seg), nozzle(), transform(0, y, -9.42, Math.PI), K);
    if (!lo) {
      // wing guns, a dorsal sensor fin, markings
      for (const s of [-1, 1]) {
        b.rod(M.gunmetal, V(s * 6.4, y - 0.1, -4.5), V(s * 6.4, y - 0.1, 1.5), 0.2, { segments: 10, collide: false });
        b.add(new THREE.BoxGeometry(1.2, 0.4, 2.8), M.paintOrange, transform(s * 7.4, y - 0.2, -6.6), K);
      }
      const fin = new THREE.BoxGeometry(0.16, 1.6, 3.4);
      fin.translate(0, 0.8, 0);
      const pos = fin.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 1) pos.setZ(i, pos.getZ(i) - 1.6);
      fin.computeVertexNormals();
      b.add(fin, M.trim, transform(0, y + 1.1, -5.6), K);
      for (const [x, z] of [[0, 5.2], [-3.4, -3.4], [3.4, -3.4]] as const) {
        b.rod(M.steel, V(x, 0.35, z), V(x, y - 1.2, z), 0.13, { segments: 8, collide: false });
        b.cyl(M.rubber, 0.38, 0.38, 0.28, x, 0.0, z, { segments: 14, collide: false });
      }
      b.collider(new THREE.BoxGeometry(17, 3.4, 18.5), transform(0, y, 0));
    }
  });
}

function buildFighters(c: GCtx) {
  const { b, M } = c;
  const y = FY;
  ringHall(c, { y, h: FH, rCore: CORE, doors: DOORS, sectors: 12, ribEvery: 10 * DEG, girderEvery: 6 * DEG });
  const rOut = liningAt(y);
  // parking bays: a painted box for every craft, taxi lanes between the rings
  const fighters: THREE.Matrix4[] = [];
  const destroyers: THREE.Matrix4[] = [];
  for (const ring of F_RINGS) {
    for (let i = 0; i < ring.n; i++) {
      const a = ((i + (ring.r % 2) * 0.5) / ring.n) * TAU;
      const p = polar(ring.r, a, y);
      (ring.kind === "fighter" ? fighters : destroyers).push(transform(p.x, y, p.z, a));
    }
    floorLine(c, ring.r + (ring.kind === "fighter" ? 8 : 11), y, 0.3, 0, TAU, M.paintYellow);
    floorLine(c, ring.r - (ring.kind === "fighter" ? 8 : 11), y, 0.3, 0, TAU, M.paintYellow);
  }
  for (let i = 0; i < 24; i++) radialLine(c, (i + 0.5) * 15 * DEG, CORE + 4, rOut - 6, y, 0.25);
  place(c, "fighters", [{ proto: fighterProto(c, false), maxDistance: 140 }, { proto: fighterProto(c, true), maxDistance: 600 }], fighters);
  place(c, "destroyers", [{ proto: destroyerProto(c, false), maxDistance: 160 }, { proto: destroyerProto(c, true), maxDistance: 600 }], destroyers);
  // launch catapults: rails from the outer ring to the hatches in the lining
  for (let i = 0; i < 24; i++) {
    const a = (i * 15 + 7.5) * DEG;
    const cc = chunk(c);
    const p0 = polar(198, a, y);
    const p1 = polar(rOut - 2, a, y);
    for (const s of [-1, 1]) {
      const off = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(s * 1.6);
      cc.b.add(new THREE.BoxGeometry(0.4, 0.12, p0.distanceTo(p1)), M.steel, transform((p0.x + p1.x) / 2 + off.x, y + 0.06, (p0.z + p1.z) / 2 + off.z, a), K);
    }
    // the hatch in the hull: a frame with a shut armoured door and a light over it
    const m = onLining(y + 6, a, 0.4);
    cc.b.add(new THREE.BoxGeometry(14, 9, 0.6), M.hullDark, m, K);
    cc.b.add(new THREE.BoxGeometry(15, 0.5, 1.0), M.trim, m.clone().multiply(transform(0, 4.6, 0.3)), K);
    cc.b.add(new THREE.BoxGeometry(13, 0.18, 0.7), M.hazard, m.clone().multiply(transform(0, -4.3, 0.3)), K);
    cc.b.add(new THREE.BoxGeometry(0.4, 9, 0.7), M.lightAmber, m.clone().multiply(transform(-7.2, 0, 0.3)), K);
    cc.b.add(new THREE.BoxGeometry(0.4, 9, 0.7), M.lightAmber, m.clone().multiply(transform(7.2, 0, 0.3)), K);
  }
  // service: a control tower at the core, a tug at each lane
  for (let i = 0; i < 4; i++) {
    const a = (i * 90 + 45) * DEG;
    const p = polar(CORE + 7, a, y);
    b.at(p.x, y, p.z, a, () => {
      b.add(rounded(6, 4.4, 4, 0.2), M.gunmetal, transform(0, 2.2, 0), K);
      b.add(rounded(6.2, 1.4, 4.2, 0.2), M.glassDark, transform(0, 3.4, 0), K);
      b.add(new THREE.BoxGeometry(6.3, 0.1, 4.3), M.lightCyan, transform(0, 2.62, 0), K);
      b.collider(new THREE.BoxGeometry(6, 4.4, 4), transform(0, 2.2, 0));
    });
    sign(c, "FLUGKONTROLLE", "Jäger · Zerstörer", polar(CORE + 7, a, y + 5.4), a, 4);
  }
  for (const d of DOORS) sign(c, "DECK 39  ·  JÄGERHANGAR", "80 Jäger · 110 Drei-Mann-Zerstörer", polar(CORE + 1.05, d.a, y + 5.4), d.a, 6);
  for (let i = 0; i < 12; i++) {
    lamp(c, polar(70, (i * 30 + 15) * DEG, y + FH - 2), { color: COOL, intensity: 900, distance: 60 });
    lamp(c, polar(160, (i * 30) * DEG, y + FH - 3), { color: COOL, intensity: 1400, distance: 70 });
  }
  return finish(c, "fighters");
}

// ---------------------------------------------------------------------------
// Deck 40: the crew deck: a mess hall round the shaft, a ring corridor, cabins, the sick bay
// ---------------------------------------------------------------------------

const CS = stop("crew");
const CY = CS.y;
const CH = 4.4;
const MESS = 34;
const RING_IN = MESS + 1;
const RING_OUT = RING_IN + 4;
const CAB_OUT = RING_OUT + 7;
const MESS_DOORS = [45, 135, 225, 315].map((d) => ({ a: d * DEG, w: 3.6, h: 3 }));
/** Cabins along the ring, every 6°; four stand open. */
const CABIN_STEP = 6;
const OPEN_CABINS = [12, 102, 192, 282];
const SICKBAY = { a0: 156 * DEG, a1: 180 * DEG };

export function crewSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  return [
    {
      id: "crew:lobby",
      boxes: [box(0, CY + 2.4, 0, CORE * 2 + 1, 5, CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < CORE + 0.5,
      portals: lobbyPortals(() => "crew", CORE, CY, DOORS),
      build: () => {
        const c = make("crew", 7700);
        lobby(c, CS, CORE, 4.6, DOORS, { floor: c.M.deck });
        return finish(c, "crew:lobby");
      },
    },
    {
      id: "crew",
      boxes: [box(0, CY + CH / 2, 0, MESS * 2 + 2, CH + 1, MESS * 2 + 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= CORE + 0.5 && Math.hypot(p.x, p.z) < MESS + 0.5,
      portals: MESS_DOORS.map((d) => ({ to: "crew:ring", corners: doorPortalAt(MESS + 0.5, d.a, d.w, CY, d.h) })),
      build: () => buildMess(make("crew", 7701)),
    },
    {
      id: "crew:ring",
      boxes: [box(0, CY + CH / 2, 0, CAB_OUT * 2 + 2, CH + 1, CAB_OUT * 2 + 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= MESS + 0.5,
      portals: [],
      build: () => buildRing(make("crew", 7702)),
    },
  ];
}

function doorPortalAt(r: number, a: number, w: number, y0: number, h: number): THREE.Vector3[] {
  const t = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(w / 2);
  const p = polar(r, a, y0);
  return [p.clone().sub(t), p.clone().add(t), p.clone().add(t).setY(y0 + h), p.clone().sub(t).setY(y0 + h)];
}

function buildMess(c: GCtx) {
  const { b, M } = c;
  const y = CY;
  b.add(arcSlab(CORE + 0.5, MESS + 0.5, 0, TAU, y - 0.6, y, 160), M.deck, undefined, { uvScale: 2.4 });
  // a carpet ring under the tables, planters round the core
  b.add(arcSlab(17.5, 32, 0, TAU, y + 0.003, y + 0.02, 160), M.fabricBlue, undefined, { ...K, uvScale: 1 });
  for (let i = 0; i < 8; i++) {
    const a = (i * 45 + 22.5) * DEG;
    const p = polar(CORE + 2.2, a, y);
    b.add(rounded(2.6, 0.8, 1.2, 0.1), M.shell, transform(p.x, y + 0.4, p.z, a), K);
    b.add(new THREE.BoxGeometry(2.3, 0.5, 0.9), M.leaf, transform(p.x, y + 1.0, p.z, a), K);
    b.collider(new THREE.BoxGeometry(2.6, 0.8, 1.2), transform(p.x, y + 0.4, p.z, a));
  }
  const ceil = arcSlab(CORE + 0.5, MESS + 0.5, 0, TAU, y + CH, y + CH + 0.6, 160);
  b.add(ceil, M.ceiling, undefined, { uvScale: 2.4 });
  drum(c, CORE + 0.75, 0.5, y, y + CH, 0, TAU, M.wallBlue, DOORS);
  drum(c, MESS + 0.25, 0.5, y, y + CH, 0, TAU, M.wallBlue, MESS_DOORS);
  // light coves: rings in the ceiling, a warm band over the tables
  for (const r of [20, 27, 32]) {
    b.add(arcSlab(r - 0.5, r + 0.5, 0, TAU, y + CH - 0.1, y + CH, 128), M.trim, undefined, K);
    b.add(arcSlab(r - 0.4, r + 0.4, 0, TAU, y + CH - 0.13, y + CH - 0.09, 128), M.lightCool, undefined, K);
  }
  // tables of six in two rings, a food counter on one side, plants by the doors
  const tables: THREE.Matrix4[] = [];
  for (const [r, n] of [
    [21, 12],
    [28.5, 18],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * TAU;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 26 * DEG) continue;
      if (MESS_DOORS.some((d) => Math.abs(Math.atan2(Math.sin(a - d.a), Math.cos(a - d.a))) < 3.5 / r)) continue;
      const p = polar(r, a, y);
      tables.push(transform(p.x, y, p.z, a));
    }
  }
  const tp = proto(c, "messTable", (pc) => {
    table(pc, 0, 0, 0, 0, 1.2, 2.6);
    for (const s of [-1, 1]) for (const z of [-0.85, 0, 0.85]) stool(pc, s * 1.05, 0, z);
  });
  place(c, "messTables", [{ proto: tp, maxDistance: 70 }], tables);
  // the food counter, toward -Z
  for (let i = -3; i <= 3; i++) {
    const a = Math.PI + i * 4 * DEG;
    const p = polar(31.5, a, y);
    b.at(p.x, y, p.z, a + Math.PI, () => {
      b.add(rounded(2.3, 1.0, 0.9, 0.06), M.shell, transform(0, 0.5, 0), K);
      b.add(new THREE.BoxGeometry(2.1, 0.04, 0.6), M.glass, transform(0, 1.2, -0.1), K);
      b.add(new THREE.BoxGeometry(2.2, 0.02, 0.03), M.lightAmber, transform(0, 0.98, 0.46), K);
      b.collider(new THREE.BoxGeometry(2.3, 1, 0.9), transform(0, 0.5, 0));
    });
  }
  // picture screens round the wall: views of home, of the fleet
  for (let i = 0; i < 16; i++) {
    const a = (i * 22.5 + 11.25) * DEG;
    if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 20 * DEG) continue;
    const m = transform(...polar(MESS - 0.05, a, y + 2.1).toArray(), a + Math.PI);
    b.add(rounded(3.4, 1.9, 0.08, 0.03), M.gunmetal, m, K);
    c.kit.screens.quad(b, 3.2, 1.7, m.clone().multiply(transform(0, 0, 0.05)), 24 + (i % 6));
  }
  sign(c, "MESSE", "Speiseautomaten", polar(MESS - 0.1, Math.PI, y + 3.1), 0, 4);
  for (const d of DOORS) sign(c, "DECK 40  ·  MANNSCHAFTSDECK", "Messe · Kabinen · Bordklinik", polar(CORE + 1.05, d.a, y + 3.9), d.a, 5);
  for (const d of MESS_DOORS) sign(c, "KABINENRING", "", polar(MESS - 0.05, d.a, y + 3.4), d.a + Math.PI, 2.4, "door");
  for (let i = 0; i < 8; i++) lamp(c, polar(25, (i * 45 + 22.5) * DEG, y + CH - 0.5), { color: WARM, intensity: 90, distance: 18 });
  return finish(c, "crew");
}

function cabinProto(c: GCtx) {
  // an open cabin, door toward the corridor (-Z), 4.6 m wide and 6.5 m deep
  return proto(c, "cabin", (pc) => {
    const { b, M } = pc;
    bunk(pc, -1.4, 0, 4.4, Math.PI);
    locker(pc, 1.7, 0, 5.9, Math.PI, 1.0);
    table(pc, 1.4, 0, 2.6, 0, 1.2, 0.7);
    seat(pc, 1.4, 0, 1.8, 0);
    b.add(new THREE.BoxGeometry(2.4, 1.4, 0.05), M.glassDark, transform(-0.4, 1.7, 6.2), K);
    b.add(new THREE.BoxGeometry(2.2, 1.2, 0.04), M.lightCool, transform(-0.4, 1.7, 6.18), K);
  });
}

function buildRing(c: GCtx) {
  const { b, M } = c;
  const y = CY;
  // corridor floor and ceiling, its outer wall with a door every 6°
  b.add(arcSlab(MESS + 0.5, CAB_OUT + 0.5, 0, TAU, y - 0.6, y, 240), M.deck, undefined, { uvScale: 2.4 });
  b.add(arcSlab(MESS + 0.5, CAB_OUT + 0.5, 0, TAU, y + CH, y + CH + 0.6, 240), M.ceiling, undefined, { uvScale: 2.4 });
  drum(c, MESS + 0.75, 0.5, y, y + CH, 0, TAU, M.wall, MESS_DOORS);
  const doors = OPEN_CABINS.map((d) => ({ a: d * DEG, w: 1.6, h: 2.4 }));
  doors.push({ a: (SICKBAY.a0 + SICKBAY.a1) / 2, w: 3, h: 2.6 });
  drum(c, RING_OUT + 0.25, 0.5, y, y + CH, 0, TAU, M.wallBlue, doors);
  drum(c, CAB_OUT + 0.25, 0.5, y, y + CH, 0, TAU, M.wall);
  b.add(arcSlab(RING_IN + 1.6, RING_IN + 2.4, 0, TAU, y + CH - 0.08, y + CH, 240), M.trim, undefined, K);
  b.add(arcSlab(RING_IN + 1.7, RING_IN + 2.3, 0, TAU, y + CH - 0.11, y + CH - 0.07, 240), M.lightCool, undefined, K);
  floorLine(c, RING_IN + 0.3, y, 0.06, 0, TAU, M.lightCyan);
  floorLine(c, RING_OUT - 0.3, y, 0.06, 0, TAU, M.lightCyan);
  // closed cabin doors, every 6° (instanced), with name plates
  const shut: THREE.Matrix4[] = [];
  for (let d = 0; d < 360; d += CABIN_STEP) {
    if (OPEN_CABINS.includes(d)) continue;
    const a = d * DEG;
    if (a > SICKBAY.a0 - 2 * DEG && a < SICKBAY.a1 + 2 * DEG) continue;
    if (MESS_DOORS.some((m) => Math.abs(m.a - a) < 2.5 * DEG)) continue;
    const p = polar(RING_OUT - 0.02, a, y);
    shut.push(transform(p.x, y, p.z, a + Math.PI));
  }
  const door = proto(c, "cabinDoor", (pc) => {
    pc.b.add(rounded(1.5, 2.35, 0.08, 0.03), pc.M.gunmetal, transform(0, 1.18, 0), K);
    pc.b.add(new THREE.BoxGeometry(1.9, 0.12, 0.1), pc.M.trim, transform(0, 2.5, 0), K);
    pc.b.add(new THREE.BoxGeometry(0.04, 0.6, 0.02), pc.M.lightCyan, transform(0.95, 1.2, 0.05), K);
    pc.b.add(new THREE.BoxGeometry(0.5, 0.18, 0.02), pc.M.consoleTop, transform(1.3, 1.6, 0.04), K);
  });
  place(c, "cabinDoors", [{ proto: door, maxDistance: 60 }], shut);
  // the open cabins
  const cabin = cabinProto(c);
  const ms: THREE.Matrix4[] = [];
  for (const d of OPEN_CABINS) {
    const a = d * DEG;
    const p = polar(RING_OUT + 0.5, a, y);
    ms.push(transform(p.x, y, p.z, a));
    for (const s of [-1, 1]) {
      const q = polar(RING_OUT + 3.75, a + (s * 2.4) / (RING_OUT + 3.75), y);
      b.add(new THREE.BoxGeometry(0.15, CH, 6.5), M.wall, transform(q.x, y + CH / 2, q.z, a), { uvScale: 2 });
    }
    lamp(c, polar(RING_OUT + 3.5, a, y + CH - 0.4), { color: WARM, intensity: 18, distance: 7 });
  }
  place(c, "cabins", [{ proto: cabin, maxDistance: 40 }], ms);
  // the sick bay: beds, a med station, glass walls
  for (let i = 0; i < 4; i++) {
    const a = SICKBAY.a0 + (i + 0.5) * ((SICKBAY.a1 - SICKBAY.a0) / 4);
    const p = polar(CAB_OUT - 1.6, a, y);
    medBed(c, p.x, y, p.z, a + Math.PI, i);
  }
  for (const a of [SICKBAY.a0, SICKBAY.a1]) {
    const p0 = polar(RING_OUT + 0.5, a, y);
    const p1 = polar(CAB_OUT, a, y);
    b.add(new THREE.BoxGeometry(0.15, CH, p0.distanceTo(p1)), M.wall, transform((p0.x + p1.x) / 2, y + CH / 2, (p0.z + p1.z) / 2, a), { uvScale: 2 });
  }
  b.add(arcSlab(RING_OUT + 0.6, CAB_OUT, SICKBAY.a0, SICKBAY.a1, y + 0.003, y + 0.014, 32), M.paintWhite, undefined, K);
  const ma = (SICKBAY.a0 + SICKBAY.a1) / 2;
  const mp = polar(RING_OUT + 2.4, ma + 4 * DEG, y);
  console_(c, mp.x, y, mp.z, ma, { w: 1.6, variant: 3 });
  sign(c, "BORDKLINIK", "Medostation", polar(RING_OUT - 0.05, ma, y + 3.1), ma + Math.PI, 2.6, "door");
  for (let i = 0; i < 3; i++) lamp(c, polar(CAB_OUT - 3, SICKBAY.a0 + (i + 0.5) * 8 * DEG, y + CH - 0.4), { color: 0xf4fbff, intensity: 40, distance: 9 });
  for (let i = 0; i < 18; i++) lamp(c, polar(RING_IN + 2, i * 20 * DEG, y + CH - 0.4), { color: COOL, intensity: 22, distance: 10 });
  void railing;
  return finish(c, "crew:ring");
}

// ---------------------------------------------------------------------------
// Deck 42: the Transformpolgeschütz under the upper pole's dome
// ---------------------------------------------------------------------------

const GS = stop("gun");
const GY = GS.y;
const G_ROOM = liningAt(GY) - 0.5;
const G_TOP = GCY + LINING;

export function gunSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  return [
    {
      id: "gun:lobby",
      boxes: [box(0, GY + 2.4, 0, CORE * 2 + 1, 5, CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < CORE + 0.5 && p.y < GY + 5.2,
      portals: lobbyPortals(() => "gun", CORE, GY, DOORS),
      build: () => {
        const c = make("gun", 8800);
        lobby(c, GS, CORE, 4.6, DOORS, { wall: c.G.bulkhead });
        return finish(c, "gun:lobby");
      },
    },
    {
      id: "gun",
      boxes: [box(0, (GY + G_TOP) / 2, 0, G_ROOM * 2 + 2, G_TOP - GY + 2, G_ROOM * 2 + 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= CORE + 0.5 || p.y >= GY + 5.2,
      portals: [],
      build: () => buildGun(make("gun", 8801)),
    },
  ];
}

function buildGun(c: GCtx) {
  const { b, M, G } = c;
  const y = GY;
  b.add(arcSlab(CORE + 0.5, G_ROOM + 1, 0, TAU, y - 0.6, y, 200), G.bigDeck, undefined, { uvScale: 4 });
  // the dome: the hull's lining up to the pole, with its ribs
  for (let k = 0; k < 8; k++) {
    const cc = chunk(c);
    liningBand(cc, y - 0.7, G_TOP - 0.2, (k * TAU) / 8, ((k + 1) * TAU) / 8, { ribEvery: 7.5 * DEG });
  }
  drum(c, CORE + 0.75, 0.5, y, y + 4.6, 0, TAU, G.bulkhead, DOORS);
  // the lobby's roof as a plinth for the gun
  b.add(arcSlab(0, CORE + 1, 0, TAU, y + 5.2, y + 5.5, 96), M.trim, undefined, { uv: "keep" });
  // the gun: a turret ring round the shaft's top, the breech above it, the barrel to the pole
  const base = y + 5.5;
  b.cyl(G.machineDark, 11, 13, 2.2, 0, base, 0, { segments: 64 });
  b.cyl(M.trim, 11.2, 11.2, 0.3, 0, base + 2.2, 0, { segments: 64, collide: false });
  b.cyl(G.machine, 8.5, 10.5, 4.2, 0, base + 2.4, 0, { segments: 64 });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const p = polar(10.2, a, 0);
    b.block(G.machineDark, 0.8, 3.6, 1.4, p.x, base + 2.6, p.z, a, K);
  }
  // field coils stacked on the breech
  for (let k = 0; k < 4; k++) {
    const yy = base + 7.2 + k * 1.9;
    b.add(new THREE.TorusGeometry(6.4 - k * 0.6, 0.7, 16, 64), M.copper, transform(0, yy, 0, 0, Math.PI / 2), K);
    b.add(new THREE.TorusGeometry(6.4 - k * 0.6, 0.74, 8, 64, 1.1), G.energy, transform(0, yy, 0, k, Math.PI / 2), K);
  }
  const top = G_TOP - 2;
  b.cyl(G.machine, 3.6, 5.4, top - (base + 6.6), 0, base + 6.6, 0, { segments: 48 });
  b.cyl(G.machineDark, 4.2, 4.2, 0.8, 0, top - 2, 0, { segments: 48, collide: false });
  // the iris hatch in the pole it fires through
  b.cyl(M.hullDark, 7.5, 7.5, 0.6, 0, top + 0.3, 0, { segments: 48, collide: false });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    b.rod(M.hazard, polar(4.8, a, top + 0.2), polar(7.2, a + 0.2, top + 0.2), 0.12, { segments: 6, collide: false });
  }
  // power feeds from the floor to the turret
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 22.5 * DEG;
    const p0 = polar(40, a, y);
    const p1 = polar(13.5, a, base + 1.2);
    b.rod(M.copper, p0.clone().setY(y + 0.8), polar(26, a, y + 0.8), 0.7, { segments: 12 });
    b.rod(M.copper, polar(26, a, y + 0.8), p1, 0.7, { segments: 12 });
    b.cyl(G.machineDark, 1.4, 1.6, 2.2, p0.x, y, p0.z, { segments: 20 });
  }
  // the fire control stations round it, behind a railing
  const consoles: THREE.Matrix4[] = [];
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * TAU;
    if (DOORS.some((d) => Math.abs(Math.atan2(Math.sin(a - d.a), Math.cos(a - d.a))) < 12 * DEG)) continue;
    const p = polar(48, a, y);
    consoles.push(transform(p.x, y, p.z, a + Math.PI));
  }
  place(c, "gunConsoles", [{ proto: proto(c, "consoleGun", (pc) => console_(pc, 0, 0, 0, 0, { w: 2.0, variant: 4, tall: true })), maxDistance: 120 }], consoles);
  floorLine(c, 42, y, 0.4, 0, TAU, M.hazard);
  floorLine(c, 52, y, 0.12, 0, TAU, M.lightCyan);
  sign(c, "TRANSFORMPOLGESCHÜTZ", "Deck 42 · Feuerleitstand", polar(G_ROOM - 2, 0, y + 7), Math.PI, 8);
  for (const d of DOORS) sign(c, "DECK 42  ·  POLGESCHÜTZ", "Transformkanone", polar(CORE + 1.05, d.a, y + 3.9), d.a, 5);
  for (let i = 0; i < 8; i++) lamp(c, polar(60, i * 45 * DEG, y + 12), { color: COOL, intensity: 700, distance: 50 });
  for (let i = 0; i < 6; i++) lamp(c, polar(16, i * 60 * DEG, base + 9), { color: 0x7fe4ff, intensity: 500, distance: 32 });
  for (let i = 0; i < 4; i++) lamp(c, polar(24, (i * 90 + 45) * DEG, y + 3), { color: WARM, intensity: 300, distance: 26 });
  void sphereZone;
  void scaleUv;
  void cylinderUv;
  void SHAFT_TOP;
  return finish(c, "gun");
}
