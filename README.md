# CS405 Project 2 — Space Racer

Fly to the planet, shoot or dodge the asteroids, arrive with at least one of three lives.

- **GitHub repository:** https://github.com/AbstractJosh/SpaceRacer405
- **Student number:** `<ADD>`

## Run

Needs Node.js 20+ and a current Chrome or Edge (WebGPU).

```
npm install && npm run dev
```

Then open the address Vite prints (http://localhost:5173). `three` is pinned to `0.187.0` in `package.json`.
`npm run check` runs the Bézier, collision and level-of-detail self-checks in `test/check.mjs`.

## Controls

The keys are also shown in the game, bottom right.

| Key | Action |
|---|---|
| Enter | launch from the start screen |
| W A S D or arrow keys | steer up / left / down / right |
| Q / E | slower / faster (25 – 60 units/s, never zero) |
| Space | fire the laser (5 shots/s) |
| C | switch chase ⇄ cockpit view |
| Esc or P | pause menu: master / effects / engine volume (remembered), resume, restart. Esc or P again resumes |
| G | god mode: free camera, game frozen. G again flies back and resumes |
| in god mode | drag = look, W A S D = move, Q / E = down / up, Shift = fast |
| R | restart without reloading |
| M | turn the planet's seam fix off / on (to show the seam) |
| L | tint the asteroids by level of detail: red = 500 triangles, green = 180, blue = 80 |

## Technique table

| ID | Technique | Where in the code | Where it shows in the game |
|---|---|---|---|
| T1 | UV-mapped textures, correct colour spaces | `world.js` `loadTextures` (sRGB for colour maps, linear for normal/roughness); `ship.js` `createShip` → `plated`, on the UVs written by `blender/make_ship.py` `loft`; `asteroids.js` `AsteroidField` constructor | the bare-metal parts of the ship (nose cone, belly, spine, wing edges, fin tips, engine pods); rock surface of every asteroid |
| T2 | Equirectangular planet, spherical mapping from object-space position in TSL, seam handled | `world.js` `createPlanet` (`uA`, `uB`, `useB`, `.grad`) | the planet; press **M** near it in god mode to see the seam appear / disappear. The map turns with the planet |
| T3 | Sky sphere | `world.js` `createSky`; re-centred in `main.js` `frame` | stars and Milky Way all around |
| T4 | Normal maps | `ship.js` `plated` and `paintMaterial` (`normalMap`); `asteroids.js` constructor (`normalMap`, `normalScale`) | plate seams on the metal and under the white paint, cracks on the asteroids |
| T5 | Mipmaps on all loaded textures | `world.js` `loadTextures` (`generateMipmaps`, `LinearMipmapLinearFilter`, anisotropy) | distant asteroids and the planet do not shimmer |
| T6 | Textures for something other than base colour | emissive map: `ship.js` `rings`; alpha: `ship.js` `fade` (flame), `effects.js` `Lasers` `streak`; roughness maps: hull and rock | glowing rings on the engines, fading flames, soft laser bolts |
| S1 | Ship scene graph, 5 levels, animated | hierarchy built in `blender/make_ship.py`, loaded and animated in `ship.js` `createShip`, `animate` (root → Hull → Wing → Engine → Flame) | hull banks, wings fold with speed (the engine pods on their tips follow), flames flicker and stretch |
| S2 | Bézier cameras (own de Casteljau) | `bezier.js` `bezier`, `BezierPath`, `BezierFollower`; `cameras.js` `updateIntro` (a), `updateChase` (b), `toggleView` + `updateSwitch` (c) | fly-in after Enter; chase camera lagging when you steer; **C** |
| S3 | Star light, PBR materials, day/night boundary | `world.js` `createStar` (DirectionalLight), `createPlanet` (`ndl`, `nightMask`, city lights); materials are `MeshStandardNodeMaterial` | lit / dark sides of ship and rocks; terminator and night lights on the planet |
| S4 | God mode | `cameras.js` `enterGod`, `drag`, `updateGod`, `exitGod`, `updateReturn`; `main.js` `press`, `frame` (`gameDt = 0`) | **G** |
| 3.3 | Instancing | `asteroids.js` `AsteroidField` (`InstancedMesh`, `instanceMatrix` + `instanceColor`) | the 110 asteroids, each with its own size, shape stretch, spin and tint |
| extra | Level of detail (not on the 3.3 list) | `asteroids.js` `lodLevel`, `rockGeometry(detail)`, `AsteroidField.update`; levels in `config.js` `ASTEROID_LODS` | each asteroid is drawn from one of three meshes (500 / 180 / 80 triangles), chosen every frame from distance ÷ radius, i.e. its size on screen. Press **L** to see the levels as colours; rocks turn green, then red, as they come closer |
| 3.3 | Multi-pass post-processing | `effects.js` `createPipeline` (scene pass → bloom → composite with vignette and hit flash → tone mapping / sRGB) | glow on lasers, engines, explosions and the star; red flash when hit |
| 3.3 | Particle effects | `effects.js` `Explosions` (`spawn`, `update`) | fragments when an asteroid is destroyed |
| 3.3 | Environment mapping | `world.js` `createEnvironment`; `main.js` `init` (`scene.environment`) | sky reflected in the canopy and on the metal hull |
| — | Collision tests | `collide.js` `spheresOverlap`, `segmentSphere`; used in `main.js` `updateCombat`, `effects.js` `Lasers.update` | losing lives; lasers never tunnel through a rock |

Game requirements: G1 `main.js` `updateShip` · G2 `world.js` `createPlanet`, `main.js` `distance` · G3 `asteroids.js` · G4 `effects.js` `Lasers` ·
G5 / G6 `main.js` `updateCombat` · G7 `index.html` (`#hud`, key hints `.keys`), `main.js` `updateHud` · G8 `main.js` `setState`, `press`, `reset`; pause menu `index.html` `#pause`, `audio.js` `setVolume`.

## Files

```
index.html        canvas, HUD, key hints, pause menu and overlay screens
src/config.js     every tunable number and colour
src/main.js       Game: loop, input, states, HUD
src/bezier.js     de Casteljau, piecewise C¹ path, trailing follower
src/cameras.js    CameraRig: intro, chase, cockpit, switch, god, return
src/collide.js    sphere–sphere and segment–sphere tests
src/world.js      textures, sky, star, planet (TSL)
src/ship.js       ship scene graph
src/asteroids.js  instanced asteroid field with levels of detail
src/effects.js    lasers, explosions, post-processing pipeline
src/audio.js      sound effects and volume buses (Web Audio API)
blender/          make_ship.py builds the ship in Blender; ship.blend is the result
public/           textures, models/ship.glb, sounds/*.ogg
test/check.mjs    self-checks for bezier.js, collide.js and the LOD choice
```

## Scale and depth

The ship is about 7 units wide, the planet has radius 500 and sits about 4400 units away. The camera uses
near 0.5 and far 30000, so the planet is always inside the frustum; depth precision is concentrated near the
camera, where the ship and asteroids are. The sky sphere (radius 15000) follows the camera and does not write depth.

## Assets

| File(s) | Source | Licence |
|---|---|---|
| `rock_diff.jpg`, `rock_nor.jpg`, `rock_rough.jpg` | Poly Haven, "Rock Boulder Dry" (Dimitrios Savva, Rico Cilliers) — https://polyhaven.com/a/rock_boulder_dry | CC0 |
| `hull_diff.jpg`, `hull_nor.jpg`, `hull_rough.jpg` | Poly Haven, "Metal Plate 02" (Rob Tuytel) — https://polyhaven.com/a/metal_plate_02 | CC0 |
| `planet_day.jpg`, `planet_night.jpg`, `sky.jpg` | Solar System Scope, 2k Earth day map, Earth night map, Stars + Milky Way — https://www.solarsystemscope.com/textures/ | CC BY 4.0 |
| engine rings, flame fade, laser streak | painted on a canvas in code (`ship.js`, `effects.js`) | own |
| `models/ship.glb`, `blender/ship.blend` | modelled in Blender 5.2 with the script `blender/make_ship.py` | own |
| asteroid geometry | generated in code (`asteroids.js` `rockGeometry`) | own |
| `sounds/*.ogg` (laser, explosion, hit, win, lose, launch, engine) | rendered with earshot — https://github.com/Leonxlnx/earshot — designs `laser/pulse`, `explosion/small`, `hit/crit`, `win/fanfare`, `lose/descend`, `countdown/go`, `space_hum/ship` | output is free for any use without credit (tool: MIT; its source recordings: CC0 / public domain) |

## Reused code

No lab or Week 9 code was copied. Libraries: three.js 0.187.0 (`three/webgpu`, `three/tsl`) and its add-ons
`BloomNode`, `GLTFLoader` and `BufferGeometryUtils.mergeVertices`. No game engine, physics engine or camera-control add-on.

## AI use

`<TODO — write this section before submitting. The assignment asks for: the tool, what you asked it, and what you kept.>`
