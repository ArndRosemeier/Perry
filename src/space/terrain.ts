import { type BodyId, BODY, PORT } from "./bodies";

/**
 * The ground of every world one can set down on: height above the mean radius and a few numbers
 * the surface shader paints with, for a direction from the body's centre. The same function feeds
 * the terrain workers, the landing gear and the player's feet, so they always agree.
 */

/** A grey height picture, north at the top, longitude -180° at the left. */
export interface HeightMap {
  data: Uint8Array;
  w: number;
  h: number;
}
export const heightMaps: Partial<Record<BodyId, HeightMap>> = {};

export interface Ground {
  /** Metres above the mean radius. */
  h: number;
  /** Height as 0..1 of the body's range, large patches 0..1, features (rays, lava, ice) 0..1, water 0..1. */
  a: number;
  b: number;
  c: number;
  d: number;
}

// --- noise ----------------------------------------------------------------------------------------

function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function grad(h: number, x: number, y: number, z: number): number {
  const k = h & 15;
  const u = k < 8 ? x : y;
  const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
  return (k & 1 ? -u : u) + (k & 2 ? -v : v);
}

/** Gradient noise, about -1..1. */
export function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const l = (dy: number, dz: number) => {
    const a = grad(hash(ix, iy + dy, iz + dz), fx, fy - dy, fz - dz);
    return a + u * (grad(hash(ix + 1, iy + dy, iz + dz), fx - 1, fy - dy, fz - dz) - a);
  };
  const a = l(0, 0);
  const b = l(0, 1);
  const p = a + v * (l(1, 0) - a);
  return p + w * (b + v * (l(1, 1) - b) - p);
}

/** Layers of noise from `wave` metres down to `finest`; each half as large and `gain` as high. */
function fbm(x: number, y: number, z: number, wave: number, finest: number, gain = 0.5): number {
  let s = 0;
  let amp = 1;
  for (let w = wave, o = 0; w > finest && o < 20; w *= 0.49, o++) {
    s += amp * noise(x / w + o * 17.3, y / w - o * 9.1, z / w + o * 5.7);
    amp *= gain;
  }
  return s;
}

/** Sharp-crested mountains, 0..about 1.6. */
function ridges(x: number, y: number, z: number, wave: number, finest: number): number {
  let s = 0;
  let amp = 0.9;
  let prev = 1;
  for (let w = wave, o = 0; w > finest && o < 18; w *= 0.48, o++) {
    let n = 1 - Math.abs(noise(x / w + o * 31.7, y / w + o * 11.9, z / w - o * 7.7)) * 1.6;
    n = Math.max(0, n);
    n *= n * prev;
    prev = Math.min(1, n * 1.6);
    s += n * amp;
    amp *= 0.5;
  }
  return s;
}

const crater = { h: 0, rays: 0 };

/** One size class of craters: a bowl with a raised rim in some cells of a grid. */
function craters(x: number, y: number, z: number, cell: number, density: number, seed: number): void {
  crater.h = 0;
  crater.rays = 0;
  const px = x / cell, py = y / cell, pz = z / cell;
  const ix = Math.floor(px + 0.5) - 1, iy = Math.floor(py + 0.5) - 1, iz = Math.floor(pz + 0.5) - 1;
  for (let k = 0; k < 8; k++) {
    const cx = ix + (k & 1), cy = iy + ((k >> 1) & 1), cz = iz + (k >> 2);
    const h = hash(cx + seed * 101, cy - seed * 57, cz + seed * 13);
    if ((h & 1023) / 1023 > density) continue;
    const r = 0.14 + 0.32 * Math.pow(((h >>> 10) & 255) / 255, 2);
    const dx = px - cx - 0.3 - 0.4 * (((h >>> 18) & 31) / 31);
    const dy = py - cy - 0.3 - 0.4 * (((h >>> 23) & 31) / 31);
    const dz = pz - cz - 0.3 - 0.4 * ((h >>> 28) / 15);
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / r;
    const fresh = ((h >>> 5) & 63) / 63;
    const rm = r * cell;
    if (d < 1.7) {
      const depth = Math.min(rm * 0.2, 900 + rm * 0.035) * (0.35 + 0.65 * fresh);
      const bowl = rm > 9000 ? Math.max(-0.75, 1.75 * d * d - 1.55) : 1.2 * d * d - 1;
      crater.h += depth * (d < 1 ? bowl : 0.2 * Math.exp(-(d - 1) * 6));
    }
    if (fresh > 0.9 && d < 3) {
      const a = Math.atan2(dy + dz * 0.6, dx - dz * 0.4);
      crater.rays += Math.exp(-d * 1.1) * (0.55 + 0.45 * Math.sin(a * 13 + h) * Math.sin(a * 5 + 2)) * (d < 1 ? 1 : 0.8);
    }
  }
}

function map(m: HeightMap, x: number, y: number, z: number): number {
  // smooth (cubic B-spline) reading, so the ground has no steps from the picture's pixels
  const u = (Math.atan2(-z, x) / (2 * Math.PI) + 0.5) * m.w - 0.5;
  const v = (0.5 - Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI) * m.h - 0.5;
  const iu = Math.floor(u), iv = Math.floor(v);
  const fu = u - iu, fv = v - iv;
  const wt = (f: number, k: number) => (k === 0 ? ((1 - f) ** 3) / 6 : k === 1 ? (3 * f ** 3 - 6 * f * f + 4) / 6 : k === 2 ? (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6 : f ** 3 / 6);
  let s = 0;
  for (let j = 0; j < 4; j++) {
    const row = Math.max(0, Math.min(m.h - 1, iv - 1 + j)) * m.w;
    let r = 0;
    for (let i = 0; i < 4; i++) r += m.data[row + ((iu - 1 + i + m.w) % m.w)]! * wt(fu, i);
    s += r * wt(fv, j);
  }
  return s / 255;
}

// --- the worlds -----------------------------------------------------------------------------------

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Recipe {
  /** Height of the broad swells and their width (m). */
  swell: number;
  wave: number;
  /** Height of the fine roughness. */
  rough: number;
  /** Craters: share of cells that hold one, the largest cell, how many sizes. */
  craters: number;
  largest: number;
  sizes: number;
}

const RECIPES: Partial<Record<BodyId, Recipe>> = {
  merkur: { swell: 1600, wave: 1.4e6, rough: 90, craters: 0.62, largest: 520_000, sizes: 9 },
  phobos: { swell: 1900, wave: 1.5e4, rough: 30, craters: 0.6, largest: 9000, sizes: 6 },
  deimos: { swell: 1200, wave: 9e3, rough: 16, craters: 0.35, largest: 4000, sizes: 5 },
  io: { swell: 1500, wave: 9e5, rough: 70, craters: 0, largest: 0, sizes: 0 },
  europa: { swell: 160, wave: 8e5, rough: 26, craters: 0.05, largest: 60_000, sizes: 5 },
  ganymed: { swell: 900, wave: 1.2e6, rough: 80, craters: 0.34, largest: 260_000, sizes: 8 },
  kallisto: { swell: 800, wave: 1.1e6, rough: 90, craters: 0.72, largest: 420_000, sizes: 9 },
  enceladus: { swell: 420, wave: 1.6e5, rough: 40, craters: 0.16, largest: 40_000, sizes: 6 },
  rhea: { swell: 1500, wave: 4e5, rough: 70, craters: 0.66, largest: 180_000, sizes: 8 },
  titan: { swell: 700, wave: 9e5, rough: 60, craters: 0.03, largest: 90_000, sizes: 4 },
  iapetus: { swell: 2600, wave: 4e5, rough: 80, craters: 0.64, largest: 200_000, sizes: 8 },
  titania: { swell: 1500, wave: 4e5, rough: 80, craters: 0.5, largest: 170_000, sizes: 8 },
  oberon: { swell: 1700, wave: 4e5, rough: 80, craters: 0.58, largest: 170_000, sizes: 8 },
  triton: { swell: 400, wave: 3e5, rough: 60, craters: 0.08, largest: 60_000, sizes: 5 },
  pluto: { swell: 1500, wave: 6e5, rough: 90, craters: 0.24, largest: 120_000, sizes: 7 },
  charon: { swell: 2200, wave: 4e5, rough: 80, craters: 0.4, largest: 110_000, sizes: 7 },
};

/** The landing field of Terrania lies level: this far out (m) flat, then blending into the land. */
const PORT_FLAT = 14_000;
const PORT_BLEND = 60_000;

const cone = (x: number, y: number, z: number, lat: number, lon: number, R: number, width: number): number => {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const cx = Math.cos(la) * Math.cos(lo), cy = Math.sin(la), cz = -Math.cos(la) * Math.sin(lo);
  return Math.hypot(x - cx, y - cy, z - cz) * R / width;
};

/**
 * @param finest features smaller than this (m) are left out: far terrain does not need them
 */
export function ground(id: BodyId, x: number, y: number, z: number, finest: number, g: Ground): Ground {
  const R = BODY[id].radius;
  const X = x * R, Y = y * R, Z = z * R;
  g.b = 0.5;
  g.c = 0;
  g.d = 0;
  const pit = (cell: number, density: number, sizes: number, low = 40) => {
    let c = cell;
    for (let i = 0; i < sizes; i++, c *= 0.37) {
      if (c < low || c * 0.3 < finest) break;
      craters(X, Y, Z, c, density, i + 3);
      g.h += crater.h;
      if (i < 4) g.c = Math.min(1, g.c + crater.rays);
    }
  };

  if (id === "terra") {
    const m = heightMaps.terra;
    const base = m ? map(m, x, y, z) : 0.1 + 0.1 * fbm(X, Y, Z, 3e6, finest);
    const land = smooth(0.004, 0.02, base);
    const high = base * 6800;
    const range = smooth(700, 2600, high);
    g.h = high + land * (fbm(X, Y, Z, 60_000, finest, 0.47) * (45 + high * 0.09) + (range > 0 ? (ridges(X, Y, Z, 34_000, finest) - 0.45) * 1500 * range : 0));
    g.d = 1 - land;
    g.h = g.h * land - 6 * (1 - land);
    g.b = 0.5 + 0.5 * fbm(X, Y, Z, 400_000, Math.max(finest, 4000));
    const up = PORT.up;
    const dist = Math.hypot(x - up.x, y - up.y, z - up.z) * R;
    if (dist < PORT_BLEND) {
      const k = smooth(PORT_FLAT, PORT_BLEND, dist);
      const flat = PORT.origin.length() - R;
      // under the port's own ground the land keeps clear below it
      g.h = flat - (dist < 4500 ? 1.2 : 1.2 - smooth(4500, 6000, dist) * 0.9) + (g.h - flat) * k;
      g.d *= k;
    }
    g.a = Math.max(0, Math.min(1, g.h / 6500));
    return g;
  }

  if (id === "luna") {
    const m = heightMaps.luna;
    g.h = ((m ? map(m, x, y, z) : 0.5) - 0.5) * 9000 + fbm(X, Y, Z, 30_000, finest, 0.46) * 130;
    pit(38_000, 0.5, 8, 30);
    g.a = Math.max(0, Math.min(1, g.h / 9000 + 0.5));
    g.b = 0.5 + 0.5 * fbm(X, Y, Z, 90_000, Math.max(finest, 900));
    return g;
  }

  if (id === "mars") {
    // highlands in the south, plains in the north, the Tharsis volcanoes, the great valley
    const swell = fbm(X, Y, Z, 2.4e6, Math.max(finest, 60_000), 0.55);
    g.h = -1500 - 2600 * smooth(-0.15, 0.4, y + swell * 0.25) + 2200 * swell + 1500;
    const tharsis = cone(x, y, z, 1, -105, R, 1.9e6);
    g.h += 5200 * Math.exp(-tharsis * tharsis);
    for (const [la, lo, w, top] of [[18.6, -134, 300_000, 20_000], [11.2, -104.5, 220_000, 12_000], [0.8, -113, 200_000, 11_000], [-9, -120.5, 220_000, 13_000]] as const) {
      const d = cone(x, y, z, la, lo, R, w);
      if (d < 1.6) g.h += top * Math.pow(Math.max(0, 1 - d / 1.6), 1.5) - (d < 0.16 ? 2600 * smooth(0.16, 0.12, d) : 0);
    }
    // Valles Marineris
    const lon = Math.atan2(-z, x) * (180 / Math.PI);
    const lat = Math.asin(y) * (180 / Math.PI);
    if (lon > -95 && lon < -35 && lat > -20 && lat < 2) {
      const mid = -8 - 5 * smooth(-90, -40, lon) + 1.6 * Math.sin(lon * 0.21) + 1.4 * noise(X / 3e5, Y / 3e5, Z / 3e5);
      const across = Math.abs(lat - mid) * 59_000;
      const wide = 90_000 * smooth(-95, -78, lon) * smooth(-35, -48, lon) * (1 + 0.5 * noise(X / 6e4, Y / 6e4, Z / 6e4));
      g.h -= 6500 * smooth(wide, wide * 0.55, across);
    }
    const hell = cone(x, y, z, -42, 70, R, 1.1e6);
    g.h -= 6500 * Math.exp(-(hell ** 4));
    pit(230_000, 0.3 * smooth(0.35, -0.2, y), 8, 60);
    g.h += fbm(X, Y, Z, 45_000, finest, 0.47) * 210 + Math.max(0, ridges(X, Y, Z, 90_000, finest) - 0.55) * 500 * smooth(-0.1, 0.3, swell);
    g.a = Math.max(0, Math.min(1, (g.h + 7000) / 20_000));
    g.b = 0.5 + 0.5 * fbm(X, Y, Z, 700_000, Math.max(finest, 4000), 0.55);
    g.c = Math.min(1, smooth(0.955, 0.985, Math.abs(y) + 0.02 * noise(X / 2e5, Y / 2e5, Z / 2e5)));
    return g;
  }

  if (id === "venus") {
    // continents in a warm ocean, jungle mountains
    const swell = fbm(X, Y, Z, 5e6, Math.max(finest, 30_000), 0.56) + 0.06;
    const land = smooth(-0.02, 0.05, swell);
    g.h = swell * 3800 + land * (fbm(X, Y, Z, 50_000, finest, 0.48) * 260 + (ridges(X, Y, Z, 120_000, finest) - 0.35) * 2600 * smooth(0.12, 0.45, swell));
    g.d = 1 - smooth(-10, 25, g.h);
    g.h = g.h > 0 ? g.h : -5 + 5 * Math.exp(g.h / 60);
    g.a = Math.max(0, Math.min(1, g.h / 5000));
    g.b = 0.5 + 0.5 * fbm(X, Y, Z, 300_000, Math.max(finest, 2000));
    return g;
  }

  const r = RECIPES[id];
  if (!r) {
    g.h = 0;
    g.a = 0.5;
    return g;
  }
  const swell = fbm(X, Y, Z, r.wave, Math.max(finest, r.wave / 200), 0.55);
  g.h = swell * r.swell;
  g.b = 0.5 + 0.5 * fbm(X + R * 3, Y, Z, r.wave * 0.7, Math.max(finest, r.wave / 400), 0.58);
  if (r.craters) pit(r.largest, r.craters, r.sizes, Math.min(40, R / 200));
  g.h += fbm(X, Y, Z, Math.min(40_000, r.wave / 8), finest, 0.47) * r.rough;
  if (id === "io") {
    // calderas and paterae with fresh lava
    craters(X, Y, Z, 420_000, 0.55, 5);
    g.h += crater.h * 0.8;
    g.c = crater.h < -120 ? smooth(-120, -500, crater.h) : 0;
    g.b = Math.min(1, g.b + crater.rays * 0.5);
  } else if (id === "europa" || id === "enceladus" || id === "ganymed" || id === "triton") {
    // long cracks and grooves in the ice
    const w = id === "europa" ? 420_000 : r.wave * 0.4;
    const a = Math.abs(noise(X / w + 3, Y / w, Z / w));
    const b = Math.abs(noise(X / w - 7, Y / w + 13, Z / (w * 0.7)));
    const line = Math.max(smooth(0.035, 0, a), smooth(0.028, 0, b));
    g.h += (line - 0.5 * smooth(0.012, 0, Math.min(a, b))) * r.swell * 0.35;
    g.c = Math.max(g.c, line * (id === "ganymed" ? 0.45 : 0.9));
  } else if (id === "iapetus") {
    // the dark leading side, and the ridge along the equator
    g.c = smooth(-0.15, 0.25, z + 0.18 * swell) * smooth(0.95, 0.6, Math.abs(y));
    g.h += 9000 * Math.exp(-(((y * R) / 9000) ** 2)) * smooth(-0.2, 0.4, z);
  } else if (id === "titan") {
    // methane lakes toward the poles, dunes round the equator
    const wet = smooth(0.62, 0.8, Math.abs(y)) * smooth(0.05, -0.18, swell);
    g.d = wet;
    g.h = g.h * (1 - wet) - 60 * wet;
    if (finest < 400) g.h += 45 * (1 - wet) * smooth(0.5, 0.2, Math.abs(y)) * Math.abs(Math.sin(Y / 480 + 2.5 * noise(X / 5000, Y / 5000, Z / 5000)));
  } else if (id === "pluto") {
    // the bright heart: a plain of nitrogen ice
    const heart = Math.min(cone(x, y, z, 22, 172, R, 480_000), cone(x, y, z, 12, -168, R, 430_000)) + 0.12 * swell;
    const ice = smooth(1.05, 0.95, heart);
    g.c = Math.max(g.c, ice);
    g.h = g.h * (1 - ice) - 2600 * ice + ice * 12 * noise(X / 9000, Y / 9000, Z / 9000);
  }
  g.a = Math.max(0, Math.min(1, g.h / (r.swell * 4) + 0.5));
  return g;
}

const scratch: Ground = { h: 0, a: 0, b: 0, c: 0, d: 0 };

/** Height of the ground (m above the mean radius) in full detail; `v` need not be of length 1. */
export function heightAt(id: BodyId, v: { x: number; y: number; z: number }, finest = 3): number {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return ground(id, v.x / l, v.y / l, v.z / l, finest, scratch).h;
}

// --- chunks: a square of one side of a cube, blown up to the sphere ------------------------------

export const GRID = 32;

/** Unit vector of a point on a cube side (u, v in -1..1), spread evenly over the sphere. */
export function cubeDir(face: number, u: number, v: number, out: [number, number, number]): void {
  const a = Math.tan((u * Math.PI) / 4);
  const b = Math.tan((v * Math.PI) / 4);
  let x: number, y: number, z: number;
  switch (face) {
    case 0: x = 1; y = b; z = -a; break;
    case 1: x = -1; y = b; z = a; break;
    case 2: x = a; y = 1; z = -b; break;
    case 3: x = a; y = -1; z = b; break;
    case 4: x = a; y = b; z = 1; break;
    default: x = -a; y = b; z = -1;
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[0] = x * l;
  out[1] = y * l;
  out[2] = z * l;
}

export interface ChunkRequest {
  id: number;
  body: BodyId;
  face: number;
  level: number;
  x: number;
  y: number;
}

export interface ChunkData {
  id: number;
  centre: [number, number, number];
  /** Bounding sphere round the centre. */
  radius: number;
  position: Float32Array;
  normal: Float32Array;
  /** a, b, c, d of `Ground`. */
  paint: Float32Array;
}

/** Builds one chunk: (GRID+1)² vertices and a skirt that hides the seams between sizes. */
export function buildChunk(q: ChunkRequest): ChunkData {
  const R = BODY[q.body].radius;
  const n = GRID + 1;
  const span = 2 / 2 ** q.level;
  const u0 = -1 + q.x * span;
  const v0 = -1 + q.y * span;
  const step = span / GRID;
  const spacing = (step * Math.PI * R) / 4;
  const finest = Math.max(2.2, spacing * 1.3);
  const d: [number, number, number] = [0, 0, 0];
  cubeDir(q.face, u0 + span / 2, v0 + span / 2, d);
  const centre: [number, number, number] = [d[0] * R, d[1] * R, d[2] * R];
  // one row more on every side, for the normals at the edges
  const m = n + 2;
  const P = new Float64Array(m * m * 3);
  const total = n * n + 4 * n;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const paint = new Float32Array(total * 4);
  const g: Ground = { h: 0, a: 0, b: 0, c: 0, d: 0 };
  let radius = 0;
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      cubeDir(q.face, u0 + (i - 1) * step, v0 + (j - 1) * step, d);
      ground(q.body, d[0], d[1], d[2], finest, g);
      const r = R + g.h;
      const k = (j * m + i) * 3;
      P[k] = d[0] * r - centre[0];
      P[k + 1] = d[1] * r - centre[1];
      P[k + 2] = d[2] * r - centre[2];
      if (i > 0 && j > 0 && i <= n && j <= n) {
        const o = (j - 1) * n + (i - 1);
        position[o * 3] = P[k]!;
        position[o * 3 + 1] = P[k + 1]!;
        position[o * 3 + 2] = P[k + 2]!;
        paint[o * 4] = g.a;
        paint[o * 4 + 1] = g.b;
        paint[o * 4 + 2] = g.c;
        paint[o * 4 + 3] = g.d;
        radius = Math.max(radius, Math.hypot(P[k]!, P[k + 1]!, P[k + 2]!));
      }
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = ((j + 1) * m + i + 1) * 3;
      const ax = P[k + 3]! - P[k - 3]!, ay = P[k + 4]! - P[k - 2]!, az = P[k + 5]! - P[k - 1]!;
      const s = m * 3;
      const bx = P[k + s]! - P[k - s]!, by = P[k + s + 1]! - P[k - s + 1]!, bz = P[k + s + 2]! - P[k - s + 2]!;
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const l = 1 / (Math.hypot(nx, ny, nz) || 1);
      const o = (j * n + i) * 3;
      normal[o] = nx * l;
      normal[o + 1] = ny * l;
      normal[o + 2] = nz * l;
    }
  }
  // the skirt: the edge again, let down toward the centre of the body
  const drop = Math.max(spacing * 1.6, 1) + (span * R) * 0.004;
  const cl = 1 / R;
  let o = n * n;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < n; i++, o++) {
      const src = side === 0 ? i : side === 1 ? (n - 1) * n + i : side === 2 ? i * n : i * n + n - 1;
      for (let c = 0; c < 3; c++) {
        position[o * 3 + c] = position[src * 3 + c]! - centre[c]! * cl * drop;
        normal[o * 3 + c] = normal[src * 3 + c]!;
      }
      for (let c = 0; c < 4; c++) paint[o * 4 + c] = paint[src * 4 + c]!;
    }
  }
  return { id: q.id, centre, radius: radius + drop, position, normal, paint };
}

/** The triangles every chunk shares. */
export function chunkIndex(): Uint16Array {
  const n = GRID + 1;
  const out: number[] = [];
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const a = j * n + i;
      // alternate the diagonal, so slopes have no grain
      if ((i + j) & 1) out.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      else out.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  }
  for (let side = 0; side < 4; side++) {
    const s = n * n + side * n;
    for (let i = 0; i < GRID; i++) {
      const at = (k: number) => (side === 0 ? k : side === 1 ? (n - 1) * n + k : side === 2 ? k * n : k * n + n - 1);
      const a = at(i), b = at(i + 1);
      if (side === 0 || side === 3) out.push(a, s + i, b, b, s + i, s + i + 1);
      else out.push(a, b, s + i, b, s + i + 1, s + i);
    }
  }
  return new Uint16Array(out);
}
