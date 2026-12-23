import * as THREE from "three";
import type { Gait } from "./player";

/** What the game needs from the player's figure, whoever draws it. */
export interface Figure {
  readonly object: THREE.Object3D;
  /** Shows the gait, with the feet keeping pace with `speed` (m/s). */
  setGait(gait: Gait, speed: number): void;
  update(dt: number): void;
  /** Holds a pose by the name of its clip ("sit"); null goes back to the gaits. */
  pose(clip: string | null): void;
  /** The Actors character behind the figure, when there is one (for tools and tests). */
  readonly character?: unknown;
}

/** Ground speed of each clip played at its natural rate, measured from the clips' root motion. */
const CLIP_SPEED = { walk: 1.45, jog: 3.6 };

const CLIPS: Record<Gait, string> = { idle: "idle", walk: "walk", run: "jog", float: "idle", fall: "jump" };

/** A stand-in drawn when the character pack cannot be loaded: the world is still walkable. */
export function placeholderFigure(): Figure {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: "#2b4b78", roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.0, 8, 16), mat);
  body.position.y = 0.78;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: "#c9a184", roughness: 0.8 }));
  head.position.y = 1.62;
  body.castShadow = head.castShadow = true;
  g.add(body, head);
  return { object: g, setGait() {}, update() {}, pose() {} };
}

export interface ActorOptions {
  pack: string;
  renderer: THREE.WebGLRenderer;
  onProgress?: (text: string) => void;
}

/** The player as an Actors character in Solar Fleet dress. */
export async function loadActor(o: ActorOptions): Promise<Figure> {
  const [{ Character }, { default: HumanWorker }] = await Promise.all([import("@actors/generator"), import("@actors/human/worker?worker")]);
  o.onProgress?.("Loading the character");
  const character = await Character.load({
    pack: o.pack,
    renderer: o.renderer,
    worker: new HumanWorker(),
    clipLibraries: false,
    levels: [0, 1],
    config: {
      body: { gender: 1, ageYears: 36, muscle: 0.62, weight: 0.45, height: 0.62 },
      hair: "hair-short04",
      hairColor: "#2a2019",
    },
  });
  o.onProgress?.("Fitting the uniform");
  await dress(character);
  await character.play("idle", 0);
  character.setLod(0);
  character.object.traverse((n) => {
    const m = n as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
    }
  });
  // have the clips in memory before the first step, so changing gait never waits on the network
  await Promise.all([...Object.values(CLIPS), "sit"].map((id) => character.loadClip(id).catch(() => undefined)));

  let current: Gait = "idle";
  let rate = 1;
  let posed: string | null = null;
  // The character keeps its own object's height (feet on its ground); the game moves this holder.
  const holder = new THREE.Group();
  holder.name = "player";
  holder.add(character.object);
  return {
    object: holder,
    character,
    pose(clip) {
      if (clip === posed) return;
      posed = clip;
      rate = 1;
      void character.play(clip ?? CLIPS[current], 0.25);
    },
    setGait(gait, speed) {
      if (posed) return;
      if (gait !== current) {
        const same = CLIPS[gait] === CLIPS[current];
        current = gait;
        if (!same) void character.play(CLIPS[gait], gait === "float" || gait === "fall" ? 0.35 : 0.22);
      }
      if (gait === "walk") rate = THREE.MathUtils.clamp(speed / CLIP_SPEED.walk, 0.55, 1.5);
      else if (gait === "run") rate = THREE.MathUtils.clamp(speed / CLIP_SPEED.jog, 0.7, 1.4);
      else if (gait === "float") rate = 0.55;
      else rate = 1;
    },
    update(dt) {
      character.update(dt * rate);
    },
  };
}

interface Dressable {
  catalog: { garments: { id: string }[]; outfits: { id: string }[] };
  set(patch: Record<string, unknown>): Promise<void>;
  wear(id: string): Promise<void>;
}

/**
 * Solar Fleet service dress in the fleet's pale green: a ribbed service
 * pullover, field trousers and boots. Built from whatever the pack offers, so an older pack
 * still gives a dressed character.
 */
async function dress(character: Dressable): Promise<void> {
  const have = new Set(character.catalog.garments.map((g) => g.id));
  const pick = (...ids: string[]) => ids.find((id) => have.has(id));
  const top = pick("fisherman-sweater", "longsleeve", "tshirt");
  const legs = pick("cargo-pants", "future-trousers", "jeans", "tights");
  const feet = pick("ankle-boots", "work-boots", "leather-boots", "sneakers");
  const outfit = ["briefs", top, legs, feet].filter((g): g is string => !!g && have.has(g));
  const colors: Record<string, string> = {};
  if (top) colors[top] = "#71846a";
  if (legs) colors[legs] = "#5c6e57";
  if (feet) colors[feet] = "#1b1d21";
  if (top && legs) await character.set({ outfit, garmentColors: colors });
  else if (character.catalog.outfits.some((p) => p.id === "casual")) await character.wear("casual");
}
