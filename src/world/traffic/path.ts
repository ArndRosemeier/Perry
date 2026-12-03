import * as THREE from "three";

/**
 * A route on the apron: a polyline whose corners are rounded into arcs, sampled every half
 * metre with its arc length, heading and the speed its curves allow. Units: meters, Y up;
 * headings are radians about Y, 0 along +Z (as `polar` in the builder).
 */
export class Path {
  readonly points: THREE.Vector3[] = [];
  /** Arc length at each point. */
  readonly s: number[] = [];
  /** Highest speed the curve allows at each point (m/s). */
  readonly limit: number[] = [];
  readonly length: number;

  /**
   * @param corners the polyline's corners
   * @param radius radius of the arc that rounds each corner (shrunk where the legs are short)
   * @param lateral sideways acceleration a vehicle accepts in a curve (m/s²)
   */
  constructor(corners: THREE.Vector3[], radius = 8, lateral = 1.6) {
    const pts = dedupe(corners);
    const out: THREE.Vector3[] = [pts[0]!.clone()];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1]!;
      const p = pts[i]!;
      const c = pts[i + 1]!;
      const d0 = p.clone().sub(a);
      const d1 = c.clone().sub(p);
      const l0 = d0.length();
      const l1 = d1.length();
      d0.normalize();
      d1.normalize();
      const turn = Math.acos(THREE.MathUtils.clamp(d0.dot(d1), -1, 1));
      if (turn < 0.01) {
        out.push(p.clone());
        continue;
      }
      // the arc's tangent points lie `t` before and after the corner
      const want = radius * Math.tan(turn / 2);
      const t = Math.min(want, l0 * (i === 1 ? 0.95 : 0.5), l1 * (i === pts.length - 2 ? 0.95 : 0.5));
      const p0 = p.clone().addScaledVector(d0, -t);
      const p1 = p.clone().addScaledVector(d1, t);
      // a quadratic curve through the corner is close to the arc and keeps the height smooth too
      const n = Math.max(2, Math.ceil((turn * t) / 0.6));
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const q = p0
          .clone()
          .multiplyScalar((1 - u) * (1 - u))
          .addScaledVector(p, 2 * u * (1 - u))
          .addScaledVector(p1, u * u);
        out.push(q);
      }
    }
    out.push(pts[pts.length - 1]!.clone());
    // resample evenly
    const lens = [0];
    for (let i = 1; i < out.length; i++) lens.push(lens[i - 1]! + out[i]!.distanceTo(out[i - 1]!));
    const total = lens[lens.length - 1]!;
    const step = 0.5;
    const count = Math.max(2, Math.ceil(total / step) + 1);
    let j = 0;
    for (let k = 0; k < count; k++) {
      const s = (total * k) / (count - 1);
      while (j < out.length - 2 && lens[j + 1]! < s) j++;
      const seg = lens[j + 1]! - lens[j]!;
      const u = seg > 1e-6 ? (s - lens[j]!) / seg : 0;
      this.points.push(out[j]!.clone().lerp(out[j + 1]!, u));
      this.s.push(s);
    }
    this.length = total;
    // the speed each bend allows: from the heading's change over a few metres
    const n = this.points.length;
    for (let i = 0; i < n; i++) {
      const a = this.headingAtIndex(Math.max(0, i - 4));
      const b = this.headingAtIndex(Math.min(n - 1, i + 4));
      const ds = this.s[Math.min(n - 1, i + 4)]! - this.s[Math.max(0, i - 4)]!;
      const k = ds > 0 ? Math.abs(wrap(b - a)) / ds : 0;
      this.limit.push(k > 1e-4 ? Math.sqrt(lateral / k) : 99);
    }
    // a vehicle must already be slow when it reaches a bend
    for (let i = n - 2; i >= 0; i--) {
      const ds = this.s[i + 1]! - this.s[i]!;
      this.limit[i] = Math.min(this.limit[i]!, Math.sqrt(this.limit[i + 1]! ** 2 + 2 * 1.5 * ds));
    }
  }

  private headingAtIndex(i: number): number {
    const p = this.points;
    const a = p[Math.max(0, i - 1)]!;
    const b = p[Math.min(p.length - 1, i + 1)]!;
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  private index(s: number): number {
    const arr = this.s;
    if (s <= 0) return 0;
    if (s >= this.length) return arr.length - 2;
    let lo = 0;
    let hi = arr.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid]! <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** The point at arc length s (clamped, or carried on straight past the ends). */
  at(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.points;
    if (s < 0) {
      const d = p[1]!.clone().sub(p[0]!).normalize();
      return out.copy(p[0]!).addScaledVector(d, s);
    }
    if (s > this.length) {
      const d = p[p.length - 1]!.clone().sub(p[p.length - 2]!).normalize();
      return out.copy(p[p.length - 1]!).addScaledVector(d, s - this.length);
    }
    const i = this.index(s);
    const seg = this.s[i + 1]! - this.s[i]!;
    return out.copy(p[i]!).lerp(p[i + 1]!, seg > 0 ? (s - this.s[i]!) / seg : 0);
  }

  /** Heading (radians about Y, 0 along +Z) at arc length s, averaged over `span` metres. */
  heading(s: number, span = 1.5): number {
    const a = this.at(Math.min(s, this.length) - span, _a);
    const b = this.at(Math.max(s, 0) + span, _b);
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  /** The speed the bends allow at s. */
  speedLimit(s: number): number {
    return this.limit[this.index(s)] ?? 99;
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

function dedupe(pts: THREE.Vector3[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const p of pts) if (!out.length || out[out.length - 1]!.distanceTo(p) > 0.05) out.push(p);
  if (out.length === 1) out.push(out[0]!.clone().add(new THREE.Vector3(0, 0, 0.1)));
  return out;
}

export function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** A trail of recent positions, so trailers follow exactly where their tug went. */
export class Trail {
  private readonly pts: THREE.Vector3[] = [];
  constructor(
    start: THREE.Vector3,
    heading: number,
    private readonly keep = 40,
  ) {
    // start as a straight line behind
    for (let d = keep; d >= 0; d -= 1) this.pts.push(new THREE.Vector3(start.x - Math.sin(heading) * d, start.y, start.z - Math.cos(heading) * d));
  }

  /** Starts over as a straight line behind `start`. */
  reset(start: THREE.Vector3, heading: number): void {
    this.pts.length = 0;
    for (let d = this.keep; d >= 0; d -= 1) this.pts.push(new THREE.Vector3(start.x - Math.sin(heading) * d, start.y, start.z - Math.cos(heading) * d));
  }

  push(p: THREE.Vector3): void {
    const last = this.pts[this.pts.length - 1]!;
    if (last.distanceToSquared(p) < 0.04) {
      return;
    }
    this.pts.push(p.clone());
    // drop what lies more than `keep` metres back
    let len = 0;
    for (let i = this.pts.length - 1; i > 0; i--) {
      len += this.pts[i]!.distanceTo(this.pts[i - 1]!);
      if (len > this.keep + 2) {
        this.pts.splice(0, i - 1);
        break;
      }
    }
  }

  /** The point `back` metres behind `head` along the trail. */
  behind(head: THREE.Vector3, back: number, out: THREE.Vector3): THREE.Vector3 {
    let prev = head;
    let left = back;
    for (let i = this.pts.length - 1; i >= 0; i--) {
      const p = this.pts[i]!;
      const d = prev.distanceTo(p);
      if (d >= left && d > 1e-6) return out.copy(prev).lerp(p, left / d);
      left -= d;
      prev = p;
    }
    // beyond the trail: straight on from its last piece
    const a = this.pts[0]!;
    const b = this.pts[1] ?? head;
    const dir = a.clone().sub(b).normalize();
    return out.copy(a).addScaledVector(dir, left);
  }
}
