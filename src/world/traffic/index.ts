import * as THREE from "three";
import { DEG, TAU, arcSlab, transform } from "../../engine/builder";
import { radialSpot } from "../../engine/textures";
import { FRAME_INV, LOCK, toWorld } from "../giant/layout";
import type { Ctx } from "../props";
import { Fleet } from "./fleet";
import { pose } from "./fleet";
import { type Body, type Job, Vehicle, type VehicleSpec } from "./ground";
import { JET_TIMES, JetPad } from "./jets";
import { TRAILER, cargoBox, fuelBowser, gleiter, jetParts, model, platform, sphereClearance, sphereShip, sphereShipLegs, trailer, tug } from "./models";
import { Path } from "./path";
import { paintRoads, stand } from "./roads";
import { AirLanes, SphereShip } from "./sky";
import { stagingSlot } from "./robots";
import { serviceCar } from "../vehicles";

/** The two pads where Space-Jets come and go, and the fields of the big ships far off. */
export const PADS = [
  { id: "pad1", x: 125, z: -25, heading: -90 * DEG, phase: 12, inDir: 70 * DEG, outDir: 150 * DEG },
  { id: "pad2", x: -120, z: -35, heading: 90 * DEG, phase: 125, inDir: -100 * DEG, outDir: -30 * DEG },
];
const SHIP_FIELDS = { a: new THREE.Vector3(650, 0, -420), b: new THREE.Vector3(-380, 0, 480), c: new THREE.Vector3(480, 0, 650), d: new THREE.Vector3(-860, 0, 120) };
/** Size the sphere ship model is built at; the ships are drawn scaled from it. */
const SHIP_MODEL = 100;
const JET_D = 30;
const DEPOT = { x0: 46, x1: 94, z0: -176, z1: -140, h: 11, door0: 61, door1: 79, doorH: 7.5 };

/** Static parts that belong to the traffic: road paint, the depot hall, pads and far fields. */
export function buildTrafficStatics(c: Ctx): void {
  const { b, M } = c;
  paintRoads(c);
  // the depot hall where the port's vehicles come from and go back to
  const { x0, x1, z0, z1, h, door0, door1, doorH } = DEPOT;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  b.block(M.white, x1 - x0, h, 0.6, cx, 0, z0, 0, { uvScale: 8 });
  for (const x of [x0, x1]) b.block(M.white, 0.6, h, z1 - z0, x, 0, cz, 0, { uvScale: 8 });
  b.block(M.white, door0 - x0, h, 0.6, (x0 + door0) / 2, 0, z1, 0, { uvScale: 8 });
  b.block(M.white, x1 - door1, h, 0.6, (x1 + door1) / 2, 0, z1, 0, { uvScale: 8 });
  b.block(M.white, door1 - door0, h - doorH, 0.6, cx, doorH, z1, 0, { uvScale: 8 });
  // roof with a soft edge and an orange band, as on the terminal
  b.block(M.white, x1 - x0 + 1.6, 0.8, z1 - z0 + 1.6, cx, h, cz, 0, { collide: false, uvScale: 8 });
  b.block(M.paintOrange, x1 - x0 + 1.64, 0.3, z1 - z0 + 1.64, cx, h - 0.6, cz, 0, { collide: false });
  b.block(M.trim, x1 - x0 - 1, 0.04, z1 - z0 - 1, cx, h - 0.06, cz, 0, { collide: false });
  // the facades: a glazed band under the roof, slim pilasters, an office bay with a stair beside the door
  for (const [fx, fz, len, yaw] of [
    [cx, z1 + 0.32, x1 - x0, 0],
    [cx, z0 - 0.32, x1 - x0, Math.PI],
    [x0 - 0.32, cz, z1 - z0, -Math.PI / 2],
    [x1 + 0.32, cz, z1 - z0, Math.PI / 2],
  ] as const) {
    b.at(fx, 0, fz, yaw, () => {
      b.block(M.glassDark, len - 1.6, 1.5, 0.08, 0, h - 2.6, 0, 0, { collide: false, uv: "keep" });
      for (let s = -len / 2 + 0.8; s <= len / 2 - 0.7; s += 3) b.block(M.white, 0.35, 1.7, 0.2, s, h - 2.7, 0.04, 0, { collide: false });
      for (let s = -len / 2 + 4; s < len / 2 - 2; s += 8) b.block(M.white, 0.6, h - 0.1, 0.35, s, 0, 0.1, 0, { collide: false });
      b.block(M.trim, len, 0.25, 0.12, 0, 0.0, 0.06, 0, { collide: false });
    });
  }
  b.block(M.white, 9, 6.5, 6, x0 + 6, 0, z1 + 3.2, 0);
  b.block(M.glassDark, 7.6, 2.2, 0.1, x0 + 6, 3.4, z1 + 6.24, 0, { collide: false, uv: "keep" });
  b.block(M.glassDark, 1.4, 2.3, 0.1, x0 + 8.5, 0.1, z1 + 6.24, 0, { collide: false, uv: "keep" });
  b.block(M.paintOrange, 9.04, 0.3, 6.04, x0 + 6, 5.9, z1 + 3.2, 0, { collide: false });
  // roof units: ventilation boxes and an antenna
  for (const [rx, rz] of [[x0 + 8, cz - 6], [x0 + 16, cz + 4], [x1 - 10, cz - 2]] as const) {
    b.block(M.hullDark, 4, 1.4, 3, rx, h + 0.8, rz, 0, { collide: false, uvScale: 2 });
    b.cyl(M.trim, 0.9, 0.9, 0.3, rx, h + 2.2, rz, { collide: false, segments: 20 });
  }
  b.cyl(M.white, 0.08, 0.14, 6, x1 - 4, h + 0.8, z0 + 4, { collide: false, segments: 10 });
  b.sphere(M.lightRed, 0.22, x1 - 4, h + 6.9, z0 + 4, { collide: false, segments: 10 });
  // inside: a dark floor, light strips in the ceiling, a back wall of service bays
  b.block(M.hangarDeck, x1 - x0 - 0.6, 0.03, z1 - z0 - 0.6, cx, 0, cz, 0, { collide: false, uvScale: 4 });
  for (let x = x0 + 4; x < x1 - 2; x += 6) b.block(M.lightCool, 0.3, 0.06, z1 - z0 - 6, x, h - 0.2, cz, 0, { collide: false, uv: "keep" });
  for (let x = x0 + 3; x < x1 - 3; x += 7) b.block(M.wallBlue, 5.6, 5, 0.3, x + 2.8, 0, z0 + 0.5, 0, { collide: false, uvScale: 2 });
  // door frame with hazard stripes, lamps over it and the hall's name
  for (const x of [door0, door1]) b.block(M.hazard, 0.7, doorH, 0.7, x, 0, z1 + 0.1, 0, { collide: false });
  b.block(M.lightWarm, door1 - door0 - 2, 0.2, 0.3, cx, doorH + 0.35, z1 + 0.35, 0, { collide: false, uv: "keep" });
  c.kit.signs.plate(b, "FAHRZEUGHOF  ·  DEPOT 3", "Bodendienst · Antigrav-Transport", transform(cx, doorH + 1.9, z1 + 0.32), 10, "deck");
  // the doorway is closed to walkers by a faint field, vehicles pass through it
  b.collider(new THREE.BoxGeometry(door1 - door0, doorH, 0.4), transform(cx, doorH / 2, z1));
  const curtain = new THREE.Mesh(
    new THREE.PlaneGeometry(door1 - door0, doorH),
    new THREE.MeshBasicMaterial({ color: "#5ff3ff", transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  curtain.position.set(cx, doorH / 2, z1 + 0.05);
  b.extra(curtain);
  // the Space-Jets' pads: a yellow ring, a white ring and a big painted number
  for (const p of PADS) {
    b.at(p.x, 0, p.z, 0, () => {
      b.add(arcSlab(21.8, 22.2, 0, TAU, 0.004, 0.016, 96), M.paintYellow, undefined, { collide: false });
      b.add(arcSlab(23.6, 23.72, 0, TAU, 0.004, 0.016, 96), M.paintWhite, undefined, { collide: false });
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        b.add(new THREE.BoxGeometry(0.3, 0.012, 3), M.paintYellow, transform(Math.sin(a) * 18.5, 0.012, Math.cos(a) * 18.5, a), { collide: false });
      }
      // touchdown marks for the legs
      for (let i = 0; i < 4; i++) {
        const a = p.heading + 45 * DEG + i * 90 * DEG;
        const r = JET_D * 0.32;
        b.add(arcSlab(1.2, 1.45, 0, TAU, 0.004, 0.016, 32), M.paintWhite, transform(Math.sin(a) * r, 0, Math.cos(a) * r), { collide: false });
      }
    });
    // lamps round the pad that are lit while a ship comes in
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12 + 15 * DEG;
      b.cyl(M.trim, 0.16, 0.2, 0.3, p.x + Math.sin(a) * 24.6, 0, p.z + Math.cos(a) * 24.6, { segments: 10 });
      b.cyl(M.lightAmber, 0.14, 0.14, 0.08, p.x + Math.sin(a) * 24.6, 0.3, p.z + Math.cos(a) * 24.6, { collide: false, segments: 10 });
    }
  }
  // fields of the big ships, far off: lit rings round a pad of darker plates
  for (const [f, r] of [
    [SHIP_FIELDS.a, 130],
    [SHIP_FIELDS.b, 130],
    [SHIP_FIELDS.c, 75],
    [SHIP_FIELDS.d, 75],
  ] as const) {
    b.at(f.x, 0, f.z, 0, () => {
      b.add(arcSlab(r - 1.2, r, 0, TAU, 0.004, 0.02, 128), M.paintYellow, undefined, { collide: false });
      b.add(arcSlab(r + 4, r + 4.5, 0, TAU, 0.004, 0.02, 128), M.paintWhite, undefined, { collide: false });
      for (let i = 0; i < 24; i++) {
        const a = (i * TAU) / 24;
        b.block(M.lightAmber, 1.2, 0.3, 1.2, Math.sin(a) * (r + 2.2), 0, Math.cos(a) * (r + 2.2), a, { collide: false, uv: "keep" });
      }
    });
  }
}

/** The glow of the field emitters under a hovering ship: a soft cyan disc. */
function liftGlow(radius: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48),
    new THREE.MeshBasicMaterial({ map: radialSpot("rgba(150,245,255,1)", "rgba(40,160,255,0)"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, side: THREE.DoubleSide }),
  );
  m.renderOrder = 7;
  return m;
}

/** The glow of a big ship in flight: its ring of engines and the field under its pole. */
function shipGlow(d: number): THREE.Group {
  const g = new THREE.Group();
  const R = d / 2;
  const disc = liftGlow(R * 0.62);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = -R * 0.02;
  disc.userData.glow = 0.75;
  g.add(disc);
  const glowTex = radialSpot("rgba(255,200,130,1)", "rgba(255,120,40,0)");
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * (TAU / n);
    // a glowing plume at each nozzle, seen from any side (two crossed planes)
    const s = new THREE.Group();
    for (const turn of [0, Math.PI / 2]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.34, R * 0.2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      q.rotation.x = turn;
      q.userData.glow = 0.9;
      s.add(q);
    }
    s.position.set(Math.sin(a) * R * 1.14, R, Math.cos(a) * R * 1.14);
    s.rotation.y = a + Math.PI / 2;
    g.add(s);
  }
  g.traverse((n) => (n.frustumCulled = false));
  return g;
}

/** The cargo work at the Korvette, shared by the train and the robots. */
export interface CargoState {
  tug: Vehicle;
  /** Which of the train's six box places hold a box. */
  present: boolean[];
  /** Box places a robot is on its way to. */
  claims: Set<number>;
  /** Boxes put down at the foot of the ramp, waiting to go aboard. */
  staging: number;
  /** Boxes on their way to the staging row, and taken from it but not yet lifted. */
  puts: number;
  takes: number;
}

/**
 * Everything that moves on and over the port apart from the player: ground vehicles on their
 * rosters, Space-Jets at two pads, cargo platforms to the TERRANIA, Gleiter on the air lanes,
 * big ships lifting off and landing far off. Robots are added later (`robots.ts`), once the
 * character pack is loaded.
 */
export class Traffic {
  readonly object = new THREE.Group();
  readonly vehicles: Vehicle[] = [];
  readonly pads: JetPad[] = [];
  readonly cargo: CargoState;
  /** Circles of everything on the ground this frame (vehicles, robots, the player). */
  readonly bodies: Body[] = [];
  /** Robots and others register their circles here each frame. */
  readonly extraBodies: (() => Body[])[] = [];
  readonly boxes: Fleet[];
  /** Boxes carried by robots this frame (world matrices). */
  readonly carried: THREE.Matrix4[] = [];
  time = 0;
  private readonly fleets: Fleet[] = [];
  private readonly jet: { body: Fleet; gear: Fleet; ramp: Fleet };
  private readonly jetGlows: THREE.Mesh[] = [];
  private readonly platforms: { s: number }[] = [];
  private readonly platformPath: Path;
  private readonly platformFleets: { loaded: Fleet; empty: Fleet };
  readonly ships: SphereShip[] = [];
  private readonly shipFleets: { hull: Fleet; legs: Fleet };
  private readonly shipGlows: THREE.Group[] = [];
  private readonly air: AirLanes;
  private readonly gleiter: Fleet[];
  private readonly reservations = new Map<string, Vehicle>();

  constructor(c: Ctx) {
    this.object.name = "traffic";
    const add = (f: Fleet) => {
      this.fleets.push(f);
      this.object.add(f.object);
      return f;
    };
    const car = add(new Fleet("car", model(c, "car", (cc) => serviceCar(cc)), 4));
    const carLong = add(new Fleet("carLong", model(c, "carLong", (cc) => serviceCar(cc, true)), 4));
    const tugF = add(new Fleet("tug", model(c, "tug", tug), 2));
    const trailerF = add(new Fleet("trailer", model(c, "trailer", trailer), 4));
    const bowserF = add(new Fleet("bowser", model(c, "bowser", fuelBowser), 3));
    this.boxes = [c.M.crate, c.M.crateBlue, c.M.crateOrange].map((m, i) => add(new Fleet(`box${i}`, model(c, "box", (cc) => cargoBox(cc, m)), 24)));
    const parts = jetParts(c, JET_D);
    this.jet = { body: add(new Fleet("jetBody", parts.body, 2)), gear: add(new Fleet("jetGear", parts.gear, 2)), ramp: add(new Fleet("jetRamp", parts.ramp, 2)) };
    this.platformFleets = { loaded: add(new Fleet("platformLoaded", model(c, "platform", (cc) => platform(cc, true)), 6)), empty: add(new Fleet("platformEmpty", model(c, "platformEmpty", (cc) => platform(cc, false)), 6)) };
    this.shipFleets = {
      hull: add(new Fleet("shipHull", model(c, "ship", (cc) => sphereShip(cc, SHIP_MODEL)), 4)),
      legs: add(new Fleet("shipLegs", model(c, "shipLegs", (cc) => sphereShipLegs(cc, SHIP_MODEL)), 4)),
    };
    const paints = ["#e9ecee", "#245ea8", "#c96a1e"].map((col) => new THREE.MeshStandardMaterial({ name: "gleiterPaint", color: col, roughness: 0.25, metalness: 0.35 }));
    this.gleiter = paints.map((p, i) => add(new Fleet(`gleiter${i}`, model(c, "gleiter", (cc) => gleiter(cc, p)), 24, { castShadow: false })));

    // --- the ground vehicles and their rosters
    const spec = (fleet: Fleet, front: number, rear: number, halfWidth: number, maxSpeed: number, trailers?: VehicleSpec["trailers"]): VehicleSpec => ({ fleet, front, rear, halfWidth, maxSpeed, trailers });
    const free = (id: string, v: Vehicle) => {
      const r = this.reservations.get(id);
      return !r || r === v;
    };
    const go = (v: Vehicle, id: string, dwell: number, until?: () => boolean): Job | null => {
      if (!free(id, v)) return null;
      this.reservations.delete(v.at.id);
      if (!stand(id).hidden) this.reservations.set(id, v);
      return { to: stand(id), dwell, until };
    };
    /** A roster round a list of stands, skipping any that is taken. */
    const rounds = (stops: [string, number][]) => {
      let i = 0;
      return (v: Vehicle): Job | null => {
        for (let k = 0; k < stops.length; k++) {
          const [id, dwell] = stops[(i + k) % stops.length]!;
          if (id === v.at.id) continue;
          const job = go(v, id, dwell);
          if (job) {
            i = (i + k + 1) % stops.length;
            return job;
          }
        }
        return null;
      };
    };
    const place = (v: Vehicle, id: string) => {
      if (!stand(id).hidden) this.reservations.set(id, v);
      this.vehicles.push(v);
      return v;
    };
    place(new Vehicle(spec(car, 1.75, 1.75, 0.9, 9), stand("kerb"), rounds([["sj7", 30], ["depot", 20], ["sj3", 40], ["south", 25], ["kerb", 20]])), "kerb");
    place(new Vehicle(spec(car, 1.75, 1.75, 0.9, 9), stand("sj12"), rounds([["kerb", 15], ["depot", 30], ["south", 30], ["sj12", 35]])), "sj12");
    place(new Vehicle(spec(carLong, 2.75, 2.75, 0.9, 7.5), stand("sj3"), rounds([["depot", 25], ["sj7", 30], ["sj12", 30], ["sj3", 45]])), "sj3");
    place(new Vehicle(spec(carLong, 2.75, 2.75, 0.9, 7.5), stand("depot"), rounds([["south", 30], ["kerb", 25], ["depot", 40]])), "depot");

    // the cargo train: from the depot to the Korvette's ramp, where the robots unload it
    const train = place(
      new Vehicle(spec(tugF, 3.5, 0.2, 0.95, 5.5, [{ fleet: trailerF, length: TRAILER.length }, { fleet: trailerF, length: TRAILER.length }]), stand("depot"), (v) => {
        if (v.at.id === "depot") return go(v, "cargo", 6, () => !this.cargo.present.some((p) => p) && this.cargo.claims.size === 0);
        return go(v, "depot", 30);
      }),
      "depot",
    );
    this.cargo = { tug: train, present: [true, true, true, true, true, true], claims: new Set(), staging: 3, puts: 0, takes: 0 };

    // the pads and their fuel bowsers
    for (const p of PADS) {
      const pad = new JetPad(new THREE.Vector3(p.x, 0, p.z), p.heading, JET_D, p.phase, p.inDir, p.outDir);
      this.pads.push(pad);
      const glow = liftGlow(JET_D * 0.42);
      glow.visible = false;
      this.jetGlows.push(glow);
      this.object.add(glow);
      const T = JET_TIMES;
      const bowser = place(
        new Vehicle(spec(bowserF, 6, 4.3, 1.15, 7.5), stand("depot"), (v) => {
          if (v.at.id === "depot") {
            // out as soon as the jet stands, unless it would be leaving again before the bowser got there
            if (pad.t > 8 && pad.t < T.touch + 25) return go(v, p.id, 10, () => pad.t > T.lift - 24);
            return null;
          }
          return go(v, "depot", 10);
        }),
        "depot",
      );
      pad.update(0, 0);
      if (pad.landed && pad.t < T.lift - 40) {
        // the game starts while this jet is being fuelled: the bowser is already there
        const st = stand(p.id);
        bowser.at = st;
        bowser.position.copy(st.pos);
        bowser.yaw = st.yaw;
        bowser.hidden = false;
        bowser.job = { to: st, dwell: 0, until: () => !pad.landed || pad.t > T.lift - 24 };
        this.reservations.set(p.id, bowser);
      }
    }

    // antigravity platforms: out of the depot, up the TERRANIA's ramp into its lock, and back
    const L = (x: number, y: number, z: number) => toWorld(x, y, z);
    const rampY = (z: number) => LOCK.y * (1 - (z - LOCK.rOut) / (LOCK.rampEnd - LOCK.rOut));
    const hover = 1.6;
    const loop = [
      new THREE.Vector3(66, hover, -152),
      new THREE.Vector3(66, hover, -132),
      new THREE.Vector3(50, hover, -118),
      L(16, hover, 340),
      L(10, hover, 200),
      L(8, hover, 130),
      L(8, hover, LOCK.rampEnd + 2),
      L(8, rampY(LOCK.rampEnd - 10) + hover, LOCK.rampEnd - 10),
      L(8, rampY(LOCK.rOut + 6) + hover, LOCK.rOut + 6),
      L(8, LOCK.y + hover, LOCK.rOut - 6),
      L(0, LOCK.y + hover, 28),
      L(-8, LOCK.y + hover, LOCK.rOut - 6),
      L(-8, rampY(LOCK.rOut + 6) + hover, LOCK.rOut + 6),
      L(-8, rampY(LOCK.rampEnd - 10) + hover, LOCK.rampEnd - 10),
      L(-8, hover, LOCK.rampEnd + 2),
      L(-9, hover, 200),
      L(-8, 7.5, 262),
      L(4, 7.5, 290),
      L(18, 7.5, 312),
      L(30, hover, 345),
      new THREE.Vector3(80, hover, -112),
      new THREE.Vector3(73, hover, -128),
      new THREE.Vector3(73, hover, -146),
      new THREE.Vector3(70, hover, -160),
      new THREE.Vector3(66, hover, -152),
    ];
    this.platformPath = new Path(loop, 14, 1.2);
    for (let i = 0; i < 4; i++) this.platforms.push({ s: (i / 4) * this.platformPath.length });

    // big ships: a heavy cruiser and a light cruiser shuttling between the far fields, low over the port
    const f = SHIP_FIELDS;
    this.ships.push(new SphereShip(200, sphereClearance(200), f.a, f.b, [new THREE.Vector3(330, 210, -280), new THREE.Vector3(60, 190, -70), new THREE.Vector3(-200, 200, 200)], 95));
    this.ships.push(new SphereShip(100, sphereClearance(100), f.c, f.d, [new THREE.Vector3(250, 240, 380), new THREE.Vector3(-200, 260, 260), new THREE.Vector3(-640, 220, 160)], 300, 90));
    for (const s of this.ships) {
      const g = shipGlow(SHIP_MODEL);
      this.shipGlows.push(g);
      this.object.add(g);
      void s;
    }
    this.air = new AirLanes(9);
  }

  /**
   * Moves everything on by dt. `player` is where the player stands (vehicles stop for them);
   * the player is pushed out of anything that drives into them.
   */
  update(dt: number, player: THREE.Vector3): void {
    this.time += dt;
    const t = this.time;
    // who stands where this frame
    const bodies = this.bodies;
    bodies.length = 0;
    for (const v of this.vehicles) v.bodies(bodies);
    for (const extra of this.extraBodies) for (const b of extra()) bodies.push(b);
    if (player.y < 1.5) bodies.push({ x: player.x, z: player.z, r: 0.45, owner: null });
    for (const p of this.pads) p.update(t, dt);
    for (const v of this.vehicles) {
      // the train is loaded again in the depot
      if (v === this.cargo.tug && v.at.id === "depot" && !v.path) this.cargo.present.fill(true);
      v.update(dt, bodies);
    }
    // keep the player out of vehicles
    if (player.y < 3) {
      for (const b of bodies) {
        if (!b.owner) continue;
        const dx = player.x - b.x;
        const dz = player.z - b.z;
        const d = Math.hypot(dx, dz);
        const min = b.r + 0.32;
        if (d < min && d > 1e-4) {
          player.x = b.x + (dx / d) * min;
          player.z = b.z + (dz / d) * min;
        }
      }
    }
    for (const pl of this.platforms) {
      // a platform waits while something stands in its way
      const p = this.platformPath.at(pl.s);
      const yaw = this.platformPath.heading(pl.s);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      let blocked = false;
      if (p.y < 4) {
        for (const b of bodies) {
          const dx = b.x - p.x;
          const dz = b.z - p.z;
          const f = dx * fx + dz * fz;
          if (f > 0 && f < 9 && Math.abs(dx * fz - dz * fx) < 2.2 + b.r) blocked = true;
        }
      }
      if (!blocked) pl.s = (pl.s + dt * Math.min(8, this.platformPath.speedLimit(pl.s))) % this.platformPath.length;
    }
    this.draw(t);
  }

  private draw(t: number): void {
    for (const f of this.fleets) f.begin();
    for (const v of this.vehicles) v.draw();
    const m = new THREE.Matrix4();
    // boxes on the train, at the staging stack and in the robots' hands
    let k = 0;
    const box = (mat: THREE.Matrix4) => this.boxes[k++ % 3]!.put(mat);
    const tg = this.cargo.tug;
    if (!tg.hidden) {
      for (let i = 0; i < 6; i++) {
        if (!this.cargo.present[i]) continue;
        const tr = tg.trailer(Math.floor(i / 3));
        const back = -TRAILER.slots[i % 3]!;
        box(pose(m, tr.eye.x - Math.sin(tr.yaw) * back, TRAILER.bed, tr.eye.z - Math.cos(tr.yaw) * back, tr.yaw + Math.PI / 2));
      }
    }
    k = 1;
    for (let i = 0; i < this.cargo.staging; i++) {
      const s = stagingSlot(i);
      box(pose(m, s.x, s.y, s.z, Math.PI / 2 + (i % 3) * 0.03));
    }
    for (const c of this.carried) box(c);
    this.carried.length = 0;
    // jets
    this.pads.forEach((p, i) => p.draw(this.jet, this.jetGlows[i]!));
    // platforms
    for (const pl of this.platforms) {
      const p = this.platformPath.at(pl.s);
      // inside the TERRANIA's lock drum or the depot hall: out of sight
      const lp = p.clone().applyMatrix4(FRAME_INV);
      if (Math.hypot(lp.x, lp.z) < LOCK.rOut - 0.5 && lp.y > 5) continue;
      if (p.x > DEPOT.x0 && p.x < DEPOT.x1 && p.z < DEPOT.z1 - 1) continue;
      const yaw = this.platformPath.heading(pl.s, 3);
      const ahead = this.platformPath.at(pl.s + 3);
      const behind = this.platformPath.at(pl.s - 3);
      const pitch = -Math.atan2(ahead.y - behind.y, 6);
      const bob = Math.sin(t * 1.3 + pl.s) * 0.05;
      const outbound = pl.s < this.platformPath.length * 0.48;
      (outbound ? this.platformFleets.loaded : this.platformFleets.empty).put(pose(m, p.x, p.y + bob, p.z, yaw, pitch));
    }
    // big ships
    this.ships.forEach((s, i) => {
      s.update(t);
      s.draw(this.shipFleets.hull, this.shipFleets.legs, SHIP_MODEL, this.shipGlows[i]!);
    });
    this.air.update(t, this.gleiter);
    for (const f of this.fleets) f.end();
  }
}
