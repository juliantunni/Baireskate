"""Checks the SESH Parks add-on without a window, and writes the demo park scripts/park-file-check.mts rides.

  pip install bpy   (or: blender --background --python this -- out)
  python tools/blender/test_sesh_parks.py [folder]
"""

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import bmesh  # noqa: E402
import numpy as np  # noqa: E402

import sesh_parks  # noqa: E402
from sesh_parks import export, floor, mesh, pieces, play, ui  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
OUT = args[0] if args else os.path.join(HERE, "..", "..", "scripts", "fixtures")

bpy.ops.wm.read_factory_settings(use_empty=True)
sesh_parks.register()
scene = bpy.context.scene
park = scene.sesh_park


def new(kind, at, yaw=0.0, **m):
    return pieces.new_piece(scene, kind, at, yaw, **m)


def texts(level):
    bpy.context.view_layer.update()
    return [(t, o) for lv, t, o in export.check(scene) if lv == level]


# --- Starting: only the entrance, nothing wrong ---
park.name = "Demo Ñandú"
park.width, park.length = 50, 36
assert bpy.ops.sesh.new_park() == {"FINISHED"}
assert park.floor and len(park.floor.data.polygons) > 1000
start = next(o for o in scene.objects if o.sesh.kind == "START")
assert texts("ERROR") == [], texts("ERROR")

# --- One of each, through the buttons ---
for kind in pieces.KINDS:
    before = set(scene.objects)
    assert bpy.ops.sesh.add_piece(kind=kind) == {"FINISHED"}
    made = (set(scene.objects) - before).pop()
    if made.type == "MESH":
        assert len(made.data.polygons) > 0 and not made.data.validate(), kind
    for name in pieces.KINDS[kind][3]:
        assert hasattr(made.sesh, name), (kind, name)
    bpy.data.objects.remove(made)
for combo in pieces.COMBOS:
    before = set(scene.objects)
    assert bpy.ops.sesh.add_combo(combo=combo) == {"FINISHED"}
    for o in set(scene.objects) - before:
        bpy.data.objects.remove(o)

# --- S and R: into measurements, any angle ---
q = new("QUARTER", (0, 0, 0))
q.scale = (2, 1.5, 0.5)
q.rotation_euler.z = math.radians(80)
floor.tidy(scene)
assert abs(q.sesh.width - 8) < 1e-4 and abs(q.sesh.run - 3) < 1e-4 and abs(q.sesh.height - 0.6) < 1e-4
assert abs(q.rotation_euler.z - math.radians(80)) < 1e-4 and tuple(q.scale) == (1, 1, 1)
r = new("RAIL", (0, 0, 0), height=0.3, height_end=0.9)
r.scale.y = -1
floor.tidy(scene)
assert abs(r.rotation_euler.z - math.pi) < 1e-4
# Alt+D: its own mesh once it has its own measurements.
twin = q.copy()
scene.collection.objects.link(twin)
twin.sesh.width = 3
assert twin.data != q.data and abs(max(v.co.x for v in q.data.vertices) - 4) < 0.1

# A radius: the curve is that circle's arc, and it stays one when stretched.
q.sesh.radius = 1.0
run = pieces.run_of(q.sesh)
assert abs(run - math.sqrt(2 * 0.6 - 0.36)) < 1e-5
curve = [(v.co.y + (run + q.sesh.deck) / 2, v.co.z) for v in q.data.vertices if abs(v.co.x + 4) < 1e-4 and v.co.z < 0.599][1:]
assert len(curve) > 10 and all(y > run - 0.045 or abs(math.hypot(y, 1 - z) - 1) < 1e-4 for y, z in curve), curve
q.scale.y = 2
floor.tidy(scene)
assert abs(pieces.run_of(q.sesh) - 2 * run) < 1e-4 and q.sesh.radius > 1
q.sesh.radius = 0.1
assert any("vertical" in t for t, _ in texts("WARN")) and abs(pieces.run_of(q.sesh) - math.sqrt(2 * 1.35 * 0.36 - 0.36)) < 1e-4
q.sesh.radius = 0

# --- What it catches ---
q.sesh.run = 0.3
assert any("empinada" in t for t, _ in texts("ERROR"))
q.sesh.run = 3
q.location.x = 30
assert any("Se sale" in t for t, _ in texts("ERROR"))
q.location.x = 0
r.rotation_euler.x = 0.4
assert any("inclinada" in t for t, _ in texts("ERROR"))
r.rotation_euler.x = 0
start.location.xy = (0, 0)
assert any("adentro de otra pieza" in t for t, _ in texts("ERROR"))
start.location.xy = (0, -15)
second = new("START", (3, -15, 0))
assert any("mismo nivel" in t for t, _ in texts("ERROR"))
second.sesh.start_level = "pro"
for o in (q, r, twin):
    bpy.data.objects.remove(o)
assert texts("ERROR") == [], texts("ERROR")

# --- The demo park ---
for y, yaw in ((16.3, 0), (-16.3, math.pi)):
    new("QUARTER", (-14, y, 0), yaw, width=8, height=1.2, run=2.2, deck=1.2, wood=y > 0)
new("QUARTER", (-23.3, 0, 0), math.pi / 2, width=8, height=1.5, run=2.6, deck=0.8)
new("QUARTER", (19, -14, 0), math.radians(-130), width=5, height=1.2, run=2.2, deck=0.8)
new("KICKER", (-14, -4, 0), math.radians(35), width=3, height=0.6, run=2)
pieces.combo_funbox(scene, (-14, 4, 0))
pieces.combo_gap(scene, (-5, 8, 0))
new("LEDGE", (-6, -6, 0), math.radians(30))
new("PLATFORM", (-6, -12, 0), width=3, length=2, height=0.3)
new("RAIL", (-2, -4, 0), math.radians(-20), length=5)
deep = new("BOWL", (9, 7, 0), width=9, length=9, depth=1.8, transition=3.2, level="profesional")
new("BOWL", (15, 9, 0), math.radians(25), width=7, length=11, depth=1.2, transition=2.4)
free = new("BOWL_FREE", (12, -9, 0), math.radians(10), depth=1, transition=2.2, profile="bank", coping=False, level="principiante")
new("PYRAMID", (12, -9, 0), math.radians(40), width=3, length=3, height=0.5, transition=1.2)
new("BUMP", (2, -13, 0), width=4, height=0.5)
new("VOLCANO", (0, 0.5, 0), width=5, height=0.8, transition=1.6)
new("COLUMN", (21, -3, 0), math.radians(15), fillet=1.2)
new("WALL", (23, 9, 0), math.pi / 2, width=8, height=3, fillet=0)
new("FENCE", (24.5, -10, 0), 0, length=12)
new("FENCE", (20, -17.5, 0), math.radians(90), length=9)

# Hand-made shapes: a quarter turned into one and bent, a bowl dug by one, a block pushed up by hand, a loose cylinder.
def free(o):
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    assert bpy.ops.sesh.to_mesh() == {"FINISHED"} and o.sesh.kind == "MESH"
    return o


curved = free(new("QUARTER", (-20, 11, 0), math.radians(50), width=4, height=1.3, run=2.2, deck=1))
def finishes(o):
    return sorted(o.data.attributes[mesh.FINISH].data[e.index].value for e in o.data.edges if e.use_seam)


assert sum(e.use_seam for e in curved.data.edges) == 1 and finishes(curved) == [2]
curved.name = "Libre quarter"
dug = free(new("BOWL", (-20, -13.2, 0), width=6, length=6, depth=1.1, transition=2.2))
assert sum(e.use_seam for e in dug.data.edges) == 48
dug.name = "Libre bowl"
made = new("MESH", (5.5, -2.5, 0))
for v in made.data.vertices:
    r = math.hypot(v.co.x, v.co.y)
    if v.co.z > 0.1 and r < 1.5:
        v.co.z += 0.4 * (1 + math.cos(math.pi * r / 1.5)) / 2
bpy.context.view_layer.objects.active = made
assert bpy.ops.sesh.mark() == {"FINISHED"} and sum(e.use_seam for e in made.data.edges) == 64
assert finishes(made) == [1] * 64
assert bpy.ops.sesh.mark(clear=True) == {"FINISHED"} and not any(e.use_seam for e in made.data.edges)
bpy.ops.sesh.mark()
# (what each edge has on it: all of them, then one side picked by hand; marking again leaves it)
assert bpy.ops.sesh.mark(finish="coping") == {"FINISHED"} and finishes(made) == [2] * 64
side = [e.index for e in made.data.edges if e.use_seam and all(made.data.vertices[v].co.y < -1.9 for v in e.vertices)]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="DESELECT")
bpy.ops.mesh.select_mode(type="EDGE")
bm = bmesh.from_edit_mesh(made.data)
bm.edges.ensure_lookup_table()
for i in side:
    bm.edges[i].select = True
assert bpy.ops.sesh.mark(finish="metal") == {"FINISHED"}
bpy.ops.object.mode_set(mode="OBJECT")
assert bpy.ops.sesh.mark() == {"FINISHED"} and finishes(made) == [2] * (64 - len(side)) + [3] * len(side) and len(side) == 16, finishes(made)
# (two materials: the park's concrete, which goes with no colour of its own, and a red one on some faces)
red = bpy.data.materials.new("Rojo")
if red.node_tree is None:
    red.use_nodes = True
next(n for n in red.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.8, 0.02, 0.02, 1)
made.data.materials.append(red)
for f in made.data.polygons[:8]:
    f.material_index = 1
made.modifiers.new("Subdivision", "SUBSURF").subdivision_type = "SIMPLE"
pill = bpy.data.objects.new("Cilindro", bpy.data.meshes.new("Cilindro"))
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=1, radius2=1, depth=0.8)
bm.to_mesh(pill.data)
pill.location, pill.rotation_euler.z, pill.scale.x = (-9, -14, 0.4), 0.5, 1.5
scene.collection.objects.link(pill)
free(pill)

# Decoration: a textured solid bench, a mirrored see-through sign, one left out of the render.
decor = pieces.collection(scene, "SESH Decorado")


def cube(name, at, size, rgba, yaw=0.0):
    b = pieces.Builder()
    b.box(-size[0] / 2, -size[1] / 2, 0, size[0] / 2, size[1] / 2, size[2])
    me = bpy.data.meshes.new(name)
    me.from_pydata(b.verts, [], b.faces)
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = rgba
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    o.location, o.rotation_euler.z = at, yaw
    decor.objects.link(o)
    return o


bench = cube("Banco", (-2, -9, 0), (2, 0.5, 0.45), (0.8, 0.1, 0.05, 1), math.radians(35))
bench.sesh.solid = bench.sesh.grind_top = True
sign = cube("Cartel", (4, 14, 0), (0.2, 3, 2), (0.05, 0.3, 0.9, 1))
sign.scale.x = -1
hidden = cube("No va", (0, 14, 0), (1, 1, 1), (1, 1, 1, 1))
hidden.hide_render = True
sign.hide_set(True)

bpy.context.view_layer.update()
errors, warnings = texts("ERROR"), texts("WARN")
assert errors == [], errors
print("warnings:", warnings)

# Grouping: the two bowls that touch are one pool, the pyramid stands in the bank it's in.
lay = export.Layout(scene)
pools = {p["id"]: p for p in lay.pools()}
assert sorted(len(p["lobes"]) for p in pools.values()) == [1, 1, 2, 2], {k: len(p["lobes"]) for k, p in pools.items()}

# --- Files ---
os.makedirs(OUT, exist_ok=True)
park.folder = OUT
sel = [o.name for o in bpy.context.view_layer.objects if o.select_get()]
assert bpy.ops.sesh.export() == {"FINISHED"}
assert {"demo-nandu.glb", "demo-nandu.park.json"} <= set(os.listdir(OUT)) and "demo-nandu-completo.glb" not in os.listdir(OUT)
assert sel == [o.name for o in bpy.context.view_layer.objects if o.select_get()] and sign.hide_get()

# The floor as Blender shows it, for the game to compare: a point every 0.4 m and a bit.
data = json.load(open(os.path.join(OUT, "demo-nandu.park.json"), encoding="utf-8"))
gx, gy = np.meshgrid(np.arange(3.3, data["width"], 11.3), np.arange(2.9, data["height"], 11.3))
z = lay.ground(gx, gy)
made_z = mesh.tops(lay.meshes, (gx - lay.w / 2) / 15, (lay.h / 2 - gy) / 15) * 15
z = np.maximum(z, np.where(made_z >= 0, made_z, -np.inf))
found = {m["id"]: {k: sum(r["kind"] == k for r in m["lines"]) for k in ("coping", "ledge")} for m in data["meshes"]}
assert found["libre-quarter"] == {"coping": 1, "ledge": 0} and found["libre-bowl"] == {"coping": 1, "ledge": 0}, found
assert found["malla-libre"] == {"coping": 0, "ledge": 4}, found
assert next(m for m in data["meshes"] if m["id"] == "libre-bowl")["lines"][0].get("closed")
# (with its Subdivision on: each half as its edge was)
on = [sorted(set(r["finish"])) for r in next(m for m in data["meshes"] if m["id"] == "malla-libre")["lines"]]
assert sorted(on) == [["coping"]] * 3 + [["metal"]], on
gaps = next(m for m in data["meshes"] if m["id"] == "malla-libre")["colors"]
assert gaps[0] is None and gaps[1] > 0 and not list(export.broken(lay)), gaps
with open(os.path.join(OUT, "demo-nandu.floor.json"), "w") as f:
    json.dump([[round(float(a), 2), round(float(b), 2), round(float(c), 3)] for a, b, c in zip(gx.ravel(), gy.ravel(), z.ravel())], f, separators=(",", ":"))

# --- Live floor: only when the floor itself changes ---
floor._last.clear()
floor._tick()
before = np.empty(len(park.floor.data.vertices) * 3, dtype=np.float32)
park.floor.data.vertices.foreach_get("co", before)
deep.sesh.depth = 1.0
floor._tick()
after = np.empty_like(before)
park.floor.data.vertices.foreach_get("co", after)
assert before.min() < -1.7 and abs(after - before).max() > 0.5

# --- The local game: served, and following along ---
import urllib.request  # noqa: E402


def get(path, host=None):
    req = urllib.request.Request(play.url() + path, headers={"Host": host} if host else {})
    return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req).read()


play.start()
assert play.refresh(scene, now=True) and not play.refresh(scene)
v = get("version")
assert play.playing() and json.loads(get("park.json"))["name"] == "Demo Ñandú" and get("park.glb")[:4] == b"glTF"
bpy.context.view_layer.objects.active = made
bpy.ops.object.mode_set(mode="EDIT")
bm = bmesh.from_edit_mesh(made.data)
bm.verts.ensure_lookup_table()
bm.verts[0].co.z += 0.3
bmesh.update_edit_mesh(made.data)
play.pending = True
floor._pulse()
assert get("version") != v and not play.pending and bpy.context.mode == "EDIT_MESH"
bpy.ops.object.mode_set(mode="OBJECT")
for bad, host in (("../__init__.py", None), ("%2e%2e/play.py", None), ("version", "evil.example")):
    try:
        get(bad, host)
        raise AssertionError(bad)
    except urllib.error.HTTPError as e:
        assert e.code in (403, 404)
# (nobody stays connected to a copy of the add-on that was replaced by a newer one)
import socket  # noqa: E402

with socket.create_connection(("127.0.0.1", play._server.server_address[1]), timeout=5) as c:
    c.sendall(b"GET /version HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n")
    got = b""
    while more := c.recv(4096):
        got += more
    assert got.startswith(b"HTTP/1.1 200") and b"Connection: close" in got
play.stop()

# Whole park in one file, and a saved scene comes back the same.
import tempfile  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    made = export.save(scene, tmp, whole=True)
    assert len(made) == 3 and all(os.path.getsize(m) > 500 for m in made)
    blend = os.path.join(tmp, "x.blend")
    a = json.dumps(export.Layout(scene).to_dict())
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    bpy.ops.wm.open_mainfile(filepath=blend)
    bpy.context.view_layer.update()
    assert json.dumps(export.Layout(bpy.context.scene).to_dict()) == a


# --- Up in the air, buried, one into another: as it looks (scripts/park-air-check.mts rides it) ---
bpy.ops.wm.read_factory_settings(use_empty=True)
sesh_parks.unregister()
sesh_parks.register()
scene = bpy.context.scene
park = scene.sesh_park
park.name, park.width, park.length = "Demo Aire", 44, 36
bpy.ops.sesh.new_park()
start = next(o for o in scene.objects if o.sesh.kind == "START")
start.location = (-20, -16, 0)


def name(o, n):
    o.name = n
    return o


name(new("PLATFORM", (0, 12, 2), width=6, length=4, height=0.3, grindable=True), "Puente")
name(new("PLATFORM", (10, 12, 0.6), width=4, length=4, height=0.3), "Bajo")
# Up a kicker onto a floor in the air, a quarter at its end, all of it resting on nothing.
name(new("KICKER", (-16, -8, 0), width=4, height=1, run=4), "Subida")
name(new("PLATFORM", (-16, -3, 0.75), width=4, length=6, height=0.25), "Piso alto")
name(new("QUARTER", (-16, (math.sqrt(1.8) + 1) / 2, 1), width=4, height=1, radius=1.4, deck=1), "Quarter alto")
# Sunk in the floor, and two ledges crossed.
name(new("PLATFORM", (-8, -12, -0.3), width=3, length=3, height=0.6), "Hundida")
name(new("LEDGE", (-8, -4, 0), width=0.8, length=4, height=0.4), "Cruz A")
name(new("LEDGE", (-8, -4, 0), math.radians(70), width=0.8, length=4, height=0.3), "Cruz B")
# A bridge over a bowl, level with its deck.
name(new("BOWL", (8, -4, 0), width=12, length=12, depth=1.8, transition=3), "Hoyo")
name(new("PLATFORM", (8, -4, -0.2), width=2, length=13, height=0.2), "Cruce")
# Arcs of a circle, as steep as they go at the top.
name(new("QUARTER", (-16, 13, 0), width=4, height=1.5, radius=2.05, deck=1), "Quarter radio")
name(new("QUARTER", (-3, 16.5, 0), math.radians(20), width=3, height=1, radius=1.35, deck=0), "Quarter girado")
name(new("BOWL", (-1, -11, 0), width=7, length=7, depth=1.5, radius=2.05), "Hoyo radio")
name(new("RAIL", (-8, 4, 1.6), length=4), "Baranda alta")
name(new("RAIL", (6, -14, 0), length=4, bar="square", bar_width=0.2, bar_height=0.1, posts_auto=False, posts=4), "Baranda cuadrada")
name(new("RAIL", (8, -14, 0), length=4, height_end=0.9, diameter=0.16, posts_auto=False, posts=1), "Baranda gorda")
name(new("FENCE", (0, 4, 1.8), math.pi / 2, length=4, height=1), "Reja alta")
name(new("LEDGE", (-8, 12, 1.5), width=0.8, length=4, height=0.3), "Cajon alto")
# Leaning: a board from the floor up.
plank = name(new("PLATFORM", (16, 10, 0.5), width=3, length=6, height=0.1), "Tabla")
plank.rotation_euler.x = math.atan2(1.2, 6)
# By hand: an arch (its feet on the floor), and a table in one object.
arch = bpy.data.objects.new("Arco", bpy.data.meshes.new("Arco"))
outline = [(3.2 * math.cos(a * math.pi / 24), 2.6 * math.sin(a * math.pi / 24)) for a in range(25)] + [(2.4 * math.cos(a * math.pi / 24), 1.9 * math.sin(a * math.pi / 24)) for a in range(24, -1, -1)]
b = pieces.Builder()
b.extrude(outline, 1.5)
arch.data.from_pydata(b.verts, [], b.faces)
arch.location = (16, 1, 0)
scene.collection.objects.link(arch)
free(arch)
table = bpy.data.objects.new("Mesa", bpy.data.meshes.new("Mesa"))
b = pieces.Builder()
b.box(-2, -1.5, 1.6, 2, 1.5, 1.8)
for x in (-1.8, 1.8):
    b.box(x - 0.1, -0.1, 0, x + 0.1, 0.1, 1.6)
table.data.from_pydata(b.verts, [], b.faces)
# (inside out, as they often come)
table.data.flip_normals()
table.location = (16, -12, 0)
scene.collection.objects.link(table)
free(table)
bpy.context.view_layer.update()
assert texts("ERROR") == [] and texts("WARN") == [], (texts("ERROR"), texts("WARN"))
lay = export.Layout(scene)
up = {o.name for o in lay.air}
assert up == {"Puente", "Bajo", "Piso alto", "Quarter alto", "Cruce", "Baranda alta", "Reja alta", "Cajon alto", "Tabla", "Arco", "Mesa"}, up
start.location = (0, 12, 0)
assert texts("ERROR") == [], "under the bridge there's room"
start.location = (10, 12, 0)
assert any("adentro de otra pieza" in t for t, _ in texts("ERROR"))
start.location = (-20, -16, 0)
deep_ = name(new("PLATFORM", (-20, 10, -2), width=1, length=1, height=0.5), "Tapada")
assert any("debajo del piso" in t for t, _ in texts("WARN"))
bpy.data.objects.remove(deep_)
gx, gy = np.meshgrid(np.arange(3.3, lay.w, 7.3), np.arange(2.9, lay.h, 7.3))
with open(os.path.join(OUT, "demo-aire.floor.json"), "w") as f:
    json.dump([[round(float(a), 2), round(float(b), 2), round(float(c), 3)] for a, b, c in zip(gx.ravel(), gy.ravel(), lay.ground(gx, gy).ravel())], f, separators=(",", ":"))
park.folder = OUT
assert bpy.ops.sesh.export() == {"FINISHED"}
print("air:", sorted(up))


# --- The panels, drawn on paper (no window here): every property and operator they name exists ---
class Paper:
    def __init__(self, seen):
        self.__dict__.update(seen=seen)

    def __setattr__(self, *_):
        pass

    def _sub(self, *_, **__):
        return Paper(self.seen)

    column = row = box = grid_flow = _sub

    def label(self, text="", icon="NONE"):
        assert icon in ICONS, icon

    def separator(self):
        pass

    def prop(self, data, name, **k):
        assert name in data.bl_rna.properties, name
        assert k.get("icon", "NONE") in ICONS

    def operator(self, name, text="", icon="NONE"):
        assert icon in ICONS, icon
        mod, fn = name.split(".")
        rna = getattr(getattr(bpy.ops, mod), fn).get_rna_type()
        self.seen.add(name)

        class Args:
            def __setattr__(self, k, v):
                assert k in rna.properties, (name, k)

        return Args()


ICONS = set(bpy.types.UILayout.bl_rna.functions["label"].parameters["icon"].enum_items.keys())
scene = bpy.context.scene
seen = set()


class Ctx:
    region = None

    def __init__(self, obj, mode="OBJECT"):
        self.scene, self.object, self.mode = scene, obj, mode


for o in [None, *scene.objects]:
    if o and not o.hide_get():
        o.select_set(True)
    for panel in (ui.SESH_PT_park, ui.SESH_PT_piece, ui.SESH_PT_add, ui.SESH_PT_export):
        for mode in ("OBJECT", "EDIT_MESH"):
            panel.draw(type("P", (), {"layout": Paper(seen)})(), Ctx(o, mode))
assert {"sesh.add_piece", "sesh.add_combo", "sesh.check", "sesh.export", "sesh.plan", "sesh.play", "sesh.mark", "sesh.to_mesh"} <= seen, seen

sesh_parks.unregister()
sesh_parks.register()
sesh_parks.unregister()
print("OK", bpy.app.version_string)
