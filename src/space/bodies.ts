import * as THREE from "three";
import { SUN_DIRECTION } from "../world/sky";

/**
 * The solar system: where every body is at a given moment, how it is turned, and what is there in
 * the days of the Solar Imperium. Metres, seconds; the ecliptic lies in the XZ plane, +Y is its
 * north, +X the vernal equinox.
 */

export const AU = 1.495978707e11;
export const C = 299_792_458;
const DEG = Math.PI / 180;
const DAY = 86400;
const G = 6.6743e-11;

/** Terran time at the start of the game: 12 June 2405, 02:30 UTC (morning in Terrania). */
export const EPOCH = Date.UTC(2405, 5, 12, 2, 30);
const J2000 = Date.UTC(2000, 0, 1, 12);

export type BodyId =
  | "sol" | "merkur" | "venus" | "terra" | "luna" | "mars" | "phobos" | "deimos" | "zeut"
  | "jupiter" | "io" | "europa" | "ganymed" | "kallisto"
  | "saturn" | "enceladus" | "rhea" | "titan" | "iapetus"
  | "uranus" | "titania" | "oberon" | "neptun" | "triton" | "pluto" | "charon";

export interface Air {
  /** Scale height (m) and height of the visible top. */
  scale: number;
  top: number;
  /** Scattering per metre at the ground: air (r, g, b) and haze (grey), and the haze's tint. */
  rayleigh: [number, number, number];
  mie: number;
  tint: [number, number, number];
}

export interface Body {
  id: BodyId;
  name: string;
  /** One line for the navigation panel: what the body is in the Imperium. */
  note: string;
  parent: BodyId | null;
  /** Mean radius (m) and mass (kg). */
  radius: number;
  mass: number;
  kind: "star" | "rock" | "gas" | "belt";
  air?: Air;
  /** Whether one can set down on it. */
  land: boolean;
  /** Planet: a (AU), e, inclination, mean longitude, longitude of perihelion, node; rates of the last three per century. */
  elements?: [number, number, number, number, number, number, number, number, number];
  /** Moon: orbit radius (m), period (days, negative is retrograde), start angle (degrees). */
  moon?: [number, number, number];
  /** Tilt of the axis against the ecliptic's north (degrees), direction it leans to, and length of the day (hours). */
  tilt: [number, number, number];
  /** Colour of the point of light it is from afar. */
  color: number;
  /** Polar flattening. */
  flat?: number;
}

const earthAir: Air = { scale: 8000, top: 80_000, rayleigh: [5.8e-6, 13.5e-6, 33.1e-6], mie: 4e-6, tint: [1, 0.98, 0.94] };

export const BODIES: Body[] = [
  { id: "sol", name: "Sol", note: "G2V · Zentralgestirn des Solaren Imperiums", parent: null, radius: 6.957e8, mass: 1.989e30, kind: "star", land: false, tilt: [7.25, 75, 609], color: 0xfff2d8 },
  { id: "merkur", name: "Merkur", note: "Glutwelt · Sonnenforschung und Energiestationen", parent: "sol", radius: 2.4397e6, mass: 3.301e23, kind: "rock", land: true, elements: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 149472.67411175, 0.16047689, -0.12534081], tilt: [0.03, 0, 1407.6], color: 0xb8aea2 },
  { id: "venus", name: "Venus", note: "Dschungelwelt unter ewigen Wolken · Venusfestung der Arkoniden", parent: "sol", radius: 6.0518e6, mass: 4.867e24, kind: "rock", land: true, air: { scale: 12000, top: 110_000, rayleigh: [6e-6, 9e-6, 10e-6], mie: 1.6e-5, tint: [1, 0.93, 0.78] }, elements: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 58517.81538729, 0.00268329, -0.27769418], tilt: [2.6, 30, 240], color: 0xfff1cf },
  { id: "terra", name: "Terra", note: "Hauptwelt des Solaren Imperiums · Terrania", parent: "sol", radius: 6.371e6, mass: 5.972e24, kind: "rock", land: true, air: earthAir, elements: [1.00000261, 0.01671123, 0, 100.46457166, 102.93768193, 0, 35999.37244981, 0.32327364, 0], tilt: [23.44, 0, 24], color: 0x9fc6ff },
  { id: "luna", name: "Luna", note: "Großrechner NATHAN · Werften der Solaren Flotte", parent: "terra", radius: 1.7374e6, mass: 7.342e22, kind: "rock", land: true, moon: [3.844e8, 27.3217, 118], tilt: [1.5, 0, 0], color: 0xd8d6d0 },
  { id: "mars", name: "Mars", note: "Besiedelt seit dem 21. Jahrhundert · Marsport", parent: "sol", radius: 3.3895e6, mass: 6.417e23, kind: "rock", land: true, air: { scale: 11000, top: 75_000, rayleigh: [3.4e-6, 4.4e-6, 6.2e-6], mie: 1.1e-5, tint: [1, 0.72, 0.5] }, elements: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 19140.30268499, 0.44441088, -0.29257343], tilt: [25.19, 82, 24.62], color: 0xff9a66 },
  { id: "phobos", name: "Phobos", note: "Innerer Marsmond · Ortungsstation", parent: "mars", radius: 1.1267e4, mass: 1.066e16, kind: "rock", land: true, moon: [9.376e6, 0.31891, 40], tilt: [0, 0, 0], color: 0x9b8f84 },
  { id: "deimos", name: "Deimos", note: "Äußerer Marsmond", parent: "mars", radius: 6.2e3, mass: 1.476e15, kind: "rock", land: true, moon: [2.3463e7, 1.26244, 200], tilt: [0, 0, 0], color: 0xa69a8c },
  { id: "zeut", name: "Zeut-Trümmer", note: "Asteroidengürtel · Reste des Planeten Zeut", parent: "sol", radius: 1200, mass: 1e13, kind: "belt", land: false, elements: [2.7675, 0.0758, 10.59, 153.5, 73.6, 80.3, 7818, 0, 0], tilt: [0, 0, 9], color: 0x9a9086 },
  { id: "jupiter", name: "Jupiter", note: "Gasriese · Rohstoffgewinnung in der oberen Atmosphäre", parent: "sol", radius: 6.9911e7, mass: 1.898e27, kind: "gas", land: false, elements: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, 3034.74612775, 0.21252668, 0.20469106], tilt: [3.13, 0, 9.925], color: 0xf2dcc0, flat: 0.065 },
  { id: "io", name: "Io", note: "Vulkanwelt im Strahlungsgürtel Jupiters", parent: "jupiter", radius: 1.8216e6, mass: 8.932e22, kind: "rock", land: true, moon: [4.217e8, 1.769, 20], tilt: [0, 0, 0], color: 0xf0dd86 },
  { id: "europa", name: "Europa", note: "Eismond · Ozean unter dem Eispanzer", parent: "jupiter", radius: 1.5608e6, mass: 4.8e22, kind: "rock", land: true, moon: [6.711e8, 3.551, 140], tilt: [0, 0, 0], color: 0xe9e2d4 },
  { id: "ganymed", name: "Ganymed", note: "Größter Mond des Systems · Werften und Flottenstützpunkt", parent: "jupiter", radius: 2.6341e6, mass: 1.482e23, kind: "rock", land: true, moon: [1.0704e9, 7.155, 255], tilt: [0, 0, 0], color: 0xbdb3a4 },
  { id: "kallisto", name: "Kallisto", note: "Kratermond · Frachtumschlag", parent: "jupiter", radius: 2.4103e6, mass: 1.076e23, kind: "rock", land: true, moon: [1.8827e9, 16.69, 330], tilt: [0, 0, 0], color: 0x93877a },
  { id: "saturn", name: "Saturn", note: "Ringplanet", parent: "sol", radius: 5.8232e7, mass: 5.683e26, kind: "gas", land: false, elements: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, 1222.49362201, -0.41897216, -0.28867794], tilt: [26.73, 80, 10.7], color: 0xf3e2b4, flat: 0.098 },
  { id: "enceladus", name: "Enceladus", note: "Eismond mit Geysiren", parent: "saturn", radius: 2.521e5, mass: 1.08e20, kind: "rock", land: true, moon: [2.38e8, 1.37, 75], tilt: [0, 0, 0], color: 0xffffff },
  { id: "rhea", name: "Rhea", note: "Eismond", parent: "saturn", radius: 7.638e5, mass: 2.307e21, kind: "rock", land: true, moon: [5.271e8, 4.518, 310], tilt: [0, 0, 0], color: 0xd9d6d0 },
  { id: "titan", name: "Titan", note: "Dichte Methanatmosphäre · Stützpunkt der Flotte", parent: "saturn", radius: 2.5747e6, mass: 1.345e23, kind: "rock", land: true, air: { scale: 21000, top: 200_000, rayleigh: [2e-6, 2.4e-6, 2.2e-6], mie: 1.7e-5, tint: [1, 0.66, 0.26] }, moon: [1.22187e9, 15.945, 190], tilt: [0, 0, 0], color: 0xf0b45c },
  { id: "iapetus", name: "Iapetus", note: "Mond mit zwei Gesichtern", parent: "saturn", radius: 7.345e5, mass: 1.806e21, kind: "rock", land: true, moon: [3.5613e9, 79.32, 30], tilt: [0, 0, 0], color: 0xa89c8a },
  { id: "uranus", name: "Uranus", note: "Eisriese auf der Seite", parent: "sol", radius: 2.5362e7, mass: 8.681e25, kind: "gas", land: false, elements: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, 428.48202785, 0.40805281, 0.04240589], tilt: [97.77, 170, -17.24], color: 0xbfeef0, flat: 0.023 },
  { id: "titania", name: "Titania", note: "Größter Uranusmond", parent: "uranus", radius: 7.884e5, mass: 3.4e21, kind: "rock", land: true, moon: [4.363e8, 8.706, 60], tilt: [0, 0, 0], color: 0xc4bcb4 },
  { id: "oberon", name: "Oberon", note: "Äußerer Uranusmond", parent: "uranus", radius: 7.614e5, mass: 3.076e21, kind: "rock", land: true, moon: [5.835e8, 13.463, 220], tilt: [0, 0, 0], color: 0xb0a59c },
  { id: "neptun", name: "Neptun", note: "Eisriese am Rand des Systems", parent: "sol", radius: 2.4622e7, mass: 1.024e26, kind: "gas", land: false, elements: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 218.45945325, -0.32241464, -0.00508664], tilt: [28.32, 40, 16.11], color: 0x6f9bff, flat: 0.017 },
  { id: "triton", name: "Triton", note: "Äußerer Wachstützpunkt der Heimatflotte", parent: "neptun", radius: 1.3534e6, mass: 2.139e22, kind: "rock", land: true, moon: [3.5476e8, -5.877, 100], tilt: [0, 0, 0], color: 0xe6d6cd },
  { id: "pluto", name: "Pluto", note: "Außenposten · letzte Station vor dem interstellaren Raum", parent: "sol", radius: 1.1883e6, mass: 1.303e22, kind: "rock", land: true, elements: [39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684, 145.20780515, -0.04062942, -0.01183482], tilt: [119.6, 130, 153.3], color: 0xd9c3a5 },
  { id: "charon", name: "Charon", note: "Begleiter Plutos", parent: "pluto", radius: 6.06e5, mass: 1.586e21, kind: "rock", land: true, moon: [1.9591e7, 6.387, 0], tilt: [0, 0, 0], color: 0xb3aca6 },
];

export const BODY = Object.fromEntries(BODIES.map((b) => [b.id, b])) as Record<BodyId, Body>;

/** Gravitational parameter (m³/s²). */
export const mu = (b: Body): number => G * b.mass;

/** How far a body's pull rules (m): Hill's sphere, roughly. */
export function reach(b: Body): number {
  if (!b.parent) return Infinity;
  if (b.kind === "belt") return 3e8;
  const a = b.elements ? b.elements[0] * AU : b.moon![0];
  return Math.max(b.radius * 4, a * Math.pow(b.mass / BODY[b.parent].mass, 0.4));
}

const _t = new THREE.Vector3();

/** Position on a planet's orbit round the sun, by Kepler's equation. */
function orbit(el: NonNullable<Body["elements"]>, t: number, out: THREE.Vector3): THREE.Vector3 {
  const cent = ((EPOCH - J2000) / 1000 + t) / (DAY * 36525);
  const [a, e, inc, L0, w0, n0, dL, dw, dn] = el;
  const peri = (w0 + dw * cent) * DEG;
  const node = (n0 + dn * cent) * DEG;
  let M = ((L0 + dL * cent) * DEG - peri) % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * AU * (Math.cos(E) - e);
  const y = a * AU * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = peri - node;
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(inc * DEG), si = Math.sin(inc * DEG);
  const X = (cw * cn - sw * sn * ci) * x + (-sw * cn - cw * sn * ci) * y;
  const Y = (cw * sn + sw * cn * ci) * x + (-sw * sn + cw * cn * ci) * y;
  const Z = sw * si * x + cw * si * y;
  return out.set(X, Z, -Y); // ecliptic (x, y, z north) to ours
}

/** The way a body's north pole points. */
export function pole(b: Body, out = new THREE.Vector3()): THREE.Vector3 {
  const p = b.moon ? BODY[b.parent!] : b;
  const [tilt, dir] = p.id === "terra" ? [5, 0] : p.tilt;
  return out.set(Math.sin(tilt * DEG) * Math.cos(dir * DEG), Math.cos(tilt * DEG), -Math.sin(tilt * DEG) * Math.sin(dir * DEG));
}

const Y = new THREE.Vector3(0, 1, 0);
const _qp = new THREE.Quaternion();
const _qs = new THREE.Quaternion();

/** A moon's place relative to its planet. */
function moonOffset(b: Body, t: number, out: THREE.Vector3): THREE.Vector3 {
  const [r, days, start] = b.moon!;
  const a = start * DEG + ((2 * Math.PI * t) / (days * DAY)) % (2 * Math.PI);
  out.set(r * Math.cos(a), 0, -r * Math.sin(a));
  return out.applyQuaternion(_qp.setFromUnitVectors(Y, pole(b, _t)));
}

/** Where a body is, seen from the sun (m). */
export function position(id: BodyId, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const b = BODY[id];
  if (!b.parent) return out.set(0, 0, 0);
  if (b.elements) return orbit(b.elements, t, out);
  const p = position(b.parent, t);
  return moonOffset(b, t, out).add(p);
}

/** How fast it moves (m/s), seen from the sun. */
export function velocity(id: BodyId, t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = 2;
  const a = position(id, t - h);
  return position(id, t + h, out).sub(a).divideScalar(2 * h);
}

// --- Terra: turned so that it is always the same morning in Terrania ----------------------------

export const TERRANIA = { lat: 41.6 * DEG, lon: 101.4 * DEG, elevation: 1050 };
/** The sun's declination over Terra: early summer. */
const DECLINATION = 21 * DEG;

/** Unit vector to a place on a body, in the body's own axes (+Y north, longitude 0 on +X). */
export function place(lat: number, lon: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
}

/** The sun as Terra's own axes see it: fixed, because the port's daylight is. */
export const TERRA_SUN = (() => {
  const el = Math.asin(SUN_DIRECTION.y);
  const cosH = (Math.sin(el) - Math.sin(TERRANIA.lat) * Math.sin(DECLINATION)) / (Math.cos(TERRANIA.lat) * Math.cos(DECLINATION));
  const hour = Math.acos(THREE.MathUtils.clamp(cosH, -1, 1));
  return place(DECLINATION, TERRANIA.lon + hour); // in the east: before noon
})();

/**
 * The port's frame in Terra's axes: its columns are where the port's X, Y (up) and Z point. Turned
 * about the vertical so that the real sun stands where the port's sky has it.
 */
export const PORT = (() => {
  const up = place(TERRANIA.lat, TERRANIA.lon);
  const flat = (v: THREE.Vector3) => v.clone().addScaledVector(up, -v.dot(up)).normalize();
  const sunFlat = flat(TERRA_SUN);
  const side = new THREE.Vector3().crossVectors(up, sunFlat); // (up, sun, side) turned with the sun's azimuth
  const az = Math.atan2(SUN_DIRECTION.x, SUN_DIRECTION.z);
  const z = sunFlat.clone().multiplyScalar(Math.cos(az)).addScaledVector(side, -Math.sin(az)).normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const basis = new THREE.Matrix4().makeBasis(x, up, z);
  const q = new THREE.Quaternion().setFromRotationMatrix(basis);
  return { up, q, origin: up.clone().multiplyScalar(BODY.terra.radius + TERRANIA.elevation) };
})();

const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** Turns a body's own axes into the system's. */
export function orientation(id: BodyId, t: number, out = new THREE.Quaternion()): THREE.Quaternion {
  const b = BODY[id];
  if (id === "terra") {
    // the axis leans toward the sun by the declination; then the turn that puts TERRA_SUN on the sun
    const sun = position("terra", t, _a).negate().normalize();
    const north = _b.copy(Y).addScaledVector(sun, -Y.dot(sun)).normalize().multiplyScalar(Math.cos(DECLINATION)).addScaledVector(sun, Math.sin(DECLINATION)).normalize();
    // matching frames: (north, sun) in both
    const x1 = _c.crossVectors(north, sun).normalize().clone();
    const z1 = new THREE.Vector3().crossVectors(x1, north);
    const x0 = new THREE.Vector3().crossVectors(Y, TERRA_SUN).normalize();
    const z0 = new THREE.Vector3().crossVectors(x0, Y);
    const world = new THREE.Matrix4().makeBasis(x1, north, z1);
    const local = _m.makeBasis(x0, Y, z0).transpose();
    return out.setFromRotationMatrix(world.multiply(local));
  }
  const n = pole(b);
  out.setFromUnitVectors(Y, n);
  if (b.moon) {
    // the same face to the planet, always
    const toward = moonOffset(b, t, new THREE.Vector3()).negate().applyQuaternion(out.clone().invert());
    return out.multiply(_qs.setFromAxisAngle(Y, Math.atan2(-toward.z, toward.x)));
  }
  return out.multiply(_qs.setFromAxisAngle(Y, ((2 * Math.PI * t) / (b.tilt[2] * 3600)) % (2 * Math.PI)));
}

/** Turning rate about the pole, rad/s (Terra: none, see above). */
export function spin(b: Body): number {
  if (b.id === "terra") return 0;
  if (b.moon) return (2 * Math.PI) / (b.moon[1] * DAY);
  return (2 * Math.PI) / (b.tilt[2] * 3600);
}

/** The body whose pull rules at a point (seen from the sun). */
export function ruler(p: THREE.Vector3, t: number): BodyId {
  let best: BodyId = "sol";
  let size = Infinity;
  for (const b of BODIES) {
    if (!b.parent) continue;
    const r = reach(b);
    if (r < size && position(b.id, t, _a).distanceTo(p) < r) {
      best = b.id;
      size = r;
    }
  }
  return best;
}

/** A date as the Imperium writes it. */
export function dateText(t: number): string {
  const d = new Date(EPOCH + t * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} · ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}
