import * as THREE from "three";

/**
 * A moving walkway (Gleitband, Rollkorridor): whoever stands on it is carried from `a` to `b`.
 * It starts and ends slowly and is fast in the middle, as the ones in the novels are.
 */
export interface Belt {
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Height of its surface. */
  y: number;
  halfWidth: number;
  /** Top speed (m/s) and the length over which it speeds up and slows down. */
  speed: number;
  ramp: number;
}

const _d = new THREE.Vector3();

/** Speed of a belt at a distance `s` along it. */
export function beltSpeed(belt: Belt, s: number): number {
  const len = Math.hypot(belt.b.x - belt.a.x, belt.b.z - belt.a.z);
  const edge = Math.min(s, len - s);
  const t = Math.max(0, Math.min(1, edge / belt.ramp));
  const ease = t * t * (3 - 2 * t);
  return 0.9 + (belt.speed - 0.9) * ease;
}

/** The velocity a belt gives a point standing on it (zero when on none). */
export function beltVelocity(belts: readonly Belt[], p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  for (const belt of belts) {
    if (Math.abs(p.y - belt.y) > 0.4) continue;
    _d.set(belt.b.x - belt.a.x, 0, belt.b.z - belt.a.z);
    const len = _d.length();
    _d.multiplyScalar(1 / len);
    const rx = p.x - belt.a.x;
    const rz = p.z - belt.a.z;
    const s = rx * _d.x + rz * _d.z;
    const side = Math.abs(rx * _d.z - rz * _d.x);
    if (s < 0 || s > len || side > belt.halfWidth) continue;
    return out.copy(_d).multiplyScalar(beltSpeed(belt, s));
  }
  return out;
}
