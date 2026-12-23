import * as THREE from "three";

export const SUN_DIRECTION = new THREE.Vector3(0.42, 0.74, 0.52).normalize();

const vertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 0.0);
  gl_Position = projectionMatrix * vec4(p.xyz, 1.0);
  gl_Position.z = gl_Position.w; // on the far plane
}`;

const fragment = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSun;
uniform float uClouds;
uniform float uFade;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 zenith = vec3(0.105, 0.30, 0.66);
  vec3 mid = vec3(0.30, 0.56, 0.86);
  vec3 horizon = vec3(0.74, 0.84, 0.92);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zenith, smoothstep(0.15, 0.95, h));

  float sd = max(dot(d, uSun), 0.0);
  col += vec3(1.0, 0.92, 0.75) * pow(sd, 6.0) * 0.16;
  col += vec3(1.0, 0.95, 0.85) * pow(sd, 90.0) * 0.6;

  // a pale daytime moon
  vec3 moonDir = normalize(vec3(-0.55, 0.52, -0.65));
  float md = dot(d, moonDir);
  float moon = smoothstep(0.99955, 0.99975, md);
  vec3 mu = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
  vec3 mv = cross(mu, moonDir);
  vec2 mp = vec2(dot(d, mu), dot(d, mv)) * 260.0;
  float craters = 0.82 + 0.18 * fbm(mp * 1.7 + 4.0);
  float phase = smoothstep(-0.9, 0.5, mp.x * 0.9 + mp.y * 0.35);
  col = mix(col, mix(col, vec3(0.95, 0.96, 0.97) * craters, 0.75 * phase + 0.06), moon);

  // clouds on a flat layer overhead
  if (d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.12) * 1.15;
    float c = fbm(cp * 1.35 + vec2(3.7, 1.9));
    float c2 = fbm(cp * 4.2 + vec2(11.0, 5.0));
    float cover = smoothstep(0.53, 0.80, c + 0.20 * c2 - 0.08) * uClouds;
    float lit = 0.72 + 0.28 * smoothstep(0.45, 0.9, fbm(cp * 1.35 + vec2(3.7, 1.9) + uSun.xz * 0.12));
    vec3 cloud = mix(vec3(0.72, 0.78, 0.86), vec3(1.0, 0.99, 0.97), lit);
    float fade = smoothstep(0.0, 0.16, d.y);
    col = mix(col, cloud, cover * fade * 0.92);
  }

  // sun disc
  col += vec3(1.0, 0.96, 0.88) * smoothstep(0.99965, 0.99985, dot(d, uSun)) * 6.0;

  // below the horizon: the haze over the ground
  vec3 ground = vec3(0.42, 0.46, 0.50);
  col = mix(col, ground, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(col, uFade);
}`;

export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: { uSun: { value: SUN_DIRECTION.clone() }, uClouds: { value: 1 }, uFade: { value: 1 } },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: true,
    // drawn with the solid things, but lets space show through as the player climbs
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** Image-based lighting from the sky (outdoors) . */
export function skyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const sky = createSky();
  (sky.material as THREE.ShaderMaterial).uniforms.uClouds!.value = 0.8;
  sky.scale.setScalar(50);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.02, 0.1, 100).texture;
  pmrem.dispose();
  return env;
}
