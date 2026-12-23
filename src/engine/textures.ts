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
  /** Fits some panels out: inset frames, louvres, access hatches, labels, handles. */
  fitted?: boolean;
}

/** Draws the fittings of a panelled wall: the same ones on the colour map and on the height map. */
function fittings(ctx: CanvasRenderingContext2D, cells: { x: number; y: number }[], cw: number, ch: number, bump: boolean, seed: number): void {
  const rng = new Rng(seed);
  const u = Math.min(cw, ch) / 100;
  const box = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  const groove = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.strokeStyle = bump ? "#303030" : "rgba(22,28,36,0.42)";
    ctx.lineWidth = u * 0.9;
    box(x, y, w, h, r);
    ctx.stroke();
    if (!bump) {
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = u * 0.5;
      box(x + u * 0.8, y + u * 0.8, w, h, r);
      ctx.stroke();
    }
  };
  for (const c of cells) {
    const kind = rng.next();
    const m = u * 9;
    const x = c.x + m;
    const y = c.y + m;
    const w = cw - 2 * m;
    const h = ch - 2 * m;
    if (kind < 0.3) groove(x, y, w, h, u * 5);
    else if (kind < 0.46) {
      // louvres low in the panel
      const lw = Math.min(w, u * 60);
      const x0 = c.x + (cw - lw) / 2;
      const y0 = c.y + ch - m - u * 26;
      groove(x0 - u * 3, y0 - u * 3, lw + u * 6, u * 29, u * 2);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = bump ? "#181818" : "rgba(14,18,24,0.8)";
        box(x0, y0 + i * u * 4, lw, u * 2.1, u);
        ctx.fill();
      }
    } else if (kind < 0.6) {
      // an access hatch with quick-release screws
      const hw = Math.min(w, u * 46);
      const hh = Math.min(h, u * 58);
      const x0 = c.x + cw - m - hw;
      const y0 = c.y + ch * 0.5 - hh / 2;
      ctx.fillStyle = bump ? "#989898" : "rgba(255,255,255,0.07)";
      box(x0, y0, hw, hh, u * 3);
      ctx.fill();
      groove(x0, y0, hw, hh, u * 3);
      for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        ctx.fillStyle = bump ? "#404040" : "rgba(30,36,44,0.6)";
        ctx.beginPath();
        ctx.arc(x0 + u * 5 + sx * (hw - u * 10), y0 + u * 5 + sy * (hh - u * 10), u * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = bump ? "#404040" : "rgba(20,24,30,0.7)";
      box(x0 + hw / 2 - u * 7, y0 + hh - u * 14, u * 14, u * 4, u * 1.5);
      ctx.fill();
    } else if (kind < 0.74) {
      // a conduit cover running the panel's height
      const cx = c.x + cw * (rng.chance(0.5) ? 0.2 : 0.78);
      ctx.fillStyle = bump ? "#c0c0c0" : "rgba(255,255,255,0.09)";
      ctx.fillRect(cx - u * 5, c.y, u * 10, ch);
      for (const s of [-1, 1]) {
        ctx.fillStyle = bump ? "#303030" : "rgba(20,26,34,0.45)";
        ctx.fillRect(cx + s * u * 5 - u * 0.5, c.y, u, ch);
      }
      for (const f of [0.2, 0.8]) {
        ctx.fillStyle = bump ? "#e0e0e0" : "rgba(30,36,44,0.35)";
        ctx.fillRect(cx - u * 6.5, c.y + ch * f - u * 2, u * 13, u * 4);
      }
    } else if (!bump && kind < 0.8) {
      ctx.fillStyle = "rgba(214,120,34,0.8)";
      ctx.fillRect(c.x + m, c.y + ch - m - u * 4, u * 16, u * 1.6);
    }
  }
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
    if (o.fitted) fittings(ctx, cells, cw, ch, false, seed + 40);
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
    if (o.fitted) fittings(ctx, cells, cw, ch, true, seed + 40);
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
