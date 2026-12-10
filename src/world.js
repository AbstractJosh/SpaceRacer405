// Textures, sky, star and planet.
import * as THREE from 'three/webgpu';
import {
  positionLocal, normalWorld, normalView, positionViewDirection, screenUV, screenSize, cameraWorldMatrix, equirectUV,
  atan, asin, fract, fwidth, dFdx, dFdy, select, texture, uniform, vec2, vec3, vec4, smoothstep, PI, TWO_PI,
} from 'three/tsl';
import { CONFIG as C } from './config.js';
import { toon } from './toon.js';

// T1 / T5 — load a texture with the right colour space.
// Colour maps are stored sRGB-encoded and must be decoded to linear before lighting (srgb: true).
// Data maps (normal, roughness) already hold linear numbers and must NOT be decoded.
// Mipmaps: generateMipmaps = true and LinearMipmapLinearFilter (trilinear) are set explicitly;
// the GPU picks the level from the screen-space derivatives of the uv: level ≈ log2(texels per pixel).
export async function loadTextures(anisotropy) {
  const loader = new THREE.TextureLoader();
  const load = async (file, { srgb = false, repeat = true } = {}) => {
    const t = await loader.loadAsync(`textures/${file}`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = anisotropy;
    return t;
  };
  const [rockColor, rockNormal, rockRough, hullColor, hullNormal, hullRough, planetDay, planetNight, sky] =
    await Promise.all([
      load('rock_diff.jpg', { srgb: true }), load('rock_nor.jpg'), load('rock_rough.jpg'),
      load('hull_diff.jpg', { srgb: true }), load('hull_nor.jpg'), load('hull_rough.jpg'),
      load('planet_day.jpg', { srgb: true, repeat: false }), load('planet_night.jpg', { srgb: true, repeat: false }),
      load('sky.jpg', { srgb: true, repeat: false }),
    ]);
  return { rockColor, rockNormal, rockRough, hullColor, hullNormal, hullRough, planetDay, planetNight, sky };
}

// A texture painted on a 2D canvas (used for the small glow / alpha textures of T6).
export function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// T3 — sky sphere: an equirectangular star map on the inside of a big sphere. It is re-centred on
// the camera every frame (main.js) and never writes depth, so nothing can ever be "behind" it.
// The sphere only decides WHICH pixels are sky; the colour comes from the direction that pixel looks
// in, computed as for a perspective camera with the current fov. For a perspective camera that is the
// same as the sphere's own direction. The orthographic top view would otherwise see only a 120-unit
// patch of the 15000-unit sphere (a few texels blown up to fill the screen); this way it still shows
// the sky as seen looking down. The map is read with equirectUV, the same mapping three.js uses for
// scene.environment, so reflections line up with the visible sky.
export function createSky(tex) {
  const tanHalf = uniform(1).onRenderUpdate(({ camera }) => Math.tan(camera.fov * Math.PI / 360));
  const ndc = screenUV.mul(2).sub(1);                 // screenUV starts top-left, y down
  const ray = cameraWorldMatrix.mul(vec4(
    ndc.x.mul(tanHalf).mul(screenSize.x.div(screenSize.y)), ndc.y.negate().mul(tanHalf), -1, 0)).xyz.normalize();
  const uv = equirectUV(ray);
  // u jumps 1 → 0 on one meridian; the jump is removed from the derivatives (as for the planet, T2) so the
  // mip level stays right there instead of showing a line.
  const grad = (d) => vec2(d.x.sub(d.x.round()), d.y);
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
  material.colorNode = texture(tex.sky, uv).grad(grad(dFdx(uv)), grad(dFdy(uv))).mul(1.7);   // 1.7 lifts the faint nebula
  const sky = new THREE.Mesh(new THREE.SphereGeometry(C.SKY_RADIUS, 48, 24), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

// Environment mapping (3.3): the same star map, flagged as equirectangular, becomes scene.environment.
// Metallic surfaces (hull, canopy) then reflect the sky.
export function createEnvironment(tex) {
  const env = tex.sky.clone();
  env.mapping = THREE.EquirectangularReflectionMapping;
  return env;
}

// S3 — the star: a directional light plus a visible glowing disc in the same direction.
export function createStar() {
  const dir = new THREE.Vector3(...C.SUN_DIR).normalize();
  const light = new THREE.DirectionalLight(0xfff1dc, C.SUN_INTENSITY);
  light.position.copy(dir).multiplyScalar(100);       // a directional light shines from position towards (0,0,0)
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = vec3(14, 10, 6);               // far above 1 → picked up by bloom
  const disc = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 12), material);
  disc.position.copy(dir).multiplyScalar(9000);
  const group = new THREE.Group();
  group.add(light, disc, new THREE.AmbientLight(0x8899bb, 0.12));   // faint fill so shadow sides are not pure black
  return { group, dir };
}

// T2 — the planet. Its uv is NOT the sphere's built-in uv: it is computed per fragment in TSL from the
// object-space position, so the texture is glued to the planet and turns with it.
export function createPlanet(tex, sunDirection) {
  const sunDir = uniform(sunDirection);
  const seamFix = uniform(1);                         // key M sets this to 0 to show the seam

  // Direction from the planet's centre to this fragment, in object space.
  const d = positionLocal.normalize();
  // Latitude → v. asin(y) ∈ [−π/2, π/2]  →  v ∈ [0, 1].
  const v = asin(d.y).div(PI).add(0.5);
  // Longitude → u. atan(z, −x) ∈ (−π, π]  →  uA ∈ (−0.5, 0.5]. With RepeatWrapping negative u is fine.
  const uA = atan(d.z, d.x.negate()).div(TWO_PI);
  // The seam: uA jumps from +0.5 to −0.5 on one meridian. Between two neighbouring pixels there, u
  // changes by 1, so the GPU believes the whole texture fits in one pixel and samples the smallest
  // mip level → a visible line. Fix: uB is the same mapping but its jump (1 → 0) is on the opposite
  // meridian. Per pixel we take the derivatives from whichever of the two is continuous here and
  // pass them to the sampler explicitly (textureGrad), so the mip level is right everywhere.
  const uB = fract(uA);
  const useB = fwidth(uB).lessThan(fwidth(uA)).and(seamFix.greaterThan(0.5));
  const ddx = vec2(select(useB, dFdx(uB), dFdx(uA)), dFdx(v));
  const ddy = vec2(select(useB, dFdy(uB), dFdy(uA)), dFdy(v));
  const sphUV = vec2(uA, v);
  const day = texture(tex.planetDay, sphUV).grad(ddx, ddy);
  const night = texture(tex.planetNight, sphUV).grad(ddx, ddy);

  // S3 — day/night boundary. N·L > 0 is the lit side; the lit material darkens the rest on its own,
  // and the night-lights texture is added as emission only where N·L is below zero.
  const ndl = normalWorld.dot(sunDir);
  const nightMask = smoothstep(-0.15, 0.1, ndl).oneMinus();
  // Thin atmosphere: a blue rim where the surface is seen at a grazing angle, on the lit side only.
  const rim = normalView.dot(positionViewDirection).saturate().oneMinus().pow(3);
  const atmosphere = vec3(0.25, 0.5, 1.0).mul(rim).mul(smoothstep(-0.2, 0.3, ndl));

  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  material.colorNode = day;
  material.emissiveNode = night.rgb.mul(nightMask).mul(1.2).add(atmosphere);
  toon(material);                                    // key T

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(C.PLANET_RADIUS, 96, 48), material);
  mesh.position.set(0, 0, -(C.ROUTE + C.WIN_FACTOR * C.PLANET_RADIUS));
  mesh.rotation.z = 0.41;                             // axial tilt
  return { mesh, seamFix };
}
