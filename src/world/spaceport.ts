import * as THREE from "three";
import { Builder, DEG, TAU, arcSlab, cylinderUv, polar, transform } from "../engine/builder";
import { Rng } from "../engine/rng";
import { canvas, texture } from "../engine/textures";
import { hullMaterial, paintHull, ringBulgeProfile } from "./hull";
import { weather } from "./materials";
import type { Ctx } from "./props";
import { crateStack } from "./props";
import { bowser, serviceCar, spaceJet } from "./vehicles";
import { GIANT, LOCK, YAW, toWorld } from "./giant/layout";
import type { Belt } from "../engine/belt";
import { railing } from "./props";

/** Where the player starts: outside the terminal's gate, looking at the ship. */
export const START = { x: 6, y: 0, z: 118, yaw: Math.PI };

/** Centre and radius of the big ship of the line that stands behind the Korvette. */
export { GIANT };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function paintedText(text: string, sub: string, w: number, h: number, fg: string, bg: string | null): THREE.CanvasTexture {
  return texture(
    canvas(w, h, (ctx) => {
      if (bg) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      } else ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let size = h * (sub ? 0.5 : 0.7);
      ctx.font = `700 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      while (ctx.measureText(text).width > w * 0.92) {
        size *= 0.95;
        ctx.font = `700 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      }
      ctx.fillText(text, w / 2, sub ? h * 0.38 : h / 2);
      if (sub) {
        ctx.font = `500 ${h * 0.2}px "Helvetica Neue", Arial, sans-serif`;
        ctx.fillText(sub, w / 2, h * 0.78);
      }
    }),
    { repeat: false },
  );
}

/** The emblem of Terrania: a globe in a ring, drawn into a canvas at (cx, cy) with radius r. */
function drawGlobe(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fg: string, bg: string): void {
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = fg;
  ctx.lineWidth = r * 0.07;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.86, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = r * 0.045;
  for (const f of [-0.5, 0, 0.5]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.86 * Math.sqrt(1 - f * f) * 0.999, r * 0.86, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.86 * Math.sqrt(1 - f * f), cy + f * r * 0.86);
    ctx.lineTo(cx + r * 0.86 * Math.sqrt(1 - f * f), cy + f * r * 0.86);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.4, r * 0.86, 0, 0, TAU);
  ctx.stroke();
}

/** A banner: the emblem and lines of text, white on Terran blue or the other way round. */
function banner(lines: string[], w: number, h: number, dark: boolean): THREE.CanvasTexture {
  return texture(
    canvas(w, h, (ctx) => {
      const fg = dark ? "#ffffff" : "#1d4f8f";
      const bg = dark ? "#1d4f8f" : "#f4f6f8";
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // tall banners stack emblem over text; only wide ones (more than 2.5 : 1) put them side by side
      const vertical = w < h * 2.5;
      const r = Math.min(w, h) * 0.3;
      const cx = vertical ? w / 2 : r * 1.5;
      const cy = vertical ? r * 1.5 : h / 2;
      drawGlobe(ctx, cx, cy, r, fg, dark ? "#2b66b0" : "#ffffff");
      ctx.fillStyle = fg;
      ctx.textAlign = vertical ? "center" : "left";
      ctx.textBaseline = "middle";
      const x0 = vertical ? w / 2 : r * 3.1;
      const avail = vertical ? w * 0.86 : w - x0 - r * 0.5;
      lines.forEach((line, i) => {
        let size = (vertical ? Math.min(w, h) * 0.16 : h * 0.24) * (i === 0 ? 1 : 0.62);
        ctx.font = `700 ${size}px "Helvetica Neue", Arial, sans-serif`;
        while (ctx.measureText(line).width > avail && size > 6) {
          size *= 0.94;
          ctx.font = `700 ${size}px "Helvetica Neue", Arial, sans-serif`;
        }
        const y = vertical ? r * 3.4 + i * Math.min(w, h) * 0.2 : h / 2 + (i - (lines.length - 1) / 2) * h * 0.27;
        ctx.fillText(line, x0, y);
      });
      // an orange keyline, as on the port's vehicles
      ctx.fillStyle = "#e07a1f";
      if (vertical) ctx.fillRect(0, h - w * 0.06, w, w * 0.025);
      else ctx.fillRect(0, h - h * 0.08, w, h * 0.03);
    }),
    { repeat: false },
  );
}

interface Facade {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  /** Green: roughness, blue: metalness, so the panes mirror the sky and the frames stay matt. */
  surface: THREE.CanvasTexture;
}

/** Office facades, one repeat 14 m: ribbon windows, tall fins or a grid of bays; a few windows lit. */
function facade(seed: number, style: 0 | 1 | 2 = 0): Facade {
  const W = 1024;
  const H = 1024;
  const cols = [7, 14, 8][style]!;
  const rows = 4;
  const rng = new Rng(seed);
  const cells: { lit: number; tone: number }[] = [];
  for (let i = 0; i < cols * rows; i++) cells.push({ lit: rng.chance(0.13) ? rng.range(0.4, 1) : 0, tone: rng.next() });
  const cw = W / cols;
  const ch = H / rows;
  // the glazed share of a bay: left and right margin, sill, height
  const [mx, sill, gh] = ([[0.02, 0.24, 0.56], [0.2, 0.06, 0.86], [0.1, 0.14, 0.68]] as const)[style];
  const frame = ["#cdd1d4", "#b9bfc5", "#d3d0ca"][style]!;
  const draw = (mode: "colour" | "light" | "surface") =>
    canvas(W, H, (ctx) => {
      ctx.fillStyle = mode === "colour" ? frame : mode === "light" ? "#000000" : "rgb(0,140,20)";
      ctx.fillRect(0, 0, W, H);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const c = cells[j * cols + i]!;
          const x = i * cw + cw * mx;
          const y = j * ch + ch * sill;
          const w = cw * (1 - 2 * mx);
          const h = ch * gh;
          if (mode === "light") {
            if (!c.lit) continue;
            ctx.fillStyle = `rgba(255,${200 + Math.round(c.tone * 30)},${140 + Math.round(c.tone * 60)},${c.lit})`;
            ctx.fillRect(x, y, w, h);
            continue;
          }
          if (mode === "surface") {
            ctx.fillStyle = c.lit ? "rgb(0,60,90)" : `rgb(0,${22 + Math.round(c.tone * 26)},225)`;
            ctx.fillRect(x, y, w, h);
            continue;
          }
          const b = Math.round(c.tone * 22);
          ctx.fillStyle = c.lit ? "#a8977a" : `rgb(${72 + b},${96 + b},${118 + b})`;
          ctx.fillRect(x, y, w, h);
          // a blind drawn part of the way, a transom, the reveal's shadow
          if (c.tone > 0.7) {
            ctx.fillStyle = "rgba(214,218,222,0.55)";
            ctx.fillRect(x, y, w, h * (c.tone - 0.55));
          }
          ctx.fillStyle = "rgba(10,14,20,0.45)";
          ctx.fillRect(x, y, w, 5);
          ctx.fillRect(x, y, 4, h);
          ctx.fillStyle = "rgba(210,214,218,0.9)";
          ctx.fillRect(x + w / 2 - 2, y, 4, h);
          if (style === 1) ctx.fillRect(x, y + h * 0.62, w, 4);
        }
        if (mode === "colour") {
          // the floor slab's edge and the shadow under it
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.fillRect(0, j * ch + ch * 0.965, W, ch * 0.02);
          ctx.fillStyle = "rgba(20,26,34,0.28)";
          ctx.fillRect(0, j * ch + ch * 0.985, W, ch * 0.015);
        }
      }
      if (mode === "colour" && style === 1) {
        for (let i = 0; i <= cols; i++) {
          ctx.fillStyle = "rgba(255,255,255,0.3)";
          ctx.fillRect(i * cw - 4, 0, 5, H);
          ctx.fillStyle = "rgba(20,26,34,0.35)";
          ctx.fillRect(i * cw + 3, 0, 5, H);
        }
      }
    });
  return { map: texture(draw("colour")), emissiveMap: texture(draw("light")), surface: texture(draw("surface"), { srgb: false }) };
}

function facadeMaterial(name: string, f: Facade, glow: number, tint = "#ffffff"): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ name, color: tint, map: f.map, emissiveMap: f.emissiveMap, emissive: "#ffd7a0", emissiveIntensity: glow, roughnessMap: f.surface, metalnessMap: f.surface, roughness: 1, metalness: 1, envMapIntensity: 1.1 });
}

/** The apron: the ground, its painted lines and the Korvette's landing field. */
function apron(c: Ctx): void {
  const { b, M } = c;
  const ground = new THREE.PlaneGeometry(6000, 6000, 1, 1);
  ground.rotateX(-Math.PI / 2);
  b.add(ground, M.apron);
  // landing field K-21: rings, quadrant ticks, approach line from the terminal
  const ring = (r: number, w: number, mat: THREE.Material, a0 = 0, a1 = TAU) => b.add(arcSlab(r - w / 2, r + w / 2, a0, a1, 0.004, 0.016, 160), mat, undefined, { collide: false });
  ring(44, 0.5, M.paintYellow);
  ring(46.2, 0.18, M.paintYellow);
  ring(33, 0.22, M.paintWhite);
  for (let i = 0; i < 24; i++) {
    const a = i * 15 * DEG;
    b.add(new THREE.BoxGeometry(0.3, 0.012, i % 6 === 0 ? 5 : 2.2), M.paintYellow, transform(...polar(i % 6 === 0 ? 47 : 45.4, a, 0.01).toArray(), a), { collide: false });
  }
  // walkway from the gate to the ramp
  const lane = (x: number) => {
    b.add(new THREE.BoxGeometry(0.22, 0.012, 86), M.paintWhite, transform(x, 0.01, 21 + 43), { collide: false });
  };
  lane(-2.9);
  lane(2.9);
  for (let z = 24; z < 106; z += 6) {
    b.add(new THREE.BoxGeometry(1.0, 0.012, 0.22), M.paintYellow, transform(0, 0.01, z), { collide: false });
    b.add(new THREE.BoxGeometry(0.22, 0.012, 2.2), M.paintYellow, transform(0, 0.01, z + 1.3), { collide: false });
  }
  b.add(new THREE.BoxGeometry(6.4, 0.012, 0.6), M.hazard, transform(0, 0.01, 20.2), { collide: false });
  // long taxi lines across the apron
  for (const [x0, z0, x1, z1] of [
    [-400, 70, 400, 70],
    [-400, -70, 400, -70],
    [70, -400, 70, 104],
    [-70, -400, -70, 104],
    [-400, 104, 400, 104],
  ] as const) {
    const d = V(x1 - x0, 0, z1 - z0);
    b.add(new THREE.BoxGeometry(0.35, 0.012, d.length()), M.paintYellow, transform((x0 + x1) / 2, 0.008, (z0 + z1) / 2, Math.atan2(d.x, d.z)), { collide: false });
  }
  // field number painted on the ground
  const num = new THREE.Mesh(new THREE.PlaneGeometry(26, 8), new THREE.MeshStandardMaterial({ map: paintedText("K-21", "", 1024, 320, "#d9a514", null), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
  num.rotation.x = -Math.PI / 2;
  num.position.set(-26, 0.02, 60);
  num.receiveShadow = true;
  num.renderOrder = 2;
  b.extra(num);
}

/** A floodlight mast. */
function mast(c: Ctx, x: number, z: number, ry: number): void {
  const { b, M } = c;
  b.at(x, 0, z, ry, () => {
    b.cyl(M.strut, 0.5, 0.7, 0.5, 0, 0, 0, { segments: 12 });
    b.cyl(M.white, 0.16, 0.26, 21, 0, 0.5, 0, { segments: 12 });
    b.block(M.trim, 3.2, 0.35, 0.5, 0, 21.4, 0.2, 0, { collide: false });
    for (let i = 0; i < 4; i++) {
      b.add(new THREE.BoxGeometry(0.66, 0.5, 0.2), M.trim, transform(-1.2 + i * 0.8, 21.0, 0.42, 0, 0.5), { collide: false, uv: "keep" });
      b.add(new THREE.BoxGeometry(0.56, 0.4, 0.04), M.lightCool, transform(-1.2 + i * 0.8, 20.95, 0.53, 0, 0.5), { collide: false, uv: "keep" });
    }
  });
}

/** A service car placed on the apron. */
function car(c: Ctx, x: number, z: number, ry: number, long = false): void {
  c.b.at(x, 0, z, ry, () => serviceCar(c, long));
}

/** The curved terminal with its gate and the covered walk in front of it. */
function terminal(c: Ctx): void {
  const { b, M } = c;
  const centreZ = 0;
  const rIn = 142;
  const rOut = 196;
  const a0 = -52 * DEG;
  const a1 = 52 * DEG;
  b.at(0, 0, centreZ, 0, () => {
    const piece = (ri: number, ro: number, y0: number, y1: number, mat: THREE.Material, collide = true, from = a0, to = a1) => {
      const g = arcSlab(ri, ro, from, to, y0, y1, 72);
      cylinderUv(g, 8);
      b.add(g, mat, undefined, { uv: "keep", collide });
    };
    // five floors: white bands with dark glazing between, stepping back as they rise
    const floors = 5;
    const glaze = facade(71);
    const glazing = facadeMaterial("terminalGlass", glaze, 0.6);
    const blue = new THREE.MeshStandardMaterial({ name: "terranBlue", color: "#245ea8", roughness: 0.4, metalness: 0.2 });
    for (let f = 0; f < floors; f++) {
      const y = f * 6.5;
      const step = f * 2.4;
      piece(rIn + step + 0.6, rOut - step * 0.4, y + 1.4, y + 5.3, f === 0 ? M.glassDark : glazing, f === 0);
      if (f > 0) piece(rIn + step - 0.05, rIn + step + 0.62, y + 5.15, y + 5.3, f % 2 ? blue : M.paintOrange, false);
      piece(rIn + step, rOut - step * 0.4 + 0.5, y + 5.3, y + 7.9, M.white, false);
      piece(rIn + step - 1.4, rIn + step + 0.2, y + 6.4, y + 6.9, M.white, false);
    }
    piece(rIn + 0.2, rOut + 0.5, 0, 1.4, M.white);
    piece(rIn + 11, rOut - 6, floors * 6.5 + 1.4, floors * 6.5 + 4.5, M.white, false);
    piece(rIn + 12, rOut - 7, floors * 6.5 + 2.0, floors * 6.5 + 3.6, M.glassDark, false, a0 + 0.004, a1 - 0.004);
    // mullions along the ground floor glazing
    for (let i = 0; i <= 52; i++) {
      const a = a0 + ((a1 - a0) * i) / 52;
      const p = polar(rIn + 0.55, a, 0);
      b.block(M.white, 0.35, 5.4, 0.5, p.x, 1.2, p.z, a, { collide: false });
    }
    // the gate: a tall portal breaking the facade, glazed doors standing open
    const ga = Math.asin(START.x / rIn);
    b.block(M.white, 15, 9.5, 2.4, ...polar(rIn - 0.2, ga, 0).toArray(), ga);
    b.block(M.glassDark, 11.5, 6.6, 2.6, ...polar(rIn - 0.2, ga, 0).toArray(), ga, { collide: false });
    b.block(M.lightWarm, 11.5, 0.3, 2.66, ...polar(rIn - 0.2, ga, 6.6).toArray(), ga, { collide: false, uv: "keep" });
    // covered walk: a long canopy on slim columns
    const g = arcSlab(rIn - 12.5, rIn + 0.6, a0 * 0.62, a1 * 0.62, 5.6, 6.0, 48);
    cylinderUv(g, 8);
    b.add(g, M.white, undefined, { uv: "keep", collide: false });
    b.add(arcSlab(rIn - 12.6, rIn - 12.4, a0 * 0.62, a1 * 0.62, 5.5, 6.1, 48), M.trim, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(rIn - 11.8, rIn - 11.2, a0 * 0.6, a1 * 0.6, 5.52, 5.6, 48), M.lightWarm, undefined, { collide: false, uv: "keep" });
    b.add(arcSlab(rIn - 5.8, rIn - 5.2, a0 * 0.6, a1 * 0.6, 5.52, 5.6, 48), M.lightWarm, undefined, { collide: false, uv: "keep" });
    for (let i = 0; i <= 26; i++) {
      const a = a0 * 0.6 + ((a1 - a0) * 0.6 * i) / 26;
      if (Math.abs(a - ga) < 0.03) continue;
      const p = polar(rIn - 11.6, a, 0);
      b.cyl(M.white, 0.2, 0.26, 5.6, p.x, 0, p.z, { segments: 14 });
    }
    // paving under the canopy
    const pave = arcSlab(rIn - 13.5, rIn + 0.2, a0 * 0.64, a1 * 0.64, 0.003, 0.03, 48);
    b.add(pave, M.white, undefined, { collide: false, uvScale: 4 });
  });

  // the terminal's name over the gate, and the departure board beside the walk
  const ga = Math.asin(START.x / rIn);
  const name = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 9),
    new THREE.MeshStandardMaterial({ map: banner(["TERRANIA", "WELTRAUMHAFEN SOL"], 2048, 512, false), roughness: 0.5 }),
  );
  name.position.copy(polar(rIn - 1.6, ga, 15.5));
  name.rotation.y = ga + Math.PI;
  name.renderOrder = 3;
  b.extra(name);
  const board = polar(rIn - 9, ga - 0.07, 0);
  b.at(board.x, 0, board.z, ga + Math.PI + 0.25, () => {
    b.cyl(M.strut, 0.12, 0.16, 2.2, -1.5, 0, 0, { segments: 10 });
    b.cyl(M.strut, 0.12, 0.16, 2.2, 1.5, 0, 0, { segments: 10 });
    b.block(M.trim, 3.8, 1.7, 0.2, 0, 2.1, 0);
    c.kit.signs.plate(b, "ABFLUG  ·  FELD K-21", "Korvette K-21 · Solare Flotte · Einstieg frei", transform(0, 3.35, 0.11), 3.5, "deck");
    c.kit.signs.plate(b, "FELD K-20  ·  SPACE-JET", "Wartung", transform(0, 2.55, 0.11), 3.5, "door");
  });
}

/** One tower of the city round the port: where it stands, how big, and its random look. */
export interface Tower {
  x: number;
  z: number;
  w: number;
  h: number;
  kind: number;
  near: boolean;
  glass: number;
  blue: boolean;
  turn: number;
  lines?: string[];
  dark?: boolean;
}

/**
 * Where the city's towers stand. Drawn from the port's random stream in the order the city
 * has always used it, so the skyline stays the same; the flight paths are checked against it.
 */
export function cityTowers(rng = new Rng(2040)): Tower[] {
  const out: Tower[] = [];
  const tower = (x: number, z: number, w: number, h: number, kind: number, near = false) => {
    const t: Tower = { x, z, w, h, kind, near, glass: rng.int(0, 2), blue: rng.chance(0.75), turn: rng.next() * TAU };
    if (near) {
      t.lines = rng.chance(0.5) ? ["TERRANIA", "SOLARE RESIDENZ"] : ["TERRANIA", "RAUMHAFEN"];
      t.dark = rng.chance(0.5);
    }
    out.push(t);
  };
  // the skyline: rings of towers around the port, thinner toward the open apron in front of the ship
  for (let i = 0; i < 230; i++) {
    const a = rng.next() * TAU;
    const r = rng.range(900, 2600);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    if (Math.hypot(x - GIANT.x, z - GIANT.z) < GIANT.radius + 260) continue;
    tower(x, z, rng.range(40, 110), rng.range(120, 620) * (r / 1500), rng.int(0, 2), r < 1300);
  }
  // landmark towers flanking the view, as in the reference picture
  tower(-300, 330, 90, 420, 0, true);
  tower(360, 260, 70, 360, 1, true);
  tower(250, -420, 80, 300, 2, true);
  return out;
}

/** How far a tower reaches out from its axis, and up to its beacon (m). */
export function towerExtent(t: Tower): { r: number; top: number } {
  if (t.kind === 0) return { r: t.w * 0.6, top: t.h * 1.3 };
  if (t.kind === 1) return { r: t.w * 0.96, top: t.h * 1.25 };
  return { r: t.w * 0.74, top: t.h * 1.2 };
}

/** The city: white towers with glazed office floors, Terran-blue bands, banners and beacons. */
function city(c: Ctx, rng: Rng): void {
  const { b } = c;
  // the towers' stone: a shade darker than the port's white, so the sun can model it
  const stone = c.M.white.clone();
  stone.name = "cityStone";
  stone.color.set("#c3c7ca");
  weather(stone, { scale: 60, dirt: 0.2, gloss: 0.1 });
  const M = { white: stone };
  const facades = [0, 1, 2].map((i) => {
    const m = facadeMaterial(`facade${i}`, facade(90 + i, i as 0 | 1 | 2), 0.55, ["#ffffff", "#e6ebf0", "#f3ece2"][i]);
    m.userData.uvScale = 14;
    return m;
  });
  const blue = new THREE.MeshStandardMaterial({ name: "terranBlue", color: "#245ea8", roughness: 0.4, metalness: 0.2 });
  const orange = new THREE.MeshStandardMaterial({ name: "portOrange", color: "#e07a1f", roughness: 0.45, metalness: 0.1 });
  const beacon = new THREE.MeshStandardMaterial({ name: "beacon", color: "#000000", emissive: "#ff3020", emissiveIntensity: 4 });
  const o = { collide: false, uvScale: 14 } as const;
  const tower = ({ x, z, w, h, kind, near, glass: gi, blue: isBlue, turn, lines, dark }: Tower) => {
    const glass = facades[gi]!;
    const accent = isBlue ? blue : orange;
    b.at(x, 0, z, turn, () => {
      if (kind === 0) {
        // slab: a glazed body in a white frame, a crown and a mast
        b.block(M.white, w, h, w * 0.55, 0, 0, 0, 0, o);
        b.block(glass, w * 0.84, h * 0.86, w * 0.6, 0, h * 0.06, 0, 0, o);
        b.block(glass, w * 1.04, h * 0.86, w * 0.4, 0, h * 0.06, 0, 0, o);
        for (const f of [0.3, 0.62]) b.block(accent, w * 1.06, h * 0.012, w * 0.62, 0, h * f, 0, 0, { collide: false, uv: "keep" });
        b.block(M.white, w * 0.7, h * 0.08, w * 0.4, 0, h, 0, 0, o);
        b.block(accent, w * 0.72, h * 0.012, w * 0.42, 0, h * 1.04, 0, 0, { collide: false, uv: "keep" });
        b.cyl(M.white, w * 0.02, w * 0.05, h * 0.22, 0, h * 1.08, 0, { collide: false, segments: 12 });
        b.sphere(beacon, Math.max(0.6, w * 0.012), 0, h * 1.3, 0, { collide: false, segments: 10 });
      } else if (kind === 1) {
        // round tower that narrows, with a glazed saucer deck and a coloured rim
        b.cyl(M.white, w * 0.32, w * 0.5, h, 0, 0, 0, { collide: false, segments: 40 });
        b.cyl(glass, w * 0.3, w * 0.42, h * 0.5, 0, h * 0.2, 0, { collide: false, segments: 40 });
        b.cyl(glass, w * 0.9, w * 0.5, h * 0.045, 0, h * 0.78, 0, { collide: false, segments: 48 });
        b.cyl(accent, w * 0.96, w * 0.91, h * 0.012, 0, h * 0.825, 0, { collide: false, segments: 48 });
        b.cyl(M.white, w * 0.95, w * 0.9, h * 0.015, 0, h * 0.837, 0, { collide: false, segments: 48 });
        b.cyl(M.white, w * 0.03, w * 0.2, h * 0.25, 0, h, 0, { collide: false, segments: 16 });
        b.sphere(beacon, Math.max(0.6, w * 0.015), 0, h * 1.25, 0, { collide: false, segments: 10 });
      } else {
        // stepped tower: glazed tiers set into white frames, each with a coloured band
        b.block(M.white, w, h * 0.55, w, 0, 0, 0, 0, o);
        b.block(glass, w * 1.02, h * 0.5, w * 0.72, 0, h * 0.03, 0, 0, o);
        b.block(glass, w * 0.72, h * 0.5, w * 1.02, 0, h * 0.03, 0, 0, o);
        b.block(accent, w * 1.04, h * 0.01, w * 1.04, 0, h * 0.55, 0, 0, { collide: false, uv: "keep" });
        b.block(M.white, w * 0.7, h * 0.3, w * 0.7, 0, h * 0.55, 0, 0, o);
        b.block(glass, w * 0.72, h * 0.24, w * 0.5, 0, h * 0.58, 0, 0, o);
        b.block(M.white, w * 0.4, h * 0.15, w * 0.4, 0, h * 0.85, 0, 0, o);
        b.cyl(M.white, w * 0.02, w * 0.06, h * 0.2, 0, h, 0, { collide: false, segments: 12 });
        b.sphere(beacon, Math.max(0.6, w * 0.012), 0, h * 1.2, 0, { collide: false, segments: 10 });
      }
      if (near) {
        // a banner down one face, as on the reference towers
        const bw = w * 0.42;
        const bh = h * 0.28;
        const tex = banner(lines!, 256, Math.round((256 * bh) / bw), dark!);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
        const front = kind === 1 ? w * 0.5 * 0.85 + 0.6 : kind === 0 ? w * 0.3 + 0.6 : w * 0.52 + 0.4;
        mesh.position.set(0, h * (kind === 1 ? 0.5 : 0.62), front);
        b.extra(mesh);
      }
    });
  };
  for (const t of cityTowers(rng)) tower(t);
}

function giant(b: Builder, c: Ctx): void {
  const { M } = c;
  const { x, z, radius: R, clearance } = GIANT;
  const cy = R + clearance;
  const windowRows = [];
  for (let lat = -70; lat <= 70; lat += 5) {
    if (Math.abs(lat) < 6) continue;
    windowRows.push({ lat: lat + 1.2, count: Math.round(260 * Math.cos(lat * DEG)), lit: 0.3, h: 0.34 });
  }
  const maps = paintHull({
    seed: 5,
    base: [150, 156, 163],
    platesAround: 150,
    plateRows: 84,
    hatches: 260,
    bands: [
      { lat: 0, half: 3.2, shade: 0.28 },
      { lat: 3.4, half: 0.22, shade: 0.5 },
      { lat: -3.4, half: 0.22, shade: 0.5 },
      { lat: 35, half: 0.3, shade: 0.3 },
      { lat: -35, half: 0.3, shade: 0.3 },
    ],
    windowRows,
    markings: [
      { angle: 0.45, lat: 22, text: "TERRANIA", size: 6, emblem: true },
      { angle: 0.45 + Math.PI, lat: 22, text: "TERRANIA", size: 6, emblem: true },
    ],
    gates: [
      { angle: 0.2, y0: -0.62, y1: -0.5, width: 0.3 },
      { angle: 1.9, y0: -0.3, y1: -0.2, width: 0.22 },
      { angle: -1.1, y0: -0.3, y1: -0.2, width: 0.22 },
    ],
  });
  const mat = hullMaterial(maps, "giantHull");
  mat.bumpScale = 3;
  // the hull leaves a hole round the lower pole, where the lock's drum hangs under it
  const poleCut = Math.asin((LOCK.rOut - 1) / R);
  const hull = new THREE.Mesh(new THREE.SphereGeometry(R, 192, 128, 0, TAU, 0, Math.PI - poleCut), mat);
  hull.position.set(x, cy, z);
  // turn it so the marking faces the port
  hull.rotation.y = YAW - 0.45;
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.name = "giantHull";
  b.extra(hull);
  b.at(x, 0, z, YAW, () => {
    const ring = new THREE.LatheGeometry(ringBulgeProfile(R, 24, 15), 160).toNonIndexed();
    ring.computeVertexNormals();
    cylinderUv(ring, 60);
    b.add(ring, M.hullDark, transform(0, cy, 0), { uv: "keep", collide: false });
    // the 18 field nozzles of the impulse engines (cutaway: 18 Projektionsfelddüsen)
    for (let i = 0; i < 18; i++) {
      const a = i * 20 * DEG + 10 * DEG;
      b.rod(M.trim, polar(R + 20, a, cy), polar(R + 30, a, cy), 10, { segments: 24, r2: 12 });
      b.rod(M.steel, polar(R + 29.4, a, cy), polar(R + 31, a, cy), 12.2, { segments: 24, r2: 11.4 });
      b.rod(M.consoleTop, polar(R + 30.6, a, cy), polar(R + 31.2, a, cy), 9.6, { segments: 24 });
      b.rod(M.lightAmber, polar(R + 30.9, a, cy), polar(R + 31.3, a, cy), 3.6, { segments: 16 });
    }
    // twelve telescopic landing struts, each as thick as a tower
    for (let i = 0; i < 12; i++) {
      const a = i * 30 * DEG + 15 * DEG;
      const rTop = R * 0.56;
      const top = polar(rTop, a, cy - Math.sqrt(R * R - rTop * rTop) + 4);
      const foot = polar(R * 0.8, a, 4);
      const mid = top.clone().lerp(foot, 0.5);
      b.rod(M.strut, top, mid, 11, { segments: 20, collide: false });
      b.rod(M.steel, mid, foot, 7.5, { segments: 20, collide: false });
      b.rod(M.trim, mid.clone().lerp(top, 0.03), mid.clone().lerp(foot, 0.03), 11.8, { segments: 20, collide: false });
      b.cyl(M.strut, 22, 27, 4, foot.x, 0, foot.z, { segments: 24 });
      b.cyl(M.trim, 16, 22, 2, foot.x, 4, foot.z, { collide: false, segments: 24 });
      b.sphere(M.hullDark, 30, top.x, top.y - 4, top.z, { collide: false, scale: [1, 0.45, 1], segments: 20 });
      // what the player can bump into: the lower leg
      b.collider(new THREE.CylinderGeometry(8, 8, 40, 10), new THREE.Matrix4().compose(foot.clone().lerp(mid, 0.25), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), mid.clone().sub(foot).normalize()), new THREE.Vector3(1, 1, 1)));
    }
    // --- the ground lock: a drum under the lower pole, open toward the port, with its ramp ---
    const { y: ly, rOut, doorHalf, doorH, rampEnd } = LOCK;
    const gap = Math.asin(doorHalf / rOut);
    const drumTop = cy - Math.sqrt(R * R - rOut * rOut) + 1.5;
    const drum = arcSlab(rOut - 0.8, rOut, gap, TAU - gap, ly, drumTop, 96);
    cylinderUv(drum, 6);
    b.add(drum, M.hullDark, undefined, { uv: "keep" });
    const lintel = arcSlab(rOut - 0.8, rOut, -gap, gap, ly + doorH, drumTop, 16);
    cylinderUv(lintel, 6);
    b.add(lintel, M.hullDark, undefined, { uv: "keep" });
    // its underside, a lit rim, and a band of lamps round it
    b.add(arcSlab(0, rOut, 0, TAU, ly - 1.2, ly - 0.8, 96), M.hullDark, undefined, { uv: "world", collide: false });
    b.add(arcSlab(rOut - 0.85, rOut + 0.6, gap, TAU - gap, ly - 1.25, ly + 0.6, 96), M.trim, undefined, { uv: "keep", collide: false });
    for (let i = 0; i < 24; i++) {
      const a = i * 15 * DEG + 7.5 * DEG;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < gap + 2 * DEG) continue;
      const p = polar(rOut + 0.05, a, ly + 3);
      b.block(M.lightWarm, 1.6, 0.25, 0.1, p.x, p.y, p.z, a + Math.PI / 2, { collide: false, uv: "keep" });
    }
    // the ramp: the lock's outer leaf, lowered to the apron
    const run = rampEnd - rOut;
    const len = Math.hypot(run, ly);
    const pitch = Math.atan2(ly, run);
    const rampM = (dx: number, lift: number, along = 0.5) => {
      const zz = rOut + run * along;
      const yy = ly * (1 - along);
      return transform(dx, yy + lift * Math.cos(pitch), zz + lift * Math.sin(pitch), 0, pitch);
    };
    b.add(new THREE.BoxGeometry(doorHalf * 2, 0.8, len), M.deck, rampM(0, -0.4), { uvScale: 4 });
    for (const sd of [-1, 1]) {
      b.add(new THREE.BoxGeometry(0.6, 1.6, len), M.hullDark, rampM(sd * (doorHalf + 0.3), -0.2), {});
      b.add(new THREE.BoxGeometry(0.12, 0.06, len - 1), M.lightWarm, rampM(sd * (doorHalf - 0.3), 0.03), { collide: false, uv: "keep" });
      const n = 12;
      for (let i = 0; i < n; i++) {
        const t0 = 0.03 + (0.94 * i) / n;
        const t1 = 0.03 + (0.94 * (i + 1)) / n;
        const pa = new THREE.Vector3(sd * (doorHalf + 0.1), ly * (1 - t0) + 0.6, rOut + run * t0);
        const pb = new THREE.Vector3(sd * (doorHalf + 0.1), ly * (1 - t1) + 0.6, rOut + run * t1);
        railing(c, pa, pb);
      }
      // hydraulic rams under the ramp
      for (const t of [0.35, 0.7]) {
        const top = new THREE.Vector3(sd * (doorHalf - 3), ly * (1 - t) - 0.9, rOut + run * t);
        b.rod(M.strut, top, new THREE.Vector3(sd * (doorHalf - 3), 0, rOut + run * t - 6), 0.6, { segments: 12, collide: false });
      }
    }
    for (let i = 1; i < 40; i++) b.add(new THREE.BoxGeometry(doorHalf * 2 - 2, 0.03, 0.12), M.trim, rampM(0, 0.015, i / 40), { collide: false, uv: "keep" });
    b.add(new THREE.BoxGeometry(doorHalf * 2, 0.03, 1.2), M.hazard, rampM(0, 0.02, 0.985), { collide: false });
    // landing field marks round the drum
    for (const [rr, w] of [
      [rampEnd + 8, 0.8],
      [rOut + 30, 0.4],
    ] as const) {
      b.add(arcSlab(rr - w / 2, rr + w / 2, 0, TAU, 0.004, 0.016, 160), M.paintYellow, undefined, { collide: false });
    }
  });
}

/** Where the moving walkway to the big ship runs: from beside the Korvette's field to the foot of its ramp. */
export function beltLine(): { a: THREE.Vector3; b: THREE.Vector3 } {
  const end = toWorld(0, 0, LOCK.rampEnd + 4);
  const dir = end.clone().setY(0).normalize();
  return { a: dir.clone().multiplyScalar(52), b: end };
}

/**
 * The Gleitband: two moving walkways side by side across the apron, out to the big ship and
 * back, with a lit median and glass balustrades. Returns the belts for the player's physics.
 */
function gleitband(c: Ctx): Belt[] {
  const { b, M } = c;
  const { a, b: e } = beltLine();
  const d = e.clone().sub(a);
  const len = d.length();
  const yaw = Math.atan2(d.x, d.z);
  const tex = beltTexture();
  tex.repeat.set(1, len / 1.6);
  const surf = new THREE.MeshStandardMaterial({ name: "beltSurface", map: tex, roughness: 0.55, metalness: 0.4 });
  // flush with the apron: the belt's surface stands 5 cm proud, so one simply walks onto it
  const y = 0.05;
  const W = 2.6;
  const belts: Belt[] = [];
  b.at(a.x, 0, a.z, yaw, () => {
    // body, median, kerbs and the ramps at both ends
    b.block(M.trim, W * 2 + 2.6, 0.2, len + 0.4, 0, -0.17, len / 2, 0, { collide: false });
    for (const sd of [-1, 1]) {
      const x = sd * (W / 2 + 0.6);
      const g = new THREE.BoxGeometry(W, 0.04, len);
      if (sd > 0) g.rotateY(Math.PI);
      b.add(g, surf, transform(x, y - 0.02, len / 2), { uv: "keep" });
      // balustrade: glass on posts, a lit handrail
      const xo = sd * (W + 1.0);
      b.block(M.white, 0.3, 0.9, len, xo, 0, len / 2, 0, { uvScale: 3 });
      b.add(new THREE.BoxGeometry(0.04, 0.9, len - 1), M.glass, transform(xo, 1.35, len / 2), { collide: false, uv: "keep" });
      b.add(new THREE.BoxGeometry(0.14, 0.08, len), M.trim, transform(xo, 1.84, len / 2), { collide: false, uv: "keep" });
      b.add(new THREE.BoxGeometry(0.06, 0.03, len), M.lightCyan, transform(xo - sd * 0.08, 1.8, len / 2), { collide: false, uv: "keep" });
      b.collider(new THREE.BoxGeometry(0.4, 2.2, len), transform(xo, 1.1, len / 2));
      // comb plates at both ends, where one steps on and off
      for (const zz of [-0.6, len + 0.6]) {
        b.add(new THREE.BoxGeometry(W, 0.04, 1.2), M.steel, transform(x, 0.02, zz), { uv: "keep" });
        b.add(new THREE.BoxGeometry(W, 0.006, 0.1), M.paintYellow, transform(x, 0.043, zz + (zz < 0 ? 0.5 : -0.5)), { collide: false, uv: "keep" });
      }
      belts.push({ a: new THREE.Vector3(), b: new THREE.Vector3(), y, halfWidth: W / 2, speed: 22, ramp: 70 });
    }
    // the median: a lit strip and lamp posts
    b.block(M.white, 1.0, 0.5, len, 0, 0, len / 2, 0, {});
    b.add(new THREE.BoxGeometry(0.2, 0.03, len), M.lightCyan, transform(0, 0.51, len / 2), { collide: false, uv: "keep" });
    for (let s = 20; s < len - 10; s += 40) {
      b.cyl(M.white, 0.1, 0.14, 3.2, 0, 0.5, s, { segments: 10, collide: false });
      b.block(M.trim, 1.6, 0.12, 0.4, 0, 3.7, s, 0, { collide: false });
      b.block(M.lightWarm, 1.4, 0.04, 0.3, 0, 3.64, s, 0, { collide: false, uv: "keep" });
    }
  });
  // the belts' ends in the world: the one on local +X runs out to the ship, the other back
  const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const off = W / 2 + 0.6;
  belts[0]!.a.copy(e).addScaledVector(side, -off);
  belts[0]!.b.copy(a).addScaledVector(side, -off);
  belts[1]!.a.copy(a).addScaledVector(side, off);
  belts[1]!.b.copy(e).addScaledVector(side, off);
  for (const bt of belts) {
    bt.a.y = y;
    bt.b.y = y;
  }
  beltAnimation.push((dt) => (tex.offset.y -= (14 * dt) / 1.6));
  // signs at both ends
  c.kit.signs.plate(b, "GLEITBAND  ·  TERRANIA", "Schlachtschiff · Bodenschleuse 1", transform(a.x - Math.sin(yaw) * 2.5, 3.2, a.z - Math.cos(yaw) * 2.5, yaw + Math.PI), 6, "deck");
  return belts;
}

/** Per-frame updates of the port's moving parts. */
export const beltAnimation: ((dt: number) => void)[] = [];

function beltTexture(): THREE.CanvasTexture {
  return texture(
    canvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#2a2f35";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = i % 2 ? "#343a41" : "#2f353b";
        ctx.fillRect(0, (i * h) / 16, w, h / 16 - 2);
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(0, ((i + 1) * h) / 16 - 2, w, 2);
      }
      // chevrons that show which way it runs
      ctx.strokeStyle = "rgba(95,243,255,0.35)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w * 0.3, h * 0.62);
      ctx.lineTo(w * 0.5, h * 0.42);
      ctx.lineTo(w * 0.7, h * 0.62);
      ctx.stroke();
    }),
  );
}

export function buildSpaceport(c: Ctx): Belt[] {
  const { b, M } = c;
  const rng = new Rng(2040);
  apron(c);
  terminal(c);
  city(c, rng);
  giant(b, c);
  const belts = gleitband(c);

  // neighbouring fields: Space-Jets of the standard 30 m type
  for (const [x, z, ry, name, r] of [
    [96, 44, -2.2, "SJ-7", 22],
    [-104, 30, 2.0, "SJ-12", 22],
    [150, -110, 0.6, "SJ-3", 22],
  ] as const) {
    // SJ-7 is the player's own, and moves (src/space/jet.ts)
    if (name !== "SJ-7") b.at(x, 0, z, ry, () => spaceJet(c, 30, { name }));
    b.at(x, 0, z, 0, () => {
      b.add(arcSlab(r - 0.2, r + 0.2, 0, TAU, 0.004, 0.016, 96), M.paintYellow, undefined, { collide: false });
      b.add(arcSlab(r + 1.6, r + 1.72, 0, TAU, 0.004, 0.016, 96), M.paintWhite, undefined, { collide: false });
    });
  }

  // floodlight masts round the field and along the walk
  for (const aDeg of [38, 142, 218, 322]) {
    const p = polar(54, aDeg * DEG, 0);
    mast(c, p.x, p.z, aDeg * DEG + Math.PI);
  }
  mast(c, -16, 96, Math.PI * 0.75);
  mast(c, 28, 96, -Math.PI * 0.75);

  // cargo waiting to be loaded, service cars, a fuel bowser
  crateStack(c, rng, -13, 0, 30, 0.2, 4);
  crateStack(c, rng, -15, 0, 36, 0.1, 3);
  crateStack(c, rng, 14, 0, 52, 1.4, 4);
  crateStack(c, rng, -30, 0, 78, 0.8, 5);
  // parked service cars, out of the roads' way (the others are on duty: see traffic/)
  car(c, -24, 52, 0.4);
  car(c, 40, 52, -2.0, true);
  crateStack(c, rng, 38, 0, 84, -0.5, 4);
  b.at(-28.6, 0, 16.5, 30 * DEG, () => bowser(c));
  // low kerb lights along the walkway
  for (let z = 24; z <= 102; z += 13) {
    for (const s of [-1, 1]) {
      b.cyl(M.trim, 0.09, 0.12, 0.5, s * 3.6, 0, z, { segments: 10 });
      b.cyl(M.lightWarm, 0.1, 0.1, 0.1, s * 3.6, 0.5, z, { collide: false, segments: 10 });
    }
  }
  return belts;
}
