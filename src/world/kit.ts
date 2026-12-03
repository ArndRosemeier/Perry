import * as THREE from "three";
import { Rng } from "../engine/rng";
import { canvas, texture } from "../engine/textures";
import type { Builder } from "../engine/builder";
import { transform } from "../engine/builder";

function setUvRect(geo: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number): void {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  }
}

/** Door and room signs, all drawn into one texture. */
export class SignAtlas {
  private readonly cols = 4;
  private readonly rows: number;
  private readonly cw = 512;
  private readonly ch = 128;
  private readonly cnv: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cache = new Map<string, number>();
  private next = 0;
  readonly material: THREE.MeshStandardMaterial;
  private readonly tex: THREE.CanvasTexture;

  constructor(rows = 20) {
    this.rows = rows;
    this.cnv = canvas(this.cols * this.cw, this.rows * this.ch, (ctx, w, h) => {
      ctx.fillStyle = "#101418";
      ctx.fillRect(0, 0, w, h);
    });
    this.ctx = this.cnv.getContext("2d")!;
    this.tex = texture(this.cnv, { repeat: false });
    this.material = new THREE.MeshStandardMaterial({ name: "signs", map: this.tex, emissiveMap: this.tex, emissive: "#ffffff", emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.1 });
    this.material.userData.castShadow = false;
  }

  private cell(text: string, sub: string, style: "door" | "deck" | "warn"): number {
    const key = `${style}|${text}|${sub}`;
    const had = this.cache.get(key);
    if (had !== undefined) return had;
    const i = this.next++;
    if (i >= this.cols * this.rows) throw new Error("sign atlas is full");
    const x = (i % this.cols) * this.cw;
    const y = Math.floor(i / this.cols) * this.ch;
    const c = this.ctx;
    const accent = style === "warn" ? "#ffb02e" : style === "deck" ? "#7fd6ff" : "#d7e6f2";
    c.fillStyle = style === "warn" ? "#1d1608" : "#0f171f";
    c.fillRect(x, y, this.cw, this.ch);
    c.strokeStyle = accent;
    c.lineWidth = 4;
    c.strokeRect(x + 6, y + 6, this.cw - 12, this.ch - 12);
    c.fillStyle = accent;
    c.fillRect(x + 6, y + 6, 14, this.ch - 12);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = accent;
    let size = sub ? 54 : 66;
    c.font = `700 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    while (c.measureText(text).width > this.cw - 70 && size > 20) {
      size -= 3;
      c.font = `700 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    }
    c.fillText(text, x + this.cw / 2 + 8, y + (sub ? 50 : this.ch / 2 + 2));
    if (sub) {
      c.font = `500 26px "Helvetica Neue", Arial, sans-serif`;
      c.globalAlpha = 0.75;
      c.fillText(sub, x + this.cw / 2 + 8, y + 96);
      c.globalAlpha = 1;
    }
    this.tex.needsUpdate = true;
    this.cache.set(key, i);
    return i;
  }

  /** A sign plate, centred at the local origin of `m`, facing its +Z. */
  plate(b: Builder, text: string, sub: string, m: THREE.Matrix4, width = 1.3, style: "door" | "deck" | "warn" = "door"): void {
    const i = this.cell(text, sub, style);
    const g = new THREE.PlaneGeometry(width, width / 4);
    const cx = i % this.cols;
    const cy = Math.floor(i / this.cols);
    setUvRect(g, cx / this.cols, 1 - (cy + 1) / this.rows, (cx + 1) / this.cols, 1 - cy / this.rows);
    b.add(g, this.material, m, { uv: "keep", collide: false });
  }
}

type ScreenKind = "bars" | "radar" | "text" | "wave" | "stars" | "schematic" | "grid" | "target";
const KINDS: ScreenKind[] = ["bars", "radar", "text", "wave", "stars", "schematic", "grid", "target"];

/** Console and wall screens: a sheet of instrument displays in one texture. */
export class ScreenAtlas {
  private readonly cols = 4;
  private readonly rows = 6;
  readonly material: THREE.MeshStandardMaterial;

  constructor() {
    const cw = 512;
    const ch = 320;
    const cnv = canvas(this.cols * cw, this.rows * ch, (ctx, w, h) => {
      ctx.fillStyle = "#03070b";
      ctx.fillRect(0, 0, w, h);
      const rng = new Rng(77);
      for (let i = 0; i < this.cols * this.rows; i++) {
        const x = (i % this.cols) * cw;
        const y = Math.floor(i / this.cols) * ch;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cw, ch);
        ctx.clip();
        ctx.translate(x, y);
        drawScreen(ctx, cw, ch, KINDS[i % KINDS.length]!, rng, Math.floor(i / KINDS.length));
        ctx.restore();
      }
    });
    const tex = texture(cnv, { repeat: false });
    this.material = new THREE.MeshStandardMaterial({ name: "screens", color: "#000000", emissiveMap: tex, emissive: "#ffffff", emissiveIntensity: 1.25, roughness: 0.2, metalness: 0.3 });
    this.material.userData.castShadow = false;
  }

  /** A screen quad `w` x `h`, centred at the local origin of `m`, facing its +Z. `variant` picks the display. */
  quad(b: Builder, w: number, h: number, m: THREE.Matrix4, variant: number): void {
    const i = ((variant % (this.cols * this.rows)) + this.cols * this.rows) % (this.cols * this.rows);
    const g = new THREE.PlaneGeometry(w, h);
    const cx = i % this.cols;
    const cy = Math.floor(i / this.cols);
    // crop the cell to the quad's shape, so displays are not stretched
    const cellAspect = 512 / 320;
    const aspect = w / h;
    let fu = 1;
    let fv = 1;
    if (aspect < cellAspect) fu = aspect / cellAspect;
    else fv = cellAspect / aspect;
    const u0 = (cx + (1 - fu) / 2) / this.cols;
    const u1 = (cx + (1 + fu) / 2) / this.cols;
    const v1 = 1 - (cy + (1 - fv) / 2) / this.rows;
    const v0 = 1 - (cy + (1 + fv) / 2) / this.rows;
    setUvRect(g, u0, v0, u1, v1);
    // 4 mm proud of the face it is mounted on, so the two never share a plane
    g.translate(0, 0, 0.004);
    b.add(g, this.material, m, { uv: "keep", collide: false });
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * One instrument display in a clean, present-day style: dark glass, thin luminous lines, rounded
 * cards and small type. Each display mixes a main panel with a sidebar of readouts.
 */
function drawScreen(ctx: CanvasRenderingContext2D, w: number, h: number, kind: ScreenKind, rng: Rng, tint: number): void {
  const palettes = [
    ["#7fe3ff", "#2a8fc4", "#ffc46b"],
    ["#8ff5d2", "#2a9a86", "#9fd7ff"],
    ["#b9d4ff", "#4a74c9", "#ff9e7a"],
  ];
  const [a, mid, c] = palettes[tint % palettes.length]!;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#08141f");
  bg.addColorStop(1, "#040a11");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // soft vignette of light from the top left, as from a glass cover
  const sheen = ctx.createRadialGradient(w * 0.2, -h * 0.2, 0, w * 0.2, -h * 0.2, w * 0.9);
  sheen.addColorStop(0, "rgba(120,190,255,0.10)");
  sheen.addColorStop(1, "rgba(120,190,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // header: title, a status dot, a clock
  const titles: Record<ScreenKind, string> = { bars: "ENERGIEVERTEILUNG", radar: "ORTUNG", text: "POSITRONIK", wave: "HYPERFUNK", stars: "ASTROGATION", schematic: "SCHIFFSSTATUS", grid: "SYSTEME", target: "FEUERLEITUNG" };
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = a!;
  ctx.beginPath();
  ctx.arc(22, 22, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(225,240,255,0.92)";
  ctx.font = "600 14px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(titles[kind].split("").join(String.fromCharCode(8202)), 34, 22);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(200,225,245,0.55)";
  ctx.font = "400 13px 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText(`${String(rng.int(0, 23)).padStart(2, "0")}:${String(rng.int(0, 59)).padStart(2, "0")}  ·  ${rng.int(100, 999)}`, w - 16, 22);
  ctx.fillStyle = "rgba(140,200,255,0.18)";
  ctx.fillRect(14, 38, w - 28, 1);

  // main card and side card
  const side = kind === "stars" || kind === "wave" ? 0 : 132;
  const X = 14;
  const Y = 48;
  const IW = w - 28 - (side ? side + 10 : 0);
  const IH = h - 62;
  roundRect(ctx, X, Y, IW, IH, 10);
  ctx.fillStyle = "rgba(90,160,220,0.06)";
  ctx.fill();
  ctx.strokeStyle = "rgba(140,200,255,0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();
  if (side) {
    const sx = X + IW + 10;
    for (let i = 0; i < 3; i++) {
      const cy = Y + i * ((IH + 8) / 3);
      const chh = (IH + 8) / 3 - 8;
      roundRect(ctx, sx, cy, side, chh, 8);
      ctx.fillStyle = "rgba(90,160,220,0.07)";
      ctx.fill();
      ctx.fillStyle = "rgba(200,225,245,0.5)";
      ctx.font = "400 11px 'Segoe UI', Roboto, Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(["LAST", "FELD", "TEMP", "FLUSS", "KURS", "SYNC"][(i + tint * 2) % 6]!, sx + 10, cy + 14);
      ctx.fillStyle = i === 1 ? c! : a!;
      ctx.font = "300 26px 'Segoe UI', Roboto, Arial, sans-serif";
      ctx.fillText(`${rng.int(10, 99)}.${rng.int(0, 9)}`, sx + 10, cy + chh * 0.62);
      // tiny trend line
      ctx.strokeStyle = i === 1 ? c! : a!;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      for (let k = 0; k <= 10; k++) {
        const px = sx + 74 + k * 5;
        const py = cy + chh * 0.6 - rng.range(-6, 6);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  const inner = { x: X + 14, y: Y + 14, w: IW - 28, h: IH - 28 };
  ctx.strokeStyle = a!;
  ctx.fillStyle = a!;
  ctx.lineWidth = 1.5;
  switch (kind) {
    case "bars": {
      const n = 14;
      const bw = inner.w / n;
      for (let i = 0; i < n; i++) {
        const v = rng.range(0.25, 0.95);
        const g = ctx.createLinearGradient(0, inner.y + inner.h * (1 - v), 0, inner.y + inner.h);
        g.addColorStop(0, v > 0.85 ? c! : a!);
        g.addColorStop(1, "rgba(60,140,200,0.08)");
        ctx.fillStyle = g;
        roundRect(ctx, inner.x + i * bw + bw * 0.3, inner.y + inner.h * (1 - v), bw * 0.4, inner.h * v, 3);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(140,200,255,0.15)";
      for (let k = 1; k < 4; k++) ctx.fillRect(inner.x, inner.y + (inner.h * k) / 4, inner.w, 1);
      break;
    }
    case "radar": {
      const r = Math.min(inner.w, inner.h) / 2;
      const cx = inner.x + inner.w / 2;
      const cy = inner.y + inner.h / 2;
      ctx.globalAlpha = 0.35;
      for (let k = 1; k <= 4; k++) {
        ctx.beginPath();
        ctx.arc(cx, cy, (r * k) / 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const g = ctx.createConicGradient(rng.next() * 6, cx, cy);
      g.addColorStop(0, "rgba(130,220,255,0.5)");
      g.addColorStop(0.15, "rgba(130,220,255,0)");
      g.addColorStop(1, "rgba(130,220,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 7; i++) {
        const ang = rng.next() * 6.28;
        const rr = rng.range(0.2, 0.9) * r;
        ctx.fillStyle = i === 0 ? c! : a!;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, i === 0 ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "text": {
      ctx.font = "400 12px 'Consolas', 'Menlo', monospace";
      ctx.textAlign = "left";
      const words = ["SYS", "OK", "FELD", "LAST", "KALUP", "HÜ", "PRIO", "SYNC", "NAV", "KOM", "ZEIT", "DAT"];
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = rng.chance(0.15) ? c! : `rgba(190,230,255,${rng.range(0.45, 0.9).toFixed(2)})`;
        let line = "";
        while (line.length < 34) line += `${rng.pick(words)} ${rng.int(0, 999).toString().padStart(3, "0")}  `;
        ctx.fillText(line, inner.x, inner.y + 6 + i * ((inner.h - 8) / 8));
      }
      break;
    }
    case "wave": {
      ctx.strokeStyle = "rgba(140,200,255,0.12)";
      for (let k = 0; k <= 10; k++) ctx.strokeRect(inner.x + (k * inner.w) / 10, inner.y, 0, inner.h);
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k === 2 ? c! : a!;
        ctx.globalAlpha = k === 0 ? 1 : 0.5;
        ctx.lineWidth = k === 0 ? 2 : 1.2;
        ctx.beginPath();
        const f1 = rng.range(0.02, 0.06);
        const f2 = rng.range(0.1, 0.2);
        const ph = rng.next() * 6;
        for (let x = 0; x <= inner.w; x += 2) {
          const y = inner.y + inner.h / 2 + Math.sin(x * f1 + ph) * inner.h * 0.3 * Math.sin(x * 0.007 + k) + Math.sin(x * f2) * inner.h * 0.04;
          if (x === 0) ctx.moveTo(inner.x + x, y);
          else ctx.lineTo(inner.x + x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "stars": {
      for (let i = 0; i < 220; i++) {
        ctx.globalAlpha = rng.range(0.2, 0.9);
        ctx.fillStyle = rng.chance(0.08) ? c! : "#e8f4ff";
        ctx.beginPath();
        ctx.arc(inner.x + rng.next() * inner.w, inner.y + rng.next() * inner.h, rng.chance(0.08) ? 1.8 : 1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c!;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      let px = inner.x + 30;
      let py = inner.y + inner.h - 30;
      ctx.moveTo(px, py);
      const pts: [number, number][] = [];
      for (let i = 0; i < 4; i++) {
        px += rng.range(60, 110);
        py -= rng.range(10, 50);
        ctx.lineTo(px, py);
        pts.push([px, py]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [x, y] of pts) {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case "schematic": {
      const r = inner.h * 0.46;
      const cx = inner.x + inner.w / 2;
      const cy = inner.y + inner.h / 2;
      const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
      g.addColorStop(0, "rgba(120,200,255,0.12)");
      g.addColorStop(1, "rgba(120,200,255,0.02)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 0.8;
      roundRect(ctx, cx - r - 8, cy - 4, 2 * r + 16, 8, 4);
      ctx.stroke();
      for (const f of [-0.75, -0.42, -0.12, 0.2, 0.62]) {
        const half = Math.sqrt(1 - f * f) * r;
        ctx.globalAlpha = 0.5;
        ctx.fillRect(cx - half, cy - f * r, half * 2, 1);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = c!;
      roundRect(ctx, cx - 3, cy - r, 6, 2 * r, 3);
      ctx.fill();
      break;
    }
    case "grid": {
      const nx = 7;
      const ny = 4;
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const v = rng.next();
          const x = inner.x + (i * inner.w) / nx;
          const y = inner.y + (j * inner.h) / ny;
          roundRect(ctx, x + 3, y + 3, inner.w / nx - 6, inner.h / ny - 6, 6);
          ctx.fillStyle = v > 0.88 ? "rgba(255,196,107,0.25)" : `rgba(110,200,255,${(0.05 + v * 0.12).toFixed(3)})`;
          ctx.fill();
          ctx.fillStyle = v > 0.88 ? c! : a!;
          ctx.fillRect(x + 10, y + inner.h / ny - 14, (inner.w / nx - 20) * v, 2);
        }
      }
      break;
    }
    case "target": {
      const cx = inner.x + inner.w / 2;
      const cy = inner.y + inner.h / 2;
      const r = Math.min(inner.w, inner.h) * 0.42;
      ctx.globalAlpha = 0.18;
      for (let i = 0; i <= 10; i++) {
        ctx.fillRect(inner.x + (i * inner.w) / 10, inner.y, 1, inner.h);
        ctx.fillRect(inner.x, inner.y + (i * inner.h) / 10, inner.w, 1);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c!;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      for (let q = 0; q < 4; q++) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, q * (Math.PI / 2) + 0.2, (q + 1) * (Math.PI / 2) - 0.2);
        ctx.stroke();
      }
      break;
    }
  }
  void mid;
}

export interface Kit {
  signs: SignAtlas;
  screens: ScreenAtlas;
}

export { transform };
