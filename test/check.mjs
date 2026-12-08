// Run with: npm run check
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { bezier, BezierPath, BezierFollower } from '../src/bezier.js';
import { spheresOverlap, segmentSphere } from '../src/collide.js';
import { lodLevel } from '../src/asteroids.js';
import { CONFIG } from '../src/config.js';

const V = (x, y, z) => new Vector3(x, y, z);
const near = (a, b, eps = 1e-6) => assert.ok(a.distanceTo(b) < eps, `${a.toArray()} != ${b.toArray()}`);

// Bézier: endpoints, midpoint against the Bernstein form, derivative at the ends.
const P = [V(0, 0, 0), V(1, 2, 0), V(3, 2, 1), V(4, 0, 2)];
near(bezier(...P, 0), P[0]);
near(bezier(...P, 1), P[3]);
near(bezier(...P, 0.5), V(0, 0, 0).addScaledVector(P[0], 1 / 8).addScaledVector(P[1], 3 / 8)
  .addScaledVector(P[2], 3 / 8).addScaledVector(P[3], 1 / 8));
const tan = V(0, 0, 0);
bezier(...P, 0, undefined, tan); near(tan, P[1].clone().sub(P[0]).multiplyScalar(3));
bezier(...P, 1, undefined, tan); near(tan, P[3].clone().sub(P[2]).multiplyScalar(3));

// Piecewise path: passes through the waypoints and is C¹ at the joints.
const path = new BezierPath([V(0, 0, 0), V(10, 5, 0), V(20, -5, 5), V(30, 0, 0)]);
near(path.at(1 / 3, V()), V(10, 5, 0));
const before = V(), after = V();
path.at(1 / 3 - 1e-9, V(), before); path.at(1 / 3 + 1e-9, V(), after);
near(before, after, 1e-5);

// Follower: tracks a target moving at constant velocity with no lag once settled.
const f = new BezierFollower(0.6); f.reset(V(5, 5, 5), V(0, 0, 0));
const u = V(0, 0, -40), target = V(0, 0, 0);
for (let i = 0; i < 600; i++) { target.addScaledVector(u, 1 / 60); f.update(target, u, 1 / 60); }
near(f.pos, target, 1e-3); near(f.vel, u, 1e-3);

// Collisions.
assert.ok(spheresOverlap(V(0, 0, 0), 1, V(1.9, 0, 0), 1));
assert.ok(!spheresOverlap(V(0, 0, 0), 1, V(2.1, 0, 0), 1));
// A fast bolt jumps from z=10 to z=-10 in one frame, straight through a radius-1 sphere at the origin.
assert.equal(segmentSphere(V(0, 0, 10), V(0, 0, -10), V(0, 0, 0), 1), 0.45);
assert.equal(segmentSphere(V(2, 0, 10), V(2, 0, -10), V(0, 0, 0), 1), Infinity);   // passes beside it
assert.equal(segmentSphere(V(0, 0, 10), V(0, 0, 5), V(0, 0, 0), 1), Infinity);     // stops short
assert.equal(segmentSphere(V(0, 0, -5), V(0, 0, -10), V(0, 0, 0), 1), Infinity);   // already past it

// Level of detail: full detail up close, coarser with distance, and it depends on distance / radius only.
const [[, lodNear], [, lodMid]] = CONFIG.ASTEROID_LODS;
assert.equal(lodLevel(lodNear * 5 - 1, 5), 0);
assert.equal(lodLevel(lodNear * 5 + 1, 5), 1);
assert.equal(lodLevel(lodMid * 5 + 1, 5), 2);
assert.equal(lodLevel(1e6, 5), CONFIG.ASTEROID_LODS.length - 1);
assert.equal(lodLevel(300, 3), lodLevel(1000, 10));

console.log('all checks passed');
