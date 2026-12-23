import * as THREE from "three";
import { BODY, type BodyId } from "./bodies";
import { type ChunkData, type ChunkRequest, GRID, chunkIndex, cubeDir, heightMaps, type HeightMap } from "./terrain";
import TerrainWorker from "./terrain.worker?worker";

/** Terrain chunks are built by a few workers; what is most wanted this frame goes first. */
export class ChunkWorkers {
  private readonly workers: { w: Worker; busy: number }[] = [];
  private readonly waiting = new Map<number, Node>();
  private next = 1;
  wanted: Node[] = [];

  constructor(count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))) {
    for (let i = 0; i < count; i++) {
      const slot = { w: new TerrainWorker(), busy: 0 };
      slot.w.onmessage = (e: MessageEvent<ChunkData>) => {
        slot.busy--;
        const node = this.waiting.get(e.data.id);
        this.waiting.delete(e.data.id);
        node?.owner.receive(node, e.data);
      };
      this.workers.push(slot);
    }
  }

  setMaps(maps: Partial<Record<BodyId, HeightMap>>): void {
    Object.assign(heightMaps, maps);
    for (const s of this.workers) s.w.postMessage({ maps });
  }

  get pending(): number {
    return this.waiting.size;
  }

  /** Hands out the frame's wishes, coarse and near ones first. */
  dispatch(): void {
    if (!this.wanted.length) return;
    this.wanted.sort((a, b) => a.rank - b.rank);
    for (const node of this.wanted) {
      const slot = this.workers.find((s) => s.busy < 2);
      if (!slot) break;
      if (node.state !== 0) continue;
      node.state = 1;
      const id = this.next++;
      this.waiting.set(id, node);
      slot.busy++;
      const q: ChunkRequest = { id, body: node.owner.id, face: node.face, level: node.level, x: node.x, y: node.y };
      slot.w.postMessage({ chunk: q });
    }
    this.wanted.length = 0;
  }
}

export interface Node {
  owner: Surface;
  face: number;
  level: number;
  x: number;
  y: number;
  /** Direction of its middle, half its width as an angle, its width in metres. */
  dir: THREE.Vector3;
  half: number;
  size: number;
  kids: Node[] | null;
  /** 0 not asked for, 1 being built, 2 there. */
  state: 0 | 1 | 2;
  mesh: THREE.Mesh | null;
  centre: THREE.Vector3;
  used: number;
  rank: number;
}

let index: THREE.BufferAttribute | null = null;
const _d: [number, number, number] = [0, 0, 0];
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** The solid ground of one body: a cube of quadtrees that splits where the eye is near. */
export class Surface {
  readonly group = new THREE.Group();
  private readonly roots: Node[] = [];
  private readonly R: number;
  private readonly deepest: number;
  private frame = 0;
  private live = 0;
  private readonly meshes = new Set<Node>();

  constructor(
    readonly id: BodyId,
    private readonly material: THREE.ShaderMaterial,
    private readonly workers: ChunkWorkers,
    /** An ordinary depth buffer would cut far chunks off when culling by the frustum. */
    private readonly cull: boolean,
  ) {
    this.R = BODY[id].radius;
    this.deepest = Math.max(1, Math.ceil(Math.log2((this.R * Math.PI) / 2 / GRID / 1.1)));
    for (let f = 0; f < 6; f++) this.roots.push(this.node(f, 0, 0, 0));
    this.group.name = `surface:${id}`;
    this.group.matrixAutoUpdate = false;
    this.group.matrixWorldAutoUpdate = false;
  }

  private node(face: number, level: number, x: number, y: number): Node {
    const span = 2 / 2 ** level;
    cubeDir(face, -1 + (x + 0.5) * span, -1 + (y + 0.5) * span, _d);
    const size = (this.R * Math.PI) / 2 / 2 ** level;
    return { owner: this, face, level, x, y, dir: new THREE.Vector3(..._d), half: (size * 0.75) / this.R, size, kids: null, state: 0, mesh: null, centre: new THREE.Vector3(), used: 0, rank: 0 };
  }

  /** Whether the coarsest ground is there. */
  get ready(): boolean {
    return this.roots.every((r) => r.state === 2);
  }

  /** Whether everything wanted at this place is there (for tests and landings). */
  settled = false;

  receive(n: Node, c: ChunkData): void {
    index ??= new THREE.BufferAttribute(chunkIndex(), 1);
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute("position", new THREE.BufferAttribute(c.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(c.normal, 3));
    g.setAttribute("paint", new THREE.BufferAttribute(c.paint, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), c.radius);
    const mesh = new THREE.Mesh(g, this.material);
    n.centre.set(...c.centre);
    const centre = n.centre.clone();
    const near = new THREE.Vector3(centre.x % 4096, centre.y % 4096, centre.z % 4096);
    mesh.onBeforeRender = () => {
      const u = this.material.uniforms;
      u.uCentre!.value.copy(centre);
      u.uOffset!.value.copy(near);
      this.material.uniformsNeedUpdate = true;
    };
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = this.cull;
    mesh.renderOrder = this.group.renderOrder;
    mesh.visible = false;
    n.mesh = mesh;
    n.state = 2;
    this.group.add(mesh);
    this.meshes.add(n);
    this.live++;
  }

  /**
   * @param cam the eye, in the body's axes
   * @param world the body's axes to the scene
   * @param focal pixels per unit of angle
   */
  update(cam: THREE.Vector3, world: THREE.Matrix4, focal: number, order: number): void {
    this.frame++;
    this.group.renderOrder = order;
    const d = cam.length();
    const horizon = d > this.R ? Math.acos(this.R / d) + Math.acos(this.R / (this.R + Math.min(this.R * 0.2, 12_000))) : Math.PI;
    _v.copy(cam).divideScalar(d);
    const eye = _v.clone();
    for (const n of this.meshes) n.mesh!.visible = false;
    let settled = true;

    const visit = (n: Node): void => {
      n.used = this.frame;
      const angle = Math.acos(Math.min(1, Math.max(-1, n.dir.dot(eye))));
      if (angle - n.half * 1.1 > horizon) return;
      if (n.state !== 2) {
        n.rank = n.level * 10 + angle;
        if (n.state === 0) this.workers.wanted.push(n);
        settled = false;
        return;
      }
      // nearest the eye can be to any of it
      const alongside = Math.max(0, angle - n.half) * this.R;
      const dist = Math.max(Math.hypot(alongside, Math.max(0, d - n.centre.length() - n.mesh!.geometry.boundingSphere!.radius * 0.2)), 1.5);
      if (n.level < this.deepest && (n.size / GRID / dist) * focal > 5) {
        n.kids ??= [0, 1, 2, 3].map((k) => this.node(n.face, n.level + 1, n.x * 2 + (k & 1), n.y * 2 + (k >> 1)));
        let all = true;
        for (const k of n.kids) {
          if (k.state === 2) continue;
          const a = Math.acos(Math.min(1, Math.max(-1, k.dir.dot(eye))));
          if (a - k.half * 1.1 > horizon) continue;
          all = false;
          k.used = this.frame;
          k.rank = k.level * 0.5 + Math.max(0, a - k.half) * (this.R / k.size) * 2;
          if (k.state === 0) this.workers.wanted.push(k);
        }
        if (all) {
          for (const k of n.kids) visit(k);
          return;
        }
        settled = false;
      }
      const m = n.mesh!;
      m.visible = true;
      m.renderOrder = order;
      m.matrixWorld.copy(world).multiply(_m.makeTranslation(n.centre.x, n.centre.y, n.centre.z));
    };
    for (const r of this.roots) visit(r);
    this.settled = settled;
    if (this.live > 900 && this.frame % 60 === 0) this.prune();
  }

  /** Forgets ground nobody has looked at for a while. */
  private prune(): void {
    const old = this.frame - 600;
    const walk = (n: Node): void => {
      if (!n.kids) return;
      if (n.kids.every((k) => k.used < old && k.state !== 1 && !k.kids)) {
        for (const k of n.kids) this.drop(k);
        n.kids = null;
      } else for (const k of n.kids) walk(k);
    };
    for (const r of this.roots) for (let i = 0; i < 4; i++) walk(r);
  }

  private drop(n: Node): void {
    if (!n.mesh) return;
    this.group.remove(n.mesh);
    n.mesh.geometry.dispose();
    this.meshes.delete(n);
    n.mesh = null;
    n.state = 0;
    this.live--;
  }
}
