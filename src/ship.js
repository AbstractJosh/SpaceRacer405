// S1 — the ship is modelled in Blender (blender/make_ship.py → public/models/ship.glb) and arrives as a
// scene graph; the object names below are the Blender object names:
//
//   root              (moves through the world, never rotates)
//   ├─ Hull           (banks / pitches when steering)
//   │  ├─ Canopy, Cockpit (camera anchor), Spine, Fin_L/R, Cannon_L/R
//   │  ├─ Engine_M ─ Flame_M
//   │  ├─ Wing_L      (folds up with speed)
//   │  │  └─ Engine_L (pod on the wingtip)
//   │  │     └─ Flame_L   (flickers, stretches with speed)
//   │  └─ Wing_R ─ Engine_R ─ Flame_R
//   └─ reticle        (aiming ring, straight ahead)
//
// root → Hull → Wing → Engine → Flame is five levels: rotating a wing carries its engine and flame.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG as C } from './config.js';
import { canvasTexture } from './world.js';

export async function createShip(tex) {
  const glow = new THREE.Color(...C.GLOW_COLOR);

  // The livery mixes two surfaces, assigned per face in Blender (materials "Metal" and "White").
  // T1 / T4 / T6 — bare metal plates on the UVs unwrapped in Blender: colour (sRGB), normal map and roughness map (both linear).
  const plated = (extra = {}) => new THREE.MeshStandardNodeMaterial({
    map: tex.hullColor, normalMap: tex.hullNormal, roughnessMap: tex.hullRough,
    color: new THREE.Color(...C.HULL_TINT), metalness: 0.8, roughness: 0.75, ...extra,
  });
  // Matte white paint: no metalness, rough everywhere; the normal map still shows the plate seams under the paint.
  const paintMaterial = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(...C.PAINT_COLOR), normalMap: tex.hullNormal, metalness: 0, roughness: 0.9,
  });
  // T6 — emissive map: three bright rings painted on a canvas, wrapped around each engine.
  const rings = canvasTexture(64, 64, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#fff'; for (const y of [10, 30, 50]) g.fillRect(0, y, 64, 5);
  });
  const engineMaterial = plated({ emissiveMap: rings, emissive: glow.clone().multiplyScalar(2.5) });
  // Environment mapping shows best here: a perfect mirror (metalness 1, roughness ≈ 0).
  const glassMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x9fc4ff, metalness: 1, roughness: 0.04 });
  // T6 — alpha from a texture: the flame fades out towards its tip.
  const fade = canvasTexture(8, 64, (g) => {
    const grad = g.createLinearGradient(0, 64, 0, 0);       // canvas bottom = cone base, top = tip
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 8, 64);
  });
  const flameMaterial = new THREE.MeshBasicNodeMaterial({
    map: fade, color: glow.clone().multiplyScalar(2.2), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });

  // The model's materials are only placeholders: each is replaced, by name, with a textured one from above.
  const materials = {
    Metal: plated(), White: paintMaterial, Engine: engineMaterial, Glass: glassMaterial, Flame: flameMaterial,
  };
  const gltf = await new GLTFLoader().loadAsync('models/ship.glb');
  const hull = gltf.scene.getObjectByName('Hull');
  hull.traverse((o) => { if (o.isMesh) o.material = materials[o.material.name]; });
  const root = new THREE.Group();
  root.add(hull);
  const cockpit = hull.getObjectByName('Cockpit');      // an empty placed in Blender; the cockpit camera sits here
  const wings = [['Wing_L', -1], ['Wing_R', 1]].map(([name, side]) => ({ group: hull.getObjectByName(name), side }));
  const flames = ['Flame_L', 'Flame_R', 'Flame_M'].map((name) => hull.getObjectByName(name));

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.1, 32),
    new THREE.MeshBasicNodeMaterial({ color: 0x66ffaa, transparent: true, opacity: 0.55, depthTest: false }));
  reticle.position.z = -70;
  root.add(reticle);

  // Per-frame animation. throttle ∈ [0,1]; sx, sy ∈ [−1,1] are the lateral velocity as a fraction of full steer.
  function animate(time, throttle, sx, sy) {
    hull.rotation.z = -sx * 0.6;                       // bank into the turn
    hull.rotation.y = -sx * 0.15;
    hull.rotation.x = sy * 0.25;                       // nose up when climbing
    for (const { group, side } of wings) group.rotation.z = side * (0.3 * throttle - 0.05);
    flames.forEach((f, i) => {
      const flicker = 1 + 0.15 * Math.sin(time * 45 + i * 2.1);
      f.scale.set(flicker, flicker, (0.5 + 1.2 * throttle) * flicker);
    });
  }

  return { root, hull, cockpit, reticle, animate, vel: new THREE.Vector3() };
}
