// Cubic Bézier curves, evaluated by hand (S2). No three.js Curve classes are used.
import { Vector3 } from 'three';

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3();

// de Casteljau: three rounds of linear interpolation.
//   level 1: a = lerp(P0,P1)  b = lerp(P1,P2)  c = lerp(P2,P3)
//   level 2: ab = lerp(a,b)   bc = lerp(b,c)
//   level 3: B(t) = lerp(ab,bc)
// The two level-2 points also give the derivative for free: dB/dt = 3 (bc − ab).
export function bezier(p0, p1, p2, p3, t, out = new Vector3(), tangent = null) {
  _a.lerpVectors(p0, p1, t);
  _b.lerpVectors(p1, p2, t);
  _c.lerpVectors(p2, p3, t);
  _a.lerp(_b, t);                       // ab
  _b.lerp(_c, t);                       // bc
  if (tangent) tangent.subVectors(_b, _a).multiplyScalar(3);
  return out.lerpVectors(_a, _b, t);
}

// A piecewise cubic through a list of waypoints W0 … Wn (used for the intro fly-in).
// Each waypoint gets one tangent m_i = (W[i+1] − W[i−1]) / 2 (one-sided at the two ends).
// The segment arriving at W_i ends with P2 = W_i − m_i/3 and the one leaving starts with
// P1 = W_i + m_i/3, so both have derivative m_i there: the joint is C¹.
export class BezierPath {
  constructor(waypoints) {
    const W = waypoints, n = W.length - 1;
    const m = W.map((_, i) => W[Math.min(i + 1, n)].clone().sub(W[Math.max(i - 1, 0)])
      .multiplyScalar(i === 0 || i === n ? 1 : 0.5));
    this.segments = [];
    for (let i = 0; i < n; i++) {
      this.segments.push([
        W[i].clone(),
        W[i].clone().addScaledVector(m[i], 1 / 3),
        W[i + 1].clone().addScaledVector(m[i + 1], -1 / 3),
        W[i + 1].clone(),
      ]);
    }
  }

  // u ∈ [0,1] over the whole path; every segment gets an equal share of u.
  // tangent is d/d(segment t); multiply by segments.length to get d/du.
  at(u, out, tangent = null) {
    const n = this.segments.length;
    const x = Math.min(Math.max(u, 0), 1) * n;
    const i = Math.min(Math.floor(x), n - 1);
    const s = this.segments[i];
    return bezier(s[0], s[1], s[2], s[3], x - i, out, tangent);
  }
}

// A point that trails a moving target along cubic Bézier curves (chase camera position and look-at).
// Every frame the curve is rebuilt from where the follower is now to where the target will be in
// T seconds, and the follower advances t = dt / T along it:
//   P0 = pos                      P1 = P0 + v·T/3      (v = follower's current velocity → C¹, no jerk)
//   P3 = target + u·T             P2 = P3 − u·T/3      (u = target's velocity → arrive moving with it)
// Since B'(0) = 3 (P1 − P0) = v·T, the new curve starts with exactly the old velocity.
export class BezierFollower {
  constructor(T) {
    this.T = T;
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.p = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    this._tan = new Vector3();
  }

  reset(pos, vel) {
    this.pos.copy(pos);
    this.vel.copy(vel);
  }

  update(target, targetVel, dt) {
    if (dt <= 0) return;                 // game clock stopped → the camera holds still
    const T = this.T, [p0, p1, p2, p3] = this.p;
    p0.copy(this.pos);
    p1.copy(p0).addScaledVector(this.vel, T / 3);
    // `target` is already this frame's position while `pos` is still last frame's, so the curve
    // started dt ago: T seconds after its start the target is at target + u·(T − dt).
    p3.copy(target).addScaledVector(targetVel, T - dt);
    p2.copy(p3).addScaledVector(targetVel, -T / 3);
    bezier(p0, p1, p2, p3, Math.min(dt / T, 1), this.pos, this._tan);
    this.vel.copy(this._tan).multiplyScalar(1 / T);    // d/dt = (d/dt_curve) / T
  }
}
