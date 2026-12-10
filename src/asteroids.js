// G3 + Instancing (3.3) — the asteroid field is drawn with InstancedMesh: one geometry, one material and
// one draw call for many rocks. What differs per asteroid lives in two per-instance attributes:
//   instanceMatrix (position, rotation, non-uniform scale)  and  instanceColor (tint).
//
// Level of detail (LOD) — the same rock exists at several resolutions (C.ASTEROID_LODS), one InstancedMesh
// each. Every frame each asteroid is put into the level that fits its size on screen, so the many far,
// small rocks cost 80 triangles instead of 500. Three draw calls instead of one, far fewer vertices.
import * as THREE from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG as C } from './config.js';
import { toon } from './toon.js';

const rand = (a, b) => a + Math.random() * (b - a);
// Debug colours for key L, one per level: red = full detail, then green, then blue.
const LOD_TINT = C.ASTEROID_LODS.map((_, i, all) => new THREE.Color().setHSL(i / all.length, 1, 0.5));

// Which level to draw. The size on screen is proportional to radius / distance, so the choice depends on
// distance / radius only: a big rock far away and a small rock nearby get the same level.
export function lodLevel(distance, radius) {
  return C.ASTEROID_LODS.findIndex(([, limit]) => distance / radius < limit);
}

// One lumpy rock: an icosphere whose vertices are pushed in and out along their direction.
// The icosphere comes with one copy of each vertex per face; mergeVertices welds them so that
// computeVertexNormals averages the face normals and the rock is smooth-shaded.
// detail = subdivisions of each icosahedron edge: 20 × (detail + 1)² triangles. The displacement is a
// function of the position only, so every level is the same shape, just sampled more coarsely.
function rockGeometry(detail) {
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, detail));
  const pos = geo.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const r = 1 + 0.2 * Math.sin(3 * p.x + 1) * Math.cos(2.5 * p.y)
                + 0.13 * Math.sin(4 * p.z + 2 * p.y) + 0.06 * Math.sin(9 * p.x + 7 * p.z);
    pos.setXYZ(i, p.x * r, p.y * r, p.z * r);
  }
  geo.computeVertexNormals();
  return geo;
}

export class AsteroidField {
  constructor(tex) {
    // T1 / T4 / T5 — rock colour (sRGB), normal map and roughness map (linear), mipmapped.
    const material = new THREE.MeshStandardNodeMaterial({
      map: tex.rockColor, normalMap: tex.rockNormal, roughnessMap: tex.rockRough, roughness: 1, metalness: 0,
    });
    material.normalScale.set(1.5, 1.5);
    toon(material);                                             // key T
    // One InstancedMesh per level of detail, all with the same material. Each has room for every asteroid;
    // lod.count says how many of its instances are in use this frame.
    this.lods = C.ASTEROID_LODS.map(([detail]) => {
      const lod = new THREE.InstancedMesh(rockGeometry(detail), material, C.ASTEROIDS);
      lod.instanceMatrix.setUsage(THREE.DynamicDrawUsage);       // rewritten every frame
      lod.frustumCulled = false;                                 // instances are spread over the whole route
      lod.setColorAt(0, LOD_TINT[0]);                            // creates instanceColor before the first render
      return lod;
    });
    this.mesh = new THREE.Group().add(...this.lods);             // what the scene gets
    this.showLods = false;                                       // key L: tint every rock by its level
    this.items = Array.from({ length: C.ASTEROIDS }, () => ({
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(), color: new THREE.Color(),
      scale: new THREE.Vector3(), angle: 0, spin: 0, radius: 1, alive: true,
    }));
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this.reset();
  }

  // New random field: spread evenly along the route, random across it.
  reset() {
    const n = this.items.length, z0 = 220, z1 = C.ROUTE - 80;
    this.items.forEach((a, i) => {
      const size = rand(...C.ASTEROID_SIZE);
      a.scale.set(size * rand(0.75, 1.25), size * rand(0.75, 1.25), size * rand(0.75, 1.25));
      a.radius = (a.scale.x + a.scale.y + a.scale.z) / 3;        // bounding sphere ≈ mean radius
      a.pos.set(rand(-C.BOUNDS.x, C.BOUNDS.x), rand(-C.BOUNDS.y, C.BOUNDS.y), -(z0 + (z1 - z0) * (i + Math.random()) / n));
      a.vel.set(0, 0, 0);
      if (Math.random() < C.DRIFT_FRACTION) a.vel.set(rand(-6, 6), rand(-4, 4), rand(-2, 2));
      a.axis.randomDirection();
      a.spin = rand(0.2, 1.3) * (Math.random() < 0.5 ? -1 : 1);
      a.angle = rand(0, Math.PI * 2);
      a.alive = true;
      a.color.setHSL(rand(0.02, 0.12), rand(0.05, 0.45), rand(0.45, 0.95));
    });
  }

  // Drift and tumble: everything moves by speed × dt. Then each living asteroid is written into the next free
  // instance of the level chosen by its distance from `eye` (the camera position); destroyed ones are skipped.
  update(dt, eye) {
    for (const lod of this.lods) lod.count = 0;
    for (const a of this.items) {
      if (!a.alive) continue;
      a.pos.addScaledVector(a.vel, dt);
      if (Math.abs(a.pos.x) > C.BOUNDS.x) a.vel.x = -Math.sign(a.pos.x) * Math.abs(a.vel.x);   // stay in the corridor
      if (Math.abs(a.pos.y) > C.BOUNDS.y) a.vel.y = -Math.sign(a.pos.y) * Math.abs(a.vel.y);
      a.angle += a.spin * dt;
      const level = lodLevel(a.pos.distanceTo(eye), a.radius);
      const lod = this.lods[level], slot = lod.count++;
      lod.setMatrixAt(slot, this._m.compose(a.pos, this._q.setFromAxisAngle(a.axis, a.angle), a.scale));
      lod.setColorAt(slot, this.showLods ? LOD_TINT[level] : a.color);
    }
    for (const lod of this.lods) lod.instanceMatrix.needsUpdate = lod.instanceColor.needsUpdate = true;
  }

  destroy(i) { this.items[i].alive = false; }         // update() no longer gives it an instance
}
