import * as THREE from "three";
import type { InstanceSet } from "./instances";
import type { LightSpotLike } from "./lighting";

/**
 * Cells and portals for the big ship's interior.
 *
 * The interior is cut into cells (a hall, a hangar bay, a stretch of corridor, the shaft) joined
 * by portals (doorways, gates, open seams between parts of one hall). Each frame the view is
 * followed from the camera's cell through every portal it can see, narrowing the screen
 * rectangle at each step; only the cells reached are drawn. Cells are built when the player
 * comes near (or one comes into view) and unloaded again when the player has long gone, so the
 * whole ship never has to be in memory at once.
 */

export const OUTSIDE = "outside";

export interface PortalSpec {
  /** The cell on the other side. Portals work both ways; give each one once. */
  to: string;
  /** Four corners of the opening, in the frame of the cell system, going round. */
  corners: THREE.Vector3[];
}

export interface CellContent {
  group: THREE.Object3D;
  collision: THREE.BufferGeometry | null;
  lights: LightSpotLike[];
  sets: InstanceSet[];
  /** Called every frame while the cell is drawn. */
  tick?: (dt: number) => void;
}

export interface CellSpec {
  id: string;
  /** Where the cell is: the viewer is in the cell whose box holds them (the smallest box wins). */
  boxes: THREE.Box3[];
  /** A finer test of whether a point (in the frame) is in the cell, after the boxes. */
  contains?: (p: THREE.Vector3) => boolean;
  /** Cells with a higher priority win over smaller ones where they overlap. */
  priority?: number;
  portals: PortalSpec[];
  build(): CellContent;
}

interface Portal {
  from: Cell;
  to: Cell;
  /** Corners in world space. */
  corners: THREE.Vector3[];
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  /** Half extents of the opening along its two edges, and those edges' directions. */
  u: THREE.Vector3;
  v: THREE.Vector3;
  hu: number;
  hv: number;
}

interface Cell {
  spec: CellSpec;
  id: string;
  boxes: THREE.Box3[];
  volume: number;
  portals: Portal[];
  content: CellContent | null;
  group: THREE.Group;
  /** Time since it was last needed. */
  idle: number;
  /** Path distance from the player along portals (meters). */
  distance: number;
  buildMs: number;
}

type Rect = [number, number, number, number];

const _p = new THREE.Vector3();
const _local = new THREE.Vector3();
const _q = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _pv = new THREE.Matrix4();

export interface CellStats {
  cells: number;
  built: number;
  visible: number;
  buildsThisFrame: number;
  lastBuildMs: number;
}

export class CellSystem {
  readonly root = new THREE.Group();
  readonly visible = new Set<string>();
  private readonly cells = new Map<string, Cell>();
  private readonly sorted: Cell[];
  private readonly inverse: THREE.Matrix4;
  private readonly frustum = new THREE.Frustum();
  private queue: Cell[] = [];
  /** The cell the camera is in, and the player's. */
  cameraCell = OUTSIDE;
  playerCell = OUTSIDE;
  /** Off: every built cell is drawn (to measure what culling saves). */
  culling = true;
  readonly stats: CellStats = { cells: 0, built: 0, visible: 0, buildsThisFrame: 0, lastBuildMs: 0 };
  /** Range of the prefetch (meters along portals) and how far away a cell must be before it is unloaded. */
  prefetch = 260;
  unloadAt = 520;

  constructor(
    readonly frame: THREE.Matrix4,
    specs: CellSpec[],
    private readonly hooks: {
      added(id: string, content: CellContent): void;
      removed(id: string, content: CellContent): void;
    },
  ) {
    this.root.name = "cells";
    this.root.matrixAutoUpdate = false;
    this.root.matrix.copy(frame);
    this.inverse = frame.clone().invert();
    const outside: CellSpec = { id: OUTSIDE, boxes: [], portals: [], build: () => ({ group: new THREE.Group(), collision: null, lights: [], sets: [] }) };
    for (const spec of [outside, ...specs]) {
      const group = new THREE.Group();
      group.name = `cell:${spec.id}`;
      group.visible = false;
      if (spec.id !== OUTSIDE) this.root.add(group);
      const volume = spec.boxes.length ? Math.min(...spec.boxes.map((b) => b.getSize(_p).x * _p.y * _p.z)) : Infinity;
      this.cells.set(spec.id, { spec, id: spec.id, boxes: spec.boxes, volume, portals: [], content: null, group, idle: 0, distance: Infinity, buildMs: 0 });
    }
    for (const spec of specs) {
      for (const ps of spec.portals) {
        const a = this.cells.get(spec.id)!;
        const b = this.cells.get(ps.to);
        if (!b) throw new Error(`portal from ${spec.id} to unknown cell ${ps.to}`);
        const corners = ps.corners.map((c) => c.clone().applyMatrix4(frame));
        a.portals.push(this.portal(a, b, corners));
        b.portals.push(this.portal(b, a, corners));
      }
    }
    this.sorted = [...this.cells.values()].filter((c) => c.id !== OUTSIDE).sort((x, y) => (y.spec.priority ?? 0) - (x.spec.priority ?? 0) || x.volume - y.volume);
    this.stats.cells = this.sorted.length;
  }

  private portal(from: Cell, to: Cell, corners: THREE.Vector3[]): Portal {
    const centre = new THREE.Vector3();
    for (const c of corners) centre.add(c);
    centre.multiplyScalar(1 / corners.length);
    const e1 = corners[1]!.clone().sub(corners[0]!);
    const e2 = corners[3]!.clone().sub(corners[0]!);
    const normal = e1.clone().cross(e2).normalize();
    return { from, to, corners, centre, normal, u: e1.clone().normalize(), v: e2.clone().normalize(), hu: e1.length() / 2, hv: e2.length() / 2 };
  }

  /** The cell holding a world point, or OUTSIDE. */
  locate(world: THREE.Vector3): string {
    _local.copy(world).applyMatrix4(this.inverse);
    for (const c of this.sorted) {
      if (!c.boxes.some((b) => b.containsPoint(_local))) continue;
      if (c.spec.contains && !c.spec.contains(_local)) continue;
      return c.id;
    }
    return OUTSIDE;
  }

  isVisible(id: string): boolean {
    return this.visible.has(id);
  }

  /** Builds a cell now (if it is not built yet). */
  ensure(id: string): void {
    const c = this.cells.get(id);
    if (c) this.build(c);
  }

  /** Builds every cell (for measuring). */
  buildAll(): void {
    for (const c of this.sorted) this.build(c);
  }

  /** The ids of all cells (outside excluded). */
  get ids(): string[] {
    return this.sorted.map((c) => c.id);
  }

  private build(c: Cell): void {
    if (c.content || c.id === OUTSIDE) return;
    const t0 = performance.now();
    const content = c.spec.build();
    c.content = content;
    c.group.add(content.group);
    c.idle = 0;
    this.hooks.added(c.id, content);
    c.buildMs = performance.now() - t0;
    this.stats.lastBuildMs = c.buildMs;
    this.stats.buildsThisFrame++;
  }

  private unload(c: Cell): void {
    if (!c.content) return;
    const content = c.content;
    c.group.remove(content.group);
    content.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const s of content.sets) s.dispose();
    this.hooks.removed(c.id, content);
    c.content = null;
  }

  /** Path distances from a point in a cell to every cell, along portals. */
  private distances(start: Cell, from: THREE.Vector3): void {
    for (const c of this.cells.values()) c.distance = Infinity;
    start.distance = 0;
    const entry = new Map<Cell, THREE.Vector3>([[start, from]]);
    const open: Cell[] = [start];
    while (open.length) {
      open.sort((a, b) => a.distance - b.distance);
      const c = open.shift()!;
      const at = entry.get(c)!;
      for (const p of c.portals) {
        const d = c.distance + at.distanceTo(p.centre);
        if (d < p.to.distance) {
          p.to.distance = d;
          entry.set(p.to, p.centre);
          if (!open.includes(p.to)) open.push(p.to);
        }
      }
    }
  }

  /** The screen rectangle a portal covers, clipped to `rect`, or null. */
  private project(p: Portal, camera: THREE.Camera, rect: Rect): Rect | null {
    const cam = camera.position;
    // standing in the opening: it fills the view
    _p.copy(cam).sub(p.centre);
    if (Math.abs(_p.dot(p.normal)) < 0.8 && Math.abs(_p.dot(p.u)) < p.hu + 0.5 && Math.abs(_p.dot(p.v)) < p.hv + 0.5) return rect;
    const near = 0.05;
    const view = camera.matrixWorldInverse;
    const pts: THREE.Vector3[] = p.corners.map((c) => c.clone().applyMatrix4(view));
    // clip the polygon against the near plane (view space looks down -z)
    const clipped: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const ain = a.z < -near;
      const bin = b.z < -near;
      if (ain) clipped.push(a);
      if (ain !== bin) {
        const t = (-near - a.z) / (b.z - a.z);
        clipped.push(a.clone().lerp(b, t));
      }
    }
    if (clipped.length < 3) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const proj = (camera as THREE.PerspectiveCamera).projectionMatrix;
    for (const q of clipped) {
      _q.copy(q).applyMatrix4(proj);
      x0 = Math.min(x0, _q.x);
      y0 = Math.min(y0, _q.y);
      x1 = Math.max(x1, _q.x);
      y1 = Math.max(y1, _q.y);
    }
    const r: Rect = [Math.max(x0, rect[0]), Math.max(y0, rect[1]), Math.min(x1, rect[2]), Math.min(y1, rect[3])];
    if (r[0] >= r[2] || r[1] >= r[3]) return null;
    return r;
  }

  /**
   * Finds what is visible from the camera, builds and unloads cells, and shows only the
   * visible ones. Returns whether anything outside the ship can be seen.
   */
  update(camera: THREE.PerspectiveCamera, player: THREE.Vector3, dt: number, extraWanted: string[] = []): boolean {
    this.stats.buildsThisFrame = 0;
    camera.updateMatrixWorld();
    this.cameraCell = this.locate(camera.position);
    this.playerCell = this.locate(_p.copy(player).setY(player.y + 0.9));
    if (this.cameraCell === OUTSIDE && this.playerCell !== OUTSIDE) {
      // the camera has slipped into a wall: look from the player's cell
      this.cameraCell = this.playerCell;
    }

    // --- visibility: from the camera's cell through the portals it sees ---
    this.visible.clear();
    const start = this.cells.get(this.cameraCell)!;
    const seen = new Map<Cell, Rect[]>();
    const stack: { c: Cell; r: Rect; depth: number; via: Portal | null }[] = [{ c: start, r: [-1, -1, 1, 1], depth: 0, via: null }];
    while (stack.length) {
      const { c, r, depth, via } = stack.pop()!;
      this.visible.add(c.id);
      if (depth > 12) continue;
      for (const p of c.portals) {
        if (via && p.to === via.from) continue;
        const pr = this.project(p, camera, r);
        if (!pr) continue;
        const prev = seen.get(p.to) ?? [];
        if (prev.some((q) => q[0] <= pr[0] && q[1] <= pr[1] && q[2] >= pr[2] && q[3] >= pr[3])) continue;
        prev.push(pr);
        seen.set(p.to, prev);
        stack.push({ c: p.to, r: pr, depth: depth + 1, via: p });
      }
    }
    if (!this.culling) for (const c of this.sorted) if (c.content) this.visible.add(c.id);

    // --- streaming: build what is near or seen, unload what has long been far ---
    const pc = this.cells.get(this.playerCell)!;
    this.distances(pc, player);
    const wanted = new Set(extraWanted);
    for (const c of this.sorted) {
      const need = c.distance < 40 || c.id === this.playerCell || c.id === this.cameraCell;
      if (need) this.build(c);
      if (c.content) {
        if (this.visible.has(c.id) || c.distance < this.unloadAt) c.idle = 0;
        else c.idle += dt;
        if (c.idle > 12) this.unload(c);
      } else if (this.visible.has(c.id) || c.distance < this.prefetch || wanted.has(c.id)) {
        if (!this.queue.includes(c)) this.queue.push(c);
      }
    }
    // one cell per frame from the queue, nearest first
    this.queue = this.queue.filter((c) => !c.content);
    if (this.queue.length && this.stats.buildsThisFrame === 0) {
      this.queue.sort((a, b) => (this.visible.has(b.id) ? 1 : 0) - (this.visible.has(a.id) ? 1 : 0) || a.distance - b.distance);
      this.build(this.queue.shift()!);
    }

    // --- show the visible cells and cull their instances one by one ---
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(_pv, camera.coordinateSystem, camera.reversedDepth);
    let built = 0;
    let shown = 0;
    for (const c of this.sorted) {
      const on = !!c.content && this.visible.has(c.id);
      c.group.visible = on;
      if (c.content) built++;
      if (on) {
        shown++;
        for (const s of c.content!.sets) s.update(this.frustum, camera.position, (id) => this.visible.has(id));
        c.content!.tick?.(dt);
      }
    }
    this.stats.built = built;
    this.stats.visible = shown;
    void _inv;
    return this.visible.has(OUTSIDE);
  }
}
