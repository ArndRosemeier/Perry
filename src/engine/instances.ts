import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** One level of detail: a built prototype (meshes in its own frame) and how far it is used. */
export interface DetailLevel {
  proto: THREE.Object3D;
  /** Used for instances nearer than this (meters); the last level's limit is where they vanish. */
  maxDistance: number;
}

interface LevelMeshes {
  meshes: THREE.InstancedMesh[];
  maxDistance: number;
  count: number;
}

const _m = new THREE.Matrix4();
const _sphere = new THREE.Sphere();

/**
 * Many copies of one prototype as instanced meshes, one draw call per material and level.
 * Every frame the copies are culled one by one against the view (and, when given, against
 * the cells that are visible) and each is drawn at the level of detail its distance asks for.
 * The visible copies are packed to the front of the instance buffers, so hidden ones cost
 * nothing on the GPU.
 */
export class InstanceSet {
  readonly object = new THREE.Group();
  private readonly levels: LevelMeshes[] = [];
  private readonly centres: THREE.Vector3[] = [];
  private readonly radii: number[] = [];
  private readonly chosen: Int16Array;
  private dirty = true;

  constructor(
    name: string,
    levels: DetailLevel[],
    readonly matrices: THREE.Matrix4[],
    /** For each copy, the cell it stands in (optional). */
    readonly cells?: string[],
    /** Where the set's parent stands in the world (for culling; the default is the origin). */
    world?: THREE.Matrix4,
  ) {
    this.object.name = name;
    this.object.userData.instanceSet = this;
    const n = matrices.length;
    this.chosen = new Int16Array(n).fill(-2);
    // the bounding sphere of the most detailed level stands for all levels
    const box = new THREE.Box3().setFromObject(levels[0]!.proto);
    const local = box.getBoundingSphere(new THREE.Sphere());
    for (const m of matrices) {
      _sphere.copy(local).applyMatrix4(m);
      if (world) _sphere.applyMatrix4(world);
      this.centres.push(_sphere.center.clone());
      this.radii.push(_sphere.radius);
    }
    for (const lv of levels) {
      const meshes: THREE.InstancedMesh[] = [];
      lv.proto.updateMatrixWorld(true);
      // gather the prototype's meshes by material, in the prototype's frame
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      lv.proto.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const g = mesh.geometry.clone();
        g.applyMatrix4(mesh.matrixWorld);
        for (const key of Object.keys(g.attributes)) if (key !== "position" && key !== "normal" && key !== "uv") g.deleteAttribute(key);
        const geo = g.index ? g.toNonIndexed() : g;
        if (!geo.getAttribute("normal")) geo.computeVertexNormals();
        if (!geo.getAttribute("uv")) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count * 2), 2));
        geo.morphAttributes = {};
        let list = byMat.get(mesh.material);
        if (!list) byMat.set(mesh.material, (list = []));
        list.push(geo);
      });
      for (const [mat, list] of byMat) {
        const geo = list.length === 1 ? list[0]! : mergeGeometries(list, false);
        if (!geo) continue;
        const inst = new THREE.InstancedMesh(geo, mat, n);
        inst.name = `${name}:${mat.name || "mat"}`;
        inst.frustumCulled = false;
        inst.castShadow = false;
        inst.receiveShadow = true;
        inst.count = 0;
        inst.renderOrder = (mat as THREE.Material).transparent ? 4 : 0;
        meshes.push(inst);
        this.object.add(inst);
      }
      this.levels.push({ meshes, maxDistance: lv.maxDistance, count: 0 });
    }
  }

  get size(): number {
    return this.matrices.length;
  }

  /** How many copies are drawn now, per level. */
  get drawn(): number[] {
    return this.levels.map((l) => l.count);
  }

  /**
   * Culls and sorts the copies for this view. `viewer` is the camera's position; `cellVisible`
   * says whether a cell can be seen at all.
   */
  update(frustum: THREE.Frustum, viewer: THREE.Vector3, cellVisible?: (id: string) => boolean): void {
    let changed = this.dirty;
    for (let i = 0; i < this.matrices.length; i++) {
      let pick = -1;
      if (!this.cells || !cellVisible || cellVisible(this.cells[i]!)) {
        _sphere.center.copy(this.centres[i]!);
        _sphere.radius = this.radii[i]!;
        if (frustum.intersectsSphere(_sphere)) {
          const d = Math.max(0, viewer.distanceTo(this.centres[i]!) - this.radii[i]! * 0.5);
          for (let l = 0; l < this.levels.length; l++) {
            if (d < this.levels[l]!.maxDistance) {
              pick = l;
              break;
            }
          }
        }
      }
      if (pick !== this.chosen[i]) {
        this.chosen[i] = pick;
        changed = true;
      }
    }
    if (!changed) return;
    this.dirty = false;
    for (const lv of this.levels) lv.count = 0;
    for (let i = 0; i < this.matrices.length; i++) {
      const l = this.chosen[i]!;
      if (l < 0) continue;
      const lv = this.levels[l]!;
      for (const mesh of lv.meshes) mesh.setMatrixAt(lv.count, this.matrices[i]!);
      lv.count++;
    }
    for (const lv of this.levels) {
      for (const mesh of lv.meshes) {
        mesh.count = lv.count;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const lv of this.levels) for (const mesh of lv.meshes) mesh.geometry.dispose();
  }
}

/** The collision mesh of a prototype, copied to every place it stands. */
export function instanceCollision(geo: THREE.BufferGeometry | null, matrices: THREE.Matrix4[]): THREE.BufferGeometry | null {
  if (!geo) return null;
  const list = matrices.map((m) => geo.clone().applyMatrix4(_m.copy(m)));
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return merged;
}
