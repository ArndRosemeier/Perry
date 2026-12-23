import * as THREE from "three";
import { AU, BODIES, BODY, type BodyId, C, dateText, position } from "./bodies";
import type { Flight } from "./flight";
import type { Panel } from "./jet";
import { STARS, type SystemView } from "./system";

const CYAN = "#7fd6ff";
const INK = "#e8f2fb";
const DIM = "rgba(200,222,240,0.62)";
const AMBER = "#ffb02e";
const FONT = '"Helvetica Neue", "Segoe UI", Arial, sans-serif';

/** A distance as a pilot says it. */
export function far(m: number): string {
  const a = Math.abs(m);
  if (a < 1000) return `${a.toFixed(0)} m`;
  if (a < 1e5) return `${(a / 1000).toFixed(1)} km`;
  if (a < 1e9) return `${Math.round(a / 1000).toLocaleString("en-US")} km`;
  if (a < 0.1 * AU) return `${(a / 1e9).toFixed(2)} million km`;
  return `${(a / AU).toFixed(2)} AU`;
}

export function fast(v: number): string {
  if (v < 1000) return `${v.toFixed(0)} m/s`;
  if (v < 0.01 * C) return `${(v / 1000).toLocaleString("en-US", { maximumFractionDigits: v < 1e5 ? 1 : 0 })} km/s`;
  return `${(v / C).toFixed(2)} c`;
}

/** Two short parts for the big figures: number and unit. */
const split = (s: string): [string, string] => {
  const i = s.indexOf(" ");
  return [s.slice(0, i), s.slice(i + 1)];
};

const STAGES: Record<string, string> = {
  start: "Lift-off", climb: "Leaving orbit space", align: "Aligning", cruise: "Approach under impulse drive", charge: "Kalup converter charging",
  linear: "Linear flight", approach: "Descent", descend: "Landing",
};

export function autoText(f: Flight): string | null {
  if (f.linear) return `Linear flight to ${BODY[f.linear.target].name}`;
  const a = f.auto;
  if (!a) return null;
  if (a.kind === "land") return `${STAGES[a.stage]} · ${a.target === "terra" ? "Terrania, pad SJ-7" : BODY[a.target].name}`;
  return `${a.stage === "climb" ? `Leaving ${BODY[f.ref].name}` : STAGES[a.stage]} · course ${BODY[a.target].name}`;
}

/** What is drawn over the view while the player flies: marks in space, speed, height, orders. */
export class FlightHud {
  readonly canvas = document.createElement("canvas");
  private readonly ctx = this.canvas.getContext("2d")!;
  labels = true;
  private panelTime = 0;

  constructor(root: HTMLElement) {
    this.canvas.className = "flight";
    root.prepend(this.canvas);
  }

  show(on: boolean): void {
    this.canvas.style.display = on ? "block" : "none";
  }

  draw(f: Flight, sys: SystemView, camera: THREE.PerspectiveCamera, o: { stick: { x: number; y: number }; cockpit: boolean; forward: THREE.Vector3; velocity: THREE.Vector3; marks: boolean }): void {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr);
      this.canvas.height = Math.round(H * dpr);
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.textBaseline = "middle";
    g.lineWidth = 1.25;
    // where a direction in the scene falls on the screen; null behind the eye
    const inv = camera.quaternion.clone().invert();
    const k = H / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const at = (dir: THREE.Vector3): { x: number; y: number; back: boolean } => {
      const v = _v.copy(dir).applyQuaternion(inv);
      const z = -v.z;
      if (z <= 1e-3) return { x: W / 2 + v.x * 1e5, y: H / 2 - v.y * 1e5, back: true };
      return { x: W / 2 + (v.x / z) * k, y: H / 2 - (v.y / z) * k, back: false };
    };
    const eye = camera.position;
    const tunnel = f.phase === "linear";

    // in the cockpit nothing is written over the console's screen
    g.save();
    if (o.cockpit) {
      const n = at(o.forward);
      g.beginPath();
      g.rect(0, 0, W, n.back ? H : n.y + H * 0.178);
      g.clip();
    }
    // what the world we are at hides
    const hider = sys.views.get(f.ref)!;
    const hr = hider.body.kind === "belt" ? 0 : hider.body.radius;
    const hidden = (dir: THREE.Vector3, dist: number) => {
      const c = _c.copy(hider.at).sub(eye);
      const along = c.dot(dir);
      return along > 0 && along < dist && c.lengthSq() - along * along < hr * hr;
    };

    // --- marks: planets, near moons, known stars
    if (!tunnel) {
      const taken: { x: number; y: number }[] = [];
      const put = (x: number, y: number) => {
        if (taken.some((t) => Math.abs(t.x - x) < 130 && Math.abs(t.y - y) < 15)) return false;
        taken.push({ x, y });
        return true;
      };
      const list = BODIES.map((b) => ({ b, v: sys.views.get(b.id)! })).sort((a, b) => (a.b.id === f.target ? -1 : b.b.id === f.target ? 1 : a.v.dist - b.v.dist));
      for (const { b, v } of list) {
        const target = b.id === f.target;
        const own = b.id === f.ref && f.alt < b.radius * 0.8;
        if (own && !target) continue;
        if (own) continue;
        const moon = b.parent !== "sol" && b.parent !== null;
        if (!target && (!this.labels || !o.marks || (moon && v.dist > 1.2e10))) continue;
        _d.copy(v.at).sub(eye).normalize();
        if (!target && b.id !== f.ref && hidden(_d, v.dist)) continue;
        const p = at(_d);
        const r = Math.min(H * 0.45, Math.max(7, (b.radius / Math.max(v.dist, b.radius)) * k + 5));
        const off = p.back || p.x < 24 || p.x > W - 24 || p.y < 24 || p.y > H - 24;
        if (off) {
          if (!target) continue;
          // an arrow at the edge shows which way to turn
          const a = Math.atan2(p.y - H / 2, p.x - W / 2);
          const R = Math.min(W, H) * 0.36;
          const x = W / 2 + Math.cos(a) * R;
          const y = H / 2 + Math.sin(a) * R;
          g.save();
          g.translate(x, y);
          g.rotate(a);
          g.fillStyle = AMBER;
          g.beginPath();
          g.moveTo(12, 0);
          g.lineTo(-5, 7);
          g.lineTo(-5, -7);
          g.fill();
          g.restore();
          this.text(b.name, x - Math.cos(a) * 26, y - Math.sin(a) * 18, 13, AMBER, "center", 600);
          continue;
        }
        g.strokeStyle = target ? AMBER : "rgba(127,214,255,0.55)";
        if (target) {
          // no frame round what fills the view
          if (r < H * 0.3) this.bracket(p.x, p.y, r + 4);
        } else if (r < 40) {
          g.beginPath();
          g.arc(p.x, p.y, Math.min(r, 9), 0, Math.PI * 2);
          g.stroke();
        }
        const lx = p.x + Math.min(r, target ? 1e9 : 40) + 12;
        if (target) {
          put(lx, p.y);
          this.text(b.name, lx, p.y - 8, 15, AMBER, "left", 600);
          const speed = f.v.length();
          const d = Math.max(0, v.dist - b.radius);
          const eta = f.auto?.kind === "goto" && f.auto.stage === "cruise" && speed > 1 ? ` · ${Math.max(1, Math.round(d / speed))} s` : "";
          this.text(far(d) + eta, lx, p.y + 9, 12, INK, "left");
        } else if (put(lx, p.y)) this.text(b.name, lx, p.y, 12, DIM, "left");
      }
      if (this.labels && o.marks && (f.alt > 1e5 || !f.body.air)) {
        for (const s of STARS) {
          sys.toScene(s.dir, _d);
          if (hidden(_d, Infinity)) continue;
          const p = at(_d);
          if (p.back || p.x < 10 || p.x > W - 120 || p.y < 60 || p.y > H - 100 || !put(p.x + 10, p.y)) continue;
          this.text(s.name, p.x + 10, p.y - 5, 10.5, "rgba(232,242,251,0.5)", "left", 500);
          this.text(s.note, p.x + 10, p.y + 7, 9.5, "rgba(200,222,240,0.34)", "left");
        }
      }
    }

    // --- the nose, the way we fly, the stick
    if (f.phase !== "landed" && !tunnel) {
      const n = at(o.forward);
      if (!n.back) {
        g.strokeStyle = CYAN;
        g.beginPath();
        g.moveTo(n.x - 22, n.y);
        g.lineTo(n.x - 8, n.y);
        g.moveTo(n.x + 8, n.y);
        g.lineTo(n.x + 22, n.y);
        g.moveTo(n.x, n.y - 14);
        g.lineTo(n.x, n.y - 7);
        g.stroke();
        g.beginPath();
        g.arc(n.x, n.y, 1.6, 0, 7);
        g.fillStyle = CYAN;
        g.fill();
        const sx = o.stick.x * 70;
        const sy = o.stick.y * 70;
        if (Math.hypot(sx, sy) > 4) {
          g.strokeStyle = "rgba(127,214,255,0.5)";
          g.beginPath();
          g.moveTo(n.x, n.y);
          g.lineTo(n.x + sx, n.y + sy);
          g.stroke();
          g.beginPath();
          g.arc(n.x + sx, n.y + sy, 4, 0, 7);
          g.stroke();
        }
      }
      if (f.v.length() > 3) {
        const p = at(_d.copy(o.velocity).normalize());
        if (!p.back) {
          g.strokeStyle = "rgba(120,255,170,0.85)";
          g.beginPath();
          g.arc(p.x, p.y, 7, 0, Math.PI * 2);
          g.moveTo(p.x - 14, p.y);
          g.lineTo(p.x - 7, p.y);
          g.moveTo(p.x + 7, p.y);
          g.lineTo(p.x + 14, p.y);
          g.moveTo(p.x, p.y - 7);
          g.lineTo(p.x, p.y - 12);
          g.stroke();
        }
      }
    }

    g.restore();

    // --- figures at the lower edge
    const y = H - 92;
    const mid = W / 2;
    const wide = Math.min(330, W * 0.3);
    // in the cockpit the console's own screen shows them
    if (!o.cockpit) {
      this.plate(mid - wide - 118, y - 30, 206, 62);
      this.plate(mid + wide - 88, y - 30, 206, 62);
    }
    if (o.cockpit) {
      // nothing more
    } else if (tunnel) {
      const l = f.linear!;
      const u = l.time / l.duration;
      const dist = l.from.distanceTo(l.to);
      this.figure("SPEED", [((dist * 6 * u * (1 - u)) / l.duration / C).toFixed(0), "× light"], mid - wide - 104, y);
      this.figure("ARRIVAL IN", [Math.max(0, l.duration - l.time).toFixed(0), "s"], mid + wide - 74, y);
    } else {
      this.figure("SPEED", split(fast(f.v.length())), mid - wide - 104, y);
      this.figure(f.wet ? "OVER WATER" : f.body.kind === "gas" ? "OVER THE CLOUDS" : f.ref === "sol" || f.ref === "zeut" ? `FROM ${BODY[f.ref].name.toUpperCase()}` : "HEIGHT", split(far(Math.max(0, f.alt))), mid + wide - 74, y);
    }
    // thrust as a bar up the side of the speed plate
    if (!o.cockpit) {
      const bx = mid - wide + 74;
      g.fillStyle = "rgba(127,214,255,0.16)";
      g.fillRect(bx, y - 22, 5, 46);
      g.fillStyle = f.auto || tunnel ? AMBER : CYAN;
      const th = tunnel ? 1 : f.throttle;
      g.fillRect(bx, y + 24 - 46 * th, 5, 46 * th);
    }

    // --- orders and state, above the middle
    const auto = autoText(f);
    const lines: [string, string][] = [];
    if (auto) lines.push([auto, AMBER]);
    if (f.free) lines.push(["Free fall · engines off", "#78ffaa"]);
    if (f.warp > 1) lines.push([`Time × ${f.warp.toLocaleString("en-US")}`, AMBER]);
    if (f.phase === "flight" && !f.auto && !f.free && f.alt < 400 && f.body.land && f.v.dot(f.up()) < -1) lines.push([f.wet ? "Water below" : f.slopeAt(f.p) < 0.2 ? "Ground is level enough" : "Ground too steep to land", f.wet || f.slopeAt(f.p) >= 0.2 ? AMBER : "#78ffaa"]);
    lines.forEach(([t, c], i) => this.pill(t, mid, 40 + i * 32, c));
    this.plate(W - 232, 22, 206, f.target ? 48 : 28);
    this.text(dateText(f.t), W - 38, 36, 13, INK, "right", 500);
    this.text(f.target ? `Target ${BODY[f.target].name}` : "", W - 38, 56, 12.5, AMBER, "right", 500);
  }

  private text(s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign, weight = 400): void {
    const g = this.ctx;
    g.font = `${weight} ${size}px ${FONT}`;
    g.textAlign = align;
    g.lineWidth = 3;
    g.strokeStyle = "rgba(4,10,16,0.55)";
    g.lineJoin = "round";
    g.strokeText(s, x, y);
    g.fillStyle = color;
    g.fillText(s, x, y);
    g.lineWidth = 1.25;
  }

  private plate(x: number, y: number, w: number, h: number): void {
    const g = this.ctx;
    g.fillStyle = "rgba(8,16,26,0.55)";
    g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(127,214,255,0.7)";
    g.fillRect(x, y, 2, h);
  }

  private figure(name: string, [n, unit]: [string, string], x: number, y: number): void {
    const g = this.ctx;
    this.text(name, x, y - 17, 10, CYAN, "left", 600);
    this.text(n, x, y + 9, 25, INK, "left", 500);
    g.font = `500 25px ${FONT}`;
    const w = g.measureText(n).width;
    this.text(unit, x + w + 7, y + 13, 12.5, DIM, "left", 500);
  }

  private pill(s: string, x: number, y: number, color: string): void {
    const g = this.ctx;
    g.font = `600 14px ${FONT}`;
    const w = g.measureText(s).width + 34;
    g.fillStyle = "rgba(8,16,26,0.62)";
    g.fillRect(x - w / 2, y - 13, w, 26);
    g.fillStyle = color;
    g.fillRect(x - w / 2, y - 13, 2, 26);
    this.text(s, x, y + 0.5, 14, color, "center", 600);
  }

  private bracket(x: number, y: number, r: number): void {
    const g = this.ctx;
    const c = Math.min(12, r * 0.6);
    g.lineWidth = 1.75;
    g.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      g.moveTo(x + sx * r, y + sy * (r - c));
      g.lineTo(x + sx * r, y + sy * r);
      g.lineTo(x + sx * (r - c), y + sy * r);
    }
    g.stroke();
    g.lineWidth = 1.25;
  }

  /** The screen on the pilot's console: attitude, height, the system from above. */
  panel(p: Panel, f: Flight, dt: number): void {
    this.panelTime -= dt;
    if (this.panelTime > 0) return;
    this.panelTime = 0.2;
    const { ctx: g, w, h } = p;
    g.fillStyle = "#04101a";
    g.fillRect(0, 0, w, h);
    g.textBaseline = "middle";
    // the system from above
    const cx = 160, cy = h / 2;
    const at = (id: BodyId) => {
      const q = position(id, f.t, new THREE.Vector3());
      const r = Math.pow(Math.hypot(q.x, q.z) / (30 * AU), 0.42) * (h * 0.44);
      const a = Math.atan2(q.z, q.x);
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, r] as const;
    };
    g.lineWidth = 1.5;
    for (const b of BODIES) {
      if (b.parent !== "sol" || b.id === "pluto") continue;
      const [x, y, r] = at(b.id);
      g.strokeStyle = "rgba(95,190,230,0.32)";
      g.beginPath();
      g.arc(cx, cy, r, 0, 7);
      g.stroke();
      g.fillStyle = b.id === f.target ? AMBER : `#${b.color.toString(16).padStart(6, "0")}`;
      g.beginPath();
      g.arc(x, y, b.id === f.target ? 6 : 4, 0, 7);
      g.fill();
    }
    g.fillStyle = "#fff2c8";
    g.beginPath();
    g.arc(cx, cy, 5, 0, 7);
    g.fill();
    const col = (t: string, v: string, x: number, y: number, c = INK) => {
      g.textAlign = "left";
      g.fillStyle = CYAN;
      g.font = `600 17px ${FONT}`;
      g.fillText(t, x, y);
      g.fillStyle = c;
      g.font = `500 36px ${FONT}`;
      g.fillText(v, x, y + 32);
    };
    col("SPEED", fast(f.v.length()), 340, 44);
    col("HEIGHT", far(Math.max(0, f.alt)), 340, 134);
    col("TARGET", f.target ? BODY[f.target].name : "none", 640, 44, AMBER);
    col("DISTANCE", f.target ? far(f.distanceTo(f.target)) : "", 640, 134);
    g.fillStyle = "rgba(127,214,255,0.2)";
    g.fillRect(940, 40, 26, 180);
    g.fillStyle = f.throttle > 0.9 ? AMBER : CYAN;
    g.fillRect(940, 220 - 180 * f.throttle, 26, 180 * f.throttle);
    g.font = `600 17px ${FONT}`;
    g.fillStyle = CYAN;
    g.fillText("THRUST", 984, 50);
    g.fillStyle = f.gear > 0.99 ? "#78ffaa" : f.gear < 0.01 ? DIM : AMBER;
    g.fillText(f.gear > 0.99 ? "LEGS OUT" : f.gear < 0.01 ? "LEGS IN" : "LEGS MOVING", 984, 130);
    g.fillStyle = f.phase === "linear" ? AMBER : DIM;
    g.fillText(f.phase === "linear" ? "KALUP ACTIVE" : "KALUP READY", 984, 205);
    g.fillStyle = DIM;
    g.fillText(autoText(f) ?? dateText(f.t), 340, 232);
    p.texture.needsUpdate = true;
  }
}

/** The navigation screen: every body of the system to choose from, and where they stand today. */
export class NavMap {
  private readonly el: HTMLElement;
  private readonly rows = new Map<BodyId, HTMLElement>();
  private readonly chart: HTMLCanvasElement;
  private readonly note: HTMLElement;
  open = false;
  /** Set when the player picks a body with the mouse or Enter. */
  chosen: { id: BodyId; go: boolean } | null = null;
  private cursor = 0;
  private readonly order: BodyId[] = [];

  constructor(root: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "nav";
    this.el.innerHTML = `<div class="head"><h3>Solsystem</h3><span class="date"></span></div><div class="cols"><div class="list"></div><canvas></canvas></div><div class="foot"><div class="note"></div><div class="keys"><b>↑</b><b>↓</b> choose <span class="sep">|</span> <b>Enter</b> set target <span class="sep">|</span> <b>F</b> fly there <span class="sep">|</span> <b>Tab</b> close</div></div>`;
    root.appendChild(this.el);
    this.chart = this.el.querySelector("canvas")!;
    this.note = this.el.querySelector(".note")!;
    const list = this.el.querySelector(".list")!;
    for (const b of BODIES) {
      const row = document.createElement("div");
      const moon = b.parent !== null && b.parent !== "sol";
      row.className = `row${moon ? " moon" : ""}`;
      row.innerHTML = `<i style="background:#${b.color.toString(16).padStart(6, "0")}"></i><span>${b.name}</span><em></em>`;
      row.addEventListener("click", () => {
        this.cursor = this.order.indexOf(b.id);
        this.chosen = { id: b.id, go: false };
      });
      row.addEventListener("dblclick", () => (this.chosen = { id: b.id, go: true }));
      list.appendChild(row);
      this.rows.set(b.id, row);
      this.order.push(b.id);
    }
  }

  toggle(on: boolean, target: BodyId | null): void {
    this.open = on;
    this.el.classList.toggle("on", on);
    if (on) this.cursor = Math.max(0, this.order.indexOf(target ?? "luna"));
  }

  move(step: number): void {
    this.cursor = (this.cursor + step + this.order.length) % this.order.length;
    this.rows.get(this.order[this.cursor]!)!.scrollIntoView({ block: "nearest" });
  }
  pick(go: boolean): void {
    this.chosen = { id: this.order[this.cursor]!, go };
  }

  draw(f: Flight): void {
    if (!this.open) return;
    const here = f.systemPosition();
    const sel = this.order[this.cursor]!;
    for (const [id, row] of this.rows) {
      row.classList.toggle("sel", id === sel);
      row.classList.toggle("target", id === f.target);
      const d = position(id, f.t, _v).distanceTo(here) - BODY[id].radius;
      const t = far(Math.max(0, d));
      const em = row.lastElementChild!;
      if (em.textContent !== t) em.textContent = t;
    }
    this.el.querySelector(".date")!.textContent = dateText(f.t);
    const b = BODY[sel];
    const text = `${b.name} · ${b.note}${b.kind === "belt" ? "" : ` · Ø ${Math.round((b.radius * 2) / 1000).toLocaleString("en-US")} km`}${b.land ? "" : b.kind === "belt" ? "" : " · no landing"}`;
    if (this.note.textContent !== text) this.note.textContent = text;

    const cv = this.chart;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 18;
    // distances are squeezed, or the inner worlds would all lie in one dot
    const to = (p: THREE.Vector3): [number, number] => {
      const l = Math.hypot(p.x, p.z);
      const r = Math.pow(l / (46 * AU), 0.36) * R;
      return l < 1 ? [cx, cy] : [cx + (p.x / l) * r, cy + (p.z / l) * r];
    };
    g.textBaseline = "middle";
    const said: [number, number][] = [];
    const chosen = (q: (typeof BODIES)[number]) => (q.id === sel || BODY[sel].parent === q.id ? 0 : 1);
    for (const q of BODIES.slice().sort((a, b) => chosen(a) - chosen(b))) {
      if (q.parent !== "sol") continue;
      const year = 2 * Math.PI * Math.sqrt((q.elements![0] * AU) ** 3 / 1.327e20);
      const strong = q.id === sel || BODY[sel].parent === q.id;
      g.strokeStyle = strong ? "rgba(255,176,46,0.7)" : "rgba(127,214,255,0.24)";
      g.setLineDash(q.kind === "belt" ? [2, 5] : []);
      g.lineWidth = q.kind === "belt" ? 4 : 1;
      g.beginPath();
      for (let i = 0; i <= 120; i++) {
        const [x, y] = to(position(q.id, f.t + (year * i) / 120, _v));
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.setLineDash([]);
      const [x, y] = to(position(q.id, f.t, _v));
      g.fillStyle = `#${q.color.toString(16).padStart(6, "0")}`;
      g.beginPath();
      g.arc(x, y, q.kind === "gas" ? 6 : 4, 0, 7);
      g.fill();
      g.font = `${strong ? 600 : 400} 12px ${FONT}`;
      g.fillStyle = strong ? AMBER : DIM;
      // to the right of its dot, or to the left where another name stands
      const clear = (tx: number) => !said.some(([ox, oy]) => Math.abs(ox - tx) < 64 && Math.abs(oy - y) < 14);
      const right = clear(x + 40);
      g.textAlign = right ? "left" : "right";
      said.push([right ? x + 40 : x - 40, y]);
      g.fillText(q.name, right ? x + 10 : x - 10, y);
    }
    g.fillStyle = "#fff2c8";
    g.beginPath();
    g.arc(cx, cy, 7, 0, 7);
    g.fill();
    // the ship
    const [sx, sy] = to(here);
    g.strokeStyle = "#78ffaa";
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(sx, sy, 10, 0, 7);
    g.stroke();
    g.fillStyle = "#78ffaa";
    g.font = `600 11px ${FONT}`;
    g.textAlign = "right";
    g.fillText("SJ-7", sx - 14, sy);
  }
}

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Vector3();
