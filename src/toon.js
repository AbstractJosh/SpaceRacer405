// Toon shading (key T). Lighting comes in three flat bands instead of a smooth gradient, plus a hard-edged
// highlight. The thick black outlines are drawn afterwards, in the post-processing pass (effects.js
// createPipeline), from depth jumps in the depth buffer, so every object gets the same pixel width.
// Each lit material keeps its normal pipeline; its outputNode picks that result (`output`) or the toon
// colour by one shared uniform, so switching never recompiles a shader.
import * as THREE from 'three/webgpu';
import {
  output, diffuseColor, normalWorld, positionWorld, cameraPosition, reflect, select, step, uniform, vec3, vec4,
} from 'three/tsl';
import { CONFIG as C } from './config.js';

export const toonOn = uniform(0);                      // key T toggles 0 ⇄ 1

const L = vec3(...new THREE.Vector3(...C.SUN_DIR).normalize().toArray());   // towards the star (S3)

export function toon(material) {
  // diffuseColor = colour × map × instance colour, i.e. what the material would have lit. Clamped,
  // because the hull tint is above 1 (config HULL_TINT).
  const kd = diffuseColor.rgb.saturate();
  const N = normalWorld, V = cameraPosition.sub(positionWorld).normalize();
  const ndl = N.dot(L);
  // Bands: shadow 0.25, half-lit 0.6, lit 1.0 — step() gives hard edges at N·L = 0 and 0.5.
  const light = step(0, ndl).mul(0.35).add(step(0.5, ndl).mul(0.4)).add(0.25);
  const spot = step(0.92, reflect(L.negate(), N).dot(V)).mul(step(0, ndl));   // hard white highlight
  const color = kd.mul(light).add(spot.mul(0.6));
  material.outputNode = select(toonOn.greaterThan(0.5), vec4(color, diffuseColor.a), output);
  return material;
}
