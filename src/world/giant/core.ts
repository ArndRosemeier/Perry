import * as THREE from "three";
import { arcSlab, cylinderUv, scaleUv, sphereZone } from "../../engine/builder";
import type { Belt } from "../../engine/belt";
import type { CellSpec } from "../../engine/cells";
import { arcRailing, console_, rounded, seat } from "../props";
import { FRAME, GCY, stop } from "./layout";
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
  doorPortal,
  drum,
  finish,
  floorLine,
  lamp,
  place,
  polar,
  proto,
  ringCeiling,
  ringFloor,
  sectorBox,
  sign,
  transform,
} from "./parts";
import { lobby, lobbyPortals } from "./shaft";

// ---------------------------------------------------------------------------
// Deck 18: the Kalup converters of the linear drive
// ---------------------------------------------------------------------------

const KS = stop("kalup");
const KY = KS.y;
const KH = 60;
const K_CORE = 16;
const K_WALL = 58;
const K_DOORS = [0, 90, 180, 270].map((d) => ({ a: d * DEG, w: 4.6, h: 3.8 }));

/**
 * Deck 18: the hyperlinear drive's Kalup converters ("Hyperlineartriebwerk mit Kalup'scher
 * Konverter" in the cutaway), in a round hall in the core 116 m across and 60 m high. Twelve
 * converter columns stand round the shaft's core like organ pipes, ringed by catwalks, fed
 * from a manifold under the ceiling; the drive's control stations face them.
 */
export function kalupSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  return [
    {
      id: "kalup:lobby",
      boxes: [box(0, KY + 2.4, 0, K_CORE * 2 + 1, 5, K_CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < K_CORE + 0.5,
      portals: lobbyPortals(() => "kalup", K_CORE, KY, K_DOORS),
      build: () => {
        const c = make("kalup", 4400);
        lobby(c, KS, K_CORE, 4.6, K_DOORS);
        return finish(c, "kalup:lobby");
      },
    },
    {
      id: "kalup",
      boxes: [box(0, KY + KH / 2, 0, K_WALL * 2 + 2, KH + 2, K_WALL * 2 + 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= K_CORE + 0.5,
      portals: [],
      build: () => buildKalup(make("kalup", 4401)),
    },
  ];
}

function converterProto(c: GCtx) {
  return proto(c, "kalupConverter", (pc) => {
    const { b, M, G } = pc;
    const h = KH - 6;
    // plinth
    b.cyl(G.machineDark, 7, 7.6, 1.6, 0, 0, 0, { segments: 40 });
    b.cyl(M.trim, 7.7, 7.7, 0.2, 0, 1.6, 0, { segments: 40, collide: false });
    // the column: banded body, glowing field rings, cooling fins
    const body = new THREE.CylinderGeometry(4.6, 4.6, h - 2, 48, 1, true);
    const uv = body.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 14);
    b.add(body, G.machine, transform(0, 1.6 + (h - 2) / 2, 0), { uv: "keep" });
    for (let k = 0; k < 9; k++) {
      const y = 4 + k * 5.8;
      b.cyl(G.machineDark, 5.1, 5.1, 1.1, 0, y, 0, { segments: 48, collide: false });
      b.cyl(k % 3 === 1 ? G.energy : M.trim, 5.15, 5.15, 0.18, 0, y + 0.46, 0, { segments: 48, collide: false });
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const p = polar(5.0, a, 0);
      b.block(G.machineDark, 0.25, h - 8, 1.2, p.x, 4.5, p.z, a, K);
    }
    // the cap and its feed to the manifold
    b.cyl(G.machineDark, 4.2, 4.9, 2.2, 0, h - 0.4, 0, { segments: 40, collide: false });
    b.cyl(M.copper, 1.6, 1.6, 4.6, 0, h + 1.6, 0, { segments: 24, collide: false });
    b.cyl(M.trim, 2.0, 2.0, 0.5, 0, h + 1.6, 0, { segments: 24, collide: false });
    // an inspection window with the converter's core glowing behind it
    b.add(new THREE.CylinderGeometry(4.65, 4.65, 6, 24, 1, true, -0.4, 0.8), M.glassDark, transform(0, 12, 0), K);
    b.add(new THREE.CylinderGeometry(4.4, 4.4, 5.6, 24, 1, true, -0.38, 0.76), G.energy, transform(0, 12, 0), K);
    // a control panel at its foot
    b.add(rounded(2.6, 1.6, 0.5, 0.08), M.consoleBody, transform(0, 2.4, 7.4), K);
    pc.kit.screens.quad(b, 2.3, 1.3, transform(0, 2.4, 7.66), 13);
    b.collider(new THREE.CylinderGeometry(7.7, 7.7, h, 16), transform(0, h / 2, 0));
  });
}

function buildKalup(c: GCtx) {
  const { b, M, G } = c;
  const y = KY;
  const ring = 34;
  for (let k = 0; k < 6; k++) {
    const cc = chunk(c);
    const a0 = (k * TAU) / 6;
    const a1 = ((k + 1) * TAU) / 6;
    ringFloor(cc, y, K_CORE + 0.5, K_WALL + 0.5, a0, a1, G.bigDeck, 5);
    ringCeiling(cc, y + KH, K_CORE + 1, K_WALL + 0.5, a0, a1, { girderEvery: 10 * DEG, girderH: 2.4, ringEvery: 14, troughs: false });
  }
  drum(c, K_CORE + 0.75, 0.5, y, y + KH, 0, TAU, G.bulkhead, K_DOORS);
  // outer wall with pilasters and light strips
  const wallG = arcSlab(K_WALL, K_WALL + 0.8, 0, TAU, y, y + KH, 120);
  cylinderUv(wallG, 4);
  b.add(wallG, G.bulkhead, undefined, { uv: "keep" });
  for (let i = 0; i < 36; i++) {
    const a = (i * 10 + 5) * DEG;
    const p = polar(K_WALL - 0.4, a, 0);
    b.block(G.girder, 1.2, KH, 0.8, p.x, y, p.z, a, { collide: false, uvScale: 3 });
    const q = polar(K_WALL - 0.82, a, 0);
    b.block(M.lightCool, 0.2, 16, 0.04, q.x, y + 6, q.z, a, K);
  }
  // twelve converter columns round the core
  const conv = converterProto(c);
  const ms: THREE.Matrix4[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * 30 + 15) * DEG;
    const p = polar(ring, a, y);
    ms.push(transform(p.x, y, p.z, a));
  }
  place(c, "converters", [{ proto: conv, maxDistance: 1000 }], ms);
  // the manifold under the ceiling: a ring main with a drop to each column
  b.add(new THREE.TorusGeometry(ring, 1.8, 16, 120), M.copper, transform(0, y + KH - 4.5, 0, 0, Math.PI / 2), { ...K });
  b.add(new THREE.TorusGeometry(ring, 2.1, 16, 120), G.machineDark, transform(0, y + KH - 4.5, 0, 0, Math.PI / 2), { ...K });
  for (let i = 0; i < 12; i++) {
    const a = (i * 30 + 15) * DEG;
    b.rod(M.copper, polar(ring, a, y + KH - 6), polar(ring, a, y + KH - 2.6), 1.4, { segments: 16 });
    // field conduits glowing on the floor from each column to the core
    const q0 = polar(K_CORE + 2, a, y + 0.02);
    const q1 = polar(ring - 7.8, a, y + 0.02);
    b.add(new THREE.BoxGeometry(0.5, 0.03, q0.distanceTo(q1)), G.energy, transform((q0.x + q1.x) / 2, y + 0.015, (q0.z + q1.z) / 2, a), K);
  }
  // catwalk rings round the columns, on brackets from the outer wall
  for (const h of [14, 28, 42]) {
    const cy = y + h;
    b.add(arcSlab(ring + 8.5, ring + 12, 0, TAU, cy - 0.25, cy, 120), M.deck, undefined, { uvScale: 2, collide: false });
    b.add(arcSlab(ring + 8.4, ring + 8.6, 0, TAU, cy - 0.6, cy + 0.02, 120), M.trim, undefined, K);
    for (let i = 0; i < 24; i++) {
      const a = i * 15 * DEG;
      b.rod(G.girder, polar(ring + 12, a, cy - 0.3), polar(K_WALL - 0.4, a, cy - 4), 0.18, { segments: 6 });
      b.rod(G.girder, polar(ring + 9, a, cy - 0.3), polar(ring + 12, a, cy - 0.3), 0.15, { segments: 6 });
    }
    for (let i = 0; i < 48; i++) {
      const a0 = (i / 48) * TAU;
      const a1 = ((i + 1) / 48) * TAU;
      for (const r of [ring + 8.6]) {
        const p0 = polar(r, a0, cy);
        const p1 = polar(r, a1, cy);
        b.rod(M.steel, p0.clone().setY(cy + 1.05), p1.clone().setY(cy + 1.05), 0.04, { segments: 6, collide: false });
        b.rod(M.steel, p0, p0.clone().setY(cy + 1.05), 0.03, { segments: 6, collide: false });
      }
    }
    // a walkway from each catwalk to a column
    for (let i = 0; i < 12; i += 3) {
      const a = (i * 30 + 15 + (h / 14) * 30) * DEG;
      b.add(new THREE.BoxGeometry(2, 0.2, 2.6), M.deck, transform(...polar(ring + 7.2, a, cy - 0.1).toArray(), a), { ...K });
    }
  }
  // the drive's control stations: an arc of consoles facing the columns
  const consoles: THREE.Matrix4[] = [];
  const seats: THREE.Matrix4[] = [];
  for (const base of [0, 180]) {
    for (let i = -3; i <= 3; i++) {
      const a = (base + 20 + i * 4.2) * DEG;
      const p = polar(50, a, y);
      consoles.push(transform(p.x, y, p.z, a));
      const s = polar(51.4, a, y);
      seats.push(transform(s.x, y, s.z, a + Math.PI));
    }
    const a = (base + 20) * DEG;
    b.add(arcSlab(47.5, 53.5, a - 15 * DEG, a + 15 * DEG, y, y + 0.03, 24), M.deck, undefined, { uvScale: 2 });
    floorLine(c, 47.4, y, 0.12, a - 15 * DEG, a + 15 * DEG, M.lightCyan);
    sign(c, "MASCHINENLEITSTAND", "Linearantrieb · Kalup-Konverter", polar(K_WALL - 0.9, a, y + 7), a + Math.PI, 8);
    // a big status wall over the stations
    const wm = transform(...polar(K_WALL - 0.9, a, y + 3.4).toArray(), a + Math.PI);
    b.add(new THREE.BoxGeometry(18, 5, 0.2), M.gunmetal, wm, K);
    for (let k = 0; k < 3; k++) c.kit.screens.quad(b, 5.6, 4.4, wm.clone().multiply(transform(-6 + k * 6, 0, 0.12)), 16 + k);
  }
  place(c, "kalupConsoles", [{ proto: proto(c, "consoleWide", (pc) => console_(pc, 0, 0, 0, 0, { w: 1.9, variant: 2, tall: true })), maxDistance: 120 }], consoles);
  place(c, "kalupSeats", [{ proto: proto(c, "seat", (pc) => seat(pc, 0, 0, 0, 0)), maxDistance: 80 }], seats);
  floorLine(c, ring + 8, y, 0.4, 0, TAU, M.hazard);
  floorLine(c, K_CORE + 4, y, 0.25, 0, TAU);
  for (const d of K_DOORS) sign(c, "DECK 18  ·  KALUP-KONVERTER", "Hyperlineartriebwerk", polar(K_CORE + 1.05, d.a, y + 5.4), d.a, 6);
  for (let i = 0; i < 12; i++) lamp(c, polar(46, i * 30 * DEG, y + KH - 3), { color: COOL, intensity: 1200, distance: 70 });
  for (let i = 0; i < 12; i++) lamp(c, polar(ring + 10, (i * 30 + 15) * DEG, y + 14.5), { color: 0x7fe4ff, intensity: 160, distance: 22 });
  // the field rings pulse
  const e = G.energy;
  let t = 0;
  c.ticks.push((dt) => {
    t += dt;
    e.emissiveIntensity = 2.3 + 0.5 * Math.sin(t * 2.1);
  });
  return finish(c, "kalup");
}

// ---------------------------------------------------------------------------
// Deck 21: the main control room in the armoured core, and the way to the engines
// ---------------------------------------------------------------------------

const ZS = stop("zentrale");
const ZY = ZS.y;
/** The armoured sphere round the main control room: its radius, about the ship's centre. */
const Z_R = 33;
const Z_CORE = 12;
const Z_FLOOR = Math.sqrt(Z_R * Z_R - (ZY - GCY) ** 2) - 1.5;
const Z_DOORS = [0, 90, 180, 270].map((d) => ({ a: d * DEG, w: 4.4, h: 3.8 }));
/** The panorama screen's band. */
const PANO = { r: Z_FLOOR - 0.6, y0: ZY + 4.6, y1: ZY + 16 };
/** The exit through the panorama wall, to the engines' corridor. */
const Z_EXITS = [{ a: 0, w: 4, h: 3.6 }];
/** The corridor out to the ring bulge's engines. */
const COR = { r0: Z_FLOOR + 0.4, r1: 300, half: 4, h: 5 };
/**
 * The engine ring in the bulge: a gallery at the corridor's level (r0 to walk1) looking down
 * into 18 bays, whose floor lies lower so the engines sit on the ship's equator.
 */
const E = { y: ZY, bay: 417.2, top: 444, r0: 300, r1: 422, walk1: 330 };

/** The cube view the panorama screen shows (set by the game once it has rendered it). */
export const panoramaView: { value: THREE.CubeTexture | null } = { value: null };

/**
 * Deck 21: the Hauptzentrale in the armoured core: a round command hall under a dome, the
 * panorama screen all round it, the commander's podium at the shaft, two rings of stations.
 * From it a corridor with a moving walkway runs 270 m out to the ring bulge, where the 18
 * impulse engines and their 108 fusion reactors stand in a ring of bays.
 */
export function zentraleSpecs(make: (area: string, seed: number) => GCtx): CellSpec[] {
  return [
    {
      id: "zentrale:lobby",
      boxes: [box(0, ZY + 2.4, 0, Z_CORE * 2 + 1, 5, Z_CORE * 2 + 1)],
      contains: (p) => Math.hypot(p.x, p.z) < Z_CORE + 0.5,
      portals: lobbyPortals(() => "zentrale", Z_CORE, ZY, Z_DOORS),
      build: () => {
        const c = make("zentrale", 5500);
        lobby(c, ZS, Z_CORE, 4.6, Z_DOORS, { wall: c.G.bulkhead });
        return finish(c, "zentrale:lobby");
      },
    },
    {
      id: "zentrale",
      boxes: [box(0, GCY + 8, 0, Z_R * 2 + 2, Z_R + 14, Z_R * 2 + 2)],
      contains: (p) => Math.hypot(p.x, p.z) >= Z_CORE + 0.5 && Math.hypot(p.x, p.z) < Z_FLOOR + 0.4,
      portals: [{ to: "zentrale:corridor", corners: doorPortal(PANO.r, 0, Z_EXITS[0]!.w, ZY, Z_EXITS[0]!.h) }],
      build: () => buildZentrale(make("zentrale", 5501)),
    },
    {
      id: "zentrale:corridor",
      boxes: [box(0, ZY + COR.h / 2, (COR.r0 + COR.r1) / 2, COR.half * 2 + 1, COR.h + 1, COR.r1 - COR.r0 + 1)],
      portals: [{ to: "engines", corners: [V(-COR.half, ZY, COR.r1), V(COR.half, ZY, COR.r1), V(COR.half, ZY + COR.h, COR.r1), V(-COR.half, ZY + COR.h, COR.r1)] }],
      build: () => buildCorridor(make("engines", 5502)),
    },
    {
      id: "engines",
      boxes: [sectorBox(0, E.r1 + 2, 0, TAU, E.bay - 1, E.top + 1)],
      contains: (p) => Math.hypot(p.x, p.z) >= E.r0 - 0.5,
      portals: [],
      build: () => buildEngines(make("engines", 5503)),
    },
  ];
}

function panoramaMesh(): THREE.Mesh {
  const centre = V(0, (PANO.y0 + PANO.y1) / 2, 0).applyMatrix4(FRAME);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: { uView: panoramaView as { value: THREE.CubeTexture | null }, uCentre: { value: centre }, uHalf: { value: (PANO.y1 - PANO.y0) / 2 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform samplerCube uView;
      uniform vec3 uCentre;
      uniform float uHalf;
      void main() {
        vec3 d = vWorld - uCentre;
        float v = d.y / uHalf;
        vec3 dir = normalize(vec3(d.x, length(d.xz) * (v * 0.55 - 0.18), d.z));
        vec3 col = textureCube(uView, vec3(-dir.x, dir.y, dir.z)).rgb;
        float a = atan(d.x, d.z);
        float grid = smoothstep(0.985, 1.0, cos(a * 72.0)) * 0.08 + smoothstep(0.97, 1.0, cos(v * 3.14159 * 5.0)) * 0.05;
        col = col * (0.93 + 0.07 * sin(vWorld.y * 220.0)) + vec3(0.25, 0.7, 1.0) * grid;
        col *= 0.66 * (1.0 - 0.3 * pow(abs(v), 6.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const g = new THREE.CylinderGeometry(PANO.r, PANO.r, PANO.y1 - PANO.y0, 160, 1, true);
  g.translate(0, (PANO.y0 + PANO.y1) / 2, 0);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = "zentralePanorama";
  return mesh;
}

function buildZentrale(c: GCtx) {
  const { b, M, G } = c;
  const y = ZY;
  // floor: dark polished plates, a lit ring between the station rings
  b.add(arcSlab(Z_CORE + 0.5, Z_FLOOR + 0.6, 0, TAU, y - 0.6, y, 160), M.deck, undefined, { uvScale: 2.4 });
  floorLine(c, 21.5, y, 0.14, 0, TAU, M.lightCyan);
  floorLine(c, Z_FLOOR - 2.2, y, 0.1, 0, TAU, M.lightCyan);
  // the shaft's core column, clad in the bulkhead blue, with the doorways of the lobby
  drum(c, Z_CORE + 0.75, 0.5, y, y + 6, 0, TAU, G.bulkhead, Z_DOORS);
  const col = arcSlab(Z_CORE + 0.5, Z_CORE + 1.0, 0, TAU, y + 6, GCY + Z_R, 96);
  cylinderUv(col, 3);
  b.add(col, G.bulkhead, undefined, { uv: "keep" });
  for (const h of [6.1, 9.5]) b.add(arcSlab(Z_CORE + 0.95, Z_CORE + 1.15, 0, TAU, y + h, y + h + 0.12, 96), M.lightCool, undefined, K);
  // the commander's podium: a raised ring at the column with three seats facing +Z
  // (the doorway at 0° opens onto it: a step up from the floor, then the podium, both easy strides)
  b.add(arcSlab(Z_CORE + 1.8, Z_CORE + 6.5, -50 * DEG, 50 * DEG, y, y + 0.3, 40), M.consoleBody, undefined, { uvScale: 2 });
  b.add(arcSlab(Z_CORE + 2.4, Z_CORE + 6.5, -50 * DEG, 50 * DEG, y + 0.3, y + 0.6, 40), M.consoleBody, undefined, { uvScale: 2 });
  b.add(arcSlab(Z_CORE + 1.79, Z_CORE + 1.8, -50 * DEG, 50 * DEG, y + 0.12, y + 0.18, 40), M.lightCyan, undefined, K);
  b.add(arcSlab(Z_CORE + 6.4, Z_CORE + 6.55, -50 * DEG, 50 * DEG, y + 0.6, y + 0.62, 40), M.lightCyan, undefined, K);
  for (let i = -1; i <= 1; i++) {
    const a = i * 22 * DEG;
    const p = polar(Z_CORE + 3.8, a, y + 0.6);
    seat(c, p.x, p.y, p.z, a, { command: i === 0 });
    const q = polar(Z_CORE + 5.6, a, y + 0.6);
    console_(c, q.x, q.y, q.z, a + Math.PI, { w: 1.7, variant: 5 + i, tall: true });
  }
  // two rings of stations, facing out to the panorama
  const consoles: THREE.Matrix4[] = [];
  const seats: THREE.Matrix4[] = [];
  for (const [r, n, skip] of [
    [19.5, 14, 2],
    [25.5, 22, 3],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * TAU;
      // leave the aisles to the exits free
      if (Z_EXITS.some((e) => Math.abs(Math.atan2(Math.sin(a - e.a), Math.cos(a - e.a))) < (skip * 2.1) / r)) continue;
      if (r < 20 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 55 * DEG) continue;
      const p = polar(r, a, y);
      consoles.push(transform(p.x, y, p.z, a + Math.PI));
      const s = polar(r - 1.3, a, y);
      seats.push(transform(s.x, y, s.z, a));
    }
  }
  place(c, "zConsoles", [{ proto: proto(c, "consoleZ", (pc) => console_(pc, 0, 0, 0, 0, { w: 1.8, variant: 1 })), maxDistance: 200 }], consoles);
  place(c, "zSeats", [{ proto: proto(c, "seat", (pc) => seat(pc, 0, 0, 0, 0)), maxDistance: 120 }], seats);
  // the panorama wall: screen band, a frame over and under it, and the exits through it
  c.extras.push(panoramaMesh());
  for (const yy of [PANO.y0 - 0.3, PANO.y1]) {
    b.add(arcSlab(PANO.r, PANO.r + 0.5, 0, TAU, yy, yy + 0.3, 160), M.trim, undefined, K);
  }
  drum(c, PANO.r + 0.3, 0.6, y, PANO.y0 - 0.3, 0, TAU, M.gunmetal, Z_EXITS);
  b.add(arcSlab(PANO.r - 0.02, PANO.r, 0, TAU, PANO.y0 - 0.32, PANO.y0 - 0.28, 160), M.lightCyan, undefined, K);
  // behind the screen: the armoured sphere's wall, closing the room
  const wallZ = arcSlab(PANO.r + 0.6, PANO.r + 1.2, 0, TAU, PANO.y0 - 0.3, PANO.y1 + 0.3, 160);
  b.add(wallZ, M.gunmetal, undefined, { uv: "keep", collide: true });
  // the dome over it all: ribbed, with a ring of light and a ring of sensor clusters
  const dome = sphereZone(Z_R, PANO.y1 - GCY + 0.2, Z_R - 0.5, true, 0, TAU, 128, 16);
  scaleUv(dome, 1 / 3);
  b.add(dome, M.ceiling, transform(0, GCY, 0), { uv: "keep", collide: false });
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const yy = PANO.y1 + 0.2 + ((GCY + Z_R - 1 - PANO.y1) * k) / 8;
      const rr = Math.sqrt(Math.max(0, (Z_R - 0.4) ** 2 - (yy - GCY) ** 2));
      if (rr < Z_CORE + 1.2) break;
      pts.push(polar(rr, a, yy));
    }
    for (let k = 0; k + 1 < pts.length; k++) b.rod(M.gunmetal, pts[k]!, pts[k + 1]!, 0.22, { segments: 6 });
  }
  const lr = Math.sqrt((Z_R - 0.8) ** 2 - (PANO.y1 + 6 - GCY) ** 2);
  b.add(arcSlab(lr - 1.0, lr, 0, TAU, PANO.y1 + 5.8, PANO.y1 + 6.0, 128), M.lightCool, undefined, K);
  b.add(arcSlab(lr - 1.2, lr + 0.2, 0, TAU, PANO.y1 + 6.0, PANO.y1 + 6.3, 128), M.trim, undefined, K);
  // a hologram of the ship's position over the podium: a slowly turning star map
  const holo = new THREE.Group();
  const pts = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) {
    const r = 4 * Math.sqrt(c.rng.next());
    const a = c.rng.next() * TAU + r * 0.9;
    pts.set([Math.sin(a) * r, (c.rng.next() - 0.5) * 0.5 * (1 - r / 5), Math.cos(a) * r], i * 3);
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute("position", new THREE.BufferAttribute(pts, 3));
  const stars = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x8fdfff, size: 0.035, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  holo.add(stars);
  const hp = polar(Z_CORE + 8.5, 0, y + 3.2);
  holo.position.copy(hp);
  c.extras.push(holo);
  b.cyl(M.gunmetal, 1.2, 1.5, 0.9, hp.x, y, hp.z, { segments: 32 });
  b.cyl(M.lightCyan, 1.0, 1.0, 0.04, hp.x, y + 0.9, hp.z, { segments: 32, collide: false });
  c.ticks.push((dt) => (holo.rotation.y += dt * 0.08));
  // signs over the exits
  sign(c, "HAUPTZENTRALE", "Deck 21 · Panzerkugel", polar(PANO.r - 0.05, 0, y + 1.9 + 3.6 - 1.4).setY(PANO.y0 - 0.9), Math.PI, 0.01);
  sign(c, "TRIEBWERKSRING", "Impulstriebwerke · Kraftwerke · 270 m", polar(PANO.r - 0.1, 0, PANO.y0 - 1.0), Math.PI, 5);
  for (const d of Z_DOORS) sign(c, "DECK 21  ·  HAUPTZENTRALE", "Kommandostand", polar(Z_CORE + 1.05, d.a, y + 6.8), d.a, 5);
  // lamps
  for (let i = 0; i < 12; i++) lamp(c, polar(lr - 0.5, i * 30 * DEG, PANO.y1 + 5.5), { color: COOL, intensity: 600, distance: 46 });
  for (let i = 0; i < 6; i++) lamp(c, polar(Z_CORE + 4, i * 60 * DEG, y + 5), { color: WARM, intensity: 60, distance: 14 });
  return finish(c, "zentrale");
}

function buildCorridor(c: GCtx) {
  const { b, M } = c;
  const y = ZY;
  const { r0, r1, half, h } = COR;
  const len = r1 - r0;
  const zc = (r0 + r1) / 2;
  b.block(M.deck, half * 2, 0.6, len, 0, y - 0.6, zc, 0, { uvScale: 3.2 });
  b.block(M.ceiling, half * 2 + 1, 0.6, len, 0, y + h, zc, 0, { uvScale: 2.4 });
  for (const s of [-1, 1]) {
    b.block(M.wall, 0.5, h, len, s * (half + 0.25), y, zc, 0, { uvScale: 2.4 });
    // a lit rail along each wall, and wall panels every 12 m
    b.block(M.trim, 0.12, 0.2, len, s * (half - 0.06), y + 1.0, zc, 0, K);
    b.block(M.lightCool, 0.04, 0.05, len - 1, s * (half - 0.115), y + 1.05, zc, 0, K);
    for (let z = r0 + 8; z < r1 - 6; z += 12) {
      b.add(rounded(0.1, 2.6, 4.4, 0.03), M.gunmetal, transform(s * (half - 0.04), y + 2.35, z), K);
      b.add(new THREE.BoxGeometry(0.02, 0.05, 4.2), M.lightCool, transform(s * (half - 0.1), y + 3.55, z), K);
      if (Math.round(z) % 36 === 8) c.kit.screens.quad(b, 1.6, 1.0, transform(s * (half - 0.09), y + 2.4, z, -s * Math.PI / 2), 9 + (Math.round(z) % 5));
    }
  }
  // ceiling light panels
  for (let z = r0 + 3; z < r1 - 2; z += 6) {
    b.block(M.trim, 2.2, 0.08, 1.2, 0, y + h - 0.08, z, 0, K);
    b.block(M.lightCool, 2.0, 0.03, 1.0, 0, y + h - 0.1, z, 0, K);
  }
  // the Rollkorridor: two moving walkways, out and back
  const belts: Belt[] = [];
  const tex = c.M.trim;
  for (const s of [-1, 1]) {
    b.block(M.consoleTop, 2.6, 0.06, len - 8, s * 1.55, y, zc, 0, { uv: "keep" });
    for (let z = r0 + 5; z < r1 - 4; z += 1.6) b.block(tex, 2.4, 0.012, 0.08, s * 1.55, y + 0.06, z, 0, K);
    b.block(M.lightCyan, 0.05, 0.02, len - 8, s * 1.55 + 1.32, y + 0.06, zc, 0, K);
    b.block(M.lightCyan, 0.05, 0.02, len - 8, s * 1.55 - 1.32, y + 0.06, zc, 0, K);
    const a = V(s * 1.55, y + 0.06, s < 0 ? r0 + 4 : r1 - 4).applyMatrix4(FRAME);
    const e = V(s * 1.55, y + 0.06, s < 0 ? r1 - 4 : r0 + 4).applyMatrix4(FRAME);
    belts.push({ a, b: e, y: y + 0.06, halfWidth: 1.25, speed: 14, ramp: 25 });
  }
  sign(c, "ROLLKORRIDOR", "→ Triebwerksring · 270 m", V(0, y + h - 0.9, r0 + 2), 0, 4);
  sign(c, "ROLLKORRIDOR", "→ Hauptzentrale", V(0, y + h - 0.9, r1 - 2), Math.PI, 4);
  for (let z = r0 + 20; z < r1; z += 40) lamp(c, V(0, y + h - 0.6, z), { color: COOL, intensity: 50, distance: 16 });
  const content = finish(c, "zentrale:corridor");
  content.group.userData.belts = belts;
  return content;
}

function engineProto(c: GCtx) {
  return proto(c, "impulseEngine", (pc) => {
    const { b, M, G } = pc;
    // along +Z: from the bay's back (z = 0) out through the hull to the field nozzle (z = 88)
    const R = 9;
    const body = new THREE.CylinderGeometry(R, R, 60, 48, 1, true);
    const uv = body.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 10);
    body.rotateX(Math.PI / 2);
    b.add(body, G.machine, transform(0, 0, 34), { uv: "keep" });
    // the back: a shallow dome with a service hatch and the field feeds
    b.add(new THREE.SphereGeometry(R, 48, 12, 0, TAU, 0, Math.PI / 2).scale(1, 0.32, 1).rotateX(-Math.PI / 2), G.machine, transform(0, 0, 4), K);
    b.add(new THREE.TorusGeometry(R + 0.1, 0.5, 10, 48), G.machineDark, transform(0, 0, 4), K);
    b.add(new THREE.CylinderGeometry(2.4, 2.4, 0.6, 32).rotateX(Math.PI / 2), G.machineDark, transform(0, 0, 4 - R * 0.32), K);
    b.add(new THREE.TorusGeometry(2.4, 0.12, 8, 32), G.energy, transform(0, 0, 3.7 - R * 0.32), K);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.5;
      b.rod(M.copper, V(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 4 - R * 0.2), V(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 0.5), 0.35, { segments: 10, collide: false });
    }
    for (let k = 0; k < 7; k++) {
      const z = 8 + k * 8.5;
      b.add(new THREE.CylinderGeometry(R + 0.6, R + 0.6, 1.4, 48, 1, false).rotateX(Math.PI / 2), G.machineDark, transform(0, 0, z), K);
      if (k % 2 === 0) b.add(new THREE.CylinderGeometry(R + 0.65, R + 0.65, 0.25, 48, 1, true).rotateX(Math.PI / 2), G.energy, transform(0, 0, z + 0.4), K);
    }
    // the converter cone toward the nozzle, and its field collar in the hull
    b.add(new THREE.CylinderGeometry(R * 0.65, R, 18, 48, 1, true).rotateX(-Math.PI / 2), G.machine, transform(0, 0, 73), K);
    b.add(new THREE.CylinderGeometry(R * 0.9, R * 0.9, 3, 48, 1, false).rotateX(Math.PI / 2), M.copper, transform(0, 0, 83), K);
    // service ladders, pipes along its flanks
    for (const s of [-1, 1]) {
      for (const yy of [-4, 4]) b.rod(M.copper, V(s * (R + 0.9), yy, 6), V(s * (R + 0.9), yy, 64), 0.45, { segments: 10 });
      b.rod(M.steel, V(s * (R + 1.6), -R, 12), V(s * (R + 1.6), -R, 60), 0.12, { segments: 6 });
    }
    // cradles under it
    for (const z of [12, 34, 56]) {
      b.block(G.girder, R * 2 + 3, R - 1, 3, 0, -R - 3.6, z, 0, { uvScale: 3 });
      b.block(G.machineDark, R * 2 + 4, 0.6, 4, 0, -R - 4.2, z, 0, K);
    }
    b.collider(new THREE.BoxGeometry(R * 2 + 4, R * 2 + 4, 70), transform(0, -2, 38));
  });
}

function reactorProto(c: GCtx) {
  return proto(c, "fusionReactor", (pc) => {
    const { b, M, G } = pc;
    // a fusion reactor: a torus chamber in a frame, glowing at its window, on a plinth
    b.cyl(G.machineDark, 4.2, 4.6, 1.2, 0, 0, 0, { segments: 32 });
    b.add(new THREE.TorusGeometry(2.8, 1.25, 20, 48), G.machine, transform(0, 4.2, 0, 0, Math.PI / 2), K);
    b.add(new THREE.TorusGeometry(2.8, 1.3, 8, 48, 0.7), G.energy, transform(0, 4.2, 0, 0.3, Math.PI / 2), K);
    b.cyl(M.copper, 0.9, 0.9, 6.4, 0, 1.2, 0, { segments: 20, collide: false });
    b.cyl(G.machineDark, 1.2, 1.2, 0.6, 0, 7.4, 0, { segments: 20, collide: false });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 45 * DEG;
      b.rod(G.girder, polar(3.9, a, 1.2), polar(3.9, a, 8.2), 0.22, { segments: 8 });
    }
    b.add(new THREE.TorusGeometry(3.9, 0.2, 8, 40), G.girder, transform(0, 8.2, 0, 0, Math.PI / 2), K);
    b.rod(M.copper, V(0, 7.6, 0), V(0, 11, 0), 0.6, { segments: 12 });
    b.collider(new THREE.CylinderGeometry(4.6, 4.6, 9, 12), transform(0, 4.5, 0));
  });
}

function buildEngines(c: GCtx) {
  const { b, M, G } = c;
  const { y, bay, top, r0, r1, walk1 } = E;
  const BAYS = 18;
  const step = TAU / BAYS;
  const engines: THREE.Matrix4[] = [];
  const reactors: THREE.Matrix4[] = [];
  // the gallery's inner wall, with the corridor's doorway at +Z
  drum(c, r0 + 0.4, 0.8, y, top, 0, TAU, G.bulkhead, [{ a: 0, w: COR.half * 2, h: COR.h }]);
  for (let k = 0; k < BAYS; k++) {
    const cc = chunk(c);
    const a0 = k * step;
    const a1 = (k + 1) * step;
    const am = a0 + step / 2;
    // the gallery and, below it, the bay's floor
    ringFloor(cc, y, r0 + 0.8, walk1, a0, a1, M.deck, 3.2);
    ringFloor(cc, bay, walk1, r1, a0, a1, G.bigDeck, 5);
    const face = arcSlab(walk1, walk1 + 0.6, a0, a1, bay, y - 0.6, 24);
    cylinderUv(face, 3);
    cc.b.add(face, G.bulkhead, undefined, { uv: "keep" });
    cc.b.add(arcSlab(walk1 - 0.2, walk1 + 0.7, a0, a1, y - 0.7, y + 0.02, 24), M.trim, undefined, K);
    ringCeiling(cc, top, r0 + 0.8, r1, a0, a1, { girderEvery: 4 * DEG, girderH: 2, ringEvery: 30 });
    const outer = arcSlab(r1, r1 + 1, a0, a1, bay, top, 30);
    cylinderUv(outer, 4);
    cc.b.add(outer, G.lining, undefined, { uv: "keep" });
    // the wall between this bay and the last, from the gallery's edge out to the hull
    {
      const p0 = polar(walk1 + 0.6, a0, bay);
      const p1 = polar(r1, a0, bay);
      const d = p1.clone().sub(p0);
      cc.b.add(new THREE.BoxGeometry(1.2, top - bay, d.length()), G.bulkhead, transform((p0.x + p1.x) / 2, bay + (top - bay) / 2, (p0.z + p1.z) / 2, a0), { uvScale: 4 });
      for (const yy of [y + 4, y + 12]) {
        const q0 = polar(walk1 + 1, a0, yy);
        const q1 = polar(r1 - 1, a0, yy);
        cc.b.add(new THREE.BoxGeometry(1.3, 0.12, q0.distanceTo(q1)), M.lightCool, transform((q0.x + q1.x) / 2, yy, (q0.z + q1.z) / 2, a0), K);
      }
    }
    // the gallery's railing (and what stops the player at it), its lit edge
    arcRailing(cc, walk1 - 0.15, a0 + 0.2 * DEG, a1 - 0.2 * DEG, y);
    cc.b.collider(arcSlab(walk1 - 0.3, walk1, a0, a1, y, y + 1.1, 12));
    floorLine(cc, walk1 - 0.7, y, 0.12, a0, a1, M.lightCyan);
    floorLine(cc, r0 + 3, y, 0.12, a0, a1, M.lightCyan);
    // painted markings on the bay floor round the engine's cradles
    floorLine(cc, 356, bay, 0.3, am - 0.06, am + 0.06, M.hazard);
    // the engine, its axis radial at the bay's middle, and six reactors round it
    const ep = polar(walk1 + 8, am, bay + 13.2);
    engines.push(transform(ep.x, ep.y, ep.z, am));
    for (const s of [-1, 1]) {
      for (const r of [356, 378, 400]) {
        const q = polar(r, am + (s * 21) / r, bay);
        reactors.push(transform(q.x, bay, q.z, am));
      }
    }
    // a station at the railing for each bay
    const sp = polar(walk1 - 2.2, am - 6 / 320, y);
    console_(cc, sp.x, y, sp.z, am + Math.PI, { w: 2.2, variant: k % 6, tall: true });
    cc.b.collider(new THREE.BoxGeometry(2.2, 1.1, 0.8), transform(sp.x, y + 0.55, sp.z, am));
    sign(cc, `TRIEBWERK ${k + 1}`, "Impulstriebwerk · 6 Fusionsreaktoren", polar(r0 + 0.85, am, y + 6), am, 6);
    lamp(c, polar(370, am, top - 3), { color: COOL, intensity: 2200, distance: 80 });
    lamp(c, polar(r0 + 12, am, y + 9), { color: WARM, intensity: 220, distance: 28 });
    lamp(c, polar(398, am, bay + 3), { color: 0x7fe4ff, intensity: 260, distance: 30 });
  }
  place(c, "engines", [{ proto: engineProto(c), maxDistance: 1500 }], engines);
  place(c, "reactors", [{ proto: reactorProto(c), maxDistance: 600 }], reactors);
  // the Rollkorridor round the gallery: straight belts from bay to bay, clockwise
  const belts: Belt[] = [];
  const rb = r0 + 14;
  for (let k = 0; k < BAYS; k++) {
    const a = k * step + step / 2;
    const p0 = polar(rb, a, y + 0.06);
    const p1 = polar(rb, a + step, y + 0.06);
    const d = p1.clone().sub(p0);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const yaw = Math.atan2(d.x, d.z);
    b.add(new THREE.BoxGeometry(2.6, 0.06, d.length() - 2), M.consoleTop, transform(mid.x, y + 0.03, mid.z, yaw), { uv: "keep" });
    for (const s of [-1, 1]) {
      const off = V(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(s * 1.32);
      b.add(new THREE.BoxGeometry(0.05, 0.02, d.length() - 2), M.lightCyan, transform(mid.x + off.x, y + 0.065, mid.z + off.z, yaw), K);
    }
    belts.push({ a: p0.clone().applyMatrix4(FRAME), b: p1.clone().applyMatrix4(FRAME), y: y + 0.06, halfWidth: 1.25, speed: 12, ramp: 12 });
  }
  const content = finish(c, "engines");
  content.group.userData.belts = belts;
  return content;
}
