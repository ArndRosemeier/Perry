import * as THREE from "three";
import type { CollisionWorld } from "./collision";
import type { Input } from "./input";
import { type Belt, beltVelocity } from "./belt";
import { ShaftRide, type ShaftSpec } from "./shaft";

export const PLAYER_RADIUS = 0.3;
export const PLAYER_HEIGHT = 1.8;
export const WALK_SPEED = 1.55;
export const RUN_SPEED = 4.2;
const GRAVITY = -22;
/** Take-off speed of a jump: about half a metre high. */
const JUMP_SPEED = 4.8;
const STICK = -3.5;

export type Gait = "idle" | "walk" | "run" | "float" | "fall";

const _push = new THREE.Vector3();
const _move = new THREE.Vector3();
const _belt = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _push2 = new THREE.Vector3();
const _probe = new THREE.Vector3();
/** Kerbs, door sills, the edge of a moving walkway: the feet step up this much without a jump. */
export const STEP_UP = 0.36;

/** The player's body: walking with capsule collision, and riding antigrav shafts. */
export class PlayerBody {
  /** Feet position. */
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  /** Facing, radians about Y; 0 looks along +Z. */
  yaw = 0;
  onGround = false;
  gait: Gait = "idle";
  /** Horizontal speed in m/s (for the animation rate). */
  speed = 0;
  /** The shaft the player is in, if any. */
  ride: ShaftRide | null = null;
  private readonly rides: ShaftRide[];
  /** Moving walkways (the list may change while the game runs). */
  belts: Belt[] = [];
  /** Whether the player stands on a moving walkway. */
  onBelt = false;
  /** Pull downward (m/s²); less on small worlds. */
  gravity = GRAVITY;
  /** Below this height the player has fallen out of the world and is brought back. */
  bottom = -50;
  private airTime = 0;
  private jumping = false;
  /** Seconds left in which the shaft's field lets go of the rider, for a jump at a stop. */
  private hop = 0;

  constructor(
    private readonly world: CollisionWorld,
    shafts: ShaftSpec[],
  ) {
    this.rides = shafts.map((s) => new ShaftRide(s));
  }

  teleport(x: number, y: number, z: number, yaw = this.yaw): void {
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.ride = null;
    this.onGround = false;
  }

  private shaftAt(): ShaftRide | null {
    for (const r of this.rides) {
      const s = r.spec;
      const d = Math.hypot(this.position.x - s.x, this.position.z - s.z);
      const lo = s.stops[0]!.y - 0.3;
      const hi = s.stops[s.stops.length - 1]!.y + 0.6;
      if (d < s.radius && this.position.y > lo && this.position.y < hi) return r;
    }
    return null;
  }

  /**
   * @param cameraYaw the direction "forward" means, radians about Y
   */
  update(dt: number, input: Input, cameraYaw: number): void {
    // what the player asks for, in the camera's frame
    let fx = 0;
    let fz = 0;
    if (input.held("KeyW", "ArrowUp")) fz += 1;
    if (input.held("KeyS", "ArrowDown")) fz -= 1;
    if (input.held("KeyD", "ArrowRight")) fx -= 1;
    if (input.held("KeyA", "ArrowLeft")) fx += 1;
    const len = Math.hypot(fx, fz);
    const moving = len > 0;
    let dirX = 0;
    let dirZ = 0;
    if (moving) {
      fx /= len;
      fz /= len;
      const s = Math.sin(cameraYaw);
      const c = Math.cos(cameraYaw);
      dirX = fz * s + fx * c;
      dirZ = fz * c - fx * s;
    }

    // at a stop, Space with a direction held is a jump (to step out over a sill), not a ride up
    if (this.hop > 0) this.hop -= dt;
    if (this.ride && moving && input.hit("Space") && this.ride.arrived(this.position.y)) {
      this.hop = (2 * JUMP_SPEED) / -this.gravity + 0.05;
      this.ride = null;
      this.velocity.y = JUMP_SPEED;
      this.onGround = false;
      this.jumping = true;
    }
    const shaft = this.hop > 0 ? null : this.shaftAt();
    // back into the field after a jump: it catches the rider gently, without the fall's speed
    if (shaft && !this.ride) shaft.enter(this.position.y, this.jumping ? 0 : this.velocity.y);
    if (!shaft && this.ride) this.velocity.y = 0;
    this.ride = shaft;

    const running = input.held("ShiftLeft", "ShiftRight");
    const top = this.ride ? 1.25 : running ? RUN_SPEED : WALK_SPEED;
    const wantX = dirX * (moving ? top : 0);
    const wantZ = dirZ * (moving ? top : 0);
    const k = 1 - Math.exp(-dt * (this.ride ? 5 : this.onGround ? 12 : 2.5));
    this.velocity.x += (wantX - this.velocity.x) * k;
    this.velocity.z += (wantZ - this.velocity.z) * k;

    if (!this.ride && this.onGround && input.hit("Space")) {
      this.velocity.y = JUMP_SPEED;
      this.onGround = false;
      this.jumping = true;
    }
    if (this.ride) this.updateRide(dt, input);
    else this.updateWalk(dt);
    if (this.onGround || this.ride) this.jumping = false;

    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (moving) {
      const want = Math.atan2(dirX, dirZ);
      let d = want - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-dt * 10));
    }
    if (this.ride) this.gait = "float";
    else if (!this.onGround && (this.jumping || this.airTime > 0.25)) this.gait = "fall";
    else if (this.speed > (WALK_SPEED + RUN_SPEED) / 2) this.gait = "run";
    else if (this.speed > 0.15) this.gait = "walk";
    else this.gait = "idle";
  }

  private updateWalk(dt: number): void {
    const steps = 4;
    const h = dt / steps;
    let grounded = false;
    for (let i = 0; i < steps; i++) {
      if (this.onGround) this.velocity.y = STICK;
      else this.velocity.y += this.gravity * h;
      const idle = this.onGround && Math.abs(this.velocity.x) < 0.02 && Math.abs(this.velocity.z) < 0.02 && !this.onBelt;
      _move.copy(this.velocity).multiplyScalar(h);
      // Standing still on a slope: no gravity step, or the push-out would creep downhill.
      if (idle) _move.set(0, -0.004, 0);
      // a moving walkway carries whoever stands on it
      if (this.onGround && this.belts.length) {
        beltVelocity(this.belts, this.position, _belt);
        _move.addScaledVector(_belt, h);
        this.onBelt = _belt.lengthSq() > 0;
      } else this.onBelt = false;
      const wasGround = this.onGround;
      _p0.copy(this.position);
      this.position.add(_move);
      this.world.resolveCapsule(this.position, PLAYER_RADIUS, PLAYER_HEIGHT, _push);
      let pushedUp = _push.y > Math.abs(_move.y) * 0.25 && _push.y > 1e-5;
      if (wasGround && !idle && this.stepUp(_move)) {
        pushedUp = true;
        _push.set(0, 0, 0);
      }
      if (idle && pushedUp) {
        // undo the sideways part of the push
        this.position.x -= _push.x;
        this.position.z -= _push.z;
      }
      if (pushedUp) grounded = true;
      this.onGround = pushedUp;
      if (pushedUp && this.velocity.y < 0) this.velocity.y = 0;
      // walls take away the speed into them
      if (!idle && _push.lengthSq() > 1e-10) {
        const hx = _push.x;
        const hz = _push.z;
        const hl = Math.hypot(hx, hz);
        if (hl > 1e-5 && Math.abs(_push.y) < hl) {
          const nx = hx / hl;
          const nz = hz / hl;
          const into = this.velocity.x * nx + this.velocity.z * nz;
          if (into < 0) {
            this.velocity.x -= into * nx;
            this.velocity.z -= into * nz;
          }
        }
      }
    }
    this.onGround = grounded;
    this.airTime = grounded ? 0 : this.airTime + dt;
    if (this.position.y < this.bottom) this.teleport(0, 0.1, 60);
  }

  /**
   * When a low edge blocks the way: try the same move with the feet raised by up to STEP_UP,
   * and if it goes further and there is floor under the feet there, stand on it.
   */
  private stepUp(move: THREE.Vector3): boolean {
    const want = Math.hypot(move.x, move.z);
    if (want < 1e-5) return false;
    const got = Math.hypot(this.position.x - _p0.x, this.position.z - _p0.z);
    if (got > want * 0.7) return false;
    _p1.set(_p0.x + move.x, _p0.y + STEP_UP, _p0.z + move.z);
    this.world.resolveCapsule(_p1, PLAYER_RADIUS, PLAYER_HEIGHT, _push2);
    const got2 = Math.hypot(_p1.x - _p0.x, _p1.z - _p0.z);
    if (got2 < got + want * 0.3) return false;
    // floor under the feet: under the middle and under the leading edge
    const dx = move.x / want;
    const dz = move.z / want;
    let top = -Infinity;
    for (const f of [0, 0.5, 0.95]) {
      _probe.set(_p1.x + dx * PLAYER_RADIUS * f, _p1.y + 0.05, _p1.z + dz * PLAYER_RADIUS * f);
      const gy = this.world.groundBelow(_probe, STEP_UP + 0.15);
      if (gy !== null && gy > top) top = gy;
    }
    if (top <= _p0.y + 0.004 || top > _p0.y + STEP_UP + 0.01) return false;
    this.position.set(_p1.x, top + 0.002, _p1.z);
    return true;
  }

  private updateRide(dt: number, input: Input): void {
    const ride = this.ride!;
    const spec = ride.spec;
    const y = this.position.y;
    const up = input.hit("Space", "KeyE", "PageUp") || (ride.arrived(y) && input.held("Space", "KeyE", "PageUp"));
    const down = input.hit("KeyC", "KeyQ", "PageDown") || (ride.arrived(y) && input.held("KeyC", "KeyQ", "PageDown"));
    if (up && !down) ride.request(1, y);
    if (down && !up) ride.request(-1, y);
    for (let i = 0; i < ride.stops.length; i++) {
      if (input.hit(`Digit${i}`, `Numpad${i}`)) ride.goTo(i);
    }
    const travelling = !ride.arrived(y);
    if (travelling) {
      // the field draws the rider to the middle, clear of the deck edges
      const k = 1 - Math.exp(-dt * 2.5);
      this.velocity.x += ((spec.x - this.position.x) * 1.5 - this.velocity.x) * k;
      this.velocity.z += ((spec.z - this.position.z) * 1.5 - this.velocity.z) * k;
    }
    const steps = 3;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.position.x += this.velocity.x * h;
      this.position.z += this.velocity.z * h;
      this.position.y = ride.step(this.position.y, h);
      const yHeld = this.position.y;
      this.world.resolveCapsule(this.position, PLAYER_RADIUS, PLAYER_HEIGHT, _push);
      this.position.y = yHeld;
    }
    this.velocity.y = ride.speed;
    this.onGround = !travelling;
    this.airTime = 0;
  }
}
