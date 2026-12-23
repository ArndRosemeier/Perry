import * as THREE from "three";
import { Builder, DEG, TAU, arcSlab, flip, floorDisc, polar, transform } from "../engine/builder";
import type { CollisionWorld } from "../engine/collision";
import type { ShaftSpec } from "../engine/shaft";
import { shaftField } from "../world/effects";
import type { Kit } from "../world/kit";
import type { LightSpot } from "../world/korvette/interior";
import type { Materials } from "../world/materials";
import { type Ctx, bunk, ceilingRing, console_, crate, floorRing, locker, pipe, rounded, seat, stool, table, tank, wallScreen } from "../world/props";
import { jetGear, jetLeg, spaceJet } from "../world/vehicles";

const D = 30;
const LEG = jetLeg(D);
const HULL = D * 0.2;
/** Floors, from the pads up. */
export const JET_DECKS = { ground: 0, main: LEG + 1.15, cockpit: LEG + HULL * 1.16 + 0.02 };
const HOLE = 1.3;
const FIELD = 1.12;
const ROOM = { r: 7.6, h: 2.75 };
/** The pilot's seat: ahead of the shaft, looking along +Z. */
export const PILOT = { z: 2.15, eye: 1.3 };
const K = { collide: false, uv: "keep" } as const;

/** A canvas shown on the pilot's console. */
export interface Panel {
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  w: number;
  h: number;
}

/**
 * The player's own Space-Jet: the standard 30 m disc with an antigrav shaft through its middle,
 * a main deck (bunks, mess table, linear converter) and the control dome. Unlike the parked
 * ones it moves, so it is a group of its own; its collision mesh joins the world only while it
 * stands on its legs.
 */
export class PlayerJet {
  readonly object = new THREE.Group();
  readonly shaft: ShaftSpec;
  readonly lights: LightSpot[] = [];
  readonly panel: Panel;
  /** Lamp of the engines, on the hull's rim, and how hard they push (0..1). */
  thrust = 0;
  private readonly spots: THREE.Vector3[] = [];
  private readonly inside: THREE.Group;
  private readonly legs = new THREE.Group();
  private readonly beam = shaftField({ radius: FIELD + 0.1, y0: 0, y1: JET_DECKS.cockpit + 2 });
  private readonly glow: THREE.ShaderMaterial;
  private readonly plume: THREE.Mesh;
  private readonly solid: THREE.BufferGeometry;
  private standing = false;
  private glass: THREE.MeshPhysicalMaterial | null = null;

  constructor(M: Materials, kit: Kit) {
    this.object.name = "playerJet";
    const hull = new Builder();
    const c: Ctx = { b: hull, M, kit };
    // the hull is built hanging free, then set on its legs
    hull.at(0, LEG, 0, 0, () => spaceJet(c, D, { landed: false, name: "SJ-7", open: HOLE }));
    this.cockpit(c);
    const h = hull.build("jetHull");
    h.group.traverse((n) => {
      const mesh = n as THREE.Mesh;
      if (mesh.isMesh && (mesh.material as THREE.Material).name === "jetGlass") mesh.material = this.glass = (mesh.material as THREE.MeshPhysicalMaterial).clone();
    });

    const gear = new Builder();
    gear.at(0, 0, 0, 0, () => jetGear({ b: gear, M, kit }, D));
    const g = gear.build("jetGear");
    g.group.position.y = -LEG;
    this.legs.add(g.group);
    this.legs.position.y = LEG;

    const deck = new Builder();
    deck.castShadow = false;
    this.mainDeck({ b: deck, M, kit });
    const m = deck.build("jetInside");
    this.inside = m.group;

    this.solid = new THREE.BufferGeometry();
    const parts = [h.collision!, g.collision!, m.collision!];
    const all = new Float32Array(parts.reduce((s, p) => s + p.getAttribute("position").count * 3, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p.getAttribute("position").array as Float32Array, at);
      at += p.getAttribute("position").count * 3;
    }
    this.solid.setAttribute("position", new THREE.BufferAttribute(all, 3));

    // the pilot's own screen, drawn anew while flying
    const cv = document.createElement("canvas");
    cv.width = 1152;
    cv.height = 262;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = { ctx: cv.getContext("2d")!, texture: tex, w: cv.width, h: cv.height };
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.41), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    screen.name = "pilotScreen";
    screen.position.set(0, JET_DECKS.cockpit + 0.8, PILOT.z + 1.392);
    screen.rotation.set(-0.16, Math.PI, 0, "YXZ");
    this.panel.ctx.fillStyle = "#04101a";
    this.panel.ctx.fillRect(0, 0, cv.width, cv.height);

    // what the ring of nozzles throws out: a thin sheet of light round the rim
    this.glow = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uPush: { value: 0 }, uTime: { value: 0 }, uAim: { value: new THREE.Vector3(0, 0, -1) } },
      vertexShader: `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
varying vec3 vP;
uniform float uPush, uTime;
uniform vec3 uAim;
void main() {
  float r = length(vP.xz);
  float a = atan(vP.x, vP.z);
  // 18 bells, the ones that look the way the exhaust goes burn brightest
  float bell = pow(0.5 + 0.5 * cos((a - 0.17453) * 18.0), 6.0);
  float way = smoothstep(-0.15, 0.95, dot(normalize(vP.xz), uAim.xz));
  float len = 0.6 + 7.0 * uPush * way;
  float x = (r - 15.1) / len;
  float flick = 0.88 + 0.12 * sin(uTime * 47.0 + a * 31.0);
  float body = exp(-x * 3.2) * smoothstep(0.0, 0.03, x) * mix(bell, 1.0, clamp(x * 0.55, 0.0, 0.5));
  float k = body * way * uPush * flick;
  vec3 c = mix(vec3(0.25, 0.5, 1.0), vec3(1.0, 0.92, 0.8), exp(-x * 9.0));
  gl_FragColor = vec4(c * k * 3.2, 1.0);
}`,
    });
    const sheets: THREE.BufferGeometry[] = [];
    for (const [y0, y1] of [[0, 0.5], [0, -0.5], [0, 0]]) {
      const ring = new THREE.RingGeometry(15.1, 24, 144, 6).rotateX(-Math.PI / 2);
      const p = ring.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setY(i, y0! + (y1! * (Math.hypot(p.getX(i), p.getZ(i)) - 15.1)) / 9);
      sheets.push(ring);
    }
    this.plume = new THREE.Mesh(sheets[0], this.glow);
    this.plume.add(new THREE.Mesh(sheets[1], this.glow), new THREE.Mesh(sheets[2], this.glow));
    this.plume.position.y = LEG + HULL * 0.51;
    this.plume.renderOrder = 8;

    this.beam.mesh.renderOrder = 9;
    this.object.add(h.group, this.legs, this.inside, screen, this.beam.mesh, this.plume);
    this.shaft = {
      x: 0, z: 0, radius: FIELD, maxSpeed: 5,
      stops: [
        { y: JET_DECKS.ground, label: "0", name: "Boden" },
        { y: JET_DECKS.main, label: "1", name: "Hauptdeck" },
        { y: JET_DECKS.cockpit, label: "2", name: "Kuppel" },
      ],
    };
    const lamp = (p: THREE.Vector3, color: number, intensity: number, distance: number) => {
      this.spots.push(p);
      this.lights.push({ deck: "jet", position: p.clone(), color, intensity, distance });
    };
    for (let i = 0; i < 4; i++) lamp(polar(4.6, (45 + i * 90) * DEG, JET_DECKS.main + 2.4), 0xffeedd, 15, 9);
    lamp(new THREE.Vector3(0, JET_DECKS.main + 1.6, 0), 0x62e8ff, 3, 5);
    lamp(new THREE.Vector3(0, JET_DECKS.cockpit + 1.1, 2.9), 0x9fdcff, 0.25, 4);
    // under the hull, where one steps into the beam
    for (const s of [-1, 1]) {
      this.spots.push(new THREE.Vector3(s * 4, LEG - 0.9, 2));
      this.lights.push({ deck: 0, position: new THREE.Vector3(), color: 0xffe2b8, intensity: 16, distance: 13 });
    }
  }

  private cockpit(c: Ctx): void {
    const { b, M } = c;
    const y = JET_DECKS.cockpit;
    const r = D * 0.5 * 0.285;
    b.add(floorDisc(r * 1.03, y, 0.1, [{ kind: "circle", x: 0, z: 0, r: HOLE }], 64), M.trim, undefined, { uv: "world" });
    floorRing(c, HOLE + 0.09, y + 0.004, 0.05, M.lightCyan);
    // a low coaming round the dome's foot, with a light line
    b.add(arcSlab(r - 0.16, r - 0.03, 0, TAU, y, y + 0.34, 64), M.gunmetal, undefined, K);
    b.add(arcSlab(r - 0.175, r - 0.16, 0, TAU, y + 0.27, y + 0.29, 64), M.lightCool, undefined, K);
    seat(c, 0, y, PILOT.z, 0, { command: true });
    // set low, so the pilot looks over its displays
    console_(c, 0, y - 0.32, PILOT.z + 1.1, Math.PI, { w: 1.9, variant: 2, bare: true });
    b.add(rounded(1.88, 0.46, 0.05, 0.02), M.gunmetal, transform(0, y + 0.8, PILOT.z + 1.42, Math.PI, -0.16), K);
    for (const s of [-1, 1]) b.add(rounded(0.08, 0.2, 0.05, 0.015), M.gunmetal, transform(s * 0.6, y + 0.55, PILOT.z + 1.42), K);
    for (const s of [-1, 1]) {
      const a = s * 112 * DEG;
      const p = polar(2.15, a, y);
      const q = polar(3.2, a, y);
      seat(c, p.x, y, p.z, a);
      console_(c, q.x, y, q.z, a + Math.PI, { w: 1.6, variant: s > 0 ? 4 : 6 });
    }
    // thrust lever and stick at the pilot's hands
    for (const s of [-1, 1]) {
      b.add(rounded(0.12, 0.05, 0.3, 0.02), M.gunmetal, transform(s * 0.43, y + 0.68, PILOT.z + 0.24), K);
      b.rod(M.chrome, new THREE.Vector3(s * 0.43, y + 0.7, PILOT.z + 0.3), new THREE.Vector3(s * 0.43, y + 0.83, PILOT.z + 0.33), 0.012, { segments: 10 });
      b.add(rounded(0.05, 0.1, 0.05, 0.02), M.rubber, transform(s * 0.43, y + 0.86, PILOT.z + 0.335, 0, 0.25), K);
    }
  }

  private mainDeck(c: Ctx): void {
    const { b, M, kit } = c;
    const y = JET_DECKS.main;
    const { r, h } = ROOM;
    const top = y + h;
    const tube = (y0: number, y1: number) => {
      b.add(arcSlab(HOLE, HOLE + 0.12, 0, TAU, y0, y1, 48), M.wall, undefined, { uv: "world" });
      for (let v = y0 + 0.4; v < y1 - 0.2; v += 0.8) b.add(arcSlab(HOLE - 0.012, HOLE + 0.01, 0, TAU, v, v + 0.03, 48), M.lightCyan, undefined, K);
    };
    tube(LEG - 0.55, y - 0.02);
    tube(top + 0.02, JET_DECKS.cockpit - 0.1);
    b.add(floorDisc(r + 0.1, y, 0.14, [{ kind: "circle", x: 0, z: 0, r: HOLE }], 72), M.deck, undefined, { uv: "world" });
    b.add(floorDisc(r + 0.1, top + 0.12, 0.12, [{ kind: "circle", x: 0, z: 0, r: HOLE }], 72), M.ceiling, undefined, { uv: "world" });
    // the wall: panels to shoulder height, a darker band, ribs that follow the hull's frames
    b.add(flip(new THREE.CylinderGeometry(r, r, h, 72, 1, true)), M.wall, transform(0, y + h / 2, 0), { uv: "world", uvScale: 4.8 });
    b.add(arcSlab(r - 0.05, r + 0.02, 0, TAU, y, y + 0.16, 72), M.gunmetal, undefined, K);
    b.add(arcSlab(r - 0.055, r - 0.04, 0, TAU, y + 0.17, y + 0.185, 72), M.lightCool, undefined, K);
    b.add(arcSlab(r - 0.14, r + 0.02, 0, TAU, top - 0.22, top, 72), M.gunmetal, undefined, K);
    b.add(arcSlab(r - 0.152, r - 0.138, 0, TAU, top - 0.13, top - 0.1, 72), M.lightWarm, undefined, K);
    for (let i = 0; i < 12; i++) {
      const p = polar(r - 0.07, (i + 0.5) * 30 * DEG, y);
      b.add(rounded(0.2, h, 0.16, 0.05), M.shell, transform(p.x, y + h / 2, p.z, (i + 0.5) * 30 * DEG), { uv: "keep" });
    }
    ceilingRing(c, 4.4, top, 0.24, M.lightWarm);
    ceilingRing(c, 1.75, top, 0.1, M.lightCyan);
    floorRing(c, HOLE + 0.14, y + 0.004, 0.08, M.lightCyan);
    floorRing(c, HOLE + 0.5, y + 0.004, 0.06, M.paintYellow);

    const on = (a: number, rr: number, fn: (x: number, z: number, ry: number) => void) => {
      const p = polar(rr, a * DEG);
      fn(p.x, p.z, a * DEG + Math.PI);
    };
    // port side: two two-tier bunks with lockers between them
    on(-60, 6.75, (x, z, ry) => bunk(c, x, y, z, ry));
    on(-90, 6.75, (x, z, ry) => bunk(c, x, y, z, ry));
    for (const a of [-72, -78]) on(a, 7.18, (x, z, ry) => locker(c, x, y, z, ry, 0.62));
    // starboard: the mess corner
    on(82, 5.4, (x, z) => {
      table(c, x, y, z, 82 * DEG, 1.7, 0.9);
      for (const [dx, dz] of [[-0.5, 0.85], [0.5, 0.85], [-0.5, -0.85], [0.5, -0.85]]) {
        const p = new THREE.Vector3(dx, 0, dz).applyAxisAngle(new THREE.Vector3(0, 1, 0), 82 * DEG);
        stool(c, x + p.x, y, z + p.z);
      }
    });
    for (const a of [58, 64, 70]) on(a, 7.15, (x, z, ry) => locker(c, x, y, z, ry, 0.7));
    on(90, r - 0.06, (x, z, ry) => wallScreen(c, transform(x, y + 1.6, z, ry), 1.7, 0.95, 5));
    // ahead: navigation and hyper-radio, at the wall under a wide screen
    for (const [a, v] of [[-15, 3], [15, 7]] as const) {
      on(a, 6.7, (x, z, ry) => console_(c, x, y, z, ry, { w: 1.7, variant: v, tall: true }));
      on(a, 5.65, (x, z, ry) => seat(c, x, y, z, ry + Math.PI));
      on(a, r - 0.06, (x, z, ry) => wallScreen(c, transform(x, y + 2.0, z, ry), 1.6, 0.62, v + 9));
    }
    // astern: the Kalup converter lying across, its feed tanks and coolant lines
    const kz = -5.55;
    b.add(new THREE.CylinderGeometry(0.72, 0.72, 2.5, 40), M.steel, transform(0, y + 1.12, kz, 0, 0, Math.PI / 2), { uv: "keep" });
    for (const x of [-1.25, -0.62, 0, 0.62, 1.25]) {
      b.add(new THREE.TorusGeometry(0.76, 0.065, 12, 48), Math.abs(x) > 1 ? M.gunmetal : M.copper, transform(x, y + 1.12, kz, Math.PI / 2), K);
    }
    for (const x of [-0.31, 0.31, -0.93, 0.93]) b.add(new THREE.CylinderGeometry(0.735, 0.735, 0.1, 48, 1, true), M.lightBlue, transform(x, y + 1.12, kz, 0, 0, Math.PI / 2), K);
    for (const s of [-1, 1]) {
      b.sphere(M.gunmetal, 0.7, s * 1.3, y + 1.12, kz, { segments: 32, scale: [0.42, 1, 1] });
      b.add(rounded(0.36, 0.5, 1.2, 0.05), M.gunmetal, transform(s * 0.9, y + 0.25, kz), { uv: "keep" });
      const t = polar(6.55, (180 + s * 34) * DEG, y);
      tank(c, t.x, y, t.z, 0.46, 2.25, M.shell, M.lightCyan);
      pipe(c, [new THREE.Vector3(s * 1.55, y + 1.12, kz), new THREE.Vector3(s * 2.3, y + 1.12, kz), new THREE.Vector3(s * 2.3, y + 1.9, kz), new THREE.Vector3(t.x, y + 1.9, t.z)], 0.07, M.copper);
      pipe(c, [new THREE.Vector3(s * 0.4, y + 1.8, kz), new THREE.Vector3(s * 0.4, top, kz)], 0.09, M.steel);
      b.at(0, y, 0, 0, () => b.rod(M.chrome, new THREE.Vector3(s * 1.8, 0.95, kz + 1.15), new THREE.Vector3(0, 0.95, kz + 1.15), 0.025, { segments: 12 }));
      b.block(M.chrome, 0.05, 0.95, 0.05, s * 1.8, y, kz + 1.15, 0, { uv: "keep" });
    }
    kit.signs.plate(b, "KALUP-KONVERTER", "Linear drive", transform(0, y + 2.35, -r + 0.1), 1.5, "door");
    on(122, 6.8, (x, z, ry) => crate(c, x, y, z, ry, 1.1, 0.8, 0.8));
    on(-122, 6.85, (x, z, ry) => locker(c, x, y, z, ry, 0.8));
  }

  /** Adds the ship to the solid world where it stands, or takes it out. */
  stand(world: CollisionWorld | null): void {
    if (!world) return;
    this.object.updateMatrixWorld(true);
    world.add("jet", this.solid.clone().applyMatrix4(this.object.matrixWorld));
    this.shaft.x = this.object.position.x;
    this.shaft.z = this.object.position.z;
    const y = this.object.position.y;
    [JET_DECKS.ground, JET_DECKS.main, JET_DECKS.cockpit].forEach((h, i) => (this.shaft.stops[i]!.y = y + h));
    this.shaft.radius = FIELD;
    this.standing = true;
  }
  leave(world: CollisionWorld): void {
    world.remove("jet");
    this.shaft.radius = 0;
    this.standing = false;
  }

  /** A point of the ship in the scene. */
  point(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, y, z).applyQuaternion(this.object.quaternion).add(this.object.position);
  }

  /** Which deck a point in the scene is on: null when it is outside the ship. */
  deckAt(p: THREE.Vector3): "main" | "cockpit" | "shaft" | null {
    const q = _v.copy(p).sub(this.object.position).applyQuaternion(_q.copy(this.object.quaternion).invert());
    const r = Math.hypot(q.x, q.z);
    if (r < HOLE && q.y > LEG - 0.6 && q.y < JET_DECKS.cockpit - 0.2 && !(q.y > JET_DECKS.main - 0.3 && q.y < JET_DECKS.main + 1)) return "shaft";
    if (q.y > JET_DECKS.cockpit - 0.3 && q.y < JET_DECKS.cockpit + 3.4 && r < 4.4) return "cockpit";
    if (q.y > JET_DECKS.main - 0.3 && q.y < JET_DECKS.main + ROOM.h && r < ROOM.r + 0.1) return "main";
    return null;
  }

  /** @param aim the way the exhaust goes, in the ship's axes */
  update(dt: number, eye: THREE.Vector3, gear: number, aim: THREE.Vector3, rider: { y: number; flow: number; active: number } | null): void {
    const near = eye.distanceTo(this.object.position) < 26;
    this.inside.visible = near && this.standing;
    this.legs.visible = gear > 0.02;
    this.legs.scale.y = Math.max(0.02, gear);
    // from inside the dome all but vanishes, or it would veil the stars
    const within = eye.distanceTo(this.point(0, JET_DECKS.cockpit, 0, _v)) < 4.2;
    if (this.glass) {
      this.glass.opacity = within ? 0.035 : 0.26;
      this.glass.specularIntensity = within ? 0.08 : 1;
      this.glass.envMapIntensity = within ? 0.5 : 2.2;
    }
    this.beam.mesh.visible = this.standing;
    this.beam.update(dt, rider ? rider.flow : 0.25, rider ? rider.y - this.object.position.y : 0, rider ? rider.active : 0);
    const u = this.glow.uniforms;
    u.uTime!.value += dt;
    u.uPush!.value += (this.thrust - u.uPush!.value) * Math.min(1, dt * 3);
    if (aim.lengthSq() > 1e-6) u.uAim!.value.lerp(_v.copy(aim).setY(0).normalize(), Math.min(1, dt * 4));
    this.plume.visible = u.uPush!.value > 0.01;
    this.spots.forEach((p, i) => this.point(p.x, p.y, p.z, this.lights[i]!.position));
  }
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
