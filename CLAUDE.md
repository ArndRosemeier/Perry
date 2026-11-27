# Perry – notes for Claude

- Vite + TypeScript (strict) + three.js. No model files: the whole world is generated in code. Read README.md first.
- Units: meters, +Y up. The Korvette's axis is the world's Y axis through the origin, its ramp points to +Z. Angles: 0 = +Z, clockwise from above (`polar` in src/engine/builder.ts). Every measure of the ship is in src/world/korvette/layout.ts.
- Static geometry goes through `Builder` (merged per material, collision gathered alongside). Things that animate are added with `b.extra`.
- Lamps: add a `LightSpot` to the deck's list; the pool in src/engine/lighting.ts lights the nearest ones. Do not add THREE lights per room. A glowing strip close to the camera blooms across the whole frame, so keep them thin and out of the camera's path.
- The player character is `@actors/generator` from a release tarball of ArndRosemeier/Actors. It sets its own `object.position.y`, so the game moves a holder group around it (src/engine/actor.ts). Character data: `npm run packs` (git-ignored).
- Perry Rhodan material is copyrighted: link to cutaway drawings and Perrypedia, never copy drawings, legends or story text into the repo.
- Checks before pushing: `npm run typecheck && npm test && npm run build`. For anything visible, run `npm run dev` and `npm run shots`, then look at the images in `shots/`.
