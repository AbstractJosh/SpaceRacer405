// S2 + S4 — every game camera move is a cubic Bézier curve evaluated by bezier.js.
//
//   intro    piecewise Bézier fly-in (C¹ joints) that ends behind the ship
//   chase    position and look-at target each trail the ship with a BezierFollower
//   switch   chase ⇄ top along a Bézier curve defined in the ship's local frame; on the same t the
//            projection blends from perspective to orthographic (see project)
//   top      orthographic, straight down on the ship, rigidly attached to it (no curve needed)
//   god      free camera driven by the player's input (no curve)
//   return   god → game camera along a Bézier curve, then the game resumes
import { Vector3, Quaternion, Euler, Matrix4 } from 'three';
import { bezier, BezierPath, BezierFollower } from './bezier.js';
import { CONFIG as C } from './config.js';

const V = (a) => new Vector3(...a);
const WORLD_UP = new Vector3(0, 1, 0);
const TOP_UP = new Vector3(0, 0, -1);           // top view: the flight direction is the top of the screen
const smooth = (t) => t * t * (3 - 2 * t);

export class CameraRig {
  constructor(camera, ship) {
    this.camera = camera;
    this.ship = ship;
    this.mode = 'intro';
    this.onIntroDone = null;
    this.onReturned = null;

    this.introPath = new BezierPath([...C.INTRO_PATH, C.CHASE_OFFSET].map(V));   // ends at the chase position
    this.u = 0;
    this.posF = new BezierFollower(C.CHASE_T);
    this.lookF = new BezierFollower(C.LOOK_T);
    this.chaseOffset = V(C.CHASE_OFFSET);
    this.chaseLook = V(C.CHASE_LOOK);

    // view switch: control points in the ship's local frame
    this.sw = { t: 0, to: 'top', p0: new Vector3(), p1: new Vector3(), l0: new Vector3() };
    this.ortho = new Matrix4();
    // god mode and the flight back
    this.god = { yaw: 0, pitch: 0, vel: new Vector3(), resume: 'chase', pos: new Vector3(), quat: new Quaternion() };
    this.ret = { t: 0, p: [new Vector3(), new Vector3(), new Vector3(), new Vector3()], q0: new Quaternion() };

    this._a = new Vector3(); this._b = new Vector3(); this._c = new Vector3(); this._d = new Vector3();
    this._up = new Vector3(); this._tan = new Vector3(); this._e = new Euler(0, 0, 0, 'YXZ');
  }

  // --- helpers: points of the ship expressed in world or in the ship's local frame -------------
  toWorld(local, out) { return this.ship.root.localToWorld(out.copy(local)); }
  toLocal(world, out) { return this.ship.root.worldToLocal(out.copy(world)); }
  // Top view: straight above a point `ahead` of the ship, at the height H where the perspective camera
  // sees the same half-height as the orthographic one at the ship's plane: H = h / tan(fov/2).
  topLocal(out) { return out.set(0, C.TOP_VIEW.halfHeight / Math.tan(this.camera.fov * Math.PI / 360), -C.TOP_VIEW.ahead); }
  topLookLocal(out) { return out.set(0, 0, -C.TOP_VIEW.ahead); }

  aim(position, target, up) {
    this.camera.position.copy(position);
    this.camera.up.copy(up);
    this.camera.lookAt(target);
  }

  // --- (a) intro -------------------------------------------------------------------------------
  startIntro() {
    this.mode = 'intro';
    this.u = 0;
  }

  updateIntro(dt) {
    this.u = Math.min(this.u + dt / C.INTRO_T, 1);               // advance by dt / duration
    const pos = this.toWorld(this.introPath.at(this.u, this._a, this._tan), this._a);
    // The look-at target eases from the ship to the chase look point on a degenerate cubic (P0,P0,P3,P3).
    const from = this._b.set(0, 0.5, 0);
    const look = this.toWorld(bezier(from, from, this.chaseLook, this.chaseLook, this.u, this._c), this._c);
    this.aim(pos, look, WORLD_UP);
    if (this.u >= 1) {
      // Hand over to the chase followers with the camera's current velocity, so there is no jerk.
      // d/dt = (d/dt_segment) × segments / duration, plus the ship's own velocity (local → world).
      const vel = this._tan.multiplyScalar(this.introPath.segments.length / C.INTRO_T).add(this.ship.vel);
      this.posF.reset(pos, vel);
      this.lookF.reset(look, this.ship.vel);
      this.mode = 'chase';
      this.onIntroDone?.();
    }
  }

  // --- (b) chase -------------------------------------------------------------------------------
  updateChase(dt) {
    const ship = this.ship;
    this.posF.update(this.toWorld(this.chaseOffset, this._a), ship.vel, dt);
    this.lookF.update(this.toWorld(this.chaseLook, this._b), ship.vel, dt);
    this.aim(this.posF.pos, this.lookF.pos, WORLD_UP);
  }

  // --- (c) second view: orthographic top view, with a Bézier transition in the ship's local frame -
  toggleView() {
    const s = this.sw, T = C.SWITCH_T;
    if (this.mode === 'chase') {
      s.to = 'top';
      this.toLocal(this.posF.pos, s.p0);
      // P1 = P0 + v·T/3 with v = camera velocity relative to the ship (root never rotates, so world
      // and local directions are the same). The switch starts with the motion the camera already has.
      s.p1.copy(this.posF.vel).sub(this.ship.vel).multiplyScalar(T / 3).add(s.p0);
      this.toLocal(this.lookF.pos, s.l0);
    } else if (this.mode === 'top') {
      s.to = 'chase';
      this.topLocal(s.p0);
      s.p1.copy(s.p0);                                           // relative velocity is zero in the top view
      this.topLookLocal(s.l0);
    } else return;                                               // ignore the key during another move
    s.t = 0;
    this.mode = 'switch';
  }

  updateSwitch(dt) {
    const s = this.sw, toTop = s.to === 'top';
    s.t = Math.min(s.t + dt / C.SWITCH_T, 1);
    // The end point is re-read every frame: it is a point fixed to the ship, so it moves with it.
    // P2 = P3: the camera arrives at rest relative to the ship, so it hands over to the rigid top view
    // (or to the followers, which then move with the ship) without a jerk.
    const p3 = toTop ? this.topLocal(this._a) : this._a.copy(this.chaseOffset);
    const pos = this.toWorld(bezier(s.p0, s.p1, p3, p3, s.t, this._c), this._c);
    const l3 = toTop ? this.topLookLocal(this._a) : this._a.copy(this.chaseLook);
    const look = this.toWorld(bezier(s.l0, s.l0, l3, l3, s.t, this._d), this._d);
    const k = toTop ? s.t : 1 - s.t;                             // up turns from world up to the flight direction
    this.aim(pos, look, this._up.lerpVectors(WORLD_UP, TOP_UP, k).normalize());
    if (s.t >= 1) {
      this.mode = s.to;
      if (s.to === 'chase') {                                    // followers continue from here, moving with the ship
        this.posF.reset(pos, this.ship.vel);
        this.lookF.reset(look, this.ship.vel);
      }
    }
  }

  updateTop() {
    this.aim(this.toWorld(this.topLocal(this._a), this._a), this.toWorld(this.topLookLocal(this._b), this._b), TOP_UP);
  }

  // How orthographic the projection is: 0 = perspective, 1 = orthographic. It follows the t of the
  // camera's Bézier move (eased), so the view flattens while the camera rises above the ship.
  orthoAmount(mode = this.mode) {
    if (mode === 'top') return 1;
    if (mode === 'switch') return smooth(this.sw.to === 'top' ? this.sw.t : 1 - this.sw.t);
    if (mode === 'return') return smooth(this.ret.t) * this.orthoAmount(this.god.resume);   // god mode is perspective
    return 0;
  }

  // The projection is a blend P = (1 − s)·Pperspective + s·Portho. The orthographic half-height is
  // h = d·tan(fov/2), d = the ship's depth in front of the camera, which is also the half-height the
  // perspective camera sees at that depth: for every s the ship is drawn at the same size, and only
  // what is nearer or farther flattens. In clip space z and w both stay affine in view z, so depth
  // still increases with distance, and w = (1 − s)·(−z) + s > 0 for everything in front of the camera.
  project() {
    const cam = this.camera, s = this.orthoAmount();
    cam.updateProjectionMatrix();
    if (s === 0) return;
    const d = Math.max(this._a.subVectors(this.ship.root.position, cam.position).dot(cam.getWorldDirection(this._b)), cam.near);
    const h = d * Math.tan(cam.fov * Math.PI / 360), w = h * cam.aspect;
    this.ortho.makeOrthographic(-w, w, h, -h, cam.near, cam.far, cam.coordinateSystem, cam.reversedDepth);
    const P = cam.projectionMatrix.elements, O = this.ortho.elements;
    for (let i = 0; i < 16; i++) P[i] += (O[i] - P[i]) * s;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  // --- S4: god mode ----------------------------------------------------------------------------
  enterGod() {
    const g = this.god, cam = this.camera;
    g.resume = this.mode;
    g.pos.copy(cam.position);                                    // the game camera pose to fly back to
    g.quat.copy(cam.quaternion);
    this._e.setFromQuaternion(cam.quaternion, 'YXZ');            // keep looking the same way: extract yaw and pitch
    g.yaw = this._e.y; g.pitch = this._e.x;
    g.vel.set(0, 0, 0);
    this.mode = 'god';
  }

  drag(dx, dy) {
    if (this.mode !== 'god') return;
    this.god.yaw -= dx * 0.003;
    this.god.pitch = Math.max(-1.55, Math.min(1.55, this.god.pitch - dy * 0.003));   // stop short of straight up/down
  }

  updateGod(dt, keys) {
    const g = this.god, cam = this.camera;
    cam.quaternion.setFromEuler(this._e.set(g.pitch, g.yaw, 0, 'YXZ'));              // yaw about Y first, then pitch
    const axis = (pos, neg) => (keys.has(pos) ? 1 : 0) - (keys.has(neg) ? 1 : 0);
    // W/S and A/D move along the camera's own forward and right axes; Q/E along world down/up.
    g.vel.set(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW')).applyQuaternion(cam.quaternion);
    g.vel.y += axis('KeyE', 'KeyQ');
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? C.GOD_BOOST : 1;
    g.vel.multiplyScalar(C.GOD_SPEED * boost);
    cam.position.addScaledVector(g.vel, dt);
  }

  // G again: build a curve from where the free camera is to the saved game camera.
  exitGod() {
    if (this.mode !== 'god') return;
    const g = this.god, [p0, p1, p2, p3] = this.ret.p, T = C.RETURN_T;
    p0.copy(this.camera.position);
    p1.copy(p0).addScaledVector(g.vel, T / 3);                   // keep the free camera's current velocity (C¹)
    p3.copy(g.pos);
    const forward = this._a.set(0, 0, -1).applyQuaternion(g.quat);
    p2.copy(p3).addScaledVector(forward, -Math.min(p0.distanceTo(p3) / 3, 40));      // arrive along the view direction
    this.ret.q0.copy(this.camera.quaternion);
    this.ret.t = 0;
    this.mode = 'return';
  }

  updateReturn(dt) {
    const r = this.ret;
    r.t = Math.min(r.t + dt / C.RETURN_T, 1);
    bezier(r.p[0], r.p[1], r.p[2], r.p[3], r.t, this.camera.position);
    this.camera.quaternion.slerpQuaternions(r.q0, this.god.quat, smooth(r.t));       // orientation turns alongside
    if (r.t >= 1) {
      this.mode = this.god.resume;
      this.onReturned?.();
    }
  }

  // gameDt is the game clock's step (0 while paused); realDt always runs, for the god camera.
  update(gameDt, realDt, keys) {
    this.ship.root.updateMatrixWorld(true);
    switch (this.mode) {
      case 'intro': this.updateIntro(gameDt); break;
      case 'chase': this.updateChase(gameDt); break;
      case 'switch': this.updateSwitch(gameDt); break;
      case 'top': this.updateTop(); break;
      case 'god': this.updateGod(realDt, keys); break;
      case 'return': this.updateReturn(realDt); break;
    }
    this.project();
  }
}
