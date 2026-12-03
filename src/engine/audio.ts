import * as THREE from "three";

/**
 * The game's sound: a Web Audio graph with positional sources, ambience beds and one-shots.
 *
 * Everything goes through the `sound` singleton, so any part of the world can make noise
 * without plumbing:
 *
 *   const hum = sound.attach(car, "hover_car", { volume: 0.8, ref: 6 }); // follows the object
 *   hum.set({ rate: 0.9 + speed / 40 });
 *   sound.at(position, "reactor", { ref: 6 });   // a loop fixed in place
 *   sound.play("ship_takeoff", position);         // a one-shot
 *
 * Clips are `public/sounds/<name>.mp3`, loaded the first time something within earshot needs
 * them. Until the player clicks or presses a key the browser keeps audio off; sources made
 * before that simply start then. A name without a clip stays silent (and says so once).
 *
 * Sources far beyond earshot are stopped and restarted at a random point of their loop when
 * the listener comes near again, so a spaceport full of traffic costs nothing far away.
 *
 * Spaces: a source can belong to a space ("outside", "korvette:3", "giant:kalup", ...). The
 * game tells the engine which space the listener is in; a source in another space is muffled
 * (or silent) by `muffle`. Without a space a source is heard everywhere by distance alone.
 */

export interface SourceOptions {
  /** Linear gain, 1 = as mastered. */
  volume?: number;
  /** Playback rate (pitch and speed). */
  rate?: number;
  /** Distance in metres within which the source plays at full volume. */
  ref?: number;
  /** How fast it fades beyond `ref` (1 = inverse distance). */
  rolloff?: number;
  /** Beyond this distance the source is stopped. Default: where it has fallen to about -46 dB. */
  range?: number;
  /** Which space it sounds in; see the class comment. */
  space?: string;
  /** Loop (default for `attach` and `at`). */
  loop?: boolean;
  /** Bus: "sfx" (default) or "ambience". */
  bus?: "sfx" | "ambience";
  /** Shift the pitch with the source's motion toward or away from the listener. */
  doppler?: boolean;
  /** Seconds to fade in when it starts and out when it stops. */
  fade?: number;
  /** Where in the clip to start, seconds; default random for loops, 0 for one-shots. */
  offset?: number;
  /** Lowpass cutoff in Hz applied on top of muffling (for a distant or closed-in source). */
  lowpass?: number;
}

export interface Muffle {
  gain: number;
  /** Lowpass cutoff in Hz; 20000 for none. */
  cutoff: number;
}

/** A clip's playback settings that the game may change while it runs. */
export interface SourceHandle {
  set(o: { volume?: number; rate?: number; lowpass?: number }): void;
  /** Stops it (with its fade) and forgets it. */
  stop(): void;
  readonly alive: boolean;
}

const C = 343;

interface Loaded {
  buffer: AudioBuffer | null;
  promise: Promise<AudioBuffer | null>;
}

class Source implements SourceHandle {
  alive = true;
  /** World position (updated from `object` each frame when attached). */
  readonly position = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private hasLast = false;
  volume: number;
  rate: number;
  lowpass: number;
  node: AudioBufferSourceNode | null = null;
  gain: GainNode | null = null;
  filter: BiquadFilterNode | null = null;
  panner: PannerNode | null = null;
  private starting = false;
  private doppler = 1;
  /** Set when a one-shot has played out. */
  ended = false;

  constructor(
    readonly engine: SoundEngine,
    readonly name: string,
    readonly o: SourceOptions,
    readonly object: THREE.Object3D | null,
    readonly loop: boolean,
  ) {
    this.volume = o.volume ?? 1;
    this.rate = o.rate ?? 1;
    this.lowpass = o.lowpass ?? 20000;
  }

  get ref(): number {
    return this.o.ref ?? 4;
  }

  get rolloff(): number {
    return this.o.rolloff ?? 1;
  }

  get range(): number {
    // inverse distance: gain = ref / (ref + rolloff (d - ref)); about 1/200 at the default range
    return this.o.range ?? this.ref + (this.ref * 200 - this.ref) / this.rolloff;
  }

  set(o: { volume?: number; rate?: number; lowpass?: number }): void {
    if (o.volume !== undefined) this.volume = o.volume;
    if (o.rate !== undefined) this.rate = o.rate;
    if (o.lowpass !== undefined) this.lowpass = o.lowpass;
  }

  stop(): void {
    if (!this.alive) return;
    this.alive = false;
    this.halt(this.o.fade ?? 0.25);
  }

  /** Follows the object, measures its speed toward the listener. */
  track(dt: number, listener: THREE.Vector3): void {
    if (this.object) this.object.getWorldPosition(this.position);
    if (this.o.doppler && dt > 0) {
      let f = 1;
      if (this.hasLast) {
        const d1 = this.position.distanceTo(listener);
        const d0 = this.last.distanceTo(listener);
        const v = Math.max(-C * 0.5, Math.min(C * 0.5, (d1 - d0) / dt));
        f = C / (C + v);
      }
      this.doppler += (f - this.doppler) * Math.min(1, dt * 6);
      this.last.copy(this.position);
      this.hasLast = true;
    }
  }

  /** Builds or tears down the nodes as the listener comes and goes, and sets their values. */
  update(listener: THREE.Vector3, muffle: Muffle): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const d = this.position.distanceTo(listener);
    // what reaches the ear (as the panner will compute it): below about -50 dB it is not worth a voice
    const heard = (this.volume * muffle.gain * this.ref) / (this.ref + this.rolloff * Math.max(0, d - this.ref));
    const audible = this.alive && d < this.range && heard > (this.node ? 0.002 : 0.003);
    if (!audible) {
      if (this.node && this.loop) this.halt(0.4);
      if (!this.loop && !this.node && !this.starting) this.ended = true;
      return;
    }
    if (!this.node) {
      if (this.ended || this.starting) return;
      const clip = this.engine.clip(this.name);
      if (!clip.buffer) {
        if (!this.loop) {
          // a one-shot that is not loaded yet plays when it is, unless that takes too long
          this.starting = true;
          const born = ctx.currentTime;
          void clip.promise.then((b) => {
            this.starting = false;
            if (!b || ctx.currentTime - born > 0.4) this.ended = true;
          });
        }
        return;
      }
      this.begin(clip.buffer);
    }
    const t = ctx.currentTime;
    const tc = 0.06;
    this.gain!.gain.setTargetAtTime(this.volume * muffle.gain, t, tc);
    this.node!.playbackRate.setTargetAtTime(Math.max(0.05, this.rate * this.doppler), t, tc);
    this.filter!.frequency.setTargetAtTime(Math.min(this.lowpass, muffle.cutoff), t, tc);
    const p = this.panner!;
    if (p.positionX) {
      p.positionX.setTargetAtTime(this.position.x, t, 0.02);
      p.positionY.setTargetAtTime(this.position.y, t, 0.02);
      p.positionZ.setTargetAtTime(this.position.z, t, 0.02);
    } else p.setPosition(this.position.x, this.position.y, this.position.z);
  }

  private begin(buffer: AudioBuffer): void {
    const ctx = this.engine.ctx!;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.loop = this.loop;
    node.playbackRate.value = this.rate * this.doppler;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.5;
    filter.frequency.value = this.lowpass;
    const panner = ctx.createPanner();
    // HRTF where direction is clear to hear; far sources pan cheaply
    panner.panningModel = this.engine.hrtf && this.position.distanceTo(this.engine.ears) < 30 ? "HRTF" : "equalpower";
    panner.distanceModel = "inverse";
    panner.refDistance = this.ref;
    panner.rolloffFactor = this.rolloff;
    panner.maxDistance = 1e5;
    if (panner.positionX) {
      panner.positionX.value = this.position.x;
      panner.positionY.value = this.position.y;
      panner.positionZ.value = this.position.z;
    } else panner.setPosition(this.position.x, this.position.y, this.position.z);
    const gain = ctx.createGain();
    const fade = this.o.fade ?? (this.loop ? 0.6 : 0);
    gain.gain.value = 0;
    if (fade > 0) gain.gain.setTargetAtTime(this.volume, ctx.currentTime, fade / 3);
    else gain.gain.value = this.volume;
    node.connect(filter).connect(panner).connect(gain).connect(this.engine.bus(this.o.bus ?? "sfx"));
    const offset = this.o.offset ?? (this.loop ? Math.random() * buffer.duration : 0);
    node.start(ctx.currentTime, offset % buffer.duration);
    if (!this.loop) {
      node.onended = () => {
        if (this.node === node) {
          this.disconnect();
          this.ended = true;
        }
      };
    }
    this.node = node;
    this.gain = gain;
    this.filter = filter;
    this.panner = panner;
  }

  private halt(fade: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.node) return;
    const node = this.node;
    const gain = this.gain!;
    const nodes = [node, this.filter!, this.panner!, gain];
    this.node = null;
    this.gain = this.filter = this.panner = null;
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + fade);
    try {
      node.stop(t + fade + 0.02);
    } catch {
      // already stopped
    }
    node.onended = () => nodes.forEach((n) => n.disconnect());
  }

  private disconnect(): void {
    for (const n of [this.node, this.filter, this.panner, this.gain]) n?.disconnect();
    this.node = null;
    this.gain = this.filter = this.panner = null;
  }
}

/** A non-positional loop (wind over the apron, a deck's air) whose level the game sets. */
class Bed {
  level = 0;
  rate = 1;
  private node: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  cutoff = 20000;

  constructor(
    readonly engine: SoundEngine,
    readonly name: string,
    readonly volume: number,
  ) {}

  update(): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.level > 0.001 && !this.node) {
      const clip = this.engine.clip(this.name);
      if (!clip.buffer) return;
      const node = ctx.createBufferSource();
      node.buffer = clip.buffer;
      node.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 0.5;
      filter.frequency.value = this.cutoff;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      node.connect(filter).connect(gain).connect(this.engine.bus("ambience"));
      node.start(t, Math.random() * clip.buffer.duration);
      this.node = node;
      this.gain = gain;
      this.filter = filter;
    }
    if (!this.node) return;
    this.gain!.gain.setTargetAtTime(this.level * this.volume, t, 0.25);
    this.node.playbackRate.setTargetAtTime(this.rate, t, 0.15);
    this.filter!.frequency.setTargetAtTime(this.cutoff, t, 0.15);
    // long silent: let it go
    if (this.level <= 0.001 && this.gain!.gain.value < 1e-4) {
      this.node.stop();
      this.node.disconnect();
      this.gain!.disconnect();
      this.filter!.disconnect();
      this.node = null;
      this.gain = null;
      this.filter = null;
    }
  }
}

export class SoundEngine {
  ctx: AudioContext | null = null;
  /** HRTF panning sounds better on headphones but costs more; positional loops are few enough. */
  hrtf = true;
  /** Where clips live. */
  base = `${import.meta.env.BASE_URL}sounds/`;
  /** Which space the listener is in, and how a source in another space is heard. */
  listenerSpace = "outside";
  muffle: (source: string, listener: string) => Muffle = (s, l) => (s === l ? NONE : { gain: 0.2, cutoff: 700 });
  private readonly clips = new Map<string, Loaded>();
  private readonly sources: Source[] = [];
  private readonly beds = new Map<string, Bed>();
  private master: GainNode | null = null;
  private buses: Record<"sfx" | "ambience", GainNode> | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private readonly listener = new THREE.Vector3();
  /** One-shots played lately (for tests). */
  readonly played: string[] = [];
  private readonly fwd = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private warned = new Set<string>();
  private volumeLevel = 1;
  private mutedFlag = false;
  private readonly cache = new Map<string, Muffle>();

  constructor() {
    try {
      const v = localStorage.getItem("perry.volume");
      if (v !== null) this.volumeLevel = Math.max(0, Math.min(1, Number(v)));
      this.mutedFlag = localStorage.getItem("perry.muted") === "1";
    } catch {
      // storage blocked: defaults
    }
    if (typeof window === "undefined") return;
    const wake = () => this.start();
    window.addEventListener("pointerdown", wake, { capture: true });
    window.addEventListener("keydown", wake, { capture: true });
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  /** Makes (or wakes) the audio context; browsers allow it only after a click or key press. */
  start(): void {
    if (typeof AudioContext === "undefined") return;
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: "interactive" });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.mutedFlag ? 0 : this.volumeLevel;
      // a gentle limiter so a lift-off over a reactor never clips
      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 8;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.3;
      this.master.connect(this.compressor).connect(ctx.destination);
      this.buses = { sfx: ctx.createGain(), ambience: ctx.createGain() };
      this.buses.sfx.connect(this.master);
      this.buses.ambience.connect(this.master);
      for (const name of this.clips.keys()) this.clips.delete(name);
    }
    if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
  }

  get running(): boolean {
    return this.ctx?.state === "running";
  }

  bus(name: "sfx" | "ambience"): GainNode {
    return this.buses![name];
  }

  get volume(): number {
    return this.volumeLevel;
  }

  set volume(v: number) {
    this.volumeLevel = Math.max(0, Math.min(1, v));
    this.applyMaster();
    try {
      localStorage.setItem("perry.volume", String(this.volumeLevel));
    } catch {
      // ignore
    }
  }

  get muted(): boolean {
    return this.mutedFlag;
  }

  set muted(m: boolean) {
    this.mutedFlag = m;
    this.applyMaster();
    try {
      localStorage.setItem("perry.muted", m ? "1" : "0");
    } catch {
      // ignore
    }
  }

  private applyMaster(): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.mutedFlag ? 0 : this.volumeLevel, this.ctx.currentTime, 0.05);
  }

  /** The decoded clip, loading it on first use. */
  clip(name: string): Loaded {
    let c = this.clips.get(name);
    if (c) return c;
    const ctx = this.ctx;
    const entry: Loaded = { buffer: null, promise: Promise.resolve(null) };
    if (ctx) {
      entry.promise = fetch(`${this.base}${name}.mp3`)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        })
        .then((a) => ctx.decodeAudioData(a))
        .then((b) => (entry.buffer = trimSilence(ctx, b)))
        .catch((err: unknown) => {
          if (!this.warned.has(name)) console.warn(`sound "${name}" is not available`, err);
          this.warned.add(name);
          return null;
        });
    }
    c = entry;
    this.clips.set(name, c);
    return c;
  }

  /** Loads clips ahead of need (e.g. footsteps, which must answer at once). */
  preload(...names: string[]): void {
    if (!this.ctx) return;
    for (const n of names) this.clip(n);
  }

  /** A looping sound that follows an object (a car, a robot, a landing ship). */
  attach(object: THREE.Object3D, name: string, o: SourceOptions = {}): SourceHandle {
    const s = new Source(this, name, o, object, o.loop ?? true);
    object.getWorldPosition(s.position);
    this.sources.push(s);
    return s;
  }

  /** A sound at a fixed point; loops unless `loop: false`. */
  at(position: THREE.Vector3, name: string, o: SourceOptions = {}): SourceHandle {
    const s = new Source(this, name, o, null, o.loop ?? true);
    s.position.copy(position);
    this.sources.push(s);
    return s;
  }

  /**
   * A one-shot. With a position it is placed in the world; without one it plays at the
   * listener (UI, the player's own footsteps).
   */
  play(name: string, position?: THREE.Vector3 | null, o: SourceOptions = {}): void {
    if (!this.ctx || !this.running) return;
    this.played.push(name);
    if (this.played.length > 32) this.played.shift();
    const s = new Source(this, name, { ref: 3, fade: 0, ...o }, null, false);
    // without a place: just in front of the ears
    if (position) s.position.copy(position);
    else s.position.copy(this.listener).addScaledVector(this.fwd, 1);
    this.sources.push(s);
    s.update(this.listener, this.muffleFor(s));
  }

  /** Where the listener is. */
  get ears(): THREE.Vector3 {
    return this.listener;
  }

  /** A non-positional ambience loop; set its `level` (0..1) every frame. */
  bed(name: string, volume = 1): Bed {
    let b = this.beds.get(name);
    if (!b) {
      b = new Bed(this, name, volume);
      this.beds.set(name, b);
    }
    return b;
  }

  private muffleFor(s: Source): Muffle {
    const space = s.o.space;
    if (!space) return NONE;
    const key = `${space}|${this.listenerSpace}`;
    let m = this.cache.get(key);
    if (!m) {
      m = this.muffle(space, this.listenerSpace);
      this.cache.set(key, m);
    }
    return m;
  }

  /** Once a frame: the listener's pose (the camera), and every source's state. */
  update(dt: number, ears: THREE.Object3D, space?: string): void {
    if (space !== undefined && space !== this.listenerSpace) this.listenerSpace = space;
    ears.getWorldPosition(this.listener);
    const ctx = this.ctx;
    for (const s of this.sources) s.track(dt, this.listener);
    if (!ctx || ctx.state !== "running") return;
    const l = ctx.listener;
    this.fwd.set(0, 0, -1).applyQuaternion(ears.getWorldQuaternion(_q));
    this.up.set(0, 1, 0).applyQuaternion(_q);
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(this.listener.x, t, 0.02);
      l.positionY.setTargetAtTime(this.listener.y, t, 0.02);
      l.positionZ.setTargetAtTime(this.listener.z, t, 0.02);
      l.forwardX.setTargetAtTime(this.fwd.x, t, 0.02);
      l.forwardY.setTargetAtTime(this.fwd.y, t, 0.02);
      l.forwardZ.setTargetAtTime(this.fwd.z, t, 0.02);
      l.upX.setTargetAtTime(this.up.x, t, 0.02);
      l.upY.setTargetAtTime(this.up.y, t, 0.02);
      l.upZ.setTargetAtTime(this.up.z, t, 0.02);
    } else {
      l.setPosition(this.listener.x, this.listener.y, this.listener.z);
      l.setOrientation(this.fwd.x, this.fwd.y, this.fwd.z, this.up.x, this.up.y, this.up.z);
    }
    let w = 0;
    for (const s of this.sources) {
      s.update(this.listener, this.muffleFor(s));
      if (s.alive && !s.ended) this.sources[w++] = s;
    }
    this.sources.length = w;
    for (const b of this.beds.values()) b.update();
  }

  /** For tests and the console: what is playing. */
  stats(): { sources: number; playing: number; beds: string[]; state: string } {
    return {
      sources: this.sources.length,
      playing: this.sources.filter((s) => s.node).length,
      beds: [...this.beds.values()].filter((b) => b.level > 0.001).map((b) => `${b.name}:${b.level.toFixed(2)}`),
      state: this.ctx?.state ?? "off",
    };
  }
}

const NONE: Muffle = { gain: 1, cutoff: 20000 };
const _q = new THREE.Quaternion();

/**
 * MP3 frames pad a clip with digital silence at both ends; looped, that is a click or a gap.
 * Cut it off (anything below -80 dB at the very ends).
 */
function trimSilence(ctx: BaseAudioContext, b: AudioBuffer): AudioBuffer {
  const n = b.length;
  const th = 1e-4;
  let start = 0;
  let end = n;
  const chans = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  const loud = (i: number) => chans.some((c) => Math.abs(c[i]!) > th);
  while (start < n && !loud(start)) start++;
  while (end > start && !loud(end - 1)) end--;
  if (start === 0 && end === n) return b;
  if (end - start < 64) return b;
  const out = ctx.createBuffer(b.numberOfChannels, end - start, b.sampleRate);
  for (let i = 0; i < b.numberOfChannels; i++) out.copyToChannel(chans[i]!.subarray(start, end), i);
  return out;
}

/** The one sound engine of the game. */
export const sound = new SoundEngine();
