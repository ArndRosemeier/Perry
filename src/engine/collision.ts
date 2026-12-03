import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

const _box = new THREE.Box3();
const _seg = new THREE.Line3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _ray = new THREE.Ray();
const _rayBox = new THREE.Box3();

interface Part {
  bvh: MeshBVH;
  geometry: THREE.BufferGeometry;
  box: THREE.Box3;
}

/**
 * The static world as triangle meshes in BVHs: capsule movement and ray casts against them.
 * The fixed part (the port, the Korvette) is given at construction; parts of the big ship are
 * added and removed by key as its cells are built and unloaded.
 */
export class CollisionWorld {
  readonly bvh: MeshBVH;
  readonly geometry: THREE.BufferGeometry;
  private readonly parts = new Map<string, Part>();
  private list: Part[] = [];

  constructor(geometry: THREE.BufferGeometry) {
    this.geometry = geometry;
    this.bvh = new MeshBVH(geometry);
    geometry.computeBoundingBox();
    this.parts.set("", { bvh: this.bvh, geometry, box: geometry.boundingBox!.clone() });
    this.list = [...this.parts.values()];
  }

  /** Adds (or replaces) a part of the world. */
  add(key: string, geometry: THREE.BufferGeometry): void {
    this.remove(key);
    if (geometry.getAttribute("position").count === 0) return;
    geometry.computeBoundingBox();
    this.parts.set(key, { bvh: new MeshBVH(geometry), geometry, box: geometry.boundingBox!.clone() });
    this.list = [...this.parts.values()];
  }

  remove(key: string): void {
    const p = this.parts.get(key);
    if (!p || key === "") return;
    p.geometry.dispose();
    this.parts.delete(key);
    this.list = [...this.parts.values()];
  }

  get partCount(): number {
    return this.list.length;
  }

  /**
   * Pushes an upright capsule (feet at `feet`, `height` tall, `radius` thick) out of
   * everything it overlaps. Moves `feet` and returns how far it was pushed.
   */
  resolveCapsule(feet: THREE.Vector3, radius: number, height: number, out: THREE.Vector3): THREE.Vector3 {
    _seg.start.set(feet.x, feet.y + radius, feet.z);
    _seg.end.set(feet.x, feet.y + height - radius, feet.z);
    const y0 = _seg.start.y;
    const x0 = feet.x;
    const z0 = feet.z;
    for (const part of this.list) {
      _box.makeEmpty();
      _box.expandByPoint(_seg.start);
      _box.expandByPoint(_seg.end);
      _box.min.addScalar(-radius);
      _box.max.addScalar(radius);
      if (!part.box.intersectsBox(_box)) continue;
      part.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(_box),
        intersectsTriangle: (tri) => {
          const dist = tri.closestPointToSegment(_seg, _triPoint, _capPoint);
          if (dist < radius) {
            const depth = radius - dist;
            const dir = _capPoint.sub(_triPoint);
            if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0);
            else dir.normalize();
            _seg.start.addScaledVector(dir, depth);
            _seg.end.addScaledVector(dir, depth);
          }
          return false;
        },
      });
    }
    out.set(_seg.start.x - x0, _seg.start.y - y0, _seg.start.z - z0);
    feet.add(out);
    return out;
  }

  private first(origin: THREE.Vector3, dir: THREE.Vector3, far: number): THREE.Intersection | null {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir);
    _rayBox.makeEmpty();
    _rayBox.expandByPoint(origin);
    _rayBox.expandByPoint(_triPoint.copy(origin).addScaledVector(dir, far));
    let best: THREE.Intersection | null = null;
    for (const part of this.list) {
      if (!part.box.intersectsBox(_rayBox)) continue;
      const hit = part.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, best ? best.distance : far);
      if (hit && (!best || hit.distance < best.distance)) best = hit;
    }
    return best;
  }

  /** Distance to the first surface along a ray, or null when nothing is within `far`. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): number | null {
    const hit = this.first(origin, dir, far);
    return hit ? hit.distance : null;
  }

  /** Height of the highest surface under a point within `reach` below it, or null. */
  groundBelow(p: THREE.Vector3, reach: number): number | null {
    const hit = this.first(p, new THREE.Vector3(0, -1, 0), reach);
    return hit ? hit.point.y : null;
  }
}
