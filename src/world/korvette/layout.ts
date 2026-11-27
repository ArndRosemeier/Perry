import type { ShaftSpec } from "../../engine/shaft";

/**
 * The 60 m Korvette, landed: a sphere of 30 m radius whose lower pole hangs 2 m over the apron.
 * Its vertical axis is the world's Y axis through the origin; the boarding ramp points to +Z.
 *
 * The deck stack follows the published cutaways of the 60 m ships (links in the README):
 * six levels on one pole-to-pole antigrav shaft, loading room at the bottom, hangar above it,
 * engines at the equator's underside, the main control room around the shaft at the centre,
 * crew and fire control above, the pole gun in the dome.
 */
export const R = 30;
export const CY = 32;
/** Inner radius of the antigrav shaft and its wall thickness. */
export const SHAFT_R = 2.0;
export const SHAFT_WALL = 0.22;
/** Radius of the inner hull lining. */
export const LINING_R = R - 0.35;

export interface Deck {
  n: number;
  /** In-world name (German, as on the signs) and its English reading. */
  name: string;
  en: string;
  /** Floor height and room height. */
  y: number;
  h: number;
}

export const DECKS: Deck[] = [
  { n: 1, name: "Verladeraum", en: "Loading bay", y: 4, h: 3.4 },
  { n: 2, name: "Hangar", en: "Hangar", y: 9, h: 8.5 },
  { n: 3, name: "Maschinenraum", en: "Engineering", y: 19.5, h: 6 },
  { n: 4, name: "Zentrale", en: "Command", y: 28, h: 4.4 },
  { n: 5, name: "Mannschaft", en: "Crew quarters", y: 36.5, h: 3.8 },
  { n: 6, name: "Polkuppel", en: "Pole dome", y: 50, h: 9 },
];

/** Radius of the hull (or lining) at a height. */
export function radiusAt(y: number, radius = R): number {
  const d = y - CY;
  return Math.sqrt(Math.max(0, radius * radius - d * d));
}

/** Height of the hull's underside at a distance from the axis. */
export function hullUnderside(r: number, radius = R): number {
  return CY - Math.sqrt(Math.max(0, radius * radius - r * r));
}

/** The boarding ramp: from the apron at z = RAMP.z1 up to deck 1 at z = RAMP.z0. */
export const RAMP = { halfWidth: 2.3, z0: 5, z1: 19, y0: DECKS[0]!.y, cheek: 2.5, cheekOuter: 2.75, cutZ: 12.9, cutY: 5.02 };

export function rampHeight(z: number): number {
  const t = (z - RAMP.z0) / (RAMP.z1 - RAMP.z0);
  return RAMP.y0 * (1 - Math.max(0, Math.min(1, t)));
}

export const SHAFT: ShaftSpec = {
  x: 0,
  z: 0,
  radius: SHAFT_R - 0.12,
  stops: [{ y: 0, label: "0", name: "Landefeld" }, ...DECKS.map((d) => ({ y: d.y, label: String(d.n), name: d.name }))],
};

export function deckAt(y: number): Deck | null {
  for (const d of DECKS) if (y >= d.y - 0.6 && y < d.y + d.h + 0.4) return d;
  return null;
}

/** Whether a point is inside the hull. */
export function insideHull(x: number, y: number, z: number): boolean {
  return x * x + (y - CY) * (y - CY) + z * z < R * R;
}
