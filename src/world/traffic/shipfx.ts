import * as THREE from "three";
import { canvas, radialSpot, texture } from "../../engine/textures";
import type { Nozzle } from "./models";
import type { SphereShip } from "./sky";

/** How clear the port's haze leaves something this far off (the scene's FogExp2 outside). */
const HAZE = 0.00042;
const seen = (dist: number) => Math.exp(-((HAZE * dist) ** 2));

let plumeTex: THREE.CanvasTexture | null = null;
let fieldTex: THREE.CanvasTexture | null = null;
let mouthTex: THREE.CanvasTexture | null = null;
let swirlTex: THREE.CanvasTexture | null = null;
let dustTex: THREE.CanvasTexture | null = null;

/** A jet of plasma along a tube: white-hot at the nozzle, thinning to nothing at its end. */
function plumeTexture(): THREE.CanvasTexture {
  plumeTex ??= texture(
    canvas(8, 128, (ctx, w, h) => {
      // the canvas' bottom is the nozzle end of the tube (v = 0)
      const g = ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, "rgba(235,245,255,1)");
      g.addColorStop(0.12, "rgba(170,205,255,0.85)");
      g.addColorStop(0.45, "rgba(90,140,255,0.35)");
      g.addColorStop(1, "rgba(60,90,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
    { repeat: false },
  );
  return plumeTex;
}

/** A slow spiral of haze, as a disc seen from below: soft arms winding in to a calm eye. */
function swirlTexture(): THREE.CanvasTexture {
  swirlTex ??= texture(
    canvas(384, 384, (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      const arms = 3;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = (x + 0.5) / w - 0.5;
          const dy = (y + 0.5) / h - 0.5;
          const r = Math.hypot(dx, dy) * 2;
          if (r >= 1) continue;
          const a = Math.atan2(dy, dx);
          // arms of a log spiral, broken up a little so they read as cloud, not as a pattern
          const wobble = 0.6 * Math.sin(a * 5 + r * 9) + 0.4 * Math.sin(a * 11 - r * 17);
          const phase = arms * a + 7.5 * Math.log(r + 0.03) + wobble;
          const band = (0.5 + 0.5 * Math.cos(phase)) ** 1.6;
          const eye = Math.min(1, (r / 0.16) ** 2);
          const edge = (1 - r) ** 1.3;
          const alpha = edge * eye * (0.25 + 0.75 * band) * (0.85 + 0.15 * Math.sin(a * 3 + r * 23));
          const i = (y * w + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
          img.data[i + 3] = Math.round(255 * Math.min(1, alpha));
        }
      }
      ctx.putImageData(img, 0, 0);
    }),
    { repeat: false },
  );
  return swirlTex;
}

/** Streaks of dust round a curtain, thick near the ground and thinning upward. */
function dustTexture(): THREE.CanvasTexture {
  dustTex ??= texture(
    canvas(512, 64, (ctx, w, h) => {
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 420; i++) {
        const x = rnd() * w;
        const y = h * (0.35 + 0.65 * rnd() ** 0.6);
        const len = 20 + rnd() * 70;
        const g = ctx.createLinearGradient(x, 0, x + len, 0);
        const a = 0.05 + rnd() * 0.08;
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(3)})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        const y0 = y - 2 - rnd() * 5;
        const hh = 3 + rnd() * 8;
        ctx.fillRect(x, y0, len, hh);
        // and its part that runs off the right edge, wrapped round
        if (x + len > w) {
          ctx.save();
          ctx.translate(-w, 0);
          ctx.fillRect(x, y0, len, hh);
          ctx.restore();
        }
      }
      // fade out toward the top
      ctx.globalCompositeOperation = "destination-in";
      const f = ctx.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, "rgba(0,0,0,0)");
      f.addColorStop(0.6, "rgba(0,0,0,0.8)");
      f.addColorStop(1, "rgba(0,0,0,1)");
      ctx.fillStyle = f;
      ctx.fillRect(0, 0, w, h);
    }),
  );
  dustTex.wrapT = THREE.ClampToEdgeWrapping;
  return dustTex;
}

const additive = (map: THREE.Texture) =>
  new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false });

/**
 * What a big ship shows of its drives: the field glow under its pole, a jet from each nozzle as
 * hard as it burns, dust whirled up off its field and the vortex it leaves in the haze.
 */
export class ShipFx {
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly field: THREE.Mesh;
  private readonly plumes: { group: THREE.Group; mats: THREE.MeshBasicMaterial[]; nz: Nozzle }[] = [];
  private readonly dust: THREE.Group;
  private readonly dustMats: THREE.MeshBasicMaterial[] = [];
  private readonly vortex: THREE.Mesh;

  /** For a ship drawn from a model `size` metres across with these nozzles. */
  constructor(
    readonly size: number,
    nozzles: readonly Nozzle[],
  ) {
    const R = size / 2;
    this.object.name = "shipFx";
    this.object.add(this.body);
    fieldTex ??= radialSpot("rgba(150,245,255,1)", "rgba(40,160,255,0)");
    mouthTex ??= radialSpot("rgba(240,248,255,1)", "rgba(120,170,255,0)");
    this.field = new THREE.Mesh(new THREE.CircleGeometry(R * 0.62, 48), additive(fieldTex));
    this.field.rotation.x = -Math.PI / 2;
    this.field.position.y = -R * 0.02;
    this.field.renderOrder = 7;
    this.body.add(this.field);
    // a jet: a tube widening from the nozzle (y = 0) to its end (y = 1), and a bright mouth
    const tube = new THREE.CylinderGeometry(1.9, 1, 1, 18, 1, true).translate(0, 0.5, 0);
    const core = new THREE.CylinderGeometry(0.9, 0.55, 1, 14, 1, true).translate(0, 0.5, 0);
    const mouth = new THREE.CircleGeometry(1, 20);
    const up = new THREE.Vector3(0, 1, 0);
    for (const nz of nozzles) {
      const group = new THREE.Group();
      group.position.copy(nz.pos);
      group.quaternion.setFromUnitVectors(up, nz.dir);
      const mats = [additive(plumeTexture()), additive(plumeTexture()), additive(mouthTex)];
      const outer = new THREE.Mesh(tube, mats[0]);
      const inner = new THREE.Mesh(core, mats[1]);
      const disc = new THREE.Mesh(mouth, mats[2]);
      disc.rotation.x = -Math.PI / 2;
      // the tube is scaled per frame: radius from the nozzle, length from the burn
      outer.userData.r = R * 0.03;
      inner.userData.r = R * 0.03;
      inner.userData.core = true;
      disc.scale.setScalar(R * 0.05);
      for (const m of [outer, inner, disc]) {
        m.renderOrder = 8;
        group.add(m);
      }
      group.visible = false;
      this.plumes.push({ group, mats, nz });
      this.body.add(group);
    }
    // dust: two curtains turning opposite ways, at the field (world frame)
    this.dust = new THREE.Group();
    for (const [r, h, spin] of [
      [0.56, 0.16, 1],
      [0.72, 0.1, -1],
    ] as const) {
      const mat = new THREE.MeshBasicMaterial({ map: dustTexture().clone(), color: "#cdbda3", transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
      mat.map!.repeat.set(3, 1);
      mat.map!.needsUpdate = true;
      mat.userData.spin = spin;
      this.dustMats.push(mat);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(size * r * 1.06, size * r, size * h, 64, 1, true).translate(0, (size * h) / 2, 0), mat);
      m.renderOrder = 6;
      this.dust.add(m);
    }
    this.object.add(this.dust);
    // the vortex in the haze: a disc seen from below, its radius set per frame
    this.vortex = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.MeshBasicMaterial({ map: swirlTexture(), color: "#ffffff", transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }),
    );
    this.vortex.rotation.x = -Math.PI / 2;
    this.vortex.renderOrder = 5;
    this.object.add(this.vortex);
    this.object.traverse((n) => (n.frustumCulled = false));
  }

  /** Follows the ship this frame; `viewer` is where the camera roughly is (for the haze). */
  update(ship: SphereShip, time: number, viewer: THREE.Vector3): void {
    const s = ship.d / this.size;
    const R = ship.d / 2;
    this.body.visible = ship.visible;
    if (ship.visible) {
      this.body.position.copy(ship.position);
      this.body.rotation.y = ship.yaw;
      this.body.scale.setScalar(s);
      const clear = seen(viewer.distanceTo(ship.position));
      const fm = this.field.material as THREE.MeshBasicMaterial;
      fm.opacity = 0.75 * ship.field * clear;
      this.field.visible = fm.opacity > 0.01;
      this.plumes.forEach((p, i) => {
        const burn = ship.burn[i] ?? 0;
        p.group.visible = burn > 0.03 && clear > 0.01;
        if (!p.group.visible) return;
        // a flicker that is not the same on every nozzle
        const flick = 0.9 + 0.1 * Math.sin(time * 37 + i * 2.3) * Math.sin(time * 23 + i);
        const len = (this.size / 2) * (0.25 + 0.9 * burn) * flick;
        for (const m of p.group.children) {
          const r = m.userData.r as number | undefined;
          if (r !== undefined) m.scale.set(r, m.userData.core ? len * 0.45 : len, r);
        }
        p.mats[0]!.opacity = 0.55 * burn * clear;
        p.mats[1]!.opacity = 0.95 * burn * clear;
        p.mats[2]!.opacity = Math.min(1, 1.2 * burn) * clear;
      });
    }
    // dust round the field
    const dust = ship.dust;
    this.dust.visible = dust > 0.01;
    if (this.dust.visible) {
      this.dust.position.set(ship.dustAt.x, 0.2, ship.dustAt.z);
      this.dust.scale.setScalar(s * (0.9 + 0.25 * (1 - dust)));
      for (const m of this.dustMats) {
        m.opacity = 0.85 * dust;
        m.map!.offset.x = (time * 0.035 * (m.userData.spin as number)) % 1;
      }
    }
    // the vortex: opens, turns slower as it spreads, and fades
    const age = ship.vortexAge;
    const life = 70;
    this.vortex.visible = age < life;
    if (this.vortex.visible) {
      const k = age / life;
      this.vortex.position.copy(ship.vortexAt);
      this.vortex.scale.setScalar(R * (2 + 6 * Math.sqrt(k)));
      this.vortex.rotation.z = -1.6 * Math.sqrt(age);
      (this.vortex.material as THREE.MeshBasicMaterial).opacity = 0.7 * Math.min(1, age / 5) * (1 - k) ** 1.2;
    }
  }
}
