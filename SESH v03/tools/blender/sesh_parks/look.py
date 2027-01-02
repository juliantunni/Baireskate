"""What colour a material is, as Blender shows it: its active output followed back to whatever paints it.

The game's look is flat: one colour or one picture per material. Node setups the glTF exporter gives up on
(and leaves white) are worked out here: mixes, ramps, hue and brightness, groups. What depends on the light
or on a noise is taken at its middle.
"""

import json
import os
import struct
import tempfile

import bpy
import numpy as np

GREY = (0.8, 0.8, 0.8)
LUMA = np.array((0.2126, 0.7152, 0.0722))
# A picture worked out here is no bigger than this on a side.
SIDE = 1024
UP = (0.0, 0.0, 1.0)


def to_linear(c):
    c = np.asarray(c, dtype=float)
    return np.where(c <= 0.04045, c / 12.92, (np.maximum(c, 0) + 0.055).clip(0.055) ** 2.4 / 1.055 ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def _output(tree, kind="OUTPUT_MATERIAL"):
    outs = [n for n in tree.nodes if n.type == kind]
    return next((n for n in outs if n.is_active_output), outs[0] if outs else None)


def _named(sockets, *names):
    return next((s for name in names for s in sockets if s.identifier == name or s.name == name), None)


def _back(socket, groups):
    """What's plugged into a socket: (the output it comes from, the groups it's inside of), or None. Goes through reroutes, muted nodes and groups."""
    for _ in range(200):
        link = next((l for l in socket.links if l.is_valid and not l.is_muted), None) if socket is not None and socket.is_linked else None
        if link is None:
            return None, socket, groups
        node, out = link.from_node, link.from_socket
        if node.type == "REROUTE":
            socket = node.inputs[0]
        elif node.mute:
            inner = next((l.from_socket for l in node.internal_links if l.to_socket == out), None)
            if inner is None:
                return None, None, groups
            socket = inner
        elif node.type == "GROUP" and node.node_tree:
            end = _output(node.node_tree, "GROUP_OUTPUT")
            socket, groups = (_named(end.inputs, out.identifier) if end else None), (*groups, node)
        elif node.type == "GROUP_INPUT" and groups:
            socket, groups = _named(groups[-1].inputs, out.identifier), groups[:-1]
        else:
            return (node, out), socket, groups
    return None, None, groups


def _painted(material):
    """The socket that gives a material its colour: (socket, groups), or None if there's no such thing."""
    tree = material.node_tree if material else None
    out = _output(tree) if tree else None
    return _shader(out.inputs["Surface"], ()) if out else None


def _shader(socket, groups, depth=0):
    got, _, groups = _back(socket, groups)
    if got is None or depth > 30:
        return None
    node = got[0]
    if node.type in ("MIX_SHADER", "ADD_SHADER"):
        both = [s for s in node.inputs if s.type == "SHADER"]
        fac = node.inputs[0]
        # (the one that shows the most; glass and holes have no colour of their own)
        if node.type == "MIX_SHADER" and not fac.is_linked and fac.default_value > 0.5:
            both.reverse()
        found = [f for f in (_shader(s, groups, depth + 1) for s in both) if f]
        return next((f for f in found if f[2] not in ("BSDF_TRANSPARENT", "HOLDOUT")), found[0] if found else None)
    if node.type == "BSDF_PRINCIPLED":
        base, glow = node.inputs["Base Color"], _named(node.inputs, "Emission Color", "Emission")
        power = node.inputs.get("Emission Strength")
        # (a lamp: black, and all of its colour is its light)
        if glow and power and not power.is_linked and power.default_value > 0 and not base.is_linked and max(base.default_value[:3]) < 0.02:
            base = glow
        return base, groups, node.type
    socket = _named(node.inputs, "Color", "Base Color")
    return (socket, groups, node.type) if socket else None


def _sources(material):
    """Every node that has a say in its colour."""
    found = _painted(material)
    todo, seen, out = [found[:2]] if found else [], set(), []
    while todo:
        socket, groups = todo.pop()
        got, _, inside = _back(socket, groups)
        if got is None:
            continue
        key = (got[0].as_pointer(), len(inside))
        if key not in seen:
            seen.add(key)
            out.append(got[0])
            todo += [(s, inside) for s in got[0].inputs if s.is_linked]
    return out


def _has_image(node):
    return node.type == "TEX_IMAGE" and node.image is not None


def has_picture(material):
    """A picture, or colours painted on its corners: more than one flat colour can tell."""
    return any(_has_image(n) or n.type == "VERTEX_COLOR" or n.type == "ATTRIBUTE" and n.attribute_type == "GEOMETRY" for n in _sources(material))


def pictures(material):
    """The names of its pictures."""
    return tuple(n.image.name for n in _sources(material) if _has_image(n))


def direct_picture(material):
    """Its colour is a picture (or painted corners) and nothing else: what the exporter does right, when there's one shader to pick from."""
    found = _painted(material)
    if not found or sum(n.type == "BSDF_PRINCIPLED" for n in material.node_tree.nodes) != 1 or found[2] != "BSDF_PRINCIPLED" or found[1]:
        return False
    got = _back(found[0], found[1])[0]
    return bool(got) and got[0].type in ("TEX_IMAGE", "VERTEX_COLOR")


def flat(material):
    """Its colour (linear), a picture's as the middle of it."""
    return tuple(float(v) for v in _mean(_colour(material, 8)))


def picture(material):
    """Its colour over its picture (rows from the bottom, linear), or a flat one."""
    return _colour(material, SIDE)


def _colour(material, side):
    if material.node_tree is None:
        return np.array(material.diffuse_color[:3])
    found = _painted(material)
    if not found:
        return np.array(GREY if _output(material.node_tree) else material.diffuse_color[:3])
    return _rgb(Eval(side).socket(found[0], found[1]))


def _mean(c):
    c = np.asarray(c, dtype=float)
    return c.reshape(-1, 3).mean(axis=0)


def _rgb(v):
    """(a single value is a grey)"""
    v = np.asarray(v, dtype=float)
    return v if v.ndim and v.shape[-1] == 3 else np.repeat(v[..., None], 3, axis=-1)


def _value(v):
    v = np.asarray(v, dtype=float)
    return v @ LUMA if v.ndim and v.shape[-1] == 3 else v


def _hsv(c):
    c = np.maximum(c, 0)
    hi, lo = c.max(axis=-1), c.min(axis=-1)
    d = np.where(hi - lo < 1e-9, 1, hi - lo)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    h = np.where(hi == r, (g - b) / d, np.where(hi == g, 2 + (b - r) / d, 4 + (r - g) / d)) / 6 % 1
    return np.where(hi - lo < 1e-9, 0, h), np.where(hi < 1e-9, 0, (hi - lo) / np.where(hi < 1e-9, 1, hi)), hi


def _from_hsv(h, s, v):
    k = (np.asarray(h)[..., None] * 6 + np.array((5.0, 3.0, 1.0))) % 6
    s, v = np.asarray(s)[..., None], np.asarray(v)[..., None]
    return v - v * s * np.clip(np.minimum(k, 4 - k), 0, 1)


def _blend(kind, t, a, b):
    t = np.clip(t, 0, 1)
    t = np.asarray(t)[..., None] if np.ndim(t) else t
    safe = lambda v: np.where(np.abs(v) < 1e-6, 1e-6, v)
    if kind == "MULTIPLY":
        b = a * b
    elif kind == "ADD":
        b = a + b
    elif kind == "SUBTRACT":
        b = a - b
    elif kind == "DIVIDE":
        b = a / safe(b)
    elif kind == "SCREEN":
        b = 1 - (1 - a) * (1 - b)
    elif kind == "OVERLAY":
        b = np.where(a < 0.5, 2 * a * b, 1 - 2 * (1 - a) * (1 - b))
    elif kind == "SOFT_LIGHT":
        b = (1 - a) * b * a + a * (1 - (1 - a) * (1 - b))
    elif kind == "LINEAR_LIGHT":
        b = a + 2 * b - 1
    elif kind == "DARKEN":
        b = np.minimum(a, b)
    elif kind == "LIGHTEN":
        b = np.maximum(a, b)
    elif kind == "DIFFERENCE":
        b = np.abs(a - b)
    elif kind == "EXCLUSION":
        b = a + b - 2 * a * b
    elif kind == "DODGE":
        b = np.clip(a / safe(1 - b), 0, 1)
    elif kind == "BURN":
        b = np.clip(1 - (1 - a) / safe(b), 0, 1)
    elif kind in ("HUE", "SATURATION", "COLOR", "VALUE"):
        (h, s, v), (h2, s2, v2) = _hsv(a), _hsv(b)
        b = _from_hsv(h2 if kind in ("HUE", "COLOR") else h, s2 if kind in ("SATURATION", "COLOR") else s, v2 if kind == "VALUE" else v)
    return a + (b - a) * t


MATH = {
    "ADD": lambda a, b, c: a + b, "SUBTRACT": lambda a, b, c: a - b, "MULTIPLY": lambda a, b, c: a * b, "MULTIPLY_ADD": lambda a, b, c: a * b + c,
    "DIVIDE": lambda a, b, c: a / np.where(np.abs(b) < 1e-9, np.inf, b), "POWER": lambda a, b, c: np.maximum(a, 0) ** b, "MINIMUM": lambda a, b, c: np.minimum(a, b),
    "MAXIMUM": lambda a, b, c: np.maximum(a, b), "LESS_THAN": lambda a, b, c: (a < b) * 1.0, "GREATER_THAN": lambda a, b, c: (a > b) * 1.0,
    "ABSOLUTE": lambda a, b, c: np.abs(a), "SQRT": lambda a, b, c: np.sqrt(np.maximum(a, 0)), "FRACT": lambda a, b, c: a % 1, "FLOOR": lambda a, b, c: np.floor(a),
    "ROUND": lambda a, b, c: np.floor(a + 0.5), "CEIL": lambda a, b, c: np.ceil(a),
}


class Eval:
    """Works a material's nodes out: numbers, colours (3), or whole pictures (rows, columns[, 3])."""

    def __init__(self, side):
        self.side, self.size, self.done = side, None, {}

    def socket(self, socket, groups):
        got, last, inside = _back(socket, groups)
        if got is None:
            v = getattr(last, "default_value", None)
            if v is None:
                return 0.5
            return np.array(v[:3]) if hasattr(v, "__len__") and not isinstance(v, str) else v if not isinstance(v, str) else 0.5
        node, out = got
        key = (node.as_pointer(), out.identifier, tuple(g.as_pointer() for g in inside))
        if key not in self.done:
            self.done[key] = 0.5
            self.done[key] = self.node(node, out, inside)
        return self.done[key]

    def node(self, n, out, groups):
        get = lambda *names: self.socket(_named(n.inputs, *names), groups)
        k = n.type
        if k == "TEX_IMAGE":
            return self.image(n.image, out.name == "Alpha") if n.image else np.zeros(3)
        if k == "RGB":
            return np.array(out.default_value[:3])
        if k == "VALUE":
            return out.default_value
        if k in ("VERTEX_COLOR", "ATTRIBUTE"):
            return np.ones(3)
        if k in ("MIX", "MIX_RGB"):
            if k == "MIX_RGB":
                t, a, b, clamp, kind = get("Fac"), get("Color1"), get("Color2"), n.use_clamp, n.blend_type
            else:
                end = {"RGBA": "Color", "VECTOR": "Vector", "FLOAT": "Float"}.get(n.data_type)
                if end is None:
                    return 0.5
                t, a, b = get("Factor_Float"), get(f"A_{end}"), get(f"B_{end}")
                clamp, kind = n.clamp_result, n.blend_type if end == "Color" else "MIX"
                if end == "Float":
                    return _value(a) + (_value(b) - _value(a)) * np.clip(_value(t), 0, 1)
            v = _blend(kind, _value(t), _rgb(a), _rgb(b))
            return np.clip(v, 0, 1) if clamp else v
        if k == "VALTORGB":
            at = np.clip(_value(get("Fac")), 0, 1)
            if not np.ndim(at):
                return np.array(n.color_ramp.evaluate(float(at))[:3])
            steps = np.array([n.color_ramp.evaluate(i / 255)[:3] for i in range(256)])
            return steps[np.round(at * 255).astype(int)]
        if k == "HUE_SAT":
            c = _rgb(get("Color"))
            h, s, v = _hsv(c)
            made = _from_hsv((h + _value(get("Hue")) + 0.5) % 1, np.clip(s * _value(get("Saturation")), 0, 1), v * _value(get("Value")))
            return _blend("MIX", _value(get("Fac")), c, np.maximum(made, 0))
        if k == "INVERT":
            c = _rgb(get("Color"))
            return _blend("MIX", _value(get("Fac")), c, 1 - c)
        if k == "GAMMA":
            g = _value(get("Gamma"))
            return np.maximum(_rgb(get("Color")), 0) ** (np.asarray(g)[..., None] if np.ndim(g) else g)
        if k == "BRIGHTCONTRAST":
            bright, contrast = (_rgb(_value(get(x))) for x in ("Bright", "Contrast"))
            return np.maximum(_rgb(get("Color")) * (1 + contrast) + bright - contrast * 0.5, 0)
        if k == "RGBTOBW":
            return _value(_rgb(get("Color")))
        if k in ("SEPARATE_COLOR", "SEPRGB", "SEPXYZ"):
            c = _rgb(get("Color", "Image", "Vector"))
            i = list(n.outputs).index(out)
            return _hsv(c)[i] if getattr(n, "mode", "RGB") == "HSV" else c[..., i]
        if k in ("COMBINE_COLOR", "COMBRGB", "COMBXYZ"):
            parts = np.broadcast_arrays(*(_value(self.socket(s, groups)) for s in list(n.inputs)[:3]))
            return _from_hsv(*parts) if getattr(n, "mode", "RGB") == "HSV" else np.stack(parts, axis=-1)
        if k == "MATH":
            v = [_value(self.socket(s, groups)) for s in n.inputs]
            v = MATH.get(n.operation, lambda a, b, c: a)(*(np.asarray(x, dtype=float) for x in (v + [0, 0, 0])[:3]))
            return np.clip(v, 0, 1) if n.use_clamp else v
        if k == "VECT_MATH":
            a, b, c = (_rgb(x) for x in ([self.socket(s, groups) for s in n.inputs if s.type == "VECTOR"] + [0, 0, 0])[:3])
            if n.operation == "DOT_PRODUCT":
                return (a * b).sum(axis=-1)
            if n.operation == "LENGTH":
                return np.sqrt((a * a).sum(axis=-1))
            if n.operation == "SCALE":
                return a * _rgb(_value(get("Scale")))
            return MATH.get(n.operation, lambda a, b, c: a)(a, b, c)
        if k == "MAP_RANGE" and n.data_type == "FLOAT":
            v, lo, hi, lo2, hi2 = (_value(get(x)) for x in ("Value", "From Min", "From Max", "To Min", "To Max"))
            span = hi - lo
            t = (v - lo) / np.where(np.abs(span) < 1e-9, np.inf, span)
            return lo2 + (hi2 - lo2) * (np.clip(t, 0, 1) if n.clamp else t)
        if k == "TEX_CHECKER":
            return (_rgb(get("Color1")) + _rgb(get("Color2"))) / 2
        if k == "TEX_BRICK":
            return (_rgb(get("Color1")) + _rgb(get("Color2"))) / 2 if out.name == "Color" else 0.0
        # (seen from the front: nothing bent, every normal the same)
        if out.type == "VECTOR":
            return np.array(UP)
        if k in ("FRESNEL", "LAYER_WEIGHT", "AMBIENT_OCCLUSION") and out.name != "Color":
            return 1.0 if k == "AMBIENT_OCCLUSION" else 0.0
        through = _named(n.inputs, "Color", "Image")
        return self.socket(through, groups) if through else 0.5

    def image(self, image, alpha):
        w, h = image.size
        if not w or not h:
            return 1.0 if alpha else np.array(GREY)
        px = np.empty(w * h * image.channels, dtype=np.float32)
        image.pixels.foreach_get(px)
        px = px.reshape(h, w, image.channels)
        if self.size is None:
            big = max(w, h, self.side) / self.side
            self.size = (max(1, round(h / big)), max(1, round(w / big)))
        rows, cols = (((np.arange(n) + 0.5) * m / n).astype(int) for n, m in zip(self.size, (h, w)))
        px = px[rows][:, cols]
        if alpha:
            return px[..., 3].astype(float) if image.channels > 3 else 1.0
        c = px[..., :3].astype(float) if image.channels >= 3 else np.repeat(px[..., :1], 3, axis=-1).astype(float)
        # (a file's own numbers are as written; a float picture's are linear already)
        return c if image.is_float or image.colorspace_settings.name in ("Non-Color", "Linear Rec.709", "Raw") else to_linear(c)


# --- The .glb ----------------------------------------------------------------------


def _png(rgb):
    """A picture (linear, rows from the bottom) as a .png's bytes."""
    h, w, _ = rgb.shape
    image = bpy.data.images.new("SESH tmp", w, h, alpha=False)
    try:
        px = np.ones((h, w, 4), dtype=np.float32)
        px[..., :3] = to_srgb(rgb)
        image.pixels.foreach_set(px.ravel())
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "a.png")
            image.filepath_raw, image.file_format = path, "PNG"
            image.save()
            with open(path, "rb") as f:
                return f.read()
    finally:
        bpy.data.images.remove(image)


def repaint(path):
    """An exported .glb with its materials' colours as Blender shows them, where the exporter couldn't tell."""
    with open(path, "rb") as f:
        raw = f.read()
    n = struct.unpack("<I", raw[12:16])[0]
    doc, rest = json.loads(raw[20:20 + n]), raw[20 + n:]
    data = bytearray(rest[8:8 + struct.unpack("<I", rest[:4])[0]]) if rest else bytearray()
    for m in doc.get("materials", []):
        own = bpy.data.materials.get(m.get("name", ""))
        if own is None or own.node_tree is None or direct_picture(own):
            continue
        pbr = m.setdefault("pbrMetallicRoughness", {})
        c = picture(own) if has_picture(own) else np.array(flat(own))
        alpha = pbr.get("baseColorFactor", (1, 1, 1, 1))[3]
        pbr.pop("baseColorTexture", None)
        pbr["baseColorFactor"] = [1.0, 1.0, 1.0, alpha]
        if c.ndim == 1:
            pbr["baseColorFactor"][:3] = [float(v) for v in np.clip(c, 0, 1)]
            continue
        png = _png(c)
        data += b"\0" * (-len(data) % 4)
        views, images, textures = (doc.setdefault(k, []) for k in ("bufferViews", "images", "textures"))
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(png)})
        images.append({"bufferView": len(views) - 1, "mimeType": "image/png", "name": own.name})
        textures.append({"source": len(images) - 1})
        pbr["baseColorTexture"] = {"index": len(textures) - 1}
        data += png
    data += b"\0" * (-len(data) % 4)
    if data:
        doc.setdefault("buffers", [{}])[0]["byteLength"] = len(data)
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    body = struct.pack("<I4s", len(text), b"JSON") + text + (struct.pack("<I4s", len(data), b"BIN\0") + bytes(data) if data else b"")
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body)
