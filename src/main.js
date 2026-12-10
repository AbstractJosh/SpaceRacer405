// Space Racer — game loop, input, game states and HUD.
import * as THREE from 'three/webgpu';
import { CONFIG as C } from './config.js';
import { loadTextures, createSky, createEnvironment, createStar, createPlanet } from './world.js';
import { createShip } from './ship.js';
import { AsteroidField } from './asteroids.js';
import { Lasers, Explosions, createPipeline } from './effects.js';
import { CameraRig } from './cameras.js';
import { spheresOverlap, columnsOverlap, segmentSphere } from './collide.js';
import { Sounds } from './audio.js';
import { toonOn } from './toon.js';

const $ = (id) => document.getElementById(id);

const SCREENS = {
  loading: ['LOADING', ''],
  start: ['SPACE RACER', ''],                  // shown as images (#start in index.html), not as #title / #text
  paused: ['PAUSED', ''],                      // the pause menu (#pause in index.html) is shown below the title
  gameover: ['GAME OVER', ''],
  win: ['PLANET REACHED', ''],
};

class Game {
  async init() {
    const renderer = this.renderer = new THREE.WebGPURenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.prepend(renderer.domElement);
    await renderer.init();

    this.setState('loading');
    const tex = await loadTextures(renderer.getMaxAnisotropy());

    const scene = this.scene = new THREE.Scene();
    // Near/far: 0.5 … 30000 keeps the planet (≈ 4400 away) and the sky sphere inside the frustum, while
    // depth precision, which is concentrated near the camera, stays fine on the ship and asteroids.
    const camera = this.camera = new THREE.PerspectiveCamera(C.FOV, innerWidth / innerHeight, C.NEAR, C.FAR);

    this.sky = createSky(tex);
    scene.environment = createEnvironment(tex);
    scene.environmentIntensity = 2;
    const star = createStar();
    this.planet = createPlanet(tex, star.dir);
    this.ship = await createShip(tex);
    this.asteroids = new AsteroidField(tex);
    scene.add(this.sky, star.group, this.planet.mesh, this.ship.root, this.asteroids.mesh);
    this.lasers = new Lasers(scene);
    this.explosions = new Explosions(scene);
    this.post = createPipeline(renderer, scene, camera);

    this.rig = new CameraRig(camera, this.ship);
    this.rig.onIntroDone = () => this.setState('playing');
    this.rig.onReturned = () => this.setState(this.beforeGod);

    this.sounds = new Sounds();
    await this.sounds.start();
    this._muzzle = new THREE.Vector3();
    this._aim = new THREE.Vector3(); this._ray = new THREE.Vector3(); this._end = new THREE.Vector3();
    this.keys = new Set();
    this.bindInput();
    this.reset();
    this.setState('start');

    this.last = performance.now();
    renderer.setAnimationLoop((now) => this.frame(now));
  }

  // --- G8: game states ---------------------------------------------------------------------------
  setState(state) {
    this.state = state;
    document.body.dataset.state = state;       // the main menu's look is CSS keyed on this (index.html)
    const [title, text] = SCREENS[state] ?? [];
    $('overlay').hidden = !title;
    $('title').textContent = title ?? '';
    $('text').innerHTML = state === 'gameover' || state === 'win'
      ? `Score: <b>${this.score}</b> asteroids destroyed &nbsp;·&nbsp; lives left: <b>${this.lives}</b><br><br>Press <kbd>R</kbd> to restart`
      : text ?? '';
    $('banner').hidden = state !== 'god';
    $('pause').hidden = state !== 'paused';
    $('keys-play').hidden = ['loading', 'start', 'god'].includes(state);    // key hints, bottom right
    $('keys-god').hidden = state !== 'god';
    document.body.style.cursor = state === 'playing' || state === 'intro' ? 'none' : '';   // mouse only on menus (and god mode, to drag)
    if (state !== 'playing' && document.pointerLockElement) document.exitPointerLock();   // give the mouse back to menus
    // Sound follows the game clock: silent on the start screen, frozen in god mode. It keeps running in the
    // pause menu, so the effects slider's test shot can be heard (the engine hum is muted there, frame).
    this.sounds?.setRunning(!['loading', 'start', 'god'].includes(state));
    if (state === 'intro') this.sounds.play('launch', 0.6);
    if (state === 'win') this.sounds.play('win');
    if (state === 'gameover') this.sounds.play('lose');
  }

  // Restart without reloading: put every piece of game state back and replay the fly-in.
  reset() {
    this.lives = C.LIVES;
    this.score = 0;
    this.speed = C.SPEED_START;
    this.steer = new THREE.Vector2();          // lateral velocity (x, y)
    this.ship.reticle.position.x = this.ship.reticle.position.y = 0;   // crosshair back on the ship's line
    this.cooldown = 0;                         // seconds until the laser may fire again
    this.invulnerable = 0;                     // seconds of invulnerability left
    this.time = 0;                             // game clock
    this.ship.root.position.set(0, 0, 0);
    this.ship.vel.set(0, 0, 0);
    this.ship.hull.visible = true;
    this.asteroids.reset();
    this.lasers.clear();
    this.explosions.clear();
    this.post.hit.value = 0;
    this.rig.startIntro();
  }

  bindInput() {
    addEventListener('keydown', (e) => {
      // Not in the pause menu: there the arrow keys and Space operate the focused slider or button.
      if (this.state !== 'paused' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      // The Esc that released the mouse lock has already paused (pointerlockchange): don't let it resume at once.
      if (e.code === 'Escape' && performance.now() - this.unlockedAt < 300) return;
      if (!e.repeat) this.press(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.renderer.setSize(innerWidth, innerHeight);
    });
    // God mode: drag with the mouse to look around.
    const canvas = this.renderer.domElement;
    // Left mouse button fires: held like a key, as 'Mouse0'.
    canvas.addEventListener('pointerdown', (e) => {
      // Capture keeps a god-mode drag going outside the canvas. Not while the mouse is locked: there it throws
      // (InvalidStateError) and the rest of this handler, firing included, would never run.
      if (!document.pointerLockElement) canvas.setPointerCapture(e.pointerId);
      if (this.state === 'start') this.press('Mouse0');
      else if (e.button === 0) this.keys.add('Mouse0');
      // Mouse aiming: a click while playing locks the mouse to the game, so its movement never stops at the
      // screen edge. Keyboard-only players never click, so for them the crosshair stays straight ahead.
      if (this.state === 'playing' && !document.pointerLockElement) canvas.requestPointerLock()?.catch?.(() => {});
    });
    canvas.addEventListener('pointerup', (e) => { if (e.button === 0) this.keys.delete('Mouse0'); });
    canvas.addEventListener('pointermove', (e) => {
      if (e.buttons) this.rig.drag(e.movementX, e.movementY);
      if (this.state !== 'playing' || this.rig.orthoAmount() > 0.5) return;   // no mouse aiming in the top view
      // The mouse moves only the crosshair (a child of the ship's root, 70 units ahead); the keys still steer the ship.
      const r = this.ship.reticle.position, clamp = THREE.MathUtils.clamp, k = C.MOUSE_AIM * this.aimScale;
      r.x = clamp(r.x + e.movementX * k, -C.AIM_RANGE.x, C.AIM_RANGE.x);
      r.y = clamp(r.y - e.movementY * k, -C.AIM_RANGE.y, C.AIM_RANGE.y);
    });
    // Leaving the lock (Esc, switching windows) while playing pauses, like Esc does.
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement || this.state !== 'playing') return;
      this.unlockedAt = performance.now();
      this.setState('paused');
    });
    // Pause menu: one slider per volume bus of audio.js, two buttons that act like their keys, and Main menu.
    for (const name of ['master', 'sfx', 'engine']) {
      const slider = $(`vol-${name}`);
      const show = () => { slider.nextElementSibling.textContent = `${Math.round(slider.value * 100)}%`; };
      slider.value = this.sounds.volume[name];
      show();
      slider.addEventListener('input', () => { this.sounds.setVolume(name, +slider.value); show(); });
    }
    $('vol-sfx').addEventListener('change', () => this.sounds.play('laser', 0.3));   // a test shot at the new level
    // Mouse aim sensitivity: a multiplier on C.MOUSE_AIM, remembered in localStorage like the volumes.
    const aim = $('aim-sens'), showAim = () => { aim.nextElementSibling.textContent = `${Math.round(aim.value * 100)}%`; };
    const saved = +localStorage.getItem('aimSensitivity');
    this.aimScale = saved >= 0.25 && saved <= 3 ? saved : 1;
    aim.value = this.aimScale;
    showAim();
    aim.addEventListener('input', () => { this.aimScale = +aim.value; localStorage.setItem('aimSensitivity', aim.value); showAim(); });
    $('resume').addEventListener('click', () => this.press('Escape'));
    $('restart').addEventListener('click', () => this.press('KeyR'));
    $('menu').addEventListener('click', () => { this.reset(); this.setState('start'); });   // same as on load
  }

  press(code) {
    const s = this.state, pause = code === 'Escape' || code === 'KeyP';
    if (s === 'start') this.setState('intro');   // any key or click launches
    else if (pause && s === 'playing') this.setState('paused');
    else if (pause && s === 'paused') this.setState('playing');
    else if (code === 'KeyR' && s !== 'loading' && s !== 'start') { this.reset(); this.setState('intro'); }
    else if (code === 'KeyC' && s === 'playing') this.rig.toggleView();
    else if (code === 'KeyM') this.planet.seamFix.value = 1 - this.planet.seamFix.value;
    else if (code === 'KeyL') this.asteroids.showLods = !this.asteroids.showLods;
    else if (code === 'KeyT') toonOn.value = 1 - toonOn.value;
    else if (code === 'KeyG' && (s === 'playing' || s === 'paused')) {
      this.beforeGod = s;                      // S4: G freezes the game and detaches the camera …
      this.setState('god');
      this.rig.enterGod();
    } else if (code === 'KeyG' && s === 'god') this.rig.exitGod();   // … G again flies back, then onReturned resumes
  }

  held(...codes) { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  // --- one frame ---------------------------------------------------------------------------------
  frame(now) {
    const dt = Math.min((now - this.last) / 1000, 0.05);         // real seconds; capped so a hitch cannot teleport things
    this.last = now;
    const playing = this.state === 'playing';
    // The game clock. Pause and god mode stop THIS (dt = 0), never the render loop, so the scene keeps drawing.
    const gameDt = playing || this.state === 'intro' ? dt : 0;
    this.time += gameDt;

    if (playing) this.updateShip(gameDt);
    if (playing) this.updateCombat(gameDt);
    // After the combat step, so a rock destroyed this frame is not drawn. Rocks also tumble behind the start
    // screen. The camera position (still last frame's, which is close enough) picks each rock's level of detail.
    this.asteroids.update(this.state === 'start' ? dt : gameDt, this.camera.position);
    this.explosions.update(gameDt);
    this.planet.mesh.rotation.y += 0.01 * gameDt;
    this.post.hit.value = Math.max(0, this.post.hit.value - 2 * gameDt);

    const throttle = (this.speed - C.SPEED_MIN) / (C.SPEED_MAX - C.SPEED_MIN);
    this.ship.animate(this.time, throttle, this.steer.x / C.STEER_SPEED, this.steer.y / C.STEER_SPEED);
    this.sounds.setEngine(throttle, gameDt > 0);                 // silent whenever the game clock stops (pause menu too)
    this.camera.fov = C.FOV + 12 * throttle;                     // wider view at speed
    this.rig.update(gameDt, dt, this.keys);                      // also builds the projection matrix
    this.sky.position.copy(this.camera.position);                // T3: the sky is always centred on the camera

    this.updateHud();
    this.post.pipeline.render();
  }

  // G1: the ship always flies towards the planet (−Z); the player steers across and trims the speed.
  updateShip(dt) {
    const ship = this.ship, p = ship.root.position;
    const accel = this.held('KeyE') - this.held('KeyQ');
    this.speed = THREE.MathUtils.clamp(this.speed + accel * C.THROTTLE_RATE * dt, C.SPEED_MIN, C.SPEED_MAX);
    const wantX = (this.held('KeyD', 'ArrowRight') - this.held('KeyA', 'ArrowLeft')) * C.STEER_SPEED;
    const wantY = (this.held('KeyW', 'ArrowUp') - this.held('KeyS', 'ArrowDown')) * C.STEER_SPEED;
    const k = 1 - Math.exp(-C.STEER_RESPONSE * dt);              // frame-rate independent smoothing
    this.steer.x += (wantX - this.steer.x) * k;
    this.steer.y += (wantY - this.steer.y) * k;
    ship.vel.set(this.steer.x, this.steer.y, -this.speed);
    p.addScaledVector(ship.vel, dt);                             // position += velocity × dt
    p.x = THREE.MathUtils.clamp(p.x, -C.BOUNDS.x, C.BOUNDS.x);
    p.y = THREE.MathUtils.clamp(p.y, -C.BOUNDS.y, C.BOUNDS.y);
  }

  updateCombat(dt) {
    const ship = this.ship, p = ship.root.position, rocks = this.asteroids;
    const blowUp = (i) => {
      this.explosions.spawn(rocks.items[i].pos, rocks.items[i].radius, rocks.items[i].vel);
      rocks.destroy(i);
      this.sounds.play('explosion', 0.8, 0.8 + 0.4 * Math.random());
    };

    // Once the view is mostly flat (top view, cameras.js) height cannot be seen, so both tests ignore it:
    // what visibly touches on screen collides. Mouse aiming is off there: the crosshair goes back to centre.
    const flat = this.rig.orthoAmount() > 0.5;
    if (flat) ship.reticle.position.x = ship.reticle.position.y = 0;

    // G4: laser on a key (Space) or the left mouse button, with a limited fire rate.
    this.cooldown -= dt;
    if (this.held('Space', 'Mouse0') && this.cooldown <= 0) {
      this.cannon = -(this.cannon || 1);                         // alternate between the two cannons
      const muzzle = this._muzzle.set(p.x + 0.8 * this.cannon, p.y - 0.24, p.z - 2.8);
      this.lasers.fire(muzzle, this.aimPoint(muzzle, flat));
      this.sounds.play('laser', 0.3, 0.9 + 0.25 * Math.random());
      this.cooldown = 1 / C.FIRE_RATE;
    }
    // G6: one point per asteroid shot.
    this.lasers.update(dt, rocks, (i) => { blowUp(i); this.score++; }, flat);

    // G5: sphere–sphere test against the ship (column test in the top view); a hit costs a life and
    // starts ~2 s of invulnerability.
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.invulnerable === 0) {
      const overlap = flat ? columnsOverlap : spheresOverlap;
      const i = rocks.items.findIndex((a) => a.alive && overlap(p, C.SHIP_RADIUS, a.pos, a.radius));
      if (i >= 0) {
        blowUp(i);
        this.lives--;
        this.invulnerable = C.INVULNERABLE;
        this.sounds.play('hit');
        this.post.hit.value = 1;                                 // red flash in the composite pass
      }
    }
    ship.hull.visible = Math.floor(this.invulnerable * 10) % 2 === 0;     // blink at 5 Hz while invulnerable

    if (this.lives <= 0) this.setState('gameover');
    else if (this.distance() <= 0) this.setState('win');         // G2: inside the win sphere
  }

  // Where a bolt from `muzzle` must fly to hit what is UNDER the crosshair on screen. The crosshair is 70
  // units ahead, but the camera sits behind and above the cannons: aiming the bolt at the crosshair itself
  // only matches the screen at exactly 70 units, and a rock farther away under the crosshair is missed.
  // So: follow the camera's ray through the crosshair, take the first asteroid it enters in front of the
  // cannon, and aim at that point; if it meets none, aim at the far end of the bolt's range on that ray.
  // In the top view the camera looks straight down, so the bolt simply flies at the crosshair.
  aimPoint(muzzle, flat) {
    const aim = this._aim.copy(this.ship.reticle.position).add(this.ship.root.position);   // root never rotates
    if (flat) return aim;
    const eye = this.camera.position, ray = this._ray.subVectors(aim, eye).normalize();
    const length = eye.distanceTo(muzzle) + C.BOLT_RANGE, end = this._end.copy(eye).addScaledVector(ray, length);
    let first = 1;
    for (const a of this.asteroids.items) {
      if (!a.alive) continue;
      const t = segmentSphere(eye, end, a.pos, a.radius);
      if (t < first && eye.z + ray.z * length * t < muzzle.z) first = t;   // only rocks ahead of the cannon
    }
    return aim.copy(eye).addScaledVector(ray, length * first);
  }

  // Distance left to the win sphere around the planet.
  distance() {
    return this.ship.root.position.distanceTo(this.planet.mesh.position) - C.WIN_FACTOR * C.PLANET_RADIUS;
  }

  // G7
  updateHud() {
    $('lives').textContent = '♥'.repeat(Math.max(this.lives, 0)) + '♡'.repeat(C.LIVES - Math.max(this.lives, 0));
    $('score').textContent = this.score;
    $('distance').textContent = Math.max(0, this.distance()).toFixed(0);
    $('speed').textContent = this.speed.toFixed(0);
  }
}

new Game().init().catch((err) => {
  console.error(err);
  $('overlay').hidden = false;
  $('title').textContent = 'CANNOT START';
  $('text').textContent = `${err.message} — this game needs a current Chrome or Edge with WebGPU.`;
});
