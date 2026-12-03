import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Angles run clockwise seen from above, 0 = +Z: a point at angle a and radius r is (r sin a, r cos a). */
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export function polar(r: number, a: number, y = 0): THREE.Vector3 {
  return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
}

export interface AddOptions {
  /** Also part of the collision mesh (default true). */
  collide?: boolean;
  /** Drawn (default true). False makes an invisible collider. */
  visible?: boolean;
  /**
   * Texture coordinates: "world" (default) projects the texture along the nearest axis at
   * one repeat per `uvScale` meters, so every surface has the same texel size; "keep" leaves
   * the geometry's own.
   */
  uv?: "world" | "keep";
  uvScale?: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _one = new THREE.Vector3(1, 1, 1);

export function transform(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, "YXZ");
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, _one);
}

/** Box-projected texture coordinates from positions and normals (meters / scale). */
export function worldUv(geo: THREE.BufferGeometry, scale: number): void {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else if (ax >= az) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv[i * 2] = u / scale;
    uv[i * 2 + 1] = v / scale;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Texture coordinates for curved walls: along the arc and up, so panels follow the curve. */
export function cylinderUv(geo: THREE.BufferGeometry, scale: number): void {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  // Per triangle, so the seam at angle ±π does not smear one panel across the whole wall.
  for (let i = 0; i < pos.count; i += 3) {
    const flat = Math.abs(nor.getY(i)) > 0.7;
    const ang: number[] = [];
    for (let k = 0; k < 3; k++) ang.push(Math.atan2(pos.getX(i + k), pos.getZ(i + k)));
    if (Math.max(...ang) - Math.min(...ang) > Math.PI) {
      for (let k = 0; k < 3; k++) if (ang[k]! < 0) ang[k]! += TAU;
    }
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(i + k);
      const z = pos.getZ(i + k);
      const r = Math.hypot(x, z);
      if (flat) {
        uv[(i + k) * 2] = x / scale;
        uv[(i + k) * 2 + 1] = z / scale;
      } else {
        uv[(i + k) * 2] = (ang[k]! * Math.max(r, 0.5)) / scale;
        uv[(i + k) * 2 + 1] = pos.getY(i + k) / scale;
      }
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

function prepared(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
  }
  g.morphAttributes = {};
  return g;
}

/**
 * Collects static geometry by material and merges it into one mesh per material, and gathers
 * the collision mesh alongside. Everything is added in the builder's own frame; `push` and
 * `pop` nest transforms.
 */
export class Builder {
  private readonly visual = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly colliders: THREE.BufferGeometry[] = [];
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  readonly extras: THREE.Object3D[] = [];
  castShadow = true;
  receiveShadow = true;
  /** Off: only invisible colliders (`collider`) go into the collision mesh, nothing that is drawn. */
  collide = true;

  get matrix(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1]!;
  }

  push(m: THREE.Matrix4): this {
    this.stack.push(this.matrix.clone().multiply(m));
    return this;
  }

  pop(): this {
    if (this.stack.length > 1) this.stack.pop();
    return this;
  }

  /** Runs `fn` with the builder moved to (x, y, z) and turned by ry. */
  at(x: number, y: number, z: number, ry: number, fn: () => void): void {
    this.push(transform(x, y, z, ry));
    fn();
    this.pop();
  }

  add(geo: THREE.BufferGeometry, mat: THREE.Material | null, local?: THREE.Matrix4, o: AddOptions = {}): void {
    const g = prepared(geo);
    const m = local ? _m.copy(this.matrix).multiply(local) : _m.copy(this.matrix);
    if (g === geo) geo = g.clone();
    else geo = g;
    geo.applyMatrix4(m);
    if (m.determinant() < 0) reverseWinding(geo);
    const visible = o.visible !== false && mat !== null;
    if (o.collide !== false && (this.collide || !visible)) {
      const c = new THREE.BufferGeometry();
      c.setAttribute("position", geo.getAttribute("position").clone());
      this.colliders.push(c);
    }
    if (!visible) return;
    if ((o.uv ?? "world") === "world") worldUv(geo, o.uvScale ?? (mat!.userData.uvScale as number | undefined) ?? 2);
    let list = this.visual.get(mat!);
    if (!list) this.visual.set(mat!, (list = []));
    list.push(geo);
  }

  box(mat: THREE.Material | null, sx: number, sy: number, sz: number, x: number, y: number, z: number, ry = 0, o: AddOptions = {}): void {
    this.add(new THREE.BoxGeometry(sx, sy, sz), mat, transform(x, y, z, ry), o);
  }

  /** A box given by its footprint centre and its bottom. */
  block(mat: THREE.Material | null, sx: number, sy: number, sz: number, x: number, y0: number, z: number, ry = 0, o: AddOptions = {}): void {
    this.box(mat, sx, sy, sz, x, y0 + sy / 2, z, ry, o);
  }

  cyl(mat: THREE.Material | null, rTop: number, rBottom: number, h: number, x: number, y0: number, z: number, o: AddOptions & { segments?: number; open?: boolean } = {}): void {
    this.add(new THREE.CylinderGeometry(rTop, rBottom, h, o.segments ?? 20, 1, o.open ?? false), mat, transform(x, y0 + h / 2, z), { uv: "keep", ...o });
  }

  /** A cylinder between two points (pipes, struts, rails). */
  rod(mat: THREE.Material | null, a: THREE.Vector3, b: THREE.Vector3, r: number, o: AddOptions & { segments?: number; r2?: number } = {}): void {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 1e-5) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, _one);
    this.add(new THREE.CylinderGeometry(o.r2 ?? r, r, len, o.segments ?? 10, 1, false), mat, m, { uv: "keep", collide: false, ...o });
  }

  sphere(mat: THREE.Material | null, r: number, x: number, y: number, z: number, o: AddOptions & { segments?: number; scale?: [number, number, number] } = {}): void {
    const s = o.scale ?? [1, 1, 1];
    const m = transform(x, y, z).scale(new THREE.Vector3(s[0], s[1], s[2]));
    this.add(new THREE.SphereGeometry(r, o.segments ?? 24, Math.max(8, Math.round((o.segments ?? 24) * 0.6))), mat, m, { uv: "keep", ...o });
  }

  /** An object kept as it is (own material, animated, transparent), placed in the builder's frame. */
  extra(obj: THREE.Object3D): void {
    obj.applyMatrix4(this.matrix);
    this.extras.push(obj);
  }

  /** An invisible collider. */
  collider(geo: THREE.BufferGeometry, local?: THREE.Matrix4): void {
    this.add(geo, null, local, { visible: false });
  }

  build(name: string): { group: THREE.Group; collision: THREE.BufferGeometry | null } {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, list] of this.visual) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${name}:${mat.name || "mat"}`;
      mesh.castShadow = this.castShadow && mat.userData.castShadow !== false && !mat.transparent;
      mesh.receiveShadow = this.receiveShadow;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    for (const e of this.extras) group.add(e);
    const collision = this.colliders.length ? mergeGeometries(this.colliders, false) : null;
    for (const c of this.colliders) c.dispose();
    this.visual.clear();
    this.colliders.length = 0;
    return { group, collision };
  }
}

/** Turns a geometry inside out (winding and normals). */
export function flip(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  reverseWinding(geo);
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  if (nor) {
    const arr = nor.array as Float32Array;
    for (let i = 0; i < arr.length; i++) arr[i] = -arr[i]!;
    nor.needsUpdate = true;
  }
  return geo;
}

/** Reverses the triangle winding only (after a mirroring transform). */
export function reverseWinding(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  const swap = (attr: THREE.BufferAttribute, size: number, a: number, b: number) => {
    const arr = attr.array as Float32Array;
    for (let k = 0; k < size; k++) {
      const t = arr[a * size + k]!;
      arr[a * size + k] = arr[b * size + k]!;
      arr[b * size + k] = t;
    }
  };
  if (geo.index) {
    const idx = geo.index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1]!;
      idx[i + 1] = idx[i + 2]!;
      idx[i + 2] = t;
    }
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      swap(pos, 3, i + 1, i + 2);
      if (nor) swap(nor, 3, i + 1, i + 2);
      if (uv) swap(uv, 2, i + 1, i + 2);
    }
  }
  return geo;
}

/**
 * A ring sector with thickness: floors, curved walls, tubes, steps. Angles in radians,
 * 0 = +Z, clockwise from above.
 */
export function arcSlab(rIn: number, rOut: number, a0: number, a1: number, y0: number, y1: number, segments?: number): THREE.BufferGeometry {
  const span = a1 - a0;
  const full = Math.abs(span - TAU) < 1e-6;
  const n = segments ?? Math.max(2, Math.ceil((Math.abs(span) / TAU) * 72));
  const pos: number[] = [];
  const nor: number[] = [];
  const quad = (p: number[][], nrm: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]!);
      nor.push(...nrm[i]!);
    }
  };
  const pt = (r: number, a: number, y: number) => [r * Math.sin(a), y, r * Math.cos(a)];
  for (let i = 0; i < n; i++) {
    const b0 = a0 + (span * i) / n;
    const b1 = a0 + (span * (i + 1)) / n;
    const up = [0, 1, 0];
    const down = [0, -1, 0];
    // top
    quad([pt(rIn, b0, y1), pt(rOut, b0, y1), pt(rOut, b1, y1), pt(rIn, b1, y1)], [up, up, up, up]);
    // bottom
    quad([pt(rIn, b1, y0), pt(rOut, b1, y0), pt(rOut, b0, y0), pt(rIn, b0, y0)], [down, down, down, down]);
    // outer
    const n0 = [Math.sin(b0), 0, Math.cos(b0)];
    const n1 = [Math.sin(b1), 0, Math.cos(b1)];
    quad([pt(rOut, b0, y0), pt(rOut, b1, y0), pt(rOut, b1, y1), pt(rOut, b0, y1)], [n0, n1, n1, n0]);
    // inner
    if (rIn > 1e-4) {
      const i0 = n0.map((v) => -v);
      const i1 = n1.map((v) => -v);
      quad([pt(rIn, b1, y0), pt(rIn, b0, y0), pt(rIn, b0, y1), pt(rIn, b1, y1)], [i1, i0, i0, i1]);
    }
  }
  if (!full) {
    const e0 = [-Math.cos(a0), 0, Math.sin(a0)];
    quad([pt(rIn, a0, y0), pt(rOut, a0, y0), pt(rOut, a0, y1), pt(rIn, a0, y1)], [e0, e0, e0, e0]);
    const e1 = [Math.cos(a1), 0, -Math.sin(a1)];
    quad([pt(rOut, a1, y0), pt(rIn, a1, y0), pt(rIn, a1, y1), pt(rOut, a1, y1)], [e1, e1, e1, e1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/**
 * A band of a sphere between two heights (relative to its centre), facing inward or outward.
 * `a0..a1` limits it to a sector.
 */
export function sphereZone(radius: number, y0: number, y1: number, inward: boolean, a0 = 0, a1 = TAU, wSeg = 96, hSeg = 12): THREE.BufferGeometry {
  const t0 = Math.acos(Math.max(-1, Math.min(1, y1 / radius)));
  const t1 = Math.acos(Math.max(-1, Math.min(1, y0 / radius)));
  const w = Math.max(3, Math.ceil((wSeg * (a1 - a0)) / TAU));
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const p = (a: number, t: number) => [radius * Math.sin(t) * Math.sin(a), radius * Math.cos(t), radius * Math.sin(t) * Math.cos(a)];
  for (let j = 0; j < hSeg; j++) {
    const ta = t0 + ((t1 - t0) * j) / hSeg;
    const tb = t0 + ((t1 - t0) * (j + 1)) / hSeg;
    for (let i = 0; i < w; i++) {
      const aa = a0 + ((a1 - a0) * i) / w;
      const ab = a0 + ((a1 - a0) * (i + 1)) / w;
      const quad = [p(aa, ta), p(aa, tb), p(ab, tb), p(ab, ta)];
      const uvs = [
        [aa, ta],
        [aa, tb],
        [ab, tb],
        [ab, ta],
      ];
      const order = inward ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const k of order) {
        const v = quad[k]!;
        pos.push(...v);
        const s = inward ? -1 / radius : 1 / radius;
        nor.push(v[0]! * s, v[1]! * s, v[2]! * s);
        // arc length around and along the meridian: panels keep their size at every height
        uv.push(uvs[k]![0]! * radius * Math.sin((ta + tb) / 2), -uvs[k]![1]! * radius);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** Scales a geometry's texture coordinates (for `sphereZone`, whose uv are in meters). */
export function scaleUv(geo: THREE.BufferGeometry, s: number): THREE.BufferGeometry {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const arr = uv.array as Float32Array;
  for (let i = 0; i < arr.length; i++) arr[i] = arr[i]! * s;
  return geo;
}

export interface Hole {
  kind: "circle" | "rect";
  x: number;
  z: number;
  /** Circle radius. */
  r?: number;
  /** Rectangle size along x and z. */
  sx?: number;
  sz?: number;
}

/** A round floor slab with holes cut out, its top at y. */
export function floorDisc(radius: number, y: number, thickness: number, holes: Hole[], segments = 96): THREE.BufferGeometry {
  // Shape coordinates are (x, -z): extruding along +Z and turning -90° about X puts the slab flat.
  const shape = new THREE.Shape();
  shape.absarc(0, 0, radius, 0, TAU, false);
  for (const h of holes) {
    const path = new THREE.Path();
    if (h.kind === "circle") path.absarc(h.x, -h.z, h.r!, 0, TAU, true);
    else {
      const hx = h.sx! / 2;
      const hz = h.sz! / 2;
      path.moveTo(h.x - hx, -h.z - hz);
      path.lineTo(h.x - hx, -h.z + hz);
      path.lineTo(h.x + hx, -h.z + hz);
      path.lineTo(h.x + hx, -h.z - hz);
      path.closePath();
    }
    shape.holes.push(path);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: segments });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y - thickness, 0);
  return g;
}

/** A flat outline in the (z, y) plane pushed out along x: side cheeks, wedges, fairings. */
export function profileX(points: [number, number][], x0: number, x1: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.abs(x1 - x0), bevelEnabled: false });
  // shape (u, v) = (z, y), extruded along +Z: turn so that u -> z, depth -> x
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, Math.min(x0, x1), 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  reverseWinding(g);
  return g;
}
