import * as THREE from "three";
import { TAU } from "../engine/builder";
import { SHAFT_R, CY, DECKS } from "./korvette/layout";
import type { PanoramaSlot } from "./korvette/interior";

/** The visible field of the antigrav shaft: faint rings that drift the way the rider is pulled. */
export function shaftField(o: { radius?: number; y0?: number; y1?: number } = {}): { mesh: THREE.Mesh; update(dt: number, flow: number, riderY: number, active: number): void } {
  const top = o.y1 ?? DECKS[DECKS.length - 1]!.y + 2.8;
  const bottom = o.y0 ?? 0;
  const radius = o.radius ?? SHAFT_R - 0.14;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: { uPhase: { value: 0 }, uRider: { value: 0 }, uActive: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform float uPhase, uRider, uActive, uTime;
      void main() {
        float rings = smoothstep(0.82, 1.0, sin((vPos.y - uPhase) * 5.2) * 0.5 + 0.5);
        float near = exp(-pow((vPos.y - uRider - 0.9) * 0.28, 2.0));
        float shimmer = 0.6 + 0.4 * sin(atan(vPos.x, vPos.z) * 8.0 + uTime * 0.7 + vPos.y * 0.6);
        float a = (0.035 + rings * 0.11 * shimmer) * (0.35 + 0.65 * near * (0.4 + uActive));
        gl_FragColor = vec4(vec3(0.35, 0.85, 1.0) * a * 1.6, a);
      }`,
  });
  const g = new THREE.CylinderGeometry(radius, radius, top - bottom, 48, 1, true);
  g.translate(0, (top + bottom) / 2, 0);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = "shaftField";
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return {
    mesh,
    update(dt, flow, riderY, active) {
      mat.uniforms.uPhase!.value += flow * dt;
      mat.uniforms.uTime!.value += dt;
      mat.uniforms.uRider!.value = riderY;
      mat.uniforms.uActive!.value += (active - mat.uniforms.uActive!.value) * Math.min(1, dt * 4);
    },
  };
}

/** The Zentrale's panorama screen: the view outside the ship, all the way round the room. */
export function panoramaScreen(slot: PanoramaSlot, view: THREE.CubeTexture): THREE.Group {
  const group = new THREE.Group();
  group.name = "panorama";
  const h = slot.y1 - slot.y0;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: { uView: { value: view }, uMid: { value: (slot.y0 + slot.y1) / 2 }, uHalf: { value: h / 2 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      uniform samplerCube uView;
      uniform float uMid, uHalf, uTime;
      void main() {
        float v = (vWorld.y - uMid) / uHalf;              // -1 .. 1 up the screen
        vec3 dir = normalize(vec3(vWorld.x, length(vWorld.xz) * (v * 0.5 + 0.05), vWorld.z));
        vec3 col = textureCube(uView, vec3(-dir.x, dir.y, dir.z)).rgb;
        // a display, not a window: a faint line raster, a soft edge, a reticle grid
        float a = atan(vWorld.x, vWorld.z);
        float grid = smoothstep(0.985, 1.0, cos(a * 36.0)) * 0.10 + smoothstep(0.97, 1.0, cos(v * 3.14159 * 4.0)) * 0.06;
        col = col * (0.92 + 0.08 * sin(vWorld.y * 260.0)) + vec3(0.25, 0.7, 1.0) * grid;
        col *= 0.62 * (1.0 - 0.35 * pow(abs(v), 6.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  for (const [a0, a1] of slot.arcs) {
    const g = new THREE.CylinderGeometry(slot.radius, slot.radius, h, Math.ceil(((a1 - a0) / TAU) * 96), 1, true, a0, a1 - a0);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.y = (slot.y0 + slot.y1) / 2;
    group.add(mesh);
  }
  void CY;
  return group;
}

/** The shimmering field in the transmitter's arch. */
export function transmitterMaterial(): { material: THREE.ShaderMaterial; update(dt: number): void } {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      uniform float uTime;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
      void main() {
        vec2 p = vP - vec2(0.0, 1.9);
        float r = length(p);
        float swirl = noise(vec2(atan(p.y, p.x) * 2.0 + uTime * 0.35, r * 2.4 - uTime * 0.9));
        float fine = noise(p * 9.0 + vec2(0.0, uTime * 1.6));
        float a = (0.28 + 0.5 * swirl + 0.22 * fine) * smoothstep(2.6, 0.2, r) + 0.25 * smoothstep(1.2, 1.6, abs(p.x));
        vec3 col = mix(vec3(0.25, 0.35, 1.0), vec3(0.75, 0.55, 1.0), swirl);
        gl_FragColor = vec4(col * a * 1.5, a * 0.7);
      }`,
  });
  return { material, update: (dt) => (material.uniforms.uTime!.value += dt) };
}

/** The holo tank's picture: the ship itself, turning slowly. */
export function holoShip(): { object: THREE.Object3D; update(dt: number): void } {
  const g = new THREE.Group();
  const line = new THREE.LineBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const sphere = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(0.55, 16, 10)), line);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  ring.rotation.x = Math.PI / 2;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.56, 20, 14), new THREE.MeshBasicMaterial({ color: 0x1a7fb0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  g.add(sphere, ring, shaft, glow);
  for (let i = 0; i < 12; i++) {
    const a = 0.26 + (i * TAU) / 12;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 5), line);
    leg.position.set(Math.sin(a) * 0.4, -0.62, Math.cos(a) * 0.4);
    leg.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45);
    g.add(leg);
  }
  g.scale.setScalar(1.15);
  return { object: g, update: (dt) => (g.rotation.y += dt * 0.25) };
}
