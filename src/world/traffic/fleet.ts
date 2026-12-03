import * as THREE from "three";

/**
 * Many copies of one moving thing (a car model, a crate, a robot's load) as instanced meshes:
 * one draw call per material, whatever the number of copies. Each frame the owner hands in the
 * matrices of the copies that are out (`begin`, `put`, `end`); the rest cost nothing.
 */
export class Fleet {
  readonly object = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private n = 0;
  /** Radius of the model about its origin, for culling. */
  readonly radius: number;

  constructor(
    name: string,
    proto: THREE.Object3D,
    readonly capacity: number,
    o: { castShadow?: boolean; receiveShadow?: boolean } = {},
  ) {
    this.object.name = name;
    proto.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(proto);
    this.radius = Math.max(box.min.length(), box.max.length());
    proto.traverse((node) => {
      const m = node as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = m.geometry.clone();
      geo.applyMatrix4(m.matrixWorld);
      const inst = new THREE.InstancedMesh(geo, m.material, capacity);
      inst.name = `${name}:${(m.material as THREE.Material).name || m.name}`;
      inst.count = 0;
      inst.castShadow = (o.castShadow ?? true) && m.castShadow !== false && !(m.material as THREE.Material).transparent;
      inst.receiveShadow = o.receiveShadow ?? true;
      inst.renderOrder = m.renderOrder;
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // the copies move: bounds are computed each frame from where they are
      inst.frustumCulled = true;
      this.meshes.push(inst);
      this.object.add(inst);
    });
  }

  begin(): void {
    this.n = 0;
  }

  put(m: THREE.Matrix4): void {
    if (this.n >= this.capacity) return;
    for (const mesh of this.meshes) mesh.setMatrixAt(this.n, m);
    this.n++;
  }

  end(): void {
    for (const mesh of this.meshes) {
      mesh.count = this.n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
      if (this.n) mesh.computeBoundingSphere();
      mesh.visible = this.n > 0;
    }
  }

  get count(): number {
    return this.n;
  }
}

/** Builds a fleet from a function that draws one copy into a fresh builder group. */
export function fleetOf(name: string, group: THREE.Object3D, capacity: number, o?: { castShadow?: boolean; receiveShadow?: boolean }): Fleet {
  return new Fleet(name, group, capacity, o);
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/** A matrix from a position, a heading about Y, and optional pitch and roll. */
export function pose(out: THREE.Matrix4, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, scale = 1): THREE.Matrix4 {
  _e.set(pitch, yaw, roll, "YXZ");
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.setScalar(scale);
  return out.compose(_p, _q, _s);
}
