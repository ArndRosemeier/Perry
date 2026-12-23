import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

const vertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** View-space position from the depth buffer, whichever way round it is stored. */
const reconstruct = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform mat4 uProj;
uniform bool uReversed;
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  float n = uReversed ? d : d * 2.0 - 1.0;
  return -uProj[3][2] / max(n + uProj[2][2], 1e-12);
}
vec3 viewPos(vec2 uv, float z) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(-z * (ndc.x + uProj[2][0]) / uProj[0][0], -z * (ndc.y + uProj[2][1]) / uProj[1][1], z);
}
vec2 project(vec3 p) {
  return vec2(-p.x * uProj[0][0] / p.z - uProj[2][0], -p.y * uProj[1][1] / p.z - uProj[2][1]) * 0.5 + 0.5;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/**
 * Half resolution: how much each point is shut in by what is around it (alpha of the first
 * output is the occlusion) and, for level floors, what a polished floor would mirror there.
 */
const gather = /* glsl */ `
${reconstruct}
uniform vec2 uTexel;
uniform vec3 uUp;
uniform float uFloor;
uniform float uFar;
uniform vec3 uAmbient;

vec3 normalAt(vec2 uv, vec3 p) {
  vec2 dx = vec2(uTexel.x, 0.0), dy = vec2(0.0, uTexel.y);
  vec3 r = viewPos(uv + dx, viewZ(uv + dx)) - p, l = p - viewPos(uv - dx, viewZ(uv - dx));
  vec3 u = viewPos(uv + dy, viewZ(uv + dy)) - p, d = p - viewPos(uv - dy, viewZ(uv - dy));
  // the nearer neighbour on each axis lies on the same surface
  vec3 h = abs(r.z) < abs(l.z) ? r : l;
  vec3 v = abs(u.z) < abs(d.z) ? u : d;
  return normalize(cross(h, v));
}

void main() {
  float z = viewZ(vUv);
  if (-z > uFar) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 p = viewPos(vUv, z);
  vec3 n = normalAt(vUv, p);
  float noise = ign(gl_FragCoord.xy);

  // occlusion: a spiral of samples over a disc that is about a metre wide in the world
  float radius = clamp(0.35 + -z * 0.02, 0.4, 3.0);
  float rs = min(radius * uProj[1][1] / -z * 0.5, 0.16);
  float aspect = uProj[0][0] / uProj[1][1];
  float occ = 0.0;
  const int N = 14;
  for (int i = 0; i < N; i++) {
    float a = (float(i) + noise) / float(N);
    float ang = float(i) * 2.39996 + noise * 6.2831853;
    vec2 q = vUv + vec2(cos(ang) * aspect, sin(ang)) * rs * sqrt(a);
    vec3 s = viewPos(q, viewZ(q)) - p;
    float d2 = dot(s, s);
    float c = dot(s, n) - 0.012 * (1.0 + -z * 0.08);
    occ += max(0.0, c) / (sqrt(d2) + 1e-3) * max(0.0, 1.0 - d2 / (radius * radius));
  }
  float ao = clamp(1.0 - 2.1 * occ / float(N), 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(uFar * 0.5, uFar, -z));

  // a level surface: walk the mirrored ray across the picture until it passes behind something
  vec3 mirror = vec3(0.0);
  float hitW = 0.0;
  if (uFloor > 0.0 && dot(n, uUp) > 0.995) {
    vec3 v = normalize(p);
    float cosI = clamp(-dot(v, uUp), 0.0, 1.0);
    float fresnel = 0.035 + 0.965 * pow(1.0 - cosI, 5.0);
    if (fresnel > 0.05) {
      vec3 r = reflect(v, uUp);
      float t = 0.12 + -z * 0.01;
      float stepLen = t;
      vec2 at = vec2(-1.0);
      for (int i = 0; i < 30; i++) {
        vec3 q = p + r * (t + stepLen * noise);
        if (q.z > -0.05) break;
        vec2 uv = project(q);
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
        float sz = viewZ(uv);
        float behind = sz - q.z;
        if (behind > 0.0 && behind < stepLen * 1.6 + 0.3) {
          // close in on the crossing
          float lo = t - stepLen, hi = t + stepLen * noise;
          for (int k = 0; k < 5; k++) {
            float m = 0.5 * (lo + hi);
            vec3 qm = p + r * m;
            if (viewZ(project(qm)) > qm.z) hi = m; else lo = m;
          }
          at = project(p + r * hi);
          break;
        }
        t += stepLen;
        stepLen *= 1.24;
      }
      if (at.x >= 0.0) {
        vec2 e = smoothstep(vec2(0.0), vec2(0.08), at) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - at);
        // farther mirrored things blur into the floor's grain
        vec3 c = vec3(0.0);
        float b = clamp(t * 0.0011, 0.001, 0.012);
        for (int k = 0; k < 5; k++) {
          float an = (float(k) + noise) * 1.2566;
          c += min(texture2D(tColor, at + vec2(cos(an) * 0.5, sin(an) * 1.6) * b).rgb, vec3(6.0));
        }
        mirror = c / 5.0;
        hitW = fresnel * e.x * e.y * uFloor;
      }
    }
  }
  mirror = mirror == mirror ? mirror : vec3(0.0);
  // the surface already carries the sky's reflection there: put the mirrored thing in its place
  gl_FragColor = vec4(clamp((mirror - uAmbient) * hitW, -1.0, 8.0), ao);
}`;

const composite = /* glsl */ `
${reconstruct}
uniform sampler2D tGather;
uniform vec2 uHalf;
uniform float uAo;
uniform float uGather;

void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  // one broken pixel would spread through the bloom over half the picture
  if (!(c.r < 1e5 && c.g < 1e5 && c.b < 1e5 && c.r > -1.0 && c.g > -1.0 && c.b > -1.0)) c = vec3(0.0);
  c = clamp(c, 0.0, 80.0);
  if (uGather > 0.0) {
    float z = viewZ(vUv);
    vec4 sum = vec4(0.0);
    float w = 0.0;
    for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) {
      vec2 uv = vUv + (vec2(float(x), float(y)) + 0.5) * uHalf;
      float k = exp(-abs(viewZ(uv) - z) / (0.04 + 0.03 * -z)) + 1e-4;
      sum += texture2D(tGather, uv) * k;
      w += k;
    }
    sum /= w;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float ao = mix(1.0, sum.a, uAo * (1.0 - smoothstep(0.9, 2.2, lum)));
    // shut-in corners keep a little of the surface's own colour
    c *= mix(vec3(ao), vec3(1.0), 0.08 * (1.0 - ao));
    c = max(c + sum.rgb, c * 0.25);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/**
 * Screen-space finish over the rendered scene, before bloom: contact shadows, the mirror image in
 * polished floors, and a guard against broken pixels.
 */
export class SurfacePass extends Pass {
  /** How strongly level floors mirror (0 = matt ground). */
  floor = 1;
  /** Strength of the contact shadows. */
  occlusion = 0.85;
  /** What floors mirror where nothing is hit: taken out where something is. */
  readonly ambient = new THREE.Vector3(0.18, 0.23, 0.29);
  private readonly half: THREE.WebGLRenderTarget;
  private readonly gather: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    /** Off on low quality: only the guard stays. */
    private readonly full: boolean,
  ) {
    super();
    this.half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    const shared = () => ({ tColor: { value: null }, tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uReversed: { value: false } });
    this.gather = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: gather,
      uniforms: { ...shared(), uTexel: { value: new THREE.Vector2() }, uUp: { value: new THREE.Vector3() }, uFloor: { value: 1 }, uFar: { value: 600 }, uAmbient: { value: this.ambient } },
      depthTest: false,
      depthWrite: false,
    });
    this.final = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: composite,
      uniforms: { ...shared(), tGather: { value: this.half.texture }, uHalf: { value: new THREE.Vector2() }, uAo: { value: 1 }, uGather: { value: full ? 1 : 0 } },
      depthTest: false,
      depthWrite: false,
    });
  }

  override setSize(w: number, h: number): void {
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.gather.uniforms.uTexel!.value.set(1 / w, 1 / h);
    this.final.uniforms.uHalf!.value.set(2 / w, 2 / h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    for (const m of [this.gather, this.final]) {
      m.uniforms.tColor!.value = readBuffer.texture;
      m.uniforms.tDepth!.value = readBuffer.depthTexture;
      m.uniforms.uProj!.value.copy(this.camera.projectionMatrix);
      m.uniforms.uReversed!.value = renderer.state.buffers.depth.getReversed();
    }
    if (this.full) {
      this.gather.uniforms.uUp!.value.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse);
      this.gather.uniforms.uFloor!.value = this.floor;
      this.quad.material = this.gather;
      renderer.setRenderTarget(this.half);
      this.quad.render(renderer);
    }
    this.final.uniforms.uAo!.value = this.occlusion;
    this.quad.material = this.final;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

/**
 * Keeps the frame rate up: when frames take too long the picture is drawn at a lower resolution,
 * and sharpened again once there is time to spare.
 */
export class ResolutionGovernor {
  private sum = 0;
  private n = 0;
  private calm = 0;

  constructor(
    readonly max: number,
    readonly min: number,
    private readonly apply: (ratio: number) => void,
    public ratio = max,
  ) {}

  frame(dt: number): void {
    if (dt <= 0 || dt > 0.25) return; // a pause or a hidden tab says nothing about speed
    this.sum += dt;
    this.n++;
    if (this.sum < 1.2) return;
    const avg = this.sum / this.n;
    this.sum = this.n = 0;
    let want = this.ratio;
    if (avg > 1 / 42) {
      want = Math.max(this.min, this.ratio * (avg > 1 / 25 ? 0.75 : 0.87));
      this.calm = 0;
    } else if (avg < 1 / 55) {
      if (++this.calm >= 4) {
        want = Math.min(this.max, this.ratio * 1.12);
        this.calm = 0;
      }
    } else this.calm = 0;
    if (Math.abs(want - this.ratio) > 0.01) {
      this.ratio = want;
      this.apply(want);
    }
  }
}
