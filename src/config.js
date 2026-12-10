// Every number and colour you are meant to tune lives here.
// Units: 1 unit ≈ 1 m for the ship, the planet is simply "far away and big".
export const CONFIG = {
  // --- route (G2): time = ROUTE / speed → 60 s at max speed, 144 s at min speed
  ROUTE: 3600,            // distance from the start to the win sphere
  PLANET_RADIUS: 500,
  WIN_FACTOR: 1.5,        // win when |ship − planet| < WIN_FACTOR × radius

  // --- ship (G1)
  SPEED_MIN: 25, SPEED_MAX: 60, SPEED_START: 40,
  THROTTLE_RATE: 20,      // units/s² when holding Q / E
  STEER_SPEED: 32,        // lateral units/s at full input
  STEER_RESPONSE: 5,      // 1/s, how fast the ship reaches that lateral speed
  MOUSE_AIM: 0.05,        // optional mouse aiming: crosshair units moved per pixel of mouse movement
  AIM_RANGE: { x: 30, y: 18 },   // how far the crosshair (70 units ahead) can be moved off the ship's line
  BOUNDS: { x: 55, y: 34 },      // how far the ship can steer from the route; asteroids stay inside the same box
  SHIP_RADIUS: 2.0,
  LIVES: 3,
  INVULNERABLE: 2.0,      // seconds after a hit (G5)
  HULL_TINT: [4.2, 5.4, 7.2],      // bare metal: multiplies the (dark) plate texture; above 1 brightens it
  PAINT_COLOR: [0.8, 0.82, 0.85],  // matte white paint (linear RGB)
  GLOW_COLOR: [0.25, 0.75, 1.0],   // engine strips and flames (linear RGB, scaled up for bloom)

  // --- asteroids (G3)
  ASTEROIDS: 110,
  ASTEROID_SIZE: [3, 10],
  DRIFT_FRACTION: 0.5,
  // Levels of detail: [icosphere detail, used while distance / radius is below this] → 500, 180 and 80 triangles.
  // At 720p, distance / radius = 20 is a rock about 60 px across and 80 one about 16 px across.
  ASTEROID_LODS: [[4, 20], [2, 80], [1, Infinity]],

  // --- laser (G4)
  FIRE_RATE: 5,           // shots per second
  BOLT_SPEED: 500,
  BOLT_RANGE: 450,
  BOLT_RADIUS: 0.6,
  LASER_COLOR: [1.0, 5.0, 1.6],

  // --- star (S3): direction from the scene towards the star
  SUN_DIR: [0.6, 0.6, 0.5],
  SUN_INTENSITY: 3.2,

  // --- cameras (S2, S4)
  CHASE_OFFSET: [0, 4.2, 16],     // camera position in the ship's local frame
  CHASE_LOOK: [0, 1, -30],        // look-at target in the ship's local frame
  CHASE_T: 0.6,                   // duration of the trailing curve for the position
  LOOK_T: 0.3,                    // … and for the look-at target
  INTRO_T: 2.5,            // seconds for the fly-in after launching (S2 a needs the curve, not a length)
  INTRO_PATH: [[25, 6, -70], [42, 13, -15], [26, 10, 26]],   // ship-local waypoints; CHASE_OFFSET is appended as the last one
  SWITCH_T: 1.2,
  TOP_VIEW: { halfHeight: 60, ahead: 30 },   // second view (C): world units seen above/below the centre, which is this far ahead of the ship
  RETURN_T: 1.6,
  GOD_SPEED: 80, GOD_BOOST: 6,
  FOV: 60, NEAR: 0.5, FAR: 30000, SKY_RADIUS: 15000,

  // --- post-processing
  BLOOM: { strength: 0.55, radius: 0.5, threshold: 1.0 },
  OUTLINE_PX: 1.5,        // toon outline half-width in pixels (key T); the line is about twice this
};
