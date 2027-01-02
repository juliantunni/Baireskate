"""Materials' colours on their way to the game, and what a quarter's edge has on it: python3 test_look.py [folder for the park]  (pip install bpy)"""

import json
import os
import struct
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sesh_parks
from sesh_parks import export, look, mesh, pieces

OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
bpy.ops.wm.read_factory_settings(use_empty=True)
sesh_parks.register()
scene = bpy.context.scene
bpy.ops.sesh.new_park()
scene.sesh_park.name = "Colores"
for o in list(pieces.pieces(scene)):
    if o.sesh.kind != "START":
        bpy.data.objects.remove(o)
GREEN, BROWN = (0.064, 0.429, 0.038), (0.27, 0.15, 0.076)


def near(a, b, by=0.01):
    assert np.allclose(a, b, atol=by), (a, b)


def material(name):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    t = m.node_tree
    return m, t, next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED"), next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")


def add(t, kind, **values):
    n = t.nodes.new(kind)
    for k, v in values.items():
        setattr(n, k, v)
    return n


# Two shaders, and the one in use isn't the first (as Julián's plants come).
two, t, first, _ = material("Dos")
second, out = add(t, "ShaderNodeBsdfPrincipled"), add(t, "ShaderNodeOutputMaterial")
second.inputs["Base Color"].default_value = (*GREEN, 1)
t.links.new(second.outputs[0], out.inputs[0])
out.is_active_output = True
near(look.flat(two), GREEN)

# Mix, then hue/saturation/value; through a reroute.
mixed, t, bsdf, _ = material("Mezcla")
mix, hue, way = add(t, "ShaderNodeMix", data_type="RGBA"), add(t, "ShaderNodeHueSaturation"), add(t, "NodeReroute")
sock = lambda sockets, name: next(s for s in sockets if s.identifier == name)
sock(mix.inputs, "Factor_Float").default_value = 0.4
sock(mix.inputs, "A_Color").default_value, sock(mix.inputs, "B_Color").default_value = (*BROWN, 1), (0, 0, 0, 1)
hue.inputs["Value"].default_value = 0.5
t.links.new(sock(mix.outputs, "Result_Color"), way.inputs[0])
t.links.new(way.outputs[0], hue.inputs["Color"])
t.links.new(hue.outputs[0], bsdf.inputs["Base Color"])
near(look.flat(mixed), np.array(BROWN) * 0.6 * 0.5)

# A ramp, from a noise: the middle of it.
ramp, t, bsdf, _ = material("Rampa")
r = add(t, "ShaderNodeValToRGB")
r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (1, 0, 0, 1), (0, 0, 1, 1)
t.links.new(add(t, "ShaderNodeTexNoise").outputs[0], r.inputs[0])
t.links.new(r.outputs[0], bsdf.inputs["Base Color"])
near(look.flat(ramp), (0.5, 0, 0.5))

# Worn edges from the shape itself (bevel against normal): as it is on a flat side.
worn, t, bsdf, _ = material("Gastado")
r, dot, mix = add(t, "ShaderNodeValToRGB"), add(t, "ShaderNodeVectorMath", operation="DOT_PRODUCT"), add(t, "ShaderNodeMix", data_type="RGBA")
r.color_ramp.elements[0].position, r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = 0.967, (1, 1, 1, 1), (0, 0, 0, 1)
t.links.new(add(t, "ShaderNodeBevel").outputs[0], dot.inputs[0])
t.links.new(next(x for x in add(t, "ShaderNodeNewGeometry").outputs if x.name == "Normal"), dot.inputs[1])
t.links.new(dot.outputs["Value"], r.inputs[0])
t.links.new(r.outputs[0], sock(mix.inputs, "B_Color"))
sock(mix.inputs, "Factor_Float").default_value, sock(mix.inputs, "A_Color").default_value = 0.4, (*BROWN, 1)
t.links.new(sock(mix.outputs, "Result_Color"), bsdf.inputs["Base Color"])
near(look.flat(worn), np.array(BROWN) * 0.6)

# Other shaders: a plain diffuse one, a light, glass mixed with see-through.
plain, t, _, out = material("Difuso")
d = add(t, "ShaderNodeBsdfDiffuse")
d.inputs["Color"].default_value = (*GREEN, 1)
t.links.new(d.outputs[0], out.inputs[0])
near(look.flat(plain), GREEN)
glass, t, bsdf, out = material("Vidrio")
bsdf.inputs["Base Color"].default_value = (0.3, 0.6, 0.8, 1)
both = add(t, "ShaderNodeMixShader")
t.links.new(add(t, "ShaderNodeBsdfTransparent").outputs[0], both.inputs[1])
t.links.new(bsdf.outputs[0], both.inputs[2])
t.links.new(both.outputs[0], out.inputs[0])
near(look.flat(glass), (0.3, 0.6, 0.8))

# Inside a group, from its input.
held, t, bsdf, _ = material("Grupo")
g = bpy.data.node_groups.new("Tinte", "ShaderNodeTree")
g.interface.new_socket("Tono", in_out="INPUT", socket_type="NodeSocketColor")
g.interface.new_socket("Sale", in_out="OUTPUT", socket_type="NodeSocketColor")
i, o = g.nodes.new("NodeGroupInput"), g.nodes.new("NodeGroupOutput")
inv = g.nodes.new("ShaderNodeInvert")
g.links.new(i.outputs[0], inv.inputs["Color"])
g.links.new(inv.outputs[0], o.inputs[0])
n = add(t, "ShaderNodeGroup", node_tree=g)
n.inputs[0].default_value = (0.9, 0.2, 0.3, 1)
t.links.new(n.outputs[0], bsdf.inputs["Base Color"])
near(look.flat(held), (0.1, 0.8, 0.7))

# Pictures: as they are, tinted on the way, and one that isn't in use.
image = bpy.data.images.new("cuadros", 4, 4)
px = np.ones((4, 4, 4), dtype=np.float32)
px[:2, :, :3], px[2:, :, :3] = (1, 0, 0), (0, 0, 1)
image.pixels.foreach_set(px.ravel())
image.pack()


def pictured(name, tint=None):
    m, t, bsdf, _ = material(name)
    tex = add(t, "ShaderNodeTexImage", image=image)
    last = tex.outputs[0]
    if tint:
        x = add(t, "ShaderNodeHueSaturation")
        x.inputs["Value"].default_value = tint
        t.links.new(last, x.inputs["Color"])
        last = x.outputs[0]
    t.links.new(last, bsdf.inputs["Base Color"])
    return m


photo, tinted = pictured("Foto"), pictured("Foto oscura", 0.25)
loose, t, bsdf, _ = material("Foto suelta")
add(t, "ShaderNodeTexImage", image=image)
bsdf.inputs["Base Color"].default_value = (*GREEN, 1)
assert look.direct_picture(photo) and not look.direct_picture(tinted) and look.has_picture(tinted) and not look.has_picture(loose)
c = look.picture(tinted)
near(c[0, 0], (0.25, 0, 0))
near(c[-1, 0], (0, 0, 0.25))

# Painted on its corners, straight and through a mix.
painted, t, bsdf, _ = material("Pintado")
t.links.new(add(t, "ShaderNodeVertexColor", layer_name="Color").outputs[0], bsdf.inputs["Base Color"])

every = [two, mixed, ramp, plain, glass, held, photo, tinted, loose, painted]
park_objs = []
for skate in (True, False):
    for i, m in enumerate(every):
        me = bpy.data.meshes.new(m.name)
        b = pieces.Builder()
        b.box(-0.6, -0.6, 0, 0.6, 0.6, 0.6)
        me.from_pydata(b.verts, [], b.faces)
        me.uv_layers.new().uv.foreach_set("vector", np.tile([0, 0, 1, 0, 1, 1, 0, 1], 6).astype(np.float32))
        if m is painted:
            me.color_attributes.new("Color", "BYTE_COLOR", "CORNER").data.foreach_set("color", np.tile([1, 0.5, 0, 1], 24).astype(np.float32))
        me.materials.append(m)
        o = bpy.data.objects.new(m.name, me)
        o.location = (-8 + 1.7 * i, 4 if skate else 6.5, 0)
        scene.collection.objects.link(o)
        for x in bpy.context.selected_objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        assert bpy.ops.sesh.to_decor() == {"FINISHED"}
        if skate:
            assert bpy.ops.sesh.to_mesh() == {"FINISHED"}
            # (the same look in Blender)
            assert o.material_slots[0].material == m and o.sesh.kind == mesh.KIND
            park_objs.append(o)

# The park's own concrete stays so; a copy of it painted black is black.
concrete = pieces.material("hormigon")
black = concrete.copy()
next(n for n in black.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.042, 0.042, 0.04, 1)
assert black.name.startswith("SESH hormigon.")
slab = park_objs[0].data
slab.materials.append(concrete)
slab.materials.append(black)
assert mesh.colors(park_objs[0]) == [mesh._hex(GREEN), None, mesh._hex((0.042, 0.042, 0.04))]
slab.materials.pop()
slab.materials.pop()

# The quarters' edges.
quarters = {lip: pieces.new_piece(scene, "QUARTER", (-6 + 5 * i, -5, 0), 0, width=4, height=1.2, run=2, deck=1.2, lip=lip) for i, lip in enumerate(("coping", "metal", "none"))}
high = pieces.new_piece(scene, "QUARTER", (9, -5, 2), 0, width=3, height=1.2, run=2, deck=1.2, lip="none")
bpy.context.view_layer.update()

path = export.save(scene, OUT)[0]
data = json.load(open(path, encoding="utf-8"))
ramps = {o["id"]: o.get("finish") for o in data["obstacles"] if o["kind"] == "ramp"}
assert sorted(map(str, ramps.values())) == ["None", "metal", "none"], ramps
air = next(m for m in data["meshes"] if m.get("air") is not None and m["id"].startswith("quarter"))
assert [l["finish"] for l in air["lines"]] == [["none"]], air["lines"]
made = {m["id"]: m for m in data["meshes"]}
assert {k for k, m in made.items() if m.get("textured")} == {"foto", "foto-oscura", "pintado"}, {k: m.get("textured") for k, m in made.items()}
assert made["dos"]["colors"] == [mesh._hex(GREEN)] and made["foto-suelta"]["colors"] == [mesh._hex(GREEN)]

raw = open(path.replace(".park.json", ".glb"), "rb").read()
assert struct.unpack("<I", raw[8:12])[0] == len(raw)
n = struct.unpack("<I", raw[12:16])[0]
doc = json.loads(raw[20:20 + n])
mats = {m["name"]: m["pbrMetallicRoughness"] for m in doc["materials"]}
near(mats["Dos"]["baseColorFactor"][:3], GREEN)
near(mats["Mezcla"]["baseColorFactor"][:3], np.array(BROWN) * 0.3)
near(mats["Difuso"]["baseColorFactor"][:3], GREEN)
near(mats["Grupo"]["baseColorFactor"][:3], (0.1, 0.8, 0.7))
assert "baseColorTexture" in mats["Foto"] and "baseColorTexture" in mats["Foto oscura"] and "baseColorTexture" not in mats["Foto suelta"]
# (the pictures' bytes are where it says)
body = raw[28 + n:]
for im in doc["images"]:
    v = doc["bufferViews"][im["bufferView"]]
    assert body[v.get("byteOffset", 0):][:8] == b"\x89PNG\r\n\x1a\n"
assert any("COLOR_0" in p["attributes"] for m in doc["meshes"] for p in m["primitives"]), "painted corners"

# A quarter converted from Tab: free, still in Tab, with the edge it had.
for lip, o in quarters.items():
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    assert bpy.ops.sesh.to_mesh() == {"FINISHED"} and bpy.context.mode == "EDIT_MESH" and o.sesh.kind == mesh.KIND
    assert bpy.ops.sesh.mark.poll()
    bpy.ops.object.mode_set(mode="OBJECT")
    at = o.data.attributes[mesh.FINISH].data
    assert [at[e.index].value for e in o.data.edges if e.use_seam] == [mesh.finish_of(lip)]
# A point that isn't anywhere: said before the game refuses it, whether it's the piece or one of its corners.
assert not list(export.broken(export.Layout(scene))) and not any(t == export.BROKEN for _, t, _ in export.check(scene))
was = quarters["none"].location.x
quarters["none"].location.x = float("nan")
bpy.context.view_layer.update()
assert export.check(scene) == [("ERROR", export.BROKEN, quarters["none"].name)]
quarters["none"].location.x = was
park_objs[0].data.vertices[0].co.z = float("nan")
bpy.context.view_layer.update()
assert export.check(scene) == [("ERROR", export.BROKEN, park_objs[0].name)]
print("OK", bpy.app.version_string)
