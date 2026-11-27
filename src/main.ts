import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { type Figure, loadActor, placeholderFigure } from "./engine/actor";
import { FollowCamera } from "./engine/camera";
import { Input } from "./engine/input";
import { LightRig, Sun } from "./engine/lighting";
import { PlayerBody } from "./engine/player";
import { radialSpot } from "./engine/textures";
import { Hud, type Place } from "./ui/hud";
import { buildWorld } from "./world/build";
import { holoShip, panoramaScreen, shaftField, transmitterMaterial } from "./world/effects";
import { CY, DECKS, R, deckAt, insideHull } from "./world/korvette/layout";
import { SUN_DIRECTION, createSky, skyEnvironment } from "./world/sky";
import { START } from "./world/spaceport";

const params = new URLSearchParams(location.search);
const quality = params.get("quality") ?? "high";
const low = quality === "low";

const canvas = document.getElementById("view") as HTMLCanvasElement;
const hud = new Hud(document.getElementById("hud")!);
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function packUrl(): Promise<string> {
  const given = params.get("pack") ?? (import.meta.env.VITE_ACTORS_PACK as string | undefined);
  if (given) return given;
  // the packs downloaded with `npm run packs`, else the copy hosted with the Actors demo
  const local = `${import.meta.env.BASE_URL}packs/human/manifest.json`;
  try {
    const res = await fetch(local, { method: "HEAD" });
    if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) return local;
  } catch {
    // fall through
  }
  return "https://arndrosemeier.github.io/Actors/packs/human/manifest.json";
}

async function start(): Promise<void> {
  hud.progress(0.05, "Starting the renderer");
  await nextFrame();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: params.has("shots"), reversedDepthBuffer: params.get("depth") !== "standard" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? 1 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xbcd2e4, 0.00042);
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, 9000);
  const sky = createSky();
  sky.scale.setScalar(8000);
  scene.add(sky);

  hud.progress(0.12, "Lighting the sky over Terrania");
  await nextFrame();
  const skyEnv = skyEnvironment(renderer);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = skyEnv;
  scene.environmentIntensity = 0.9;

  hud.progress(0.25, "Building the spaceport and the Korvette");
  await nextFrame();
  const world = buildWorld();
  scene.add(world.scene);

  const sun = new Sun(SUN_DIRECTION, low ? 2048 : 4096);
  scene.add(sun.light, sun.light.target);
  const rig = new LightRig(world.lights, low ? 6 : 10);
  scene.add(rig.group);

  // moving parts of the set
  const field = shaftField();
  scene.add(field.mesh);
  const transmitter = transmitterMaterial();
  world.interior.transmitterField.material = transmitter.material;
  world.interior.transmitterField.renderOrder = 9;
  const holo = holoShip();
  world.interior.holo.add(holo.object);

  hud.progress(0.45, "Switching on the panorama screen");
  await nextFrame();
  {
    // the Zentrale's screen shows what stands around the ship
    const target = new THREE.WebGLCubeRenderTarget(low ? 512 : 1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cube = new THREE.CubeCamera(1, 9000, target);
    cube.position.set(0, CY + 2, 0);
    world.korvette.visible = false;
    field.mesh.visible = false;
    sun.update(new THREE.Vector3(0, 0, 60), new THREE.Vector3(0, CY, 0), R + 8);
    cube.update(renderer, scene);
    world.korvette.visible = true;
    field.mesh.visible = true;
    world.korvette.add(panoramaScreen(world.interior.panorama, target.texture));
  }

  const input = new Input(canvas);
  const body = new PlayerBody(world.collision, world.shafts);
  body.teleport(START.x, START.y + 0.05, START.z, START.yaw);
  const follow = new FollowCamera(camera, world.collision);
  follow.yaw = START.yaw;

  // a soft shadow under the player where the sun does not reach
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 1.3),
    new THREE.MeshBasicMaterial({ map: radialSpot("rgba(0,0,0,0.55)", "rgba(0,0,0,0)"), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.renderOrder = 6;
  scene.add(blob);

  hud.progress(0.6, "Loading the character");
  await nextFrame();
  let figure: Figure;
  if (params.has("noactor")) figure = placeholderFigure();
  else {
    try {
      figure = await loadActor({ pack: await packUrl(), renderer, onProgress: (t) => hud.progress(0.75, t) });
    } catch (err) {
      console.error("The character pack could not be loaded; using a stand-in.", err);
      figure = placeholderFigure();
    }
  }
  scene.add(figure.object);

  // post-processing: bloom for lamps and screens, then tone mapping
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  // Reversed, floating-point depth: the view runs from a console 20 cm away to towers 2.5 km off,
  // and an ordinary 24-bit depth buffer makes distant facades and ground markings flicker.
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: low ? 0 : 4, stencilBuffer: false, depthTexture: new THREE.DepthTexture(size.x, size.y, params.get("depth") === "standard" ? THREE.UnsignedIntType : THREE.FloatType) });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 1.2);
  if (!low) composer.addPass(bloom);
  composer.addPass(new OutputPass());
  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    composer.setSize(s.x / renderer.getPixelRatio(), s.y / renderer.getPixelRatio());
  });

  hud.progress(0.9, "Compiling shaders");
  await nextFrame();
  follow.update(0.016, input, body.position);
  sun.update(body.position, new THREE.Vector3(0, CY, 0), R + 8);
  rig.update(1, body.position, 0);
  await renderer.compileAsync(scene, camera);
  composer.render();

  const shipCentre = new THREE.Vector3(0, CY, 0);
  const glowBase = world.interior.glow.map((m) => (m.material as THREE.MeshStandardMaterial).emissiveIntensity);
  let time = 0;
  let inside = false;
  let envBlend = 0;
  const english = (name: string) => DECKS.find((d) => d.name === name)?.en ?? "Landing field";

  const place = (): Place => {
    const p = body.position;
    if (insideHull(p.x, p.y + 1, p.z) && p.y > 3) {
      const d = deckAt(p.y) ?? DECKS.reduce((a, b) => (Math.abs(b.y - p.y) < Math.abs(a.y - p.y) ? b : a));
      return { place: "Korvette K-21 · Solare Flotte", name: `Deck ${d.n} · ${d.name}`, sub: d.en };
    }
    const r = Math.hypot(p.x, p.z);
    if (r < 20 && p.y > 0.4) return { place: "Korvette K-21 · Solare Flotte", name: "Bodenschleuse", sub: "Ground lock · boarding ramp" };
    if (r < 46) return { place: "Terrania Raumhafen", name: "Landefeld K-21", sub: "Landing field · under the Korvette" };
    return { place: "Terrania Raumhafen", name: "Vorfeld", sub: "Apron · gate to landing field K-21" };
  };

  const step = (dt: number) => {
    time += dt;
    body.update(dt, input, follow.yaw);
    figure.object.position.copy(body.position);
    figure.object.rotation.y = body.yaw;
    if (body.ride) figure.object.position.y += Math.sin(time * 1.7) * 0.03 - 0.02;
    figure.setGait(body.gait, body.speed);
    figure.update(dt);
    follow.update(dt, input, body.position);

    const p = body.position;
    inside = insideHull(camera.position.x, camera.position.y, camera.position.z);
    const deck = insideHull(p.x, p.y + 1, p.z) && p.y > 3 ? (deckAt(p.y)?.n ?? DECKS.reduce((a, b) => (Math.abs(b.y - p.y) < Math.abs(a.y - p.y) ? b : a)).n) : 0;
    rig.update(dt, p, deck);
    sun.update(p, shipCentre, R + 8);

    // indoors the sky no longer lights surfaces; a neutral room does
    const want = inside ? 1 : 0;
    if (envBlend !== want) {
      const before = envBlend;
      envBlend += Math.sign(want - envBlend) * Math.min(Math.abs(want - envBlend), dt / 0.35);
      if ((before < 0.5 && envBlend >= 0.5) || (before >= 0.5 && envBlend < 0.5)) scene.environment = envBlend >= 0.5 ? roomEnv : skyEnv;
      const dip = Math.abs(envBlend - 0.5) * 2;
      scene.environmentIntensity = (envBlend >= 0.5 ? 0.2 : 0.9) * (0.25 + 0.75 * dip);
    }

    // blob shadow: found by a ray down, shown where the sun's own shadow is not
    const ground = world.collision.groundBelow(new THREE.Vector3(p.x, p.y + 0.6, p.z), 4);
    blob.visible = ground !== null;
    if (ground !== null) {
      blob.position.set(p.x, ground + 0.02, p.z);
      const lift = Math.max(0, p.y - ground);
      (blob.material as THREE.MeshBasicMaterial).opacity = (insideHull(p.x, p.y + 1, p.z) || Math.hypot(p.x, p.z) < 30 ? 0.85 : 0.0) * Math.max(0, 1 - lift / 3);
    }

    field.update(dt, body.ride ? body.velocity.y * 0.9 + 0.25 : 0.25, p.y, body.ride && !body.ride.arrived(p.y) ? 1 : 0);
    transmitter.update(dt);
    holo.update(dt);
    world.interior.glow.forEach((m, i) => {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = glowBase[i]! * (0.82 + 0.18 * Math.sin(time * (1.3 + (i % 5) * 0.37) + i));
    });

    hud.setPlace(place());
    if (body.ride) {
      const here = body.ride.nearest(p.y);
      hud.setShaft(body.ride.stops, here, body.ride.target, (s) => english(s.name));
      hud.setHint(body.ride.arrived(p.y) ? "<b>Space</b> up <span class='sep'>|</span> <b>C</b> down <span class='sep'>|</span> walk out with <b>W A S D</b>" : `Antigrav field · to ${body.ride.stops[body.ride.target]!.name}`);
    } else {
      hud.setShaft(null, 0, 0, () => "");
      hud.setHint(input.locked ? "<b>W</b><b>A</b><b>S</b><b>D</b> walk <span class='sep'>|</span> <b>Shift</b> run <span class='sep'>|</span> <b>Esc</b> free the mouse" : "Click to look around <span class='sep'>|</span> <b>W</b><b>A</b><b>S</b><b>D</b> walk <span class='sep'>|</span> <b>Shift</b> run");
    }
    input.endFrame();
  };

  const timer = new THREE.Timer();
  timer.connect(document);
  let running = true;
  const frame = () => {
    if (!running) return;
    timer.update();
    step(Math.min(0.05, timer.getDelta()));
    composer.render();
  };

  // for tests and screenshots: drive the game from the console
  const api = {
    THREE,
    body,
    figure,
    follow,
    camera,
    input,
    scene,
    renderer,
    world,
    teleport(x: number, y: number, z: number, yaw = 0, camYaw = yaw, pitch = 0.12, distance = 4.2) {
      body.teleport(x, y, z, yaw);
      follow.yaw = camYaw;
      follow.pitch = pitch;
      follow.distance = distance;
      follow.snap();
    },
    /** Advances the game by `seconds` in fixed steps, without waiting for real time. */
    advance(seconds: number, dt = 1 / 60) {
      for (let t = 0; t < seconds; t += dt) step(dt);
      composer.render();
    },
    pause(on: boolean) {
      running = !on;
    },
    state() {
      return { x: body.position.x, y: body.position.y, z: body.position.z, gait: body.gait, onGround: body.onGround, ride: body.ride ? body.ride.target : null, place: place() };
    },
  };
  (window as unknown as { perry: typeof api }).perry = api;

  renderer.setAnimationLoop(frame);
  if (params.has("skip")) hud.dismiss();
  else {
    await hud.ready();
    void input.lock();
  }
}

start().catch((err) => {
  console.error(err);
  hud.fail(`Could not start: ${err instanceof Error ? err.message : String(err)}`);
});
