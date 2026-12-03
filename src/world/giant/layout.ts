import * as THREE from "three";
import type { ShaftSpec } from "../../engine/shaft";

/**
 * The big ship beside the Korvette: a Schlachtschiff of the STARDUST class, 800 m across, as in
 * Rudolf Zengerle's cutaway of PR 266 (linked in the README; nothing of it is copied here).
 * 42 main decks of four to five stories each, deck 1 at the lower pole; 12 telescopic landing
 * struts; a ring bulge at the equator with 18 field nozzles of the impulse engines; the main
 * control room in the armoured core.
 *
 * Everything inside is built in the ship's own frame: its axis is the local Y axis, the
 * local origin lies on the apron under the lower pole, and the boarding ramp points to local +Z,
 * which faces the Korvette. `FRAME` places that frame in the world.
 */
export const GIANT = { x: -470, z: -640, radius: 400, clearance: 30 };
export const R = GIANT.radius;
/** Height of the centre above the apron. */
export const GCY = GIANT.radius + GIANT.clearance;
/** Turn of the ship's frame: local +Z looks at the Korvette (world origin). */
export const YAW = Math.atan2(-GIANT.x, -GIANT.z);
export const FRAME = new THREE.Matrix4().compose(new THREE.Vector3(GIANT.x, 0, GIANT.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW), new THREE.Vector3(1, 1, 1));
export const FRAME_INV = FRAME.clone().invert();

/** Radius of the inner hull lining (the armour is two layers, 2 m in all). */
export const LINING = R - 2;
/** Height of main deck n's floor (1 at the lower pole, 42 under the upper pole). */
export const DECK_H = 19.05;
export function deckY(n: number): number {
  return GIANT.clearance + (n - 1) * DECK_H;
}

/** Radius of the lining (or of a sphere about the centre) at a height. */
export function liningAt(y: number, radius = LINING): number {
  const d = y - GCY;
  return Math.sqrt(Math.max(0, radius * radius - d * d));
}

/** The main antigrav shaft along the axis: inner radius and wall. */
export const SHAFT_R = 5;
export const SHAFT_WALL = 0.5;
/** Doorways of the shaft at a stop, and their size. */
export const SHAFT_DOORS = [0, 90, 180, 270];
export const SHAFT_DOOR_W = 3.4;
export const SHAFT_DOOR_H = 3.6;

/** The ground lock: a drum under the lower pole, its floor 12 m over the apron. */
export const LOCK = { y: 12, rIn: 38, rOut: 46, top: 47, doorHalf: 13, doorH: 14, rampEnd: 108 };

export interface Stop {
  id: string;
  /** Main deck, as numbered in the cutaway. */
  deck: number;
  name: string;
  en: string;
  y: number;
}

/** Where the main shaft stops: the parts of the ship that can be walked. */
export const STOPS: Stop[] = [
  { id: "lock", deck: 1, name: "Bodenschleuse", en: "Ground lock · cargo hall", y: LOCK.y },
  { id: "jets", deck: 4, name: "Space-Jet-Hangar", en: "Space-Jet hangar", y: deckY(4) },
  { id: "boats", deck: 14, name: "Kaulquappen-Hangar", en: "Hangar of the 60 m boats", y: deckY(14) },
  { id: "kalup", deck: 18, name: "Kalup-Konverter", en: "Linear drive", y: deckY(18) },
  { id: "zentrale", deck: 21, name: "Hauptzentrale", en: "Main control room", y: 424 },
  { id: "fighters", deck: 39, name: "Jägerhangar", en: "Fighters and destroyers", y: deckY(39) },
  { id: "crew", deck: 40, name: "Mannschaftsdeck", en: "Crew deck", y: deckY(40) },
  { id: "gun", deck: 42, name: "Polgeschütz", en: "Pole gun", y: deckY(42) },
];

export function stop(id: string): Stop {
  return STOPS.find((s) => s.id === id)!;
}

/** What each main deck holds, after the cutaway's legend (for the signs in the shaft). */
export const DECK_NAMES: Record<number, string> = {
  1: "Bodenschleusen", 2: "Laderäume", 3: "Mannschaft", 4: "Space-Jets", 5: "Labors", 6: "Transmitter", 7: "Feuerleitung",
  8: "Maschinen", 9: "Roboter", 10: "Kaulquappen", 11: "Geschütze", 12: "Werkstätten", 13: "Maschinen", 14: "Kaulquappen",
  15: "Maschinen", 16: "Kaulquappen", 17: "Maschinen", 18: "Kalup", 19: "Maschinenleitstand", 20: "Funkzentrale",
  21: "Hauptzentrale", 22: "Peilzentrale", 23: "Transformkanonen", 24: "Maschinen", 25: "Maschinen", 26: "Geschütze",
  27: "Schirmfelder", 28: "Schirmfelder", 29: "Feuerleitung", 30: "Observatorium", 31: "Maschinen", 32: "Jäger",
  33: "Elektrizitätswerk", 34: "Kraftwerk", 35: "Elektrizitätswerk", 36: "Geschütze", 37: "Kraftwerk", 38: "Maschinen",
  39: "Jägerhangar", 40: "Mannschaft", 41: "Krankenstation", 42: "Polgeschütz",
};

/** The main shaft in world coordinates (its axis is the ship's). */
export const MAIN_SHAFT: ShaftSpec = {
  x: GIANT.x,
  z: GIANT.z,
  radius: SHAFT_R - 0.3,
  stops: STOPS.map((s, i) => ({ y: s.y, label: String(i), name: s.name })),
  maxSpeed: 55,
  accel: 16,
};

/** Top of the shaft's tube, in the pole-gun deck. */
export const SHAFT_TOP = deckY(42) + SHAFT_DOOR_H + 1.2;

/** A point in the ship's frame, in world space. */
export function toWorld(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).applyMatrix4(FRAME);
}

/** Whether a world point is inside the hull (or the lock drum under it). */
export function insideGiant(p: THREE.Vector3): boolean {
  const l = p.clone().applyMatrix4(FRAME_INV);
  if (l.x * l.x + (l.y - GCY) * (l.y - GCY) + l.z * l.z < R * R) return true;
  // the ring bulge round the equator, where the engines stand
  if (Math.abs(l.y - GCY) < 15 && Math.hypot(l.x, l.z) < R + 24) return true;
  return Math.hypot(l.x, l.z) < LOCK.rIn && l.y > LOCK.y - 0.5 && l.y < GIANT.clearance;
}
