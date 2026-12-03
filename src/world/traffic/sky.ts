import * as THREE from "three";
import { TAU } from "../../engine/builder";
import { Rng } from "../../engine/rng";
import type { Fleet } from "./fleet";
import { pose } from "./fleet";
import { wrap } from "./path";

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _s = new THREE.Matrix4();
const _t = new THREE.Matrix4();

/** One leg of a big ship's day: where it is at each moment, from a curve through points. */
interface Leg {
  t0: number;
  t1: number;
  curve: THREE.CatmullRomCurve3 | null;
  at?: THREE.Vector3;
  /** Time warp of the leg (0..1 -> 0..1). */
  ease: (u: number) => number;
}

/**
 * A big spherical ship of the fleet on a day's round: it stands on a far field, lifts off with
 * its legs drawn in, crosses the port low and slowly, and sets down on another field, then
 * comes back the same way. Its ring of engine nozzles glows while it flies.
 */
export class SphereShip {
  readonly position = new THREE.Vector3();
  /** 0 = legs in, 1 = out. */
  gear = 1;
  /** 0..1 how hard its engines work. */
  thrust = 0;
  yaw = 0;
  private readonly legs: Leg[] = [];
  readonly period: number;

  constructor(
    readonly d: number,
    /** Height of its lower pole while it stands. */
    readonly clearance: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    via: THREE.Vector3[],
    readonly phase: number,
    stand = 120,
  ) {
    const lift = 70;
    const cruise = 150;
    const up = (p: THREE.Vector3, h: number) => new THREE.Vector3(p.x, h, p.z);
    const there = [up(a, clearance), up(a, clearance + 25), up(a, 150), ...via, up(b, 150), up(b, clearance + 25), up(b, clearance)];
    const go = new THREE.CatmullRomCurve3(there, false, "centripetal");
    const back = new THREE.CatmullRomCurve3(there.slice().reverse(), false, "centripetal");
    const total = lift + cruise;
    let t = 0;
    const easeTrip = (u: number) => {
      // slow off the ground and onto it, steady across
      const k = lift / total / 2;
      if (u < k) return 0.12 * smooth(u / k) ** 1.5;
      if (u > 1 - k) return 1 - 0.12 * smooth((1 - u) / k) ** 1.5;
      return 0.12 + 0.76 * ((u - k) / (1 - 2 * k));
    };
    this.legs.push({ t0: t, t1: (t += stand), curve: null, at: there[0], ease: (u) => u });
    this.legs.push({ t0: t, t1: (t += total), curve: go, ease: easeTrip });
    this.legs.push({ t0: t, t1: (t += stand), curve: null, at: there[there.length - 1], ease: (u) => u });
    this.legs.push({ t0: t, t1: (t += total), curve: back, ease: easeTrip });
    this.period = t;
    this.yaw = Math.atan2(b.x - a.x, b.z - a.z);
  }

  update(time: number): void {
    const t = (((time + this.phase) % this.period) + this.period) % this.period;
    const leg = this.legs.find((l) => t >= l.t0 && t < l.t1) ?? this.legs[0]!;
    const u = (t - leg.t0) / (leg.t1 - leg.t0);
    if (!leg.curve) {
      this.position.copy(leg.at!);
      this.gear = 1;
      this.thrust = 0;
      return;
    }
    const e = leg.ease(u);
    leg.curve.getPointAt(e, this.position);
    leg.curve.getPointAt(Math.min(1, e + 0.01), _a);
    const dir = Math.atan2(_a.x - this.position.x, _a.z - this.position.z);
    if (Math.hypot(_a.x - this.position.x, _a.z - this.position.z) > 0.5) this.yaw += wrap(dir - this.yaw) * 0.02;
    const h = this.position.y - this.clearance;
    this.gear = clamp01(1 - h / 30);
    this.thrust = clamp01(0.35 + h / 120);
  }

  /** Draws it from models built `size` metres across, its glow (a group of its own) set to its thrust. */
  draw(hull: Fleet, legs: Fleet, size: number, glow: THREE.Object3D): void {
    const s = this.d / size;
    const p = this.position;
    hull.put(pose(_m, p.x, p.y, p.z, this.yaw, 0, 0, s));
    if (this.gear > 0.02) {
      // the legs telescope: squashed toward where they leave the hull
      const ya = size * 0.1;
      _m.multiply(_t.makeTranslation(0, ya, 0)).multiply(_s.makeScale(1, 0.15 + 0.85 * this.gear, 1)).multiply(_t.makeTranslation(0, -ya, 0));
      legs.put(_m);
    }
    glow.visible = this.thrust > 0.02;
    glow.position.copy(p);
    glow.rotation.y = this.yaw;
    glow.scale.setScalar(s);
    glow.traverse((n) => {
      const mat = (n as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (mat && n.userData.glow !== undefined) mat.opacity = n.userData.glow * this.thrust;
    });
  }
}

/**
 * Gleiter on Terrania's air lanes: closed loops round the port at several heights, each
 * flown one way, the cars spaced along them. They bank into the bends.
 */
export class AirLanes {
  /** Where each Gleiter is this frame (for its sound). */
  readonly positions: THREE.Vector3[] = [];
  private readonly lanes: { curve: THREE.CatmullRomCurve3; length: number; speed: number; cars: { s: number; paint: number }[] }[] = [];

  constructor(seed: number) {
    const rng = new Rng(seed);
    const loop = (cx: number, cz: number, rx: number, rz: number, h: number, wave: number, dir: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 24; i++) {
        const a = (dir * i * TAU) / 24;
        pts.push(new THREE.Vector3(cx + Math.sin(a) * rx * (1 + 0.08 * Math.sin(a * 3)), h + wave * Math.sin(a * 2 + seed), cz + Math.cos(a) * rz));
      }
      return new THREE.CatmullRomCurve3(pts, true, "centripetal");
    };
    const specs: [number, number, number, number, number, number, number, number][] = [
      // cx, cz, rx, rz, height, wave, direction, cars
      [0, 0, 820, 760, 95, 18, 1, 9],
      [0, 0, 880, 820, 120, 14, -1, 9],
      [-200, 300, 1300, 1150, 180, 30, 1, 8],
      [300, -200, 1500, 1350, 240, 40, -1, 8],
      [900, 900, 500, 420, 140, 20, 1, 4],
      [-1100, 400, 450, 600, 160, 25, -1, 4],
    ];
    for (const [cx, cz, rx, rz, h, wave, dir, n] of specs) {
      const curve = loop(cx, cz, rx, rz, h, wave, dir);
      const length = curve.getLength();
      const cars = [];
      for (let i = 0; i < n; i++) cars.push({ s: (i + rng.range(-0.25, 0.25)) / n, paint: rng.int(0, 2) });
      this.lanes.push({ curve, length, speed: rng.range(38, 55), cars });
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
