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
import { ResolutionGovernor, SurfacePass } from "./engine/surfacepass";
import { Hud, type Place } from "./ui/hud";
import { buildWorld } from "./world/build";
import { holoShip, panoramaScreen, shaftField, transmitterMaterial } from "./world/effects";
import { CY, DECKS, R, deckAt, insideHull } from "./world/korvette/layout";
import { SUN_DIRECTION, createSky, skyEnvironment } from "./world/sky";
import { START, beltAnimation } from "./world/spaceport";
import { OUTSIDE } from "./engine/cells";
import { GCY, GIANT, MAIN_SHAFT, STOPS, insideGiant, toWorld, YAW } from "./world/giant/layout";
import { fieldState } from "./world/giant/shaft";
import { panoramaView } from "./world/giant/core";
import { sound } from "./engine/audio";
import { createSoundscape } from "./world/sounds";
import { type BodyId, position } from "./space/bodies";
import { Voyage } from "./space/voyage";
import { RobotCrew } from "./world/traffic/robots";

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
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.12, renderer.capabilities.reversedDepthBuffer ? 1e13 : 60_000);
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
  scene.add(world.traffic.object);
  const cells = world.giant.cells;
  scene.add(cells.root);
  if (params.has("nocull")) cells.culling = false;
  // fill light for the big ship's halls (always in the scene, so no shader ever changes)
  const hemi = new THREE.HemisphereLight(0xe4ecf4, 0x4a4f57, 0);
  scene.add(hemi);

  const sun = new Sun(SUN_DIRECTION, low ? 2048 : 4096, renderer.capabilities.reversedDepthBuffer);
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
    const target = new THREE.WebGLCubeRenderTarget(low ? 512 : 2048, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cube = new THREE.CubeCamera(1, 9000, target);
    cube.position.set(0, CY + 2, 0);
    world.korvette.visible = false;
    field.mesh.visible = false;
    sun.update(new THREE.Vector3(0, 0, 60), new THREE.Vector3(0, CY, 0), R + 8);
    cube.update(renderer, scene);
    world.korvette.visible = true;
    field.mesh.visible = true;
    world.korvette.add(panoramaScreen(world.interior.panorama, target.texture));
    // and the big ship's from its centre: near enough to the hull to skip the ship itself
    const big = new THREE.WebGLCubeRenderTarget(low ? 512 : 1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const bigCam = new THREE.CubeCamera(GIANT.radius + 34, 9000, big);
    bigCam.position.copy(toWorld(0, GCY, 0));
    cells.root.visible = false;
    bigCam.update(renderer, scene);
    cells.root.visible = true;
    panoramaView.value = big.texture;
  }

  // the player's Space-Jet and the solar system it flies in
  const voyage = new Voyage({ renderer, camera, scene, jet: world.jet, collision: world.collision, sun, sky, skyEnv, hud: document.getElementById("hud")!, reversed: renderer.capabilities.reversedDepthBuffer });

  const soundscape = createSoundscape(world, () => crew?.robots ?? []);
  const input = new Input(canvas);
  const body = new PlayerBody(world.collision, world.shafts);
  body.belts = world.belts;
  body.teleport(START.x, START.y + 0.05, START.z, START.yaw);
  {
    // ?at=<stop> starts inside the big ship, at one of its shaft's stops
    const at = STOPS.find((s) => s.id === params.get("at"));
    if (at) {
      const p = toWorld(0, at.y, 9);
      body.teleport(p.x, p.y + 0.05, p.z, YAW);
    }
  }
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

  hud.progress(0.55, "Charting the solar system");
  await nextFrame();
  await voyage.system.load(import.meta.env.BASE_URL).catch((err) => console.error("The solar system's charts could not be loaded.", err));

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
  // the port's robot crew: Actors characters as robots, loaded while the game already runs
  let crew: RobotCrew | null = null;
  if (figure.character && !params.has("norobots")) {
    crew = new RobotCrew({ share: figure.character, renderer, camera, scene, traffic: world.traffic, collision: world.collision });
    scene.add(crew.object);
  }

  // post-processing: bloom for lamps and screens, then tone mapping
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  // Reversed, floating-point depth: the view runs from a console 20 cm away to towers 2.5 km off,
  // and an ordinary 24-bit depth buffer makes distant facades and ground markings flicker.
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: low ? 0 : 4, stencilBuffer: false, depthTexture: new THREE.DepthTexture(size.x, size.y, params.get("depth") === "standard" ? THREE.UnsignedIntType : THREE.FloatType) });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  // contact shadows, polished floors, and a guard against broken pixels
  const surface = new SurfacePass(camera, !low);
  composer.addPass(surface);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 1.2);
  // a sun glint on metal is hundreds of times brighter than white: without a limit it blooms over half the picture
  const highPass = (bloom as unknown as { materialHighPassFilter: THREE.ShaderMaterial }).materialHighPassFilter;
  highPass.fragmentShader = highPass.fragmentShader.replace("vec4 texel = texture2D( tDiffuse, vUv );", "vec4 texel = min(texture2D( tDiffuse, vUv ), vec4(5.0));");
  if (!low) composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const resize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  };
  resize();
  window.addEventListener("resize", resize);
  const governor = new ResolutionGovernor(renderer.getPixelRatio(), Math.min(0.75, renderer.getPixelRatio()), (ratio) => {
    renderer.setPixelRatio(ratio);
    resize();
  });

  hud.progress(0.9, "Compiling shaders");
  await nextFrame();
  follow.update(0.016, input, body.position);
  sun.update(body.position, new THREE.Vector3(0, CY, 0), R + 8);
  rig.update(1, body.position, 0);
  voyage.system.object.visible = true;
  await renderer.compileAsync(scene, camera);
  voyage.system.object.visible = false;
  composer.render();

  const shipCentre = new THREE.Vector3(0, CY, 0);
  const glowBase = world.interior.glow.map((m) => (m.material as THREE.MeshStandardMaterial).emissiveIntensity);
  let time = 0;
  let inside = false;
  let envBlend = 0;
  const aboardJet: Record<string, string> = { Boden: "Ground", Hauptdeck: "Main deck", Kuppel: "Control dome" };
  const english = (name: string) => aboardJet[name] ?? DECKS.find((d) => d.name === name)?.en ?? STOPS.find((s) => s.name === name)?.en ?? "Landing field";
  const fogOut = { color: new THREE.Color(0xbcd2e4), density: 0.00042 };
  const fogIn = { color: new THREE.Color(0x232a33), density: 0.0016 };
  const fog = scene.fog as THREE.FogExp2;
  let giantBlend = 0;
  renderer.info.autoReset = false;
  let outsideVisible = true;
  let notice = "";
  let noticeTime = 0;

  const place = (): Place => {
    const p = body.position;
    const jet = voyage.placeName(p);
    if (jet) return jet;
    if (cells.playerCell !== OUTSIDE) {
      const area = world.giant.areaOf(cells.playerCell);
      const st = STOPS.find((s) => s.id === area);
      const ship = "TERRANIA · Schlachtschiff der STARDUST-Klasse";
      if (area === "shaft") return { place: ship, name: "Hauptschacht", sub: "Main antigrav shaft · 800 m" };
      if (area === "engines") return { place: ship, name: "Deck 21 · Triebwerksring", sub: body.onBelt ? "Rollkorridor · 18 impulse engines" : "18 impulse engines · 108 fusion reactors" };
      if (st) return { place: ship, name: `Deck ${st.deck} · ${st.name}`, sub: st.en };
    }
    if (Math.hypot(p.x - GIANT.x, p.z - GIANT.z) < 420) return { place: "Terrania Raumhafen", name: "Landefeld TERRANIA", sub: "Landing field · under the 800 m Schlachtschiff" };
    if (body.onBelt) return { place: "Terrania Raumhafen", name: "Gleitband", sub: "Moving walkway to the TERRANIA" };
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
    const seated = voyage.piloting;
    voyage.fly(dt, input, body);
    if (!seated && !voyage.piloting) body.update(dt, input, follow.yaw);
    if (voyage.portVisible) {
      world.traffic.update(dt, body.position);
      crew?.update(dt, camera.position);
    }
    if (crew) crew.object.visible = voyage.portVisible;
    if (voyage.piloting) {
      voyage.seat(figure, body);
      figure.update(dt);
      voyage.camera(dt);
    } else {
      if (seated) {
        follow.yaw = body.yaw;
        follow.snap();
      }
      figure.object.visible = true;
      figure.pose(null);
      figure.object.position.copy(body.position);
      figure.object.rotation.set(0, body.yaw, 0);
      if (body.ride) figure.object.position.y += Math.sin(time * 1.7) * 0.03 - 0.02;
      figure.setGait(body.gait, body.speed);
      figure.update(dt);
      follow.update(dt, input, body.position);
    }

    const p = body.position;
    // the big ship: what can be seen from here, what must be built, what can go
    const ride = body.ride && body.ride.spec === MAIN_SHAFT ? STOPS[body.ride.target]!.id : null;
    outsideVisible = cells.update(camera, p, dt, ride ? [`${ride}:lobby`, ride] : []);
    world.scene.visible = outsideVisible && voyage.portVisible;
    world.traffic.object.visible = outsideVisible && voyage.portVisible;
    sky.visible = outsideVisible;
    renderer.shadowMap.autoUpdate = outsideVisible;
    sun.light.intensity = outsideVisible ? 3.4 : 0;
    const inGiant = cells.cameraCell !== OUTSIDE || insideGiant(camera.position);
    const g = inGiant && cells.cameraCell !== "lock" ? 1 : 0;
    giantBlend += Math.sign(g - giantBlend) * Math.min(Math.abs(g - giantBlend), dt / 0.6);
    fog.color.copy(fogOut.color).lerp(fogIn.color, giantBlend);
    fog.density = fogOut.density + (fogIn.density - fogOut.density) * giantBlend;
    hemi.intensity = (cells.cameraCell !== OUTSIDE ? 0.55 : 0) + 0.65 * giantBlend;
    fieldState.riderY = p.y;
    fieldState.flow = body.ride && body.ride.spec === MAIN_SHAFT ? body.velocity.y * 0.9 + 0.25 : 0.25;
    fieldState.active = body.ride && body.ride.spec === MAIN_SHAFT && !body.ride.arrived(p.y) ? 1 : 0;
    for (const f of beltAnimation) f(dt);

    const aboard = voyage.deckOf(p);
    inside = insideHull(camera.position.x, camera.position.y, camera.position.z) || inGiant || aboard === "main" || aboard === "shaft";
    const deck = aboard ? "jet" : cells.playerCell !== OUTSIDE ? world.giant.areaOf(cells.playerCell) : insideHull(p.x, p.y + 1, p.z) && p.y > 3 ? (deckAt(p.y)?.n ?? DECKS.reduce((a, b) => (Math.abs(b.y - p.y) < Math.abs(a.y - p.y) ? b : a)).n) : 0;
    rig.update(dt, p, deck);
    if (voyage.away) sun.update(world.jet.object.position, world.jet.object.position, 20);
    else sun.update(p, shipCentre, R + 8);

    surface.ambient.set(0.18, 0.23, 0.29).multiplyScalar(inside ? 0.12 : 1);
    // indoors the sky no longer lights surfaces; a neutral room does
    const want = inside ? 1 : 0;
    if (envBlend !== want) {
      const before = envBlend;
      envBlend += Math.sign(want - envBlend) * Math.min(Math.abs(want - envBlend), dt / 0.35);
      if ((before < 0.5 && envBlend >= 0.5) || (before >= 0.5 && envBlend < 0.5)) scene.environment = envBlend >= 0.5 ? roomEnv : skyEnv;
      const dip = Math.abs(envBlend - 0.5) * 2;
      scene.environmentIntensity = (envBlend >= 0.5 ? 0.2 : 0.9) * (0.25 + 0.75 * dip);
    }

    voyage.light(dt, { indoors: inside, fog, body });
    // the jet's cockpit and other worlds have no polished ground
    surface.floor = voyage.open > 0.3 ? 0 : 1;

    // blob shadow: found by a ray down, shown where the sun's own shadow is not
    const ground = world.collision.groundBelow(new THREE.Vector3(p.x, p.y + 0.6, p.z), 4);
    blob.visible = ground !== null && !voyage.piloting;
    if (ground !== null) {
      blob.position.set(p.x, ground + 0.02, p.z);
      const lift = Math.max(0, p.y - ground);
      (blob.material as THREE.MeshBasicMaterial).opacity = (insideHull(p.x, p.y + 1, p.z) || Math.hypot(p.x, p.z) < 30 || !outsideVisible || cells.playerCell !== OUTSIDE || aboard ? 0.85 : 0.0) * Math.max(0, 1 - lift / 3);
    }

    field.update(dt, body.ride ? body.velocity.y * 0.9 + 0.25 : 0.25, p.y, body.ride && !body.ride.arrived(p.y) ? 1 : 0);
    transmitter.update(dt);
    holo.update(dt);
    world.interior.glow.forEach((m, i) => {
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = glowBase[i]! * (0.82 + 0.18 * Math.sin(time * (1.3 + (i % 5) * 0.37) + i));
    });

    soundscape.update(dt, camera, body, aboard ? `jet:${aboard}` : voyage.away ? "world" : voyage.open > 0.5 ? "sky" : null);
    if (input.hit("KeyM")) {
      sound.muted = !sound.muted;
      notice = sound.muted ? "Sound off <span class='sep'>|</span> <b>M</b> to switch it on" : "Sound on";
      noticeTime = 1.8;
    }
    noticeTime -= dt;

    hud.setPlace(place());
    if (body.ride) {
      const here = body.ride.nearest(p.y);
      hud.setShaft(body.ride.stops, here, body.ride.target, (s) => english(s.name));
      hud.setHint(body.ride.arrived(p.y) ? "<b>Space</b> up <span class='sep'>|</span> <b>C</b> down <span class='sep'>|</span> walk out with <b>W A S D</b>" : `Antigrav field · to ${body.ride.stops[body.ride.target]!.name}`);
    } else if (body.onBelt) {
      hud.setShaft(null, 0, 0, () => "");
      hud.setHint("Gleitband · stand still and it carries you · <b>W A S D</b> to walk along");
    } else {
      hud.setShaft(null, 0, 0, () => "");
      hud.setHint(input.locked ? "<b>W</b><b>A</b><b>S</b><b>D</b> walk <span class='sep'>|</span> <b>Shift</b> run <span class='sep'>|</span> <b>Esc</b> free the mouse" : "Click to look around <span class='sep'>|</span> <b>W</b><b>A</b><b>S</b><b>D</b> walk <span class='sep'>|</span> <b>Shift</b> run");
    }
    const flightHint = voyage.hint(p);
    if (flightHint !== null && !body.ride) hud.setHint(flightHint);
    if (noticeTime > 0) hud.setHint(notice);
    voyage.overlay(dt);
    input.endFrame();
  };

  const timer = new THREE.Timer();
  timer.connect(document);
  let running = true;
  let frames = 0;
  const frame = () => {
    if (!running) return;
    timer.update();
    const dt = timer.getDelta();
    if (!params.has("shots")) governor.frame(dt);
    step(Math.min(0.05, dt));
    renderer.info.reset();
    composer.render();
    frames++;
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
    voyage,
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
      renderer.info.reset();
      composer.render();
    },
    /** Where a body is, seen from the sun, at the flight's time. */
    sysPos(id: BodyId) {
      return position(id, voyage.flight.t);
    },
    /** One step of the game without drawing it. */
    stepOnly(dt: number) {
      step(dt);
    },
    /** Renders one frame from a free camera (for overview shots); the game does not move. */
    view(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 58) {
      camera.position.set(x, y, z);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.lookAt(tx, ty, tz);
      sun.update(new THREE.Vector3(tx, 0, tz), shipCentre, R + 8);
      renderer.info.reset();
      composer.render();
      camera.fov = 58;
      camera.updateProjectionMatrix();
    },
    pause(on: boolean) {
      running = !on;
    },
    cells,
    sound,
    get crew() {
      return crew;
    },
    /** Draw calls and triangles of the last frame, and what the cells are doing. */
    stats() {
      const r = renderer.info.render;
      return { calls: r.calls, triangles: r.triangles, geometries: renderer.info.memory.geometries, cells: { ...cells.stats }, cameraCell: cells.cameraCell, playerCell: cells.playerCell, visible: [...cells.visible], frames };
    },
    /** Like teleport, but in the big ship's frame (its axis, its ramp toward +Z). */
    local(x: number, y: number, z: number, yaw = 0, camYaw = yaw, pitch = 0.12, distance = 4.2) {
      const p = toWorld(x, y, z);
      api.teleport(p.x, p.y, p.z, yaw + YAW, camYaw + YAW, pitch, distance);
    },
    /** Walks straight to a stop of the big ship's main shaft. */
    goto(id: string, dz = 9, yaw = YAW) {
      const st = STOPS.find((s) => s.id === id);
      if (!st) return;
      const p = toWorld(0, st.y, dz);
      body.teleport(p.x, p.y + 0.05, p.z, yaw);
      follow.yaw = yaw;
      follow.snap();
    },
    state() {
      return { x: body.position.x, y: body.position.y, z: body.position.z, gait: body.gait, onGround: body.onGround, ride: body.ride ? body.ride.target : null, place: place() };
    },
  };
  (window as unknown as { perry: typeof api }).perry = api;

  renderer.setAnimationLoop(frame);
  crew?.load().catch((err) => console.error("The robots could not be loaded.", err));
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
