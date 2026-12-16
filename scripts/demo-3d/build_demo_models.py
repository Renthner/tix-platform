# SPDX-License-Identifier: AGPL-3.0-only
"""Builds the 3D models of the fictional demo venue "Hafenhalle Lindenhafen".

    blender --background --factory-startup --python scripts/demo-3d/build_demo_models.py

Writes the GLB files and layout.json to packages/core/assets/demo-models/. Everything (geometry
and textures) is generated here from scratch; the venue is invented. See README.md.

All geometry in this file is written in glTF / viewer coordinates: metres, X right, Y up,
+Z towards the back of the hall (and the "front" of a model). `Part.build` converts to Blender's
Z-up system, the exporter converts back.
"""

import hashlib
import json
import math
import os
import shutil
import struct
import sys
import tempfile

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "packages", "core", "assets", "demo-models"))

# ─── Plan → world (the same numbers end up in layout.json) ──────────────────
# Seating plan: packages/core/src/demo/lindenhafen.ts, buildHafenhalle (canvas 1800 x 1260 px).

SCALE_X = 0.02
SCALE_Y = 0.025
OFFSET_X = -18.0
OFFSET_Z = -16.0
BALCONY_FLOOR = 2.7
STAGE_PLAN = (560, 70, 680, 140)  # x, y, width, height
STAGE_HEIGHT = 1.0


def wx(px):
    return px * SCALE_X + OFFSET_X


def wz(py):
    return py * SCALE_Y + OFFSET_Z


# Hall interior.
HALL_X = 14.6  # side walls (plan x 170 / 1630: the exit markers)
HALL_Z0 = wz(30)  # stage back wall
HALL_Z1 = wz(1250)  # rear wall
CEILING = 9.4
WING_Z = -9.0  # angled walls beside the stage start here …
WING_X = 9.0  # … and meet the back wall here

# Balcony.
SLAB = 0.3
STAIR_INNER = 13.05  # side stairs between the balcony seats and the side walls
STAIR_RISERS = 15
STAIR_GOING = 0.30


def balcony_edge_z(x):
    """Front edge of the balcony: 36 plan px (0.9 m) in front of the first balcony row."""
    t = min(1.0, max(0.0, ((x - OFFSET_X) / SCALE_X - 340) / 1120))
    return wz(950 + 100 * t * (1 - t) - 36)


COLUMNS_X = (-10.2, -3.6, 3.6, 10.2)
COLUMN_BEHIND_EDGE = 0.55
COLUMN_RADIUS = 0.11

# ─── Textures (procedural, seeded) ──────────────────────────────────────────

TEX_DIR = tempfile.mkdtemp(prefix="demo3d-tex-")


def rgb(hex_colour):
    h = hex_colour.lstrip("#")
    return np.array([int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)])


def noise(size, cells_x, cells_y, seed):
    """Tileable value noise in 0..1."""
    rng = np.random.default_rng(seed)
    grid = rng.random((cells_y, cells_x))
    ys = np.arange(size) * cells_y / size
    xs = np.arange(size) * cells_x / size
    y0 = ys.astype(int)
    x0 = xs.astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = (fy * fy * (3 - 2 * fy))[:, None]
    fx = (fx * fx * (3 - 2 * fx))[None, :]
    y1 = (y0 + 1) % cells_y
    x1 = (x0 + 1) % cells_x
    a = grid[np.ix_(y0, x0)]
    b = grid[np.ix_(y0, x1)]
    c = grid[np.ix_(y1, x0)]
    d = grid[np.ix_(y1, x1)]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def save_texture(name, pixels, ext):
    """pixels: (h, w, 3) in 0..1, row 0 = bottom (v = 0)."""
    h, w, _ = pixels.shape
    img = bpy.data.images.new("gen_" + name, w, h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(pixels, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(TEX_DIR, name + "." + ext)
    img.filepath_raw = path
    img.file_format = "PNG" if ext == "png" else "JPEG"
    if ext == "png":
        img.save()
    else:
        img.save(quality=86)
    bpy.data.images.remove(img)
    return path


def make_textures():
    t = {}

    # Blue-grey acoustic fabric panels: two panels across, one seam up, soft weave.
    n = 512
    base = rgb("#3b4a5e")
    grain = noise(n, 256, 256, 11) - 0.5
    cloud = noise(n, 6, 6, 12) - 0.5
    px = base[None, None, :] * (1 + 0.16 * grain + 0.10 * cloud)[..., None]
    yy, xx = np.mgrid[0:n, 0:n]
    for col in (0, 1):
        for row in (0,):
            tone = 1.0 + (0.07 if (col + row) % 2 else -0.04)
            mask = (xx // 256 == col)
            px[mask] *= tone
    seam = np.minimum(xx % 256, 255 - xx % 256)
    seam = np.minimum(seam, np.minimum(yy, n - 1 - yy))
    px *= np.where(seam < 3, 0.45, np.where(seam < 7, 1.18, 1.0))[..., None]
    t["panel"] = save_texture("panel", px, "jpg")

    # Warm oak, grain running along v.
    n = 256
    streak = noise(n, 64, 3, 21)
    fine = noise(n, 128, 12, 22)
    wave = noise(n, 8, 4, 23)
    k = 0.55 * streak + 0.3 * fine + 0.15 * wave
    px = rgb("#8a572f")[None, None, :] * (1 - k)[..., None] + rgb("#d29a60")[None, None, :] * k[..., None]
    t["oak"] = save_texture("oak", px, "jpg")

    # Plank floor (stage deck, balcony stairs): planks along u.
    n = 256
    rng = np.random.default_rng(31)
    tones = rng.uniform(0.8, 1.12, 8)
    offsets = rng.integers(0, n, 8)
    yy, xx = np.mgrid[0:n, 0:n]
    plank = yy // 32
    streak = noise(n, 4, 128, 32)
    px = rgb("#6b4429")[None, None, :] * (tones[plank] * (0.85 + 0.3 * streak))[..., None]
    joint = ((xx + offsets[plank]) % n < 2) | (yy % 32 < 2)
    px[joint] *= 0.5
    t["planks"] = save_texture("planks", px, "jpg")

    # Deep harbour-blue carpet with a faint wave weave.
    n = 256
    yy, xx = np.mgrid[0:n, 0:n]
    speck = noise(n, 128, 128, 41) - 0.5
    waves = np.sin(2 * np.pi * (yy / 32.0 + 0.22 * np.sin(2 * np.pi * xx / 128.0)))
    px = rgb("#222c40")[None, None, :] * (1 + 0.30 * speck + 0.07 * waves)[..., None]
    t["carpet"] = save_texture("carpet", px, "jpg")

    # Stage curtain: dark blue velvet.
    n = 256
    streak = noise(n, 48, 2, 51)
    fine = noise(n, 128, 128, 52) - 0.5
    px = rgb("#1b2a52")[None, None, :] * (0.8 + 0.35 * streak + 0.12 * fine)[..., None]
    t["curtain"] = save_texture("curtain", px, "jpg")

    # Porthole view: dusk over an imaginary harbour (sky, low sun, sea, a small lighthouse).
    n = 256
    yy, xx = np.mgrid[0:n, 0:n]
    u = xx / (n - 1)
    v = yy / (n - 1)  # bottom → top
    horizon = 0.42
    px = np.zeros((n, n, 3))
    s = np.clip((v - horizon) / (1 - horizon), 0, 1)[..., None]
    sky = np.where(
        s < 0.4,
        rgb("#ffc27a") + (rgb("#c96f86") - rgb("#ffc27a")) * (s / 0.4),
        rgb("#c96f86") + (rgb("#2c3f78") - rgb("#c96f86")) * np.clip((s - 0.4) / 0.6, 0, 1),
    )
    px[:] = sky
    sun = np.hypot(u - 0.36, v - horizon - 0.09) < 0.085
    px[sun] = rgb("#fff0c4")
    cloud = noise(n, 5, 20, 61)
    px[(cloud > 0.68) & (v > horizon + 0.17) & (v < 0.85)] *= 0.86
    depth = np.clip((horizon - v) / horizon, 0, 1)[..., None]
    sea = rgb("#6d6f94") + (rgb("#15294a") - rgb("#6d6f94")) * depth
    ripple = noise(n, 24, 96, 62)[..., None]
    sea = sea * (0.82 + 0.36 * ripple)
    glint = (np.abs(u - 0.36) < 0.07 * (1.2 - depth[..., 0])) & (ripple[..., 0] > 0.58)
    sea[glint] = rgb("#ffd699")
    below = v < horizon
    px[below] = sea[below]
    # Lighthouse silhouette on a breakwater.
    breakwater = (u > 0.58) & (v > horizon - 0.025) & (v < horizon + 0.02)
    px[breakwater] = rgb("#1d2340")
    half = 0.030 - 0.045 * (v - horizon)
    tower = (np.abs(u - 0.72) < half) & (v >= horizon) & (v < horizon + 0.22)
    px[tower] = rgb("#1d2340")
    lamp = (np.abs(u - 0.72) < 0.018) & (v >= horizon + 0.22) & (v < horizon + 0.255)
    px[lamp] = rgb("#ffe9a8")
    cap = (np.abs(u - 0.72) < 0.025 - (v - horizon - 0.255) * 0.8) & (v >= horizon + 0.255) & (v < horizon + 0.285)
    px[cap] = rgb("#1d2340")
    t["porthole"] = save_texture("porthole", px, "jpg")

    # Woven upholstery (buoy red).
    n = 128
    yy, xx = np.mgrid[0:n, 0:n]
    weave = (((xx // 2) + (yy // 2)) % 2).astype(float) - 0.5
    speck = noise(n, 64, 64, 71) - 0.5
    px = rgb("#a8452f")[None, None, :] * (1 + 0.13 * weave + 0.22 * speck)[..., None]
    t["fabric"] = save_texture("fabric", px, "jpg")

    # Mixing console surface: channel strips with knobs, faders and meters (u across, v away).
    n = 512
    rng = np.random.default_rng(81)
    px = np.zeros((256, n, 3))
    px[:] = rgb("#262a31")
    yy, xx = np.mgrid[0:256, 0:n]
    strips = 24
    w = n / strips
    knob_colours = [rgb("#d8dce2"), rgb("#4fa3d8"), rgb("#e0a33e"), rgb("#c8554d")]
    for i in range(strips):
        cx = (i + 0.5) * w
        px[:, int(i * w) : int(i * w) + 1] = rgb("#141619")
        slot = (np.abs(xx - cx) < 1.2) & (yy > 18) & (yy < 112)
        px[slot] = rgb("#07080a")
        fy = int(rng.integers(34, 96))
        px[(np.abs(xx - cx) < 6) & (np.abs(yy - fy) < 5)] = rgb("#e6e8ec")
        px[(np.abs(xx - cx) < 6) & (np.abs(yy - fy) < 1)] = rgb("#30343b")
        for k, ky in enumerate((134, 156, 178)):
            px[np.hypot(xx - cx, yy - ky) < 6] = knob_colours[(k + i // 8) % 4]
        level = int(rng.integers(3, 9))
        for led in range(9):
            col = rgb("#46d36a") if led < 6 else rgb("#f0b83c") if led < 8 else rgb("#e24b3e")
            if led >= level:
                col = col * 0.25
            px[(np.abs(xx - cx) < 3) & (np.abs(yy - (198 + led * 6)) < 2)] = col
    t["console"] = save_texture("console", px, "png")

    # Screen content: abstract level bars, no text.
    n = 128
    rng = np.random.default_rng(91)
    px = np.zeros((64, n, 3))
    px[:] = rgb("#0d1626")
    for i in range(20):
        h = int(rng.integers(8, 52))
        x0 = 4 + i * 6
        px[6 : 6 + h, x0 : x0 + 4] = rgb("#35c9c0")
        px[6 + h : 8 + h, x0 : x0 + 4] = rgb("#e8f6f4")
    t["screen"] = save_texture("screen", px, "png")
    return t


# ─── Materials ──────────────────────────────────────────────────────────────


def linear(c):
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


# key → (colour, roughness, metallic, texture, tile size in metres, emissive)
MATERIALS = {
    "panel": ("#ffffff", 0.95, 0.0, "panel", (2.4, 2.4), False),
    "oak": ("#ffffff", 0.55, 0.0, "oak", (0.8, 1.6), False),
    "oak_dark": ("#8c7264", 0.6, 0.0, "oak", (0.8, 1.6), False),
    "walnut": ("#a58673", 0.45, 0.0, "oak", (0.8, 1.6), False),
    "planks": ("#ffffff", 0.5, 0.0, "planks", (2.0, 1.2), False),
    "carpet": ("#ffffff", 1.0, 0.0, "carpet", (2.0, 2.0), False),
    "curtain": ("#ffffff", 0.9, 0.0, "curtain", (1.6, 3.2), False),
    "porthole": ("#ffffff", 1.0, 0.0, "porthole", None, True),
    "fabric": ("#ffffff", 0.92, 0.0, "fabric", (0.2, 0.2), False),
    "console": ("#ffffff", 0.45, 0.2, "console", None, False),
    "screen": ("#ffffff", 0.4, 0.0, "screen", None, True),
    "ceiling": ("#171d29", 0.95, 0.0, None, None, False),
    "slate": ("#27303f", 0.85, 0.0, None, None, False),
    "black": ("#15161a", 0.7, 0.0, None, None, False),
    "grille": ("#2b2d33", 0.55, 0.5, None, None, False),
    "metal": ("#3a3f47", 0.4, 0.85, None, None, False),
    "chrome": ("#c9ced6", 0.25, 0.9, None, None, False),
    "brass": ("#c39a52", 0.3, 0.85, None, None, False),
    "brass_dark": ("#8f6f38", 0.35, 0.85, None, None, False),
    "steel_paint": ("#506074", 0.5, 0.4, None, None, False),
    "shell_red": ("#7d1f2b", 0.25, 0.3, None, None, False),
    "skin_white": ("#e9e4d8", 0.6, 0.0, None, None, False),
    "ivory": ("#f2f0ea", 0.35, 0.0, None, None, False),
    "sunburst": ("#b4652a", 0.25, 0.1, None, None, False),
    "rug": ("#4a2630", 1.0, 0.0, None, None, False),
    "warm_light": ("#ffd9a0", 0.5, 0.0, None, None, True),
    "teal_light": ("#3fd0c4", 0.5, 0.0, None, None, True),
    "exit_light": ("#37c871", 0.5, 0.0, None, None, True),
}

_textures = {}
_materials = {}


def material(key):
    if key in _materials:
        return _materials[key]
    colour, rough, metal, tex, _, emissive = MATERIALS[key]
    m = bpy.data.materials.new(key)
    if not m.node_tree:
        m.use_nodes = True
    m.use_backface_culling = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    c = linear(rgb(colour).tolist()) + [1.0]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    base = [0.0, 0.0, 0.0, 1.0] if emissive else c
    bsdf.inputs["Base Color"].default_value = base
    node = None
    if tex:
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(_textures[tex])
        node.image.name = tex
    if emissive:
        bsdf.inputs["Emission Strength"].default_value = 1.0
        if node:
            m.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Emission Color"])
        else:
            bsdf.inputs["Emission Color"].default_value = c
    elif node:
        if colour.lower() == "#ffffff":
            m.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
        else:
            mix = m.node_tree.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            m.node_tree.links.new(node.outputs["Color"], mix.inputs[6])
            mix.inputs[7].default_value = c
            m.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    _materials[key] = m
    return m


# ─── Mesh builder ───────────────────────────────────────────────────────────


def v_add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def v_sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def v_norm(a):
    length = math.sqrt(v_dot(a, a)) or 1.0
    return v_mul(a, 1 / length)


def newell(points):
    x = y = z = 0.0
    for i, p in enumerate(points):
        q = points[(i + 1) % len(points)]
        x += (p[1] - q[1]) * (p[2] + q[2])
        y += (p[2] - q[2]) * (p[0] + q[0])
        z += (p[0] - q[0]) * (p[1] + q[1])
    return (x, y, z)


class Part:
    """One mesh object; each material becomes one glTF primitive."""

    def __init__(self, name):
        self.name = name
        self.faces = []  # (points, material, uvs, smooth)

    def face(self, points, mat, facing, uv=None, smooth=False):
        """`facing`: roughly the wanted normal; the winding is fixed up to match."""
        points = [tuple(float(c) for c in p) for p in points]
        normal = newell(points)
        if v_dot(normal, facing) < 0:
            points = points[::-1]
            uv = uv[::-1] if uv else None
            normal = v_mul(normal, -1)
        if uv is None:
            tile = MATERIALS[mat][4] or (1.0, 1.0)
            ax = max(range(3), key=lambda i: abs(normal[i]))
            if ax == 1:
                uv = [(p[0] / tile[0], -p[2] / tile[1]) for p in points]
            elif ax == 0:
                s = -1 if normal[0] > 0 else 1
                uv = [(s * p[2] / tile[0], p[1] / tile[1]) for p in points]
            else:
                s = 1 if normal[2] > 0 else -1
                uv = [(s * p[0] / tile[0], p[1] / tile[1]) for p in points]
        self.faces.append((points, mat, uv, smooth))

    def box(self, centre, size, mat, yaw=0.0, skip=(), mats=None):
        """Axis box turned by `yaw` (radians) about its centre. skip: faces '+x', '-y', …"""
        c, s = math.cos(yaw), math.sin(yaw)
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2

        def at(x, y, z):
            return (centre[0] + c * x + s * z, centre[1] + y, centre[2] - s * x + c * z)

        def direction(x, y, z):
            return (c * x + s * z, y, -s * x + c * z)

        faces = {
            "+x": ([(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], (1, 0, 0)),
            "-x": ([(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], (-1, 0, 0)),
            "+y": ([(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], (0, 1, 0)),
            "-y": ([(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], (0, -1, 0)),
            "+z": ([(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], (0, 0, 1)),
            "-z": ([(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], (0, 0, -1)),
        }
        for key, (pts, normal) in faces.items():
            if key in skip:
                continue
            m = (mats or {}).get(key, mat)
            self.face([at(*p) for p in pts], m, direction(*normal))

    def prism(self, outline, y0, y1, mat, top=None, bottom=True, sides=True):
        """Vertical extrusion of an XZ outline."""
        cx = sum(p[0] for p in outline) / len(outline)
        cz = sum(p[1] for p in outline) / len(outline)
        self.face([(x, y1, z) for x, z in outline], top or mat, (0, 1, 0))
        if bottom:
            self.face([(x, y0, z) for x, z in outline], mat, (0, -1, 0))
        if sides:
            for i, (x, z) in enumerate(outline):
                x2, z2 = outline[(i + 1) % len(outline)]
                out = ((x + x2) / 2 - cx, 0, (z + z2) / 2 - cz)
                self.face([(x, y0, z), (x2, y0, z2), (x2, y1, z2), (x, y1, z)], mat, out)

    def tube(self, a, b, radius, mat, segments=8, radius2=None, caps=True, smooth=True):
        axis = v_norm(v_sub(b, a))
        helper = (0, 1, 0) if abs(axis[1]) < 0.9 else (1, 0, 0)
        u = v_norm(v_cross(axis, helper))
        w = v_cross(axis, u)
        r2 = radius if radius2 is None else radius2

        def ring(p, r):
            return [
                v_add(p, v_add(v_mul(u, r * math.cos(2 * math.pi * i / segments)), v_mul(w, r * math.sin(2 * math.pi * i / segments))))
                for i in range(segments)
            ]

        low, high = ring(a, radius), ring(b, r2)
        for i in range(segments):
            j = (i + 1) % segments
            mid = v_sub(v_mul(v_add(low[i], low[j]), 0.5), a)
            self.face([low[i], low[j], high[j], high[i]], mat, mid, smooth=smooth)
        if caps:
            self.face(low, mat, v_mul(axis, -1))
            self.face(high, mat, axis)

    def soft_box(self, centre, size, mat, nu=16, nv=8, power=0.3, tilt=0.0):
        """Rounded cushion (superellipsoid); `tilt` leans it about X (radians, top towards -Z)."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2

        def sp(x, p):
            return math.copysign(abs(x) ** p, x)

        def at(i, j):
            u = 2 * math.pi * (i % nu) / nu + math.pi / nu
            v = -math.pi / 2 + math.pi * j / nv
            x = hx * sp(math.cos(v), power) * sp(math.cos(u), power)
            y = hy * sp(math.sin(v), power)
            z = hz * sp(math.cos(v), power) * sp(math.sin(u), power)
            c, s = math.cos(tilt), math.sin(tilt)
            y, z = y * c + z * s, -y * s + z * c
            return (centre[0] + x, centre[1] + y, centre[2] + z)

        for j in range(nv):
            for i in range(nu):
                pts = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
                if j == 0:
                    pts = [pts[0], pts[2], pts[3]]
                elif j == nv - 1:
                    pts = [pts[0], pts[1], pts[2]]
                mid = v_sub(v_mul((sum(p[0] for p in pts), sum(p[1] for p in pts), sum(p[2] for p in pts)), 1 / len(pts)), centre)
                self.face(pts, mat, mid, smooth=True)

    def build(self):
        verts, polys, uvs, mats, smooth = [], [], [], [], []
        slots = []
        welded = {}
        for points, mat, uv, is_smooth in self.faces:
            if mat not in slots:
                slots.append(mat)
            indices = []
            for p in points:
                key = (mat, round(p[0], 5), round(p[1], 5), round(p[2], 5)) if is_smooth else None
                if key is not None and key in welded:
                    indices.append(welded[key])
                    continue
                verts.append((p[0], -p[2], p[1]))
                if key is not None:
                    welded[key] = len(verts) - 1
                indices.append(len(verts) - 1)
            polys.append(indices)
            uvs.extend(uv)
            mats.append(slots.index(mat))
            smooth.append(is_smooth)
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(verts, [], polys)
        layer = mesh.uv_layers.new(name="UVMap")
        for i, item in enumerate(layer.uv):
            item.vector = uvs[i]
        for key in slots:
            mesh.materials.append(material(key))
        for i, poly in enumerate(mesh.polygons):
            poly.material_index = mats[i]
            poly.use_smooth = smooth[i]
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ─── Hall ───────────────────────────────────────────────────────────────────


class Wall:
    """Flat, inward-facing wall: u along the wall, y up, d = distance into the room.

    Every face points into the room, so the wall disappears when seen from outside (overview).
    """

    def __init__(self, name, start, end, inward):
        self.part = Part(name)
        self.start = start
        self.length = math.hypot(end[0] - start[0], end[1] - start[1])
        self.dir = ((end[0] - start[0]) / self.length, (end[1] - start[1]) / self.length)
        n = (-self.dir[1], self.dir[0])
        if n[0] * inward[0] + n[1] * inward[1] < 0:
            n = (-n[0], -n[1])
        self.n = n

    def p(self, u, y, d=0.0):
        return (
            self.start[0] + self.dir[0] * u + self.n[0] * d,
            y,
            self.start[1] + self.dir[1] * u + self.n[1] * d,
        )

    def normal(self):
        return (self.n[0], 0, self.n[1])

    def rect(self, u0, u1, y0, y1, mat, d=0.0, uv=None):
        self.part.face(
            [self.p(u0, y0, d), self.p(u1, y0, d), self.p(u1, y1, d), self.p(u0, y1, d)],
            mat,
            self.normal(),
            uv=uv,
        )

    def slats(self, u0, u1, y0, y1, mat="oak", width=0.07, pitch=0.14, d=0.06):
        count = max(1, int((u1 - u0 + (pitch - width)) / pitch))
        start = (u0 + u1) / 2 - (count * pitch - (pitch - width)) / 2
        for i in range(count):
            a = start + i * pitch
            self.rect(a, a + width, y0, y1, mat, d)

    def disc(self, u, y, r, mat, d, segments=24, mapped=False):
        pts, uv = [], []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            pts.append(self.p(u + r * math.cos(a), y + r * math.sin(a), d))
            uv.append((math.cos(a), math.sin(a)))
        if mapped:
            # Screen right, as seen from inside the room, is (up x normal).
            right = v_cross((0, 1, 0), self.normal())
            flip = 1 if v_dot(right, (self.dir[0], 0, self.dir[1])) > 0 else -1
            uv = [(0.5 + 0.5 * c * flip, 0.5 + 0.5 * s) for c, s in uv]
            self.part.face(pts, mat, self.normal(), uv=uv)
        else:
            self.part.face(pts, mat, self.normal())

    def ring(self, u, y, r0, r1, mat, d0, d1, segments=24):
        """Annulus from radius r0 (depth d0) to r1 (depth d1)."""
        for i in range(segments):
            a = 2 * math.pi * i / segments
            b = 2 * math.pi * (i + 1) / segments
            self.part.face(
                [
                    self.p(u + r0 * math.cos(a), y + r0 * math.sin(a), d0),
                    self.p(u + r1 * math.cos(a), y + r1 * math.sin(a), d1),
                    self.p(u + r1 * math.cos(b), y + r1 * math.sin(b), d1),
                    self.p(u + r0 * math.cos(b), y + r0 * math.sin(b), d0),
                ],
                mat,
                self.normal(),
            )

    def porthole(self, u, y, r=0.62):
        self.disc(u, y, r + 0.22, "slate", 0.02)
        self.disc(u, y, r, "porthole", 0.035, mapped=True)
        self.ring(u, y, r, r + 0.07, "brass", 0.07, 0.078)
        self.ring(u, y, r + 0.07, r + 0.17, "brass_dark", 0.078, 0.07)
        for i in range(8):
            a = 2 * math.pi * (i + 0.5) / 8
            self.disc(u + (r + 0.09) * math.cos(a), y + (r + 0.09) * math.sin(a), 0.028, "chrome", 0.082, 8)
        # Glazing cross.
        self.rect(u - 0.015, u + 0.015, y - r, y + r, "brass", 0.05)
        self.rect(u - r, u + r, y - 0.015, y + 0.015, "brass", 0.052)

    def door(self, u, floor, width=1.8, height=2.15, sign=True):
        a, b = u - width / 2, u + width / 2
        self.rect(a - 0.14, b + 0.14, floor, floor + height + 0.14, "oak", 0.07)
        for left, right, window in ((a, u - 0.01, (a + u) / 2), (u + 0.01, b, (b + u) / 2)):
            self.rect(left, right, floor + 0.02, floor + height, "steel_paint", 0.085)
            if right - left > 0.6:
                self.disc(window, floor + 1.55, 0.2, "brass", 0.092, 16)
                self.disc(window, floor + 1.55, 0.15, "porthole", 0.096, 16, mapped=True)
        self.rect(u - 0.12, u - 0.08, floor + 0.9, floor + 1.35, "chrome", 0.1)
        self.rect(u + 0.08, u + 0.12, floor + 0.9, floor + 1.35, "chrome", 0.1)
        if sign:
            self.rect(u - 0.3, u + 0.3, floor + height + 0.2, floor + height + 0.38, "exit_light", 0.08)

    def sconce(self, u, y):
        self.rect(u - 0.09, u + 0.09, y - 0.28, y + 0.28, "brass", 0.075)
        self.rect(u - 0.05, u + 0.05, y - 0.24, y + 0.24, "warm_light", 0.082)


def side_wall(side):
    """side: -1 left, +1 right. u runs from the wing joint towards the back."""
    x = side * HALL_X
    w = Wall("wall_left" if side < 0 else "wall_right", (x, WING_Z), (x, HALL_Z1), (-side, 0))

    def u(z):
        return z - WING_Z

    w.rect(0, w.length, 0, CEILING, "panel")
    w.rect(0, w.length, 0, 1.1, "oak_dark", 0.03)
    w.rect(0, w.length, 1.1, 1.18, "brass", 0.05)
    w.rect(0, w.length, 7.22, 7.34, "slate", 0.08)
    w.rect(0, w.length, 7.18, 7.22, "teal_light", 0.085)
    exit_z = wz(560)
    for z, half in ((-7.9, 0.8), (-4.1, 0.75), (0.1, 0.75), (4.0, 1.0), (8.0, 1.0), (12.8, 1.6)):
        w.slats(u(z - half), u(z + half), 1.2, 7.1)
    for z in (-6.0, 2.0, 6.0, 10.0):
        w.porthole(u(z), 5.0)
    w.door(u(exit_z), 0.0)
    for z in (-7.9, -4.1, 0.1):
        w.sconce(u(z), 2.5)
    for z in (8.0, 14.4):
        w.sconce(u(z), BALCONY_FLOOR + 1.9)
    if side > 0:
        # WC door and lift (ground floor and balcony) behind the "WC" / "Lift" markers.
        w.door(u(10.4), 0.0, width=1.0, height=2.1, sign=False)
        for floor in (0.0, BALCONY_FLOOR):
            a, b = u(11.7), u(13.2)
            top = floor + 2.15
            w.rect(a - 0.1, b + 0.1, floor, top + 0.1, "brass", 0.07)
            w.rect(a, (a + b) / 2 - 0.01, floor + 0.01, top, "chrome", 0.085)
            w.rect((a + b) / 2 + 0.01, b, floor + 0.01, top, "chrome", 0.085)
            w.rect((a + b) / 2 - 0.12, (a + b) / 2 + 0.12, top + 0.14, top + 0.22, "warm_light", 0.085)
    else:
        # Bar back wall: shelves with bottles under a warm light strip.
        a, b = u(9.9), u(13.2)
        w.rect(a, b, 0.0, 2.3, "slate", 0.075)
        for shelf in (1.15, 1.6):
            w.rect(a + 0.1, b - 0.1, shelf, shelf + 0.05, "oak", 0.095)
            k = a + 0.25
            i = 0
            while k < b - 0.25:
                mat = ("brass", "teal_light", "shell_red", "chrome")[i % 4]
                w.rect(k, k + 0.08, shelf + 0.05, shelf + 0.32, mat, 0.09)
                k += 0.22
                i += 1
        w.rect(a + 0.1, b - 0.1, 2.18, 2.23, "warm_light", 0.095)
    return w.part


def wing_wall(side):
    start = (side * WING_X, HALL_Z0)
    end = (side * HALL_X, WING_Z)
    w = Wall("wing_left" if side < 0 else "wing_right", start, end, (-side, 1))
    length = w.length
    w.rect(0, length, 0, CEILING, "panel")
    w.rect(0, length, 0, 1.1, "oak_dark", 0.03)
    w.rect(0, length, 1.1, 1.18, "brass", 0.05)
    # Slats of rising height: a wooden swell towards the stage.
    count = int((length - 0.5) / 0.16)
    for i in range(count):
        a = 0.25 + i * 0.16
        t = i / max(1, count - 1)
        near_stage = t  # u starts at the stage end
        top = 7.0 - 2.4 * near_stage - 0.55 * math.sin(t * math.pi * 3)
        w.rect(a, a + 0.09, 1.2, top, "oak", 0.07)
    w.rect(0, length, 7.22, 7.34, "slate", 0.08)
    w.rect(0, length, 7.18, 7.22, "teal_light", 0.085)
    return w.part


def back_wall():
    """Rear wall behind the balcony, faces the stage (-Z)."""
    w = Wall("wall_rear", (-HALL_X, HALL_Z1), (HALL_X, HALL_Z1), (0, -1))

    def u(x):
        return x + HALL_X

    w.rect(0, w.length, 0, CEILING, "panel")
    w.rect(0, w.length, 0, 1.1, "oak_dark", 0.03)
    for x0, x1 in ((-14.2, -13.0), (-9.6, -8.4), (-5.2, -1.4), (1.4, 5.2), (8.4, 9.6), (13.0, 14.2)):
        w.slats(u(x0), u(x1), BALCONY_FLOOR + 0.05, 6.9)
    # Entrance doors under the balcony (plan x 330 / 1470) and the balcony doors.
    for px in (330, 1470):
        w.door(u(wx(px)), 0.0, width=2.0)
        w.door(u(wx(px)), BALCONY_FLOOR, width=1.8)
    w.porthole(u(0), 5.3, 0.62)
    w.porthole(u(-6.9), 5.3, 0.5)
    w.porthole(u(6.9), 5.3, 0.5)
    for x in (-8.0, 0.0, 8.0):
        w.sconce(u(x), BALCONY_FLOOR + 1.2)
    # Cloakroom opening with hanging coats.
    a, b = u(-8.4), u(-4.6)
    w.rect(a, b, 0.0, 2.25, "oak", 0.04)
    w.rect(a + 0.1, b - 0.1, 0.1, 2.15, "black", 0.05)
    w.rect(a + 0.1, b - 0.1, 1.85, 1.9, "chrome", 0.07)
    k = a + 0.25
    i = 0
    while k < b - 0.4:
        w.rect(k, k + 0.2, 0.9 + 0.1 * (i % 3), 1.83, ("steel_paint", "rug", "slate", "shell_red")[i % 4], 0.065)
        k += 0.27
        i += 1
    return w.part


def stage_wall():
    """Behind the stage: dark wall, pleated curtain and a wave of wooden fins."""
    w = Wall("wall_stage", (-WING_X, HALL_Z0), (WING_X, HALL_Z0), (0, 1))
    w.rect(0, w.length, 0, CEILING, "black")
    part = w.part
    folds = 36
    steps = 4
    n = folds * steps
    points = []
    for i in range(n + 1):
        x = -WING_X + 2 * WING_X * i / n
        z = HALL_Z0 + 0.22 + 0.13 * math.sin(2 * math.pi * i / steps)
        points.append((x, z))
    for i in range(n):
        (x0, z0), (x1, z1) = points[i], points[i + 1]
        part.face(
            [(x0, 0, z0), (x1, 0, z1), (x1, 8.0, z1), (x0, 8.0, z0)],
            "curtain",
            (0, 0, 1),
            uv=[(i / 16, 0), ((i + 1) / 16, 0), ((i + 1) / 16, 2.5), (i / 16, 2.5)],
            smooth=True,
        )
    # Valance.
    w.rect(0, w.length, 7.9, 8.5, "slate", 0.45)
    w.rect(0, w.length, 7.9, 7.96, "brass", 0.46)
    # Wave fins: abstract harbour swell with a teal light line below the crest.
    fins = 61
    for i in range(fins):
        x = -7.2 + 14.4 * i / (fins - 1)
        t = i / (fins - 1)
        crest = 5.55 + 0.75 * math.sin(t * math.pi * 3.2) * (0.55 + 0.45 * t)
        foot = 4.0 + 0.45 * math.sin(t * math.pi * 2.3 + 1.3)
        z = HALL_Z0 + 0.52
        part.box((x, (crest + foot) / 2, z), (0.09, crest - foot, 0.1), "oak", skip=("-z",))
        part.box((x, foot - 0.14, z), (0.09, 0.06, 0.1), "teal_light", skip=("-z",))
    return part


def floor_part():
    p = Part("floor")
    outline = [
        (-WING_X, HALL_Z0),
        (WING_X, HALL_Z0),
        (HALL_X, WING_Z),
        (HALL_X, HALL_Z1),
        (-HALL_X, HALL_Z1),
        (-HALL_X, WING_Z),
    ]
    p.face([(x, 0, z) for x, z in outline], "carpet", (0, 1, 0))

    def quad_point(r, t):
        y = 300 + r * 36
        half = 360 + r * 17
        p0, p1, p2 = (900 - half, y), (900, y + 70), (900 + half, y)
        return tuple((1 - t) ** 2 * p0[i] + 2 * (1 - t) * t * p1[i] + t**2 * p2[i] for i in (0, 1))

    # Wooden aisle runners between the three stalls blocks, with small floor lights.
    for t in (0.31, 0.69):
        path = [quad_point(r, t) for r in (-0.9,) + tuple(range(14)) + (14.2,)]
        pts = [(wx(x), wz(y)) for x, y in path]
        for i in range(len(pts) - 1):
            (x0, z0), (x1, z1) = pts[i], pts[i + 1]
            p.face(
                [(x0 - 0.45, 0.006, z0), (x0 + 0.45, 0.006, z0), (x1 + 0.45, 0.006, z1), (x1 - 0.45, 0.006, z1)],
                "planks",
                (0, 1, 0),
            )
            for side in (-0.45, 0.45):
                mx, mz = (x0 + x1) / 2 + side, (z0 + z1) / 2
                p.face(
                    [(mx - 0.025, 0.011, mz - 0.08), (mx + 0.025, 0.011, mz - 0.08), (mx + 0.025, 0.011, mz + 0.08), (mx - 0.025, 0.011, mz + 0.08)],
                    "warm_light",
                    (0, 1, 0),
                )
    return p


def edge_points():
    xs = [-HALL_X, -STAIR_INNER, wx(340)]
    xs += [wx(340 + 1120 * i / 20) for i in range(1, 20)]
    xs += [wx(1460), STAIR_INNER, HALL_X]
    return [(x, balcony_edge_z(x)) for x in xs]


def balcony_parts():
    slab = Part("balcony_slab")
    edge = edge_points()
    top = BALCONY_FLOOR
    under = BALCONY_FLOOR - SLAB
    for (x0, z0), (x1, z1) in zip(edge, edge[1:]):
        slab.face([(x0, top, z0), (x1, top, z1), (x1, top, HALL_Z1), (x0, top, HALL_Z1)], "carpet", (0, 1, 0))
        slab.face([(x0, under, z0), (x1, under, z1), (x1, under, HALL_Z1), (x0, under, HALL_Z1)], "ceiling", (0, -1, 0))
        # Fascia: oak band, brass lip and a teal light line.
        for y0, y1, mat, d in (
            (under, top, "oak", 0.0),
            (top - 0.05, top, "brass", 0.015),
            (under + 0.05, under + 0.09, "teal_light", 0.012),
        ):
            slab.face([(x0, y0, z0 - d), (x1, y0, z1 - d), (x1, y1, z1 - d), (x0, y1, z0 - d)], mat, (0, 0, -1))
    # Downlights under the balcony.
    for x in (-12.4, -8.8, -5.3, -1.8, 1.8, 5.3, 8.8, 12.4):
        for z in (9.2, 12.0, 14.3):
            slab.face(
                [(x + 0.14 * math.cos(i * math.pi / 4), under - 0.004, z + 0.14 * math.sin(i * math.pi / 4)) for i in range(8)],
                "warm_light",
                (0, -1, 0),
            )

    columns = Part("balcony_columns")
    for x in COLUMNS_X:
        z = balcony_edge_z(x) + COLUMN_BEHIND_EDGE
        columns.tube((x, 0, z), (x, under, z), COLUMN_RADIUS, "steel_paint", 12, caps=False)
        columns.tube((x, 0, z), (x, 0.12, z), 0.17, "brass", 12)
        columns.tube((x, under - 0.14, z), (x, under, z), 0.12, "brass", 12, radius2=0.2)

    # Open railing: slim posts, oak handrail, two steel cables.
    rail = Part("balcony_rail")
    inner = [(x, balcony_edge_z(x) + 0.06) for x, _ in edge_points() if abs(x) <= STAIR_INNER]
    height = 0.76
    for (x0, z0), (x1, z1) in zip(inner, inner[1:]):
        for y, r, mat in ((height, 0.024, "oak"), (0.52, 0.005, "chrome"), (0.27, 0.005, "chrome")):
            rail.tube((x0, top + y, z0), (x1, top + y, z1), r, mat, 6, caps=False)
        count = max(1, math.ceil(math.hypot(x1 - x0, z1 - z0) / 1.3))
        for i in range(count):
            t = i / count
            x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
            rail.tube((x, top, z), (x, top + height, z), 0.012, "metal", 6, caps=False)
    for x, z in (inner[0], inner[-1]):
        rail.tube((x, top, z), (x, top + height, z), 0.03, "metal", 6)

    stairs = Part("balcony_stairs")
    rise = BALCONY_FLOOR / STAIR_RISERS
    z_top = balcony_edge_z(HALL_X)
    z_start = z_top - (STAIR_RISERS - 1) * STAIR_GOING
    for side in (-1, 1):
        cx = side * (STAIR_INNER + HALL_X) / 2
        width = HALL_X - STAIR_INNER
        for k in range(STAIR_RISERS - 1):
            h = (k + 1) * rise
            z = z_start + (k + 0.5) * STAIR_GOING
            stairs.box((cx, h / 2, z), (width, h, STAIR_GOING), "slate", skip=("-y", "+z"), mats={"+y": "planks"})
            stairs.box((cx, h - 0.02, z - STAIR_GOING / 2 - 0.006), (width, 0.035, 0.012), "brass", skip=("+z",))
        x = side * (STAIR_INNER + 0.05)
        a = (x, rise + 0.9, z_start + STAIR_GOING / 2)
        b = (x, BALCONY_FLOOR + 0.76, z_top + 0.06)
        stairs.tube(a, b, 0.032, "oak", 6)
        for k in (0, 3, 6, 9, 12):
            z = z_start + (k + 0.5) * STAIR_GOING
            y = (k + 1) * rise
            t = (z - a[2]) / (b[2] - a[2])
            stairs.tube((x, y, z), (x, a[1] + (b[1] - a[1]) * t, z), 0.018, "metal", 6, caps=False)

    bar = Part("bar_counter")
    bar.box((-13.45, 0.53, 11.55), (0.55, 1.06, 3.2), "oak_dark", skip=("-y",))
    bar.box((-13.43, 1.09, 11.55), (0.68, 0.06, 3.32), "oak")
    bar.box((-13.165, 0.14, 11.55), (0.02, 0.05, 3.1), "teal_light", skip=("-x",))
    return [slab, columns, rail, stairs, bar]


def ceiling_parts():
    """Everything above 70 % of the hall height: hidden by the viewer's overview."""
    ceiling = Part("ceiling")
    outline = [
        (-WING_X, HALL_Z0),
        (WING_X, HALL_Z0),
        (HALL_X, WING_Z),
        (HALL_X, HALL_Z1),
        (-HALL_X, HALL_Z1),
        (-HALL_X, WING_Z),
    ]
    ceiling.face([(x, CEILING, z) for x, z in outline], "ceiling", (0, -1, 0))

    trusses = Part("trusses")
    for z in (-8.0, -2.5, 3.0, 8.5, 13.2):
        for y in (8.55, 9.05):
            trusses.tube((-HALL_X, y, z), (HALL_X, y, z), 0.05, "metal", 6, caps=False, smooth=False)
        n = 28
        for i in range(n):
            x0 = -HALL_X + 2 * HALL_X * i / n
            x1 = -HALL_X + 2 * HALL_X * (i + 1) / n
            ya, yb = (8.55, 9.05) if i % 2 == 0 else (9.05, 8.55)
            trusses.tube((x0, ya, z), (x1, yb, z), 0.022, "metal", 4, caps=False, smooth=False)

    # Wave-shaped timber reflectors over the stalls.
    clouds = Part("acoustic_clouds")
    for index, z in enumerate((-5.4, 0.2, 5.8)):
        n = 28
        half = 8.6 - index * 0.2
        def at(i):
            x = -half + 2 * half * i / n
            return x, 7.65 + 0.22 * math.sin(i / n * math.pi * 3 + index)
        for i in range(n):
            (x0, y0), (x1, y1) = at(i), at(i + 1)
            clouds.face([(x0, y0, z - 0.9), (x1, y1, z - 0.9), (x1, y1, z + 0.9), (x0, y0, z + 0.9)], "oak", (0, -1, 0), smooth=True)
            clouds.face([(x0, y0 + 0.07, z - 0.9), (x1, y1 + 0.07, z - 0.9), (x1, y1 + 0.07, z + 0.9), (x0, y0 + 0.07, z + 0.9)], "slate", (0, 1, 0))
            for dz, out in ((-0.9, -1), (0.9, 1)):
                clouds.face([(x0, y0, z + dz), (x1, y1, z + dz), (x1, y1 + 0.07, z + dz), (x0, y0 + 0.07, z + dz)], "brass", (0, 0, out))
        for x in (-half + 1.2, 0.0, half - 1.2):
            clouds.tube((x, 7.9, z), (x, CEILING, z), 0.012, "metal", 4, caps=False)

    lamps = Part("ceiling_lights")
    for z in (-9.8, -4.0, 1.6, 7.2, 12.2):
        for x in (-12.0, -7.2, -2.4, 2.4, 7.2, 12.0):
            if abs(x) > 10 and z < WING_Z:
                continue
            lamps.tube((x, CEILING - 0.12, z), (x, CEILING, z), 0.24, "metal", 12, caps=False)
            lamps.face(
                [(x + 0.2 * math.cos(i * math.pi / 6), CEILING - 0.11, z + 0.2 * math.sin(i * math.pi / 6)) for i in range(12)],
                "warm_light",
                (0, -1, 0),
            )

    rig = Part("lighting_rig")
    z = -10.2
    for y, dz in ((7.3, -0.18), (7.3, 0.18), (7.65, 0.0)):
        rig.tube((-8.2, y, z + dz), (8.2, y, z + dz), 0.04, "chrome", 6, caps=False)
    for i in range(20):
        x0 = -8.2 + 16.4 * i / 20
        x1 = -8.2 + 16.4 * (i + 1) / 20
        a = (x0, 7.3, z - 0.18) if i % 2 == 0 else (x0, 7.65, z)
        b = (x1, 7.65, z) if i % 2 == 0 else (x1, 7.3, z - 0.18)
        rig.tube(a, b, 0.018, "chrome", 4, caps=False)
    for x in (-7.8, 7.8):
        rig.tube((x, 7.65, z), (x, CEILING, z), 0.02, "metal", 4, caps=False)
    for i, x in enumerate((-6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6)):
        a = (x, 7.2, z)
        b = (x, 6.86, z - 0.3)
        rig.tube(a, b, 0.12, "black", 10, radius2=0.17, caps=False)
        axis = v_norm(v_sub(b, a))
        centre = v_add(a, v_mul(v_sub(b, a), 0.97))
        u = (1, 0, 0)
        w = v_cross(axis, u)
        rig.face(
            [v_add(centre, v_add(v_mul(u, 0.15 * math.cos(k * math.pi / 5)), v_mul(w, 0.15 * math.sin(k * math.pi / 5)))) for k in range(10)],
            "teal_light" if i % 2 else "warm_light",
            axis,
        )
        rig.face(
            [v_add(a, v_add(v_mul(u, 0.12 * math.cos(k * math.pi / 5)), v_mul(w, 0.12 * math.sin(k * math.pi / 5)))) for k in range(10)],
            "black",
            v_mul(axis, -1),
        )
    return [ceiling, trusses, clouds, lamps, rig]


def build_hall():
    return [
        floor_part(),
        side_wall(-1),
        side_wall(1),
        wing_wall(-1),
        wing_wall(1),
        back_wall(),
        stage_wall(),
        *balcony_parts(),
        *ceiling_parts(),
    ]


# ─── Chair ──────────────────────────────────────────────────────────────────


def build_chair():
    """Buoy-red cushions on a curved walnut shell and two slim blade legs; 0.49 m wide, seat
    height 0.45 m."""
    p = Part("chair")
    # Seat cushion: top at 0.45 m. The back cushion rises above the shell (headrest).
    p.soft_box((0, 0.405, 0.045), (0.405, 0.09, 0.41), "fabric", 16, 8, 0.35)
    p.soft_box((0, 0.69, -0.17), (0.40, 0.45, 0.085), "fabric", 16, 8, 0.42, tilt=0.12)

    # Backrest shell with a softly arched edge; wraps slightly around the cushion.
    n = 10

    def shell(i, y_kind, back):
        t = i / n
        x = -0.212 + 0.424 * t
        crown = 0.79 + 0.045 * math.sin(math.pi * t)
        y = 0.34 if y_kind == 0 else crown
        wrap = 0.035 * (2 * t - 1) ** 2
        lean = -(y - 0.34) * 0.12
        z = -0.188 + wrap + lean - (0.022 if back else 0.0)
        return (x, y, z)

    wood = "walnut"
    for i in range(n):
        p.face([shell(i, 0, True), shell(i + 1, 0, True), shell(i + 1, 1, True), shell(i, 1, True)], wood, (0, 0, -1), smooth=True)
        p.face([shell(i, 0, False), shell(i + 1, 0, False), shell(i + 1, 1, False), shell(i, 1, False)], wood, (0, 0, 1), smooth=True)
        p.face([shell(i, 1, False), shell(i + 1, 1, False), shell(i + 1, 1, True), shell(i, 1, True)], "brass", (0, 1, 0))
        p.face([shell(i, 0, False), shell(i + 1, 0, False), shell(i + 1, 0, True), shell(i, 0, True)], wood, (0, -1, 0))
    for i, side in ((0, -1), (n, 1)):
        p.face([shell(i, 0, False), shell(i, 0, True), shell(i, 1, True), shell(i, 1, False)], wood, (side, 0, 0))

    # Blade legs with floor plate and oak armrests (outer width 0.49 m).
    for side in (-1, 1):
        x = side * 0.224
        blade = [(-0.15, 0.0), (0.02, 0.0), (0.09, 0.61), (-0.13, 0.61)]  # (z, y)
        for dx, out in ((-0.012, -1), (0.012, 1)):
            p.face([(x + dx, y, z) for z, y in blade], "metal", (out, 0, 0))
        for k in range(4):
            (z0, y0), (z1, y1) = blade[k], blade[(k + 1) % 4]
            mid = (0, (y0 + y1) / 2 - 0.3, (z0 + z1) / 2 + 0.04)
            p.face([(x - 0.012, y0, z0), (x - 0.012, y1, z1), (x + 0.012, y1, z1), (x + 0.012, y0, z0)], "metal", mid)
        p.box((x, 0.01, -0.04), (0.042, 0.02, 0.32), "metal", skip=("-y",))
        p.soft_box((side * 0.222, 0.63, 0.0), (0.046, 0.042, 0.36), "oak", 8, 4, 0.45)
    p.box((0, 0.335, 0.0), (0.43, 0.045, 0.09), "metal", skip=("+x", "-x"))
    return [p]


# ─── Stage and equipment ────────────────────────────────────────────────────
# Models are centred on their origin (x/z), stand on y = 0 and face +Z (towards the audience;
# the mixing desk faces the stage: its operator stands at -Z).


def build_stage():
    w = STAGE_PLAN[2] * SCALE_X
    d = STAGE_PLAN[3] * SCALE_Y
    h = STAGE_HEIGHT
    p = Part("stage")
    p.box((0, h - 0.03, 0), (w, 0.06, d), "oak_dark", skip=("+y",))
    p.face([(-w / 2, h, d / 2), (w / 2, h, d / 2), (w / 2, h, -d / 2), (-w / 2, h, -d / 2)], "planks", (0, 1, 0))
    # Recessed black skirt on all sides with an oak fin front.
    p.box((0, (h - 0.06) / 2, -0.05), (w - 0.1, h - 0.06, d - 0.2), "black", skip=("-y", "+y"))
    fins = 90
    for i in range(fins):
        x = -w / 2 + 0.09 + (w - 0.18) * i / (fins - 1)
        height = 0.62 + 0.18 * math.sin(i / (fins - 1) * math.pi * 6)
        p.box((x, height / 2, d / 2 - 0.13), (0.06, height, 0.03), "oak", skip=("-y", "-z"))
    p.box((0, h - 0.08, d / 2 - 0.05), (w - 0.1, 0.025, 0.02), "warm_light", skip=("+y", "-z"))
    p.box((0, h - 0.02, d / 2 + 0.0), (w, 0.04, 0.012), "brass", skip=("-z",))
    return [p]


def build_pa():
    """Floor-standing stack: subwoofer and three tops."""
    p = Part("pa_speaker")
    p.box((0, 0.42, 0), (0.9, 0.8, 0.7), "black")
    p.box((0, 0.42, 0.352), (0.82, 0.7, 0.012), "grille", skip=("-z",))
    p.box((0, 0.01, 0), (0.8, 0.02, 0.6), "metal", skip=("-y",))
    for i in range(3):
        y = 1.07 + i * 0.47
        p.box((0, y, 0), (0.7, 0.45, 0.5), "black")
        p.box((0, y, 0.252), (0.64, 0.39, 0.01), "grille", skip=("-z",))
        p.tube((-0.17, y, 0.255), (-0.17, y, 0.268), 0.13, "black", 14, radius2=0.11)
        p.tube((-0.17, y, 0.265), (-0.17, y, 0.29), 0.04, "chrome", 10, radius2=0.015)
        p.box((0.16, y, 0.262), (0.22, 0.1, 0.012), "metal", skip=("-z",))
    p.box((0.3, 0.1, 0.362), (0.1, 0.025, 0.006), "teal_light", skip=("-z",))
    return [p]


def build_desk():
    """Front-of-house desk. Operator at -Z, looking towards +Z (the stage)."""
    p = Part("mixing_desk")
    width = 2.0
    for side in (-1, 1):
        x = side * (width / 2 + 0.04)
        p.box((x, 0.5, 0), (0.08, 1.0, 0.9), "oak", skip=("-y",))
    p.box((0, 0.47, 0.38), (width, 0.82, 0.05), "oak_dark")
    p.box((0, 0.78, 0.0), (width, 0.06, 0.8), "black")
    # Sloped control surface: low at the operator, higher towards the far edge.
    x0, x1 = -0.92, 0.92
    a, b = (-0.33, 0.84), (0.2, 0.97)  # (z, y)
    p.face(
        [(x0, a[1], a[0]), (x1, a[1], a[0]), (x1, b[1], b[0]), (x0, b[1], b[0])],
        "console",
        (0, 1, -0.2),
        uv=[(1, 0), (0, 0), (0, 1), (1, 1)],
    )
    p.face([(x0, 0.81, a[0]), (x1, 0.81, a[0]), (x1, a[1], a[0]), (x0, a[1], a[0])], "metal", (0, 0, -1))
    p.face([(x0, 0.81, b[0]), (x1, 0.81, b[0]), (x1, b[1], b[0]), (x0, b[1], b[0])], "metal", (0, 0, 1))
    for x in (x0, x1):
        p.face([(x, 0.81, a[0]), (x, a[1], a[0]), (x, b[1], b[0]), (x, 0.81, b[0])], "metal", (x, 0, 0))
    p.box((0, 0.815, -0.39), (width, 0.035, 0.09), "oak")
    # Two screens facing the operator.
    for x in (-0.48, 0.48):
        p.box((x, 1.05, 0.31), (0.05, 0.16, 0.05), "metal")
        p.box((x, 1.24, 0.3), (0.62, 0.36, 0.035), "black")
        p.face(
            [(x - 0.29, 1.08, 0.281), (x + 0.29, 1.08, 0.281), (x + 0.29, 1.4, 0.281), (x - 0.29, 1.4, 0.281)],
            "screen",
            (0, 0, -1),
            uv=[(1, 0), (0, 0), (0, 1), (1, 1)],
        )
    # Equipment rack under the desk.
    p.box((0.62, 0.36, 0.05), (0.55, 0.68, 0.55), "black")
    for i in range(5):
        y = 0.12 + i * 0.12
        p.box((0.62, y, -0.228), (0.5, 0.09, 0.008), "grille", skip=("+z",))
        p.box((0.46 + 0.03 * i, y, -0.234), (0.025, 0.012, 0.004), "teal_light" if i % 2 else "exit_light", skip=("+z",))
    p.tube((0, 0.97, 0.12), (-0.02, 1.2, 0.02), 0.006, "metal", 6)
    p.tube((-0.02, 1.2, 0.02), (-0.02, 1.21, -0.02), 0.025, "warm_light", 8)
    return [p]


def drum(p, centre, radius, depth, axis=(0, 1, 0), shell="shell_red"):
    a = v_sub(centre, v_mul(axis, depth / 2))
    b = v_add(centre, v_mul(axis, depth / 2))
    p.tube(a, b, radius, shell, 18, caps=False)
    for end, sign in ((a, -1), (b, 1)):
        p.tube(v_sub(end, v_mul(axis, 0.012)), v_add(end, v_mul(axis, 0.012)), radius * 1.03, "chrome", 18, caps=False)
        p.tube(v_add(end, v_mul(axis, sign * 0.002)), v_add(end, v_mul(axis, sign * 0.008)), radius * 0.97, "skin_white", 18)


def stand(p, x, z, top, spread=0.24, tilt=0.0):
    p.tube((x, 0.14, z), (x, top, z), 0.012, "chrome", 6)
    for i in range(3):
        a = 2 * math.pi * i / 3 + tilt
        p.tube((x, 0.2, z), (x + spread * math.cos(a), 0.012, z + spread * math.sin(a)), 0.011, "chrome", 5)


def build_drumkit():
    p = Part("drumkit")
    p.box((0, 0.006, 0), (2.1, 0.012, 1.6), "rug", skip=("-y",))
    # Bass drum with a plain harbour-wave emblem on the front head.
    drum(p, (0, 0.33, 0.22), 0.30, 0.42, (0, 0, 1))
    for k, r in enumerate((0.19, 0.12)):
        pts = [(-r + 2 * r * i / 12, 0.33 - 0.06 * k + 0.035 * math.sin(i / 12 * math.pi * 3), 0.442 + 0.001 * k) for i in range(13)]
        for a, b in zip(pts, pts[1:]):
            p.tube(a, b, 0.012, "teal_light", 5, caps=False)
    for side in (-1, 1):
        p.tube((side * 0.24, 0.22, 0.38), (side * 0.38, 0.012, 0.52), 0.012, "chrome", 6)
    drum(p, (-0.19, 0.78, 0.08), 0.14, 0.18)
    drum(p, (0.19, 0.78, 0.08), 0.15, 0.2)
    p.tube((0, 0.6, 0.12), (-0.12, 0.7, 0.09), 0.014, "chrome", 6)
    p.tube((0, 0.6, 0.12), (0.12, 0.7, 0.09), 0.014, "chrome", 6)
    drum(p, (0.58, 0.43, -0.18), 0.2, 0.36)  # floor tom
    for i in range(3):
        a = 2 * math.pi * i / 3
        p.tube((0.58 + 0.19 * math.cos(a), 0.45, -0.18 + 0.19 * math.sin(a)), (0.58 + 0.23 * math.cos(a), 0.012, -0.18 + 0.23 * math.sin(a)), 0.01, "chrome", 5)
    drum(p, (-0.5, 0.62, -0.17), 0.17, 0.13, shell="chrome")  # snare
    stand(p, -0.5, -0.17, 0.55, 0.2)
    # Hi-hat and two cymbals.
    stand(p, -0.82, -0.12, 0.93, 0.18, 0.5)
    for y in (0.88, 0.91):
        p.tube((-0.82, y, -0.12), (-0.82, y + 0.008, -0.12), 0.17, "brass", 18, radius2=0.155)
    for x, y, z in ((-0.66, 1.28, 0.33), (0.68, 1.18, 0.24)):
        stand(p, x, z, y, 0.22, 0.3)
        p.tube((x, y, z), (x, y + 0.035, z - 0.012), 0.23, "brass", 20, radius2=0.03)
    # Stool.
    stand(p, 0.02, -0.55, 0.47, 0.2, 1.2)
    p.tube((0.02, 0.47, -0.55), (0.02, 0.55, -0.55), 0.16, "black", 18)
    return [p]


def build_keyboard():
    """Stage piano on an X stand; the player stands at -Z."""
    p = Part("keyboard")
    for x in (-0.42, 0.42):
        p.tube((x, 0.015, -0.22), (x, 0.84, 0.17), 0.016, "metal", 6)
        p.tube((x, 0.015, 0.22), (x, 0.84, -0.17), 0.016, "metal", 6)
        p.box((x, 0.015, 0), (0.05, 0.03, 0.5), "metal", skip=("-y",))
    p.tube((-0.42, 0.43, 0), (0.42, 0.43, 0), 0.016, "metal", 6)
    p.box((0, 0.9, 0), (1.34, 0.11, 0.36), "black")
    for side in (-1, 1):
        p.box((side * 0.69, 0.91, 0), (0.045, 0.14, 0.38), "oak")
    keys = 36
    width = 1.22
    for i in range(keys):
        x = -width / 2 + width * (i + 0.5) / keys
        p.box((x, 0.962, -0.075), (width / keys - 0.004, 0.016, 0.17), "ivory", skip=("-y",))
        if i % 7 in (0, 1, 3, 4, 5) and i < keys - 1:
            p.box((x + width / keys / 2, 0.976, -0.04), (0.02, 0.018, 0.1), "black", skip=("-y",))
    p.box((0, 0.962, 0.11), (1.22, 0.015, 0.1), "metal", skip=("-y",))
    for i in range(8):
        p.tube((-0.52 + i * 0.07, 0.965, 0.11), (-0.52 + i * 0.07, 0.99, 0.11), 0.016, "chrome", 8)
    p.face([(0.1, 0.972, 0.075), (0.4, 0.972, 0.075), (0.4, 0.972, 0.145), (0.1, 0.972, 0.145)], "screen", (0, 1, 0), uv=[(1, 0), (0, 0), (0, 1), (1, 1)])
    p.box((0, 0.9, 0.182), (0.9, 0.02, 0.005), "teal_light", skip=("-z",))
    return [p]


def build_mic_stand():
    p = Part("mic_stand")
    for i in range(3):
        a = 2 * math.pi * i / 3 + math.pi / 2
        p.tube((0, 0.1, 0), (0.24 * math.cos(a), 0.012, 0.24 * math.sin(a)), 0.012, "black", 6)
    p.tube((0, 0.08, 0), (0, 1.38, 0), 0.012, "chrome", 8)
    p.tube((0, 0.95, 0), (0, 1.02, 0), 0.022, "black", 8)
    p.tube((0, 1.38, 0), (0, 1.52, -0.17), 0.009, "black", 6)
    p.tube((0, 1.515, -0.15), (0, 1.55, -0.24), 0.018, "black", 10)
    p.soft_box((0, 1.563, -0.27), (0.065, 0.065, 0.07), "chrome", 10, 6, 0.9)
    p.box((0, 0.006, 0), (0.05, 0.012, 0.05), "black", skip=("-y",))
    return [p]


def build_guitar_stand():
    """Electric guitar of an own, simple design on an A-frame stand."""
    p = Part("guitar_stand")
    lean = 0.18  # the neck leans back (-Z)

    def at(x, y, depth):
        return (x, y, 0.06 - (y - 0.15) * lean + depth)

    outline = [(-0.08, 0.15), (0.08, 0.15), (0.165, 0.22), (0.17, 0.31), (0.11, 0.38), (0.135, 0.47), (0.095, 0.52), (0.045, 0.46), (-0.045, 0.46), (-0.11, 0.56), (-0.15, 0.49), (-0.115, 0.38), (-0.17, 0.30), (-0.16, 0.21)]
    front = [at(x, y, 0.025) for x, y in outline]
    back = [at(x, y, -0.025) for x, y in outline]
    p.face(front, "sunburst", (0, 0.2, 1))
    p.face(back, "oak_dark", (0, -0.2, -1))
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        mid = ((outline[i][0] + outline[j][0]) / 2, (outline[i][1] + outline[j][1]) / 2 - 0.33, 0)
        p.face([front[i], front[j], back[j], back[i]], "ivory", mid)
    p.face([at(x, y, 0.028) for x, y in ((-0.06, 0.2), (0.09, 0.22), (0.07, 0.4), (-0.045, 0.42), (-0.09, 0.3))], "black", (0, 0.2, 1))
    for y in (0.27, 0.36):
        p.box(at(0, y, 0.034), (0.085, 0.022, 0.012), "chrome")
    p.tube(at(0, 0.44, 0.022), at(0, 1.0, 0.022), 0.022, "oak_dark", 8)
    p.tube(at(0, 1.0, 0.022), at(0.012, 1.13, 0.022), 0.034, "sunburst", 6)
    for i in range(3):
        for side in (-1, 1):
            p.tube(at(side * 0.03, 1.03 + i * 0.035, 0.022), at(side * 0.058, 1.03 + i * 0.035, 0.022), 0.008, "chrome", 5)
    for x in (-0.012, 0.0, 0.012):
        p.tube(at(x, 0.23, 0.047), at(x, 1.0, 0.047), 0.0015, "chrome", 3, caps=False)
    # Stand.
    for side in (-1, 1):
        p.tube((0, 0.55, -0.07), (side * 0.2, 0.012, 0.19), 0.012, "black", 6)
        p.box((side * 0.2, 0.008, 0.19), (0.04, 0.016, 0.04), "black", skip=("-y",))
        p.tube((side * 0.1, 0.13, 0.0), (side * 0.1, 0.14, 0.13), 0.016, "black", 6)
        p.tube((side * 0.1, 0.14, 0.13), (side * 0.1, 0.2, 0.14), 0.012, "black", 6)
    p.tube((-0.1, 0.13, 0.0), (0.1, 0.13, 0.0), 0.012, "black", 6)
    p.tube((0, 0.55, -0.07), (0, 0.012, -0.24), 0.012, "black", 6)
    p.tube((0, 0.55, -0.07), (0, 0.66, -0.06), 0.012, "black", 6)
    return [p]


def build_monitor():
    """Floor monitor wedge; the grille faces -Z (towards the musician) and up."""
    p = Part("stage_monitor")
    w = 0.3
    profile = [(-0.24, 0.0), (0.22, 0.0), (0.22, 0.3), (0.06, 0.32), (-0.24, 0.07)]  # (z, y)
    for x in (-w, w):
        p.face([(x, y, z) for z, y in profile], "black", (x, 0, 0))
    for i in range(len(profile)):
        (z0, y0), (z1, y1) = profile[i], profile[(i + 1) % len(profile)]
        mid = (0, (y0 + y1) / 2 - 0.14, (z0 + z1) / 2)
        p.face([(-w, y0, z0), (w, y0, z0), (w, y1, z1), (-w, y1, z1)], "black", mid)
    # Grille just above the sloped face.
    n = v_norm((0, 0.30, -0.25))
    corners = [(-w + 0.04, 0.095, -0.21), (w - 0.04, 0.095, -0.21), (w - 0.04, 0.3, 0.035), (-w + 0.04, 0.3, 0.035)]
    p.face([v_add(c, v_mul(n, 0.006)) for c in corners], "grille", n)
    return [p]


# ─── Layout (used by the demo seed) ─────────────────────────────────────────

# key, model file, label EN, label DE, world centre (x, z), base height, yaw (degrees, three.js),
# hidden in the 2D shop chart.
PLACEMENTS = [
    ("stage", "stage.glb", "Stage deck", "Bühnenpodest", (wx(900), wz(140)), 0.0, 0, True),
    ("pa_left", "pa_speaker.glb", "PA left", "PA links", (-7.7, -11.2), 0.0, 8, True),
    ("pa_right", "pa_speaker.glb", "PA right", "PA rechts", (7.7, -11.2), 0.0, -8, True),
    ("drumkit", "drumkit.glb", "Drum kit", "Schlagzeug", (0.0, -13.2), STAGE_HEIGHT, 0, True),
    ("keyboard", "keyboard.glb", "Keyboard", "Keyboard", (3.6, -12.4), STAGE_HEIGHT, -25, True),
    ("guitar", "guitar_stand.glb", "Guitar", "Gitarre", (-3.9, -12.6), STAGE_HEIGHT, 20, True),
    ("guitar_2", "guitar_stand.glb", "Second guitar", "Zweite Gitarre", (-2.5, -13.1), STAGE_HEIGHT, 8, True),
    ("mic_centre", "mic_stand.glb", "Vocal microphone", "Gesangsmikrofon", (0.0, -11.62), STAGE_HEIGHT, 0, True),
    ("mic_left", "mic_stand.glb", "Microphone left", "Mikrofon links", (-3.0, -11.82), STAGE_HEIGHT, 12, True),
    ("mic_right", "mic_stand.glb", "Microphone right", "Mikrofon rechts", (3.2, -11.72), STAGE_HEIGHT, -12, True),
    ("monitor_centre", "stage_monitor.glb", "Stage monitor", "Bühnenmonitor", (0.0, -11.04), STAGE_HEIGHT, 0, True),
    ("monitor_left", "stage_monitor.glb", "Stage monitor left", "Bühnenmonitor links", (-3.0, -11.14), STAGE_HEIGHT, 12, True),
    ("monitor_right", "stage_monitor.glb", "Stage monitor right", "Bühnenmonitor rechts", (3.2, -11.12), STAGE_HEIGHT, -12, True),
    # Yaw 180: the desk's +Z (its far side) looks towards the stage.
    ("mixing_desk", "mixing_desk.glb", "Sound desk", "Mischpult", (0.0, wz(858)), 0.0, 180, False),
]


def layout(boxes):
    lights_min, lights_max = boxes["stage_lights.glb"]
    lights_size = [lights_max[i] - lights_min[i] for i in range(3)]
    objects = []
    for key, file, label, label_de, (cx, cz), base, yaw, hidden in PLACEMENTS:
        (mn, mx) = boxes[file]
        # Footprint centred on the model origin.
        width_m = 2 * max(abs(mn[0]), abs(mx[0]))
        depth_m = 2 * max(abs(mn[2]), abs(mx[2]))
        pcx = (cx - OFFSET_X) / SCALE_X
        pcy = (cz - OFFSET_Z) / SCALE_Y
        # The viewer turns the element's "plan up" (world -Z, i.e. yaw 180) by yawOffsetDeg; the
        # footprint itself stays unrotated.
        offset = (yaw - 180 + 180) % 360 - 180
        offset = 180 if offset == -180 else offset
        width = math.ceil(width_m / SCALE_X * 10) / 10
        height = math.ceil(depth_m / SCALE_Y * 10) / 10
        objects.append(
            {
                "key": key,
                "file": file,
                "label": {"en": label, "de": label_de},
                "x": round(pcx - width / 2, 2),
                "y": round(pcy - height / 2, 2),
                "width": width,
                "height": height,
                "rotation": 0,
                "baseMetres": base,
                "scale": 1,
                "yawOffsetDeg": offset,
                "hiddenInShop2d": hidden,
            }
        )
    mapping = {"scaleX": SCALE_X, "scaleY": SCALE_Y, "rotation": 0, "offsetX": OFFSET_X, "offsetZ": OFFSET_Z}
    stairs = [
        {
            "key": key,
            "x": x,
            "y": STAGE_PLAN[1] + STAGE_PLAN[3],
            "width": 60,
            "height": 44,
            "rotation": 0,
            "riseMetres": STAGE_HEIGHT,
            "stepCount": 4,
            "baseMetres": 0,
            "color3d": "#3a2a22",
            "treadColor3d": "#8a5c38",
            "hiddenInShop2d": True,
        }
        for key, x in (("stage_steps_left", 590), ("stage_steps_right", 1150))
    ]
    return {
        "version": 1,
        "hall": "hall.glb",
        "chair": "chair.glb",
        "view3d": {
            "unitScale": 1,
            "modelTransform": {"x": 0, "y": 0, "z": 0, "rotY": 0},
            "eyeHeight": 1.2,
            "fov": {"enabled": True, "base": 65, "referenceDistance": 3.3, "narrowingPerMetre": 2.4, "min": 25, "max": 90},
            "lookAt": {"x": 0, "y": 1.9, "z": round(wz(140), 3)},
            "planToWorld": {
                "default": {**mapping, "floorY": 0},
                # Replaces the default for that section (no merge). `section` is the section key of
                # buildHafenhalle; the seed puts the section's id there.
                "sections": [{"section": "balcony", **mapping, "floorY": BALCONY_FLOOR}],
            },
            # Dimmer built-in light so that the lamp beams and halos show.
            "baseLight": 0.7,
            "props": [
                {
                    "id": "stage_lights",
                    "file": "stage_lights.glb",
                    "label": "Stage lights",
                    "kind": "model",
                    # A model prop is fitted to its size; the file's own bounding box keeps it 1:1.
                    "size": {"w": round(lights_size[0], 3), "h": round(lights_size[1], 3), "d": round(lights_size[2], 3)},
                    "position": {"x": 0, "y": 0, "z": 0},
                    "rotY": 0,
                    "scale": 1,
                    "color": "#6b7280",
                }
            ],
            "seatStyle": {"scale": 1, "yOffset": 0, "rotYOffset": 0, "tint": None},
        },
        "objects": objects,
        "stairs": stairs,
    }


# ─── Stage lights (pure Python glTF writer, no Blender) ─────────────────────
# A truss over the stage with eight lamps and two beams over the audience. It shows the light
# effects of the 3D view (material extras `effect`: beam / glow / halo, see docs/guides/SEAT-VIEW-3D.md)
# and real spot lights. Written directly as GLB because Blender's exporter does not produce them.

TRUSS_Y = 6.6
TRUSS_Z = wz(70) + 3.0  # above the front part of the stage (the stage deck starts at plan y 70)
TRUSS_X = 6.4
LAMP_COLOURS = {
    "amber": (1.0, 0.42, 0.06),
    "blue": (0.08, 0.28, 1.0),
    "magenta": (1.0, 0.06, 0.50),
    "white": (1.0, 0.82, 0.62),
}
TRUSS_LAMPS = ["amber", "blue", "magenta", "white", "white", "magenta", "blue", "amber"]
HALL_BOX = ((-HALL_X + 0.1, 0.0, HALL_Z0 + 0.1), (HALL_X - 0.1, CEILING - 0.1, HALL_Z1 - 0.1))


def stage_hit(origin, d):
    """Distance along `d` to the first of: stage deck, floor, walls, ceiling; plus the surface normal."""
    best = (1e9, (0, 1, 0))
    (x0, y0, z0), (x1, y1, z1) = HALL_BOX
    sx0, sz0, sx1, sz1 = wx(STAGE_PLAN[0]), wz(STAGE_PLAN[1]), wx(STAGE_PLAN[0] + STAGE_PLAN[2]), wz(STAGE_PLAN[1] + STAGE_PLAN[3])
    candidates = [
        (0, x0, (1, 0, 0)), (0, x1, (-1, 0, 0)), (1, y0, (0, 1, 0)), (1, y1, (0, -1, 0)),
        (2, z0, (0, 0, 1)), (2, z1, (0, 0, -1)), (1, STAGE_HEIGHT, (0, 1, 0)),
    ]
    for axis, plane, normal in candidates:
        if abs(d[axis]) < 1e-9:
            continue
        t = (plane - origin[axis]) / d[axis]
        if t <= 0.05 or t >= best[0]:
            continue
        p = [origin[i] + d[i] * t for i in range(3)]
        if plane == STAGE_HEIGHT and not (sx0 <= p[0] <= sx1 and sz0 <= p[2] <= sz1):
            continue
        best = (t, normal)
    return best


class LightGlb:
    def __init__(self):
        self.parts = {}  # (name, material) -> dict of lists
        self.materials = {}
        self.lights = []

    def material(self, name, colour, effect=None, strength=1.0, base=None, metal=0.0, rough=0.6):
        if effect:
            doc = {
                "name": name, "doubleSided": True, "alphaMode": "BLEND",
                "pbrMetallicRoughness": {"baseColorFactor": [0, 0, 0, 1], "metallicFactor": 0, "roughnessFactor": 1},
                "emissiveFactor": list(colour),
                "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": strength}},
                "extras": {"effect": effect},
            }
        elif base is None:  # glowing lens
            doc = {
                "name": name,
                "pbrMetallicRoughness": {"baseColorFactor": [0, 0, 0, 1], "metallicFactor": 0, "roughnessFactor": 1},
                "emissiveFactor": list(colour),
                "extensions": {"KHR_materials_emissive_strength": {"emissiveStrength": strength}},
            }
        else:
            doc = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": [*base, 1], "metallicFactor": metal, "roughnessFactor": rough}}
        self.materials[name] = doc
        return name

    def add(self, node, mat, verts, tris, normals=None, colours=None, uv0=None, uv1=None):
        p = self.parts.setdefault((node, mat), {"v": [], "n": [], "c": [], "u0": [], "u1": [], "i": []})
        base = len(p["v"])
        p["v"] += [tuple(v) for v in verts]
        p["i"] += [i + base for t in tris for i in t]
        if normals is not None:
            p["n"] += [tuple(n) for n in normals]
        if colours is not None:
            p["c"] += list(colours)
        if uv0 is not None:
            p["u0"] += list(uv0)
            p["u1"] += list(uv1)

    def oriented_box(self, node, mat, c, axes, half):
        """Box with centre c, unit axes (r, u, d) and half sizes (hr, hu, hd): flat shaded."""
        r, u, d = axes
        corners = {}
        for sr in (-1, 1):
            for su in (-1, 1):
                for sd in (-1, 1):
                    corners[(sr, su, sd)] = tuple(c[i] + r[i] * sr * half[0] + u[i] * su * half[1] + d[i] * sd * half[2] for i in range(3))
        quads = [
            ((1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1), r),
            ((-1, -1, 1), (-1, 1, 1), (-1, 1, -1), (-1, -1, -1), tuple(-x for x in r)),
            ((-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1), u),
            ((-1, -1, 1), (-1, -1, -1), (1, -1, -1), (1, -1, 1), tuple(-x for x in u)),
            ((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1), d),
            ((1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1), tuple(-x for x in d)),
        ]
        for a, b, cc, e, n in quads:
            self.add(node, mat, [corners[a], corners[b], corners[cc], corners[e]], [(0, 1, 2), (0, 2, 3)], [n] * 4)


def _frame(d):
    r = v_cross((0, 1, 0), d)
    r = v_norm(r) if v_dot(r, r) > 1e-9 else (1.0, 0.0, 0.0)
    return r, v_cross(d, r)


def build_stage_lights(path):
    """Writes stage_lights.glb and returns its bounding box (min, max)."""
    g = LightGlb()
    black = g.material("truss_black", None, base=(0.02, 0.02, 0.022), metal=0.5, rough=0.55)
    body = g.material("lamp_body", None, base=(0.03, 0.03, 0.034), metal=0.3, rough=0.45)
    axes0 = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
    # truss: two chords, posts and four hanging rods up to the ceiling
    for y in (TRUSS_Y, TRUSS_Y + 0.3):
        for z in (TRUSS_Z - 0.15, TRUSS_Z + 0.15):
            g.oriented_box("truss", black, (0, y, z), axes0, (TRUSS_X + 0.4, 0.025, 0.025))
    for i in range(27):
        x = -TRUSS_X - 0.3 + i * (2 * TRUSS_X + 0.6) / 26
        for z in (TRUSS_Z - 0.15, TRUSS_Z + 0.15):
            g.oriented_box("truss", black, (x, TRUSS_Y + 0.15, z), axes0, (0.012, 0.15, 0.012))
    for x in (-TRUSS_X, TRUSS_X):
        g.oriented_box("truss", black, (x, (TRUSS_Y + 0.3 + CEILING) / 2, TRUSS_Z), axes0, (0.012, (CEILING - TRUSS_Y - 0.3) / 2, 0.012))

    def lamp(key, position, target, colour_name, radius, half, power, length_max, hang=True):
        col = LAMP_COLOURS[colour_name]
        d = v_norm(v_sub(target, position))
        r, u = _frame(d)
        axes = (r, u, d)
        # yoke to the truss, housing, rear cap, glowing lens
        if hang:
            g.oriented_box("lamps", body, (position[0], position[1] + 0.2, position[2]), axes0, (0.012, 0.2, 0.012))
        g.oriented_box("lamps", body, position, axes, (0.11, 0.11, 0.17))
        g.oriented_box("lamps", body, v_sub(position, v_mul(d, 0.2)), axes, (0.07, 0.07, 0.04))
        lens_c = v_add(position, v_mul(d, 0.172))
        n = 20
        ring = [v_add(lens_c, v_mul(v_add(v_mul(r, math.cos(2 * math.pi * i / n)), v_mul(u, math.sin(2 * math.pi * i / n))), radius)) for i in range(n)]
        lens = g.material(f"lens_{colour_name}", col, strength=3.0)
        g.add("lens", lens, [lens_c] + ring, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], [d] * (n + 1))
        # halo billboard
        halo = g.material(f"halo_{colour_name}", col, effect="halo", strength=1.2)
        s = 0.55
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        g.add("halo", halo, [lens_c] * 4, [(0, 1, 2), (0, 2, 3)], None, [(1, 1, 1, 0.7)] * 4, [(x * s, y * s) for x, y in corners], corners)
        # beam, stopped by stage, floor, walls or ceiling
        origin = v_add(lens_c, v_mul(d, 0.01))
        hit, normal = stage_hit(origin, d)
        length = min(length_max, hit) - 0.03
        beam = g.material(f"beam_{colour_name}", col, effect="beam", strength=1.0)
        rings, seg = 16, 28
        slope = math.tan(math.radians(half))
        verts, norms, cols, tris = [], [], [], []
        for k in range(rings + 1):
            t = k / rings
            rad = radius + length * t * slope
            alpha = 0.16 * (1 - 0.85 * t) ** 1.5 * min(1.0, 0.7 + t * 6) * power
            for i in range(seg):
                a = 2 * math.pi * i / seg
                radial = v_add(v_mul(r, math.cos(a)), v_mul(u, math.sin(a)))
                verts.append(v_add(v_add(origin, v_mul(d, length * t)), v_mul(radial, rad)))
                norms.append(v_norm(v_sub(radial, v_mul(d, slope))))
                cols.append((1, 1, 1, alpha))
        for k in range(rings):
            for i in range(seg):
                j = (i + 1) % seg
                a_, b_, c_, e_ = k * seg + i, k * seg + j, (k + 1) * seg + j, (k + 1) * seg + i
                tris += [(a_, b_, c_), (a_, c_, e_)]
        g.add("beams", beam, verts, tris, norms, cols)
        # light patch where the beam lands
        if hit <= length_max:
            end = v_add(origin, v_mul(d, hit))
            pr, pu = _frame(normal) if abs(normal[1]) < 0.9 else ((1.0, 0.0, 0.0), (0.0, 0.0, 1.0))
            rad = radius + hit * slope
            glow = g.material(f"glow_{colour_name}", col, effect="glow", strength=0.9)
            centre = v_add(end, v_mul(normal, 0.015))
            verts, cols, tris = [centre], [(1, 1, 1, 0.5 * power)], []
            n = 28
            for q, a in ((0.6, 0.35 * power), (1.3, 0.0)):
                for i in range(n):
                    an = 2 * math.pi * i / n
                    verts.append(v_add(centre, v_mul(v_add(v_mul(pr, math.cos(an)), v_mul(pu, math.sin(an))), rad * q)))
                    cols.append((1, 1, 1, a))
            for i in range(n):
                j = (i + 1) % n
                tris += [(0, 1 + i, 1 + j), (1 + i, 1 + n + i, 1 + n + j), (1 + i, 1 + n + j, 1 + j)]
            g.add("glow", glow, verts, tris, None, cols)
        if power > 0 and key:
            g.lights.append({"name": key, "pos": v_add(lens_c, v_mul(d, 0.05)), "dir": d, "col": col, "half": half, "intensity": 55.0 * power})

    for i, colour_name in enumerate(TRUSS_LAMPS):
        x = -TRUSS_X + 0.9 + i * (2 * TRUSS_X - 1.8) / 7
        stage_x = x * 0.55
        lamp(f"truss_{i}", (x, TRUSS_Y - 0.28, TRUSS_Z), (stage_x, STAGE_HEIGHT + 0.8, wz(140)), colour_name, 0.085, 3.4, 1.0, 14.0)
    for side, key in ((-1, "audience_left"), (1, "audience_right")):  # two slow beams crossing over the audience
        lamp(key, (side * (TRUSS_X + 0.6), TRUSS_Y - 0.1, TRUSS_Z), (-side * 3.5, 5.6, 6.0), "white", 0.1, 2.4, 1.1, 30.0, hang=False)

    # invisible anchor at the floor: a model prop rests its lowest point on the given height
    anchor = g.material("anchor", (0, 0, 0), effect="glow", strength=1.0)
    g.add("anchor", anchor, [(0, 0, TRUSS_Z), (0.001, 0, TRUSS_Z), (0, 0, TRUSS_Z + 0.001)], [(0, 1, 2)], None, [(0, 0, 0, 0)] * 3)

    buf = bytearray()
    views, accessors, meshes, nodes, mats, index = [], [], [], [], [], {}

    def put(array, ctype, kind, target, minmax=False):
        while len(buf) % 4:
            buf.append(0)
        views.append({"buffer": 0, "byteOffset": len(buf), "byteLength": array.nbytes, "target": target})
        buf.extend(array.tobytes())
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(array), "type": kind}
        if minmax:
            acc["min"] = array.min(0).tolist()
            acc["max"] = array.max(0).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    low, high = [1e9] * 3, [-1e9] * 3
    for (node, mat), p in g.parts.items():
        if mat not in index:
            index[mat] = len(mats)
            mats.append(g.materials[mat])
        positions = np.array(p["v"], "<f4")
        low = [min(low[i], float(positions[:, i].min())) for i in range(3)]
        high = [max(high[i], float(positions[:, i].max())) for i in range(3)]
        attrs = {"POSITION": put(positions, 5126, "VEC3", 34962, True)}
        if p["n"]:
            attrs["NORMAL"] = put(np.array(p["n"], "<f4"), 5126, "VEC3", 34962)
        if p["c"]:
            attrs["COLOR_0"] = put(np.array(p["c"], "<f4"), 5126, "VEC4", 34962)
        if p["u0"]:
            attrs["TEXCOORD_0"] = put(np.array(p["u0"], "<f4"), 5126, "VEC2", 34962)
            attrs["TEXCOORD_1"] = put(np.array(p["u1"], "<f4"), 5126, "VEC2", 34962)
        indices = put(np.array(p["i"], "<u4").reshape(-1, 1), 5125, "SCALAR", 34963)
        meshes.append({"primitives": [{"attributes": attrs, "material": index[mat], "indices": indices}]})
        nodes.append({"name": f"{node}_{len(nodes)}", "mesh": len(meshes) - 1})
    definitions = []
    for light in g.lights:
        outer = min(1.5, max(math.radians(light["half"] * 2.4), 0.14))
        definitions.append({
            "name": light["name"], "type": "spot", "color": [round(c, 4) for c in light["col"]], "intensity": light["intensity"],
            "range": 24, "spot": {"innerConeAngle": round(outer * 0.4, 3), "outerConeAngle": round(outer, 3)},
        })
        # a spot light shines along its local -Z
        d = light["dir"]
        f = (0.0, 0.0, -1.0)
        c = v_dot(f, d)
        ax = v_cross(f, d)
        q = [*ax, 1 + c]
        norm = math.sqrt(sum(x * x for x in q))
        quat = [x / norm for x in q] if norm > 1e-9 else [0.0, 1.0, 0.0, 0.0]
        nodes.append({
            "name": "light_" + light["name"], "translation": [round(x, 4) for x in light["pos"]],
            "rotation": [round(x, 6) for x in quat], "extensions": {"KHR_lights_punctual": {"light": len(definitions) - 1}},
        })
    doc = {
        "asset": {"version": "2.0", "generator": "build_demo_models.py"}, "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes, "materials": mats, "accessors": accessors,
        "extensionsUsed": ["KHR_materials_emissive_strength", "KHR_lights_punctual"],
        "extensions": {"KHR_lights_punctual": {"lights": definitions}},
    }
    while len(buf) % 4:
        buf.append(0)
    doc["bufferViews"] = views
    doc["buffers"] = [{"byteLength": len(buf)}]
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(buf)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf))
    return tuple(low), tuple(high)


# ─── Export ─────────────────────────────────────────────────────────────────


def export(name, builder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _materials.clear()
    parts = builder()
    for part in parts:
        part.build()
    points = [p for part in parts for face in part.faces for p in face[0]]
    mn = [min(p[i] for p in points) for i in range(3)]
    mx = [max(p[i] for p in points) for i in range(3)]
    path = os.path.join(OUT, name)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_image_format="AUTO",
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
        export_draco_mesh_compression_enable=False,
    )
    return mn, mx


def inspect(path):
    with open(path, "rb") as f:
        data = f.read()
    length = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + length])
    if doc.get("extensionsRequired"):
        raise SystemExit(f"{path}: extensionsRequired {doc['extensionsRequired']}")
    for entry in doc.get("buffers", []) + doc.get("images", []):
        if "uri" in entry:
            raise SystemExit(f"{path}: external uri")
    triangles = sum(
        doc["accessors"][p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"]
    )
    return len(data), triangles, doc.get("extensionsUsed", []), hashlib.sha256(data).hexdigest()


MODELS = [
    ("hall.glb", build_hall),
    ("chair.glb", build_chair),
    ("stage.glb", build_stage),
    ("pa_speaker.glb", build_pa),
    ("mixing_desk.glb", build_desk),
    ("drumkit.glb", build_drumkit),
    ("keyboard.glb", build_keyboard),
    ("mic_stand.glb", build_mic_stand),
    ("guitar_stand.glb", build_guitar_stand),
    ("stage_monitor.glb", build_monitor),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _textures.update(make_textures())
    boxes = {}
    for name, builder in MODELS:
        boxes[name] = export(name, builder)
    boxes["stage_lights.glb"] = build_stage_lights(os.path.join(OUT, "stage_lights.glb"))
    with open(os.path.join(OUT, "layout.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(layout(boxes), f, indent=2, ensure_ascii=False)
        f.write("\n")
    total = 0
    for name in [m[0] for m in MODELS] + ["stage_lights.glb"]:
        size, triangles, used, digest = inspect(os.path.join(OUT, name))
        total += size
        mn, mx = boxes[name]
        bbox = " x ".join(f"{mx[i] - mn[i]:.2f}" for i in range(3))
        print(f"{name:20s} {size / 1024:8.1f} KiB {triangles:6d} tris  {bbox} m  minY {mn[1]:.3f}  ext {used}  sha {digest[:12]}")
    print(f"total {total / 1024:.1f} KiB")
    shutil.rmtree(TEX_DIR, ignore_errors=True)
    if total > 3 * 1024 * 1024 or os.path.getsize(os.path.join(OUT, "hall.glb")) > 1.5 * 1024 * 1024:
        raise SystemExit("size budget exceeded")


try:
    main()
except BaseException:
    # Blender exits with 0 on script errors unless told otherwise.
    import traceback

    traceback.print_exc()
    sys.exit(1)
