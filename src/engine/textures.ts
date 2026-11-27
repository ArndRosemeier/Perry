import * as THREE from "three";
import { Rng } from "./rng";

export type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvas(w: number, h: number, draw: Draw): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  draw(ctx, w, h);
  return c;
}

export interface TexOptions {
  srgb?: boolean;
  repeat?: boolean;
  anisotropy?: number;
}

export function texture(source: HTMLCanvasElement, o: TexOptions = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(source);
  t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.anisotropy ?? 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Fine grain laid over a canvas, so no surface is a flat colour. */
export function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
  const rng = new Rng(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng.next() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i]! + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n));
  }
  ctx.putImageData(img, 0, 0);
}

/** Soft blotches (wear, stains) that tile. */
export function blotches(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  color: string,
  alpha: number,
  seed: number,
  size: [number, number] = [0.05, 0.25],
): void {
  const rng = new Rng(seed);
  for (let i = 0; i < count; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const r = rng.range(size[0], size[1]) * w;
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, color);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = alpha * rng.range(0.4, 1);
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  ctx.globalAlpha = 1;
}

export interface PanelSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface PanelOptions {
  size?: number;
  /** Panels across and down one tile. */
  cols: number;
  rows: number;
  base: string;
  /** Lightness variation between panels, 0..1. */
  vary?: number;
  seam?: string;
  seamWidth?: number;
  /** Stagger every other row by half a panel. */
  stagger?: boolean;
  /** Small rivets or fasteners in the panel corners. */
  rivets?: boolean;
  grain?: number;
  wear?: number;
  roughBase?: number;
  seed?: number;
  /** Extra painting on the colour map. */
  extra?: Draw;
}

/** A tiling panelled surface: colour, height (seams lie lower) and roughness. */
export function panels(o: PanelOptions): PanelSet {
  const size = o.size ?? 1024;
  const seed = o.seed ?? 1;
  const seamW = o.seamWidth ?? 3;
  const cw = size / o.cols;
  const ch = size / o.rows;
  const cells: { x: number; y: number; l: number }[] = [];
  const rng = new Rng(seed);
  for (let r = 0; r < o.rows; r++) {
    for (let c = 0; c < o.cols; c++) {
      const off = o.stagger && r % 2 ? cw / 2 : 0;
      cells.push({ x: c * cw + off, y: r * ch, l: (rng.next() - 0.5) * (o.vary ?? 0.08) });
    }
  }
  const eachCell = (ctx: CanvasRenderingContext2D, fn: (x: number, y: number, l: number) => void) => {
    for (const cell of cells) {
      fn(cell.x, cell.y, cell.l);
      if (cell.x + cw > size) fn(cell.x - size, cell.y, cell.l);
    }
    void ctx;
  };
  const color = canvas(size, size, (ctx, w, h) => {
    ctx.fillStyle = o.base;
    ctx.fillRect(0, 0, w, h);
    eachCell(ctx, (x, y, l) => {
      ctx.fillStyle = l > 0 ? `rgba(255,255,255,${l})` : `rgba(0,0,0,${-l})`;
      ctx.fillRect(x, y, cw, ch);
      // a soft sheen from top to bottom of every panel
      const g = ctx.createLinearGradient(0, y, 0, y + ch);
      g.addColorStop(0, "rgba(255,255,255,0.035)");
      g.addColorStop(1, "rgba(0,0,0,0.045)");
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cw, ch);
    });
    if (o.wear) blotches(ctx, w, h, 26, "rgba(0,0,0,1)", o.wear, seed + 7);
    if (o.wear) blotches(ctx, w, h, 18, "rgba(255,255,255,1)", o.wear * 0.6, seed + 11);
    ctx.strokeStyle = o.seam ?? "rgba(0,0,0,0.45)";
    ctx.lineWidth = seamW;
    eachCell(ctx, (x, y) => ctx.strokeRect(x, y, cw, ch));
    if (o.rivets) {
      ctx.fillStyle = "rgba(0,0,0,0.16)";
      const m = Math.min(cw, ch) * 0.06;
      eachCell(ctx, (x, y) => {
        for (const [dx, dy] of [
          [m, m],
          [cw - m, m],
          [m, ch - m],
          [cw - m, ch - m],
        ] as const) {
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, Math.max(1.5, m * 0.13), 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }
    o.extra?.(ctx, w, h);
    if (o.grain) grain(ctx, w, h, o.grain, seed + 3);
  });
  const bump = canvas(size, size, (ctx, w, h) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    eachCell(ctx, (x, y, l) => {
      const v = Math.round(128 + l * 120);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, cw, ch);
    });
    ctx.strokeStyle = "#202020";
    ctx.lineWidth = seamW + 1;
    eachCell(ctx, (x, y) => ctx.strokeRect(x, y, cw, ch));
    if (o.rivets) {
      ctx.fillStyle = "#a8a8a8";
      const m = Math.min(cw, ch) * 0.06;
      eachCell(ctx, (x, y) => {
        for (const [dx, dy] of [
          [m, m],
          [cw - m, m],
          [m, ch - m],
          [cw - m, ch - m],
        ] as const) {
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, Math.max(1.5, m * 0.13), 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }
    grain(ctx, w, h, 10, seed + 5);
  });
  const rough = canvas(size, size, (ctx, w, h) => {
    const b = Math.round((o.roughBase ?? 0.6) * 255);
    ctx.fillStyle = `rgb(${b},${b},${b})`;
    ctx.fillRect(0, 0, w, h);
    eachCell(ctx, (x, y, l) => {
      ctx.fillStyle = l > 0 ? `rgba(255,255,255,${l * 1.5})` : `rgba(0,0,0,${-l * 1.5})`;
      ctx.fillRect(x, y, cw, ch);
    });
    blotches(ctx, w, h, 30, "rgba(255,255,255,1)", 0.12, seed + 21);
    blotches(ctx, w, h, 30, "rgba(0,0,0,1)", 0.12, seed + 22);
    ctx.strokeStyle = "#e0e0e0";
    ctx.lineWidth = seamW + 1;
    eachCell(ctx, (x, y) => ctx.strokeRect(x, y, cw, ch));
    grain(ctx, w, h, 14, seed + 9);
  });
  return {
    map: texture(color),
    bumpMap: texture(bump, { srgb: false }),
    roughnessMap: texture(rough, { srgb: false }),
  };
}

/** A soft round spot fading to nothing (blob shadows, glows). */
export function radialSpot(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  return texture(
    canvas(size, size, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, inner);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
    { repeat: false },
  );
}
