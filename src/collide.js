// Collision tests written by hand (Section 2). Everything is a bounding sphere.
import { Vector3 } from 'three';

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3();

// Two spheres overlap when the distance between centres is less than the sum of radii.
// Compared squared, so no square root is needed.
export function spheresOverlap(c1, r1, c2, r2) {
  const r = r1 + r2;
  return c1.distanceToSquared(c2) < r * r;
}

// Does the segment a → b (the path a laser bolt covers this frame) hit the sphere (c, r)?
// Points on the segment are a + t·d with d = b − a, t ∈ [0,1]. Substituting into |p − c|² = r²
// gives A t² + B t + C = 0 with  A = d·d,  B = 2 m·d,  C = m·m − r²,  m = a − c.
// Returns the entry parameter t (0 … 1), or Infinity when there is no hit.
export function segmentSphere(a, b, c, r) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const mx = a.x - c.x, my = a.y - c.y, mz = a.z - c.z;
  const C = mx * mx + my * my + mz * mz - r * r;
  if (C <= 0) return 0;                          // the bolt starts inside the sphere
  const A = dx * dx + dy * dy + dz * dz;
  const B = 2 * (mx * dx + my * dy + mz * dz);
  const disc = B * B - 4 * A * C;
  if (A === 0 || disc < 0) return Infinity;      // the line misses the sphere
  const t = (-B - Math.sqrt(disc)) / (2 * A);    // smaller root = entry point
  return t >= 0 && t <= 1 ? t : Infinity;        // hit must lie on this frame's segment
}

// The laser as a vertical sheet: the same test with every point dropped onto the horizontal plane
// (y = 0), so the sphere acts as an infinite vertical column and height no longer matters.
export function segmentColumn(a, b, c, r) {
  return segmentSphere(_a.set(a.x, 0, a.z), _b.set(b.x, 0, b.z), _c.set(c.x, 0, c.z), r);
}

// The ship as a vertical column, for the top view: the sphere–sphere test in the horizontal plane, so a
// rock the ship visibly flies through counts even if it is above or below it.
export function columnsOverlap(c1, r1, c2, r2) {
  return spheresOverlap(_a.set(c1.x, 0, c1.z), r1, _b.set(c2.x, 0, c2.z), r2);
}
