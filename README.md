# CS405 Project 2 — Space Racer

Fly a spaceship to the planet ahead, shoot or dodge the asteroids on the way, and arrive with at least one of
your three lives. Each asteroid destroyed by the laser is one point.

- **GitHub repository:** https://github.com/AbstractJosh/SpaceRacer405
- **Student number:** 32306
- **Platform:** three.js 0.187.0, `WebGPURenderer` + TSL, Vite

## Run

Needs Node.js 20+ and a current Chrome or Edge (WebGPU).

```
npm install && npm run dev
```

Open the address Vite prints (http://localhost:5173). `three` is pinned to `0.187.0` in `package.json`.
`npm run check` runs the self-checks in `test/check.mjs` (Bézier curves, collision tests, the top-view
projection blend, level-of-detail choice).

## Controls

**Main menu:** any key or click launches. The camera then flies in behind the ship and the game starts.

| Key | Action |
|---|---|
| W A S D or arrow keys | steer up / left / down / right |
| Q / E | slower / faster (25 – 60 units/s; the ship never stops) |
| Space or left mouse button (hold) | fire the laser, 5 shots/s |
| Mouse (optional) | move the crosshair; bolts fly to whatever is under it on screen. The first click in the game locks the mouse to the window. Off in the top view |
| C | switch between the chase camera and the orthographic top view |
| Esc or P | pause menu: master / effects / engine volume, mouse sensitivity (remembered), Resume, Restart, Main menu. Esc or P again resumes |
| G | God mode: the game freezes and the camera is free. G again flies back and resumes |
| R | restart without reloading the page |
| T | toon shading with outlines on / off |
| M | planet seam fix off / on (to show the seam, see T2) |
| L | tint the asteroids by level of detail: red 500, green 180, blue 80 triangles |

**God mode:** drag the mouse to look, W A S D to move, Q / E down / up, Shift to move faster.

During play the keys are listed at the bottom right of the screen (the God mode keys while in God mode).

## Game requirements

| ID | Where in the code | In the game |
|---|---|---|
| G1 Ship and controls | `main.js` `updateShip` (speed clamped to `SPEED_MIN`…`SPEED_MAX`, lateral steering smoothed with `1 − e^(−k·dt)`, kept inside `BOUNDS`) | the ship always flies towards the planet; key hints bottom right |
| G2 Target planet | `world.js` `createPlanet`; `main.js` `distance`, win test in `updateCombat` | visible from the start, 3600 units ahead: 60 s at full speed, 144 s at minimum. Won on entering the sphere of 1.5 × the planet's radius |
| G3 Asteroids | `asteroids.js` `AsteroidField` (`reset`, `update`), shape from `rockGeometry` | 110 rocks, each with its own size, non-uniform stretch, spin axis and speed, and tint; half of them drift |
| G4 Laser | `main.js` `updateCombat`, `aimPoint`; `effects.js` `Lasers` (`fire`, `update`) | bolts from the two cannons in turn; a hit destroys the rock with an explosion and adds a point |
| G5 Collisions and lives | `main.js` `updateCombat`; `collide.js` | a hit costs a life, destroys the rock and flashes the screen red; then 2 s of invulnerability, the ship blinking at 5 Hz |
| G6 Score | `main.js` `updateCombat`, `updateHud`, `setState` | HUD and the win / game-over screens |
| G7 HUD | `index.html` `#hud`; `main.js` `updateHud` | lives, score, distance and speed, always on screen during play |
| G8 Game states | `main.js` `setState`, `press`, `reset`; `index.html` `#start`, `#pause`, `#overlay` | main menu → fly-in → playing ⇄ paused, God mode, game over, win; R restarts without reloading |

**Collision tests** (`collide.js`, written by hand, all bounding spheres):

- `spheresOverlap`: ship against asteroid, |c₁ − c₂|² < (r₁ + r₂)².
- `segmentSphere`: the segment a bolt covers in one frame against each asteroid's sphere. It solves
  A t² + B t + C = 0 and returns the entry point t ∈ [0, 1]. A bolt moves about 8 units per frame and
  could otherwise jump over a small rock.
- `segmentColumn`, `columnsOverlap`: the same two tests with height dropped (every point moved to y = 0).
  They are used only in the top view, which cannot show height, so what visibly touches on screen collides.

Everything moves by speed × dt, with dt capped at 0.05 s, so the game plays the same at 60 and 144 Hz.

## Technique table

| ID | Technique | Where in the code | Where it shows in the game |
|---|---|---|---|
| T1 | UV-mapped textures in the right colour space | `world.js` `loadTextures` (colour maps `SRGBColorSpace`, normal / roughness maps `NoColorSpace`); ship UVs written by `blender/make_ship.py` `loft`, materials in `ship.js` `createShip` (`plated`); rocks in `asteroids.js` `AsteroidField` constructor | metal plates on the ship (nose, belly, spine, wing edges, engine pods); rock surface of every asteroid |
| T2 | Planet: equirectangular map, spherical UVs from the object-space position in TSL, seam handled | `world.js` `createPlanet` (`uA`, `uB = fract(uA)`, `useB`, `texture(...).grad`) | the planet; its map turns with it. Press **M** (in God mode, close to the planet) to switch the seam fix off and see the line of wrong mip levels |
| T3 | Sky sphere | `world.js` `createSky`; re-centred on the camera in `main.js` `frame` | stars, galaxies and nebulae all round, also in the top view |
| T4 | Normal maps | `ship.js` `plated`, `paintMaterial` (`normalMap`); `asteroids.js` constructor (`normalMap`, `normalScale`) | plate seams on the metal and under the white paint; cracks on the rocks |
| T5 | Mipmaps on every loaded texture | `world.js` `loadTextures` (`generateMipmaps`, `LinearMipmapLinearFilter`, anisotropy); explicit gradients for the planet and sky (`.grad`) | far asteroids and the planet do not shimmer |
| T6 | Textures not used for base colour | emissive map `ship.js` `rings`; alpha maps `ship.js` `fade` (flames) and `effects.js` `Lasers` `streak`; roughness maps on hull and rock | glowing rings on the engines, flames fading to the tip, soft-edged laser bolts |
| S1 | Ship scene graph, 5 levels, animated | modelled by `blender/make_ship.py` → `public/models/ship.glb`; loaded and animated in `ship.js` `createShip`, `animate`. Chain: root → Hull → Wing → Engine → Flame | the hull banks and pitches when steering; the wings fold up with speed and carry their engine pods; the flames flicker and stretch with throttle |
| S2 | Bézier cameras, own de Casteljau | `bezier.js` `bezier`, `BezierPath`, `BezierFollower`; `cameras.js` (a) `updateIntro`, (b) `updateChase`, (c) `toggleView`, `updateSwitch`, `updateTop`, `orthoAmount`, `project` | (a) fly-in after launching; (b) chase camera trailing the ship when you steer; (c) **C**: the camera rises above the ship along a Bézier curve while the view flattens into an orthographic top view |
| S3 | Star light, PBR materials, day/night boundary | `world.js` `createStar` (`DirectionalLight` + glowing disc), `createPlanet` (`ndl`, `nightMask`, night lights, atmosphere rim); materials are `MeshStandardNodeMaterial` (metallic–roughness) | lit and dark sides of the ship and rocks; the terminator and city lights on the planet's night side |
| S4 | God mode | `cameras.js` `enterGod`, `drag`, `updateGod`, `exitGod`, `updateReturn`; `main.js` `press`, `frame` (`gameDt = 0`) | **G** |
| 3.3 | Instancing | `asteroids.js` `AsteroidField` (`InstancedMesh`, per-instance `instanceMatrix` and `instanceColor`) | the asteroid field: 110 different-looking rocks in one draw call per level of detail |
| 3.3 | Multi-pass post-processing | `effects.js` `createPipeline` | glow on lasers, engines, explosions and the star; darker corners; red flash when hit |
| 3.3 | Particle effects | `effects.js` `Explosions` (`spawn`, `update`) | glowing fragments flying out of every destroyed asteroid |
| 3.3 | Environment mapping | `world.js` `createEnvironment`; `main.js` `init` (`scene.environment`) | the sky reflected in the mirror-like canopy and on the metal hull |
| 3.3 | NPR mode: switchable toon shading with outlines | `toon.js` `toon`, `toonOn` (applied in `ship.js`, `asteroids.js`, `world.js` `createPlanet`); outlines in `effects.js` `createPipeline`; width `OUTLINE_PX` in `config.js` | **T**: three flat light bands with a hard highlight, and black outlines around the ship, rocks and planet |
| extra | Level of detail | `asteroids.js` `lodLevel`, `rockGeometry(detail)`, `AsteroidField.update`; levels in `config.js` `ASTEROID_LODS` | every rock is drawn from one of three meshes (500 / 180 / 80 triangles), picked each frame from distance ÷ radius (its size on screen). **L** shows the levels as colours |

### Notes on the techniques

**T2 seam.** u = atan(z, −x) / 2π jumps by 1 on one meridian. Neighbouring pixels there differ by a whole
texture in u, so the GPU picks the smallest mip level and a line appears. `uB = fract(uA)` has its jump on
the opposite meridian. Each pixel takes its derivatives from whichever of the two is continuous there and
passes them to the sampler explicitly (`.grad`), so the mip level is right everywhere.

**T3 sky.** A sphere of radius 15000, centred on the camera every frame, drawn first and without depth
writes. It decides which pixels are sky. Each pixel's colour comes from the direction it looks in, computed
as for a perspective camera with the current field of view (`screenUV`, `cameraWorldMatrix`, `equirectUV`).
For the perspective camera that gives the same picture as the sphere's own surface. In the orthographic top
view the camera sees only a patch about 120 units wide of the sphere, which would be a few texels stretched
over the whole screen. Reading the map with `equirectUV` also makes the visible sky line up with the
reflections, because `scene.environment` uses the same mapping.

**T5 mip level.** The GPU compares how far the texture coordinates move between neighbouring pixels
(screen-space derivatives) and picks level ≈ log₂(texels per pixel). Trilinear filtering blends the two
nearest levels.

**S2 cameras.**
- (a) `BezierPath` turns waypoints in the ship's frame into cubic segments. Each waypoint gets one tangent
  mᵢ = (Wᵢ₊₁ − Wᵢ₋₁) / 2, and the control points next to it are Wᵢ ± mᵢ / 3, so the path is C¹ at every
  joint. It ends at the chase position, and the camera's velocity there is handed to the chase followers.
- (b) Two `BezierFollower`s, one for position and one for the look-at target. Every frame a curve is built
  from where the follower is to where the target will be after T seconds. P₁ = P₀ + v·T/3 from the
  follower's current velocity (C¹) and P₂ = P₃ − u·T/3 from the ship's velocity. The follower then advances
  t = dt / T.
- (c) The transition is defined in the ship's local frame, so its end point moves with the ship. It starts
  with P₁ = P₀ + v·T/3 and ends at rest relative to the ship. The top view itself is rigidly attached and
  needs no curve. On the same t the projection blends from perspective to orthographic:
  P = (1 − s)·P_persp + s·P_ortho, with the orthographic half-height h = d·tan(fov/2) at the ship's depth d.
  So the ship keeps its size on screen while everything nearer or farther flattens.
- All curves advance by dt / duration.

**S4.** G sets the game clock's step to 0, which freezes asteroids, lasers, timers and score. The render
loop keeps running. The free camera follows the player's input only. G again builds a Bézier curve from the
free camera to the saved game camera, with P₁ = P₀ + v·T/3 from its current velocity, and turns the view
with a quaternion slerp. Then the game resumes where it was.

**Post-processing passes**, every frame:
1. The scene is rendered into a half-float (HDR) texture.
2. Bloom (`BloomNode`): a bright pass, then a chain of smaller blurred copies summed back up.
3. Composite: scene + bloom, vignette, red hit flash, and with **T** the toon outlines.
4. ACES tone mapping and linear → sRGB, drawn to the screen.

**Toon outlines.** In the composite pass the depth buffer is read at eight points one outline-width away
from each pixel and turned back into distance with the camera's inverse projection. This works for the
perspective view, the orthographic view and the blend between them. Where the distance jumps by more than
about 10 %, there is an object edge and the pixel is painted black. The width is in screen pixels, so the
ship and a distant rock get the same line.

**Toon shading.** Each lit material keeps its normal PBR result. Its `outputNode` picks either that or the
toon colour (base colour × three bands of N·L + a hard highlight) by one shared uniform, so switching never
rebuilds a shader.

**Particles.** 400 small tetrahedra in one `InstancedMesh`, simulated on the CPU. Each explosion takes the
next 28 from a ring buffer, sends them out from the rock with its velocity added, and shrinks them to
nothing over 0.5 – 1.2 s. Their colour is far above 1, so bloom makes them glow.

**Mouse aiming** (`main.js` `aimPoint`). The crosshair is 70 units ahead, but the camera sits behind and
above the cannons. A bolt aimed at the crosshair itself would only match the screen at that one distance.
So the bolt is aimed at the first asteroid on the camera's ray through the crosshair, or at the end of its
range on that ray.

## One frame (`main.js` `frame`)

1. dt (capped at 0.05 s) and the game clock: dt while playing or flying in, 0 when paused, in God mode or
   on a menu.
2. Ship movement, then lasers and collisions (`updateShip`, `updateCombat`).
3. Asteroids drift, tumble and get their level of detail; explosion fragments move; the planet turns.
4. Ship animation (S1), engine sound, then the camera rig updates and builds the projection matrix (S2, S4).
5. The sky sphere is moved to the camera, the HUD is updated, and the post-processing pipeline renders the frame.

## Scale and depth

1 unit ≈ 1 m. The ship is about 7 units wide. The planet has radius 500 and sits about 4400 units ahead.
Near 0.5 and far 30000 keep the planet inside the frustum. Depth precision is concentrated near the camera,
where the ship and asteroids are, so nothing up close z-fights. The sky sphere (radius 15000) follows the
camera and writes no depth.

## Files

```
index.html        canvas, HUD, key hints, main menu, pause menu, overlay screens (CSS included)
src/main.js       Game: start-up, game states, input, frame loop, ship movement, combat, aiming, HUD
src/config.js     every tunable number and colour
src/world.js      texture loading, sky, environment map, star, planet (TSL)
src/ship.js       ship materials, scene graph from ship.glb, animation, crosshair
src/asteroids.js  instanced asteroid field with levels of detail
src/effects.js    lasers, explosion particles, post-processing pipeline with toon outlines
src/toon.js       switchable toon shading for the lit materials
src/cameras.js    CameraRig: intro, chase, view switch, top view, God mode, return, projection blend
src/bezier.js     de Casteljau, piecewise C¹ path, trailing follower
src/collide.js    sphere–sphere and segment–sphere tests, and their top-view (height-free) versions
src/audio.js      sound effects, engine hum and volume buses (Web Audio API)
test/check.mjs    self-checks (npm run check)
blender/          make_ship.py builds the ship; ship.blend is the result
tools/            make_textures.py generates the sky texture and the main-menu text images
public/           textures/, models/ship.glb, sounds/*.ogg, ui/*.png
screenshots/      screenshots for the report
```

## Assets

| File(s) | Source | Licence |
|---|---|---|
| `textures/rock_diff.jpg`, `rock_nor.jpg`, `rock_rough.jpg` | Poly Haven, "Rock Boulder Dry" (Dimitrios Savva, Rico Cilliers) — https://polyhaven.com/a/rock_boulder_dry | CC0 |
| `textures/hull_diff.jpg`, `hull_nor.jpg`, `hull_rough.jpg` | Poly Haven, "Metal Plate 02" (Rob Tuytel) — https://polyhaven.com/a/metal_plate_02 | CC0 |
| `textures/planet_day.jpg`, `planet_night.jpg` | Solar System Scope, 2k Earth day map and Earth night map — https://www.solarsystemscope.com/textures/ | CC BY 4.0 |
| `textures/sky.jpg` (8192 × 4096) | generated by `tools/make_textures.py` (3D noise nebulae, star field, galaxy sprites) | own |
| `ui/title.png`, `ui/press.png` | text rendered by `tools/make_textures.py` with the Vipnagorgialla font (Typodermic). The font file is not included: its desktop licence does not allow embedding it in a website or game, but allows fixed artwork made with it | own artwork |
| `models/ship.glb`, `blender/ship.blend` | modelled in Blender 5.2 by the script `blender/make_ship.py` | own |
| engine rings, flame fade, laser streak | painted on a canvas in code (`ship.js`, `effects.js`) | own |
| asteroid shapes | generated in code (`asteroids.js` `rockGeometry`) | own |
| `sounds/*.ogg` (laser, explosion, hit, win, lose, launch, engine) | rendered with earshot — https://github.com/Leonxlnx/earshot — designs `laser/pulse`, `explosion/small`, `hit/crit`, `win/fanfare`, `lose/descend`, `countdown/go`, `space_hum/ship` | free for any use without credit (tool: MIT; its source recordings: CC0 / public domain) |

## Reused code

No lab or Week 9 code was copied. Taken from my own game *A Bit Physical*: the Bézier curve code
(`bezier.js`), the toon shader (`toon.js`) and the aiming mechanic (`main.js` `aimPoint`).
Libraries: three.js 0.187.0 (`three/webgpu`, `three/tsl`) and the add-ons `BloomNode`, `GLTFLoader` and
`BufferGeometryUtils.mergeVertices`. No game engine, physics engine or camera-control add-on.

## AI use

Tool: Claude (Anthropic), used through Claude Code, an AI coding assistant that reads and edits the project files.

- **README and report:** I asked it to compile both from the code and the problems I ran into. I read them, had
  them shortened where they were too long, and kept the result. The report's screenshots were also captured by the
  AI, by playing the game in a browser.
- **Sound effects:** made with earshot, with the AI's help. I kept the seven sounds listed under Assets.
- **Top view:** I asked it to write and debug the camera switch along a Bézier curve and the perspective-to-orthographic
  projection blend.
- **Column collision tests:** written and debugged with AI, so that in the top view what touches on screen collides.
- **Mouse aiming:** moving the crosshair with the mouse, pointer lock and the sensitivity slider, written with AI. It
  also found and fixed the bug where only the first shot fired.
- **Smaller changes:** the Main menu button in the pause menu, hiding the cursor while playing, and Space as a fire key.

I kept this code after testing it in the game and with `npm run check`.
