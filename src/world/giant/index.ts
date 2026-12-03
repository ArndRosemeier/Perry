import type { Belt } from "../../engine/belt";
import { CellSystem, type CellContent, type CellSpec, OUTSIDE } from "../../engine/cells";
import type { CollisionWorld } from "../../engine/collision";
import type { LightSpotLike } from "../../engine/lighting";
import { type Kit, SignAtlas } from "../kit";
import type { Materials } from "../materials";
import { boatsSpecs } from "./boats";
import { kalupSpecs, zentraleSpecs } from "./core";
import { crewSpecs, fighterSpecs, gunSpecs } from "./upper";
import { jetsSpecs } from "./jets";
import { FRAME, STOPS } from "./layout";
import { lockSpec } from "./lock";
import { giantMaterials } from "./materials";
import { newCtx } from "./parts";
import { shaftSpec } from "./shaft";

export interface Giant {
  cells: CellSystem;
  /** The area (light-pool group) of a cell id. */
  areaOf(cell: string): string;
}

/**
 * The big ship's interior as cells: built lazily, shown through portals. Collision, lamps and
 * moving walkways of a cell join the game when it is built and leave when it is unloaded.
 */
export function buildGiant(M: Materials, kit: Kit, collision: CollisionWorld, lights: LightSpotLike[], belts: Belt[]): Giant {
  const G = giantMaterials();
  const giantKit: Kit = { signs: new SignAtlas(32), screens: kit.screens };
  const make = (area: string, seed: number) => newCtx(M, G, giantKit, area, seed);
  const specs: CellSpec[] = [shaftSpec(make), lockSpec(make), ...jetsSpecs(make), ...boatsSpecs(make), ...kalupSpecs(make), ...zentraleSpecs(make), ...fighterSpecs(make), ...crewSpecs(make), ...gunSpecs(make)];
  // portals that point at cells not built yet in this version are dropped
  const ids = new Set(specs.map((s) => s.id));
  for (const s of specs) s.portals = s.portals.filter((p) => p.to === OUTSIDE || ids.has(p.to));
  const beltsOf = new Map<string, Belt[]>();
  const cells = new CellSystem(FRAME, specs, {
    added(id: string, content: CellContent) {
      if (content.collision) collision.add(id, content.collision);
      lights.push(...content.lights);
      const bs = (content.group.userData.belts as Belt[] | undefined) ?? [];
      beltsOf.set(id, bs);
      belts.push(...bs);
    },
    removed(id: string, content: CellContent) {
      collision.remove(id);
      for (const l of content.lights) {
        const i = lights.indexOf(l);
        if (i >= 0) lights.splice(i, 1);
      }
      for (const bt of beltsOf.get(id) ?? []) {
        const i = belts.indexOf(bt);
        if (i >= 0) belts.splice(i, 1);
      }
      beltsOf.delete(id);
    },
  });
  void STOPS;
  return { cells, areaOf: (id) => id.split(":")[0]! };
}
