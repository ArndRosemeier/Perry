import * as THREE from "three";
import { type Body, BODIES, BODY, type BodyId, C, PORT, mu, orientation, position, ruler, spin, velocity } from "./bodies";
import { type Ground, ground, heightAt } from "./terrain";

/**
 * How the Space-Jet flies. Its place and speed are kept relative to the body whose pull rules
 * there: in that body's own turning axes close to the ground (`local`), in the system's axes
 * farther out. Everything is in metres, seconds and double precision; nothing here draws.
 *
 * The jet's axes: +Z ahead, +Y up; its origin lies where its landing pads touch the ground.
 */

export interface Controls {
  /** -1..1 */
  pitch: number;
  yaw: number;
  roll: number;
  lift: number;
  /** Change of thrust per second, -1..1. */
  thrust: number;
}

export type AutoStage = "start" | "climb" | "align" | "cruise" | "charge" | "linear" | "approach" | "descend";
export interface Auto {
  kind: "goto" | "land";
  target: BodyId;
  stage: AutoStage;
  /** Seconds in this stage. */
  time: number;
  /** Landing site in the body's axes (unit vector) and heading there. */
  site?: THREE.Vector3;
  heading?: THREE.Vector3;
  /** Where the ship touches the ground there (distance from the body's centre). */
  floor?: number;
}

export interface Linear {
  from: THREE.Vector3;
  to: THREE.Vector3;
  duration: number;
  time: number;
  target: BodyId;
}

export type FlightEvent = "touchdown" | "liftoff" | "linear" | "arrived" | "bump" | "refused";

/** Something solid at the port, in the port's axes. */
export interface Obstacle {
  x: number;
  y: number;
  z: number;
  r: number;
  /** A column up to this height; without it a ball. */
  top?: number;
}

/** A Space-Jet's field engines: 600 km/s², and half the speed of light within the system. */
export const MAX_ACCEL = 6e5;
export const MAX_SPEED = 0.5 * C;
/** Beyond this distance the autopilot goes into linear flight (m). */
export const LINEAR_FROM = 2e9;
const HULL = 15;
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** How close to a body the autopilot brings the ship (m from its centre). */
export function standoff(b: Body): number {
  if (b.kind === "star") return b.radius * 9;
  if (b.kind === "belt") return 9000;
  return b.radius * (b.id === "saturn" ? 5.2 : b.kind === "gas" ? 3.8 : 3.4) + 1500;
}

const clamp = THREE.MathUtils.clamp;
const g0: Ground = { h: 0, a: 0, b: 0, c: 0, d: 0 };

export class Flight {
  /** Seconds since the game's epoch. */
  t = 0;
  ref: BodyId = "terra";
  local = true;
  readonly p = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  phase: "landed" | "flight" | "linear" = "landed";
  throttle = 0;
  /** Engines off: only gravity acts. */
  free = false;
  warp = 1;
  /** Landing legs, 0 in .. 1 out. */
  gear = 1;
  /** Height over the ground under the pads; over the cloud tops for gas giants. */
  alt = 0;
  /** Whether water lies below. */
  wet = false;
  limit = 0;
  /** Acceleration felt last step (m/s²), for sound and the tilt of the hull. */
  readonly push = new THREE.Vector3();
  auto: Auto | null = null;
  linear: Linear | null = null;
  target: BodyId | null = "luna";
  readonly events: FlightEvent[] = [];
  obstacles: Obstacle[] = [];
  /** Asteroids round the belt's marker, in its axes. */
  rocks: { at: THREE.Vector3; r: number }[] = [];
  private readonly rate = new THREE.Vector3();

  constructor(readonly pad: { x: number; z: number; yaw: number }) {
    this.park();
  }

  /** Puts the ship on its pad in Terrania. */
  park(): void {
    this.ref = "terra";
    this.local = true;
    this.phase = "landed";
    this.throttle = 0;
    this.free = false;
    this.auto = this.linear = null;
    this.gear = 1;
    this.v.set(0, 0, 0);
    this.p.set(this.pad.x, 0, this.pad.z).applyQuaternion(PORT.q).add(PORT.origin);
    this.q.setFromAxisAngle(Y, this.pad.yaw).premultiply(PORT.q);
    this.alt = 0;
  }

  get body(): Body {
    return BODY[this.ref];
  }

  /** Place and attitude in the system. */
  systemPosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.linear) {
      const l = this.linear;
      const u = clamp(l.time / l.duration, 0, 1);
      return out.lerpVectors(l.from, l.to, u * u * (3 - 2 * u));
    }
    out.copy(this.p);
    if (this.local) out.applyQuaternion(orientation(this.ref, this.t));
    return out.add(position(this.ref, this.t));
  }
  systemAttitude(out = new THREE.Quaternion()): THREE.Quaternion {
    return this.local ? orientation(this.ref, this.t, out).multiply(this.q) : out.copy(this.q);
  }
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(Z).applyQuaternion(this.q);
  }
  up(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.p).normalize();
  }
  /** The place in the port's axes, when over Terra. */
  portPosition(out = new THREE.Vector3()): THREE.Vector3 | null {
    if (this.ref !== "terra" || !this.local) return null;
    return out.copy(this.p).sub(PORT.origin).applyQuaternion(PORT.q.clone().invert());
  }
  /** Way and distance to a body's centre, in the axes `p` is kept in. */
  toward(id: BodyId, out = new THREE.Vector3()): THREE.Vector3 {
    position(id, this.t, out).sub(position(this.ref, this.t));
    if (this.local) out.applyQuaternion(orientation(this.ref, this.t).invert());
    return out.sub(this.p);
  }
  distanceTo(id: BodyId): number {
    return Math.max(0, this.toward(id).length() - BODY[id].radius);
  }

  // --- changing axes ------------------------------------------------------------------------------

  private rebase(ref: BodyId, local: boolean): void {
    if (ref === this.ref && local === this.local) return;
    const sp = this.systemPosition();
    const sq = this.systemAttitude();
    const sv = this.v.clone();
    if (this.local) sv.add(new THREE.Vector3(0, spin(this.body), 0).cross(this.p)).applyQuaternion(orientation(this.ref, this.t));
    if (ref !== this.ref) sv.add(velocity(this.ref, this.t)).sub(velocity(ref, this.t));
    this.ref = ref;
    this.local = local;
    this.p.copy(sp).sub(position(ref, this.t));
    this.q.copy(sq);
    this.v.copy(sv);
    if (local) {
      const inv = orientation(ref, this.t).invert();
      this.p.applyQuaternion(inv);
      this.q.premultiply(inv);
      this.v.applyQuaternion(inv).sub(new THREE.Vector3(0, spin(BODY[ref]), 0).cross(this.p));
    }
    this.q.normalize();
  }

  private settleAxes(): void {
    const ref = ruler(this.systemPosition(), this.t);
    const b = BODY[ref];
    const d = ref === this.ref ? this.p.length() : 0;
    const edge = b.radius * 1.03 + 60_000;
    let local = this.local && ref === this.ref;
    if (b.kind !== "rock") local = false;
    else if (d) local = local ? d < edge * 1.02 : d < edge;
    this.rebase(ref, local);
  }

  // --- the ground -----------------------------------------------------------------------------------

  /** Distance from the centre to the ground (or water) under a direction, in the body's axes. */
  floorAt(dir: THREE.Vector3, finest = 3): number {
    const b = this.body;
    if (b.kind === "gas") return b.radius * 1.004;
    if (b.kind === "star") return b.radius * 1.4;
    if (b.kind === "belt") return 0;
    const l = dir.length();
    if (this.ref === "terra") {
      const u = PORT.up;
      const c = (dir.x * u.x + dir.y * u.y + dir.z * u.z) / l;
      // the port's own ground is a plane
      if (c > 0.9999998) {
        this.wet = false;
        return PORT.origin.length() / c;
      }
    }
    ground(this.ref, dir.x / l, dir.y / l, dir.z / l, finest, g0);
    this.wet = g0.d > 0.5;
    return b.radius + g0.h;
  }

  /** How steep the ground is (rise per run) over the width of the landing legs. */
  slopeAt(dir: THREE.Vector3): number {
    const u = dir.clone().normalize();
    const a = new THREE.Vector3().crossVectors(u, Math.abs(u.y) < 0.9 ? Y : Z).normalize();
    const b = new THREE.Vector3().crossVectors(u, a);
    const R = this.body.radius;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 6; i++) {
      const w = (i * Math.PI) / 3;
      const s = u.clone().addScaledVector(a, (Math.cos(w) * 10) / R).addScaledVector(b, (Math.sin(w) * 10) / R);
      const h = heightAt(this.ref, s);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return (hi - lo) / 20;
  }

  // --- orders ----------------------------------------------------------------------------------------

  /** Fly to a body: up, round, and there; by linear flight when it is far. */
  goTo(target: BodyId): boolean {
    if (this.phase === "linear") return false;
    if (target === this.ref && this.p.length() < standoff(BODY[target]) * 1.05 && this.phase !== "landed") {
      this.events.push("refused");
      return false;
    }
    this.target = target;
    this.auto = { kind: "goto", target, stage: this.phase === "landed" ? "start" : "climb", time: 0 };
    this.free = false;
    this.warp = Math.min(this.warp, 10);
    return true;
  }

  /** Land on the body whose pull rules here: at the port on Terra, elsewhere on level ground below. */
  land(): boolean {
    if (this.phase !== "flight" || !this.body.land) {
      this.events.push("refused");
      return false;
    }
    this.free = false;
    this.warp = Math.min(this.warp, 10);
    let dir = this.p.clone();
    if (!this.local) dir.applyQuaternion(orientation(this.ref, this.t).invert());
    dir.normalize();
    const auto: Auto = { kind: "land", target: this.ref, stage: "approach", time: 0 };
    if (this.ref === "terra") {
      dir = new THREE.Vector3(this.pad.x, 0, this.pad.z).applyQuaternion(PORT.q).add(PORT.origin);
      auto.floor = dir.length();
      dir.normalize();
      auto.heading = new THREE.Vector3(Math.sin(this.pad.yaw), 0, Math.cos(this.pad.yaw)).applyQuaternion(PORT.q);
    } else {
      // in daylight if there is any on the way down
      const sun = position(this.ref, this.t).negate().normalize().applyQuaternion(orientation(this.ref, this.t).invert());
      if (dir.dot(sun) < 0.5) dir.addScaledVector(sun, 0.75 - dir.dot(sun)).normalize();
      dir = this.levelGround(dir);
      auto.floor = this.floorAt(dir);
    }
    auto.site = dir;
    this.auto = auto;
    return true;
  }

  /** The most level dry spot in the neighbourhood of a direction. */
  private levelGround(dir: THREE.Vector3): THREE.Vector3 {
    const R = this.body.radius;
    const a = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? Y : Z).normalize();
    const b = new THREE.Vector3().crossVectors(dir, a);
    let best = dir;
    let bestScore = Infinity;
    for (let i = 0; i < 90; i++) {
      const w = i * 2.39996;
      const reach = Math.sqrt(i / 90) * Math.min(R * 0.25, i < 50 ? 6000 : 60_000);
      const s = dir.clone().addScaledVector(a, (Math.cos(w) * reach) / R).addScaledVector(b, (Math.sin(w) * reach) / R).normalize();
      this.floorAt(s);
      const score = (this.wet ? 10 : 0) + this.slopeAt(s) + reach * 2e-7;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
      if (bestScore < 0.012) break;
    }
    return best;
  }

  cancel(): void {
    if (this.phase === "linear") return;
    this.auto = null;
    this.throttle = 0;
  }

  /** Next faster or slower passage of time that is allowed right now. */
  changeWarp(step: 1 | -1): void {
    const steps = [1, 10, 100, 1000, 10_000, 100_000];
    const i = steps.indexOf(this.warp);
    this.warp = steps[clamp((i < 0 ? 0 : i) + step, 0, steps.length - 1)]!;
    this.capWarp();
  }
  private capWarp(): void {
    const max = this.phase === "landed" ? 100_000 : this.phase === "linear" ? 1 : this.free ? (this.alt > 2000 ? 10_000 : 1) : this.throttle === 0 && !this.auto && this.v.length() < 50 && this.alt > 20_000 ? 10_000 : 10;
    this.warp = Math.min(this.warp, max);
  }

  // --- time passes -------------------------------------------------------------------------------------

  update(dt: number, c: Controls): void {
    this.capWarp();
    if (this.phase === "linear") {
      this.t += dt;
      this.stepLinear(dt);
      return;
    }
    const span = dt * this.warp;
    if (this.phase === "landed") {
      this.t += span;
      this.push.set(0, 0, 0);
      if (c.lift > 0.1 || (this.auto && this.auto.kind === "goto")) this.liftOff();
      else {
        this.gear = Math.min(1, this.gear + dt / 3);
        return;
      }
    }
    const steps = clamp(Math.ceil(span / (this.free ? Math.max(0.05, this.warp / 60 / 40) : 0.06)), 1, 90);
    const h = span / steps;
    for (let i = 0; i < steps && this.phase === "flight"; i++) this.step(h, c, dt / steps);
    if (this.phase === "flight") this.settleAxes();
    const down = this.local && this.alt < 260 && this.v.dot(this.up()) < 4 && this.phase === "flight";
    this.gear = clamp(this.gear + ((down || this.phase === "landed" ? 1 : -1) * dt) / 3.2, 0, 1);
  }

  private liftOff(): void {
    this.phase = "flight";
    this.v.copy(this.up()).multiplyScalar(1.5);
    this.throttle = 0;
    this.warp = 1;
    this.events.push("liftoff");
  }

  /** The way to the nearest surface decides how fast the ship may go. */
  private speedLimit(): number {
    let d = Infinity;
    const here = this.p;
    for (const b of BODIES) {
      const far = b.id === this.ref ? this.alt : this.toward(b.id, _w).length() - b.radius;
      d = Math.min(d, Math.max(far, 0));
    }
    void here;
    let v = Math.min(95 + d * 0.42, 95 + 0.85 * Math.sqrt(2 * accelAt(d) * d), MAX_SPEED);
    const air = this.body.air;
    if (air && this.alt < air.top) v = Math.min(v, 95 + this.alt * 0.2);
    return v;
  }

  private step(dt: number, c: Controls, real: number): void {
    const b = this.body;
    const up = this.up(new THREE.Vector3());
    const r = this.p.length();
    const low = r < b.radius * 1.05 + 90_000;
    if (low) {
      const dir = this.local ? this.p : _w.copy(this.p).applyQuaternion(orientation(this.ref, this.t).invert());
      this.alt = r - this.floorAt(dir, this.alt > 20_000 ? 200 : 3);
    } else {
      this.alt = r - b.radius;
      this.wet = false;
    }
    this.limit = this.speedLimit();
    const amax = accelAt(this.alt);
    const before = this.v.clone();

    if (this.auto) this.steer(dt, up);
    else {
      this.turn(c, up, real);
      this.throttle = clamp(this.throttle + c.thrust * real * 0.7, 0, 1);
      if (this.free && (c.thrust > 0.1 || Math.abs(c.lift) > 0.1)) this.free = false;
      if (this.free) this.fall(dt, r);
      else {
        const want = this.forward().multiplyScalar(this.throttle * this.throttle * this.limit);
        if (c.lift) want.addScaledVector(up, c.lift * clamp(this.alt * 0.4, 6, this.limit * 0.6));
        // coming down, the field holds the ship back before the ground does
        const sink = -want.dot(up);
        const most = Math.max(1.4, this.alt * 0.42);
        if (low && sink > most) want.addScaledVector(up, sink - most);
        this.chase(want, amax, dt, 1.7);
      }
    }
    this.p.addScaledVector(this.v, dt);
    this.t += dt;
    this.push.copy(this.v).sub(before).divideScalar(Math.max(dt, 1e-6));
    this.touch(up);
  }

  private chase(want: THREE.Vector3, amax: number, dt: number, quick: number): void {
    const d = want.sub(this.v);
    const l = d.length();
    if (l < 1e-9) return;
    this.v.addScaledVector(d, Math.min(1 - Math.exp(-dt * quick), (amax * dt) / l));
  }

  /** Free fall round the body, exact in its turning axes too. */
  private fall(dt: number, r: number): void {
    const m = mu(this.body);
    const a = new THREE.Vector3();
    const at = (p: THREE.Vector3, v: THREE.Vector3) => {
      a.copy(p).multiplyScalar(-m / Math.pow(p.length(), 3));
      if (this.local) {
        const w = _x.set(0, spin(this.body), 0);
        a.addScaledVector(new THREE.Vector3().crossVectors(w, v), -2);
        a.sub(new THREE.Vector3().crossVectors(w, new THREE.Vector3().crossVectors(w, p)));
      }
      return a;
    };
    void r;
    // half a kick, the drift is done by the caller, the other half with the new place
    this.v.addScaledVector(at(this.p, this.v), dt / 2);
    const next = this.p.clone().addScaledVector(this.v, dt);
    this.v.addScaledVector(at(next, this.v), dt / 2);
    // the caller moves by v*dt; correct for the second half kick
    this.p.copy(next).addScaledVector(this.v, -dt);
  }

  private turn(c: Controls, up: THREE.Vector3, dt: number): void {
    const k = 1 - Math.exp(-dt * 5);
    this.rate.x += (c.pitch * 1.1 - this.rate.x) * k;
    this.rate.y += (c.yaw * 1.1 - this.rate.y) * k;
    this.rate.z += (c.roll * 1.4 - this.rate.z) * k;
    const near = this.local && this.alt < 30_000;
    if (near) {
      // near the ground: yaw about the vertical, and the horizon stays level
      this.q.premultiply(_q.setFromAxisAngle(up, this.rate.y * dt));
      const f = this.forward();
      const climb = Math.asin(clamp(f.dot(up), -1, 1));
      const pitch = clamp(this.rate.x * dt, climb - 1.45, climb + 1.45);
      this.q.multiply(_q.setFromAxisAngle(_x.set(1, 0, 0), pitch));
      if (!c.roll) this.level(up, dt * 2.2);
      else this.q.multiply(_q.setFromAxisAngle(Z, this.rate.z * dt));
    } else {
      _e.set(this.rate.x * dt, this.rate.y * dt, this.rate.z * dt, "YXZ");
      this.q.multiply(_q.setFromEuler(_e));
    }
    this.q.normalize();
  }

  /** Rolls the ship upright. */
  private level(up: THREE.Vector3, amount: number): void {
    const f = this.forward();
    const right = new THREE.Vector3().crossVectors(up, f);
    if (right.lengthSq() < 1e-3) return;
    right.normalize();
    const u = new THREE.Vector3().crossVectors(f, right);
    const mine = Y.clone().applyQuaternion(this.q);
    const a = Math.atan2(new THREE.Vector3().crossVectors(mine, u).dot(f), mine.dot(u));
    this.q.premultiply(_q.setFromAxisAngle(f, a * (1 - Math.exp(-amount))));
  }

  /** Turns the nose toward a direction, at most `rate` radians per second; returns the angle left. */
  private face(dir: THREE.Vector3, up: THREE.Vector3, rate: number, dt: number): number {
    const f = dir.clone().normalize();
    let right = new THREE.Vector3().crossVectors(up, f);
    if (right.lengthSq() < 1e-4) right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.q);
    right.addScaledVector(f, -right.dot(f)).normalize();
    const u = new THREE.Vector3().crossVectors(f, right);
    const want = _q.setFromRotationMatrix(_m.makeBasis(right, u, f));
    const a = this.q.angleTo(want);
    if (a > 1e-6) this.q.slerp(want, Math.min(1, Math.min(a, Math.max(0.02, a * 1.6)) * rate * dt * (1 / a) + 1e-3 * dt));
    return this.forward().angleTo(f);
  }

  // --- the autopilot -------------------------------------------------------------------------------------

  private stage(s: AutoStage): void {
    this.auto!.stage = s;
    this.auto!.time = 0;
  }

  private steer(dt: number, up: THREE.Vector3): void {
    const a = this.auto!;
    a.time += dt;
    if (a.kind === "land") {
      this.steerLanding(a, up, dt);
      return;
    }
    const amax = accelAt(this.alt);
    const to = this.toward(a.target, new THREE.Vector3());
    const dist = to.length();
    const dir = to.clone().divideScalar(dist);
    const R = this.body.radius;
    const f = this.forward();
    const flat = f.clone().addScaledVector(up, -f.dot(up));
    if (flat.lengthSq() < 1e-6) flat.set(1, 0, 0);
    switch (a.stage) {
      case "start":
        // straight up from the pad, clear of everything around
        this.throttle = 0.2;
        this.face(flat, up, 0.8, dt);
        this.chase(up.clone().multiplyScalar(Math.min(this.limit * 0.8, 5 + a.time * a.time * 1.5)), 60, dt, 1.2);
        if (this.alt > 1900) this.stage("climb");
        return;
      case "climb": {
        const clear = this.body.kind === "belt" || this.ref === "sol" ? 0 : Math.max(R * 0.35, (this.body.air?.top ?? 0) * 1.5);
        if (this.alt > clear || a.target === this.ref) {
          this.stage("align");
          return;
        }
        const s = clamp(this.alt / clear, 0, 1);
        const out = up.clone().multiplyScalar(1.1 - 0.4 * s).addScaledVector(flat.normalize(), 0.75 * (1 - s) * (this.alt > 1900 ? 1 : 0)).addScaledVector(dir, s * 0.5).normalize();
        this.throttle = 1;
        this.face(out, Y.clone().applyQuaternion(this.q), 0.9, dt);
        this.chase(out.multiplyScalar(this.limit), amax, dt, 1.4);
        return;
      }
      case "align": {
        // round the body if it stands in the way
        const way = this.clearWay(dir, dist, up);
        const left = this.face(way, Y.clone().applyQuaternion(this.q), 1, dt);
        this.throttle = way === dir ? 0 : 0.7;
        this.chase(way === dir ? _y.set(0, 0, 0) : way.clone().multiplyScalar(this.limit * 0.7), amax, dt, 1.5);
        if (way === dir && left < 0.02 && (a.time > 1 || dist < LINEAR_FROM)) {
          if (dist - standoff(BODY[a.target]) < 1000 && dist < LINEAR_FROM) this.finish();
          else this.stage(dist > LINEAR_FROM ? "charge" : "cruise");
        }
        return;
      }
      case "cruise": {
        const rest = dist - standoff(BODY[a.target]);
        const way = this.clearWay(dir, dist, up);
        this.face(way, Y.clone().applyQuaternion(this.q), 1, dt);
        this.throttle = 1;
        const top = Math.min(MAX_SPEED, 0.85 * Math.sqrt(2 * MAX_ACCEL * Math.max(rest, 0)), Math.max(0, rest) * 0.55 + 2);
        // the target runs on its own course: fly in its company
        const own = velocity(a.target, this.t).sub(velocity(this.ref, this.t));
        if (this.local) own.applyQuaternion(orientation(this.ref, this.t).invert());
        this.chase(way.clone().multiplyScalar(top).add(own), MAX_ACCEL, dt, 2.4);
        if (rest < Math.max(400, BODY[a.target].radius * 0.004)) this.finish();
        return;
      }
      case "charge":
        this.throttle = 1;
        this.face(dir, Y.clone().applyQuaternion(this.q), 1.4, dt);
        this.chase(dir.clone().multiplyScalar(0.12 * C), MAX_ACCEL, dt, 1);
        if (a.time > 3.2) this.enterLinear(a.target);
        return;
      default:
        return;
    }
  }

  /** `dir` itself when nothing stands in the way, else a way round the ruling body. */
  private clearWay(dir: THREE.Vector3, dist: number, up: THREE.Vector3): THREE.Vector3 {
    if (this.auto!.target === this.ref) return dir;
    const along = -this.p.dot(dir);
    if (along < 0 || along > dist) return dir;
    const miss = this.p.clone().addScaledVector(dir, along);
    const R = this.body.radius * 1.25;
    if (miss.length() > R) return dir;
    const side = miss.lengthSq() > 1 ? miss.normalize() : new THREE.Vector3().crossVectors(up, Y).normalize();
    return side.addScaledVector(up, 0.35).addScaledVector(dir, 0.25).normalize();
  }

  private finish(): void {
    this.auto = null;
    this.throttle = 0;
    this.warp = 1;
    this.events.push("arrived");
  }

  private enterLinear(target: BodyId): void {
    const b = BODY[target];
    const from = this.systemPosition();
    const dist = from.distanceTo(position(target, this.t));
    const duration = clamp(8 + 4 * Math.log10(dist / 1e9), 8, 17);
    const there = position(target, this.t + duration);
    // come out on the day side, a little to one side of the sun
    const sun = target === "sol" ? from.clone().normalize() : there.clone().negate().normalize();
    sun.applyAxisAngle(Y, 0.75);
    sun.y += 0.22;
    const to = there.clone().addScaledVector(sun.normalize(), standoff(b) * 1.25);
    this.linear = { from, to, duration, time: 0, target };
    this.phase = "linear";
    this.warp = 1;
    this.auto!.stage = "linear";
    this.auto!.time = 0;
    // from here on in the system's axes, looking along the way
    const sq = this.systemAttitude();
    this.local = false;
    this.q.copy(sq);
    this.events.push("linear");
  }

  private stepLinear(dt: number): void {
    const l = this.linear!;
    l.time += dt;
    if (this.auto) this.auto.time += dt;
    this.face(l.to.clone().sub(l.from), Y.clone().applyQuaternion(this.q), 1.5, dt);
    if (l.time < l.duration) return;
    const at = l.to.clone();
    this.linear = null;
    this.ref = l.target;
    this.local = false;
    this.p.copy(at).sub(position(l.target, this.t));
    // back in normal space, still with some way on
    this.v.copy(this.p).normalize().multiplyScalar(-Math.min(this.p.length() * 0.05, 2e6));
    this.throttle = 0;
    this.q.setFromRotationMatrix(_m.lookAt(this.p.clone().negate(), _w.set(0, 0, 0), Y)); // +Z toward the body
    this.phase = "flight";
    this.auto = null;
    this.alt = this.p.length() - this.body.radius;
    this.events.push("arrived");
  }

  private steerLanding(a: Auto, up: THREE.Vector3, dt: number): void {
    // the site turns with the body: work in the body's axes if we are not in them yet
    const site = a.site!.clone();
    if (!this.local) site.applyQuaternion(orientation(this.ref, this.t));
    const cos = clamp(up.dot(site), -1, 1);
    const floor = a.floor!;
    const arc = Math.acos(cos) * floor;
    // finer than acos can tell when nearly there
    const miss = this.p.clone().addScaledVector(site, -this.p.dot(site));
    const off = arc < 5000 ? miss.length() : arc;
    const h = this.p.dot(site) - floor;
    const amax = Math.max(accelAt(this.alt), 45);
    const want = new THREE.Vector3();
    if (a.stage === "approach") {
      const tangent = site.clone().addScaledVector(up, -cos);
      if (tangent.lengthSq() < 1e-18) tangent.copy(miss).negate();
      tangent.normalize();
      const ceiling = this.body.radius * 0.6;
      const wantAlt = clamp(arc * 0.5, 1700, ceiling);
      const across = Math.min(this.limit * 1.1, off * 0.42 + 1);
      want.copy(tangent).multiplyScalar(across);
      const tall = this.p.length() - floor;
      want.addScaledVector(up, clamp((wantAlt - tall) * 0.4, -Math.max(20, this.alt * 0.42), this.limit));
      this.throttle = clamp(across / Math.max(this.limit, 1), 0.05, 1);
      this.chase(want, amax, dt, 1.8);
      if (off > 300) this.face(tangent.addScaledVector(up, -0.12), up, 0.8, dt);
      if (off < 40 && this.v.length() < Math.max(80, this.alt * 0.5)) this.stage("descend");
      return;
    }
    // straight down, the pads out, onto the mark
    want.copy(site).multiplyScalar(-clamp(h * 0.3, 1.1, Math.max(4, this.limit * 0.6)));
    want.addScaledVector(miss, -0.7);
    this.throttle = 0.05;
    this.chase(want, amax, dt, 2.2);
    const f = a.heading ? a.heading.clone() : this.forward();
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() > 1e-6) this.face(f, up, 0.9, dt);
  }

  // --- contact -------------------------------------------------------------------------------------------

  private touch(up: THREE.Vector3): void {
    if (this.ref === "zeut") {
      for (const r of this.rocks) {
        const q = orientation("zeut", this.t);
        const d = this.p.clone().sub(r.at.clone().applyQuaternion(q));
        const l = d.length();
        if (l < r.r + HULL * 1.4) this.bounce(d.divideScalar(l), r.r + HULL * 1.4 - l);
      }
      return;
    }
    if (this.local && this.ref === "terra" && this.alt < 3000) this.hitPort(up);
    if (this.body.kind !== "rock") {
      const floor = this.floorAt(this.p);
      if (this.p.length() < floor) this.bounce(up.clone(), floor - this.p.length());
      return;
    }
    if (this.p.length() > this.body.radius * 1.05 + 90_000) return;
    const dir = this.local ? this.p : _w.copy(this.p).applyQuaternion(orientation(this.ref, this.t).invert());
    const floor = this.floorAt(dir);
    this.alt = this.p.length() - floor;
    const hover = this.wet ? 4 : 0;
    if (this.alt > hover + 0.03) return;
    const down = -this.v.dot(up);
    const level = this.v.clone().addScaledVector(up, down).length();
    const onMark = this.auto?.kind === "land" && this.auto.stage === "descend";
    if (this.local && !this.wet && down > -0.5 && down < 40 && (onMark || (level < 12 && !this.auto && this.slopeAt(this.p) < 0.2))) {
      this.settle(onMark ? this.auto! : null);
      return;
    }
    // too fast, too steep or over water: the screen field carries the ship
    if (down > 30) this.events.push("bump");
    this.p.addScaledVector(up, hover + 0.03 - this.alt);
    if (down > 0) this.v.addScaledVector(up, down);
    this.v.multiplyScalar(0.985);
    this.alt = hover + 0.03;
  }

  private settle(auto: Auto | null): void {
    if (auto?.site) this.p.copy(auto.site).multiplyScalar(auto.floor!);
    else this.p.setLength(this.floorAt(this.p));
    const up = this.up();
    const f = auto?.heading?.clone() ?? this.forward();
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() < 1e-6) f.set(1, 0, 0).addScaledVector(up, -up.x);
    f.normalize();
    this.q.setFromRotationMatrix(_m.makeBasis(new THREE.Vector3().crossVectors(up, f), up, f));
    this.v.set(0, 0, 0);
    this.rate.set(0, 0, 0);
    this.throttle = 0;
    this.auto = null;
    this.free = false;
    this.alt = 0;
    this.gear = 1;
    this.phase = "landed";
    this.events.push("touchdown");
  }

  private bounce(n: THREE.Vector3, depth: number): void {
    this.p.addScaledVector(n, depth);
    const into = this.v.dot(n);
    if (into < 0) {
      if (into < -20) this.events.push("bump");
      this.v.addScaledVector(n, -into * 1.25);
    }
  }

  /** Ships and towers at the port push the ship's screen field aside. */
  private hitPort(up: THREE.Vector3): void {
    const at = this.portPosition(new THREE.Vector3())!;
    if (Math.hypot(at.x, at.z) > 4000) return;
    void up;
    for (const o of this.obstacles) {
      const d = new THREE.Vector3(at.x - o.x, 0, at.z - o.z);
      if (o.top !== undefined) {
        if (at.y > o.top + 2) continue;
      } else d.y = at.y + 5 - o.y;
      const l = d.length();
      const gap = o.r + HULL + 1;
      if (l < gap && l > 1e-6) this.bounce(d.divideScalar(l).applyQuaternion(PORT.q), gap - l);
    }
  }
}

/** What the engines may give at a height: gentle near the ground, everything in open space. */
export function accelAt(alt: number): number {
  return Math.min(MAX_ACCEL, 45 + alt * 0.8);
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _w = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
