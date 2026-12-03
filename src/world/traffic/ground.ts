import * as THREE from "three";
import type { Fleet } from "./fleet";
import { pose } from "./fleet";
import { Path, Trail, wrap } from "./path";
import { type Stand, route, stand } from "./roads";

/** Something others must not run into: a circle on the ground. */
export interface Body {
  x: number;
  z: number;
  r: number;
  /** The agent it belongs to (null for the player). */
  owner: object | null;
  /** A vehicle standing still (walkers may come close to it, to load and unload). */
  parked?: boolean;
}

/** What a vehicle does next: drive to a stand and stay there until `until` says it may go. */
export interface Job {
  to: Stand;
  /** Seconds to stay at least. */
  dwell: number;
  /** Stays on after the dwell until this returns true. */
  until?: () => boolean;
}

export interface VehicleSpec {
  /** Fleet of the vehicle's own body; trailers have their own. */
  fleet: Fleet;
  /** From the path point to the front bumper and to the rear (m). */
  front: number;
  rear: number;
  halfWidth: number;
  maxSpeed: number;
  /** Trailers pulled behind (their fleet and length, eye to eye). */
  trailers?: { fleet: Fleet; length: number }[];
}

const ACCEL = 1.6;
const BRAKE = 3.2;
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _m = new THREE.Matrix4();

let nextId = 1;

/**
 * A ground vehicle on duty: it follows its roster from stand to stand along the roads, keeps
 * its distance from whatever is ahead (other vehicles, robots, the player) and slows for bends
 * and for its stop.
 */
export class Vehicle {
  readonly id = nextId++;
  readonly position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  path: Path | null = null;
  s = 0;
  at: Stand;
  job: Job | null = null;
  /** Seconds parked at the current stand. */
  parked = 0;
  hidden = false;
  /** Whom it waits for, if anyone (to break deadlocks: the lower id goes first). */
  blockedBy: object | null = null;
  private readonly trail: Trail;
  private readonly trailerPos: { eye: THREE.Vector3; yaw: number }[] = [];

  constructor(
    readonly spec: VehicleSpec,
    start: Stand,
    readonly roster: (v: Vehicle) => Job | null,
  ) {
    this.at = start;
    this.position.copy(start.pos);
    this.yaw = start.yaw;
    this.hidden = !!start.hidden;
    this.trail = new Trail(this.position, this.yaw, 30);
    for (const _t of spec.trailers ?? []) this.trailerPos.push({ eye: new THREE.Vector3(), yaw: this.yaw });
    this.placeTrailers();
  }

  /** Circles that stand for it on the ground. */
  bodies(out: Body[]): void {
    if (this.hidden) return;
    const parked = !this.path;
    const r = this.spec.halfWidth + 0.15;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    for (let d = -this.spec.rear + r; d <= this.spec.front - r + 0.01; d += r * 1.2) out.push({ x: this.position.x + fx * d, z: this.position.z + fz * d, r, owner: this, parked });
    out.push({ x: this.position.x + fx * (this.spec.front - r), z: this.position.z + fz * (this.spec.front - r), r, owner: this, parked });
    this.spec.trailers?.forEach((t, i) => {
      const tp = this.trailerPos[i]!;
      const tx = Math.sin(tp.yaw);
      const tz = Math.cos(tp.yaw);
      for (let d = 1.2; d < t.length; d += r * 1.2) out.push({ x: tp.eye.x - tx * d, z: tp.eye.z - tz * d, r, owner: this, parked });
    });
  }

  update(dt: number, bodies: readonly Body[]): void {
    if (!this.path) {
      this.parked += dt;
      const job = this.job;
      if (job && this.parked >= job.dwell && (!job.until || job.until())) this.job = null;
      if (!this.job && this.parked >= 1) {
        const next = this.roster(this);
        if (next) this.depart(next, bodies);
      }
      return;
    }
    // how fast it may go: bends, the stop at the end, and whatever is ahead
    const path = this.path;
    let want = Math.min(this.spec.maxSpeed, path.speedLimit(this.s + this.speed * 0.8));
    const left = path.length - this.s;
    want = Math.min(want, Math.sqrt(2 * BRAKE * 0.55 * Math.max(0, left - 0.2)) + 0.25);
    const gap = this.clearAhead(bodies);
    if (gap < Infinity) want = Math.min(want, Math.max(0, Math.sqrt(2 * BRAKE * 0.7 * Math.max(0, gap - 2.5))));
    if (this.speed < want) this.speed = Math.min(want, this.speed + ACCEL * dt);
    else this.speed = Math.max(want, this.speed - BRAKE * 1.6 * dt);
    this.s += this.speed * dt;
    if (this.s >= path.length - 0.05 && this.speed < 0.6) {
      this.s = path.length;
      path.at(this.s, this.position);
      this.arrive();
      return;
    }
    path.at(this.s, this.position);
    const yaw = path.heading(this.s, 1.2);
    this.yaw = wrap(this.yaw + wrap(yaw - this.yaw) * Math.min(1, dt * 8));
    // leaving the hall: shown once it reaches the door
    if (this.hidden && this.s > 4) this.hidden = false;
    this.trail.push(this.position);
    this.placeTrailers();
  }

  private depart(job: Job, bodies: readonly Body[]): void {
    // out of the hall only when the way out is free
    if (this.at.hidden) {
      const o = this.at.outPts[1] ?? this.at.outPts[0]!;
      for (const b of bodies) if (b.owner !== this && Math.hypot(b.x - o.x, b.z - o.z) < 14) return;
    }
    this.job = job;
    this.path = route(this.at, job.to);
    this.s = 0;
    this.parked = 0;
    if (this.at.hidden) {
      // it turns round inside the hall, out of sight
      this.position.copy(this.path.at(0));
      this.yaw = this.path.heading(0);
      this.trail.reset(this.position, this.yaw);
      this.placeTrailers();
    }
  }

  private arrive(): void {
    if (!this.job) return;
    this.at = this.job.to;
    this.path = null;
    this.speed = 0;
    this.parked = 0;
    this.hidden = !!this.at.hidden;
  }

  /** Distance to the nearest thing in its lane ahead, or Infinity. */
  private clearAhead(bodies: readonly Body[]): number {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const nose = this.spec.front;
    const look = 6 + (this.speed * this.speed) / (2 * BRAKE) + this.speed * 1.2;
    let best = Infinity;
    let who: object | null = null;
    // on a bend, look along the path rather than straight ahead
    const ahead = this.path ? this.path.at(this.s + nose + look * 0.6, _q) : null;
    for (const b of bodies) {
      if (b.owner === this) continue;
      const other = b.owner instanceof Vehicle ? b.owner : null;
      // the one that is already waiting for us goes second, unless we are the lower id
      if (other && other.blockedBy === this && this.id < other.id) continue;
      for (const probe of [0, 1]) {
        let dx: number;
        let dz: number;
        let ux = fx;
        let uz = fz;
        if (probe === 0) {
          dx = b.x - (this.position.x + fx * nose);
          dz = b.z - (this.position.z + fz * nose);
        } else {
          if (!ahead) continue;
          // second probe: the line from the nose to a point along the path ahead
          const nx = this.position.x + fx * nose;
          const nz = this.position.z + fz * nose;
          const len = Math.hypot(ahead.x - nx, ahead.z - nz);
          if (len < 1) continue;
          ux = (ahead.x - nx) / len;
          uz = (ahead.z - nz) / len;
          dx = b.x - nx;
          dz = b.z - nz;
        }
        const f = dx * ux + dz * uz;
        const l = Math.abs(dx * uz - dz * ux);
        if (f > -b.r && f < look && l < this.spec.halfWidth + b.r + 0.3) {
          const g = Math.max(0, f - b.r);
          if (g < best) {
            best = g;
            who = b.owner;
          }
        }
      }
    }
    this.blockedBy = best < 4 ? who : null;
    return best;
  }

  private placeTrailers(): void {
    const ts = this.spec.trailers;
    if (!ts) return;
    let back = 0;
    ts.forEach((t, i) => {
      const eye = this.trail.behind(this.position, back, _p);
      const tail = this.trail.behind(this.position, back + t.length * 0.8, _q);
      this.trailerPos[i]!.eye.copy(eye);
      this.trailerPos[i]!.yaw = Math.atan2(eye.x - tail.x, eye.z - tail.z);
      back += t.length;
    });
  }

  /** Where trailer i's eye is and which way it points. */
  trailer(i: number): { eye: THREE.Vector3; yaw: number } {
    return this.trailerPos[i]!;
  }

  draw(): void {
    if (this.hidden) return;
    this.spec.fleet.put(pose(_m, this.position.x, 0, this.position.z, this.yaw));
    this.spec.trailers?.forEach((t, i) => {
      const tp = this.trailerPos[i]!;
      t.fleet.put(pose(_m, tp.eye.x, 0, tp.eye.z, tp.yaw));
    });
  }
}

/** A roster that goes round a list of stands, staying the given seconds at each. */
export function round(stops: [string, number][]): (v: Vehicle) => Job {
  let i = 0;
  return () => {
    const [id, dwell] = stops[i++ % stops.length]!;
    return { to: stand(id), dwell };
  };
}
