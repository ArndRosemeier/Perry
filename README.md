# Perry

A walk-in piece of the Perry Rhodan universe for the browser: the spaceport of Terrania, a
60 m Korvette of the Solar Fleet that you can board and explore deck by deck, and beside it the
800 m battleship TERRANIA of the STARDUST class, whose main decks you reach by its express shaft.
On the field stands the Space-Jet SJ-7: walk in, take the pilot's seat and fly her to any world of
the solar system of the year 2405.

Personal fan project. Perry Rhodan and everything belonging to it are the property of their
rights holders; nothing from the novels, the cutaway drawings or any other publication is
copied into this repository.

Play it: <https://arndrosemeier.github.io/Perry/> (built and published from `main` by `.github/workflows/pages.yml`).

## Run it

```sh
npm install
npm run packs   # copies the character data of Actors into public/packs (not in git)
npm run dev
```

Without `npm run packs` the app loads the character data from the Actors project page; if that
fails too, a simple stand-in figure is used.

| Script | Does |
| --- | --- |
| `npm run dev` | dev server |
| `npm run build` | type check and production build into `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm test` | unit tests (shaft logic, ship layout) |
| `npm run shots` | screenshots of every area into `shots/` (dev server must run; needs Playwright) |

## Controls

| Keys | Does |
| --- | --- |
| `W` `A` `S` `D` | walk |
| `Shift` | run |
| `Space` | jump (in an antigrav shaft: up) |
| mouse | look (click to capture the mouse, `Esc` frees it); wheel changes the distance |
| `M` | sound on and off |
| `E` | in an antigrav shaft: up (as `Space`) |
| `C` / `Q` | in an antigrav shaft: down |
| `0` to `6` | in an antigrav shaft: straight to that level |

The antigrav shaft is "intelligent": step in, say which way, and the field carries you to the
next deck and holds you level with its floor, so you walk straight out. Asking again on the way
adds a deck. The shaft opens at the lower pole, so the field also lifts you from the apron.

In the Space-Jet:

| Keys | Does |
| --- | --- |
| `E` | take the pilot's seat; stand up again (when landed) |
| `Space` / `C` | lift off, climb / sink |
| `W` / `S` | thrust / brake |
| mouse, arrows, `A` `D` | steer |
| `Q` / `E` | roll |
| `Tab` or `N` | navigation map of the solar system; click a world to make it the target |
| `F` | autopilot to the target, with linear flight for far ones |
| `L` | land by autopilot |
| `X` | stop |
| `G` | free fall: engines off, only gravity acts |
| `V` | cockpit or outside view |
| `H` | names of the worlds on or off |
| `,` / `.` | time slower / faster |
| right mouse button | look around |

## What is there

- **Terrania spaceport**: apron with markings, the terminal, the city's towers, a kilometre-size
  sphere ship as backdrop, parked 30 m Space-Jets, vehicles and freight.
- **Korvette K-21**: hull with ring bulge, twelve landing struts, pole gun, ground lock and ramp.
- **Six decks** on one pole-to-pole shaft:

  | Deck | Name | Rooms |
  | --- | --- | --- |
  | 6 | Polkuppel | mount of the pole gun, converters, observatory |
  | 5 | Mannschaft | fire control, mess, transmitter hall, ten cabins |
  | 4 | Zentrale | control room around the shaft with panorama screen, radio room, sick bay, main lock, laboratory, ship's positronic |
  | 3 | Maschinenraum | reactor hall, three Kalup converters, life support |
  | 2 | Hangar | a 14 m Space-Jet, rescue boats, a Shift, store rooms |
  | 1 | Verladeraum | loading room at the head of the ramp |

- **TERRANIA, an 800 m Schlachtschiff of the STARDUST class**: a Gleitband (two moving
  walkways) runs from the Korvette to its ground lock. Inside, an express antigrav shaft runs
  800 m from the lower to the upper pole and stops at:

  | Deck | Name | What is there |
  | --- | --- | --- |
  | 42 | Polgeschütz | the Transformkanone under the pole's dome, its fire control |
  | 40 | Mannschaftsdeck | mess, ring corridor with cabins (four open), sick bay |
  | 39 | Jägerhangar | 80 fighters and 110 three-man destroyers, launch catapults and hatches |
  | 21 | Hauptzentrale | the main control room in the armoured core: panorama screen, podium, two rings of stations; a 270 m Rollkorridor out to the ring bulge with the 18 impulse engines and 108 fusion reactors |
  | 18 | Kalup-Konverter | twelve converter columns of the linear drive, catwalks, drive control |
  | 14 | Kaulquappen-Hangar | six bays, each with a 60 m Kaulquappe, service tower and launch lock |
  | 4 | Space-Jet-Hangar | 14 of the 28 Space-Jets (30 m) on their pads |
  | 1 | Bodenschleuse | ground lock and cargo hall with Shifts and service cars |

  `?at=<stop>` starts at a stop (`lock`, `jets`, `boats`, `kalup`, `zentrale`, `fighters`,
  `crew`, `gun`).

- **Traffic** (`src/world/traffic/`): the port works around the player, no people yet.
  - Service cars, a cargo train and two fuel bowsers drive two-lane service roads (on the yellow
    taxi lines, keeping right) between stands, on duty rosters out of the depot hall (Fahrzeughof,
    east of the field). They slow for bends, keep their distance and stop for whatever is in their
    lane, the player included, and they push the player aside rather than drive through them.
  - Robot ground crew (Actors characters made robots, loaded after the game starts): two unload
    the cargo train at the Korvette's ramp, one carries the boxes up the ramp into the loading
    room, one per Space-Jet pad comes down the ramp and inspects the legs, two check the parked jets.
  - Two Space-Jet pads east and west of the field: a jet comes in from far off, hovers, sets
    down, opens its ramp, is fuelled by a bowser, then lifts off, draws its legs in and leaves.
  - Antigrav cargo platforms ferry containers from the depot up the TERRANIA's ramp into its lock.
  - A 200 m heavy cruiser and a 100 m light cruiser lift off from far fields, cross low over the
    port with their engines glowing and land on the other side; Gleiter fly the city's air lanes.
  - Everything runs on the game clock and is instanced (one draw call per material and kind).
    `?norobots` leaves the robots out. `node scripts/traffic-shots.mjs` shoots the traffic at
    given moments (`perry.view(...)` gives a free camera).

- **The Space-Jet SJ-7** (`src/space/jet.ts`): 30 m, on its own pad beside the Korvette. An
  antigrav beam lifts you through the lower hatch to the main deck (bunks, mess, Kalup converter)
  and on into the cockpit under the dome.
- **The solar system in 2405** (`src/space/`), at true size and distance:
  - Sol, all planets with their real orbits, turning and tilt, the larger moons, the asteroid
    belt and Saturn's rings, plus what the series adds or changes: Zeut as the lost fifth planet,
    now the belt, and a habitable, jungle-covered Venus. Every world can be flown to; the solid
    ones have terrain in detail down to boulders, and you can land, get out and walk in the local
    gravity. The gas giants have cloud decks and no ground.
  - Impulse engines for flight by hand and up to near light speed, linear flight through the
    half-space beyond about two million kilometres, gravity of the nearest world, air drag and
    heat. Planets move on their orbits while you fly; `,` and `.` change the rate of time.
  - Terra is the exception to the real clock: it is kept turned so that Terrania always has
    morning light, because the spaceport is lit for that hour.

## Sources for the ship

The deck stack and room list follow the published cutaway drawings (Risszeichnungen) of the
60 m ships. They are copyrighted, so they are linked, not included:

- Cutaway index of the series: <https://www.rz-journal.de/>
- Perrypedia on the Korvette: <https://www.perrypedia.de/wiki/Korvette>
- Perrypedia on the Space-Jet: <https://www.perrypedia.de/wiki/Space-Jet>
- The big ship follows the cutaway of a STARDUST-class battleship by Rudolf Zengerle (issue 266):
  <https://www.rz-journal.de/downl/0266.html>, and Perrypedia:
  <https://www.perrypedia.de/wiki/STARDUST-Klasse>. From them: 42 main decks, deck 1 at the lower
  pole, the Hauptzentrale in the armoured core, the Kalup converters, 18 engines in the ring
  bulge with 108 fusion reactors, the Kaulquappen, Space-Jets, fighters and destroyers, the pole
  gun on deck 42. Only some decks are walkable; the shaft passes the others behind shut doors.

Two things differ from a strict reading on purpose. The hangar holds the small 14 m Space-Jet
that the Korvette cutaway shows, because a 30 m one does not fit beside the central shaft; the
30 m jets stand outside on the apron. And the decks are roomier than a real 60 m hull would
allow in places, so that a third-person camera has space.

The lore of the solar system (Zeut, the Venus jungle, linear flight) is written from general
knowledge of the series, not checked against Perrypedia line by line. Speeds and times of
flight are chosen so that a trip takes minutes.

## How it is built

TypeScript, Vite and three.js; no model files. Everything is generated in code at start-up:

- `src/engine/`: geometry builder that merges static parts per material, capsule collision on a
  BVH, player, follow camera, shaft logic, the pool of lamps, procedural textures.
- `src/world/`: materials, sky, spaceport, vehicles, effects, and the Korvette
  (`korvette/layout.ts` holds every measure of the ship).
- `src/ui/`: the HUD.
- `src/space/`: the Space-Jet and the solar system. `bodies.ts` has the facts of every world,
  `system.ts` places and draws them, `terrain.ts` (in a worker) and `surface.ts` make the ground,
  `flight.ts` is the flight model, `voyage.ts` joins jet, flight, cameras and collision,
  `flighthud.ts` draws the displays. Positions are doubles around a floating origin; the port's
  own axes hold within 45 km of Terrania, beyond that the scene is the ship's. Bodies are painted
  back to front by `renderOrder`; never set it on a `Group`, which would sort the group as a whole.

Conventions: meters, +Y up, the ship's axis is the world's Y axis, the ramp points to +Z.

The big ship (`src/world/giant/`) has far more geometry than can be drawn at once, so it is
built and drawn in **cells** (`src/engine/cells.ts`): each hall, lobby and corridor is a cell,
and cells see each other only through **portals** (doorways, the shaft's doors, the lock's
mouth). Every frame the camera's cell is found, portals are walked and clipped to the screen,
and only cells seen through them are drawn; the outside world is dropped altogether when no
portal shows it, and the sun's shadow map stops updating. Cells are built lazily when the
player comes near (or rides the shaft toward them), one per frame, and unloaded with their
collision and lamps when long out of reach. Repeated things (jets, boats, fighters, consoles,
reactors) are GPU instances with per-instance frustum culling and a far level of detail
(`src/engine/instances.ts`), and big halls are split into chunks so the renderer culls by
sector. `?nocull` switches portal culling off for comparison; `node scripts/giant-shots.mjs`
takes screenshots inside the ship and logs draw calls and triangles.

`node scripts/zfight.mjs` looks for z-fighting in the whole scene (every cell built, instanced
copies expanded): faces of different materials that lie in one plane and overlap. Run it after
adding geometry; faces facing into a ceiling slab or resting on a floor are hidden and can be
ignored. Keep a deliberate offset (a few millimetres) between a decal, trim or screen and the
face it sits on.

For debugging, `window.perry` offers `teleport`, `local` (a point in the big ship), `goto`, `advance`, `pause`, `state` and `stats`; URL switches:
`?skip` (no start screen), `?quality=low`, `?noactor`, `?pack=<manifest url>`.

## Credits

- The player character comes from [Actors](https://github.com/ArndRosemeier/Actors)
  (`@actors/generator`): MakeHuman/MPFB CC0 base mesh and Quaternius CC0 animations. Its
  `NOTICE-ASSETS.md` lists every asset; the uniform here uses only garments without a credit
  requirement.
- Maps of Terra and Luna: NASA imagery, as distributed with
  [three-globe](https://github.com/vasturiano/three-globe) (MIT). Star catalogue:
  [d3-celestial](https://github.com/ofrohn/d3-celestial) (BSD-3-Clause).
- [three.js](https://threejs.org/) and [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), MIT.

## Sound

`src/engine/audio.ts` is the sound engine (Web Audio): positional loops and one-shots, ambience
beds, muffling between spaces, and a limiter on the master bus. Anything in the world can use the
`sound` singleton:

```ts
import { sound } from "../engine/audio";
const hum = sound.attach(object3D, "jet_hover", { ref: 10, doppler: true }); // follows the object
hum.set({ volume: 0.6, rate: 1.1 });  // e.g. with speed or thrust
hum.stop();
sound.at(position, "reactor", { ref: 5, space: "korvette:3" }); // a loop in place
sound.play("jet_land", position, { ref: 12 });                   // a one-shot
```

`ref` is the distance (m) within which a source plays at full level; sources beyond earshot stop
by themselves and restart when the listener comes back. `space` is where the source is
(`outside`, `korvette:<deck>`, `giant:<area>`): from another space it comes through muffled, or
not at all (`muffle` in `src/world/sounds.ts`). `src/world/sounds.ts` also holds the beds of each
place, the ships' machines, the shafts and the footsteps; `src/world/traffic/sounds.ts` gives the
port's vehicles, Space-Jets, big ships, Gleiter and robots their sounds.

The clips in `public/sounds/` were generated with ByteDance Seed Audio through OpenRouter; the
prompts and how each clip is cut (loop crossfades, levels, single footfalls sliced from takes)
are in `scripts/sounds/clips.json`, the cutting in `scripts/sounds/build.py`.
`node scripts/sound-check.mjs` lists what plays in each place; `node scripts/sound-tour.mjs`
records a tour to a .webm file.

| Clip | Use |
| --- | --- |
| `spaceport`, `interior`, `hall`, `console`, `whoosh` | beds: apron, ship air, big halls, control rooms, shaft ride |
| `reactor`, `kalup`, `air`, `transmitter`, `gun`, `engines`, `field`, `belt`, `ship_hover` | machine loops |
| `service_car`, `tug`, `bowser`, `truck`, `hover_car`, `platform_hover`, `jet_hover`, `big_roar`, `gleiter` | vehicle loops |
| `ship_takeoff`, `ship_landing`, `jet_liftoff`, `jet_land`, `flyby`, `ramp_hydraulics`, `robot`, `servo`, `clunk`, `chime`, `land`, `step_metal_1..4`, `step_concrete_1..4` | one-shots |
