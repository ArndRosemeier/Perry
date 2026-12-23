import * as THREE from "three";
import { type Muffle, type SourceHandle, sound } from "../engine/audio";
import type { Belt } from "../engine/belt";
import { OUTSIDE } from "../engine/cells";
import type { PlayerBody } from "../engine/player";
import { polar } from "../engine/builder";
import { GIANT, MAIN_SHAFT, STOPS, insideGiant, toWorld } from "./giant/layout";
import { DECKS, deckAt, insideHull } from "./korvette/layout";
import type { World } from "./build";
import type { Robot } from "./traffic/robots";
import { trafficSounds } from "./traffic/sounds";

/**
 * The soundscape of the port and the two ships: the air of each place (beds), the machines that
 * stand in it (positional loops), the antigrav shafts and the player's own steps.
 *
 * Spaces: "outside", "korvette:<deck>", "giant:<area>" (the big ship's areas as in its cells).
 * Sounds in a neighbouring space come through muffled; far apart ones not at all.
 */

const DEG = Math.PI / 180;

/** How a source in space `s` is heard from space `l`. */
export function muffle(s: string, l: string): Muffle {
  if (s === l) return { gain: 1, cutoff: 20000 };
  const [sk, sa] = s.split(":") as [string, string | undefined];
  const [lk, la] = l.split(":") as [string, string | undefined];
  if (sk === "korvette" && lk === "korvette") {
    const d = Math.abs(Number(sa) - Number(la));
    return d === 1 ? { gain: 0.22, cutoff: 380 } : d === 2 ? { gain: 0.07, cutoff: 260 } : { gain: 0, cutoff: 200 };
  }
  // the Korvette's lower decks open onto the apron by the ramp and the shaft's mouth
  if ((sk === "korvette" && lk === "outside") || (sk === "outside" && lk === "korvette")) {
    const deck = Number(sk === "korvette" ? sa : la);
    return deck <= 1 ? { gain: 0.45, cutoff: 1400 } : deck === 2 ? { gain: 0.12, cutoff: 500 } : { gain: 0.05, cutoff: 350 };
  }
  // the big ship's ground lock stands open to the apron
  if ((s === "giant:lock" && l === "outside") || (s === "outside" && l === "giant:lock")) return { gain: 0.6, cutoff: 2500 };
  if (sk === "giant" && lk === "giant") {
    // the shaft hears the lobby it stands at, and back; the engines' corridor joins Zentrale and engines
    if (sa === "shaft" || la === "shaft") return { gain: 0.25, cutoff: 900 };
    if ((sa === "zentrale" && la === "engines") || (sa === "engines" && la === "zentrale")) return { gain: 0.18, cutoff: 600 };
  }
  return { gain: 0, cutoff: 200 };
}

/** The space a point is in, given the big ship's cell it lies in (if any). */
export function spaceAt(world: World, p: THREE.Vector3, cell: string): string {
  if (cell !== OUTSIDE) return `giant:${world.giant.areaOf(cell)}`;
  if (insideGiant(p)) return "giant:lock";
  if (insideHull(p.x, p.y, p.z) && p.y > 2.6) {
    const d = deckAt(p.y) ?? DECKS.reduce((a, b) => (Math.abs(b.y - p.y) < Math.abs(a.y - p.y) ? b : a));
    return `korvette:${d.n}`;
  }
  return "outside";
}

/** What each space sounds like when nothing is near: bed name and level. */
const BEDS: Record<string, [string, number, number?][]> = {
  outside: [["spaceport", 1]],
  "jet:cockpit": [["interior", 0.45], ["console", 0.5]],
  "jet:main": [["interior", 0.8]],
  "jet:shaft": [["interior", 0.4]],
  "korvette:1": [["interior", 0.7], ["spaceport", 0.45, 1300]],
  "korvette:2": [["interior", 0.6], ["hall", 0.45]],
  "korvette:3": [["interior", 0.8]],
  "korvette:4": [["interior", 0.8], ["console", 0.55]],
  "korvette:5": [["interior", 0.9]],
  "korvette:6": [["interior", 0.7], ["hall", 0.3]],
  "giant:lock": [["hall", 0.7], ["spaceport", 0.5, 1800]],
  "giant:shaft": [["interior", 0.35], ["hall", 0.35]],
  "giant:jets": [["hall", 1], ["interior", 0.3]],
  "giant:boats": [["hall", 1], ["interior", 0.3]],
  "giant:kalup": [["hall", 0.55], ["interior", 0.3]],
  "giant:zentrale": [["interior", 0.8], ["console", 0.8]],
  "giant:engines": [["hall", 0.5], ["engines", 0.45]],
  "giant:fighters": [["hall", 1], ["interior", 0.3]],
  "giant:crew": [["interior", 1]],
  "giant:gun": [["hall", 0.6], ["interior", 0.3]],
};
const BED_VOLUME: Record<string, number> = { spaceport: 0.75, interior: 0.5, hall: 0.6, console: 0.35, engines: 0.7, field: 0.55, whoosh: 0.7 };

const STRIDE = { walk: 0.74, run: 1.18 };
const STEPS = { metal: ["step_metal_1", "step_metal_2", "step_metal_3", "step_metal_4"], concrete: ["step_concrete_1", "step_concrete_2", "step_concrete_3", "step_concrete_4"] };

export interface Soundscape {
  /** Once a frame, after the player and camera have moved. `elsewhere` names a space that is not part of the port (the Space-Jet, another world). */
  update(dt: number, camera: THREE.Camera, body: PlayerBody, elsewhere?: string | null): void;
}

export function createSoundscape(world: World, robots: () => readonly Robot[] = () => []): Soundscape {
  sound.muffle = muffle;
  const traffic = trafficSounds(world.traffic, robots);
  const cells = world.giant.cells;
  const ksp = (n: number) => `korvette:${n}`;
  const deckY = (n: number) => DECKS.find((d) => d.n === n)!.y;

  // --- the Korvette's machines -------------------------------------------------
  // deck 3: the main reactor in its shaft, three Kalup converters, the air plant
  {
    const y = deckY(3);
    sound.at(polar(16, 0, y + 3), "reactor", { space: ksp(3), ref: 5, volume: 0.9 });
    for (const [i, a] of [98, 137, 176].entries()) sound.at(polar(16.5, a * DEG, y + 2.85), "kalup", { space: ksp(3), ref: 3.5, volume: 0.55, rate: 0.96 + i * 0.04 });
    for (const a of [225, 259]) sound.at(polar(18.2, a * DEG, y + 1.3), "air", { space: ksp(3), ref: 2.5, volume: 0.5, rate: a === 225 ? 1 : 1.06 });
    // the reactor's vessel runs through decks 2 and 4 as well: a deep hum there, through the floor
    sound.at(polar(16, 0, deckY(2) + 6), "reactor", { space: ksp(2), ref: 4, volume: 0.35, rate: 0.9, lowpass: 400 });
  }
  // deck 5: the transmitter's field
  sound.at(polar(17.4, 90 * DEG, deckY(5) + 1.6), "transmitter", { space: ksp(5), ref: 2.5, volume: 0.6 });
  // deck 6: the pole gun's converters
  sound.at(new THREE.Vector3(0, deckY(6) + 2.5, 0), "gun", { space: ksp(6), ref: 5, volume: 0.6 });
  // the shaft's field: a soft hum at each deck's doorway, and at its mouth under the hull
  for (const d of DECKS) sound.at(new THREE.Vector3(0, d.y + 1.4, 0), "field", { space: ksp(d.n), ref: 1.6, volume: 0.35, rate: 0.98 + d.n * 0.008 });
  sound.at(new THREE.Vector3(0, 1.2, 0), "field", { space: "outside", ref: 1.8, volume: 0.35 });

  // --- the big ship ---------------------------------------------------------------
  // its idling field engines, heard across the apron; under it they fill the air
  sound.at(new THREE.Vector3(GIANT.x, 40, GIANT.z), "ship_hover", { space: "outside", ref: 120, volume: 0.5, rolloff: 1.4, rate: 0.82 });
  {
    const ky = STOPS.find((s) => s.id === "kalup")!.y;
    for (let i = 0; i < 12; i++) {
      const p = polar(34, (i * 30 + 15) * DEG, ky + 4);
      sound.at(toWorld(p.x, p.y, p.z), "kalup", { space: "giant:kalup", ref: 7, volume: 0.6, rate: 0.82 + (i % 4) * 0.025 });
    }
    // the engine ring: 18 impulse engines in their bays, at the gallery's level
    const zy = STOPS.find((s) => s.id === "zentrale")!.y;
    for (let k = 0; k < 18; k++) {
      const p = polar(338, (k + 0.5) * 20 * DEG, zy);
      sound.at(toWorld(p.x, p.y, p.z), "engines", { space: "giant:engines", ref: 18, volume: 0.8, rate: 0.9 + (k % 3) * 0.03 });
    }
    const gy = STOPS.find((s) => s.id === "gun")!.y;
    sound.at(toWorld(0, gy + 14, 0), "gun", { space: "giant:gun", ref: 18, volume: 0.8, rate: 0.85 });
  }

  // --- moving walkways: a rumble along each, while it exists ---------------------------
  const beltSources = new Map<Belt, { ear: THREE.Object3D; src: SourceHandle }>();

  // --- beds ------------------------------------------------------------------------------
  const bedNames = new Set<string>();
  for (const list of Object.values(BEDS)) for (const [n] of list) bedNames.add(n);
  const beds = new Map([...bedNames, "field", "whoosh"].map((n) => [n, sound.bed(n, BED_VOLUME[n] ?? 0.6)]));

  let stride = 0;
  let wasGround = true;
  let air = 0;
  let travelling = false;
  let journey = 0;
  let lastStep = -1;
  let last = "";
  const listener = new THREE.Vector3();

  return {
    update(dt, camera, body, elsewhere = null) {
      camera.getWorldPosition(listener);
      const space = elsewhere ?? spaceAt(world, listener, cells.cameraCell);
      if (space !== last) {
        last = space;
        if (sound.ctx) sound.preload(...STEPS.metal, ...STEPS.concrete, "land", "chime");
      }

      // beds of the place the listener is in
      const want = BEDS[space] ?? [];
      for (const [name, bed] of beds) {
        if (name === "field" || name === "whoosh") continue;
        const w = want.find((x) => x[0] === name);
        bed.level = w ? w[1] : 0;
        bed.cutoff = w?.[2] ?? 20000;
      }
      // riding a shaft: the field round the rider, and the rush of air with the speed
      const ride = body.ride;
      const v = ride ? Math.abs(body.velocity.y) : 0;
      const top = ride ? (ride.spec.maxSpeed ?? 7) : 7;
      const express = ride?.spec === MAIN_SHAFT;
      const field = beds.get("field")!;
      const whoosh = beds.get("whoosh")!;
      field.level = ride ? 0.8 : 0;
      field.rate = 1 + Math.min(1, v / top) * (express ? 0.25 : 0.12);
      const rush = Math.min(1, v / (express ? 22 : 6));
      whoosh.level = rush * rush * (express ? 1 : 0.6);
      whoosh.rate = 0.85 + Math.min(1, v / top) * (express ? 0.45 : 0.2);
      whoosh.cutoff = 900 + 9000 * rush;
      // arrival: a soft chime when the field has brought the rider to the deck
      const moving = !!ride && !ride.arrived(body.position.y);
      if (moving) journey += v * dt;
      if (travelling && !moving && ride && journey > 1.5) sound.play("chime", null, { volume: 0.25 });
      if (!moving) journey = 0;
      travelling = moving;

      // the walkways the game has right now: each hums at the point nearest the listener
      for (const b of world.belts) {
        if (beltSources.has(b)) continue;
        const mid = new THREE.Vector3((b.a.x + b.b.x) / 2, b.y + 0.2, (b.a.z + b.b.z) / 2);
        const ear = new THREE.Object3D();
        ear.position.copy(mid);
        beltSources.set(b, { ear, src: sound.attach(ear, "belt", { space: spaceAt(world, mid, cells.locate(mid)), ref: 3, volume: 0.5 }) });
      }
      for (const [b, e] of beltSources) {
        if (!world.belts.includes(b)) {
          e.src.stop();
          beltSources.delete(b);
          continue;
        }
        const dx = b.b.x - b.a.x;
        const dz = b.b.z - b.a.z;
        const t = Math.max(0, Math.min(1, ((listener.x - b.a.x) * dx + (listener.z - b.a.z) * dz) / (dx * dx + dz * dz)));
        e.ear.position.set(b.a.x + dx * t, b.y + 0.2, b.a.z + dz * t);
      }

      // footsteps: one per stride walked on the ground, on the deck plates or on the apron
      const feet = body.position;
      const pspace = elsewhere ?? spaceAt(world, _feet.set(feet.x, feet.y + 1, feet.z), cells.playerCell);
      const surface = (pspace === "outside" || pspace === "world") && !body.onBelt && !onRamp(feet) ? "concrete" : "metal";
      if (body.onGround && !ride && (body.gait === "walk" || body.gait === "run")) {
        stride += body.speed * dt;
        const len = body.gait === "run" ? STRIDE.run : STRIDE.walk;
        if (stride >= len) {
          stride -= len;
          const list = STEPS[surface];
          const run = body.gait === "run";
          // never the same footfall twice running
          let k = Math.floor(Math.random() * (list.length - 1));
          if (lastStep >= 0 && k >= lastStep) k++;
          else if (lastStep < 0) k = Math.floor(Math.random() * list.length);
          lastStep = k;
          sound.play(list[k]!, feet, { volume: (run ? 0.75 : 0.5) * (0.85 + Math.random() * 0.3), rate: 0.93 + Math.random() * 0.14, ref: 2.2, space: pspace });
        }
      } else if (body.onGround) stride = STRIDE.walk * 0.6;
      // landing after a jump or a drop
      if (body.onGround && !wasGround && air > 0.28 && !ride) {
        sound.play("land", feet, { volume: Math.min(1, 0.4 + air * 0.6), rate: surface === "metal" ? 1 : 0.85, lowpass: surface === "metal" ? 20000 : 2500, ref: 2.2, space: pspace });
      }
      air = body.onGround ? 0 : air + dt;
      wasGround = body.onGround;

      traffic(dt);
      sound.update(dt, camera, space);
    },
  };
}

const _feet = new THREE.Vector3();

/** The Korvette's ramp and the lock at its head are metal underfoot. */
function onRamp(p: THREE.Vector3): boolean {
  return Math.abs(p.x) < 2.6 && p.z > 3 && p.z < 19.5 && p.y > 0.15;
}
