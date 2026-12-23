import * as THREE from "three";
import { blotches, canvas, grain, panels, texture } from "../engine/textures";
import { Rng } from "../engine/rng";

function std(name: string, p: THREE.MeshStandardMaterialParameters, uvScale = 2): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(p);
  m.name = name;
  m.userData.uvScale = uvScale;
  return m;
}

function glow(name: string, color: string, strength: number): THREE.MeshStandardMaterial {
  const m = std(name, { color: "#000000", emissive: color, emissiveIntensity: strength, roughness: 0.6 });
  m.userData.castShadow = false;
  return m;
}

/** Diagonal warning stripes. */
function hazardTexture(): THREE.CanvasTexture {
  return texture(
    canvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#d8a418";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#1b1c1e";
      for (let i = -2; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 64, 0);
        ctx.lineTo(i * 64 + 32, 0);
        ctx.lineTo(i * 64 + 32 + h, h);
        ctx.lineTo(i * 64 + h, h);
        ctx.closePath();
        ctx.fill();
      }
      blotches(ctx, w, h, 14, "rgba(0,0,0,1)", 0.12, 5);
      grain(ctx, w, h, 14, 6);
    }),
  );
}

/** Ribbed sheet for containers. */
function ribbed(base: string, seed: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const draw = (bump: boolean) =>
    canvas(512, 512, (ctx, w, h) => {
      ctx.fillStyle = bump ? "#808080" : base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        const x = (i * w) / 16;
        const g = ctx.createLinearGradient(x, 0, x + w / 16, 0);
        if (bump) {
          g.addColorStop(0, "#404040");
          g.addColorStop(0.5, "#c8c8c8");
          g.addColorStop(1, "#404040");
        } else {
          g.addColorStop(0, "rgba(0,0,0,0.22)");
          g.addColorStop(0.5, "rgba(255,255,255,0.10)");
          g.addColorStop(1, "rgba(0,0,0,0.22)");
        }
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, w / 16, h);
      }
      if (!bump) {
        blotches(ctx, w, h, 20, "rgba(0,0,0,1)", 0.1, seed);
        grain(ctx, w, h, 10, seed + 1);
      }
    });
  return { map: texture(draw(false)), bumpMap: texture(draw(true), { srgb: false }) };
}

/** Brushed, slightly streaky metal. */
function brushed(base: string, seed: number): THREE.CanvasTexture {
  return texture(
    canvas(512, 512, (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      const rng = new Rng(seed);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = rng.chance(0.5) ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.04)";
        ctx.fillRect(0, rng.next() * h, w, rng.range(1, 3));
      }
      blotches(ctx, w, h, 16, "rgba(0,0,0,1)", 0.08, seed + 2);
      grain(ctx, w, h, 8, seed + 4);
    }),
  );
}

export type Materials = ReturnType<typeof createMaterials>;

export function createMaterials() {
  const wall = panels({ cols: 4, rows: 2, size: 2048, fitted: true, base: "#b3b9bf", vary: 0.035, seamWidth: 3, seam: "rgba(40,48,58,0.5)", grain: 6, wear: 0.05, roughBase: 0.55, seed: 11 });
  const wallBlue = panels({ cols: 4, rows: 2, size: 2048, fitted: true, base: "#5d7389", vary: 0.04, seamWidth: 3, seam: "rgba(15,22,30,0.55)", grain: 7, wear: 0.07, roughBase: 0.5, seed: 12 });
  const ceiling = panels({ cols: 2, rows: 2, base: "#a4a9af", vary: 0.04, seamWidth: 3, seam: "rgba(60,66,74,0.5)", grain: 5, wear: 0.03, roughBase: 0.75, seed: 13 });
  const deck = panels({ cols: 4, rows: 4, base: "#4a4f56", vary: 0.07, seamWidth: 3, seam: "rgba(10,12,14,0.7)", grain: 12, wear: 0.12, roughBase: 0.62, seed: 14 });
  const hangarDeck = panels({ size: 2048, cols: 2, rows: 2, base: "#6c7178", vary: 0.06, seamWidth: 4, seam: "rgba(15,17,20,0.7)", grain: 12, wear: 0.16, roughBase: 0.5, seed: 15 });
  const apron = panels({ cols: 2, rows: 2, base: "#46474a", vary: 0.06, seamWidth: 5, seam: "rgba(8,9,10,0.75)", grain: 12, wear: 0.2, roughBase: 0.36, seed: 16, size: 2048 });
  const hullDark = panels({ cols: 4, rows: 4, base: "#555b63", vary: 0.12, seamWidth: 3, seam: "rgba(10,12,16,0.7)", rivets: true, grain: 8, wear: 0.12, roughBase: 0.45, seed: 17 });
  const white = panels({ cols: 2, rows: 4, base: "#e9ecee", vary: 0.035, seamWidth: 2, seam: "rgba(90,100,112,0.4)", grain: 5, wear: 0.035, roughBase: 0.5, seed: 18 });
  const container = ribbed("#8d9399", 31);
  const containerBlue = ribbed("#3f5873", 32);
  const containerOrange = ribbed("#b5642a", 33);
  const steel = brushed("#9aa1a9", 41);

  const m = {
    // interior
    wall: std("wall", { ...wall, bumpScale: 1.4, roughness: 1, metalness: 0.05 }, 4.8),
    wallBlue: std("wallBlue", { ...wallBlue, bumpScale: 1.4, roughness: 1, metalness: 0.25 }, 4.8),
    ceiling: std("ceiling", { ...ceiling, bumpScale: 1, roughness: 1, metalness: 0 }, 2.4),
    deck: std("deck", { ...deck, bumpScale: 1.2, roughness: 1, metalness: 0.2 }, 3.2),
    hangarDeck: std("hangarDeck", { ...hangarDeck, bumpScale: 1.2, roughness: 1, metalness: 0.3 }, 4),
    trim: std("trim", { color: "#30363d", roughness: 0.36, metalness: 0.72 }, 1.5),
    steel: std("steel", { map: steel, roughness: 0.35, metalness: 0.85 }, 1.5),
    chrome: std("chrome", { color: "#cfd4da", roughness: 0.15, metalness: 1 }),
    consoleBody: std("consoleBody", { color: "#3a4049", roughness: 0.42, metalness: 0.55 }, 1.2),
    consoleTop: std("consoleTop", { color: "#0b0e12", roughness: 0.08, metalness: 0.2, envMapIntensity: 1.4 }),
    // the modern fit-out: satin white composite shells over dark gunmetal frames
    shell: std("shell", { color: "#dfe4e9", roughness: 0.32, metalness: 0.05, envMapIntensity: 1.2 }),
    gunmetal: std("gunmetal", { color: "#2a2f36", roughness: 0.35, metalness: 0.75 }),
    cushion: std("cushion", { color: "#2b3440", roughness: 0.78, metalness: 0 }),
    rubber: std("rubber", { color: "#1c1e21", roughness: 0.9, metalness: 0 }),
    seat: std("seat", { color: "#2b3440", roughness: 0.78, metalness: 0 }),
    fabric: std("fabric", { color: "#8a8f96", roughness: 0.95, metalness: 0 }),
    fabricBlue: std("fabricBlue", { color: "#2f4a68", roughness: 0.95, metalness: 0 }),
    tableTop: std("tableTop", { color: "#e2e4e6", roughness: 0.35, metalness: 0.1 }),
    hazard: std("hazard", { map: hazardTexture(), roughness: 0.6, metalness: 0.1 }, 1),
    paintYellow: std("paintYellow", { color: "#d9a514", roughness: 0.55, metalness: 0.1 }),
    paintRed: std("paintRed", { color: "#a3261d", roughness: 0.5, metalness: 0.2 }),
    paintWhite: std("paintWhite", { color: "#e6e8ea", roughness: 0.6, metalness: 0 }),
    paintOrange: std("paintOrange", { color: "#c96a1e", roughness: 0.5, metalness: 0.2 }),
    leaf: std("leaf", { color: "#3d6e34", roughness: 0.7, metalness: 0 }),
    copper: std("copper", { color: "#b87345", roughness: 0.3, metalness: 1 }),
    crate: std("crate", { ...container, bumpScale: 2.5, roughness: 0.55, metalness: 0.6 }, 1.6),
    crateBlue: std("crateBlue", { ...containerBlue, bumpScale: 2.5, roughness: 0.55, metalness: 0.5 }, 1.6),
    crateOrange: std("crateOrange", { ...containerOrange, bumpScale: 2.5, roughness: 0.55, metalness: 0.5 }, 1.6),
    // lights
    lightWarm: glow("lightWarm", "#ffe9c8", 2.1),
    lightCool: glow("lightCool", "#d4ecff", 2.0),
    lightBlue: glow("lightBlue", "#4aa8ff", 2.6),
    lightRed: glow("lightRed", "#ff3b24", 2.4),
    lightGreen: glow("lightGreen", "#4dff9a", 1.9),
    lightAmber: glow("lightAmber", "#ffab2e", 2.3),
    lightCyan: glow("lightCyan", "#5ff3ff", 2.4),
    // exterior
    apron: std("apron", { ...apron, bumpScale: 1.6, roughness: 1, metalness: 0.15, envMapIntensity: 1.1 }, 16),
    hullDark: std("hullDark", { ...hullDark, bumpScale: 1.5, roughness: 1, metalness: 0.8 }, 4),
    white: std("white", { ...white, bumpScale: 0.8, roughness: 1, metalness: 0.05 }, 8),
    strut: std("strut", { map: steel, roughness: 0.3, metalness: 0.9 }, 2),
    glass: new THREE.MeshPhysicalMaterial({ name: "glass", color: "#9fc4dc", roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.32, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false }),
    glassDark: std("glassDark", { color: "#15263a", roughness: 0.08, metalness: 0.9, envMapIntensity: 1.5 }),
  };
  // paint and floor lights lie a few millimetres over the ground: keep them from flickering far away
  for (const flat of [m.paintYellow, m.paintWhite, m.hazard, m.lightCyan, m.lightWarm]) {
    flat.polygonOffset = true;
    flat.polygonOffsetFactor = -2;
    flat.polygonOffsetUnits = -2;
  }
  weather(m.apron, { scale: 38, dirt: 0.22, gloss: 0.4, tracks: true });
  weather(m.hangarDeck, { scale: 9, dirt: 0.22, gloss: 0.3 });
  weather(m.deck, { scale: 6, dirt: 0.16, gloss: 0.24 });
  weather(m.white, { scale: 30, dirt: 0.12, gloss: 0.1 });
  return m;
}

export interface Weather {
  /** Size of the largest patches (m). */
  scale: number;
  /** How much darker the dirty patches are, 0..1. */
  dirt: number;
  /** How much the sheen varies between polished and dull patches. */
  gloss: number;
  /** Rubber marks of the port's vehicles, along the roads' two directions. */
  tracks?: boolean;
}

/**
 * Breaks up a tiling texture with wear that lies in the world, not in the tile: broad stains,
 * polished and dull patches, rubber marks. So a large floor never shows its repeat.
 */
/** 1 once the land beyond the port is drawn: the landing field then melts into it at its edge. */
export const fieldEdge = { value: 0 };

export function weather(mat: THREE.MeshStandardMaterial, w: Weather): void {
  mat.onBeforeCompile = (shader) => {
    if (w.tracks) shader.uniforms.uEdge = fieldEdge;
    shader.uniforms.uWear = { value: new THREE.Vector4(1 / w.scale, w.dirt, w.gloss, w.tracks ? 1 : 0) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWearPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWearPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <clipping_planes_fragment>",
        w.tracks ? `#include <clipping_planes_fragment>
  if (uEdge > 0.0 && wearHash(floor(gl_FragCoord.xy)) < uEdge * smoothstep(1900.0, 2950.0, length(vWearPos.xz))) discard;` : "#include <clipping_planes_fragment>",
      )
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
${w.tracks ? "uniform float uEdge;" : ""}
varying vec3 vWearPos;
uniform vec4 uWear;
float wearHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float wearNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wearHash(i), wearHash(i + vec2(1, 0)), f.x), mix(wearHash(i + vec2(0, 1)), wearHash(i + vec2(1, 1)), f.x), f.y);
}
float wearFbm(vec2 p) { return 0.5 * wearNoise(p) + 0.27 * wearNoise(p * 2.13 + 7.1) + 0.15 * wearNoise(p * 4.7 + 3.3) + 0.08 * wearNoise(p * 11.3 + 1.7); }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
{
  vec2 wp = (abs(vWearPos.y) < 0.6 || uWear.w < 0.5) ? vWearPos.xz + vWearPos.y * vec2(0.37, 0.61) : vWearPos.xz;
  float far = smoothstep(1500.0, 300.0, length(vViewPosition));
  float stain = wearFbm(wp * uWear.x);
  float fine = wearFbm(wp * uWear.x * 5.3 + 11.0);
  float dirt = smoothstep(0.46, 0.74, stain) * 0.7 + smoothstep(0.52, 0.8, fine) * 0.45;
  if (uWear.w > 0.5) {
    // rubber laid down along the lanes, thicker where they turn off
    vec2 lane = vec2(wearNoise(vec2(wp.x * 2.4, wp.y * 0.03)), wearNoise(vec2(wp.y * 2.4 + 40.0, wp.x * 0.03)));
    vec2 busy = vec2(wearNoise(vec2(wp.x * 0.05, wp.y * 0.012 + 9.0)), wearNoise(vec2(wp.y * 0.05 + 31.0, wp.x * 0.012)));
    vec2 rub = smoothstep(0.66, 0.92, lane) * smoothstep(0.5, 0.75, busy);
    dirt += max(rub.x, rub.y) * 1.3 * far;
  }
  diffuseColor.rgb *= 1.0 - uWear.y * min(dirt, 1.6);
  diffuseColor.rgb *= 0.94 + 0.12 * wearFbm(wp * uWear.x * 0.23 + 5.0);
  float shine = wearFbm(wp * uWear.x * 1.7 + 23.0) - 0.5;
  roughnessFactor = clamp(roughnessFactor * (1.0 + shine * 2.0 * uWear.z) + dirt * 0.08, 0.08, 1.0);
}`,
      );
  };
  mat.customProgramCacheKey = () => "weather";
}

/** Gives a set of materials their own environment map (interior ones do not reflect the sky). */
export function setEnvironment(mats: THREE.Material[], env: THREE.Texture, intensity: number): void {
  for (const mat of mats) {
    const s = mat as THREE.MeshStandardMaterial;
    if (!s.isMeshStandardMaterial) continue;
    s.envMap = env;
    s.envMapIntensity = (s.userData.envScale ?? 1) * intensity;
    s.needsUpdate = true;
  }
}
