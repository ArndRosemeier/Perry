import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Rng } from "../engine/rng";
import { type Body, BODIES, type BodyId, PORT, orientation, position } from "./bodies";
import { FAR_CLAMP, airFragment, airVertex, cloudFragment, coronaFragment, gasFragment, linearFragment, milkyFragment, ringFragment, sunFragment, surfaceFragment, surfaceVertex } from "./shaders";
import { ChunkWorkers, Surface } from "./surface";
import { type HeightMap, noise } from "./terrain";

/** The scene's axes and origin within the system: q turns the scene's axes into the system's. */
export class Frame {
  readonly q = new THREE.Quaternion();
  readonly origin = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();

  toSystem(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).applyQuaternion(this.q).add(this.origin);
  }
  toScene(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).sub(this.origin).applyQuaternion(this.inv.copy(this.q).invert());
  }
  dirToScene(v: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(v).applyQuaternion(this.inv.copy(this.q).invert());
  }
}

const col = (hex: string) => new THREE.Color(hex);
/** low ground, high ground, patches, features, steep faces */
type Palette = [string, string, string, string, string];
const PALETTES: Partial<Record<BodyId, Palette>> = {
  merkur: ["#6d655e", "#9a9088", "#7d7065", "#d8d0c4", "#5d5650"],
  venus: ["#434d2c", "#7d7050", "#33441f", "#5a7a3a", "#75654c"],
  terra: ["#5a5340", "#8a8070", "#4a5a34", "#e8ecf0", "#6a6258"],
  luna: ["#77746f", "#a8a5a0", "#8a8782", "#d0cdc8", "#6c6a66"],
  mars: ["#7a3d22", "#c27a4a", "#9a4f2a", "#f4f1ec", "#6a3a26"],
  phobos: ["#5a5048", "#7a6e62", "#6a5e52", "#8d8276", "#4d443c"],
  deimos: ["#6d6257", "#8c8073", "#7c7063", "#9c9082", "#5d534a"],
  io: ["#c9a640", "#efe08a", "#d98a3c", "#2a1a10", "#8c6a2e"],
  europa: ["#d8cbb4", "#f3efe6", "#e4dccb", "#8d5a3c", "#c0b29c"],
  ganymed: ["#6f6459", "#a59a8c", "#8b7f70", "#cfc8bd", "#6a6055"],
  kallisto: ["#4f463d", "#7a6e60", "#5d5247", "#c9c2b6", "#453d35"],
  enceladus: ["#dfe9ef", "#ffffff", "#eef4f8", "#9fc4d8", "#c4d6e0"],
  rhea: ["#a8a49e", "#d9d6d1", "#bcb8b2", "#f2f0ec", "#918d88"],
  titan: ["#4d3a1e", "#8a6a38", "#5e4826", "#a88a52", "#54401f"],
  iapetus: ["#c9beac", "#ece4d6", "#d8cebd", "#2d231a", "#a69b8a"],
  titania: ["#8d8580", "#b9b1aa", "#9d958f", "#ddd7d0", "#7b746f"],
  oberon: ["#7f746e", "#a59a92", "#8c7f78", "#cfc6be", "#6d635e"],
  triton: ["#c4a89c", "#eadcd2", "#dcc3b4", "#8aa3ac", "#a58f86"],
  pluto: ["#7a5238", "#c7a07a", "#4a2a1c", "#f3e8d8", "#6e4d38"],
  charon: ["#7d7774", "#a9a39f", "#8d7a72", "#c4beb9", "#6b6663"],
};

const GAS: Partial<Record<BodyId, { belts: string[]; turb: number; spot?: [number, number, number, number]; spotCol?: string }>> = {
  jupiter: { belts: ["#8a7a6c", "#b89c80", "#d9c4a4", "#9c6f50", "#efe4cf", "#ae7f5c", "#dcc6a2", "#8f8074"], turb: 1, spot: [0.62, -0.38, 0.69, 0.17], spotCol: "#a8664a" },
  saturn: { belts: ["#8f8a72", "#c9b483", "#dcc794", "#e8d6a8", "#efdfb6", "#e0ca96", "#c8b07c", "#a89a74"], turb: 0.32 },
  uranus: { belts: ["#9fd9de", "#a8dfe2", "#b0e3e6", "#b6e6e8", "#b8e8ea", "#b2e4e8", "#a9dfe4", "#a0d8de"], turb: 0.12 },
  neptun: { belts: ["#2c4fb0", "#3560c8", "#3f70d8", "#345fcb", "#4678e0", "#3a68d2", "#3259be", "#2a4ca8"], turb: 0.5, spot: [0.5, -0.36, -0.78, 0.13], spotCol: "#1c3580" },
};

interface View {
  body: Body;
  /** In the scene: where it is, how it is turned, and the eye in its own axes. */
  at: THREE.Vector3;
  q: THREE.Quaternion;
  matrix: THREE.Matrix4;
  cam: THREE.Vector3;
  sun: THREE.Vector3;
  dist: number;
  pixels: number;
  uniforms: Record<string, THREE.IUniform>;
  surface?: Surface;
  sphere?: THREE.Mesh;
  air?: THREE.Mesh;
  clouds?: THREE.Mesh;
  ring?: THREE.Mesh;
}

/** A tiling picture of rough ground: height, and its slope along both sides. */
function grainTexture(): THREE.DataTexture {
  const N = 512;
  const h = new Float32Array(N * N);
  const rng = new Rng(77);
  for (let o = 0, cells = 6, amp = 1; o < 7; o++, cells *= 2, amp *= 0.55) {
    const c = Math.min(cells, N);
    const g = Float32Array.from({ length: c * c }, () => rng.next());
    for (let y = 0; y < N; y++) {
      const v = (y / N) * c, j = Math.floor(v), fy = v - j, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < N; x++) {
        const u = (x / N) * c, i = Math.floor(u), fx = u - i, sx = fx * fx * (3 - 2 * fx);
        const a = g[(j % c) * c + (i % c)]!, b = g[(j % c) * c + ((i + 1) % c)]!, d = g[((j + 1) % c) * c + (i % c)]!, e = g[((j + 1) % c) * c + ((i + 1) % c)]!;
        h[y * N + x]! += amp * (a + (b - a) * sx + (d - a) * sy + (a - b - d + e) * sx * sy - 0.5);
      }
    }
  }
  let max = 0;
  for (const v of h) max = Math.max(max, Math.abs(v));
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = h[y * N + ((x + 1) % N)]! - h[y * N + ((x + N - 1) % N)]!;
      const dy = h[((y + 1) % N) * N + x]! - h[((y + N - 1) % N) * N + x]!;
      data[i * 4] = 127.5 + (127 * h[i]!) / max;
      data[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + dx * 420));
      data[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + dy * 420));
      data[i * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Star places are given for the equator; ours is the ecliptic, north up. */
function fromEquator(ra: number, dec: number, out = new THREE.Vector3()): THREE.Vector3 {
  const a = (ra * Math.PI) / 180, d = (dec * Math.PI) / 180, e = 0.4090928;
  const x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d);
  return out.set(x, -y * Math.sin(e) + z * Math.cos(e), -(y * Math.cos(e) + z * Math.sin(e)));
}

/** Stars the Imperium knows by more than their light: for the navigator's screen. */
export const STARS: { name: string; note: string; dir: THREE.Vector3 }[] = [
  { name: "Wega", note: "27 ly · the Ferrons", dir: fromEquator(279.234, 38.784) },
  { name: "M 13", note: "34,000 ly · Arkon", dir: fromEquator(250.423, 36.46) },
  { name: "Andromeda", note: "2.5 million ly", dir: fromEquator(10.685, 41.269) },
  { name: "Capella", note: "43 ly", dir: fromEquator(79.172, 45.998) },
  { name: "Sirius", note: "8.6 ly", dir: fromEquator(101.287, -16.716) },
  { name: "Aldebaran", note: "65 ly", dir: fromEquator(68.98, 16.509) },
  { name: "Rigel", note: "860 ly", dir: fromEquator(78.634, -8.202) },
  { name: "Alpha Centauri", note: "4.3 ly", dir: fromEquator(219.902, -60.834) },
];

const skyVertex = /* glsl */ `
varying vec3 vDir;
uniform mat3 uTurn;
void main() {
  vDir = uTurn * position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  ${FAR_CLAMP}
}`;

function skyMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, additive = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader,
    uniforms: { uTurn: { value: new THREE.Matrix3() }, ...uniforms },
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    ...(additive ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } : {}),
  });
}

/** Everything of the solar system that is drawn. The near world (port, ships) is drawn over it. */
export class SystemView {
  readonly object = new THREE.Group();
  readonly views = new Map<BodyId, View>();
  readonly workers = new ChunkWorkers();
  readonly rocks: { at: THREE.Vector3; r: number }[] = [];
  /** Toward the sun, in the scene. */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  /** Colour and strength of sunlight at the eye (0 in a planet's shadow). */
  readonly sunlight = new THREE.Color(1, 1, 1);
  /** Light thrown back by the nearest body, and the way it comes from. */
  readonly planetshine = new THREE.Color(0, 0, 0);
  readonly planetDir = new THREE.Vector3(0, -1, 0);
  /** Set while the ship is in linear flight: the way ahead (scene), 0..1. */
  readonly linear = { on: 0, ahead: new THREE.Vector3(0, 0, 1) };
  loaded = false;
  private readonly turnBack = new THREE.Quaternion();
  private readonly stars: THREE.Points;
  private readonly milky: THREE.Mesh;
  private readonly tunnel: THREE.Mesh;
  private readonly lights: THREE.Points;
  private readonly corona: THREE.Mesh;
  private readonly belt = new THREE.Group();
  private readonly tex: Record<string, THREE.Texture> = {};
  private clock = 0;

  constructor(private readonly reversed: boolean) {
    this.object.name = "system";
    const grain = grainTexture();
    const black = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255]), 1, 1);
    black.needsUpdate = true;
    this.tex.none = black;

    for (const b of BODIES) this.views.set(b.id, this.build(b, grain));

    const sphere = new THREE.SphereGeometry(1, 48, 32);
    const pole0 = fromEquator(192.859, 27.128);
    const core = fromEquator(266.405, -28.936);
    this.milky = new THREE.Mesh(sphere, skyMaterial(milkyFragment, { uPole: { value: pole0 }, uCore: { value: core.addScaledVector(pole0, -core.dot(pole0)).normalize() }, uLight: { value: 1 } }));
    this.milky.renderOrder = -5000;
    this.tunnel = new THREE.Mesh(sphere, skyMaterial(linearFragment, { uAhead: { value: this.linear.ahead }, uTime: { value: 0 }, uLight: { value: 1 } }));
    this.tunnel.renderOrder = -4999;
    this.stars = this.makeStars(1);
    this.lights = this.makeStars(BODIES.length);
    this.lights.renderOrder = -4998;

    this.corona = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); ${FAR_CLAMP}
}`,
        fragmentShader: coronaFragment,
        uniforms: { uTime: { value: 0 }, uGlare: { value: 1 } },
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    for (const o of [this.milky, this.tunnel, this.stars, this.lights, this.corona]) {
      o.frustumCulled = false;
      this.object.add(o);
    }
    this.makeBelt();
  }

  /** A direction in the system (toward a star), turned into the scene's axes of the last frame. */
  toScene(dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(dir).applyQuaternion(this.turnBack);
  }

  /** Pictures and heights of Terra and Luna, and the star catalogue. */
  async load(base: string): Promise<void> {
    const loader = new THREE.TextureLoader();
    const pic = async (name: string, srgb: boolean) => {
      const t = await loader.loadAsync(`${base}space/${name}`);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = 8;
      return t;
    };
    const heights = async (name: string): Promise<HeightMap> => {
      const img = await loader.loadAsync(`${base}space/${name}`);
      const { width: w, height: h } = img.image as HTMLImageElement;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img.image as HTMLImageElement, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data;
      const data = new Uint8Array(w * h);
      for (let i = 0; i < data.length; i++) data[i] = px[i * 4]!;
      img.dispose();
      return { data, w, h };
    };
    const [terra, night, clouds, luna, th, lh, stars] = await Promise.all([
      pic("terra.jpg", true), pic("terra-night.jpg", false), pic("terra-clouds.jpg", false), pic("luna.jpg", true),
      heights("terra-height.png"), heights("luna-height.png"),
      fetch(`${base}space/stars.bin`).then((r) => r.arrayBuffer()),
    ]);
    this.workers.setMaps({ terra: th, luna: lh });
    const t = this.views.get("terra")!;
    t.uniforms.uMap!.value = terra;
    t.uniforms.uNight!.value = night;
    t.uniforms.uClouds!.value = clouds;
    this.views.get("luna")!.uniforms.uMap!.value = luna;
    this.fillStars(new Float32Array(stars));
    this.loaded = true;
  }

  // --- building -------------------------------------------------------------------------------

  private build(b: Body, grain: THREE.Texture): View {
    const ray = new THREE.Vector4(0, 0, 0, 0);
    const mie = new THREE.Vector4(0, 0, 0, 0);
    if (b.air) {
      const R = b.radius;
      ray.set(b.air.rayleigh[0] * R, b.air.rayleigh[1] * R, b.air.rayleigh[2] * R, b.air.scale / R);
      mie.set(b.air.mie * R * b.air.tint[0], b.air.mie * R * b.air.tint[1], b.air.mie * R * b.air.tint[2], b.air.top / R);
    }
    const uniforms: Record<string, THREE.IUniform> = {
      uCam: { value: new THREE.Vector3() },
      uSun: { value: new THREE.Vector3(1, 0, 0) },
      uR: { value: b.radius },
      uRay: { value: ray },
      uMie: { value: mie },
      uTime: { value: 0 },
      uDrift: { value: 0 },
      uFill: { value: new THREE.Color(0, 0, 0) },
      uMap: { value: this.tex.none },
      uNight: { value: this.tex.none },
      uClouds: { value: this.tex.none },
    };
    const v: View = { body: b, at: new THREE.Vector3(), q: new THREE.Quaternion(), matrix: new THREE.Matrix4(), cam: new THREE.Vector3(), sun: new THREE.Vector3(), dist: 1, pixels: 0, uniforms };
    const fixed = (o: THREE.Object3D) => {
      o.matrixAutoUpdate = false;
      o.matrixWorldAutoUpdate = false;
      o.frustumCulled = false;
      this.object.add(o);
      return o;
    };
    const ball = (fragmentShader: string, extra: Record<string, THREE.IUniform> = {}, w = 160) => {
      const scale = b.radius;
      const g = new THREE.SphereGeometry(1, w, w / 2);
      if (b.flat) g.scale(1, 1 - b.flat, 1);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: airVertex, fragmentShader, uniforms: { ...uniforms, uScale: { value: scale }, ...extra } }));
      m.userData.scale = scale;
      return fixed(m) as THREE.Mesh;
    };
    if (b.kind === "star") v.sphere = ball(sunFragment);
    else if (b.kind === "gas") {
      const g = GAS[b.id]!;
      const belts = Array.from({ length: 8 }, (_, i) => col(g.belts[i]!));
      const s = g.spot ?? [0, 0, 1, 0];
      v.sphere = ball(gasFragment, {
        uBelt: { value: belts }, uTurb: { value: g.turb }, uSpot: { value: new THREE.Vector4(...s) }, uSpotCol: { value: col(g.spotCol ?? "#000000") },
        uRing: { value: b.id === "saturn" ? 1 : 0 }, uFlatten: { value: 1 - (b.flat ?? 0) },
      });
      if (b.id === "saturn" || b.id === "uranus") {
        const geo = new THREE.RingGeometry(1.2, 2.32, 256, 1);
        geo.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
          vertexShader: airVertex, fragmentShader: ringFragment, uniforms: { ...uniforms, uScale: { value: b.radius }, uFaint: { value: b.id === "uranus" ? 1 : 0 } },
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        }));
        m.userData.scale = b.radius;
        v.ring = fixed(m) as THREE.Mesh;
      }
    } else if (b.kind === "rock") {
      const p = PALETTES[b.id]!.map(col);
      const defines: Record<string, string> = {};
      if (b.id === "terra") Object.assign(defines, { TEXTURED: "", TERRA: "" });
      if (b.id === "luna") defines.TEXTURED = "";
      if (b.id === "mars") defines.MARSIAN = "";
      if (b.id === "io") defines.LAVA = "";
      const mat = new THREE.ShaderMaterial({
        vertexShader: surfaceVertex, fragmentShader: surfaceFragment, defines, lights: true,
        uniforms: {
          ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
          uCentre: { value: new THREE.Vector3() }, uOffset: { value: new THREE.Vector3() }, uGrain: { value: grain }, uSeed: { value: 0 },
          uLow: { value: p[0] }, uHigh: { value: p[1] }, uPatch: { value: p[2] }, uFeature: { value: p[3] }, uSteep: { value: p[4] },
          uWater: { value: col(b.id === "titan" ? "#120c05" : b.id === "venus" ? "#0b2a2c" : "#04142a") }, uPort: { value: PORT.up },
        },
      });
      Object.assign(mat.uniforms, uniforms);
      v.surface = new Surface(b.id, mat, this.workers, this.reversed);
      this.object.add(v.surface.group);
    }
    if (b.air) {
      const top = b.radius + b.air.top * 1.02;
      const g = new THREE.SphereGeometry(1, 128, 64);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        vertexShader: airVertex, fragmentShader: airFragment, uniforms: { ...uniforms, uScale: { value: top * 1.002 } }, side: THREE.BackSide, depthTest: false, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      }));
      m.userData.scale = top * 1.002;
      v.air = fixed(m) as THREE.Mesh;
    }
    if (b.id === "terra" || b.id === "venus") {
      const high = b.id === "terra" ? 7500 : 58_000;
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 320, 160), new THREE.ShaderMaterial({
        vertexShader: airVertex, fragmentShader: cloudFragment, side: THREE.DoubleSide, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { ...uniforms, uScale: { value: b.radius + high }, uHeight: { value: high }, uCover: { value: b.id === "venus" ? 1 : 0 }, uTint: { value: b.id === "venus" ? col("#fff0cc") : col("#ffffff") }, uFade: { value: 1 } },
      }));
      m.userData.scale = b.radius + high;
      m.userData.high = high;
      v.clouds = fixed(m) as THREE.Mesh;
    }
    return v;
  }

  private makeStars(n: number): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("shine", new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    const m = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
attribute vec4 shine;
varying vec3 vCol;
varying float vCut;
uniform float uLight, uRatio;
uniform mat3 uTurn;
void main() {
  // a star is a point: brighter ones are drawn a little larger, faint ones only dimmer
  float b = shine.a;
  float size = clamp(1.25 + 1.5 * pow(b, 0.42), 1.4, 6.5) * uRatio;
  gl_PointSize = size;
  vCol = shine.rgb * min(b * 1.7, 5.0) * uLight;
  vCut = size;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (uTurn * position), 1.0);
  ${FAR_CLAMP}
}`,
      fragmentShader: /* glsl */ `
varying vec3 vCol;
varying float vCut;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = exp(-dot(p, p) * 2.6) * smoothstep(1.0, 0.6, length(p));
  gl_FragColor = vec4(vCol * a, 1.0);
}`,
      uniforms: { uLight: { value: 1 }, uRatio: { value: 1 }, uTurn: { value: new THREE.Matrix3() } },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false,
    });
    const p = new THREE.Points(g, m);
    p.renderOrder = -4999;
    return p;
  }

  private fillStars(raw: Float32Array): void {
    const n = raw.length / 4;
    const pos = new Float32Array(n * 3);
    const shine = new Float32Array(n * 4);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      fromEquator(raw[i * 4]!, raw[i * 4 + 1]!, v).toArray(pos, i * 3);
      const mag = raw[i * 4 + 2]!;
      const bv = Math.max(-0.35, Math.min(1.9, raw[i * 4 + 3]!));
      // colour by the B-V index: blue-white through yellow to orange
      const t = (bv + 0.35) / 2.25;
      shine[i * 4] = 0.62 + 0.5 * Math.min(1, t * 1.6);
      shine[i * 4 + 1] = 0.74 + 0.2 * Math.min(1, t * 2) - 0.38 * Math.max(0, t - 0.5);
      shine[i * 4 + 2] = 1.15 - 0.85 * t;
      shine[i * 4 + 3] = Math.pow(10, -0.3 * (mag - 0.6));
    }
    const g = this.stars.geometry;
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("shine", new THREE.BufferAttribute(shine, 4));
  }

  private makeBelt(): void {
    const rng = new Rng(3438);
    const mat = new THREE.MeshStandardMaterial({ name: "asteroid", color: "#7d7268", roughness: 0.95, metalness: 0.05, flatShading: false });
    const dummy = new THREE.Object3D();
    for (let k = 0; k < 4; k++) {
      const round = new THREE.IcosahedronGeometry(1, 24);
      round.deleteAttribute("normal");
      round.deleteAttribute("uv");
      const g = mergeVertices(round, 1e-5);
      const p = g.getAttribute("position");
      const v = new THREE.Vector3();
      const dents = Array.from({ length: 16 }, () => ({ d: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), r: rng.range(0.2, 0.75), h: rng.range(0.05, 0.2) }));
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        let h = 1 + 0.3 * noise(v.x * 1.2 + k * 9, v.y * 1.2, v.z * 1.2);
        for (let f = 3, a = 0.09; f < 40; f *= 2.1, a *= 0.5) h += a * noise(v.x * f, v.y * f + k * 5, v.z * f);
        for (const c of dents) {
          const a = v.angleTo(c.d) / c.r;
          if (a < 1.4) h += a < 1 ? c.h * (a * a * 1.15 - 1) * 0.6 : c.h * 0.09 * (1.4 - a) * 2.5;
        }
        v.multiplyScalar(h);
        p.setXYZ(i, v.x, v.y * (0.62 + 0.09 * k), v.z * 0.84);
      }
      g.computeVertexNormals();
      const count = 170;
      const mesh = new THREE.InstancedMesh(g, mat, count);
      for (let i = 0; i < count; i++) {
        const far = 1500 + 46_000 * Math.pow(rng.next(), 0.7);
        const a = rng.range(0, Math.PI * 2);
        const at = new THREE.Vector3(Math.sin(a) * far, rng.range(-0.16, 0.16) * far, Math.cos(a) * far);
        const s = 14 * Math.pow(rng.next(), -0.72);
        const size = Math.min(s, 1300);
        dummy.position.copy(at);
        dummy.rotation.set(rng.range(0, 6), rng.range(0, 6), rng.range(0, 6));
        dummy.scale.setScalar(size);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        this.rocks.push({ at, r: size * 0.95 });
      }
      mesh.frustumCulled = false;
      this.belt.add(mesh);
    }
    // the largest of them, where the marker points
    const big = new THREE.Mesh((this.belt.children[1] as THREE.InstancedMesh).geometry, mat);
    big.scale.setScalar(1200);
    this.belt.add(big);
    this.rocks.push({ at: new THREE.Vector3(), r: 1200 });
    this.belt.visible = false;
    this.object.add(this.belt);
  }

  // --- each frame -----------------------------------------------------------------------------

  /** Height of the lowest cloud layer's fade etc. use the eye; `t` is the system's time in seconds. */
  update(t: number, dt: number, frame: Frame, camera: THREE.PerspectiveCamera, height: number, ratio: number): void {
    this.clock += dt;
    camera.updateMatrixWorld();
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const eyeSys = frame.toSystem(eye);
    const inv = this.turnBack.copy(frame.q).invert();
    const focal = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const one = new THREE.Vector3(1, 1, 1);
    const turn = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(frame.q));
    const back = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(inv));
    const tunnel = this.linear.on > 0.01;

    const sys = new THREE.Vector3();
    const order: View[] = [];
    this.sunDir.copy(eyeSys).negate().normalize().applyQuaternion(inv);
    for (const v of this.views.values()) {
      position(v.body.id, t, sys);
      const rel = sys.clone().sub(eyeSys);
      v.dist = rel.length();
      v.at.copy(sys).sub(frame.origin).applyQuaternion(inv);
      orientation(v.body.id, t, v.q);
      const local = v.q.clone().invert();
      v.cam.copy(rel).negate().applyQuaternion(local);
      v.sun.copy(sys).negate().normalize().applyQuaternion(local);
      v.q.premultiply(inv);
      v.matrix.compose(v.at, v.q, one);
      v.pixels = ((2 * v.body.radius) / Math.max(v.dist, v.body.radius)) * focal;
      order.push(v);
    }
    order.sort((a, b) => b.dist - a.dist);

    // light at the eye: which bodies stand before the sun, what their air leaves of it
    this.sunlight.setRGB(1, 1, 1);
    this.planetshine.setRGB(0, 0, 0);
    let shine = 0;
    for (const v of order) {
      const b = v.body;
      if (b.kind === "star" || b.kind === "belt") continue;
      const along = v.cam.dot(v.sun);
      const side = Math.sqrt(Math.max(0, v.cam.lengthSq() - along * along)) / b.radius;
      if (along < 0) {
        const half = 0.0047 * (-along / b.radius) + 0.0005;
        const s = THREE.MathUtils.smoothstep(side, 1 - half, 1 + half);
        this.sunlight.multiplyScalar(s);
        if (b.air && side < 1.03) {
          const g = Math.exp(-Math.max(0, side - 1) / (b.air.scale / b.radius));
          this.sunlight.g *= 1 - 0.55 * g;
          this.sunlight.b *= 1 - 0.85 * g;
        }
      }
      const near = Math.min(1, (b.radius / v.dist) ** 2);
      const lit = Math.max(0, 0.5 + 0.5 * v.cam.clone().normalize().dot(v.sun)) ** 1.5;
      const c = new THREE.Color(b.color);
      this.planetshine.r += c.r * near * lit * 0.5;
      this.planetshine.g += c.g * near * lit * 0.5;
      this.planetshine.b += c.b * near * lit * 0.5;
      if (near > shine) {
        shine = near;
        this.planetDir.copy(v.at).sub(eye).normalize();
      }
    }

    // how bright the sky is round the eye: in daylight under air no stars are seen
    let day = 0;
    for (const v of order) {
      const a = v.body.air;
      if (!a) continue;
      const h = v.cam.length() - v.body.radius;
      if (h > a.top) continue;
      const up = v.cam.clone().normalize().dot(v.sun);
      day = Math.max(day, Math.exp(-Math.max(0, h) / (a.scale * 1.4)) * THREE.MathUtils.smoothstep(up, -0.22, 0.02));
    }
    const dark = Math.pow(1 - Math.min(1, day * 1.6), 3);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uLight!.value = dark;
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTurn!.value.copy(back);
    (this.milky.material as THREE.ShaderMaterial).uniforms.uLight!.value = dark;
    (this.milky.material as THREE.ShaderMaterial).uniforms.uTurn!.value.copy(turn);
    for (const p of [this.stars, this.lights]) (p.material as THREE.ShaderMaterial).uniforms.uRatio!.value = ratio;
    this.stars.visible = this.milky.visible = !tunnel;

    this.tunnel.visible = tunnel;
    if (tunnel) {
      const u = (this.tunnel.material as THREE.ShaderMaterial).uniforms;
      u.uTime!.value = this.clock;
      u.uLight!.value = this.linear.on;
    }

    const pos = this.lights.geometry.getAttribute("position") as THREE.BufferAttribute;
    const shines = this.lights.geometry.getAttribute("shine") as THREE.BufferAttribute;
    this.lights.visible = !tunnel;
    order.forEach((v, i) => {
      const b = v.body;
      const base = -4000 + i * 10;
      const show = !tunnel && v.pixels > 1.2;
      const u = v.uniforms;
      u.uCam!.value.copy(v.cam);
      u.uSun!.value.copy(v.sun);
      u.uTime!.value = b.kind === "star" ? this.clock : t % 1e7;
      u.uDrift!.value = (t * 1.1e-6) % 1;

      // from afar a point of light, as bright as the sunlight it throws back
      const c = new THREE.Color(b.color);
      const toEye = v.at.clone().sub(eye).normalize();
      toEye.toArray(pos.array, i * 3);
      const phase = 0.5 + 0.5 * v.cam.clone().normalize().dot(v.sun);
      const sunAu = position(b.id, t, sys).length() / 1.5e11;
      const flux = b.kind === "star" ? 0 : ((b.radius / 6e6) * (1.5e11 / v.dist)) ** 2 / Math.max(0.1, sunAu) ** 2;
      const s = Math.min(8, Math.pow(flux * phase * 14, 0.6)) * (1 - THREE.MathUtils.smoothstep(v.pixels, 1.2, 4)) * dark;
      shines.setXYZW(i, c.r, c.g, c.b, s);

      if (v.surface) {
        v.surface.group.visible = show;
        if (show) {
          u.uFill!.value.copy(this.planetshine).multiplyScalar(b.id === "terra" ? 0 : 0.02);
          v.surface.update(v.cam, v.matrix, focal, base + 1);
        }
      }
      for (const [m, o] of [[v.air, 0], [v.sphere, 1], [v.clouds, 2], [v.ring, 3]] as const) {
        if (!m) continue;
        m.visible = show;
        if (!show) continue;
        m.renderOrder = base + o;
        const k = m.userData.scale as number;
        m.matrixWorld.copy(v.matrix).scale(new THREE.Vector3(k, k, k));
      }
      if (v.clouds && show) {
        const away = Math.abs(v.cam.length() - b.radius - (v.clouds.userData.high as number));
        (v.clouds.material as THREE.ShaderMaterial).uniforms.uFade!.value = b.id === "terra" ? THREE.MathUtils.smoothstep(away, 300, 2600) : 1;
      }
      if (b.kind === "star") {
        this.corona.visible = !tunnel;
        this.corona.renderOrder = base + 2;
        this.corona.position.copy(v.at);
        this.corona.scale.setScalar(b.radius * 12);
        this.corona.quaternion.setFromRotationMatrix(camera.matrixWorld);
        const cu = (this.corona.material as THREE.ShaderMaterial).uniforms;
        cu.uTime!.value = this.clock;
        cu.uGlare!.value = 1;
      }
      if (b.kind === "belt") {
        this.belt.visible = !tunnel && v.dist < 3e6;
        this.belt.position.copy(v.at);
        this.belt.quaternion.copy(v.q);
      }
    });
    pos.needsUpdate = shines.needsUpdate = true;
    this.workers.dispatch();
  }
}


