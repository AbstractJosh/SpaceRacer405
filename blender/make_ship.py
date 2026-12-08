# Builds the ship in Blender, saves blender/ship.blend and exports public/models/ship.glb.
#
#   "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --python blender/make_ship.py
#
# Blender axes: +Y is the nose, +X the right wing, +Z up. The glTF exporter turns that into three.js axes
# (nose towards −Z, up +Y). Every part is a "loft": a skin stretched over a row of cross-sections.
# The livery mixes two surfaces: matte white paint ("White") and bare metallic grey ("Metal").
#
# Object hierarchy (this is the scene graph the game animates, S1):
#   Hull ─ Canopy, Cockpit (empty: camera anchor), Spine, Fin_L/R, Cannon_L/R
#        ─ Engine_M ─ Flame_M
#        ─ Wing_L ─ Engine_L ─ Flame_L        (and the same on the right)
import math
import os

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

bpy.ops.wm.read_factory_settings(use_empty=True)
ORIGINS = {}                                   # world-space origin of every object, to place children


def material(name, color, metallic, roughness, emission=0.0):
    """Preview material for Blender. The game replaces materials by NAME with its own textured ones."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*color, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


WHITE = material("White", (0.85, 0.86, 0.88), 0.0, 0.9)      # matte paint
METAL = material("Metal", (0.42, 0.44, 0.47), 1.0, 0.35)     # bare metallic grey
ENGINE = material("Engine", (0.3, 0.32, 0.36), 1.0, 0.4)     # the same metal; the game adds glowing rings
GLASS = material("Glass", (0.05, 0.12, 0.25), 1.0, 0.05)
FLAME = material("Flame", (0.25, 0.75, 1.0), 0.0, 0.5, emission=6.0)


def ring(center, u, v, a, b, count=24, power=2.0):
    """A superellipse |x/a|^p + |y/b|^p = 1 in the plane through `center` spanned by u and v.
    power 2 is an ellipse; higher values make the section boxier."""
    points = []
    for i in range(count):
        t = 2 * math.pi * i / count
        c, s = math.cos(t), math.sin(t)
        x = a * math.copysign(abs(c) ** (2 / power), c)
        y = b * math.copysign(abs(s) ** (2 / power), s)
        points.append(center + u * x + v * y)
    return points


def centroid(points):
    return sum(points, Vector()) / len(points)


def add_object(name, data, parent, origin):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    ORIGINS[name] = Vector(origin)
    if parent:
        obj.parent = parent
        obj.location = ORIGINS[name] - ORIGINS[parent.name]    # location is relative to the parent
    else:
        obj.location = ORIGINS[name]
    return obj


def loft(name, rings, mats, parent=None, origin=(0, 0, 0), uv=(2.0, 0.5), v0=0.0, caps=(True, True), paint=None):
    """Skin a list of rings (same point count each) into a mesh.
    UVs: u runs once around the section × uv[0]; v = v0 + distance along the loft × uv[1].
    mats: one material or a list. paint(r, a) → index into mats for the face in segment r (0 = between the
    first two rings) at angle a around the section (0 = the ring's +u side, π/2 = its +v side).
    End caps take the last material."""
    mats = mats if isinstance(mats, (list, tuple)) else [mats]
    origin = Vector(origin)
    n = len(rings[0])
    centers = [centroid(r) for r in rings]
    dist = [0.0]
    for a, b in zip(centers, centers[1:]):
        dist.append(dist[-1] + (b - a).length)

    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("UVMap")
    verts = [[bm.verts.new(p - origin) for p in r] for r in rings]

    def face(corners, outward, smooth, slot):
        """corners: (vertex, uv) pairs. The winding is flipped if needed so the normal points outward."""
        p = [c[0].co for c in corners]
        if (p[1] - p[0]).cross(p[2] - p[0]).dot(outward) < 0:
            corners = corners[::-1]
        f = bm.faces.new([c[0] for c in corners])
        f.smooth = smooth
        f.material_index = slot
        for loop, c in zip(f.loops, corners):
            loop[layer].uv = c[1]

    for r in range(len(rings) - 1):
        axis = (centers[r] + centers[r + 1]) / 2 - origin
        for i in range(n):
            j = (i + 1) % n
            corners = [
                (verts[r][i], (i / n * uv[0], v0 + dist[r] * uv[1])),
                (verts[r][j], ((i + 1) / n * uv[0], v0 + dist[r] * uv[1])),      # i + 1, not j: no wrap at the seam
                (verts[r + 1][j], ((i + 1) / n * uv[0], v0 + dist[r + 1] * uv[1])),
                (verts[r + 1][i], (i / n * uv[0], v0 + dist[r + 1] * uv[1])),
            ]
            middle = sum((c[0].co for c in corners), Vector()) / 4
            face(corners, middle - axis, True, paint(r, 2 * math.pi * (i + 0.5) / n) if paint else 0)

    # End caps get their own vertices so they stay flat against the smooth-shaded skin.
    for use, r, outward in ((caps[0], 0, centers[0] - centers[1]), (caps[1], -1, centers[-1] - centers[-2])):
        if use:
            face([(bm.verts.new(p - origin), ((p - centers[r]).x, (p - centers[r]).z)) for p in rings[r]],
                 outward, False, len(mats) - 1)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in mats:
        mesh.materials.append(mat)
    return add_object(name, mesh, parent, origin)


def stations(center, u, v, rows, **kw):
    """rows of (offset along Y, half-size along u, half-size along v) → rings centred on `center`."""
    return [ring(center + Y * y, u, v, a, b, **kw) for y, a, b in rows]


# --- fuselage: a long needle nose widening to the wing roots. White on top; the nose cone, the belly and the
#     tail ring are bare metal -------------------------------------------------------------------------------
HULL_ROWS = [  # y, half-width, half-height, z of the centre
    (4.30, 0.03, 0.03, -0.05), (3.90, 0.13, 0.09, -0.04), (3.10, 0.29, 0.19, -0.01), (2.20, 0.46, 0.29, 0.03),
    (1.20, 0.62, 0.39, 0.07), (0.20, 0.78, 0.47, 0.10), (-0.90, 0.84, 0.50, 0.10), (-1.90, 0.74, 0.44, 0.09),
    (-2.60, 0.56, 0.36, 0.07),
]
hull = loft("Hull", [ring(Vector((0, y, z)), X, Z, w, h, count=28, power=2.6) for y, w, h, z in HULL_ROWS],
            [WHITE, METAL], uv=(3.0, 0.5),
            paint=lambda r, a: int(r < 2 or r == len(HULL_ROWS) - 2 or math.sin(a) < -0.3))

# --- canopy: a long, low glass teardrop ---------------------------------------------------------------------
loft("Canopy", [
    ring(Vector((0, y, z)), X, Z, w, h, count=20)
    for y, w, h, z in [
        (2.60, 0.03, 0.03, 0.22), (2.20, 0.20, 0.15, 0.27), (1.50, 0.34, 0.27, 0.34),
        (0.70, 0.40, 0.32, 0.42), (0.00, 0.32, 0.25, 0.48), (-0.50, 0.06, 0.06, 0.50),
    ]
], GLASS, hull)
add_object("Cockpit", None, hull, (0, 1.9, 0.76))            # pilot's eye: the cockpit camera sits here, looking along +Y

# --- dorsal spine: a metal fairing from the canopy to the tail ----------------------------------------------
loft("Spine", [
    ring(Vector((0, y, z)), X, Z, w, h, count=16, power=2.4)
    for y, w, h, z in [
        (-0.15, 0.05, 0.05, 0.50), (-0.60, 0.22, 0.17, 0.52), (-1.40, 0.27, 0.21, 0.50),
        (-2.20, 0.22, 0.17, 0.44), (-2.75, 0.11, 0.08, 0.40),
    ]
], METAL, hull, uv=(1.0, 0.5))

# --- main thruster at the tail ---------------------------------------------------------------------------
tail = Vector((0, -2.55, 0.07))
engine_m = loft("Engine_M", stations(tail, X, Z, [(0.05, 0.50, 0.33), (-0.3, 0.44, 0.31), (-0.6, 0.32, 0.25)], count=20),
                ENGINE, hull, origin=tail, uv=(1.0, 1 / 0.65))
loft("Flame_M", stations(tail - Y * 0.6, X, Z, [(0, 0.26, 0.21), (-0.7, 0.2, 0.17), (-1.5, 0.1, 0.09), (-2.2, 0.01, 0.01)], count=16),
     FLAME, engine_m, origin=tail - Y * 0.6, uv=(1.0, -1 / 2.2), v0=1.0, caps=(False, False))

for s, tag in ((-1, "L"), (1, "R")):
    # --- wing: a short swept delta that carries an engine pod at its tip. White, with metal leading and trailing edges ----
    root = Vector((s * 0.55, -0.5, 0.02))
    wing = loft(f"Wing_{tag}", [
        ring(Vector((s * x, yc, z)), Y, Z, chord / 2, t / 2, count=20, power=2.2)
        for x, chord, yc, t, z in [(0.55, 3.2, -0.5, 0.26, 0.02), (1.5, 2.3, -0.95, 0.18, -0.02), (2.75, 1.5, -1.45, 0.12, -0.08)]
    ], [WHITE, METAL], hull, origin=root, uv=(2.0, 0.5), caps=(False, True),
        paint=lambda r, a: int(abs(math.cos(a)) > 0.6))

    # --- engine pod on the wingtip: white cowl in front, metal (with the glowing rings) behind -----------------
    mid = Vector((s * 3.0, -1.3, -0.08))
    rows = [(1.55, 0.22, 0.22), (1.45, 0.36, 0.36), (0.8, 0.44, 0.44), (-0.4, 0.42, 0.42), (-1.0, 0.34, 0.34), (-1.25, 0.27, 0.27)]
    engine = loft(f"Engine_{tag}", stations(mid, X, Z, rows, count=20), [WHITE, ENGINE], wing, origin=mid, uv=(1.0, 1 / 2.8),
                  paint=lambda r, a: int(r > 1))
    nozzle = mid - Y * 1.25
    loft(f"Flame_{tag}", stations(nozzle, X, Z, [(0, 0.23, 0.23), (-0.6, 0.17, 0.17), (-1.2, 0.08, 0.08), (-1.8, 0.01, 0.01)], count=16),
         FLAME, engine, origin=nozzle, uv=(1.0, -1 / 1.8), v0=1.0, caps=(False, False))

    # --- tail fin, leaning outwards: white with a metal tip -------------------------------------------------
    lean = Vector((s * 0.6, 0, 1)).normalized()
    across = Vector((lean.z, 0, -lean.x))                     # thickness direction, perpendicular to the fin
    base = Vector((s * 0.48, -1.7, 0.36))
    loft(f"Fin_{tag}", [
        ring(base + lean * d + Y * back, Y, across, chord / 2, t / 2, count=16, power=2.2)
        for d, chord, back, t in [(-0.15, 1.5, 0.0, 0.12), (0.65, 1.0, -0.45, 0.08), (1.3, 0.5, -0.95, 0.04)]
    ], [WHITE, METAL], hull, origin=base, uv=(2.0, 0.6), caps=(False, True), paint=lambda r, a: r)

    # --- laser cannon beside the fuselage (main.js fires from its muzzle) --------------------------------------
    muzzle = Vector((s * 0.8, 0, -0.24))
    loft(f"Cannon_{tag}", stations(muzzle, X, Z, [(0.3, 0.1, 0.1), (2.2, 0.1, 0.1), (2.25, 0.065, 0.065), (2.75, 0.065, 0.065)], count=12),
         METAL, hull, origin=muzzle + Y * 0.3, uv=(1.0, 0.5))

os.makedirs(os.path.join(HERE, "..", "public", "models"), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "ship.blend"))
bpy.ops.export_scene.gltf(filepath=os.path.join(HERE, "..", "public", "models", "ship.glb"), export_format="GLB", export_yup=True)
print("SHIP OK:", ", ".join(sorted(o.name for o in bpy.data.objects)))
