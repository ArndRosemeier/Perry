import * as THREE from "three";
import { DEG, TAU } from "../../engine/builder";
import { GIANT } from "../giant/layout";
import { Rng } from "../../engine/rng";
import type { Fleet } from "./fleet";
import { pose } from "./fleet";
import type { Nozzle } from "./models";
import { wrap } from "./path";

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _s = new THREE.Matrix4();
const _t = new THREE.Matrix4();

/** Seconds of each stage of a big ship's trip from one field to the other. */
export const SHIP_TIMES = {
  /** Slow rise on its field emitters, legs drawn in. */
  rise: 36,
  /** Hovering while the impulse engines come up. */
  hold: 8,
  /** Climbing away, ever faster, until it is lost in the sky. */
  climb: 48,
  /** Out of sight (in orbit). */
  gone: 30,
  /** Down out of the sky, braking hard. */
  fall: 48,
  /** Hovering over the new field. */
  hover: 8,
  /** Settling onto its legs. */
  settle: 36,
};
const TRIP = Object.values(SHIP_TIMES).reduce((a, b) => a + b, 0);
/** Height at which it is lost to sight, and where it punches through the haze (m). */
const CEILING = 6000;
const VORTEX_AT = 1900;
/** How far it drifts sideways on the way up (m): away from the port, curving out. */
const DRIFT = 1400;
/** Acceleration (m/s²) at which the impulse nozzles burn at full. */
const FULL_BURN = 6;

/** What one moment of a ship's day looks like. */
interface Moment {
  pos: THREE.Vector3;
  visible: boolean;
  /** 0..1 how hard the field emitters under the pole work. */
  field: number;
  gear: number;
  /** The field it stands on, leaves or comes down to. */
  field0: THREE.Vector3;
}

/**
 * A big spherical ship of the fleet: it stands on its field on the edge of the port, rises
 * slowly on its field emitters with its legs drawn in, hovers while the impulse engines come up,
 * then climbs away, ever faster and curving out away from the port, until it is lost in the sky;
 * where it punches through the haze it leaves a slow vortex. Later it comes down out of the sky
 * onto the other field, braking hard, and settles there. Only the nozzles that push the way it
 * has to accelerate burn, each as hard as its share.
 */
export class SphereShip {
  readonly position = new THREE.Vector3();
  visible = true;
  /** 0 = legs in, 1 = out. */
  gear = 1;
  /** 0..1 how hard its engines (field and impulse) work, for its sound. */
  thrust = 0;
  /** 0..1 field emitters under the pole. */
  field = 0;
  /** Burn of each nozzle (0..1), in the order of `nozzles`. */
  readonly burn: number[];
  /** Its acceleration this moment (m/s²). */
  readonly accel = new THREE.Vector3();
  readonly yaw: number;
  /** Dust whirled up on the field under it (0..1), and where. */
  dust = 0;
  readonly dustAt = new THREE.Vector3();
  /** The vortex it left in the haze: age in seconds (Infinity if none), and where. */
  vortexAge = Infinity;
  readonly vortexAt = new THREE.Vector3();
  readonly period: number;
  private readonly fields: THREE.Vector3[];
  private readonly out: THREE.Vector3[];
  private readonly y1: number;
  private readonly _m: Moment = { pos: new THREE.Vector3(), visible: true, field: 0, gear: 1, field0: new THREE.Vector3() };
  private readonly _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private lastT = -1;

  constructor(
    readonly d: number,
    /** Height of its lower pole while it stands. */
    readonly clearance: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    readonly phase: number,
    readonly stand = 120,
    readonly nozzles: readonly Nozzle[] = [],
  ) {
    this.fields = [a.clone(), b.clone()];
    // away from the port: the way it drifts climbing out of a field and comes in to one
    this.out = this.fields.map((f) => new THREE.Vector3(f.x, 0, f.z).normalize());
    this.y1 = clearance + d * 0.55;
    this.period = 2 * (stand + TRIP);
    this.yaw = Math.atan2(b.x - a.x, b.z - a.z);
    this.burn = nozzles.map(() => 0);
  }

  /** Where it is at cycle time t (seconds), and what its emitters and legs do. */
  private at(t: number, m: Moment): Moment {
    const T = SHIP_TIMES;
    t = ((t % this.period) + this.period) % this.period;
    const half = this.stand + TRIP;
    const from = t < half ? 0 : 1;
    const f = this.fields[from]!;
    const g = this.fields[1 - from]!;
    let u = t - from * half;
    const y0 = this.clearance;
    const y1 = this.y1;
    m.visible = true;
    m.field = 1;
    m.gear = 0;
    const put = (p: THREE.Vector3, y: number) => m.pos.set(p.x, y, p.z);
    if (u < this.stand) {
      m.field0.copy(f);
      put(f, y0);
      m.field = 0;
      m.gear = 1;
      return m;
    }
    u -= this.stand;
    if (u < T.rise + T.hold) {
      m.field0.copy(f);
      const y = y0 + (y1 - y0) * smooth(clamp01(u / T.rise));
      put(f, y);
      m.gear = clamp01(1 - (y - y0) / 25);
      return m;
    }
    u -= T.rise + T.hold;
    if (u < T.climb) {
      m.field0.copy(f);
      const k = u / T.climb;
      const o = this.out[from]!;
      const side = DRIFT * k * k * k;
      m.pos.set(f.x + o.x * side, y1 + (CEILING - y1) * k * k, f.z + o.z * side);
      return m;
    }
    u -= T.climb;
    if (u < T.gone) {
      m.field0.copy(g);
      m.visible = false;
      m.field = 0;
      put(g, CEILING);
      return m;
    }
    u -= T.gone;
    if (u < T.fall) {
      m.field0.copy(g);
      const k = 1 - u / T.fall;
      const o = this.out[1 - from]!;
      const side = DRIFT * k * k * k;
      m.pos.set(g.x + o.x * side, y1 + (CEILING - y1) * k * k, g.z + o.z * side);
      return m;
    }
    u -= T.fall;
    m.field0.copy(g);
    const k = clamp01((u - T.hover) / T.settle);
    const y = y1 - (y1 - y0) * smooth(k);
    put(g, y);
    m.gear = clamp01(1 - (y - y0) / 25);
    return m;
  }

  update(time: number): void {
    const t = time + this.phase;
    const dt = this.lastT < 0 ? 0 : Math.min(1, Math.max(0, t - this.lastT));
    this.lastT = t;
    const m = this.at(t, this._m);
    this.position.copy(m.pos);
    this.visible = m.visible;
    this.gear = m.gear;
    this.field = m.field;
    // acceleration from the path itself (second difference)
    const h = 0.25;
    const [a, b, c] = this._p;
    a!.copy(this.at(t - h, this._m).pos);
    b!.copy(this.at(t, this._m).pos);
    c!.copy(this.at(t + h, this._m).pos);
    const same = this.at(t - h, this._m).visible && this.at(t + h, this._m).visible;
    this.at(t, this._m);
    if (same) this.accel.copy(a!).add(c!).addScaledVector(b!, -2).divideScalar(h * h);
    else this.accel.set(0, 0, 0);
    // the slow rise and settle are the field emitters' work; the nozzles only burn for more
    const climbing = this.position.y > this.y1 + 1;
    const need = climbing ? this.accel.length() : 0;
    const level = clamp01(need / FULL_BURN);
    const dir = _a.copy(this.accel).normalize();
    // the ship's frame is turned by yaw; nozzle directions are in that frame
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    let sum = 0;
    this.nozzles.forEach((nz, i) => {
      const wx = nz.dir.x * cy + nz.dir.z * sy;
      const wz = -nz.dir.x * sy + nz.dir.z * cy;
      // a nozzle pushes the ship against its jet: it helps as much as that points along the need
      const share = -(wx * dir.x + nz.dir.y * dir.y + wz * dir.z);
      const want = level * clamp01((share - 0.25) / 0.6) ** 1.4;
      const k = dt > 0 ? 1 - Math.exp(-dt * 3) : 1;
      this.burn[i] = this.burn[i]! + (want - this.burn[i]!) * k;
      sum += this.burn[i]!;
    });
    const engines = this.nozzles.length ? sum / (this.nozzles.length * 0.5) : 0;
    this.thrust = this.visible ? clamp01(Math.max(this.field * 0.45, engines)) : 0;
    // dust on the field while it hangs low over it
    const low = this.position.y - this.clearance;
    this.dust = this.visible && this.field > 0 ? clamp01(1.15 - low / (this.d * 0.6)) * this.field : 0;
    this.dustAt.copy(m.field0);
    // the vortex: from the moment it passed through VORTEX_AT on the way up or down
    this.vortexAge = Infinity;
    const T = SHIP_TIMES;
    const half = this.stand + TRIP;
    const tc = ((t % this.period) + this.period) % this.period;
    const local = tc % half;
    const kv = Math.sqrt((VORTEX_AT - this.y1) / (CEILING - this.y1));
    const up = this.stand + T.rise + T.hold + T.climb * kv;
    const down = this.stand + T.rise + T.hold + T.climb + T.gone + T.fall * (1 - kv);
    for (const when of [up, down]) {
      const age = local - when;
      if (age >= 0 && age < this.vortexAge) {
        this.vortexAge = age;
        this.vortexAt.copy(this.at(tc - age, this._m).pos);
      }
    }
    // also last trip's descent seen early in this one
    const prev = local + half - down;
    if (prev >= 0 && prev < this.vortexAge) {
      this.vortexAge = prev;
      this.vortexAt.copy(this.at(tc - prev, this._m).pos);
    }
  }

  /** Draws it from models built `size` metres across. */
  draw(hull: Fleet, legs: Fleet, size: number): void {
    if (!this.visible) return;
    const s = this.d / size;
    const p = this.position;
    hull.put(pose(_m, p.x, p.y, p.z, this.yaw, 0, 0, s));
    if (this.gear > 0.02) {
      // the legs telescope: squashed toward where they leave the hull
      const ya = size * 0.1;
      _m.multiply(_t.makeTranslation(0, ya, 0)).multiply(_s.makeScale(1, 0.15 + 0.85 * this.gear, 1)).multiply(_t.makeTranslation(0, -ya, 0));
      legs.put(_m);
    }
  }
}

/**
 * Gleiter on Terrania's air lanes: two rings round the port at different heights, flown opposite
 * ways and pulled in where they pass the TERRANIA, and two loops over the open apron east and
 * west. All keep clear of the towers, the big ships' fields and the Space-Jets' tracks
 * (tests/airspace.test.ts). They bank into the bends.
 */
export class AirLanes {
  /** Where each Gleiter is this frame (for its sound). */
  readonly positions: THREE.Vector3[] = [];
  readonly lanes: { curve: THREE.CatmullRomCurve3; length: number; speed: number; cars: { s: number; paint: number }[] }[] = [];

  constructor(seed: number) {
    const rng = new Rng(seed);
    const loop = (centre: [number, number], radius: (a: number) => [number, number], h: number, wave: number, dir: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (dir * i * TAU) / 32;
        const [rx, rz] = radius(a);
        pts.push(new THREE.Vector3(centre[0] + Math.sin(a) * rx, h + wave * Math.sin(a * 2 + seed), centre[1] + Math.cos(a) * rz));
      }
      return new THREE.CatmullRomCurve3(pts, true, "centripetal");
    };
    // the rings round the port pull in where they pass the TERRANIA
    const giant = Math.atan2(GIANT.x, GIANT.z);
    const ring = (r: number, dip: number) => (a: number): [number, number] => {
      const off = wrap(a - giant) / (40 * DEG);
      const k = r - dip * Math.exp(-off * off * 2);
      return [k, k];
    };
    const specs: [THREE.CatmullRomCurve3, number][] = [
      // round the port both ways, one above the other
      [loop([0, 0], ring(330, 45), 98, 4, 1), 10],
      [loop([0, 0], ring(285, 30), 130, 4, -1), 9],
      // over the open apron east and west of the port
      [loop([420, -30], () => [110, 160], 58, 3, 1), 4],
      [loop([-420, 140], () => [120, 110], 60, 3, -1), 4],
    ];
    for (const [curve, n] of specs) {
      const length = curve.getLength();
      const cars = [];
      for (let i = 0; i < n; i++) cars.push({ s: (i + rng.range(-0.25, 0.25)) / n, paint: rng.int(0, 2) });
      this.lanes.push({ curve, length, speed: rng.range(30, 42), cars });
    }
  }

  get count(): number {
    return this.lanes.reduce((n, l) => n + l.cars.length, 0);
  }

  update(time: number, fleets: Fleet[]): void {
    let k = 0;
    for (const lane of this.lanes) {
      for (const car of lane.cars) {
        const u = (((car.s + (time * lane.speed) / lane.length) % 1) + 1) % 1;
        const p = lane.curve.getPointAt(u, this.positions[k++] ?? (this.positions[k - 1] = new THREE.Vector3()));
        const t0 = lane.curve.getTangentAt(u);
        const t1 = lane.curve.getTangentAt((u + 0.004) % 1);
        const yaw = Math.atan2(t0.x, t0.z);
        const turn = wrap(Math.atan2(t1.x, t1.z) - yaw);
        const roll = THREE.MathUtils.clamp(-turn * 14, -0.5, 0.5);
        const pitch = THREE.MathUtils.clamp(-t0.y * 1.5, -0.2, 0.2);
        fleets[car.paint]!.put(pose(_m, p.x, p.y, p.z, yaw, pitch, roll));
      }
    }
  }
}
