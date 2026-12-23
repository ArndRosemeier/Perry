import * as THREE from "three";
import type { CollisionWorld } from "../../engine/collision";
import { DEG } from "../../engine/builder";
import { pose } from "./fleet";
import type { Body } from "./ground";
import type { CargoState, Traffic } from "./index";
import { BOX, TRAILER } from "./models";
import { wrap } from "./path";
import { rightOf } from "./roads";

/** What a robot's script asks for, one step at a time. */
type Step =
  | { walk: THREE.Vector3[]; carry?: boolean }
  | { act: string; secs: number; face?: number; at?: number; then?: () => void }
  | { wait: () => boolean; face?: number }
  | { show: boolean; at?: THREE.Vector3; yaw?: number };

type Script = Generator<Step, void, void>;

/** The parts of an Actors character a robot needs. */
interface Char {
  readonly object: THREE.Object3D;
  play(clip: string | null, fade?: number): Promise<void>;
  update(dt: number): void;
  loadClip(name: string): Promise<unknown>;
  setLod(mode: number | "auto"): void;
  lodCamera?: THREE.Camera;
  compile(renderer: unknown, camera: THREE.Camera, scene?: THREE.Object3D): Promise<void>;
}

const WALK = 1.2;
/** Ground speed of the walk clip at its own rate. */
const CLIP_WALK = 1.45;
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Port robots: white plates, orange trim, a cyan visor. A few in Terran blue. */
const LOOKS = [
  { head: "visor", ears: "pods", plating: "segmented", paint: "#e4e7ea", trim: "#c96a1e", frame: "#2a2f36", metal: "#8f969e", glow: "#6ff0ff", finish: "satin" },
  { head: "optics", ears: "antennae", plating: "armored", paint: "#e4e7ea", trim: "#245ea8", frame: "#23272d", metal: "#9aa1a9", glow: "#ffd27a", finish: "satin" },
  { head: "mono", ears: "none", plating: "sleek", paint: "#2c5f9e", trim: "#e4e7ea", frame: "#1f2329", metal: "#a7aeb6", glow: "#6ff0ff", finish: "gloss" },
  { head: "visor", ears: "fins", plating: "armored", paint: "#d1d5d9", trim: "#e07a1f", frame: "#2a2f36", metal: "#7d848c", glow: "#9dffb0", finish: "metallic" },
];

/**
 * One robot of the port's ground crew: an Actors character shaped as a robot, walking its
 * script (unload the cargo train, carry boxes aboard, inspect a jet's legs), stopping for
 * whatever steps into its way.
 */
export class Robot {
  readonly holder = new THREE.Group();
  readonly position = new THREE.Vector3();
  yaw = 0;
  carrying = false;
  shown = true;
  private clip = "";
  private rate = 1;
  private step: Step | null = null;
  private t = 0;
  private fired = false;
  private seg = 0;

  constructor(
    readonly character: Char,
    private readonly script: Script,
    private readonly ground: CollisionWorld,
    start: THREE.Vector3,
    yaw: number,
  ) {
    this.holder.name = "robot";
    this.holder.add(character.object);
    this.position.copy(start);
    this.yaw = yaw;
    this.place();
  }

  private play(name: string): void {
    if (this.clip === name) return;
    this.clip = name;
    void this.character.play(name, 0.3);
  }

  /** Height of the ground (or ramp, or deck) under a point. */
  private groundAt(p: THREE.Vector3, from: number): number {
    const g = this.ground.groundBelow(_v.set(p.x, from + 1.2, p.z), 3.5);
    return g ?? from;
  }

  update(dt: number, bodies: readonly Body[]): void {
    if (!this.step) {
      const n = this.script.next();
      if (n.done) return;
      this.step = n.value;
      this.t = 0;
      this.fired = false;
      this.seg = 0;
    }
    const s = this.step;
    this.t += dt;
    if ("show" in s) {
      this.shown = s.show;
      if (s.at) this.position.copy(s.at);
      if (s.yaw !== undefined) this.yaw = s.yaw;
      this.step = null;
    } else if ("wait" in s) {
      this.play("idle");
      this.rate = 1;
      if (s.face !== undefined) this.turn(s.face, dt);
      if (s.wait()) this.step = null;
    } else if ("act" in s) {
      if (s.face !== undefined && this.t < 0.6) {
        this.play("idle");
        this.turn(s.face, dt);
      } else {
        this.play(s.act);
        this.rate = 1;
      }
      if (!this.fired && this.t >= (s.at ?? 0.5) * s.secs + 0.6) {
        this.fired = true;
        s.then?.();
      }
      if (this.t >= s.secs + 0.6) this.step = null;
    } else {
      // walking: along the points, slowing to a stop for anything in the way
      const pts = s.walk;
      const target = pts[this.seg];
      if (!target) {
        this.step = null;
        return;
      }
      const dx = target.x - this.position.x;
      const dz = target.z - this.position.z;
      const d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      const blocked = this.blocked(bodies);
      const turnLeft = Math.abs(wrap(want - this.yaw));
      this.turn(want, dt * 1.6);
      const speed = blocked ? 0 : WALK * Math.max(0.15, Math.cos(Math.min(turnLeft, Math.PI / 2)));
      if (speed < 0.05) {
        this.play(this.carrying ? "walk carrying" : "idle");
        this.rate = this.carrying ? 0.05 : 1;
      } else {
        this.play(this.carrying ? "walk carrying" : "walk");
        this.rate = speed / CLIP_WALK;
      }
      const stepLen = Math.min(d, speed * dt);
      if (d > 1e-4) {
        this.position.x += (dx / d) * stepLen;
        this.position.z += (dz / d) * stepLen;
      }
      // height: given by the point (a jet's ramp), else found on the ground
      const prev = pts[this.seg - 1];
      if (!Number.isNaN(target.y) && prev && !Number.isNaN(prev.y)) {
        const len = Math.hypot(target.x - prev.x, target.z - prev.z);
        const u = len > 1e-3 ? 1 - d / len : 1;
        this.position.y = prev.y + (target.y - prev.y) * THREE.MathUtils.clamp(u, 0, 1);
      } else if (!Number.isNaN(target.y) && !prev) this.position.y += (target.y - this.position.y) * Math.min(1, dt * 4);
      else this.position.y = this.groundAt(this.position, this.position.y);
      if (d < 0.12) this.seg++;
    }
    this.place();
  }

  private turn(want: number, dt: number): void {
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * Math.min(1, dt * 5));
  }

  private blocked(bodies: readonly Body[]): boolean {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    for (const b of bodies) {
      if (b.owner === this || b.parked) continue;
      const dx = b.x - this.position.x;
      const dz = b.z - this.position.z;
      const f = dx * fx + dz * fz;
      const l = Math.abs(dx * fz - dz * fx);
      // others give way to the lower one only: robots facing each other do not both stop
      if (f > 0 && f < 0.9 + b.r && l < 0.45 + b.r * 0.8) {
        if (b.owner instanceof Robot && b.owner.id < this.id && this.facing(b.owner)) continue;
        return true;
      }
    }
    return false;
  }

  private facing(o: Robot): boolean {
    return Math.cos(o.yaw - this.yaw) < -0.3;
  }

  private static count = 0;
  readonly id = Robot.count++;

  private place(): void {
    this.holder.position.copy(this.position);
    this.holder.rotation.y = this.yaw;
    this.holder.visible = this.shown;
  }

  /** Advances the figure's animation (only when it can be seen). */
  animate(dt: number, camera: THREE.Vector3): void {
    const near = this.shown && this.position.distanceToSquared(camera) < 260 * 260;
    this.holder.visible = near;
    if (near) this.character.update(dt * this.rate);
  }

  body(out: Body[]): void {
    if (this.shown) out.push({ x: this.position.x, z: this.position.z, r: 0.4, owner: this });
  }

  /** The box in its hands, as a matrix. */
  box(): THREE.Matrix4 | null {
    if (!this.carrying || !this.shown) return null;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    return pose(_m, this.position.x + fx * 0.42, this.position.y + 0.78, this.position.z + fz * 0.42, this.yaw + Math.PI / 2).clone();
  }
}

const P = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
const G = (x: number, z: number) => new THREE.Vector3(x, Number.NaN, z);

/** Staging row at the foot of the Korvette's ramp: four on the ground, four stacked on top. */
export function stagingSlot(i: number): THREE.Vector3 {
  const k = i % 4;
  return new THREE.Vector3(9.0, i < 4 ? 0 : BOX.y + 0.01, 25.8 + k * 0.95);
}

/** A robot that unloads the cargo train onto the staging row. */
function* unloader(r: Robot, cargo: CargoState, home: THREE.Vector3): Script {
  for (;;) {
    yield { walk: [home] };
    yield { wait: () => cargo.tug.at.id === "cargo" && !cargo.tug.path && cargo.present.some((p, i) => p && !cargo.claims.has(i)) && cargo.staging + cargo.puts < 8, face: -Math.PI / 2 };
    const k = cargo.present.findIndex((p, i) => p && !cargo.claims.has(i));
    if (k < 0) continue;
    cargo.claims.add(k);
    const tr = cargo.tug.trailer(Math.floor(k / 3));
    const back = -TRAILER.slots[k % 3]!;
    const u = new THREE.Vector3(Math.sin(tr.yaw), 0, Math.cos(tr.yaw));
    const at = tr.eye.clone().addScaledVector(u, -back);
    const side = rightOf(u);
    const stand = at.clone().addScaledVector(side, 1.35);
    yield { walk: [P(stand.x + 0.3, stand.z - 1.2), P(stand.x, stand.z)] };
    yield {
      act: "pick up",
      secs: 2.4,
      face: Math.atan2(-side.x, -side.z),
      at: 0.45,
      then: () => {
        cargo.present[k] = false;
        cargo.claims.delete(k);
        r.carrying = true;
      },
    };
    const slot = cargo.staging + cargo.puts;
    cargo.puts++;
    const sp = stagingSlot(Math.min(7, slot));
    yield { walk: [P(sp.x + 2.2, sp.z + 1.4), P(sp.x + 0.9, sp.z)], carry: true };
    yield {
      act: "pick up",
      secs: 2.4,
      face: -Math.PI / 2,
      at: 0.5,
      then: () => {
        cargo.puts--;
        cargo.staging = Math.min(8, cargo.staging + 1);
        r.carrying = false;
      },
    };
  }
}

/** A robot that carries the staged boxes up the Korvette's ramp into its loading room. */
function* loader(r: Robot, cargo: CargoState): Script {
  const wait = P(11.2, 24.2);
  for (;;) {
    yield { walk: [wait] };
    yield { wait: () => cargo.staging - cargo.takes > 0, face: -Math.PI / 2 };
    const i = cargo.staging - 1 - cargo.takes;
    cargo.takes++;
    const sp = stagingSlot(i);
    yield { walk: [P(sp.x + 0.9, sp.z)] };
    yield {
      act: "pick up",
      secs: 2.4,
      face: -Math.PI / 2,
      at: 0.45,
      then: () => {
        cargo.takes--;
        cargo.staging = Math.max(0, cargo.staging - 1);
        r.carrying = true;
      },
    };
    yield { walk: [G(6, 23.5), G(1.1, 21.2), G(1.1, 12), G(1.1, 6.6), G(2.6, 4.4)] };
    yield { act: "pick up", secs: 2.4, face: 120 * DEG, at: 0.5, then: () => (r.carrying = false) };
    yield { walk: [G(1.1, 6.8), G(1.1, 12), G(1.1, 20.5), G(4.5, 23.6)] };
  }
}

/** Points round a jet's legs (inside them, facing out), in order from `from` (radians). */
function legStops(cx: number, cz: number, heading: number, r: number): { p: THREE.Vector3; face: number }[] {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const a = heading + 45 * DEG + i * 90 * DEG;
    out.push({ p: P(cx + Math.sin(a) * r, cz + Math.cos(a) * r), face: a });
  }
  return out;
}

/** The robot of a Space-Jet on a pad: down the ramp once it stands, round its legs, back aboard. */
function* jetCrew(_r: Robot, traffic: Traffic, padIndex: number): Script {
  const pad = traffic.pads[padIndex]!;
  const T = { open: 42, close: 152 };
  for (;;) {
    yield { show: false };
    yield { wait: () => pad.landed && pad.t > T.open + 1 && pad.t < T.close - 40 };
    const { foot, top } = pad.rampFoot();
    const h = pad.heading;
    const loc = (x: number, z: number) => P(pad.pad.x + Math.sin(h) * z + Math.cos(h) * x, pad.pad.z + Math.cos(h) * z - Math.sin(h) * x);
    yield { show: true, at: top, yaw: h };
    yield { walk: [new THREE.Vector3(top.x, top.y, top.z), new THREE.Vector3(foot.x, 0, foot.z), loc(-2.4, 11.8)] };
    const stops = legStops(pad.pad.x, pad.pad.z, h, 7.9);
    // round the legs, the nearest first; back aboard in time before the ramp shuts
    for (const k of [3, 2, 1, 0]) {
      if (pad.t > T.close - 26) break;
      const s = stops[k]!;
      yield { walk: [s.p] };
      yield { act: k % 2 ? "repair (kneeling)" : "interact", secs: k % 2 ? 6 : 4.5, face: s.face };
    }
    yield { walk: [loc(2.4, 11.8), new THREE.Vector3(foot.x, 0, foot.z), new THREE.Vector3(top.x, top.y, top.z)] };
  }
}

/** A robot that checks a parked jet: round its legs and to its ramp, again and again. */
function* inspector(r: Robot, cx: number, cz: number, heading: number): Script {
  const stops = legStops(cx, cz, heading, 7.9);
  const rampFoot = P(cx + Math.sin(heading) * 13.5, cz + Math.cos(heading) * 13.5);
  for (;;) {
    for (const k of [0, 1, 2, 3]) {
      const s = stops[k]!;
      yield { walk: [s.p] };
      yield { act: k % 2 ? "interact" : "repair (kneeling)", secs: k % 2 ? 4.5 : 7, face: s.face };
    }
    yield { walk: [rampFoot] };
    yield { act: "interact", secs: 5, face: heading + Math.PI };
    void r;
  }
}

export interface RobotOptions {
  /** A loaded Actors character to share the pack and worker with (the player's). */
  share: unknown;
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  scene: THREE.Scene;
  traffic: Traffic;
  collision: CollisionWorld;
}

/** The ground crew: loads the robots one after another (the game runs meanwhile) and sets them to work. */
export class RobotCrew {
  readonly robots: Robot[] = [];
  readonly object = new THREE.Group();

  constructor(private readonly o: RobotOptions) {
    this.object.name = "robots";
    o.traffic.extraBodies.push(() => {
      const out: Body[] = [];
      for (const r of this.robots) r.body(out);
      return out;
    });
  }

  async load(): Promise<void> {
    const { traffic } = this.o;
    const cargo = traffic.cargo;
    const jobs: { look: number; start: THREE.Vector3; yaw: number; script: (r: Robot) => Script; height: number }[] = [
      { look: 0, start: P(12.6, 27.2), yaw: -Math.PI / 2, height: 0.55, script: (r) => unloader(r, cargo, P(12.6, 27.2)) },
      { look: 3, start: P(13.4, 29.4), yaw: -Math.PI / 2, height: 0.62, script: (r) => unloader(r, cargo, P(13.4, 29.6)) },
      { look: 1, start: P(11.2, 24.2), yaw: -Math.PI / 2, height: 0.5, script: (r) => loader(r, cargo) },
      { look: 2, start: P(0, 0), yaw: 0, height: 0.58, script: (r) => jetCrew(r, traffic, 0) },
      { look: 0, start: P(0, 0), yaw: 0, height: 0.52, script: (r) => jetCrew(r, traffic, 1) },
      { look: 1, start: P(150 + 5.6, -110 + 5.6), yaw: 0, height: 0.6, script: (r) => inspector(r, 150, -110, 0.6) },
      { look: 3, start: P(-104 - 5.6, 30 + 5.6), yaw: 0, height: 0.55, script: (r) => inspector(r, -104, 30, 2.0) },
    ];
    const { Character } = await import("@actors/generator");
    for (const job of jobs) {
      const look = LOOKS[job.look]!;
      const character = (await Character.load({
        pack: "",
        renderer: this.o.renderer,
        shareWith: this.o.share as never,
        clipLibraries: false,
        levels: [0, 1],
        config: { robot: true, robotLook: { ...look, thickness: 0.55, core: true, glowStrength: 0.8 } as never, body: { gender: 0.85, muscle: 0.6, weight: 0.45, height: job.height } },
      })) as unknown as Char;
      await Promise.all(["idle", "walk", "walk carrying", "pick up", "interact", "repair (kneeling)"].map((c) => character.loadClip(c).catch(() => undefined)));
      character.lodCamera = this.o.camera;
      character.setLod("auto");
      character.object.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
          m.frustumCulled = false;
        }
      });
      await character.compile(this.o.renderer, this.o.camera as THREE.Camera, this.o.scene).catch(() => undefined);
      let robot: Robot | null = null;
      const script = (function* () {
        yield* job.script(robot!);
      })();
      robot = new Robot(character, script, this.o.collision, job.start, job.yaw);
      robot.position.y = 0;
      this.robots.push(robot);
      this.object.add(robot.holder);
    }
  }

  update(dt: number, camera: THREE.Vector3): void {
    const bodies = this.o.traffic.bodies;
    for (const r of this.robots) {
      r.update(dt, bodies);
      r.animate(dt, camera);
      const box = r.box();
      if (box) this.o.traffic.carried.push(box);
    }
  }
}
