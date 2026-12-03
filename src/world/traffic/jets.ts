import * as THREE from "three";
import { jetLeg, jetRampHinge } from "../vehicles";
import type { Fleet } from "./fleet";
import { pose } from "./fleet";
import { wrap } from "./path";

/** A Space-Jet's day on one pad, in seconds from the start of its cycle. */
export const JET_TIMES = {
  approach: 0,
  hover: 26,
  touch: 38,
  rampOpen: 41,
  rampClosed: 152,
  lift: 156,
  away: 170,
  gone: 198,
  period: 214,
};

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function bezier(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  return out
    .copy(p0)
    .multiplyScalar(u * u * u)
    .addScaledVector(p1, 3 * u * u * t)
    .addScaledVector(p2, 3 * u * t * t)
    .addScaledVector(p3, t * t * t);
}

export interface JetFleets {
  body: Fleet;
  gear: Fleet;
  ramp: Fleet;
}

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * A landing pad with a Space-Jet that comes in from far away, hovers, sets down on its legs,
 * opens its ramp for servicing, then lifts off, draws its legs in and leaves. The cycle runs
 * on the game's clock, so the pads stay in step with the vehicles and robots that serve them.
 */
export class JetPad {
  /** Where the jet is now (its hull's bottom centre), its heading and tilt. */
  readonly position = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** 0 = legs in, 1 = legs out; ramp 0 = shut, 1 = down. */
  gear = 0;
  ramp = 0;
  visible = false;
  /** Glow of the field emitters under the hull (0..1). */
  lift = 0;
  /** Seconds into the cycle. */
  t = 0;
  private readonly velocity = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private readonly from: THREE.Vector3[];
  private readonly to: THREE.Vector3[];
  readonly leg: number;

  constructor(
    readonly pad: THREE.Vector3,
    /** The heading the jet stands at (its ramp's direction). */
    readonly heading: number,
    readonly d: number,
    readonly phase: number,
    /** Directions (radians) it comes in from and leaves to. */
    inDir: number,
    outDir: number,
  ) {
    this.leg = jetLeg(d);
    const far = (dir: number, dist: number, y: number) => new THREE.Vector3(pad.x + Math.sin(dir) * dist, y, pad.z + Math.cos(dir) * dist);
    const hover = new THREE.Vector3(pad.x, this.leg + 42, pad.z);
    // in high over the city's towers, down steeply over the open port
    this.from = [far(inDir, 2600, 1700), far(inDir, 900, 900), far(inDir, 320, 340), hover];
    const up = new THREE.Vector3(pad.x, this.leg + 48, pad.z);
    this.to = [up, far(outDir, 110, 240), far(outDir, 800, 900), far(outDir, 2800, 2000)];
  }

  /** Whether the jet stands on the pad (legs down, may be serviced). */
  get landed(): boolean {
    return this.t >= JET_TIMES.touch && this.t < JET_TIMES.lift;
  }

  update(time: number, dt: number): void {
    const T = JET_TIMES;
    const t = (((time + this.phase) % T.period) + T.period) % T.period;
    this.t = t;
    const p = this.position;
    const ground = this.leg;
    this.visible = t < T.gone;
    let yaw = this.heading;
    if (t < T.hover) {
      // in from far away: fast at first, slowing to a hover over the pad
      const u = t / T.hover;
      const e = 1 - Math.pow(1 - u, 2.6);
      bezier(this.from[0]!, this.from[1]!, this.from[2]!, this.from[3]!, e, p);
      bezier(this.from[0]!, this.from[1]!, this.from[2]!, this.from[3]!, Math.min(1, e + 0.02), _a);
      const travel = Math.atan2(_a.x - p.x, _a.z - p.z);
      yaw = this.blendYaw(travel, this.heading, smooth(clamp01((u - 0.7) / 0.3)));
    } else if (t < T.touch) {
      // straight down onto the pad
      const u = smooth((t - T.hover) / (T.touch - T.hover));
      p.set(this.pad.x, ground + 42 * (1 - u), this.pad.z);
    } else if (t < T.lift) {
      p.set(this.pad.x, ground, this.pad.z);
    } else if (t < T.away) {
      const u = (t - T.lift) / (T.away - T.lift);
      p.set(this.pad.x, ground + 48 * u * u * (2 - u) * 0.5 + 48 * 0.5 * u * u, this.pad.z);
    } else {
      // and away: slow at first, then faster and higher until it fades in the haze
      const u = Math.min(1, (t - T.away) / (T.gone - T.away));
      const e = Math.pow(u, 1.9);
      bezier(this.to[0]!, this.to[1]!, this.to[2]!, this.to[3]!, e, p);
      bezier(this.to[0]!, this.to[1]!, this.to[2]!, this.to[3]!, Math.min(1, e + 0.02), _a);
      const travel = Math.atan2(_a.x - p.x, _a.z - p.z);
      yaw = this.blendYaw(this.heading, travel, smooth(clamp01(u / 0.25)));
    }
    // legs out on the way down, in after lift-off; the ramp opens once it stands
    this.gear = t < T.hover - 4 ? 0 : t < T.touch - 2 ? smooth(clamp01((t - (T.hover - 4)) / 8)) : t < T.lift + 5 ? 1 : 1 - smooth(clamp01((t - (T.lift + 5)) / 6));
    this.ramp = t < T.rampOpen ? smooth(clamp01((t - (T.rampOpen - 4)) / 4)) : t < T.rampClosed - 4 ? 1 : 1 - smooth(clamp01((t - (T.rampClosed - 4)) / 4));
    this.lift = this.landed ? Math.max(0, 1 - (t - T.touch) / 2.5, (t - (T.lift - 3)) / 3) : this.visible ? 1 : 0;
    this.lift = clamp01(this.lift);
    // tilt into its acceleration, as a disc does
    const v = _b.copy(p).sub(this.last).divideScalar(Math.max(dt, 1e-3));
    const acc = v.clone().sub(this.velocity).divideScalar(Math.max(dt, 1e-3));
    if (dt > 0 && this.last.lengthSq() > 0 && v.length() < 400) {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const along = acc.x * fx + acc.z * fz;
      const side = acc.x * fz - acc.z * fx;
      const k = 1 - Math.exp(-dt * 2);
      this.pitch += (THREE.MathUtils.clamp(along * 0.025, -0.14, 0.14) - this.pitch) * k;
      this.roll += (THREE.MathUtils.clamp(-side * 0.025, -0.14, 0.14) - this.roll) * k;
      this.velocity.copy(v);
    }
    if (this.landed) this.pitch = this.roll = 0;
    this.last.copy(p);
    this.yaw = yaw;
  }

  private blendYaw(a: number, b: number, u: number): number {
    return a + wrap(b - a) * u;
  }

  draw(f: JetFleets, glow: THREE.Mesh): void {
    glow.visible = this.visible && this.lift > 0.01;
    if (!this.visible) return;
    const p = this.position;
    pose(_m, p.x, p.y, p.z, this.yaw, this.pitch, this.roll);
    f.body.put(_m);
    if (this.gear > 0.02) {
      // legs: drawn up into their bays by squashing them toward the hull's bottom
      const s = 0.12 + 0.88 * this.gear;
      // (the legs are built in the landed frame, the hull's bottom at y = leg)
      f.gear.put(_n.copy(_m).multiply(_s.makeScale(1, s, 1)).multiply(_t.makeTranslation(0, -this.leg, 0)));
    }
    if (this.ramp > 0.02) {
      const h = jetRampHinge(this.d);
      const close = -h.slope * (1 - this.ramp);
      f.ramp.put(_n.copy(_m).multiply(_t.makeTranslation(0, h.y - this.leg, h.z)).multiply(_s.makeRotationX(close)));
    }
    glow.position.set(p.x, p.y - 0.15, p.z);
    glow.rotation.set(-Math.PI / 2 + this.pitch, 0, 0);
    (glow.material as THREE.MeshBasicMaterial).opacity = 0.55 * this.lift;
  }

  /** The point at the foot of the open ramp (world), and the way up it toward the lock. */
  rampFoot(): { foot: THREE.Vector3; top: THREE.Vector3 } {
    const h = jetRampHinge(this.d);
    const run = h.y / Math.tan(h.slope);
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const foot = new THREE.Vector3(this.pad.x + fx * (h.z + run + 0.8), 0, this.pad.z + fz * (h.z + run + 0.8));
    const top = new THREE.Vector3(this.pad.x + fx * (h.z + 0.3), h.y, this.pad.z + fz * (h.z + 0.3));
    return { foot, top };
  }
}
