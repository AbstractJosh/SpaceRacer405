// Laser bolts (G4), explosion particles and the post-processing pipeline (3.3).
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, screenSize, smoothstep, max, float, vec2, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { CONFIG as C } from './config.js';
import { segmentSphere, segmentColumn } from './collide.js';
import { canvasTexture } from './world.js';
import { toonOn } from './toon.js';

const FORWARD = new THREE.Vector3(0, 0, -1);

// ---------------------------------------------------------------------------------------------
// Laser: a small pool of bolts. Each bolt is two crossed quads with a soft streak texture.
export class Lasers {
  constructor(scene) {
    // T6 — the texture's alpha channel gives the bolt its soft edges and fading tail.
    const streak = canvasTexture(32, 128, (g, w, h) => {
      const across = g.createLinearGradient(0, 0, w, 0);
      across.addColorStop(0, 'rgba(255,255,255,0)'); across.addColorStop(0.5, 'rgba(255,255,255,1)');
      across.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = across; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';             // multiply alpha by a head → tail fade
      const along = g.createLinearGradient(0, 0, 0, h);
      along.addColorStop(0, 'rgba(0,0,0,1)'); along.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = along; g.fillRect(0, 0, w, h);
    });
    const material = new THREE.MeshBasicNodeMaterial({
      map: streak, color: new THREE.Color(...C.LASER_COLOR).multiplyScalar(3), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const flat = new THREE.PlaneGeometry(0.9, 9).rotateX(-Math.PI / 2);   // lies in XZ, head towards −Z
    const upright = flat.clone().rotateZ(Math.PI / 2);
    this.bolts = Array.from({ length: 16 }, () => {
      const mesh = new THREE.Group().add(new THREE.Mesh(flat, material), new THREE.Mesh(upright, material));
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), travelled: 0, alive: false };
    });
    this._next = new THREE.Vector3();
  }

  // A bolt from `from` flying straight towards `target` (the crosshair); the quads are turned from −Z onto that line.
  fire(from, target) {
    const b = this.bolts.find((b) => !b.alive);
    if (!b) return;
    b.alive = b.mesh.visible = true;
    b.travelled = 0;
    b.pos.copy(from);
    b.dir.subVectors(target, from).normalize();
    b.mesh.position.copy(from);
    b.mesh.quaternion.setFromUnitVectors(FORWARD, b.dir);
  }

  // Move every bolt and test the SEGMENT it covers this frame against every asteroid's sphere.
  // At 500 units/s a bolt moves ~8 units per frame; testing only its position could step over a rock.
  // In the top view (column = true) the bolt hits as a vertical sheet: anything above or below its path
  // counts (segmentColumn), since that view cannot show an asteroid's height. In the chase view the
  // bolt is a sphere moving through 3D space and must really meet the rock (segmentSphere).
  update(dt, field, onHit, column = false) {
    const step = C.BOLT_SPEED * dt, test = column ? segmentColumn : segmentSphere;
    for (const b of this.bolts) {
      if (!b.alive) continue;
      this._next.copy(b.pos).addScaledVector(b.dir, step);
      let first = Infinity, hit = -1;
      field.items.forEach((a, i) => {
        if (!a.alive) return;
        const t = test(b.pos, this._next, a.pos, a.radius + C.BOLT_RADIUS);
        if (t < first) { first = t; hit = i; }                   // keep the nearest asteroid along the path
      });
      b.pos.copy(this._next);
      b.travelled += step;
      if (hit >= 0) onHit(hit);
      if (hit >= 0 || b.travelled > C.BOLT_RANGE) b.alive = b.mesh.visible = false;
      b.mesh.position.copy(b.pos);
    }
  }

  clear() { for (const b of this.bolts) b.alive = b.mesh.visible = false; }
}

// ---------------------------------------------------------------------------------------------
// Particle effects: glowing fragments simulated on the CPU, drawn as one InstancedMesh.
export class Explosions {
  constructor(scene, count = 400) {
    const material = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(8, 3, 0.6) });   // HDR → blooms
    this.mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.parts = Array.from({ length: count }, () => ({
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(), life: 0, span: 1, size: 1,
    }));
    this.next = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
    scene.add(this.mesh);
    this.update(0);
  }

  // Burst of fragments flying out from a destroyed asteroid of the given radius.
  spawn(center, radius, inherit) {
    for (let k = 0; k < 28; k++) {
      const p = this.parts[this.next];
      this.next = (this.next + 1) % this.parts.length;           // ring buffer: oldest fragment is reused
      p.axis.randomDirection();
      p.pos.copy(center).addScaledVector(p.axis, radius * 0.5 * Math.random());
      p.vel.copy(p.axis).multiplyScalar(radius * (1.5 + 4 * Math.random())).add(inherit);
      p.span = p.life = 0.5 + 0.7 * Math.random();
      p.size = radius * (0.12 + 0.2 * Math.random());
    }
  }

  update(dt) {
    this.parts.forEach((p, i) => {
      p.life = Math.max(0, p.life - dt);
      p.pos.addScaledVector(p.vel, dt);
      const s = p.size * p.life / p.span;                        // shrink to nothing over the lifetime
      this._m.compose(p.pos, this._q.setFromAxisAngle(p.axis, p.life * 8), this._s.setScalar(s));
      this.mesh.setMatrixAt(i, this._m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() { for (const p of this.parts) p.life = 0; this.update(0); }
}

// ---------------------------------------------------------------------------------------------
// Multi-pass post-processing. Passes that run every frame:
//   1. scene pass   — the whole scene is rendered into an HDR (half-float) texture, not to the screen
//   2. bloom        — bright-pass (keep what is above the threshold), then a chain of progressively
//                     smaller blurred copies (horizontal + vertical Gaussian each), summed back up
//   3. composite    — scene + bloom, vignette, red flash when the ship is hit
//   4. output       — tone mapping and linear → sRGB, added by RenderPipeline, drawn to the screen
// With toon shading on (key T), step 3 also draws thick black outlines: wherever the depth seen one
// outline-width away (8 directions) jumps by more than 10 % against this pixel's depth, there is an
// object edge, so the pixel is painted black. The width is in screen pixels, so it is the same for the
// ship and a far asteroid; inner edges (a rock in front of another) are outlined too.
export function createPipeline(renderer, scene, camera) {
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const color = scenePass.getTextureNode('output');
  const glow = bloom(color, C.BLOOM.strength, C.BLOOM.radius, C.BLOOM.threshold);

  const hit = uniform(0);                                        // 1 at the moment of a hit, decays to 0
  const edge = screenUV.sub(0.5).length();                       // 0 at the screen centre, ≈ 0.7 in the corners
  const vignette = smoothstep(0.35, 0.85, edge).mul(0.6).oneMinus();
  const flash = vec3(1.2, 0.05, 0.02).mul(hit).mul(smoothstep(0.1, 0.7, edge));

  // Depth → distance through the inverse projection, which is right for perspective, orthographic and the
  // blend between them (cameras.js project). Its z and w rows do not depend on x and y, so (0, 0, depth) does.
  // The uniform holds the camera's own matrix object, so it sees every update.
  const depth = scenePass.getTextureNode('depth'), projInv = uniform(camera.projectionMatrixInverse);
  const viewZ = (uv) => { const v = projInv.mul(vec4(0, 0, depth.sample(uv).r, 1)); return v.z.div(v.w).negate(); };   // distance, > 0
  const step = vec2(C.OUTLINE_PX).div(screenSize), z = viewZ(screenUV);
  let jump = float(0);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    jump = max(jump, viewZ(screenUV.add(step.mul(vec2(dx, dy)))).sub(z).abs().div(z));
  }
  const outline = smoothstep(0.08, 0.12, jump).mul(toonOn).oneMinus();   // 0 on an outline, 1 elsewhere

  pipeline.outputNode = vec4(color.rgb.add(glow.rgb).mul(vignette).mul(outline).add(flash), 1);
  return { pipeline, hit };
}
