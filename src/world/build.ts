import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Builder } from "../engine/builder";
import { CollisionWorld } from "../engine/collision";
import type { ShaftSpec } from "../engine/shaft";
import { ScreenAtlas, SignAtlas, type Kit } from "./kit";
import { buildExterior } from "./korvette/exterior";
import { buildInterior, type Interior, type LightSpot } from "./korvette/interior";
import { CY, RAMP, SHAFT, hullUnderside } from "./korvette/layout";
import { createMaterials, type Materials } from "./materials";
import { buildSpaceport } from "./spaceport";
import type { Belt } from "../engine/belt";
import { type Giant, buildGiant } from "./giant";
import { MAIN_SHAFT } from "./giant/layout";
import { PlayerJet } from "../space/jet";
import { Traffic, buildTrafficStatics } from "./traffic";

export interface World {
  scene: THREE.Group;
  /** The ship, apart from the port: hidden while the panorama's view is taken. */
  korvette: THREE.Group;
  collision: CollisionWorld;
  shafts: ShaftSpec[];
  lights: LightSpot[];
  interior: Interior;
  materials: Materials;
  /** The big ship's interior (cells built as the player comes near). */
  giant: Giant;
  /** Moving walkways (the list changes as the big ship's cells come and go). */
  belts: Belt[];
  /** Everything that moves on the port and in its sky. */
  traffic: Traffic;
  /** The Space-Jet the player flies. */
  jet: PlayerJet;
}

export function buildWorld(): World {
  const M = createMaterials();
  const kit: Kit = { signs: new SignAtlas(), screens: new ScreenAtlas() };
  const scene = new THREE.Group();
  scene.name = "world";
  const collisions: THREE.BufferGeometry[] = [];

  const port = new Builder();
  const belts = buildSpaceport({ b: port, M, kit });
  buildTrafficStatics({ b: port, M, kit });
  const portBuilt = port.build("spaceport");
  scene.add(portBuilt.group);
  if (portBuilt.collision) collisions.push(portBuilt.collision);

  const ext = new Builder();
  const { clip } = buildExterior({ b: ext, M, kit });
  const extBuilt = ext.build("korvetteExterior");
  if (extBuilt.collision) collisions.push(extBuilt.collision);

  // deck 1's lining has the ground lock cut out of it, like the hull
  const lining1 = M.wall.clone();
  lining1.name = "wallLock";
  lining1.clippingPlanes = clip;
  lining1.clipIntersection = true;
  const int = new Builder();
  int.castShadow = false;
  const interior = buildInterior({ b: int, M, kit }, lining1);
  const intBuilt = int.build("korvetteInterior");
  if (intBuilt.collision) collisions.push(intBuilt.collision);

  const korvette = new THREE.Group();
  korvette.name = "korvette";
  korvette.add(extBuilt.group, intBuilt.group);
  scene.add(korvette);

  // lamps outside: under the hull at the ramp, and at the shaft's mouth
  const lights = interior.lights.slice();
  for (const s of [-1, 1]) {
    lights.push({ deck: 0, position: new THREE.Vector3(s * 4.2, hullUnderside(Math.hypot(4.2, 15.5)) - 1.9, 15.5), color: 0xffe2b8, intensity: 16, distance: 16 });
  }
  lights.push({ deck: 0, position: new THREE.Vector3(0, 3.0, RAMP.z0 + 3.5), color: 0xffe2b8, intensity: 14, distance: 9 });
  lights.push({ deck: 0, position: new THREE.Vector3(0, 1.4, 0), color: 0x62e8ff, intensity: 9, distance: 9 });
  lights.push({ deck: 1, position: new THREE.Vector3(0, 3.0, RAMP.z0 + 3.5), color: 0xffe2b8, intensity: 14, distance: 9 });
  void CY;

  const merged = mergeGeometries(collisions, false)!;
  const collision = new CollisionWorld(merged);
  const giant = buildGiant(M, kit, collision, lights, belts);
  const traffic = new Traffic({ b: new Builder(), M, kit });
  const jet = new PlayerJet(M, kit);
  lights.push(...jet.lights);
  return { jet, scene, korvette, collision, shafts: [SHAFT, MAIN_SHAFT, jet.shaft], lights, interior, materials: M, giant, belts, traffic };
}
