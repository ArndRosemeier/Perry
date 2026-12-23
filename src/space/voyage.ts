import * as THREE from "three";
import type { Figure } from "../engine/actor";
import { type SourceHandle, sound } from "../engine/audio";
import type { CollisionWorld } from "../engine/collision";
import type { Input } from "../engine/input";
import type { Sun } from "../engine/lighting";
import type { PlayerBody } from "../engine/player";
import type { Place } from "../ui/hud";
import { SUN_DIRECTION } from "../world/sky";
import { fieldEdge } from "../world/materials";
import { obstacles } from "../world/traffic/airspace";
import { BODY, type BodyId, PORT, mu, orientation, position } from "./bodies";
import { type Controls, Flight, type FlightEvent } from "./flight";
import { FlightHud, NavMap } from "./flighthud";
import { JET_DECKS, PILOT, type PlayerJet } from "./jet";
import { Litter } from "./litter";
import { Frame, SystemView } from "./system";
import { heightAt } from "./terrain";

/** SJ-7's pad on the port. */
export const PAD = { x: 96, z: 44, yaw: -2.2 };
/** Away from Terrania the ship's scene lies here, clear of everything that stands round the origin. */
const AWAY = new THREE.Vector3(-12_000, 0, 0);
/** Up to this distance the port is drawn, and the scene keeps the port's axes (m). */
const PORT_REACH = 45_000;

const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const Y = new THREE.Vector3(0, 1, 0);

/**
 * The player's voyages in the Space-Jet: boarding, flying, setting down on other worlds and
 * walking there. Ties the flight model to the scene: which axes the scene has, where the ship
 * stands in it, what light falls on it, and what the camera sees.
 */
export class Voyage {
  readonly flight = new Flight(PAD);
  readonly system: SystemView;
  readonly frame = new Frame();
  readonly hud: FlightHud;
  readonly map: NavMap;
  /** Whether the player sits at the controls. */
  piloting = false;
  view: "cockpit" | "outside" = "cockpit";
  /** 0 on the port's ground, 1 in space or on another world: the port's own sky has gone. */
  open = 0;
  /** Whether the scene is another place than the port. */
  away = false;
  private readonly controls: Controls = { pitch: 0, yaw: 0, roll: 0, lift: 0, thrust: 0 };
  private readonly stick = { x: 0, y: 0 };
  private readonly look = { yaw: 0, pitch: 0 };
  private readonly orbit = { yaw: 0.35, pitch: 0.22, distance: 52 };
  private readonly chase = new THREE.Quaternion();
  private readonly shake = new THREE.Vector3();
  private readonly exhaust = new THREE.Vector3(0, 0, -1);
  private readonly spaceEnv: THREE.Texture;
  private readonly bubble: THREE.Mesh;
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0x000000, 0);
  private readonly litter = new Litter();
  private stood = "";
  private patch: { at: THREE.Vector3; key: string } | null = null;
  private notice = "";
  private noticeTime = 0;
  private readonly hum: SourceHandle;
  private readonly kalup: SourceHandle;
  private readonly rush: SourceHandle;
  private gearMoving = false;

  constructor(
    private readonly o: { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; scene: THREE.Scene; jet: PlayerJet; collision: CollisionWorld; sun: Sun; sky: THREE.Mesh; skyEnv: THREE.Texture; hud: HTMLElement; reversed: boolean },
  ) {
    this.system = new SystemView(o.reversed);
    this.system.object.visible = false;
    this.hud = new FlightHud(o.hud);
    this.map = new NavMap(o.hud);
    this.spaceEnv = spaceEnvironment(o.renderer);
    this.flight.rocks = this.system.rocks;
    for (const ob of obstacles()) {
      if (ob.kind === "ball") this.flight.obstacles.push({ x: ob.c.x, y: ob.c.y, z: ob.c.z, r: ob.r });
      else if (Math.hypot(ob.x - PAD.x, ob.z - PAD.z) > 5) this.flight.obstacles.push({ x: ob.x, y: 0, z: ob.z, r: ob.r, top: ob.top });
    }
    this.bubble = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 32),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
        vertexShader: `varying vec3 vN, vV, vP; void main() { vP = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
        fragmentShader: `varying vec3 vN, vV, vP; uniform float uTime;
void main() {
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.5);
  float cell = 0.75 + 0.25 * sin(vP.y * 34.0 - uTime * 2.2) * sin(atan(vP.x, vP.z) * 14.0 + uTime * 0.6);
  gl_FragColor = vec4(vec3(0.3, 0.72, 1.0) * rim * cell * 0.5, 1.0);
}`,
      }),
    );
    this.bubble.scale.set(0.95, 1.2, 0.95);
    this.bubble.renderOrder = 12;
    this.bubble.visible = false;
    o.scene.add(this.system.object, o.jet.object, this.litter.object, this.bubble, this.fill);
    this.hum = sound.attach(o.jet.object, "jet_hover", { ref: 14, volume: 0, rolloff: 1.1 });
    this.kalup = sound.attach(o.jet.object, "kalup", { ref: 12, volume: 0 });
    this.rush = sound.attach(o.jet.object, "engines", { ref: 14, volume: 0 });
    this.place();
    this.settle();
  }

  say(text: string, seconds = 3): void {
    this.notice = text;
    this.noticeTime = seconds;
  }

  // --- where things are ------------------------------------------------------------------------------

  /** Chooses the scene's axes for this moment and puts the ship into them. */
  private place(): void {
    const f = this.flight;
    const port = f.portPosition(_a);
    this.away = !port || port.length() > PORT_REACH;
    const jet = this.o.jet.object;
    if (!this.away) {
      const turn = orientation("terra", f.t);
      this.frame.q.copy(turn).multiply(PORT.q);
      this.frame.origin.copy(PORT.origin).applyQuaternion(turn).add(position("terra", f.t, _b));
      jet.position.copy(port!);
      jet.quaternion.copy(PORT.q).invert().multiply(f.q);
      return;
    }
    const att = f.systemAttitude(_q);
    if (f.phase === "landed") this.frame.q.copy(att);
    else if (f.local) {
      // up is up, for the light from above and below
      const turn = orientation(f.ref, f.t, _q2);
      this.frame.q.copy(turn).multiply(_q3.setFromUnitVectors(Y, f.up(_b)));
    } else this.frame.q.identity();
    jet.position.copy(AWAY);
    jet.quaternion.copy(this.frame.q).invert().multiply(att);
    f.systemPosition(this.frame.origin).sub(_b.copy(AWAY).applyQuaternion(this.frame.q));
  }

  /** The solid parts that go with where the ship is: the ship itself on its legs, the land round it. */
  private settle(): void {
    const f = this.flight;
    const w = this.o.collision;
    const key = f.phase === "landed" ? `${f.ref}:${f.p.x.toFixed(1)},${f.p.y.toFixed(1)},${f.p.z.toFixed(1)}` : "";
    if (key === this.stood) return;
    this.stood = key;
    if (key) this.o.jet.stand(w);
    else this.o.jet.leave(w);
    w.remove("land");
    this.patch = null;
  }

  /** Ground to walk on, away from the port: the terrain round the walker as a collision mesh. */
  private land(at: THREE.Vector3): void {
    const f = this.flight;
    if (!this.away || f.phase !== "landed") return;
    if (this.patch && this.patch.at.distanceToSquared(at) < 45 ** 2) return;
    const N = 88;
    const step = 1.6;
    const pos = new Float32Array((N + 1) * (N + 1) * 3);
    const x0 = Math.round(at.x / step) * step - (N / 2) * step;
    const z0 = Math.round(at.z / step) * step - (N / 2) * step;
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const p = this.groundAt(x0 + i * step, z0 + j * step, _a);
        p.toArray(pos, (j * (N + 1) + i) * 3);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i;
        idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
      }
    }
    // the larger stones stand in the way
    const all = Array.from(pos);
    const inv = _q.copy(f.q).invert();
    for (const s of this.litter.solid) {
      const c = _b.copy(s.at).add(this.litter.anchor).sub(f.p).applyQuaternion(inv).add(AWAY);
      if (c.distanceTo(at) > 75) continue;
      const base = all.length / 3;
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) all.push(c.x + x * s.r, c.y + y * s.r, c.z + z * s.r);
      for (const [i, j, k] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]] as const) idx.push(base + i, base + j, base + k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(all), 3));
    g.setIndex(idx);
    this.o.collision.add("land", g);
    this.patch = { at: at.clone(), key: this.stood };
  }

  /** The ground under a place in the scene of a landing site. */
  private groundAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const f = this.flight;
    const inv = _q.copy(f.q).invert();
    let y = 0;
    for (let k = 0; k < 2; k++) {
      out.set(x - AWAY.x, y, z - AWAY.z).applyQuaternion(f.q).add(f.p).normalize();
      out.multiplyScalar(f.body.radius + heightAt(f.ref, out)).sub(f.p).applyQuaternion(inv);
      y = out.y;
    }
    return out.add(AWAY);
  }

  // --- each step -----------------------------------------------------------------------------------------

  /** Keys and the flight itself; before the player's body moves. */
  fly(dt: number, input: Input, body: PlayerBody, busy = false): void {
    const f = this.flight;
    const c = this.controls;
    c.pitch = c.yaw = c.roll = c.lift = c.thrust = 0;
    this.noticeTime -= dt;

    if (!this.piloting) {
      if (!busy && f.phase === "landed" && this.atSeat(body.position) && input.hit("KeyE", "Enter")) this.sit();
    } else if (this.map.open) {
      if (input.hit("ArrowDown")) this.map.move(1);
      if (input.hit("ArrowUp")) this.map.move(-1);
      if (input.hit("Enter")) this.map.pick(false);
      if (input.hit("KeyF")) this.map.pick(true);
      if (input.hit("Tab", "KeyN", "Escape")) this.map.toggle(false, f.target);
    } else this.keys(dt, input, body);
    if (this.map.chosen) {
      const { id, go } = this.map.chosen;
      this.map.chosen = null;
      f.target = id;
      if (go) {
        this.map.toggle(false, id);
        this.goTo(id);
      }
    }

    const phase = f.phase;
    f.update(dt, c);
    if (c.lift || c.thrust) this.exhaust.lerp(_a.set(0, 0, c.thrust < 0 ? 1 : -1), 0.2);
    this.place();
    if (phase !== f.phase || !this.stood !== (f.phase !== "landed")) this.settle();
    for (const e of f.events.splice(0)) this.hear(e);
    // stones and plants round the ship as it comes down, or round the walker
    {
      const near = this.away && f.local && f.alt < 500 && f.phase !== "linear";
      const at = !near ? null : this.piloting ? _d.copy(f.p) : _d.copy(body.position).sub(AWAY).applyQuaternion(f.q).add(f.p);
      if (at) at.setLength(f.floorAt(at));
      const world = _m.compose(_b.copy(position(f.ref, f.t, _b)).sub(this.frame.origin).applyQuaternion(_q.copy(this.frame.q).invert()), orientation(f.ref, f.t, _q2).premultiply(_q), _one);
      this.litter.update(f.ref, at, world);
    }
    if (f.phase === "landed" && !this.piloting) this.land(body.position);

    // the pull of the place, and how far down is too far
    const g = f.phase === "landed" ? mu(f.body) / f.p.lengthSq() / 9.81 : 1;
    body.gravity = -22 * (this.away ? clamp(g, 0.1, 1.3) : 1);
    body.bottom = this.away ? -1e5 : -50;
    if (this.away && !this.piloting) {
      const ground = this.groundAt(body.position.x, body.position.z, _a).y;
      if (body.position.y < ground - 1.5) body.teleport(body.position.x, ground + 0.2, body.position.z);
    }
  }

  private keys(dt: number, input: Input, body: PlayerBody): void {
    const f = this.flight;
    const c = this.controls;
    const looking = input.rightButton || input.held("AltLeft") || f.phase === "landed" || f.phase === "linear";
    const axis = (minus: string[], plus: string[]) => (input.held(...plus) ? 1 : 0) - (input.held(...minus) ? 1 : 0);
    if (this.view === "outside") {
      this.orbit.distance = clamp(this.orbit.distance * (1 + input.wheel * 0.12), 24, 600);
      if (looking) {
        this.orbit.yaw -= input.lookX * 0.0028;
        this.orbit.pitch = clamp(this.orbit.pitch + input.lookY * 0.0028, -1.35, 1.35);
      }
    } else if (looking) {
      this.look.yaw = clamp(this.look.yaw - input.lookX * 0.0022, -2.7, 2.7);
      this.look.pitch = clamp(this.look.pitch - input.lookY * 0.0022, -1.1, 1.45);
    }
    if (!looking) {
      // the mouse is a stick that springs back
      this.stick.x = clamp(this.stick.x + input.lookX * 0.0042, -1, 1);
      this.stick.y = clamp(this.stick.y + input.lookY * 0.0042, -1, 1);
      const back = Math.exp(-dt * 3);
      this.look.yaw *= back;
      this.look.pitch *= back;
    }
    const spring = Math.exp(-dt * 1.7);
    this.stick.x *= spring;
    this.stick.y *= spring;
    const dead = (v: number) => (Math.abs(v) < 0.03 ? 0 : v);
    const manual = [axis(["ArrowUp"], ["ArrowDown"]), axis(["KeyA", "ArrowLeft"], ["KeyD", "ArrowRight"])] as const;
    c.thrust = axis(["KeyS"], ["KeyW"]);
    c.lift = axis(["KeyC"], ["Space"]);
    c.roll = axis(["KeyQ"], f.phase === "landed" ? [] : ["KeyE"]);
    c.pitch = clamp(dead(this.stick.y) + manual[0], -1, 1);
    c.yaw = clamp(-dead(this.stick.x) - manual[1], -1, 1);
    // touching the controls takes the ship back from the autopilot
    if (f.auto && f.phase === "flight" && (c.thrust || c.lift || c.roll || manual[0] || manual[1])) {
      f.cancel();
      this.say("Autopilot off, you have the ship");
    }
    if (input.hit("KeyV")) {
      this.view = this.view === "cockpit" ? "outside" : "cockpit";
      this.chase.copy(this.o.jet.object.quaternion);
    }
    if (input.hit("Tab", "KeyN")) {
      this.map.toggle(true, f.target);
      if (document.pointerLockElement) document.exitPointerLock();
    }
    if (input.hit("KeyF")) {
      if (f.auto) {
        f.cancel();
        this.say("Autopilot off, you have the ship");
      } else if (f.target) this.goTo(f.target);
    }
    if (input.hit("KeyL")) {
      if (f.phase === "landed") this.say("Already on the ground");
      else if (f.land()) this.say(f.ref === "terra" ? "Terrania control: SJ-7, pad is clear" : `Looking for level ground on ${f.body.name}`);
    }
    if (input.hit("KeyX") && f.phase === "flight") {
      f.cancel();
      f.free = false;
    }
    if (input.hit("KeyG") && f.phase === "flight") {
      if (f.alt < 500) this.say("Too low for free fall");
      else {
        f.cancel();
        f.free = !f.free;
      }
    }
    if (input.hit("Period", "BracketRight")) f.changeWarp(1);
    if (input.hit("Comma", "BracketLeft")) f.changeWarp(-1);
    if (input.hit("KeyH")) this.hud.labels = !this.hud.labels;
    if (input.hit("KeyE", "Enter") && f.phase === "landed" && !f.auto) this.standUp(body);
  }

  goTo(id: BodyId): void {
    if (this.flight.goTo(id)) this.say(`Course laid in: ${BODY[id].name}`);
  }

  private hear(e: FlightEvent): void {
    const f = this.flight;
    const at = this.o.jet.object.position;
    if (e === "refused") this.say(f.body.land ? "Not now" : f.auto || f.target !== f.ref ? `${f.body.name} has no ground to land on` : `Already at ${f.body.name}`);
    if (e === "liftoff") sound.play("jet_liftoff", at, { ref: 20 });
    if (e === "touchdown") {
      sound.play("jet_land", at, { ref: 18 });
      if (this.piloting) this.say(f.ref === "terra" && !this.away ? "Welcome back to Terrania" : `Touchdown on ${f.body.name}`, 5);
    }
    if (e === "arrived") {
      sound.play("chime", null, { volume: 0.4 });
      this.say(`${f.target ? BODY[f.target].name : f.body.name} reached${f.body.land ? " · L to land" : ""}`, 6);
    }
    if (e === "linear") sound.play("whoosh", null, { volume: 0.7 });
    if (e === "bump") {
      sound.play("clunk", at, { ref: 12, volume: 0.6 });
      this.shake.set(0.05, 0.08, 0);
    }
  }

  /** Whether a player here can sit down at the controls. */
  atSeat(p: THREE.Vector3): boolean {
    const s = this.o.jet.point(0, JET_DECKS.cockpit, PILOT.z, _a);
    return Math.abs(p.y - s.y) < 0.6 && Math.hypot(p.x - s.x, p.z - s.z) < 1.25;
  }

  sit(): void {
    this.piloting = true;
    this.look.yaw = this.look.pitch = 0;
    this.stick.x = this.stick.y = 0;
    this.chase.copy(this.o.jet.object.quaternion);
    this.o.camera.near = 0.08;
    this.o.camera.updateProjectionMatrix();
  }

  private standUp(body: PlayerBody): void {
    const p = this.o.jet.point(1.0, JET_DECKS.cockpit + 0.03, PILOT.z - 0.3, _a);
    const f = _b.set(0, 0, 1).applyQuaternion(this.o.jet.object.quaternion);
    this.piloting = false;
    this.map.toggle(false, null);
    body.teleport(p.x, p.y, p.z, Math.atan2(f.x, f.z));
    this.o.camera.near = 0.12;
    this.o.camera.up.copy(Y);
    this.o.camera.updateProjectionMatrix();
    this.land(body.position);
  }

  /** The figure in the pilot's seat. */
  seat(figure: Figure, body: PlayerBody): void {
    const jet = this.o.jet;
    figure.pose("sit");
    jet.point(0, JET_DECKS.cockpit + 0.05, PILOT.z + 0.02, figure.object.position);
    figure.object.quaternion.copy(jet.object.quaternion);
    figure.object.visible = this.view === "outside";
    body.position.copy(figure.object.position);
    body.velocity.set(0, 0, 0);
    body.ride = null;
  }

  camera(dt: number): void {
    const cam = this.o.camera;
    const jet = this.o.jet;
    const f = this.flight;
    const q = jet.object.quaternion;
    this.shake.multiplyScalar(Math.exp(-dt * 5));
    const t = performance.now() / 1000;
    const rumble = f.phase === "linear" ? 0.0015 : 0.0022 * f.throttle * (f.body.air && f.alt < f.body.air.top * 0.5 ? 1 : 0.35);
    if (this.view === "cockpit") {
      jet.point(this.shake.x * Math.sin(t * 60) + rumble * Math.sin(t * 71), JET_DECKS.cockpit + PILOT.eye + this.shake.y * Math.sin(t * 47) + rumble * Math.sin(t * 83), PILOT.z + 0.1, cam.position);
      cam.up.set(0, 1, 0).applyQuaternion(q);
      _q.setFromEuler(_e.set(this.look.pitch, Math.PI + this.look.yaw, 0, "YXZ"));
      cam.quaternion.copy(q).multiply(_q);
      return;
    }
    // outside: the eye swings round with the ship, a little behind its turns
    this.chase.slerp(q, 1 - Math.exp(-dt * 3.2));
    const o = this.orbit;
    const centre = jet.point(0, 8, 0, _a);
    const from = _b.set(Math.sin(o.yaw + Math.PI) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw + Math.PI) * Math.cos(o.pitch)).multiplyScalar(o.distance).applyQuaternion(this.chase);
    cam.position.copy(centre).add(from);
    cam.up.set(0, 1, 0).applyQuaternion(this.chase);
    if (f.local && f.alt < 60 && !this.away) cam.position.y = Math.max(cam.position.y, 0.8);
    else if (f.local && f.alt < 120) {
      // stay above the land
      const up = _c.copy(f.up()).applyQuaternion(orientation(f.ref, f.t, _q2)).applyQuaternion(_q3.copy(this.frame.q).invert());
      const sys = this.frame.toSystem(cam.position, _d).sub(position(f.ref, f.t, _e2)).applyQuaternion(_q2.invert());
      const over = sys.length() - f.floorAt(sys);
      if (over < 1.5) cam.position.addScaledVector(up, 1.5 - over);
    }
    cam.lookAt(centre);
  }

  /** Whether the port can be seen from here. */
  get portVisible(): boolean {
    return !this.away;
  }

  /** Light, sky and sounds; after the camera has moved. */
  light(dt: number, s: { indoors: boolean; fog: THREE.FogExp2; body: PlayerBody }): void {
    const { camera: cam, jet, sun, sky, skyEnv, scene, renderer } = this.o;
    const f = this.flight;
    const height = this.away ? Infinity : cam.position.y;
    this.open = this.away ? 1 : smooth(height, 250, 6000);
    const on = this.open > 0;
    this.system.object.visible = on;
    (sky.material as THREE.ShaderMaterial).uniforms.uFade!.value = 1 - this.open;
    if (this.open === 1) sky.visible = false;
    fieldEdge.value = Math.min(1, this.open * 20);
    s.fog.density *= (1 - this.open) ** 2;

    const lin = this.system.linear;
    const want = f.phase === "linear" ? 1 : 0;
    lin.on += (want - lin.on) * (1 - Math.exp(-dt * 5));
    if (f.phase === "linear") lin.ahead.set(0, 0, 1).applyQuaternion(jet.object.quaternion);
    if (on) {
      const size = renderer.getDrawingBufferSize(_size);
      this.system.update(f.t, dt, this.frame, cam, size.y, size.y / window.innerHeight);
    }

    const l = sun.light;
    this.fill.intensity = 0;
    if (on) {
      const y = this.system;
      const dir = _a.copy(SUN_DIRECTION).lerp(y.sunDir, this.open).normalize();
      sun.aim(dir);
      const au = f.systemPosition(_b).length() / 1.496e11;
      const near = clamp(Math.pow(1 / Math.max(au, 0.05), 0.35), 0.3, 1.5);
      const tunnel = lin.on;
      const k = 3.4 * (1 + (near - 1) * this.open);
      l.color.setRGB(1, 0.945 + 0.03 * this.open, 0.86 + 0.09 * this.open).multiply(_col.setRGB(1, 1, 1).lerp(y.sunlight, this.open));
      l.intensity = k * (1 - tunnel);
      // what planets throw back, or the light of the linear space
      this.fill.position.copy(y.planetDir);
      this.fill.color.copy(y.planetshine).multiplyScalar(1.6);
      this.fill.groundColor.setRGB(0.006, 0.008, 0.012);
      if (tunnel > 0.01) {
        this.fill.color.lerp(_col.setRGB(0.5, 0.22, 0.12), tunnel);
        this.fill.groundColor.lerp(_col.setRGB(0.25, 0.1, 0.1), tunnel);
      }
      this.fill.intensity = 1.6 * this.open;
      if (!s.indoors) {
        // under a lit atmosphere its glow; in space next to nothing
        const air = f.body.air;
        const day = air ? Math.exp(-Math.max(0, f.alt) / (air.scale * 1.6)) * smooth(y.sunDir.dot(_c.set(0, 1, 0)), -0.15, 0.25) : 0;
        // blue sky mirrors only where the sky is blue
        const lit = this.open < 0.5 || (day > 0.35 && (f.ref === "terra" || f.ref === "venus"));
        if (this.away && air && !lit) this.fill.color.add(_col.setRGB(air.tint[0], air.tint[1], air.tint[2]).multiplyScalar(0.55 * day));
        scene.environment = lit ? skyEnv : this.spaceEnv;
        scene.environmentRotation.setFromQuaternion(lit ? _q.identity() : _q.setFromUnitVectors(Y, y.sunDir));
        scene.environmentIntensity = this.open < 0.5 ? 0.9 * (1 - this.open) : lit ? 0.75 * day : 1.35 * (0.15 + 0.85 * y.sunlight.r) * (1 - tunnel * 0.7);
      }
    } else {
      scene.environmentRotation.set(0, 0, 0);
      sun.aim(SUN_DIRECTION);
      l.color.setHex(0xfff1dc);
    }

    // the ship: exhaust, field, lamps
    const pushing = f.phase === "linear" ? 0.5 : f.phase === "flight" && !f.free ? Math.max(f.throttle, clamp(f.push.length() / 400, 0, 0.7)) : 0;
    jet.thrust = pushing;
    const push = _a.copy(f.push);
    if (f.phase === "flight" && push.lengthSq() > 1) this.exhaust.copy(push.applyQuaternion(_q.copy(f.q).invert())).normalize().negate();
    if (f.throttle > 0.3 || f.phase === "linear") this.exhaust.set(0, 0, -1);
    const ride = s.body.ride;
    const mine = ride && ride.spec === jet.shaft;
    jet.update(dt, cam.position, f.gear, this.exhaust, mine ? { y: s.body.position.y, flow: s.body.velocity.y * 0.9 + 0.25, active: ride.arrived(s.body.position.y) ? 0 : 1 } : null);

    const moving = f.gear > 0.01 && f.gear < 0.99;
    if (moving && !this.gearMoving) sound.play("ramp_hydraulics", jet.object.position, { ref: 9, volume: 0.5 });
    this.gearMoving = moving;
    const flying = f.phase === "flight" ? 1 : 0;
    const inside = this.piloting && this.view === "cockpit" ? 0.55 : 1;
    this.hum.set({ volume: flying * (0.35 + 0.4 * pushing) * inside, rate: 0.9 + 0.3 * pushing });
    this.rush.set({ volume: (flying * pushing * 0.6 + (f.phase === "linear" ? 0.3 : 0)) * inside, rate: 0.8 + 0.5 * pushing });
    this.kalup.set({ volume: f.phase === "linear" ? 0.9 : f.auto?.stage === "charge" ? 0.5 : 0, rate: f.phase === "linear" ? 1.25 : 0.8 + 0.14 * Math.min(3.2, f.auto?.time ?? 0) });

    // out on a world without air the uniform's screen field holds the breath
    const out = this.away && !this.piloting && jet.deckAt(_b.copy(s.body.position).setY(s.body.position.y + 1)) === null;
    this.bubble.visible = out && f.body.id !== "terra";
    if (this.bubble.visible) {
      this.bubble.position.copy(s.body.position).y += 0.92;
      (this.bubble.material as THREE.ShaderMaterial).uniforms.uTime!.value += dt;
    }
  }

  /** Everything drawn over the picture while flying. */
  overlay(dt: number): void {
    const f = this.flight;
    const jet = this.o.jet;
    this.hud.show(this.piloting);
    this.o.hud.classList.toggle("flying", this.piloting);
    if (this.piloting) {
      const vel = f.phase === "linear" ? _b.set(0, 0, 1).applyQuaternion(jet.object.quaternion) : _b.copy(f.v).applyQuaternion(_q.copy(f.q).invert()).applyQuaternion(jet.object.quaternion);
      if (!this.system.object.visible) this.quiet();
      this.hud.draw(f, this.system, this.o.camera, { stick: this.stick, cockpit: this.view === "cockpit", forward: _c.set(0, 0, 1).applyQuaternion(jet.object.quaternion), velocity: vel, marks: this.open > 0.3 });
      this.map.draw(f);
    }
    if (this.o.camera.position.distanceTo(jet.object.position) < 25) this.hud.panel(jet.panel, f, dt);
  }

  /** Where the bodies stand, when nothing of them is drawn (on the port's ground). */
  private quiet(): void {
    const eye = this.frame.toSystem(this.o.camera.position, new THREE.Vector3());
    const inv = this.frame.q.clone().invert();
    for (const v of this.system.views.values()) {
      position(v.body.id, this.flight.t, v.at);
      v.dist = v.at.distanceTo(eye);
      v.at.sub(this.frame.origin).applyQuaternion(inv);
    }
  }

  /** Which space the player is in, for lamps ("jet") and names. */
  deckOf(p: THREE.Vector3): "main" | "cockpit" | "shaft" | null {
    return this.piloting ? "cockpit" : this.flight.phase === "landed" ? this.o.jet.deckAt(_d.copy(p).setY(p.y + 0.5)) : null;
  }

  placeName(p: THREE.Vector3): Place | null {
    const f = this.flight;
    const b = f.body;
    const ship = "Space-Jet SJ-7 · Solare Flotte";
    const deck = this.deckOf(p);
    if (this.piloting) {
      if (f.phase === "linear") return { place: ship, name: "Halbraum", sub: "Linear flight · between normal and hyperspace" };
      if (!this.away && f.phase === "landed") return { place: ship, name: "Terrania Raumhafen", sub: "Pad SJ-7 · ready for take-off" };
      return { place: ship, name: b.id === "sol" ? "Solsystem" : b.name, sub: f.phase === "landed" ? `On the ground · ${b.note}` : b.note };
    }
    if (deck === "cockpit") return { place: ship, name: "Kuppel", sub: "Control dome" };
    if (deck === "main") return { place: ship, name: "Hauptdeck", sub: "Main deck · quarters and linear converter" };
    if (deck === "shaft") return { place: ship, name: "Antigravschacht", sub: "Antigrav shaft" };
    if (this.away) return { place: "Solsystem", name: b.name, sub: `${b.note} · ${(mu(b) / b.radius ** 2 / 9.81).toFixed(2)} g` };
    const at = this.o.jet.object.position;
    if (f.phase === "landed" && Math.hypot(p.x - at.x, p.z - at.z) < 22) return { place: "Terrania Raumhafen", name: "Space-Jet SJ-7", sub: "Your ship · step under the hull into the light" };
    return null;
  }

  hint(p: THREE.Vector3): string | null {
    if (this.noticeTime > 0) return this.notice;
    const f = this.flight;
    const sep = "<span class='sep'>|</span>";
    if (this.piloting) {
      if (this.map.open) return "";
      const t = f.target ? BODY[f.target].name : "";
      if (f.phase === "landed") return `<b>Space</b> lift off ${sep} <b>F</b> autopilot to ${t} ${sep} <b>Tab</b> star map ${sep} <b>V</b> view ${sep} <b>E</b> stand up`;
      if (f.phase === "linear") return `<b>V</b> view ${sep} mouse looks round`;
      if (f.auto) return `<b>F</b> autopilot off ${sep} <b>V</b> view ${sep} <b>Tab</b> star map ${sep} <b>right mouse</b> look round`;
      return `<b>W</b><b>S</b> thrust ${sep} <b>mouse</b> steer ${sep} <b>Space</b><b>C</b> up, down ${sep} <b>F</b> to ${t} ${f.body.land ? `${sep} <b>L</b> land ` : ""}${sep} <b>Tab</b> star map`;
    }
    if (f.phase === "landed" && this.atSeat(p)) return `<b>E</b> take the pilot's seat`;
    return null;
  }
}

/** What a ship's hull mirrors in space: darkness, the band of the Milky Way, and the sun's glare (toward +Y; the scene turns it to the sun). */
function spaceEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 vD; void main() { vec3 d = normalize(vD); float s = max(d.y, 0.0); float sun = pow(s, 5.0) * 0.5 + pow(s, 30.0) * 0.6; float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.8, 0.5))) * 3.2, 2.0)); gl_FragColor = vec4(vec3(0.012, 0.015, 0.022) + vec3(0.07, 0.075, 0.095) * band + vec3(1.0, 0.95, 0.88) * sun, 1.0); }`,
      }),
    ),
  );
  const pmrem = new THREE.PMREMGenerator(renderer);
  const t = pmrem.fromScene(scene, 0.02, 0.1, 100).texture;
  pmrem.dispose();
  return t;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _col = new THREE.Color();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _size = new THREE.Vector2();
