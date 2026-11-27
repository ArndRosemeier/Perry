import * as THREE from "three";
import { Rng } from "../engine/rng";
import { blotches, canvas, texture } from "../engine/textures";

export interface HullMarking {
  /** Angle around the hull (0 = +Z, clockwise from above), radians. */
  angle: number;
  /** Latitude in degrees, north positive. */
  lat: number;
  text: string;
  /** Text height in degrees of latitude. */
  size: number;
  emblem?: boolean;
}

export interface HullGate {
  angle: number;
  /** Height range relative to the centre, as fractions of the radius (-1..1). */
  y0: number;
  y1: number;
  /** Angular width in radians. */
  width: number;
}

export interface HullPaint {
  width?: number;
  height?: number;
  seed: number;
  base: [number, number, number];
  /** Plates around the equator. */
  platesAround: number;
  /** Rows of plates from pole to pole. */
  plateRows: number;
  /** Window rows: latitude in degrees and how many windows around. */
  windowRows?: { lat: number; count: number; lit: number; h?: number }[];
  /** Dark bands around the hull: latitude and half height in degrees. */
  bands?: { lat: number; half: number; shade: number }[];
  markings?: HullMarking[];
  gates?: HullGate[];
  /** Small hatches and ports scattered over the hull. */
  hatches?: number;
}

export interface HullMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/** u of the texture for an angle around the hull (three's sphere: +Z is u = 0.25, +X is u = 0.5). */
function uOf(angle: number): number {
  return (((0.25 + angle / (Math.PI * 2)) % 1) + 1) % 1;
}

/**
 * Paints an equirectangular hull: plates that keep their size toward the poles, seams, wear,
 * window rows (some lit), gates and markings. The top of the canvas is the upper pole.
 */
export function paintHull(o: HullPaint): HullMaps {
  const W = o.width ?? 4096;
  const H = o.height ?? 2048;
  const rng = new Rng(o.seed);
  const yOfLat = (lat: number) => ((90 - lat) / 180) * H;
  const rowH = H / o.plateRows;

  interface Plate { x: number; y: number; w: number; h: number; l: number }
  const plates: Plate[] = [];
  for (let r = 0; r < o.plateRows; r++) {
    const theta = ((r + 0.5) / o.plateRows) * Math.PI;
    const n = Math.max(6, Math.round(o.platesAround * Math.sin(theta)));
    const off = rng.next();
    // plates of two widths, so rows do not line up like a grid
    let x = 0;
    const unit = W / n;
    while (x < W - 1) {
      const w = Math.min(W - x, unit * (rng.chance(0.3) ? 2 : 1));
      plates.push({ x: x + off * unit, y: r * rowH, w, h: rowH, l: (rng.next() - 0.5) * 0.16 });
      x += w;
    }
  }
  const wrapRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stroke: boolean) => {
    for (const ox of [0, -W]) {
      if (stroke) ctx.strokeRect(x + ox, y, w, h);
      else ctx.fillRect(x + ox, y, w, h);
    }
  };

  const [br, bg, bb] = o.base;
  const windows: { x: number; y: number; w: number; h: number; lit: boolean }[] = [];
  for (const row of o.windowRows ?? []) {
    const theta = ((90 - row.lat) / 180) * Math.PI;
    const h = ((row.h ?? 1.2) / 180) * H;
    const w = Math.min((W / row.count) * 0.55, (h * 1.6) / Math.max(0.2, Math.sin(theta)));
    for (let i = 0; i < row.count; i++) {
      if (rng.chance(0.12)) continue;
      windows.push({ x: ((i + 0.5) / row.count) * W - w / 2, y: yOfLat(row.lat) - h / 2, w, h, lit: rng.chance(row.lit) });
    }
  }
  const hatches: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < (o.hatches ?? 0); i++) {
    const lat = rng.range(-75, 75);
    const s = 1 / Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const h = rng.range(0.6, 1.6) * (H / 180) * 2.2;
    hatches.push({ x: rng.next() * W, y: yOfLat(lat) - h / 2, w: h * rng.range(0.8, 2.2) * s, h });
  }

  const gateRect = (g: HullGate) => {
    const t0 = Math.acos(Math.max(-1, Math.min(1, g.y1)));
    const t1 = Math.acos(Math.max(-1, Math.min(1, g.y0)));
    const cx = uOf(g.angle) * W;
    const w = (g.width / (Math.PI * 2)) * W;
    return { x: cx - w / 2, y: (t0 / Math.PI) * H, w, h: ((t1 - t0) / Math.PI) * H };
  };

  const color = canvas(W, H, (ctx) => {
    ctx.fillStyle = `rgb(${br},${bg},${bb})`;
    ctx.fillRect(0, 0, W, H);
    for (const p of plates) {
      ctx.fillStyle = p.l > 0 ? `rgba(255,255,255,${p.l})` : `rgba(0,0,0,${-p.l})`;
      wrapRect(ctx, p.x, p.y, p.w, p.h, false);
    }
    // weathering: broad stains, then streaks running down from the seams
    blotches(ctx, W, H, 90, "rgba(0,0,0,1)", 0.10, o.seed + 1, [0.01, 0.07]);
    blotches(ctx, W, H, 60, "rgba(255,255,255,1)", 0.07, o.seed + 2, [0.01, 0.06]);
    for (let i = 0; i < 700; i++) {
      const x = rng.next() * W;
      const y = rng.next() * H;
      const len = rng.range(0.01, 0.05) * H;
      const g = ctx.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, `rgba(20,22,26,${rng.range(0.05, 0.16)})`);
      g.addColorStop(1, "rgba(20,22,26,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, rng.range(1, 4), len);
    }
    for (const b of o.bands ?? []) {
      ctx.fillStyle = `rgba(0,0,0,${b.shade})`;
      ctx.fillRect(0, yOfLat(b.lat + b.half), W, yOfLat(b.lat - b.half) - yOfLat(b.lat + b.half));
    }
    ctx.strokeStyle = "rgba(14,16,20,0.55)";
    ctx.lineWidth = Math.max(1.2, W / 2400);
    for (const p of plates) wrapRect(ctx, p.x, p.y, p.w, p.h, true);
    ctx.fillStyle = "rgba(30,34,40,0.55)";
    ctx.strokeStyle = "rgba(12,14,18,0.8)";
    for (const h of hatches) {
      wrapRect(ctx, h.x, h.y, h.w, h.h, false);
      wrapRect(ctx, h.x, h.y, h.w, h.h, true);
    }
    for (const g of o.gates ?? []) {
      const r = gateRect(g);
      ctx.fillStyle = "rgba(20,24,30,0.35)";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = "rgba(10,12,15,0.9)";
      ctx.lineWidth = W / 700;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      // centre parting and warning chevrons along the edge
      ctx.beginPath();
      ctx.moveTo(r.x + r.w / 2, r.y);
      ctx.lineTo(r.x + r.w / 2, r.y + r.h);
      ctx.stroke();
      const s = r.h / 18;
      for (let i = 0; i < r.w / s; i++) {
        ctx.fillStyle = i % 2 ? "rgba(216,164,24,0.85)" : "rgba(20,20,22,0.85)";
        ctx.fillRect(r.x + i * s, r.y - s * 1.2, s, s);
        ctx.fillRect(r.x + i * s, r.y + r.h + s * 0.2, s, s);
      }
    }
    for (const w of windows) {
      ctx.fillStyle = w.lit ? "#ffe6b0" : "#11161c";
      wrapRect(ctx, w.x, w.y, w.w, w.h, false);
      ctx.strokeStyle = "rgba(10,12,15,0.8)";
      ctx.lineWidth = 1;
      wrapRect(ctx, w.x, w.y, w.w, w.h, true);
    }
    for (const mk of o.markings ?? []) {
      const theta = ((90 - mk.lat) / 180) * Math.PI;
      const px = (mk.size / 180) * H;
      ctx.save();
      ctx.translate(uOf(mk.angle) * W, yOfLat(mk.lat));
      // the texture is stretched around the hull away from the equator; undo it
      ctx.scale(1 / Math.max(0.3, Math.sin(theta)), 1);
      ctx.font = `700 ${px}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let textX = 0;
      if (mk.emblem) {
        const tw = ctx.measureText(mk.text).width;
        const r = px * 0.62;
        const ex = -tw / 2 - r * 0.4;
        textX = r * 1.1;
        ctx.strokeStyle = "rgba(18,26,40,0.9)";
        ctx.fillStyle = "rgba(18,26,40,0.9)";
        ctx.lineWidth = px * 0.09;
        ctx.beginPath();
        ctx.arc(ex, 0, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(ex, 0, r * 1.25, r * 0.38, -0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, 0, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(18,26,40,0.9)";
      ctx.fillText(mk.text, textX, 0);
      ctx.restore();
    }
  });

  const bump = canvas(W, H, (ctx) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, W, H);
    for (const p of plates) {
      const v = Math.round(128 + p.l * 260);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      wrapRect(ctx, p.x, p.y, p.w, p.h, false);
    }
    ctx.strokeStyle = "#1c1c1c";
    ctx.lineWidth = Math.max(1.5, W / 1800);
    for (const p of plates) wrapRect(ctx, p.x, p.y, p.w, p.h, true);
    ctx.fillStyle = "#404040";
    for (const h of hatches) wrapRect(ctx, h.x, h.y, h.w, h.h, false);
    for (const w of windows) wrapRect(ctx, w.x, w.y, w.w, w.h, false);
    for (const g of o.gates ?? []) {
      const r = gateRect(g);
      ctx.fillStyle = "#5a5a5a";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = "#101010";
      ctx.lineWidth = W / 600;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
  });

  const rough = canvas(W, H, (ctx) => {
    ctx.fillStyle = "rgb(112,112,112)";
    ctx.fillRect(0, 0, W, H);
    for (const p of plates) {
      ctx.fillStyle = p.l > 0 ? `rgba(255,255,255,${p.l * 1.6})` : `rgba(0,0,0,${-p.l * 1.6})`;
      wrapRect(ctx, p.x, p.y, p.w, p.h, false);
    }
    blotches(ctx, W, H, 120, "rgba(255,255,255,1)", 0.16, o.seed + 5, [0.01, 0.06]);
    blotches(ctx, W, H, 120, "rgba(0,0,0,1)", 0.14, o.seed + 6, [0.01, 0.06]);
    ctx.fillStyle = "rgb(30,30,30)";
    for (const w of windows) wrapRect(ctx, w.x, w.y, w.w, w.h, false);
  });

  const emissive = canvas(W, H, (ctx) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    for (const w of windows) {
      if (!w.lit) continue;
      ctx.fillStyle = "#ffdca0";
      wrapRect(ctx, w.x, w.y, w.w, w.h, false);
    }
  });

  const aniso = 16;
  return {
    map: texture(color, { anisotropy: aniso }),
    bumpMap: texture(bump, { srgb: false, anisotropy: aniso }),
    roughnessMap: texture(rough, { srgb: false, anisotropy: aniso }),
    emissiveMap: texture(emissive, { anisotropy: aniso }),
  };
}

export function hullMaterial(maps: HullMaps, name: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    name,
    ...maps,
    bumpScale: 2.2,
    roughness: 1,
    metalness: 0.82,
    emissive: "#ffffff",
    emissiveIntensity: 1.6,
    envMapIntensity: 1.15,
  });
  return m;
}

/** The profile of an equatorial ring bulge, for a lathe: `r` hull radius, `out` how far it stands out, `half` its half height. */
export function ringBulgeProfile(r: number, out: number, half: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const inner = Math.sqrt(r * r - half * half) - out * 0.05;
  const steps = 14;
  pts.push(new THREE.Vector2(inner, -half));
  for (let i = 0; i <= steps; i++) {
    const t = -1 + (2 * i) / steps;
    // a flattened superellipse: flat outer face, rounded shoulders
    const a = (t * Math.PI) / 2;
    const x = Math.pow(Math.cos(a), 0.45);
    pts.push(new THREE.Vector2(r - out * 0.15 + out * 1.15 * x, half * Math.sign(t) * Math.pow(Math.abs(Math.sin(a)), 0.8)));
  }
  pts.push(new THREE.Vector2(inner, half));
  return pts;
}
