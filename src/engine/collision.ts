import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

const _box = new THREE.Box3();
const _seg = new THREE.Line3();
const _triPoint = new THREE.Vector3();
const _capPoint = new THREE.Vector3();
const _ray = new THREE.Ray();

/** The static world as one triangle mesh in a BVH: capsule movement and ray casts against it. */
export class CollisionWorld {
  readonly bvh: MeshBVH;
  readonly geometry: THREE.BufferGeometry;

  constructor(geometry: THREE.BufferGeometry) {
    this.geometry = geometry;
    this.bvh = new MeshBVH(geometry);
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
    _box.makeEmpty();
    _box.expandByPoint(_seg.start);
    _box.expandByPoint(_seg.end);
    _box.min.addScalar(-radius);
    _box.max.addScalar(radius);
    this.bvh.shapecast({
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
    out.set(_seg.start.x - x0, _seg.start.y - y0, _seg.start.z - z0);
    feet.add(out);
    return out;
  }

  /** Distance to the first surface along a ray, or null when nothing is within `far`. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): number | null {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, far);
    return hit ? hit.distance : null;
  }

  /** Height of the highest surface under a point within `reach` below it, or null. */
  groundBelow(p: THREE.Vector3, reach: number): number | null {
    _ray.origin.copy(p);
    _ray.direction.set(0, -1, 0);
    const hit = this.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, reach);
    return hit ? hit.point.y : null;
  }
}
