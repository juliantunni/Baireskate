"""The modular pieces: what each one is, its measurements (metres) and the mesh drawn from them.

A piece is an object with `obj.sesh.kind` set. Its mesh is only a picture of its measurements (it's
rebuilt whenever one changes); what goes to the game are the measurements themselves (export.py).
Every piece's origin is the middle of its foot. Ramps rise towards local +Y; bars and hubbas run along Y.
"""

import math

import bmesh
import bpy
import numpy as np
from bpy.props import BoolProperty, EnumProperty, FloatProperty, IntProperty

from . import constants as C
from . import mesh, shapes

# kind: (label, icon, group, [properties shown], defaults, material)
KINDS = {
    "QUARTER": ("Quarter", "SPHERECURVE", "RAMPAS", ["width", "height", "radius", "run", "deck", "lip", "wood"], dict(width=4, height=1.2, run=2, deck=1.2), "hormigon"),
    "KICKER": ("Rampa recta", "LINCURVE", "RAMPAS", ["width", "height", "run", "deck", "wood"], dict(width=3, height=0.6, run=2, deck=0), "hormigon"),
    "LEDGE": ("Cajón", "MESH_CUBE", "STREET", ["width", "length", "height", "grindable", "metal"], dict(width=0.8, length=3, height=0.4, grindable=True, metal=True), "hormigon"),
    "PLATFORM": ("Plataforma", "MESH_PLANE", "STREET", ["width", "length", "height", "grindable"], dict(width=4, length=3, height=0.6, grindable=False), "hormigon"),
    "STAIRS": ("Escalera", "ALIGN_BOTTOM", "STREET", ["width", "height", "steps", "tread", "deck"], dict(width=3, height=0.8, steps=5, tread=0.35, deck=2), "hormigon"),
    "RAIL": ("Baranda", "IPO_LINEAR", "STREET", ["length", "height", "height_end", "bar", "diameter", "bar_width", "bar_height", "posts_auto", "posts"], dict(length=4, height=0.45, height_end=0.45), "acero"),
    "HUBBA": ("Hubba", "IPO_EASE_IN", "STREET", ["length", "width", "height", "height_end"], dict(length=3, width=0.5, height=1.2, height_end=0.4), "hormigon"),
    "BOWL": ("Bowl", "MESH_CIRCLE", "BOWLS", ["width", "length", "depth", "radius", "transition", "coping", "profile", "level"], dict(width=9, length=9, depth=1.5, transition=3, coping=True, profile="curve", level="intermedio"), "coping"),
    "BOWL_FREE": ("Bowl de curva", "CURVE_BEZCIRCLE", "BOWLS", ["depth", "radius", "transition", "coping", "profile", "level"], dict(depth=1.5, transition=3, coping=True, profile="curve", level="intermedio"), "coping"),
    "BUMP": ("Bump", "MESH_UVSPHERE", "BOWLS", ["width", "height"], dict(width=4, height=0.5), "relieve"),
    "PYRAMID": ("Pirámide", "MESH_CONE", "BOWLS", ["width", "length", "height", "transition"], dict(width=6, length=6, height=0.8, transition=2), "relieve"),
    "VOLCANO": ("Volcán", "MESH_CYLINDER", "BOWLS", ["width", "height", "transition"], dict(width=6, height=0.9, transition=2), "relieve"),
    "MESH": ("Malla libre", "SCULPTMODE_HLT", "LIBRE", [], dict(width=4, length=4, height=0.5), "hormigon"),
    "WALL": ("Pared", "SNAP_FACE", "ENTORNO", ["width", "length", "height", "fillet"], dict(width=6, length=0.5, height=3, fillet=0), "pared"),
    "COLUMN": ("Columna", "EMPTY_SINGLE_ARROW", "ENTORNO", ["width", "length", "height", "fillet"], dict(width=1.9, length=0.75, height=6, fillet=0), "pared"),
    "FENCE": ("Reja", "MESH_GRID", "ENTORNO", ["length", "height"], dict(length=8, height=2.4), "reja"),
    "START": ("Inicio", "PLAY", "ENTORNO", ["start_level"], dict(), "inicio"),
}
GROUPS = (("RAMPAS", "Rampas"), ("LIBRE", "Forma libre"), ("STREET", "Street"), ("BOWLS", "Bowls y piso"), ("ENTORNO", "Entorno"))
# Part of the floor itself: drawn as an outline, the floor's mesh shows the shape.
FLOOR_KINDS = {"BOWL", "BOWL_FREE", "BUMP", "PYRAMID", "VOLCANO"}
SUNK_KINDS = {"BOWL", "BOWL_FREE"}
RAMP_KINDS = {"QUARTER", "KICKER"}
# What can become a hand-made shape (to_free).
FREEABLE = {"QUARTER", "KICKER", "LEDGE", "PLATFORM", "STAIRS", "HUBBA", "BOWL", "BUMP", "VOLCANO"}

COLORS = {
    "hormigon": (0.60, 0.59, 0.56), "madera": (0.64, 0.33, 0.11), "acero": (0.10, 0.11, 0.13), "coping": (0.45, 0.50, 0.58),
    "relieve": (0.10, 0.36, 0.17), "pared": (0.72, 0.70, 0.66), "reja": (0.25, 0.29, 0.37), "inicio": (1.0, 0.55, 0.02),
    "piso": (0.48, 0.47, 0.45),
}


def material(name):
    full = f"SESH {name}"
    m = bpy.data.materials.get(full)
    if m is None:
        m = bpy.data.materials.new(full)
        rgba = (*COLORS[name], 1.0)
        m.diffuse_color = rgba
        if m.node_tree is None:
            m.use_nodes = True
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Base Color"].default_value = rgba
                n.inputs["Roughness"].default_value = 0.85
    return m


# --- Meshes ------------------------------------------------------------------------


class Builder:
    def __init__(self):
        self.verts, self.faces, self.slots = [], [], []

    def add(self, verts, faces, slot=0):
        n = len(self.verts)
        self.verts += verts
        self.faces += [tuple(n + i for i in f) for f in faces]
        self.slots += [slot] * len(faces)

    def box(self, x0, y0, z0, x1, y1, z1, slot=0):
        self.add([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
                 [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], slot)

    def extrude(self, profile, half, slot=0):
        """A closed (y, z) outline, counter-clockwise seen from +X, carried across X."""
        n = len(profile)
        self.add([(-half, y, z) for y, z in profile] + [(half, y, z) for y, z in profile],
                 [tuple(reversed(range(n))), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], slot)

    def tube(self, points, radius, closed=False, slot=0, sides=8):
        """A round bar along points (none of them straight above another)."""
        n = len(points)
        rings = []
        for i, p in enumerate(points):
            a = points[(i - 1) % n] if closed or i else p
            b = points[(i + 1) % n] if closed or i < n - 1 else p
            d = [b[k] - a[k] for k in range(3)]
            flat = math.hypot(d[0], d[1]) or 1e-6
            full = math.hypot(flat, d[2])
            side = (-d[1] / flat, d[0] / flat, 0)
            up = (-d[0] * d[2] / (flat * full), -d[1] * d[2] / (flat * full), flat / full)
            for k in range(sides):
                c, s = math.cos(2 * math.pi * k / sides) * radius, math.sin(2 * math.pi * k / sides) * radius
                rings.append(tuple(p[j] + side[j] * c + up[j] * s for j in range(3)))
        faces = [(i * sides + k, ((i + 1) % n) * sides + k, ((i + 1) % n) * sides + (k + 1) % sides, i * sides + (k + 1) % sides)
                 for i in range(n if closed else n - 1) for k in range(sides)]
        if not closed:
            faces += [tuple(range(sides)), tuple(reversed(range((n - 1) * sides, n * sides)))]
        self.add(rings, faces, slot)


# A rail's bar stands this far over its height (half the usual pipe), and its posts are this wide.
BAR_TOP = 0.036
POST = 0.056


def bar_size(p):
    """A rail's bar: how tall and how wide."""
    return (p.bar_height, p.bar_width) if p.bar == "square" else (p.diameter, p.diameter)


def posts_of(p):
    """How many posts hold a rail up: as picked, or one every 2.7 m or so."""
    return max(2, math.floor(p.length * 15 / 40 + 0.5) + 1) if p.posts_auto else p.posts


def rise(p):
    return p.height if p.kind == "QUARTER" else p.depth


def radius_min(p):
    return rise(p) * C.ARC_MIN


def is_round(p):
    """Its curve is an arc of a circle: a quarter or a curved bowl with a radius."""
    return p.radius > 0 and rise(p) > 0.01 and (p.kind == "QUARTER" or p.kind in SUNK_KINDS and p.profile == "curve")


def run_of(p):
    """The floor its curve takes: what its radius gives, or the one it was given."""
    if is_round(p):
        R, h = max(p.radius, radius_min(p)), rise(p)
        return math.sqrt(2 * R * h - h * h)
    return p.transition if p.kind in SUNK_KINDS else p.run


def capsule(p, steps=24, half=None, across=None):
    """The outline of a BOWL (round, or two half circles joined by straights), metres, local."""
    r = min(p.width, p.length) / 2
    if half is None:
        half = max(p.width, p.length) / 2 - r
    pts = []
    for end in (1, -1):
        for i in range(steps + (1 if half > 1e-6 else 0)):
            a = math.pi * i / steps + (0 if end > 0 else math.pi)
            pts.append((r * math.cos(a), end * half + r * math.sin(a)))
    return [(-y, x) for x, y in pts] if (p.width > p.length if across is None else across) else pts


def rectangle(w, l):
    return [(-w / 2, -l / 2), (w / 2, -l / 2), (w / 2, l / 2), (-w / 2, l / 2)]


def build(p):
    b = Builder()
    k = p.kind
    w, l, h = p.width, p.length, p.height
    if k in ("QUARTER", "KICKER"):
        run = run_of(p)
        half = (run + p.deck) / 2
        steps = 16 if k == "QUARTER" else 1
        if is_round(p):
            turn = 2 * math.atan2(h, run)
            curve = [(-half + run * math.sin(turn * i / steps) / math.sin(turn), h * (1 - math.cos(turn * i / steps)) / (1 - math.cos(turn))) for i in range(steps + 1)]
        else:
            # (the game's quarter is a parabola: flat at the foot, steepest at the coping)
            curve = [(-half + run * i / steps, h * ((i / steps) ** 2 if k == "QUARTER" else i / steps)) for i in range(steps + 1)]
        # Clockwise up the slope and back along the floor, so turned round to face out.
        outline = curve + ([(half, h)] if p.deck > 1e-6 else []) + [(half, 0)]
        b.extrude(list(reversed(outline)), w / 2)
        if k == "QUARTER" and p.lip != "none":
            b.tube([(-w / 2, -half + run, h), (w / 2, -half + run, h)], 0.04 if p.lip == "coping" else 0.02, slot=1)
    elif k in ("LEDGE", "PLATFORM", "WALL", "COLUMN"):
        b.box(-w / 2, -l / 2, 0, w / 2, l / 2, h)
        if k == "LEDGE" and p.metal:
            for x in (-w / 2, w / 2):
                b.tube([(x, -l / 2, h), (x, l / 2, h)], 0.02, slot=1)
        if p.fillet > 0:
            pass  # (the floor's mesh shows the transition)
    elif k == "STAIRS":
        for x0, x1, top in stair_steps(p):
            b.box(-w / 2, x0, 0, w / 2, x1, top)
    elif k == "RAIL":
        he = p.height_end
        # (its top where the game has it, whatever its size: scenery.ts buildBars, and its posts)
        high, wide = bar_size(p)
        up = BAR_TOP - high / 2
        if p.bar == "square":
            b.extrude([(-l / 2, h + BAR_TOP - high), (l / 2, he + BAR_TOP - high), (l / 2, he + BAR_TOP), (-l / 2, h + BAR_TOP)], wide / 2)
        else:
            b.tube([(0, -l / 2, h + up), (0, l / 2, he + up)], wide / 2, sides=12)
        n, half = posts_of(p), min(POST, wide) / 2
        for i in range(n):
            t = 0.08 + 0.84 * i / (n - 1) if n > 1 else 0.5
            y, top = -l / 2 + l * t, h + (he - h) * t + up
            if top > 0.01:
                b.box(-half, y - half, 0, half, y + half, top)
    elif k == "HUBBA":
        b.extrude([(-l / 2, 0), (l / 2, 0), (l / 2, max(0.01, p.height_end)), (-l / 2, max(0.01, h))], w / 2)
        for x in (-w / 2, w / 2):
            b.tube([(x, -l / 2, h), (x, l / 2, p.height_end)], 0.02, slot=1)
    elif k == "BOWL":
        b.tube([(x, y, 0.02) for x, y in capsule(p)], 0.045 if p.coping else 0.025, closed=True)
    elif k in ("BUMP", "VOLCANO"):
        b.tube([(w / 2 * math.cos(a * math.pi / 24), w / 2 * math.sin(a * math.pi / 24), 0.02) for a in range(48)], 0.03, closed=True)
        if k == "VOLCANO" and w / 2 > p.transition:
            r = w / 2 - p.transition
            b.tube([(r * math.cos(a * math.pi / 24), r * math.sin(a * math.pi / 24), h) for a in range(48)], 0.045, closed=True)
    elif k == "PYRAMID":
        c = rectangle(w, l)
        for i in range(4):
            b.tube([(*c[i], 0.02), (*c[(i + 1) % 4], 0.02)], 0.03)
    elif k == "FENCE":
        n = max(1, round(l / 2))
        for i in range(n + 1):
            y = -l / 2 + l * i / n
            b.box(-0.03, y - 0.03, 0, 0.03, y + 0.03, h)
        for z in (0.05, h / 2, h):
            b.box(-0.02, -l / 2, z - 0.02, 0.02, l / 2, z + 0.02)
    elif k == "START":
        b.add([(-0.15, -0.8, 0.05), (0.15, -0.8, 0.05), (0.15, 0.2, 0.05), (0.45, 0.2, 0.05), (0, 0.9, 0.05), (-0.45, 0.2, 0.05), (-0.15, 0.2, 0.05)], [(0, 1, 2, 3, 4, 5, 6)])
        b.box(-0.03, -0.03, 0, 0.03, 0.03, 1.75)
    return b


def stair_steps(p):
    """Each step as (y from, y to, top), the low one first; the deck behind the last one."""
    total = p.steps * p.tread + p.deck
    out = []
    for i in range(p.steps):
        last = i == p.steps - 1
        y0 = -total / 2 + i * p.tread
        out.append((y0, total / 2 if last else y0 + p.tread, p.height * (i + 1) / p.steps))
    return out


_quiet = False


class quiet:
    """Changing several measurements at once without a rebuild for each."""

    def __enter__(self):
        global _quiet
        self.was, _quiet = _quiet, True

    def __exit__(self, *_):
        global _quiet
        _quiet = self.was


def rebuild(obj):
    p = obj.sesh
    # (a hand-made shape is its own)
    if p.kind in ("NONE", "MESH"):
        return
    names = [KINDS[p.kind][5], "acero"]
    if p.kind in RAMP_KINDS and p.wood:
        names[0] = "madera"
    if obj.type == "CURVE":
        obj.data.bevel_depth = 0.045 if p.coping else 0.025
        obj.data.fill_mode = "FULL"
        if not obj.data.materials:
            obj.data.materials.append(material(names[0]))
        return
    if obj.type != "MESH" or obj.mode != "OBJECT":
        return
    # (a linked duplicate, Alt+D, shares its mesh: this one has its own measurements)
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    b = build(p)
    me = obj.data
    me.clear_geometry()
    me.from_pydata(b.verts, [], b.faces)
    me.materials.clear()
    for n in names:
        me.materials.append(material(n))
    me.polygons.foreach_set("material_index", b.slots)
    me.update()


def absorb_scale(obj):
    """A piece stretched with S: its scale turned into measurements. True if there was any."""
    s = obj.scale
    if all(abs(v - 1) < 1e-5 for v in s) or obj.type == "CURVE" or obj.sesh.kind == "MESH":
        return False
    p = obj.sesh
    sx, sy, sz = (abs(v) or 1.0 for v in s)
    was = run_of(p)
    with quiet():
        if p.kind in ("BUMP", "VOLCANO"):
            p.width *= max(sx, sy) if max(sx, sy) > 1 else min(sx, sy)
        elif p.kind != "START":
            p.width *= sx
            p.length *= sy
        p.run *= sy
        if p.kind == "QUARTER" and is_round(p):
            # (the radius that gives it the size it was stretched to)
            run, h = was * sy, p.height * sz
            p.radius = (run * run + h * h) / (2 * h)
        p.deck *= sy
        p.tread *= sy
        p.height *= sz
        p.height_end *= sz
        p.depth *= sz
        # (upside down along its length: the same piece turned round)
        if s[1] < 0:
            obj.rotation_euler.z += math.pi
        obj.scale = (1, 1, 1)
    rebuild(obj)
    return True


def _changed(self, _context):
    if _quiet:
        return
    obj = self.id_data
    if not absorb_scale(obj):
        rebuild(obj)


def _length(name, text, low=0.05, high=95.0, default=1.0):
    return FloatProperty(name=name, description=text, min=low, soft_min=low, max=high, default=default, step=5, precision=2, subtype="DISTANCE", unit="LENGTH", update=_changed)


class SESH_PG_piece(bpy.types.PropertyGroup):
    kind: EnumProperty(name="Pieza", items=[("NONE", "Ninguna", "")] + [(k, v[0], "") for k, v in KINDS.items()], default="NONE")
    width: _length("Ancho", "De lado a lado (en los redondos, el diámetro)")
    length: _length("Largo", "De punta a punta")
    height: _length("Alto", "Altura; en barandas y hubbas, la del arranque", low=0.0)
    height_end: _length("Alto final", "Altura en la otra punta: distinta al alto, queda en bajada", low=0.0)
    run: _length("Recorrido", "Metros de piso que ocupa la subida", low=0.1)
    radius: FloatProperty(name="Radio", description="Radio de la transición: la curva es un arco de círculo y el recorrido sale solo. Más radio, más suave. En 0 no se usa: la curva sale del recorrido", min=0, max=30, default=0, step=5, precision=2, subtype="DISTANCE", unit="LENGTH", update=_changed)
    deck: _length("Descanso", "Parte plana atrás, arriba", low=0.0)
    tread: _length("Huella", "Profundidad de cada escalón", low=0.1, default=0.35)
    steps: IntProperty(name="Escalones", min=1, max=30, default=5, update=_changed)
    depth: _length("Profundidad", "Del borde al fondo", low=0.1, high=6)
    transition: _length("Transición", "Metros de piso que ocupa la curva, del borde al fondo (o a la cima)", low=0.2)
    fillet: _length("Transición al pie", "Curva alrededor del pie para hacer wallride (0 = sin curva)", low=0.0, high=4)
    coping: BoolProperty(name="Coping", description="Caño en el borde, grindeable", default=True, update=_changed)
    bar: EnumProperty(name="Forma", description="La forma del caño de la baranda", items=[("round", "Circular", "Caño redondo"), ("square", "Cuadrada", "Caño cuadrado o rectangular")], default="round", update=_changed)
    diameter: _length("Diámetro", "Grosor del caño redondo", low=0.02, high=0.4, default=0.07)
    bar_width: _length("Ancho del caño", "De lado a lado, la parte de arriba que se grindea", low=0.02, high=0.4, default=0.07)
    bar_height: _length("Alto del caño", "De arriba a abajo del caño", low=0.02, high=0.6, default=0.07)
    posts_auto: BoolProperty(name="Divisiones automáticas", description="Los palos que van al piso salen del largo", default=True, update=_changed)
    posts: IntProperty(name="Divisiones", description="Cuántos palos van de la baranda al piso", min=0, max=60, default=3, update=_changed)
    lip: EnumProperty(
        name="Borde",
        description="Qué lleva el borde de arriba. Se grindea siempre",
        items=[("coping", "Coping", "Un caño redondo a lo largo del borde"), ("metal", "Metal", "Un ángulo de metal sobre el borde"), ("none", "Nada", "Se grindea el borde tal cual, sin nada arriba")],
        default="coping", update=_changed,
    )
    wood: BoolProperty(name="De madera", default=False, update=_changed)
    grindable: BoolProperty(name="Bordes grindeables", default=False, update=_changed)
    metal: BoolProperty(name="Ángulo de metal", description="Dibuja el fierro en los bordes", default=False, update=_changed)
    profile: EnumProperty(name="Pared", items=[("curve", "Curva", "Transición, como un bowl"), ("bank", "Plano inclinado", "Bank, como un piletón")], default="curve", update=_changed)
    level: EnumProperty(
        name="Línea pintada",
        description="Color de nivel pintado alrededor, como en Villa Luro",
        items=[("none", "Sin pintar", ""), ("principiante", "Principiante (celeste)", ""), ("amateur", "Amateur (verde)", ""), ("intermedio", "Intermedio (amarillo)", ""), ("profesional", "Profesional (rojo)", "")],
        default="none",
    )
    start_level: EnumProperty(
        name="Nivel",
        description="Botón de la pantalla de inicio que arranca acá",
        items=[("principiante", "Principiante", ""), ("amateur", "Amateur", ""), ("avanzado", "Avanzado", ""), ("pro", "Profesional", "")],
        default="principiante",
    )
    # Decoration (any mesh in "SESH Decorado").
    solid: BoolProperty(name="Se choca", description="El juego le pone una caja invisible alrededor. Sin tildar, se atraviesa", default=False)
    grind_top: BoolProperty(name="Se grindea arriba", description="Los bordes de arriba de la caja son grindeables (un banco, por ejemplo)", default=False)


def collection(scene, name):
    """The add-on's collection called `name`, under "SESH Park" (made the first time)."""
    root = scene.sesh_park.root
    if root is None or scene.collection.children.get(root.name) is None:
        root = bpy.data.collections.new(C.COLLECTION)
        scene.collection.children.link(root)
        scene.sesh_park.root = root
    if name == C.COLLECTION:
        return root
    for c in root.children:
        if c.name.split(".")[0] == name:
            return c
    c = bpy.data.collections.new(name)
    root.children.link(c)
    return c


def new_piece(scene, kind, location=(0, 0, 0), yaw=0.0, **measures):
    label, _, _, _, defaults, _ = KINDS[kind]
    if kind == "BOWL_FREE":
        data = bpy.data.curves.new(label, "CURVE")
        data.dimensions = "3D"
        data.resolution_u = 12
        s = data.splines.new("BEZIER")
        s.bezier_points.add(3)
        s.use_cyclic_u = True
        for bp, (x, y) in zip(s.bezier_points, ((5, 0), (0, 4), (-5, 0), (0, -4))):
            bp.co = (x, y, 0)
            bp.handle_left_type = bp.handle_right_type = "AUTO"
    else:
        data = bpy.data.meshes.new(label)
    obj = bpy.data.objects.new(label, data)
    collection(scene, C.PIECES).objects.link(obj)
    with quiet():
        obj.sesh.kind = kind
        for k, v in {**defaults, **measures}.items():
            setattr(obj.sesh, k, v)
    obj.location = location
    obj.rotation_euler = (0, 0, yaw)
    if kind == "MESH":
        bm = mesh.grid(obj.sesh.width, obj.sesh.length, obj.sesh.height)
        bm.to_mesh(data)
        bm.free()
        data.materials.append(material("hormigon"))
    rebuild(obj)
    return obj


# Blocks that can also hang in the air, or lean: then the game takes them as the shape they have.
SOLID_KINDS = {"QUARTER", "KICKER", "LEDGE", "PLATFORM", "STAIRS", "WALL", "COLUMN", "HUBBA"}


def form(p):
    """A piece's form with its copings and edges marked as seams (a bmesh, its to free), or None for those that have none."""
    k = p.kind
    edges = None
    if k in SOLID_KINDS:
        b = build(p)
        keep = [f for f, s in zip(b.faces, b.slots) if s == 0]
        used = sorted({i for f in keep for i in f})
        at = {v: i for i, v in enumerate(used)}
        bm = bmesh.new()
        vs = [bm.verts.new(b.verts[i]) for i in used]
        for f in keep:
            bm.faces.new([vs[at[i]] for i in f])
        if k == "QUARTER":
            lip = run_of(p) - (run_of(p) + p.deck) / 2
            edges = lambda a, c: all(abs(v.co.y - lip) < 1e-4 and abs(v.co.z - p.height) < 1e-4 for v in (a, c))
        elif k == "HUBBA" or p.grindable and k in ("LEDGE", "PLATFORM"):
            edges = lambda a, c: a.co.z > 0.009 and c.co.z > 0.009 and (k != "HUBBA" or abs(a.co.x - c.co.x) < 1e-4)
    elif k in ("BOWL", "BUMP", "VOLCANO"):
        T = p.width / 2 if k == "BUMP" else min(run_of(p) if k == "BOWL" else p.transition, min(p.width, p.length if k == "BOWL" else p.width) / 2 * 0.98)
        steps = 12
        lobe = {"bx": 0, "by": 0, "ax": 0, "ay": 0, "r": 1e4, "transition": p.width / 2 if k == "BUMP" else run_of(p) if k == "BOWL" else p.transition, "round": is_round(p)}
        lobe["depth"] = p.depth if k == "BOWL" else -p.height
        if k != "BOWL":
            lobe["shape"] = "dome" if k == "BUMP" else "radius"
        insets = [min(T * i / steps, T - 0.02 if k == "BUMP" else T) for i in range(steps + 1)]
        outlines, heights = [], []
        for s in insets:
            size = type("Size", (), {"width": (p.width) - 2 * s, "length": (p.length if k == "BOWL" else p.width) - 2 * s})
            outlines.append(capsule(size, half=abs(p.width - p.length) / 2 if k == "BOWL" else 0, across=p.width > p.length and k == "BOWL"))
            z = float(shapes.lobe_height(lobe, p.profile if k == "BOWL" else "bank", np.array([1e4 - max(s, 1e-6)]), np.array([0.0]))[0])
            heights.append(0.0 if s == 0 else z)
        bm, loops = mesh.rings(outlines, heights)
        lip = set(loops[0] if k == "BOWL" else loops[-1]) if k != "BUMP" and (k == "VOLCANO" or p.coping) else set()
        edges = lambda a, c: a in lip and c in lip
    else:
        return None
    for e in bm.edges:
        e.seam = bool(edges and edges(*e.verts))
    return bm


def edge_finish(p):
    """What a piece has on the edges you grind."""
    if p.kind == "QUARTER":
        return p.lip
    if p.kind in ("BOWL", "VOLCANO"):
        return "coping"
    return "metal" if p.kind == "HUBBA" or p.kind == "LEDGE" and p.metal else "none"


def to_free(obj, scene):
    """A piece as a hand-made shape with the same form, its copings and edges marked. False for those that can't."""
    p = obj.sesh
    k = p.kind
    bm = form(p) if k in FREEABLE else None
    if bm is None:
        return False
    wood = k in RAMP_KINDS and p.wood
    layer = mesh.finish_layer(bm)
    for e in bm.edges:
        if e.seam:
            e[layer] = mesh.finish_of(edge_finish(p))
    data = bpy.data.meshes.new(obj.name)
    bm.to_mesh(data)
    bm.free()
    data.materials.append(material("madera" if wood else "hormigon"))
    obj.data = data
    with quiet():
        p.kind = "MESH"
    return True


def pieces(scene):
    return [o for o in scene.objects if o.sesh.kind != "NONE"]


# --- Combos ------------------------------------------------------------------------


def combo_funbox(scene, at):
    x, y, z = at
    out = [new_piece(scene, "PLATFORM", (x, y, z), width=3, length=3, height=0.6, grindable=True)]
    out.append(new_piece(scene, "KICKER", (x, y - 2.5, z), 0, width=3, height=0.6, run=2))
    out.append(new_piece(scene, "KICKER", (x, y + 2.5, z), math.pi, width=3, height=0.6, run=2))
    return out


def combo_miniramp(scene, at):
    x, y, z = at
    d = (2.2 + 1.2) / 2 + 1.5
    m = dict(width=5, height=1.2, run=2.2, deck=1.2, wood=True)
    return [new_piece(scene, "QUARTER", (x, y + d, z), 0, **m), new_piece(scene, "QUARTER", (x, y - d, z), math.pi, **m)]


def combo_gap(scene, at):
    """A flight of stairs with a hubba on one side and a bar down the middle."""
    x, y, z = at
    st = new_piece(scene, "STAIRS", (x, y, z), width=4, height=0.9, steps=6, tread=0.35, deck=2.5)
    foot, lip = y - (6 * 0.35 + 2.5) / 2, y - (6 * 0.35 + 2.5) / 2 + 6 * 0.35
    a, b = foot - 0.3, lip + 0.3
    hub = new_piece(scene, "HUBBA", (x + 2.25, (a + b) / 2, z), length=b - a, width=0.5, height=0.45, height_end=1.35)
    bar = new_piece(scene, "RAIL", (x, (a + b) / 2, z), length=b - a, height=0.45, height_end=1.35)
    return [st, hub, bar]


COMBOS = {"FUNBOX": ("Funbox", combo_funbox), "MINIRAMP": ("Mini ramp", combo_miniramp), "GAP": ("Escalera + hubba + baranda", combo_gap)}
