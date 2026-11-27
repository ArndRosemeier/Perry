# Perry

A walk-in piece of the Perry Rhodan universe for the browser: the spaceport of Terrania, and a
60 m Korvette of the Solar Fleet that you can board and explore deck by deck.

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
| mouse | look (click to capture the mouse, `Esc` frees it); wheel changes the distance |
| `Space` / `E` | in an antigrav shaft: up |
| `C` / `Q` | in an antigrav shaft: down |
| `0` to `6` | in an antigrav shaft: straight to that level |

The antigrav shaft is "intelligent": step in, say which way, and the field carries you to the
next deck and holds you level with its floor, so you walk straight out. Asking again on the way
adds a deck. The shaft opens at the lower pole, so the field also lifts you from the apron.

## What is there

- **Terrania spaceport**: apron with markings, the terminal, the city's towers, a kilometre-size
  sphere ship as backdrop, three parked 30 m Space-Jets, vehicles and freight.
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

The player is the only thing that moves, for now.

## Sources for the ship

The deck stack and room list follow the published cutaway drawings (Risszeichnungen) of the
60 m ships. They are copyrighted, so they are linked, not included:

- Cutaway index of the series: <https://www.rz-journal.de/>
- Perrypedia on the Korvette: <https://www.perrypedia.de/wiki/Korvette>
- Perrypedia on the Space-Jet: <https://www.perrypedia.de/wiki/Space-Jet>

Two things differ from a strict reading on purpose. The hangar holds the small 14 m Space-Jet
that the Korvette cutaway shows, because a 30 m one does not fit beside the central shaft; the
30 m jets stand outside on the apron. And the decks are roomier than a real 60 m hull would
allow in places, so that a third-person camera has space.

## How it is built

TypeScript, Vite and three.js; no model files. Everything is generated in code at start-up:

- `src/engine/`: geometry builder that merges static parts per material, capsule collision on a
  BVH, player, follow camera, shaft logic, the pool of lamps, procedural textures.
- `src/world/`: materials, sky, spaceport, vehicles, effects, and the Korvette
  (`korvette/layout.ts` holds every measure of the ship).
- `src/ui/`: the HUD.

Conventions: meters, +Y up, the ship's axis is the world's Y axis, the ramp points to +Z.

For debugging, `window.perry` offers `teleport`, `advance`, `pause` and `state`; URL switches:
`?skip` (no start screen), `?quality=low`, `?noactor`, `?pack=<manifest url>`.

## Credits

- The player character comes from [Actors](https://github.com/ArndRosemeier/Actors)
  (`@actors/generator`): MakeHuman/MPFB CC0 base mesh and Quaternius CC0 animations. Its
  `NOTICE-ASSETS.md` lists every asset; the uniform here uses only garments without a credit
  requirement.
- [three.js](https://threejs.org/) and [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), MIT.
