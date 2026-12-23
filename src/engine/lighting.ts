import * as THREE from "three";

export interface LightSpotLike {
  deck: number | string;
  position: THREE.Vector3;
  color: number;
  intensity: number;
  distance: number;
}

interface Slot {
  light: THREE.PointLight;
  spot: LightSpotLike | null;
  /** 0..1, how far the light has faded in. */
  level: number;
}

/**
 * A small pool of real lights shared by many lamps: each frame the lamps nearest the viewer
 * (on the viewer's deck) get a light. A light fades out before it moves to another lamp, so
 * nothing pops. The number of lights never changes, so no shader is ever recompiled.
 */
export class LightRig {
  private readonly slots: Slot[] = [];
  private readonly wanted: LightSpotLike[] = [];
  readonly group = new THREE.Group();

  constructor(
    private readonly spots: LightSpotLike[],
    count: number,
  ) {
    this.group.name = "lightRig";
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      light.castShadow = false;
      this.group.add(light);
      this.slots.push({ light, spot: null, level: 0 });
    }
  }

  update(dt: number, viewer: THREE.Vector3, deck: number | string): void {
    const n = this.slots.length;
    this.wanted.length = 0;
    const scored: { s: LightSpotLike; d: number }[] = [];
    for (const s of this.spots) {
      if (s.deck !== deck) continue;
      const d = s.position.distanceTo(viewer) - s.distance * 0.35;
      scored.push({ s, d });
    }
    scored.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(n, scored.length); i++) this.wanted.push(scored[i]!.s);

    const rate = dt / 0.22;
    for (const slot of this.slots) {
      const keep = slot.spot !== null && this.wanted.includes(slot.spot);
      if (keep) slot.level = Math.min(1, slot.level + rate);
      else {
        slot.level = Math.max(0, slot.level - rate);
        if (slot.level === 0) {
          // free: take a wanted lamp nobody lights yet
          const next = this.wanted.find((w) => !this.slots.some((o) => o.spot === w));
          slot.spot = next ?? null;
          if (next) {
            slot.light.position.copy(next.position);
            slot.light.color.setHex(next.color);
            slot.light.distance = next.distance;
          }
        }
      }
      if (slot.spot) slot.light.position.copy(slot.spot.position); // lamps aboard a ship move with it
      slot.light.intensity = slot.spot ? slot.spot.intensity * LAMP_GAIN * slot.level * slot.level : 0;
    }
  }
}

/** One place to trim every lamp of the pool. */
const LAMP_GAIN = 0.8;

const _up = new THREE.Vector3(0, 1, 0);
const _side = new THREE.Vector3(1, 0, 0);

/** The sun: one directional light whose shadow follows the viewer. */
export class Sun {
  readonly light: THREE.DirectionalLight;
  readonly direction: THREE.Vector3;
  private readonly half = 115;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(
    direction: THREE.Vector3,
    mapSize: number,
    /** three's soft shadows add the bias without minding a reversed depth buffer, so its sign must turn. */
    reversedDepth = false,
  ) {
    this.direction = direction.clone();
    const l = new THREE.DirectionalLight(0xfff1dc, 3.4);
    l.castShadow = true;
    l.shadow.mapSize.set(mapSize, mapSize);
    const cam = l.shadow.camera;
    cam.left = -this.half;
    cam.right = this.half;
    cam.top = this.half;
    cam.bottom = -this.half;
    cam.near = 10;
    cam.far = 700;
    cam.updateProjectionMatrix();
    l.shadow.bias = reversedDepth ? 0.00025 : -0.00025;
    l.shadow.normalBias = 0.06;
    l.shadow.radius = 2.2;
    this.light = l;
    this.right.crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize();
    this.up.crossVectors(direction, this.right).normalize();
  }

  /** Turns the light: `direction` points to the sun. */
  aim(direction: THREE.Vector3): void {
    if (this.direction.distanceToSquared(direction) < 1e-9) return;
    this.direction.copy(direction);
    this.right.crossVectors(Math.abs(direction.y) < 0.99 ? _up : _side, direction).normalize();
    this.up.crossVectors(direction, this.right).normalize();
  }

  /**
   * Centres the shadow on the viewer, leaning toward `keep` (the ship) while it is near, so
   * its whole shadow is drawn. Snapped to shadow texels so the edge does not crawl.
   */
  update(viewer: THREE.Vector3, keep: THREE.Vector3, keepRadius: number): void {
    const centre = viewer.clone();
    const toKeep = keep.clone().sub(viewer);
    const dist = toKeep.length();
    const reach = this.half - keepRadius;
    if (dist > reach && dist < reach + this.half - 15) centre.addScaledVector(toKeep.normalize(), dist - reach);
    else if (dist <= reach) centre.addScaledVector(toKeep, 0.5);
    const texel = (this.half * 2) / this.light.shadow.mapSize.x;
    const x = Math.round(centre.dot(this.right) / texel) * texel;
    const y = Math.round(centre.dot(this.up) / texel) * texel;
    const z = centre.dot(this.direction);
    centre.copy(this.right).multiplyScalar(x).addScaledVector(this.up, y).addScaledVector(this.direction, z);
    this.light.target.position.copy(centre);
    this.light.position.copy(centre).addScaledVector(this.direction, 330);
    this.light.target.updateMatrixWorld();
  }
}
