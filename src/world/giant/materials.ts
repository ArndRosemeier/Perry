import * as THREE from "three";
import { panels } from "../../engine/textures";
import type { GiantMaterials } from "./parts";

function std(name: string, p: THREE.MeshStandardMaterialParameters, uvScale: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(p);
  m.name = name;
  m.userData.uvScale = uvScale;
  return m;
}

let made: GiantMaterials | null = null;

/** The big ship's own surfaces (made once, shared by all its cells). */
export function giantMaterials(): GiantMaterials {
  if (made) return made;
  const lining = panels({ cols: 2, rows: 1, base: "#a3abb3", vary: 0.035, seamWidth: 3, seam: "rgba(28,34,42,0.5)", rivets: true, grain: 6, wear: 0.05, roughBase: 0.5, seed: 301 });
  const deck = panels({ cols: 2, rows: 2, base: "#5d636a", vary: 0.06, seamWidth: 4, seam: "rgba(12,14,17,0.72)", rivets: true, grain: 12, wear: 0.15, roughBase: 0.5, seed: 302 });
  const bulk = panels({ cols: 2, rows: 3, base: "#56697c", vary: 0.04, seamWidth: 3, seam: "rgba(14,20,28,0.55)", grain: 7, wear: 0.06, roughBase: 0.45, seed: 303 });
  const mach = panels({ cols: 2, rows: 2, base: "#c9ccc8", vary: 0.03, seamWidth: 3, seam: "rgba(40,44,48,0.55)", rivets: true, grain: 5, wear: 0.05, roughBase: 0.35, seed: 304 });
  const boat = panels({ cols: 6, rows: 4, base: "#b4bac2", vary: 0.09, seamWidth: 3, seam: "rgba(16,20,26,0.65)", rivets: true, grain: 7, wear: 0.1, roughBase: 0.42, seed: 305 });
  made = {
    lining: std("giantLining", { ...lining, bumpScale: 1.4, roughness: 1, metalness: 0.3 }, 9),
    bigDeck: std("giantDeck", { ...deck, bumpScale: 1.4, roughness: 1, metalness: 0.3 }, 6),
    girder: std("giantGirder", { color: "#59616b", roughness: 0.45, metalness: 0.75 }, 3),
    bulkhead: std("giantBulkhead", { ...bulk, bumpScale: 1.2, roughness: 1, metalness: 0.3 }, 4),
    machine: std("giantMachine", { ...mach, bumpScale: 1.0, roughness: 1, metalness: 0.45, envMapIntensity: 1.2 }, 3),
    machineDark: std("giantMachineDark", { color: "#2d333a", roughness: 0.4, metalness: 0.7 }, 2),
    energy: std("giantEnergy", { color: "#000000", emissive: "#59d8ff", emissiveIntensity: 2.6, roughness: 0.5 }, 1),
    boatHull: std("boatHull", { ...boat, bumpScale: 1.5, roughness: 1, metalness: 0.5 }, 7),
  };
  made.energy.userData.castShadow = false;
  return made;
}
