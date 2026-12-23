/** GLSL shared by everything drawn in space. Lengths inside `air` are in body radii. */

export const NOISE = /* glsl */ `
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3(vec3 p, int n) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 8; i++) { if (i >= n) break; s += a * n3(p); p = p * 2.03 + vec3(17.1, 9.2, 5.3); a *= 0.5; }
  return s;
}`;

/** Single scattering in an atmosphere, seen from inside or outside. */
export const AIR = /* glsl */ `
uniform vec4 uRay;   // rgb scattering per radius, a = density scale height in radii
uniform vec4 uMie;   // rgb tint times scattering per radius, a = top of the air in radii (above 1)
uniform vec3 uSun;   // toward the sun, body axes
const float SUN_E = 7.5;

/** Air between a height and space along a slanted way (Chapman's function, Schueler's fit), in scale heights times H. */
float airMass(float r, float c) {
  float X = 1.0 / uRay.a;
  float h = max(r - 1.0, 0.0) * X;
  float k = sqrt(X + h);
  if (c >= 0.0) return k / (k * c + 1.0) * exp(-h) * uRay.a;
  float x0 = sqrt(max(1.0 - c * c, 0.0)) * (X + h);
  return min(2.0 * sqrt(x0) * exp(min(X - x0, 20.0)) - k / (1.0 - k * c) * exp(-h), 1e6) * uRay.a;
}
vec3 sunThrough(vec3 p) {
  float r = length(p);
  return exp(-(uRay.rgb + uMie.r * 1.1) * airMass(r, dot(p, uSun) / r));
}
vec2 sphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, q = b * b - c;
  if (q < 0.0) return vec2(1.0, -1.0);
  q = sqrt(q);
  return vec2(-b - q, -b + q);
}
/** Light scattered into the view between t0 and t1; through = what is left of the light behind. */
vec3 scatter(vec3 o, vec3 d, float t0, float t1, out vec3 through) {
  through = vec3(1.0);
  if (uRay.a <= 0.0 || t1 <= t0) return vec3(0.0);
  const int N = 12;
  float mu = dot(d, uSun);
  float pr = 0.0597 * (1.0 + mu * mu);
  float g = 0.74;
  float pm = 0.0796 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  vec3 sum = vec3(0.0);
  float inside = step(length(o), 1.0 + uMie.a);
  float prev = 0.0;
  for (int i = 0; i < N; i++) {
    float s = (float(i) + 1.0) / float(N);
    s = mix(s, s * s, inside); // close steps near the eye
    float dt = (s - prev) * (t1 - t0);
    vec3 p = o + d * (t0 + (s + prev) * 0.5 * (t1 - t0));
    prev = s;
    float r = length(p);
    float rho = exp(-max(r - 1.0, 0.0) / uRay.a);
    vec3 ext = (uRay.rgb + uMie.r * 1.1) * rho;
    vec3 cut = exp(-ext * dt);
    // the ground's shadow, soft at its edge
    float c = dot(p, uSun) / r;
    vec3 lit = sunThrough(p) * smoothstep(-0.02, 0.02, c + sqrt(max(0.0, 1.0 - 1.0 / (r * r))));
    // light that has been scattered more than once, in all directions
    vec3 more = 0.034 * smoothstep(-0.12, 0.35, c) * (uRay.rgb + uMie.rgb) * rho;
    vec3 src = (uRay.rgb * pr + uMie.rgb * pm) * rho * lit + more;
    sum += through * src * (1.0 - cut) / max(ext, vec3(1e-6));
    through *= cut;
  }
  return sum * SUN_E;
}`;

/** Keeps far things inside the depth range of an ordinary depth buffer. */
export const FAR_CLAMP = /* glsl */ `
#ifndef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
#endif`;

export const surfaceVertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 paint;
uniform vec3 uCentre;
uniform vec3 uOffset;
varying vec4 vPaint;
varying vec3 vN;
varying vec3 vAt;     // body axes, metres
varying vec3 vNear;   // the same, counted from a grid point close by: exact to the centimetre
varying vec3 vView;
varying vec3 vNv;
void main() {
  vNv = normalMatrix * normal;
  vPaint = paint;
  vN = normal;
  vAt = uCentre + position;
  vNear = uOffset + position;
  vec3 objectNormal = normal;
  vec3 transformedNormal = normalMatrix * normal;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vView = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
  ${FAR_CLAMP}
}`;

export const surfaceFragment = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec4 vPaint;
varying vec3 vN;
varying vec3 vAt;
varying vec3 vNear;
varying vec3 vView;
varying vec3 vNv;
uniform vec3 uCam;      // body axes, metres
uniform float uR;
uniform sampler2D uGrain;
uniform vec3 uLow, uHigh, uPatch, uFeature, uWater, uSteep;
uniform vec3 uFill;     // light from the sky's other bodies
uniform float uSeed;
#ifdef TEXTURED
uniform sampler2D uMap;
#endif
#ifdef TERRA
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform float uDrift;
uniform vec3 uPort;
#endif
${NOISE}
${AIR}

/** Grain of the ground, laid on from the side the slope faces; .x height, .yz its slopes. */
vec3 grain(vec2 p) { vec4 t = texture2D(uGrain, p); return vec3(t.x, t.yz * 2.0 - 1.0); }

vec2 toUv(vec3 d) { return vec2(atan(-d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5); }

void main() {
  vec3 up = normalize(vAt);
  vec3 n = normalize(vN);
  float dist = length(vView);
  float slope = 1.0 - clamp(dot(n, up), 0.0, 1.0);

  // two sizes of grain that change over with the distance, so there is detail at every height
  float lv = log2(max(dist, 4.0) * 0.012) ;
  float l0 = floor(lv);
  float f = lv - l0;
  vec3 an = abs(up);
  vec3 pos = l0 > 6.0 ? vAt : vNear;
  vec2 q = an.y > an.x && an.y > an.z ? pos.xz : an.x > an.z ? pos.zy : pos.xy;
  float s0 = exp2(l0 + 3.0);
  vec3 g0 = grain(q / s0), g1 = grain(q / (s0 * 2.0)), g2 = grain(q / (s0 * 8.0) + 0.37);
  vec3 g = mix(g0, g1, f);
  float bump = (g.x - 0.5) * 0.6 + (g2.x - 0.5) * 0.8;
  float rough = 0.32 * (1.0 - vPaint.w);
  vec3 tx = an.y > an.x && an.y > an.z ? vec3(1, 0, 0) : an.x > an.z ? vec3(0, 0, 1) : vec3(1, 0, 0);
  vec3 ty = an.y > an.x && an.y > an.z ? vec3(0, 0, 1) : vec3(0, 1, 0);
  vec2 dn = g.yz * 0.9 + g2.yz * 0.8;
  n = normalize(n - (tx * dn.x + ty * dn.y) * rough);

  float h = vPaint.x + bump * 0.05;
  vec3 col = mix(uLow, uHigh, smoothstep(0.25, 0.75, h));
  col = mix(col, uPatch, smoothstep(0.44, 0.66, vPaint.y + bump * 0.12));
  col = mix(col, uSteep, smoothstep(0.02, 0.2, slope));
  col = mix(col, uFeature, clamp(vPaint.z, 0.0, 1.0));
  vec3 glow = vec3(0.0);
  float water = smoothstep(0.35, 0.65, vPaint.w);

#ifdef TEXTURED
  vec2 uv = toUv(up);
  // no seam where the longitude jumps from 180 east to 180 west
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
  vec3 tex = textureGrad(uMap, uv, dx, dy).rgb;
  #ifdef TERRA
  col = pow(tex, vec3(1.25)) * 1.05;
  // close up the picture runs out: green, dry and bare ground by its colour, snow on the heights
  float green = clamp((tex.g - tex.r) * 6.0 + 0.45, 0.0, 1.0);
  vec3 near = mix(vec3(0.30, 0.23, 0.145), vec3(0.052, 0.088, 0.028), smoothstep(0.3, 0.75, green + bump * 0.5));
  near = mix(near, vec3(0.19, 0.17, 0.15), smoothstep(0.05, 0.2, slope));
  near = mix(near, vec3(0.75, 0.78, 0.82), smoothstep(0.62, 0.72, h + abs(up.y) * 0.45));
  col = mix(col, near, 0.6 * smoothstep(4e5, 2e4, dist) * (1.0 - water));
  col = mix(col, uWater, water * smoothstep(2e6, 2e5, dist) * 0.6);
  // the city round the port: blocks, avenues, parks, thinning out into the country
  float cd = length(up - uPort) * uR;
  if (cd < 42000.0) {
    vec3 c1 = normalize(cross(uPort, vec3(0.0, 1.0, 0.0)));
    vec3 c2 = cross(uPort, c1);
    vec2 m = vec2(dot(up, c1), dot(up, c2)) * uR;
    float far = smoothstep(42000.0, 9000.0, cd + 9000.0 * (n3(vec3(m / 5200.0, 3.0)) - 0.5));
    vec2 cell = floor(m / 260.0);
    vec2 in1 = abs(fract(m / 260.0) - 0.5);
    vec2 in4 = abs(fract(m / 2080.0) - 0.5);
    float soft = clamp(dist / 9000.0, 0.02, 0.4);
    float street = 1.0 - smoothstep(0.455 - soft * 0.2, 0.47, max(in1.x, in1.y));
    float avenue = 1.0 - smoothstep(0.478, 0.486, max(in4.x, in4.y));
    float kind = h13(vec3(cell, 1.0));
    float park = smoothstep(0.56, 0.62, n3(vec3(m / 1900.0, 9.0)));
    vec3 block = mix(vec3(0.42, 0.44, 0.46), vec3(0.62, 0.63, 0.63), kind);
    vec2 sub = floor(fract(m / 260.0) * 5.0);
    float roof = h13(vec3(cell * 5.0 + sub, 2.0));
    block *= mix(0.62 + 0.55 * roof, 0.9, smoothstep(6000.0, 30000.0, dist));
    block = mix(vec3(0.15, 0.155, 0.165), block, street);
    block = mix(block, mix(vec3(0.07, 0.12, 0.04), vec3(0.11, 0.17, 0.06), g2.x), max(park, step(0.86, kind) * street));
    block = mix(vec3(0.24, 0.25, 0.26), block, avenue);
    col = mix(col, block, far * (1.0 - water) * (h13(vec3(cell, 4.0)) < far * 1.3 ? 1.0 : 0.35));
  }
  float night = smoothstep(0.06, -0.12, dot(up, uSun));
  float towns = textureGrad(uNight, uv, dx, dy).r;
  glow = vec3(1.0, 0.72, 0.36) * pow(towns, 2.0) * 2.2 * night * (0.75 + 0.5 * g2.x);
  // the clouds' shadow on the ground
  float cl = texture2D(uClouds, toUv(normalize(up + uSun * 0.0011)) + vec2(uDrift, 0.0)).r;
  float shade = 1.0 - 0.6 * smoothstep(0.25, 0.8, cl) * smoothstep(3000.0, 60000.0, dist);
  #else
  float t = tex.r;
  col = vec3(0.92, 0.90, 0.87) * pow(t, 1.35) * 0.42 + vec3(0.09, 0.088, 0.083) * vPaint.z;
  float shade = 1.0;
  #endif
#else
  float shade = 1.0;
#endif
  col *= 1.0 + bump * 0.75 * (1.0 - water);
#ifdef MARSIAN
  // four centuries of terraforming: lichen and forest in the lowlands, lakes in the deepest basins
  float low = smoothstep(0.33, 0.2, vPaint.x + bump * 0.02);
  col = mix(col, vec3(0.085, 0.10, 0.045), low * smoothstep(0.4, 0.66, vPaint.y + bump * 0.12) * 0.75 * (1.0 - vPaint.z));
#endif
#ifdef LAVA
  glow = vec3(1.0, 0.26, 0.04) * smoothstep(0.55, 0.95, vPaint.z) * (0.35 + 1.6 * smoothstep(0.55, 0.75, g2.x + g.x * 0.3));
#endif

  vec3 at = up * (1.0 + max(length(vAt) / uR - 1.0, 0.0));
  float ndl = max(dot(n, uSun), 0.0);
  float horizon = smoothstep(-0.015, 0.02, dot(up, uSun));
  vec3 sunlight = (uRay.a > 0.0 ? sunThrough(at) : vec3(1.0)) * horizon * 2.7 * shade * mix(getShadowMask(), 1.0, smoothstep(230.0, 300.0, dist));
  float day = clamp(dot(up, uSun) * 1.6 + 0.18, 0.0, 1.0);
  vec3 sky = uRay.a > 0.0 ? (uRay.rgb / max(uRay.b, uRay.r) * 0.55 + uMie.rgb / max(uMie.r, 1e-6) * 0.25) * day * 0.55 : vec3(0.0);
  // airless ground throws light straight back at the sun (full moon), dusty air softens it
  vec3 vdir = normalize(uCam - vAt);
  float back = uRay.a > 0.0 ? 1.0 : 0.85 + 0.45 * pow(max(dot(vdir, uSun), 0.0), 6.0);
  float form = uRay.a > 0.0 ? ndl : mix(ndl, sqrt(ndl) * 0.8, 0.45);
  vec3 lit = col * (sunlight * form * back + sky + uFill + 0.004) * 0.95;
  if (water > 0.0) {
    vec3 wn = normalize(up - (tx * dn.x + ty * dn.y) * 0.045);
    vec3 hv = normalize(vdir + uSun);
    float fr = 0.02 + 0.98 * pow(1.0 - max(dot(wn, vdir), 0.0), 5.0);
    float sp = pow(max(dot(wn, hv), 0.0), 220.0) * 2.6 + pow(max(dot(wn, hv), 0.0), 26.0) * 0.16;
    vec3 sea = col * (sunlight * max(dot(up, uSun), 0.0) + sky) * 0.9 + sunlight * sp * (0.3 + fr) + sky * fr * 1.2;
    lit = mix(lit, sea, water);
  }
  lit += glow;
#if NUM_POINT_LIGHTS > 0
  // the ship's lamps on the ground beneath it
  if (dist < 120.0) {
    vec3 lamp = vec3(0.0);
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      vec3 l = pointLights[i].position - vView;
      float ld = length(l);
      lamp += pointLights[i].color * max(dot(l / ld, normalize(vNv)), 0.0) * getDistanceAttenuation(ld, pointLights[i].distance, pointLights[i].decay);
    }
    lit += col * lamp * 0.32;
  }
#endif

  if (uRay.a > 0.0) {
    vec3 o = uCam / uR;
    vec3 d = -vdir;
    float t1 = dist / uR;
    float t0 = max(0.0, sphere(o, d, 1.0 + uMie.a).x);
    vec3 thr;
    vec3 air = scatter(o, d, t0, t1, thr);
    lit = lit * thr + air;
  }
  gl_FragColor = vec4(lit, 1.0);
}`;

/** The air itself: the blue rim from space, the sky from below. */
export const airVertex = /* glsl */ `
varying vec3 vAt;
uniform float uScale;
void main() {
  vAt = position * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  ${FAR_CLAMP}
}`;
export const airFragment = /* glsl */ `
precision highp float;
varying vec3 vAt;
uniform vec3 uCam;
uniform float uR;
${AIR}
void main() {
  vec3 o = uCam / uR;
  vec3 d = normalize(vAt / uR - o);
  vec2 top = sphere(o, d, 1.0 + uMie.a);
  if (top.y < 0.0) discard;
  float t1 = top.y;
  vec2 hit = sphere(o, d, 0.9995);
  bool ground = hit.y > hit.x && hit.x > 0.0; // a miss comes back as (1, -1)
  if (ground) t1 = hit.x;
  vec3 thr;
  vec3 c = scatter(o, d, max(top.x, 0.0), t1, thr);
  // the bare sky counts for more than haze before the ground
  c *= 1.0 + 0.25 * (ground ? 0.0 : 1.0);
  gl_FragColor = vec4(c, dot(thr, vec3(0.3333)));
}`;

export const cloudFragment = /* glsl */ `
precision highp float;
varying vec3 vAt;
uniform vec3 uCam;
uniform float uR;
uniform float uHeight;
uniform float uCover;   // 0: from the picture, 1: closed all round
uniform vec3 uTint;
uniform sampler2D uClouds;
uniform float uDrift;
uniform float uFade;
${NOISE}
${AIR}
vec2 toUv(vec3 d) { return vec2(atan(-d.z, d.x) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5); }
void main() {
  vec3 up = normalize(vAt);
  vec3 at = up * (1.0 + uHeight / uR);
  vec3 o = uCam / uR;
  vec3 v = at - o;
  float dist = length(v);
  vec3 d = v / dist;
  float m = dist * uR;
  float a;
  float body;
  if (uCover > 0.5) {
    // streaks torn along by the winds, a sideways Y as the old pictures show it
    vec3 p = up; p.y *= 2.6 + 0.8 * cos(atan(up.z, up.x) * 2.0 + uDrift * 40.0);
    float w = fbm3(p * 3.0 + fbm3(p * 5.0 + uDrift * 9.0, 4) * 1.3, 6);
    float fine = fbm3(up * 900.0, 5);
    body = 0.55 + 0.55 * w + 0.12 * (fine - 0.5) * smoothstep(3e6, 3e5, m);
    a = 1.0;
  } else {
    vec2 uv = toUv(up) + vec2(uDrift, 0.0);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
    float c = textureGrad(uClouds, uv, dx, dy).r;
    float near = smoothstep(4e6, 3e5, m);
    float fine = fbm3(up * 420.0, 6) * 0.6 + fbm3(up * 3100.0, 5) * 0.4;
    a = smoothstep(0.10, 0.75, c + (fine - 0.47) * (0.45 + 0.5 * near) * smoothstep(0.02, 0.3, c));
    body = 0.86 + 0.28 * (fine - 0.5);
  }
  a *= uFade;
  if (a < 0.003) discard;
  float mu = dot(up, uSun);
  vec3 sun = sunThrough(at) * smoothstep(-0.05, 0.12, mu);
  bool below = length(o) < 1.0 + uHeight / uR;
  float shade = below ? 0.5 : 0.35 + 0.75 * clamp(mu, 0.0, 1.0);
  vec3 col = uTint * body * (sun * shade * 1.1 + vec3(0.05, 0.065, 0.09) * smoothstep(-0.2, 0.3, mu));
  float t0 = max(0.0, sphere(o, d, 1.0 + uMie.a).x);
  vec3 thr;
  vec3 air = scatter(o, d, t0, dist, thr);
  gl_FragColor = vec4(col * thr + air, a);
}`;

/** Gas giants: belts and zones, storms, and the shadow of the rings. */
export const gasFragment = /* glsl */ `
precision highp float;
varying vec3 vAt;
uniform vec3 uCam;
uniform float uR;
uniform vec3 uBelt[8];
uniform float uTurb;
uniform float uTime;
uniform vec4 uSpot;     // a great storm: direction, size
uniform vec3 uSpotCol;
uniform float uRing;
uniform float uFlatten;
${NOISE}
${AIR}
vec3 belt(float x) {
  x = clamp(x, 0.0, 1.0) * 7.0;
  int i = int(floor(x));
  float f = smoothstep(0.15, 0.85, x - float(i));
  vec3 a = uBelt[0], b = uBelt[1];
  for (int k = 0; k < 7; k++) if (k == i) { a = uBelt[k]; b = uBelt[k + 1]; }
  return mix(a, b, f);
}
float ringAt(float r) {
  float d = smoothstep(1.24, 1.30, r) * 0.25 + smoothstep(1.52, 1.54, r) * 0.6;
  d *= 1.0 - 0.9 * smoothstep(1.945, 1.955, r) * smoothstep(2.03, 2.02, r);
  d *= smoothstep(2.27, 2.262, r);
  return d;
}
void main() {
  vec3 p = vAt / uR;
  vec3 e = normalize(vec3(p.x, p.y / (uFlatten * uFlatten), p.z));
  vec3 s = normalize(p);
  float lat = asin(clamp(s.y, -1.0, 1.0));
  float dist = length(uCam - vAt);
  // belts drift past each other; their edges curl into eddies
  float jet = sin(lat * 19.0) * 0.5 + sin(lat * 41.0) * 0.25;
  float turn = uTime * jet * 2e-5;
  float cs = cos(turn), sn = sin(turn);
  vec3 q = vec3(s.x * cs - s.z * sn, s.y, s.x * sn + s.z * cs);
  vec3 sq = vec3(q.x, q.y * 3.2, q.z);
  float w1 = fbm3(sq * 5.0 + 3.0, 5) - 0.5;
  vec3 warp = vec3(fbm3(sq * 11.0 + w1 * 4.0, 5), fbm3(sq * 11.0 + 40.0 - w1 * 4.0, 5), 0.0) - 0.5;
  float y = lat / 3.14159 + 0.5;
  float detail = fbm3(sq * vec3(34.0, 60.0, 34.0) + warp.x * 9.0, 6) - 0.5;
  float close = smoothstep(3.0, 0.2, dist / uR);
  float fine = close * (fbm3(sq * vec3(260.0, 420.0, 260.0) + warp.x * 40.0, 5) - 0.5);
  float x = y + uTurb * (warp.y * 0.055 + w1 * 0.02 + detail * 0.012);
  vec3 col = belt(fract(x * 1.0));
  float band = sin(x * 95.0 + 2.0 * w1) * 0.5 + 0.5 * sin(x * 213.0);
  col *= 1.0 + uTurb * (0.07 * band + 0.35 * detail + 0.25 * fine);
  if (uSpot.w > 0.0) {
    vec3 c = normalize(uSpot.xyz);
    vec3 ex = normalize(cross(vec3(0.0, 1.0, 0.0), c));
    vec2 k = vec2(dot(s, ex), (s.y - c.y) * 1.9) / uSpot.w;
    float r = length(k);
    if (dot(s, c) > 0.0 && r < 2.0) {
      float ang = atan(k.y, k.x) + 5.0 * exp(-r * 1.4);
      float sw = fbm3(vec3(cos(ang) * r * 3.0, sin(ang) * r * 3.0, 4.0) * 1.7, 5);
      col = mix(col, uSpotCol * (0.75 + 0.55 * sw), smoothstep(1.15, 0.75, r + (sw - 0.5) * 0.3));
      col = mix(col, uBelt[4] * 1.12, smoothstep(0.35, 0.0, abs(r - 1.25)) * 0.6);
    }
  }
  vec3 d = normalize(vAt - uCam);
  float mu = dot(e, uSun);
  float view = clamp(dot(e, -d), 0.0, 1.0);
  float light = smoothstep(-0.06, 0.25, mu) * (0.25 + 0.75 * clamp(mu, 0.0, 1.0));
  if (uRing > 0.5 && abs(uSun.y) > 1e-4) {
    float t = -p.y / uSun.y;
    if (t > 0.0) light *= 1.0 - 0.85 * ringAt(length((p + uSun * t).xz));
  }
  col *= light * 1.55 * mix(0.55, 1.0, pow(view, 0.45));
  // the haze above the clouds
  vec3 haze = mix(uBelt[4], vec3(0.45, 0.6, 1.0), 0.45) * pow(1.0 - view, 3.0) * smoothstep(-0.12, 0.3, mu) * 0.32;
  gl_FragColor = vec4(col + haze, 1.0);
}`;

export const ringFragment = /* glsl */ `
precision highp float;
varying vec3 vAt;
uniform vec3 uCam;
uniform vec3 uSun;
uniform float uR;
uniform float uFaint;
${NOISE}
void main() {
  vec3 p = vAt / uR;
  float r = length(p.xz);
  float px = fwidth(r);
  // thousands of ringlets; finer ones only where they can be seen
  float n = n3(vec3(r * 70.0, 1.0, 1.0)) * 0.5;
  n += n3(vec3(r * 260.0, 5.0, 1.0)) * 0.3 * smoothstep(0.006, 0.001, px);
  n += n3(vec3(r * 1400.0, 9.0, 1.0)) * 0.3 * smoothstep(0.0012, 0.0002, px);
  n += n3(vec3(r * 9000.0, 3.0, 1.0)) * 0.25 * smoothstep(0.0002, 0.00003, px);
  float a;
  vec3 col;
  if (uFaint > 0.5) {
    a = 0.0;
    for (int i = 0; i < 5; i++) { float c = 1.6 + float(i) * 0.09 + 0.02 * float(i * i); a += smoothstep(0.004 + px, 0.0, abs(r - c)) * 0.35; }
    col = vec3(0.32, 0.33, 0.35);
  } else {
    float C = smoothstep(1.235, 1.26, r) * smoothstep(1.53, 1.52, r) * (0.10 + 0.18 * n);
    float B = smoothstep(1.52, 1.545, r) * smoothstep(1.95, 1.945, r) * (0.62 + 0.5 * n);
    float D = smoothstep(1.945, 1.95, r) * smoothstep(2.03, 2.022, r) * (0.04 + 0.12 * n);
    float A = smoothstep(2.02, 2.03, r) * smoothstep(2.27, 2.262, r) * (0.42 + 0.35 * n);
    A *= 1.0 - 0.95 * smoothstep(0.0035 + px, 0.001, abs(r - 2.214));
    a = clamp(C + B + D + A, 0.0, 0.97);
    col = mix(vec3(0.42, 0.37, 0.31), vec3(0.86, 0.77, 0.62), smoothstep(0.1, 0.9, a)) * (0.8 + 0.4 * n);
  }
  if (a < 0.004) discard;
  // the planet's shadow across the ring
  float along = dot(p, uSun);
  float away = length(p - uSun * along);
  float shadow = along < 0.0 ? smoothstep(0.985, 1.005, away) : 1.0;
  vec3 v = normalize(uCam - vAt);
  float same = sign(v.y) * sign(uSun.y);
  float light = same > 0.0 ? 0.55 + 0.45 * abs(uSun.y) : 0.24 * (1.0 - a * 0.7);
  light *= 1.0 + 1.2 * pow(max(dot(-v, uSun), 0.0), 8.0);
  gl_FragColor = vec4(col * light * shadow * 1.35, a);
}`;

export const sunFragment = /* glsl */ `
precision highp float;
varying vec3 vAt;
uniform vec3 uCam;
uniform float uR;
uniform float uTime;
${NOISE}
void main() {
  vec3 s = normalize(vAt);
  float dist = length(uCam - vAt) / uR;
  float view = clamp(dot(s, normalize(uCam - vAt)), 0.0, 1.0);
  float big = fbm3(s * 9.0 + uTime * 0.0004, 5);
  float cell = fbm3(s * 70.0 + fbm3(s * 20.0, 3) * 2.0 + vec3(uTime * 0.004), 5);
  float fine = n3(s * 900.0 + vec3(0.0, uTime * 0.03, 0.0)) * smoothstep(6.0, 1.0, dist);
  float spots = smoothstep(0.71, 0.77, fbm3(s * 6.0 + 11.0, 5) * (1.0 - 0.9 * abs(s.y)) + 0.1);
  vec3 c = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.86, 0.58), smoothstep(0.25, 0.72, cell * 0.7 + big * 0.35 + fine * 0.12));
  c *= 1.0 - 0.8 * spots;
  c *= mix(0.35, 1.0, pow(view, 0.5));
  gl_FragColor = vec4(c * mix(14.0, 3.2, smoothstep(60.0, 3.0, dist)), 1.0);
}`;

export const coronaFragment = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uGlare;
${NOISE}
void main() {
  vec2 p = (vUv - 0.5) * 12.0; // in sun radii
  float r = length(p);
  if (r > 6.0) discard;
  float a = atan(p.y, p.x);
  float ray = 0.6 + 0.8 * fbm3(vec3(cos(a) * 2.2, sin(a) * 2.2, r * 0.25 - uTime * 0.002), 5);
  float c = pow(max(r, 1.0), -3.2) * ray;
  float fade = smoothstep(6.0, 2.5, r);
  gl_FragColor = vec4(vec3(1.0, 0.80, 0.55) * c * fade * 0.9 * uGlare, 1.0);
}`;

export const milkyFragment = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uPole, uCore;
uniform float uLight;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float b = asin(clamp(dot(d, uPole), -1.0, 1.0));
  vec3 flatd = normalize(d - uPole * dot(d, uPole));
  float l = acos(clamp(dot(flatd, uCore), -1.0, 1.0)); // 0 toward the core
  float core = exp(-l * l * 1.1);
  float w = 0.10 + 0.12 * core;
  float cloud = fbm3(d * 5.0, 6);
  float band = exp(-pow(abs(b + 0.03 * (cloud - 0.5)) / w, 1.5)) * (0.35 + 0.9 * core) * (0.55 + 0.9 * fbm3(d * 13.0 + 4.0, 6));
  // dust lanes along the middle
  float dust = smoothstep(0.44, 0.68, fbm3(vec3(d * 8.0) + 9.0, 6)) * exp(-pow(abs(b) / (0.07 + 0.05 * core), 2.0));
  band *= 1.0 - 0.85 * dust;
  float grainy = pow(n3(d * 420.0), 9.0) * 1.8 * band;
  vec3 c = mix(vec3(0.42, 0.52, 0.80), vec3(1.0, 0.80, 0.56), core * 0.8) * band * 0.055 + grainy * 0.07;
  gl_FragColor = vec4(c * uLight, 1.0);
}`;

/** Linear flight: the ship runs through the half-space between the fourth and fifth dimension. */
export const linearFragment = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uAhead;
uniform float uTime;
uniform float uLight;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float c = dot(d, uAhead);
  float ang = acos(clamp(c, -1.0, 1.0));
  vec3 e1 = normalize(cross(uAhead, abs(uAhead.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 e2 = cross(uAhead, e1);
  float a = atan(dot(d, e2), dot(d, e1));
  // depth along the tube: everything streams out of the point ahead
  float z = 1.0 / max(tan(min(ang, 3.0) * 0.5), 0.02);
  vec3 tube = vec3(cos(a) * 1.4, sin(a) * 1.4, z * 0.55 + uTime * 1.9);
  float veil = fbm3(tube * vec3(1.6, 1.6, 0.5), 6);
  float veil2 = fbm3(tube * vec3(3.4, 3.4, 0.35) + veil * 2.0, 5);
  float streak = pow(n3(vec3(cos(a) * 26.0, sin(a) * 26.0, z * 0.35 + uTime * 3.2)), 14.0) * 9.0;
  vec3 deep = mix(vec3(0.07, 0.008, 0.02), vec3(0.55, 0.09, 0.05), smoothstep(0.35, 0.75, veil));
  vec3 col = deep + vec3(0.95, 0.42, 0.16) * pow(veil2, 4.0) * 1.7;
  col = mix(col, vec3(0.22, 0.10, 0.36), smoothstep(0.5, 0.85, fbm3(tube * 0.8 + 20.0, 4)) * 0.6);
  col += vec3(1.0, 0.75, 0.55) * streak * smoothstep(0.03, 0.5, ang);
  col *= 0.35 + 0.65 * smoothstep(0.0, 0.7, ang);
  // the aim, held steady by the relief screen
  col += vec3(0.7, 0.9, 1.0) * (exp(-ang * ang * 9000.0) * 7.0 + exp(-ang * 26.0) * 0.55);
  gl_FragColor = vec4(col * uLight, 1.0);
}`;
