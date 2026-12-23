import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Rng } from "../engine/rng";
import { BODY, type BodyId, PORT } from "./bodies";
import { type Ground, ground, noise } from "./terrain";

/** How far round the eye stones and plants lie, and the size of a cell that may hold one (m). */
const REACH = 150;
const CELL = 4.4;

type Look = { stone: string; share: number; plants?: { leaf: string; share: number; tall: number } };
const LOOKS: Partial<Record<BodyId, Look>> = {
  merkur: { stone: "#80776d", share: 0.3 },
  venus: { stone: "#6a6453", share: 0.06, plants: { leaf: "#3f6f2b", share: 0.62, tall: 0.3 } },
  terra: { stone: "#77716a", share: 0.05, plants: { leaf: "#5d7040", share: 0.3, tall: 0 } },
  luna: { stone: "#8f8c87", share: 0.24 },
  mars: { stone: "#8a4a30", share: 0.34 },
  phobos: { stone: "#6a5e52", share: 0.3 },
  deimos: { stone: "#7c7063", share: 0.2 },
  io: { stone: "#a88a3e", share: 0.16 },
  europa: { stone: "#dfe8ee", share: 0.18 },
  ganymed: { stone: "#9a9082", share: 0.26 },
  kallisto: { stone: "#6e6356", share: 0.32 },
  enceladus: { stone: "#eef6fa", share: 0.25 },
  rhea: { stone: "#c4c0ba", share: 0.25 },
  titan: { stone: "#5a4424", share: 0.3 },
  iapetus: { stone: "#9c9182", share: 0.25 },
  titania: { stone: "#a39b95", share: 0.25 },
  oberon: { stone: "#948b85", share: 0.25 },
  triton: { stone: "#d8c4b8", share: 0.2 },
  pluto: { stone: "#d8c4a8", share: 0.2 },
  charon: { stone: "#948e8a", share: 0.25 },
};

function stoneShapes(): THREE.BufferGeometry[] {
  return [0, 1, 2].map((k) => {
    const raw = new THREE.IcosahedronGeometry(1, 5);
    raw.deleteAttribute("normal");
    raw.deleteAttribute("uv");
    const g = mergeVertices(raw, 1e-4);
    const p = g.getAttribute("position");
    const v = new THREE.Vector3();
    const rng = new Rng(500 + k);
    // broken faces: planes that cut the ball
    const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), d: rng.range(0.55, 0.92) }));
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let r = 1;
      for (const c of cuts) {
        const a = v.dot(c.n);
        if (a > 0.05) r = Math.min(r, c.d / a);
      }
      r *= 1 + 0.07 * noise(v.x * 3 + k * 7, v.y * 3, v.z * 3) + 0.035 * noise(v.x * 9, v.y * 9 + k, v.z * 9);
      p.setXYZ(i, v.x * r, v.y * r * (0.66 + 0.1 * k), v.z * r * 0.86);
    }
    g.computeVertexNormals();
    return g;
  });
}

/** A fern: leaves that rise and bend over, each a strip with a fold along its middle. */
function fern(leaves: number, length: number, stem: number, seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const blade = (turn: number, rise: number, len: number, width: number, y0: number) => {
    const n = 9;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    let x = 0, y = y0, a = rise;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const w = width * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) * (i % 2 ? 1 : 0.72);
      for (const s of [-1, 0, 1]) {
        const px = x, pz = s * w, py = y - Math.abs(s) * w * 0.35;
        pos.push(px * Math.cos(turn) + pz * Math.sin(turn), py, -px * Math.sin(turn) + pz * Math.cos(turn));
        const shade = 0.55 + 0.45 * t + (s === 0 ? 0.12 : 0);
        col.push(shade, shade, shade * 0.92);
      }
      if (i < n) for (const s of [0, 1]) idx.push(i * 3 + s, i * 3 + s + 1, i * 3 + s + 3, i * 3 + s + 1, i * 3 + s + 4, i * 3 + s + 3);
      x += (Math.cos(a) * len) / n;
      y += (Math.sin(a) * len) / n;
      a -= 2.1 / n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g);
  };
  for (let i = 0; i < leaves; i++) blade((i * 2.39996) % (2 * Math.PI), rng.range(0.75, 1.35), length * rng.range(0.75, 1.1), length * rng.range(0.09, 0.14), stem);
  if (stem > 0) {
    const t = new THREE.CylinderGeometry(length * 0.045, length * 0.085, stem + 0.3, 10, 6);
    t.translate(0, stem / 2 - 0.1, 0);
    t.deleteAttribute("uv");
    const c = new Float32Array(t.getAttribute("position").count * 3);
    for (let i = 0; i < c.length; i += 3) c.set([0.62, 0.36, 0.3], i);
    t.setAttribute("color", new THREE.BufferAttribute(c, 3));
    parts.push(t);
  }
  return mergeGeometries(parts, false)!;
}

const hash = (a: number, b: number, c: number) => {
  let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Boulders and plants on the ground near the ship and the walker. Each lies where it lies: the same place has the same stones. */
export class Litter {
  readonly object = new THREE.Group();
  /** Large stones as balls, relative to the anchor, in the body's axes (for the walker's collision). */
  readonly solid: { at: THREE.Vector3; r: number }[] = [];
  /** Middle of what is laid out, body axes. */
  readonly anchor = new THREE.Vector3();
  private body: BodyId | null = null;
  private readonly stone = new THREE.MeshStandardMaterial({ name: "boulder", roughness: 0.96, metalness: 0 });
  private readonly leaf = new THREE.MeshStandardMaterial({ name: "fern", roughness: 0.7, metalness: 0, side: THREE.DoubleSide, vertexColors: true });
  private readonly stones: THREE.InstancedMesh[];
  private readonly low: THREE.InstancedMesh;
  private readonly high: THREE.InstancedMesh;

  constructor() {
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => {
      const i = new THREE.InstancedMesh(g, m, n);
      i.count = 0;
      i.frustumCulled = false;
      i.castShadow = i.receiveShadow = true;
      i.setColorAt(0, new THREE.Color(1, 1, 1));
      this.object.add(i);
      return i;
    };
    this.stones = stoneShapes().map((g) => make(g, this.stone, 700));
    this.low = make(fern(13, 1.7, 0, 1), this.leaf, 2600);
    this.high = make(fern(16, 3.4, 5.2, 2), this.leaf, 500);
    this.object.name = "litter";
    this.object.matrixAutoUpdate = false;
    this.object.visible = false;
  }

  /**
   * @param at the place to lay it round (body axes), or null for nothing
   * @param world the body's axes to the scene
   */
  update(id: BodyId, at: THREE.Vector3 | null, world: THREE.Matrix4): void {
    this.object.visible = at !== null;
    if (!at) return;
    if (this.body !== id || this.anchor.distanceToSquared(at) > 55 ** 2) this.lay(id, at);
    this.object.matrix.multiplyMatrices(world, _m.makeTranslation(this.anchor.x, this.anchor.y, this.anchor.z));
    this.object.matrixWorldNeedsUpdate = true;
  }

  private lay(id: BodyId, at: THREE.Vector3): void {
    this.body = id;
    this.solid.length = 0;
    const R = BODY[id].radius;
    const look = LOOKS[id];
    for (const m of [...this.stones, this.low, this.high]) m.count = 0;
    const up = at.clone().normalize();
    this.anchor.copy(up).multiplyScalar(at.length());
    if (!look || (id === "terra" && up.distanceTo(PORT.up) * R < 45_000)) return;
    this.stone.color.set(look.stone);
    if (look.plants) this.leaf.color.set(look.plants.leaf);
    const lat = Math.asin(up.y);
    const lon = Math.atan2(up.z, up.x);
    const row0 = Math.floor((lat * R) / CELL);
    const span = Math.ceil(REACH / CELL);
    const d = new THREE.Vector3();
    const e = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const tint = new THREE.Color();
    for (let j = -span; j <= span; j++) {
      const row = row0 + j;
      const la = (row * CELL) / R;
      const ring = Math.max(1, R * Math.cos(la));
      const col0 = Math.floor((lon * ring) / CELL);
      for (let i = -span; i <= span; i++) {
        const c = col0 + i;
        const a = hash(row, c, 1);
        const kind = hash(row, c, 2);
        const stone = kind < look.share;
        const plant = !stone && look.plants && kind < look.share + look.plants.share;
        if (!stone && !plant) continue;
        const lo = ((c + hash(row, c, 3)) * CELL) / ring;
        const l2 = la + (hash(row, c, 4) * CELL) / R;
        d.set(Math.cos(l2) * Math.cos(lo), Math.sin(l2), Math.cos(l2) * Math.sin(lo));
        if (d.distanceTo(up) * R > REACH) continue;
        ground(id, d.x, d.y, d.z, 3, _g);
        if (_g.d > 0.3) continue;
        e.copy(d).multiplyScalar(R + _g.h).sub(this.anchor);
        q.setFromUnitVectors(_y, d).multiply(_q.setFromAxisAngle(_y, a * 6.283));
        if (stone) {
          // many pebbles, few boulders
          const size = Math.min(2.6, 0.13 * Math.pow(Math.max(hash(row, c, 5), 0.004), -0.62));
          const m = this.stones[Math.floor(hash(row, c, 6) * 3) % 3]!;
          if (m.count >= m.instanceMatrix.count) continue;
          q.multiply(_q.setFromAxisAngle(s.set(1, 0, 0), (hash(row, c, 7) - 0.5) * 0.7));
          s.setScalar(size);
          e.addScaledVector(d, size * 0.22);
          m.setColorAt(m.count, tint.setScalar(0.8 + 0.4 * hash(row, c, 8)));
          m.setMatrixAt(m.count++, _m.compose(e, q, s));
          if (size > 0.42) this.solid.push({ at: e.clone(), r: size * 0.78 });
        } else {
          const tall = hash(row, c, 5) < look.plants!.tall;
          const m = tall ? this.high : this.low;
          if (m.count >= m.instanceMatrix.count) continue;
          s.setScalar(0.55 + 0.9 * hash(row, c, 6));
          const k = 0.75 + 0.5 * hash(row, c, 8);
          m.setColorAt(m.count, tint.setRGB(k * (0.85 + 0.4 * hash(row, c, 9)), k, k * 0.85));
          m.setMatrixAt(m.count++, _m.compose(e, q, s));
          if (tall) this.solid.push({ at: e.clone().addScaledVector(d, 0.7), r: 0.45 * s.x });
        }
      }
    }
    for (const m of [...this.stones, this.low, this.high]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

const _g: Ground = { h: 0, a: 0, b: 0, c: 0, d: 0 };
const _m = new THREE.Matrix4();
const _y = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
