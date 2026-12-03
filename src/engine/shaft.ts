/** One level an antigrav shaft stops at. */
export interface ShaftStop {
  /** Height of the floor at this stop. */
  y: number;
  /** Short label, e.g. "4". */
  label: string;
  /** Full name, e.g. "Zentrale". */
  name: string;
}

export interface ShaftSpec {
  x: number;
  z: number;
  /** Radius of the field: inside it the shaft carries the rider. */
  radius: number;
  /** Bottom to top. */
  stops: ShaftStop[];
  /** Top speed in m/s and acceleration in m/s² (an express shaft in a big ship is faster). */
  maxSpeed?: number;
  accel?: number;
}

export const SHAFT_MAX_SPEED = 7;
export const SHAFT_ACCEL = 6;

/**
 * The "intelligent" antigrav shaft: the rider says up or down (or names a deck) and the field
 * pulls them there, easing in and out, and holds them level with that deck's floor so they can
 * walk straight out. Pure logic, no rendering.
 */
export class ShaftRide {
  /** Index of the stop the field is pulling toward (or holding at). */
  target = 0;
  /** Vertical speed in m/s. */
  speed = 0;

  constructor(readonly spec: ShaftSpec) {}

  get stops(): ShaftStop[] {
    return this.spec.stops;
  }

  nearest(y: number): number {
    let best = 0;
    for (let i = 1; i < this.stops.length; i++) {
      if (Math.abs(this.stops[i]!.y - y) < Math.abs(this.stops[best]!.y - y)) best = i;
    }
    return best;
  }

  /** Called when the rider steps into the field at height y. */
  enter(y: number, verticalSpeed = 0): void {
    this.target = this.nearest(y);
    this.speed = verticalSpeed;
  }

  arrived(y: number): boolean {
    return Math.abs(this.stops[this.target]!.y - y) < 1e-3 && this.speed === 0;
  }

  /** The rider indicates a direction: 1 up, -1 down. */
  request(dir: 1 | -1, y: number): void {
    const eps = 0.05;
    const targetY = this.stops[this.target]!.y;
    const heading = Math.sign(targetY - y);
    if (heading === dir && Math.abs(targetY - y) > eps) {
      // already on the way: one more deck
      this.target = Math.max(0, Math.min(this.stops.length - 1, this.target + dir));
      return;
    }
    // the next stop beyond where the rider is now
    if (dir > 0) {
      const i = this.stops.findIndex((s) => s.y > y + eps);
      if (i >= 0) this.target = i;
    } else {
      for (let i = this.stops.length - 1; i >= 0; i--) {
        if (this.stops[i]!.y < y - eps) {
          this.target = i;
          break;
        }
      }
    }
  }

  goTo(index: number): void {
    if (index >= 0 && index < this.stops.length) this.target = index;
  }

  /** Advances the ride; returns the rider's new height. */
  step(y: number, dt: number): number {
    const targetY = this.stops[this.target]!.y;
    const dist = targetY - y;
    if (Math.abs(dist) < 0.004 && Math.abs(this.speed) < 0.4) {
      this.speed = 0;
      return targetY;
    }
    // the fastest speed that still stops in time
    const top = this.spec.maxSpeed ?? SHAFT_MAX_SPEED;
    const accel = this.spec.accel ?? SHAFT_ACCEL;
    const want = Math.sign(dist) * Math.min(top, Math.sqrt(2 * accel * Math.abs(dist)) + 0.15);
    const dv = want - this.speed;
    const maxDv = accel * 1.6 * dt;
    this.speed += Math.max(-maxDv, Math.min(maxDv, dv));
    const next = y + this.speed * dt;
    if ((targetY - next) * dist < 0) {
      this.speed = 0;
      return targetY;
    }
    return next;
  }
}
