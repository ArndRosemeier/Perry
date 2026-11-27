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
  private readonly rows = 20;
  private readonly cw = 512;
  private readonly ch = 128;
  private readonly cnv: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cache = new Map<string, number>();
  private next = 0;
  readonly material: THREE.MeshStandardMaterial;
  private readonly tex: THREE.CanvasTexture;

  constructor() {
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
    b.add(g, this.material, m, { uv: "keep", collide: false });
  }
}

function drawScreen(ctx: CanvasRenderingContext2D, w: number, h: number, kind: ScreenKind, rng: Rng, tint: number): void {
  const palettes = [
    ["#56d8ff", "#1c6f96", "#ffb02e"],
    ["#7dffb0", "#1d7a4c", "#ffe36b"],
    ["#ffb45a", "#8a4a12", "#56d8ff"],
  ];
  const [a, bcol, c] = palettes[tint % palettes.length]!;
  ctx.fillStyle = "#04090e";
  ctx.fillRect(0, 0, w, h);
  // frame and header
  ctx.strokeStyle = bcol!;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.fillStyle = bcol!;
  ctx.fillRect(10, 10, w - 20, 22);
  ctx.fillStyle = "#04090e";
  ctx.font = "700 15px Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const titles: Record<ScreenKind, string> = { bars: "ENERGIE", radar: "ORTUNG", text: "POSITRONIK", wave: "HYPERFUNK", stars: "ASTROGATION", schematic: "SCHIFFSSTATUS", grid: "SYSTEME", target: "FEUERLEITUNG" };
  ctx.fillText(titles[kind], 18, 22);
  ctx.textAlign = "right";
  ctx.fillText(String(rng.int(100, 999)), w - 18, 22);
  ctx.textAlign = "left";
  const X = 22;
  const Y = 44;
  const IW = w - 44;
  const IH = h - 66;
  ctx.strokeStyle = a!;
  ctx.fillStyle = a!;
  ctx.lineWidth = 2;
  switch (kind) {
    case "bars": {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const v = rng.range(0.2, 1);
        ctx.fillStyle = v > 0.85 ? c! : a!;
        ctx.fillRect(X + (i * IW) / n + 4, Y + IH * (1 - v), IW / n - 8, IH * v);
      }
      break;
    }
    case "radar": {
      const cx = X + IH / 2;
      const cy = Y + IH / 2;
      for (let r = 1; r <= 4; r++) {
        ctx.beginPath();
        ctx.arc(cx, cy, (IH / 2) * (r / 4), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - IH / 2, cy);
      ctx.lineTo(cx + IH / 2, cy);
      ctx.moveTo(cx, cy - IH / 2);
      ctx.lineTo(cx, cy + IH / 2);
      ctx.stroke();
      const g = ctx.createConicGradient(rng.next() * 6, cx, cy);
      g.addColorStop(0, "rgba(120,220,255,0.45)");
      g.addColorStop(0.18, "rgba(120,220,255,0)");
      g.addColorStop(1, "rgba(120,220,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, IH / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c!;
      for (let i = 0; i < 7; i++) {
        const ang = rng.next() * 6.28;
        const rr = rng.next() * IH * 0.45;
        ctx.fillRect(cx + Math.cos(ang) * rr - 3, cy + Math.sin(ang) * rr - 3, 6, 6);
      }
      ctx.fillStyle = a!;
      for (let i = 0; i < 8; i++) ctx.fillRect(X + IH + 24, Y + 8 + i * 28, rng.range(40, IW - IH - 30), 10);
      break;
    }
    case "text": {
      for (let i = 0; i < 11; i++) {
        let x = X;
        while (x < X + IW - 60) {
          const len = rng.range(18, 90);
          ctx.fillStyle = rng.chance(0.12) ? c! : a!;
          ctx.globalAlpha = rng.range(0.5, 1);
          ctx.fillRect(x, Y + 6 + i * 22, Math.min(len, X + IW - x), 9);
          x += len + 10;
          if (rng.chance(0.2)) break;
        }
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "wave": {
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k === 2 ? c! : a!;
        ctx.globalAlpha = k === 0 ? 1 : 0.6;
        ctx.beginPath();
        const f1 = rng.range(0.02, 0.07);
        const f2 = rng.range(0.1, 0.25);
        const ph = rng.next() * 6;
        for (let x = 0; x <= IW; x += 3) {
          const y = Y + IH / 2 + Math.sin(x * f1 + ph) * IH * 0.28 * Math.sin(x * 0.008 + k) + Math.sin(x * f2) * IH * 0.06;
          if (x === 0) ctx.moveTo(X + x, y);
          else ctx.lineTo(X + x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "stars": {
      for (let i = 0; i < 160; i++) {
        ctx.globalAlpha = rng.range(0.3, 1);
        const s = rng.chance(0.08) ? 4 : 2;
        ctx.fillStyle = rng.chance(0.1) ? c! : "#e8f4ff";
        ctx.fillRect(X + rng.next() * IW, Y + rng.next() * IH, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c!;
      ctx.beginPath();
      let px = X + 20;
      let py = Y + IH - 20;
      ctx.moveTo(px, py);
      for (let i = 0; i < 4; i++) {
        px += rng.range(60, 120);
        py -= rng.range(10, 70);
        ctx.lineTo(px, py);
        ctx.strokeRect(px - 6, py - 6, 12, 12);
      }
      ctx.stroke();
      break;
    }
    case "schematic": {
      // the ship in section: a circle, its decks, the shaft and the ring bulge
      const cx = X + IW * 0.32;
      const cy = Y + IH / 2;
      const r = IH * 0.44;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillRect(cx - r - 10, cy - 5, 2 * r + 20, 10);
      for (const f of [-0.75, -0.42, -0.12, 0.2, 0.62]) {
        const half = Math.sqrt(1 - f * f) * r;
        ctx.globalAlpha = 0.7;
        ctx.fillRect(cx - half, cy - f * r, half * 2, 2);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = c!;
      ctx.fillRect(cx - 4, cy - r, 8, 2 * r);
      ctx.fillStyle = a!;
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(X + IW * 0.66, Y + 10 + i * 32, 14, 14);
        ctx.globalAlpha = 0.7;
        ctx.fillRect(X + IW * 0.66 + 24, Y + 13 + i * 32, rng.range(50, IW * 0.28), 8);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case "grid": {
      const nx = 8;
      const ny = 5;
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const v = rng.next();
          ctx.fillStyle = v > 0.9 ? c! : a!;
          ctx.globalAlpha = v > 0.9 ? 1 : rng.range(0.25, 0.9);
          ctx.fillRect(X + (i * IW) / nx + 4, Y + (j * IH) / ny + 4, IW / nx - 8, IH / ny - 8);
        }
      }
      ctx.globalAlpha = 1;
      break;
    }
    case "target": {
      const cx = X + IW / 2;
      const cy = Y + IH / 2;
      ctx.globalAlpha = 0.5;
      for (let i = 0; i <= 8; i++) {
        ctx.fillRect(X + (i * IW) / 8, Y, 1, IH);
        ctx.fillRect(X, Y + (i * IH) / 8, IW, 1);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c!;
      ctx.beginPath();
      ctx.arc(cx, cy, IH * 0.3, 0, Math.PI * 2);
      ctx.moveTo(cx - IH * 0.42, cy);
      ctx.lineTo(cx - IH * 0.12, cy);
      ctx.moveTo(cx + IH * 0.12, cy);
      ctx.lineTo(cx + IH * 0.42, cy);
      ctx.moveTo(cx, cy - IH * 0.42);
      ctx.lineTo(cx, cy - IH * 0.12);
      ctx.moveTo(cx, cy + IH * 0.12);
      ctx.lineTo(cx, cy + IH * 0.42);
      ctx.stroke();
      break;
    }
  }
  // scan lines
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
}

export interface Kit {
  signs: SignAtlas;
  screens: ScreenAtlas;
}

export { transform };
