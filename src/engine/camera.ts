import * as THREE from "three";
import type { CollisionWorld } from "./collision";
import type { Input } from "./input";

const _pivot = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();

/** Third-person camera: orbits the player's shoulder, pulled in where walls are in the way. */
export class FollowCamera {
  yaw = Math.PI;
  pitch = 0.12;
  /** Distance the player asked for (mouse wheel). */
  distance = 4.2;
  private current = 4.2;
  private readonly smoothed = new THREE.Vector3();
  private first = true;
  sensitivity = 0.0024;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly world: CollisionWorld,
  ) {}

  snap(): void {
    this.first = true;
  }

  update(dt: number, input: Input, target: THREE.Vector3): void {
    this.yaw -= input.lookX * this.sensitivity;
    this.pitch += input.lookY * this.sensitivity;
    this.pitch = Math.max(-1.25, Math.min(1.35, this.pitch));
    this.distance = Math.max(1.6, Math.min(14, this.distance * (1 + input.wheel * 0.12)));

    // follow the head height smoothly (steps, ramp), the rest directly
    if (this.first) this.smoothed.copy(target);
    else {
      this.smoothed.x = target.x;
      this.smoothed.z = target.z;
      this.smoothed.y += (target.y - this.smoothed.y) * (1 - Math.exp(-dt * 14));
    }

    // the camera looks along `forward`; it sits behind the pivot
    const cp = Math.cos(this.pitch);
    _dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    _side.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));

    _pivot.copy(this.smoothed);
    _pivot.y += 1.55;
    // shoulder offset, pulled in if a wall is beside the player
    const shoulder = 0.42;
    const sideHit = this.world.raycast(_pivot, _side, shoulder + 0.25);
    _pivot.addScaledVector(_side, sideHit === null ? shoulder : Math.max(0, sideHit - 0.25));

    let want = this.distance;
    const hit = this.world.raycast(_pivot, _dir, this.distance + 0.3);
    if (hit !== null) want = Math.max(0.35, hit - 0.3);
    // in quickly, out slowly
    if (this.first || want < this.current) this.current = want;
    else this.current += (want - this.current) * (1 - Math.exp(-dt * 4));
    this.first = false;

    this.camera.position.copy(_pivot).addScaledVector(_dir, this.current);
    this.camera.lookAt(_pivot);
  }
}
