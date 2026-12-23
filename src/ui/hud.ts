import type { ShaftStop } from "../engine/shaft";

export interface Place {
  place: string;
  name: string;
  sub: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent.appendChild(e);
  return e;
}

/** Everything drawn over the view: the loading cover, where you are, hints and the shaft's deck list. */
export class Hud {
  private readonly cover: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly status: HTMLElement;
  private readonly go: HTMLButtonElement;
  private readonly keys: HTMLElement;
  private readonly loc: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly shaft: HTMLElement;
  private stopEls: HTMLElement[] = [];
  private lastPlace = "";
  private lastHint = "";
  private lastShaft = "";

  constructor(root: HTMLElement) {
    this.loc = el("div", "loc", root);
    this.loc.style.opacity = "0";
    this.hint = el("div", "hint", root);
    this.hint.style.opacity = "0";
    this.shaft = el("div", "shaft", root);
    this.cover = el("div", "cover", root);
    el("div", "mark", this.cover);
    el("h1", "", this.cover, "PERRY");
    el("h2", "", this.cover, "Terrania Raumhafen · Landefeld K-21");
    this.bar = el("i", "", el("div", "bar", this.cover));
    this.status = el("div", "status", this.cover, "Starting");
    this.go = el("button", "go", this.cover, "Enter");
    this.keys = el(
      "div",
      "keys",
      this.cover,
      "<b>W</b><b>A</b><b>S</b><b>D</b> walk &nbsp;·&nbsp; <b>Shift</b> run &nbsp;·&nbsp; <b>Space</b> jump &nbsp;·&nbsp; <b>Mouse</b> look &nbsp;·&nbsp; <b>Wheel</b> camera distance &nbsp;·&nbsp; <b>M</b> sound on/off<br/>In an antigrav shaft: <b>Space</b> up &nbsp;·&nbsp; <b>C</b> down &nbsp;·&nbsp; <b>1</b>–<b>6</b> straight to a deck<br/>In the Space-Jet SJ-7 (stand under its hull, <b>Space</b> up to the dome, <b>E</b> at the front seat): <b>F</b> autopilot &nbsp;·&nbsp; <b>Tab</b> star map &nbsp;·&nbsp; <b>W</b><b>S</b> thrust &nbsp;·&nbsp; <b>L</b> land &nbsp;·&nbsp; <b>V</b> view",
    );
  }

  progress(fraction: number, text: string): void {
    this.bar.style.width = `${Math.round(fraction * 100)}%`;
    this.status.textContent = text;
  }

  fail(message: string): void {
    this.status.classList.add("err");
    this.status.textContent = message;
  }

  /** Shows the Enter button; resolves when the player presses it. */
  ready(): Promise<void> {
    this.progress(1, "Ready");
    this.go.classList.add("ready");
    this.keys.classList.add("ready");
    return new Promise((resolve) => {
      const start = () => {
        this.cover.classList.add("gone");
        this.loc.style.opacity = "1";
        this.hint.style.opacity = "1";
        resolve();
      };
      this.go.addEventListener("click", start, { once: true });
    });
  }

  /** Skips the cover (tests, deep links). */
  dismiss(): void {
    this.cover.classList.add("gone");
    this.loc.style.opacity = "1";
    this.hint.style.opacity = "1";
  }

  setPlace(p: Place): void {
    const key = `${p.place}|${p.name}|${p.sub}`;
    if (key === this.lastPlace) return;
    this.lastPlace = key;
    this.loc.innerHTML = `<div class="place">${p.place}</div><div class="name">${p.name}</div><div class="sub">${p.sub}</div>`;
  }

  setHint(html: string): void {
    if (html === this.lastHint) return;
    this.lastHint = html;
    this.hint.innerHTML = html;
    this.hint.style.visibility = html ? "visible" : "hidden";
  }

  /** The deck list of the shaft the player is in; null hides it. */
  setShaft(stops: ShaftStop[] | null, here: number, target: number, english: (s: ShaftStop) => string): void {
    if (!stops) {
      if (this.lastShaft !== "") {
        this.shaft.classList.remove("on");
        this.lastShaft = "";
      }
      return;
    }
    if (this.stopEls.length !== stops.length) {
      this.shaft.innerHTML = "<h3>Antigravschacht</h3>";
      this.stopEls = [];
      for (let i = stops.length - 1; i >= 0; i--) {
        const s = stops[i]!;
        const row = el("div", "stop", this.shaft, `<span class="n">${s.label}</span><span>${s.name}</span><span class="en">${english(s)}</span>`);
        this.stopEls[i] = row;
      }
      el("div", "keys", this.shaft, "<b>Space</b> up &nbsp; <b>C</b> down<br/><b>0</b>–<b>6</b> straight to a level<br/><b>W A S D</b> step out");
    }
    const key = `${here}|${target}`;
    if (key === this.lastShaft) return;
    this.lastShaft = key;
    this.shaft.classList.add("on");
    this.stopEls.forEach((row, i) => {
      row.classList.toggle("here", i === here);
      row.classList.toggle("target", i === target && target !== here);
    });
  }
}
