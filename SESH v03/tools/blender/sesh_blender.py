"""
Arma el .blend de SESH a partir de sesh-escena.sesh (/export, "Escena completa para Blender").

    blender --background --python sesh_blender.py -- sesh-escena.sesh sesh-promo.blend

Hecho para Blender 5.1 o más nuevo. Deja dos escenas: "Park" y "Personajes", con el look del juego
(rampa toon, sombra lavanda, cemento, marcas del piso, línea de tinta) igual en Eevee y en Cycles.

El sombreado: el juego suma las luces en números sRGB; acá se calculan los dos colores de cada punto
(en sombra y al sol), se pasan a lineal, y el sol de la escena solo decide cuál de los dos va: el de
sombra es emisión y la diferencia es un difuso mirando siempre al sol. Por eso anda igual en los dos
motores, sin Shader to RGB (que Cycles no tiene).
"""

import io, json, math, os, struct, sys, tempfile
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

U = 15.0  # unidades del juego por metro
# three (x, arriba, y) → Blender (x, y, arriba)
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
NOMBRES = {"body": "cuerpo", "torso": "torso", "head": "cabeza", "tail": "cola", "frontArm": "brazo_adelante", "backArm": "brazo_atras", "frontLeg": "pierna_adelante", "backLeg": "pierna_atras", "board": "tabla"}
CATEGORIAS = {"gorra": "Gorra", "remera": "Remera", "pantalon": "Pantalon", "zapas": "Zapatillas"}

hexc = lambda h: [((h >> s) & 255) / 255 for s in (16, 8, 0)]
# Los momentos del día del juego (engine3d.ts applyTime y podiumLight): color, fuerza y de dónde viene.
MOMENTOS = [
    ("Mañana", dict(fondo=0x9FD4F3, niebla=0xC8E6F6, amb=(0xCFD0DA, 0.56), rel=(0xC4D2FF, 0.2), sol=(0xFFF4E6, 0.5), dir=(-0.62, 1.15, 0.45), noche=0)),
    ("Atardecer", dict(fondo=0xF2A77A, niebla=0xE9B08E, amb=(0xB79EC8, 0.5), rel=(0x8F8CE0, 0.2), sol=(0xFFA25A, 0.66), dir=(-0.92, 0.6, 0.3), noche=0)),
    ("Noche", dict(fondo=0x121830, niebla=0x161C34, amb=(0x55608C, 0.32), rel=(0x3C58A0, 0.1), sol=(0xA8B8FF, 0.12), dir=(0.4, 0.9, -0.3), noche=1)),
    ("Podio", dict(fondo=0xF4BF92, niebla=0xEEC6A2, amb=(0xD9C6C4, 0.6), rel=(0xA9A4E0, 0.12), sol=(0xFFD09A, 0.6), dir=(0.8, 0.62, 0.5), noche=0)),
]
FAROLES = [(150, 170), (330, 390), (520, 180), (700, 400), (880, 190), (1060, 390), (1220, 230)]


# ---- El archivo ------------------------------------------------------------------

class Datos:
    def __init__(self, path):
        with open(path, "rb") as f:
            if f.read(4) != b"SESH":
                raise SystemExit("No es un archivo .sesh")
            n = struct.unpack("<I", f.read(4))[0]
            self.h = json.loads(f.read(n))
            self.raw = f.read()

    def arr(self, b):
        return np.frombuffer(self.raw, dtype={"f": "<f4", "u": "<u4", "b": "u1"}[b["t"]], count=b["n"], offset=b["o"])


# ---- Nodos -------------------------------------------------------------------------

class Red:
    """Atajos para armar árboles de nodos: cada operación devuelve su salida."""

    def __init__(self, tree):
        self.t, self.n = tree, tree.nodes
        self.k = 0

    def add(self, kind, label=None, **props):
        x = self.n.new(kind)
        x.location = ((self.k % 14) * 190, -(self.k // 14) * 260)
        self.k += 1
        for a, v in props.items():
            setattr(x, a, v)
        if label:
            x.label = label
        return x

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, socket)
        elif v is not None:
            if hasattr(v, "__len__") and not isinstance(v, str):
                v = tuple(v)
                want = len(socket.default_value)
                v = (v + (1.0,) * 4)[:want] if want == 4 else v[:want]
            socket.default_value = v

    def m(self, op, a, b=None, c=None, clamp=False):
        x = self.add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for s, v in zip(x.inputs, (a, b, c)):
            self.put(s, v)
        return x.outputs[0]

    def v(self, op, a, b=None, c=None, scale=None):
        x = self.add("ShaderNodeVectorMath", operation=op)
        for s, v in zip(x.inputs, (a, b, c)):
            self.put(s, v)
        if scale is not None:
            self.put(x.inputs["Scale"], scale)
        return x.outputs["Value"] if op in ("DOT_PRODUCT", "LENGTH", "DISTANCE") else x.outputs["Vector"]

    def mix(self, f, a, b):
        x = self.add("ShaderNodeMix", data_type="VECTOR", clamp_factor=True)
        self.put(x.inputs[0], f), self.put(x.inputs[4], a), self.put(x.inputs[5], b)
        return x.outputs[1]

    def smooth(self, v, a, b):
        x = self.add("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.put(x.inputs[0], v), self.put(x.inputs[1], a), self.put(x.inputs[2], b)
        x.inputs[3].default_value, x.inputs[4].default_value = 0, 1
        return x.outputs[0]

    def xyz(self, x=0, y=0, z=0):
        c = self.add("ShaderNodeCombineXYZ")
        for s, v in zip(c.inputs, (x, y, z)):
            self.put(s, v)
        return c.outputs[0]

    def sep(self, v):
        c = self.add("ShaderNodeSeparateXYZ")
        self.put(c.inputs[0], v)
        return c.outputs

    def gamma(self, v, g):
        x = self.add("ShaderNodeGamma")
        self.put(x.inputs[0], v), self.put(x.inputs[1], g)
        return x.outputs[0]

    def lineal(self, v):
        """De los números sRGB del juego a luz lineal."""
        v = self.v("MINIMUM", self.v("MAXIMUM", v, (0, 0, 0)), (1, 1, 1))
        return self.gamma(self.v("SCALE", self.v("ADD", v, (0.055,) * 3), scale=1 / 1.055), 2.4)

    def srgb(self, v):
        return self.v("SUBTRACT", self.v("SCALE", self.gamma(self.v("MAXIMUM", v, (0, 0, 0)), 1 / 2.4), scale=1.055), (0.055,) * 3)

    def grupo(self, tree, **inputs):
        x = self.add("CompositorNodeGroup" if self.t.bl_idname == "CompositorNodeTree" else "ShaderNodeGroup")
        x.node_tree = tree
        x.width = 220
        for k, v in inputs.items():
            self.put(x.inputs[k.replace("_", " ")], v)
        return x

    def imagen(self, img, uv=None, extension="REPEAT", interpolation="Linear"):
        x = self.add("ShaderNodeTexImage", image=img, extension=extension, interpolation=interpolation)
        if uv is not None:
            self.put(x.inputs[0], uv)
        return x


def nuevo_grupo(name, kind="ShaderNodeTree", ins=(), outs=()):
    t = bpy.data.node_groups.new(name, kind)
    for d, side in ((ins, "INPUT"), (outs, "OUTPUT")):
        for nm, ty, *rest in d:
            s = t.interface.new_socket(nm, in_out=side, socket_type="NodeSocket" + ty)
            if rest:
                s.default_value = rest[0]
            if len(rest) > 1:
                s.min_value, s.max_value = rest[1], rest[2]
    r = Red(t)
    i, o = r.add("NodeGroupInput"), r.add("NodeGroupOutput")
    return t, r, i.outputs, o.inputs


def driver(owner, path, expr, index=-1, **vars):
    """Una expresión simple (anda sin habilitar scripts). vars: nombre = (objeto, ruta) o (objeto, canal, 'T')."""
    f = owner.driver_add(path, index) if index >= 0 else owner.driver_add(path)
    d = f.driver
    d.type = "SCRIPTED"
    for nm, spec in vars.items():
        v = d.variables.new()
        v.name = nm
        if len(spec) == 3:
            v.type = "TRANSFORMS"
            t = v.targets[0]
            t.id, t.transform_type, t.transform_space, t.rotation_mode = spec[0], spec[1], "WORLD_SPACE", "XYZ"
        else:
            v.targets[0].id, v.targets[0].data_path = spec
    d.expression = expr
    return f


def segun(vals, var="m"):
    """'a if m==0 else b if m==1…'"""
    if all(abs(v - vals[0]) < 1e-6 for v in vals):
        return f"{vals[0]:.5g}"
    s = f"{vals[-1]:.5g}"
    for i in range(len(vals) - 2, -1, -1):
        s = f"({vals[i]:.5g} if {var}=={i} else {s})"
    return s


class Look:
    """El control, el sol y los grupos de nodos compartidos."""

    def __init__(self, d):
        self.d = d
        W, H, OUT = d.h["world"]
        self.W, self.H = W, H
        ctl = self.ctl = bpy.data.objects.new("SESH Control", None)
        ctl.empty_display_type = "SPHERE"
        ctl.empty_display_size = 1.5
        ctl.location = (W / 2, 4, 3)
        ctl["Momento"] = 0
        ctl.id_properties_ui("Momento").update(items=[(f"M{i}", n, "", i) for i, (n, _) in enumerate(MOMENTOS)], default=0, description="La luz del juego a esa hora")
        ctl["Luz real"] = 0.0
        ctl.id_properties_ui("Luz real").update(min=0.0, max=1.0, default=0.0, subtype="FACTOR", description="0: el sombreado toon del juego. 1: materiales y luz físicos (rebotes, cielo, luces que agregues)")
        ctl["Bruma afuera"] = 1.0
        ctl.id_properties_ui("Bruma afuera").update(min=0.0, max=1.0, default=1.0, subtype="FACTOR", description="El piso de afuera del park se pierde en la bruma, como en el juego")
        M = self.M = (ctl, '["Momento"]')
        # El sol: el padre lo pone donde lo tiene el juego a esa hora; girando la luz se corrige a mano.
        eul = []
        for _, k in MOMENTOS:
            v = C @ Vector(k["dir"])
            eul.append(v.to_track_quat("Z", "Y").to_euler("XYZ"))
        for a in range(3):
            for i in range(1, len(eul)):
                while eul[i][a] - eul[0][a] > math.pi: eul[i][a] -= 2 * math.pi
                while eul[i][a] - eul[0][a] < -math.pi: eul[i][a] += 2 * math.pi
        base = self.sol_base = bpy.data.objects.new("SESH Sol (hora del juego)", None)
        base.location = (W / 2, 8, 14)
        base.empty_display_size = 0.5
        for a in range(3):
            driver(base, "rotation_euler", segun([e[a] for e in eul]), a, m=M)
        lamp = bpy.data.lights.new("SESH Sol", "SUN")
        lamp.angle = math.radians(0.6)
        lamp.energy = math.pi
        sol = self.sol = bpy.data.objects.new("SESH Sol", lamp)
        sol.parent = base
        for ch in range(3):
            c = [(lambda v: ((v + 0.055) / 1.055) ** 2.4)(hexc(k["sol"][0])[ch]) for _, k in MOMENTOS]
            driver(lamp, "color", f"1-r+r*{segun(c)}", ch, m=M, r=(ctl, '["Luz real"]'))
        e = [k["sol"][1] / 0.5 for _, k in MOMENTOS]
        driver(lamp, "energy", f"3.14159*(1-r+r*{segun(e)})", m=M, r=(ctl, '["Luz real"]'))
        self.luz = self._luz()
        self.toon = self._toon(W, H, OUT)
        self.cemento = self._cemento(W, H)
        self.world = self._world()
        self.tinta = self._tinta()

    def color_de(self, r, key, label):
        """Un color del momento (sRGB por su fuerza), por drivers."""
        x = r.add("ShaderNodeCombineXYZ", label)
        for ch in range(3):
            vals = []
            for _, k in MOMENTOS:
                c = k[key]
                h, f = c if isinstance(c, tuple) else (c, 1)
                vals.append(hexc(h)[ch] * f)
            driver(x.inputs[ch], "default_value", segun(vals), m=self.M)
        return x.outputs[0]

    def valor(self, red, label, expr, **vars):
        x = red.add("ShaderNodeValue", label)
        driver(x.outputs[0], "default_value", expr, **vars)
        return x.outputs[0]

    def _luz(self):
        t, r, i, o = nuevo_grupo("SESH Luz", outs=[("Ambiente", "Vector"), ("Relleno", "Vector"), ("Hacia el relleno", "Vector"), ("Sol", "Vector"), ("Hacia el sol", "Vector"), ("Noche", "Float"), ("Bruma", "Vector"), ("Fondo", "Vector"), ("Luz real", "Float"), ("Bruma afuera", "Float")])
        r.put(o["Ambiente"], self.color_de(r, "amb", "Ambiente"))
        r.put(o["Relleno"], self.color_de(r, "rel", "Relleno"))
        r.put(o["Hacia el relleno"], r.xyz(*(C @ Vector((0.75, 0.55, -0.6))).normalized()))
        r.put(o["Sol"], self.color_de(r, "sol", "Sol"))
        x = r.add("ShaderNodeCombineXYZ", "Hacia el sol")
        rot = dict(a=(self.sol, "ROT_X", "T"), b=(self.sol, "ROT_Y", "T"), c=(self.sol, "ROT_Z", "T"))
        driver(x.inputs[0], "default_value", "cos(c)*sin(b)*cos(a)+sin(c)*sin(a)", **rot)
        driver(x.inputs[1], "default_value", "sin(c)*sin(b)*cos(a)-cos(c)*sin(a)", **rot)
        driver(x.inputs[2], "default_value", "cos(a)*cos(b)", a=rot["a"], b=rot["b"])
        r.put(o["Hacia el sol"], x.outputs[0])
        r.put(o["Noche"], self.valor(r, "Noche", segun([k["noche"] for _, k in MOMENTOS]), m=self.M))
        r.put(o["Bruma"], self.color_de(r, "niebla", "Bruma"))
        r.put(o["Fondo"], self.color_de(r, "fondo", "Fondo"))
        r.put(o["Luz real"], self.valor(r, "Luz real", "r", r=(self.ctl, '["Luz real"]')))
        r.put(o["Bruma afuera"], self.valor(r, "Bruma afuera", "r", r=(self.ctl, '["Bruma afuera"]')))
        return t

    def rampa(self, r, ndl):
        """La rampa toon del juego: seis escalones duros (toon.ts toonRamp)."""
        x = r.add("ShaderNodeValToRGB", "Rampa toon")
        cr = x.color_ramp
        cr.interpolation = "CONSTANT"
        for k, v in enumerate((88, 128, 168, 208, 240, 255)):
            e = cr.elements[k] if k < len(cr.elements) else cr.elements.new(k / 6)
            e.position, e.color = k / 6, (v / 255,) * 3 + (1,)
        r.put(x.inputs[0], r.m("MULTIPLY_ADD", ndl, 0.5, 0.5))
        return r.sep(x.outputs[0])[0]

    def _toon(self, W, H, OUT):
        t, r, i, o = nuevo_grupo("SESH Toon", ins=[("Color", "Vector", (1, 1, 1)), ("Alpha", "Float", 1.0, 0, 1), ("Con luz", "Float", 1.0, 0, 1), ("Tinta", "Float", 1.0, 0, 1), ("En el park", "Float", 1.0, 0, 1)], outs=[("Eevee", "Shader"), ("Cycles", "Shader")])
        g = r.add("ShaderNodeNewGeometry")
        P, N = g.outputs["Position"], g.outputs["Normal"]
        L = r.grupo(self.luz).outputs
        ns = r.v("DOT_PRODUCT", N, L["Hacia el sol"])
        base = r.v("ADD", L["Ambiente"], r.v("SCALE", L["Relleno"], scale=self.rampa(r, r.v("DOT_PRODUCT", N, L["Hacia el relleno"]))))
        # Los faroles de noche: luz cálida que se apaga a los 21 m, sin sombras, como en el juego.
        tot = None
        for x, y in FAROLES:
            to = r.v("SUBTRACT", ((x + 15) / U, -(y + 15) / U, 98 / U), P)
            fall = r.m("SUBTRACT", 1, r.m("POWER", r.m("DIVIDE", r.v("LENGTH", to), 320 / U), 4), clamp=True)
            k = r.m("MULTIPLY", r.m("MULTIPLY", fall, fall), self.rampa(r, r.v("DOT_PRODUCT", N, r.v("NORMALIZE", to))))
            tot = k if tot is None else r.m("ADD", tot, k)
        lamps = r.v("SCALE", [c * 0.62 for c in hexc(0xFFDCA8)], scale=r.m("MULTIPLY", tot, L["Noche"]))
        base = r.v("ADD", base, lamps)
        sombra = r.v("MULTIPLY", i["Color"], base)
        al_sol = r.v("MULTIPLY", i["Color"], r.v("ADD", base, r.v("SCALE", L["Sol"], scale=self.rampa(r, ns))))
        sombra = r.mix(i["Con luz"], i["Color"], sombra)
        al_sol = r.mix(i["Con luz"], i["Color"], al_sol)
        # Afuera del park el piso se va en bruma (toon.ts, la máscara del park).
        out = r.v("LENGTH", r.v("MAXIMUM", r.v("MAXIMUM", r.v("MULTIPLY", P, (-1, 1, 0)), r.v("SUBTRACT", r.v("MULTIPLY", P, (1, -1, 0)), (W, H, 0))), (0, 0, 0)))
        h = r.m("MULTIPLY", r.smooth(out, OUT * 0.4, OUT * 1.1), r.m("EXPONENT", r.m("MULTIPLY", r.m("MAXIMUM", r.sep(P)[2], 0), -15 / 60)))
        h = r.m("MULTIPLY", r.m("MULTIPLY", r.m("MULTIPLY", h, 0.9), i["En el park"]), L["Bruma afuera"])
        S = r.lineal(r.mix(h, sombra, L["Bruma"]))
        D = r.v("SUBTRACT", r.lineal(r.mix(h, al_sol, L["Bruma"])), S)
        # (de espaldas al sol no le llega, aunque la chapa sea fina)
        D = r.v("SCALE", D, scale=r.m("GREATER_THAN", ns, 0))
        em = r.add("ShaderNodeEmission", "En sombra")
        r.put(em.inputs[0], S)
        # Cycles oscurece un difuso cuya normal no es la de la superficie (el arreglo de Conty para el bump):
        # se le devuelve justo eso, así los dos motores dan el mismo color.
        t2 = r.m("SUBTRACT", r.m("DIVIDE", 1, r.m("MAXIMUM", r.m("MULTIPLY", ns, ns), 0.0004)), 1)
        k = r.m("SQRT", r.m("MULTIPLY_ADD", r.m("MINIMUM", r.m("MULTIPLY", t2, 0.125), 1), t2, 1))
        devuelto = r.v("SCALE", D, scale=r.m("MULTIPLY_ADD", k, 0.5, 0.5))
        # Lo toon lo ve solo la cámara: no ilumina nada alrededor.
        camara_ = r.add("ShaderNodeLightPath").outputs["Is Camera Ray"]
        negro = r.add("ShaderNodeEmission")
        negro.inputs[1].default_value = 0
        real = r.add("ShaderNodeBsdfPrincipled", "Luz real")
        r.put(real.inputs["Base Color"], r.lineal(i["Color"]))
        real.inputs["Roughness"].default_value = 0.75
        r.put(real.inputs["Emission Color"], r.lineal(i["Color"]))
        r.put(real.inputs["Emission Strength"], r.m("SUBTRACT", 1, i["Con luz"]))
        tr = r.add("ShaderNodeBsdfTransparent")
        for motor, color in (("Eevee", D), ("Cycles", devuelto)):
            dif = r.add("ShaderNodeBsdfDiffuse", "Lo que suma el sol")
            r.put(dif.inputs["Color"], color), r.put(dif.inputs["Normal"], L["Hacia el sol"])
            add = r.add("ShaderNodeAddShader")
            r.put(add.inputs[0], em.outputs[0]), r.put(add.inputs[1], dif.outputs[0])
            cam, look, fin = (r.add("ShaderNodeMixShader", n) for n in ("Solo cámara", "Juego / Luz real", "Opacidad"))
            r.put(cam.inputs[0], camara_), r.put(cam.inputs[1], negro.outputs[0]), r.put(cam.inputs[2], add.outputs[0])
            r.put(look.inputs[0], L["Luz real"]), r.put(look.inputs[1], cam.outputs[0]), r.put(look.inputs[2], real.outputs[0])
            r.put(fin.inputs[0], i["Alpha"]), r.put(fin.inputs[1], tr.outputs[0]), r.put(fin.inputs[2], look.outputs[0])
            r.put(o[motor], fin.outputs[0])
        # Para la línea de tinta: la normal, la profundidad (1/z) y dónde no va. Cycles suma una vez por cada
        # capa transparente que atraviesa (Eevee guarda solo la opaca de atrás): el verde de "SESH Datos"
        # cuenta las capas y el compositor divide.
        va = r.m("GREATER_THAN", i["Alpha"], 0.001)
        a = r.add("ShaderNodeOutputAOV", aov_name="SESH Normal")
        r.put(a.inputs[0], r.v("SCALE", r.v("MULTIPLY_ADD", N, (0.5,) * 3, (0.5,) * 3), scale=va))
        cerca = r.m("DIVIDE", va, r.m("MAXIMUM", r.add("ShaderNodeCameraData").outputs["View Z Depth"], 0.01))
        a = r.add("ShaderNodeOutputAOV", aov_name="SESH Datos")
        r.put(a.inputs[0], r.xyz(r.m("MULTIPLY", i["Tinta"], va), va, cerca))
        return t

    def imagen(self, i):
        return self.d.imgs[i]

    def _cemento(self, W, H):
        t, r, i, o = nuevo_grupo("SESH Cemento", ins=[("Color", "Vector", (1, 1, 1)), ("Grano", "Float", 1.0, 0, 1), ("Mugre alrededor", "Float", 1.0, 0, 1), ("Marcas solo arriba", "Float", 1.0, 0, 1)], outs=[("Color", "Vector")])
        w = self.d.h["wear"]
        g = r.add("ShaderNodeNewGeometry")
        P, N = g.outputs["Position"], r.v("ABSOLUTE", g.outputs["Normal"])
        n = r.sep(N)
        p = r.sep(P)
        T = 60 / U
        yy = r.m("MULTIPLY", p[1], -1)
        gc = None
        tot = r.m("ADD", r.m("ADD", n[0], n[1]), n[2])
        for a, b, k in ((p[0], yy, n[2]), (p[0], p[2], n[1]), (yy, p[2], n[0])):
            tx = r.imagen(self.imagen(w["concrete"]), r.v("SCALE", r.xyz(a, b), scale=1 / T))
            c = r.m("MULTIPLY", r.sep(tx.outputs[0])[1], r.m("DIVIDE", k, tot))
            gc = c if gc is None else r.m("ADD", gc, c)
        grain = r.m("MINIMUM", r.m("MAXIMUM", r.m("MULTIPLY_ADD", r.m("SUBTRACT", gc, 0.4), 5, 1), 0.8), 1.15)
        grain = r.m("MULTIPLY_ADD", r.m("SUBTRACT", grain, 1), r.m("MULTIPLY", i["Grano"], 0.6), 1)
        uv = r.xyz(r.m("DIVIDE", p[0], W), r.m("MULTIPLY_ADD", p[1], 1 / H, 1))
        q = r.sep(uv)
        dentro = r.m("MULTIPLY", r.m("COMPARE", q[0], 0.5, 0.5), r.m("COMPARE", q[1], 0.5, 0.5))

        def shade(v):
            dark = r.m("MULTIPLY", r.m("SUBTRACT", 1, r.m("EXPONENT", r.m("DIVIDE", r.m("SUBTRACT", v, 1), 0.36))), 0.36)
            return r.v("SUBTRACT", (1, 1, 1), r.v("SCALE", (0.9, 1.0, 1.15), scale=r.m("MULTIPLY", dark, dentro)))

        marks = r.sep(r.imagen(self.imagen(w["image"]), uv, "EXTEND").outputs[0])[0]
        ar = r.sep(r.imagen(self.imagen(w["around"]), uv, "EXTEND", "Cubic").outputs[0])[0]
        ar = r.m("MULTIPLY", r.m("MULTIPLY", r.m("SUBTRACT", 1, ar), 1.4, clamp=True), i["Mugre alrededor"])
        up = r.smooth(n[2], 0.55, 0.8)
        up = r.m("ADD", up, r.m("SUBTRACT", 1, i["Marcas solo arriba"]), clamp=True)
        c = r.v("MULTIPLY", i["Color"], shade(r.m("SUBTRACT", 1, ar)))
        c = r.v("MULTIPLY", c, r.mix(up, (1, 1, 1), shade(marks)))
        # (afuera del park el cemento es liso)
        r.put(o["Color"], r.v("SCALE", c, scale=r.m("MULTIPLY_ADD", r.m("SUBTRACT", grain, 1), dentro, 1)))
        return t

    def _world(self):
        w = bpy.data.worlds.new("SESH Cielo")
        w.use_nodes = True
        w.node_tree.nodes.clear()
        r = Red(w.node_tree)
        L = r.grupo(self.luz).outputs
        lp = r.add("ShaderNodeLightPath")
        bg = r.add("ShaderNodeBackground")
        r.put(bg.inputs[0], r.lineal(L["Fondo"]))
        # (el cielo solo ilumina con la luz real: la del juego ya trae su ambiente)
        r.put(bg.inputs[1], r.m("MAXIMUM", lp.outputs["Is Camera Ray"], L["Luz real"]))
        r.put(r.add("ShaderNodeOutputWorld").inputs[0], bg.outputs[0])
        return w

    def _tinta(self):
        """La línea de tinta y el acabado (toon.ts ToonPost), con los valores del juego en compu."""
        t, r, i, o = nuevo_grupo("SESH Tinta y acabado", "CompositorNodeTree", ins=[
            ("Image", "Color"), ("Normal", "Color"), ("Datos", "Color"),
            ("Tinta", "Float", 0.85, 0, 1), ("Grosor", "Float", 0.65, 0, 5), ("Color de la tinta", "Color", (*hexc(0x2C2546), 1)),
            ("Niebla", "Float", 0.45, 0, 1), ("Niebla desde", "Float", 0.0, 0, 500), ("Niebla hasta", "Float", 31.0, 1, 1000),
            ("Saturacion", "Float", 1.27, 0, 3), ("Vineta", "Float", 0.18, 0, 1), ("Aberracion", "Float", 2.7, 0, 20), ("Grano", "Float", 0.07, 0, 0.5)], outs=[("Image", "Color")])
        dims = r.add("CompositorNodeImageInfo")
        r.put(dims.inputs[0], i["Image"])
        size = r.sep(dims.outputs["Dimensions"])
        px = r.m("DIVIDE", size[1], 1080)
        co = r.add("CompositorNodeImageCoordinates")
        r.put(co.inputs[0], i["Image"])
        norm = r.v("SUBTRACT", co.outputs["Normalized"], (0.5, 0.5, 0))

        def corrida(img, vec):
            x = r.add("CompositorNodeDisplace")
            r.put(x.inputs[0], img), r.put(x.inputs[1], vec)
            for k in ("Extension X", "Extension Y"):
                x.inputs[k].default_value = "Extend"
            return x.outputs[0]

        q = r.sep(i["Datos"])
        capas = r.m("DIVIDE", 1, r.m("MAXIMUM", q[1], 1))
        cerca = r.m("MULTIPLY", q[2], capas)
        normal = r.v("SCALE", i["Normal"], scale=capas)
        va = donde = r.smooth(r.m("MULTIPLY", q[0], capas), 0.6, 0.95)
        z = r.m("DIVIDE", 1, r.m("MAXIMUM", cerca, 0.0005))
        # Más gruesa de cerca, más fina de lejos.
        w = r.m("MULTIPLY", r.m("MULTIPLY", r.m("MULTIPLY_ADD", r.smooth(z, 10, 60), -0.6, 1.4), i["Grosor"]), px)
        n0 = r.v("MULTIPLY_ADD", normal, (2,) * 3, (-1,) * 3)
        de = ne = None
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            off = r.xyz(r.m("MULTIPLY", w, dx), r.m("MULTIPLY", w, dy))
            zn = r.m("DIVIDE", 1, r.m("MAXIMUM", corrida(cerca, off), 0.0005))
            d = r.m("DIVIDE", r.m("SUBTRACT", zn, z), z)
            nn = r.v("MULTIPLY_ADD", corrida(normal, off), (2,) * 3, (-1,) * 3)
            k = r.m("SUBTRACT", 1, r.v("DOT_PRODUCT", n0, nn))
            de = d if de is None else r.m("MAXIMUM", de, d)
            # (contra el cielo no hay normal que comparar: manda la profundidad)
            k = r.m("MULTIPLY", k, r.m("LESS_THAN", zn, 1000))
            ne = k if ne is None else r.m("MAXIMUM", ne, k)
            va = r.m("MINIMUM", va, r.m("ADD", corrida(donde, off), r.m("GREATER_THAN", zn, 1000), clamp=True))
        ink = r.m("MAXIMUM", r.smooth(de, 0.035, 0.09), r.smooth(ne, 0.22, 0.5))
        ink = r.m("MULTIPLY", ink, r.m("SUBTRACT", 1, r.smooth(z, 1100 / U, 2200 / U)))
        ink = r.m("MULTIPLY", r.m("MULTIPLY", ink, va), i["Tinta"])
        img = i["Image"]
        # Aberración cromática: el rojo y el azul, corridos hacia los bordes.
        ab = r.v("SCALE", r.v("MULTIPLY", norm, (2, 2, 0)), scale=r.m("MULTIPLY", i["Aberracion"], px))
        c = r.sep(r.srgb(img))
        rojo = r.sep(r.srgb(corrida(img, ab)))[0]
        azul = r.sep(r.srgb(corrida(img, r.v("SCALE", ab, scale=-1))))[2]
        col = r.xyz(rojo, c[1], azul)
        col = r.mix(ink, col, i["Color de la tinta"])
        bruma = r.add("ShaderNodeCombineXYZ", "Bruma")
        for ch in range(3):
            driver(bruma.inputs[ch], "default_value", segun([hexc(k["niebla"])[ch] for _, k in MOMENTOS]), m=self.M)
        cielo = r.m("LESS_THAN", cerca, 0.0006)
        fog = r.m("MULTIPLY", r.m("MULTIPLY", r.smooth(z, i["Niebla desde"], i["Niebla hasta"]), i["Niebla"]), r.m("SUBTRACT", 1, cielo))
        col = r.mix(fog, col, bruma.outputs[0])
        luma = r.v("DOT_PRODUCT", col, (0.299, 0.587, 0.114))
        x = r.add("ShaderNodeMix", data_type="VECTOR", clamp_factor=False)
        r.put(x.inputs[0], i["Saturacion"]), r.put(x.inputs[4], r.xyz(luma, luma, luma)), r.put(x.inputs[5], col)
        col = x.outputs[1]
        ruido = r.add("ShaderNodeTexWhiteNoise", noise_dimensions="2D")
        r.put(ruido.inputs[0], co.outputs["Pixel"])
        g = r.m("MULTIPLY", r.m("SUBTRACT", ruido.outputs[0], 0.5), i["Grano"])
        col = r.v("ADD", col, r.xyz(g, g, g))
        asp = r.m("DIVIDE", size[0], size[1])
        rr = r.m("DIVIDE", r.v("LENGTH", r.v("MULTIPLY", norm, r.xyz(asp, 1, 0))), r.m("MULTIPLY", r.v("LENGTH", r.xyz(asp, 1, 0)), 0.5))
        col = r.v("SCALE", col, scale=r.m("SUBTRACT", 1, r.m("MULTIPLY", r.smooth(rr, 0.35, 1), i["Vineta"])))
        r.put(o["Image"], r.lineal(col))
        return t

    def escena(self, sc):
        """Motor, pases, compositor y cielo de una escena."""
        sc.world = self.world
        sc.render.engine = "BLENDER_EEVEE"
        sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
        sc.view_settings.view_transform = "Standard"
        sc.view_settings.look = "None"
        sc.eevee.taa_render_samples = 64
        sc.eevee.shadow_ray_count = 2
        sc.eevee.shadow_pool_size = "1024"
        cy = getattr(sc, "cycles", None)
        if cy:
            cy.samples = 96
            cy.use_denoising = False
            cy.transparent_max_bounces = 128
            cy.max_bounces = 6
        vl = sc.view_layers[0]
        for nm, ty in (("SESH Normal", "COLOR"), ("SESH Datos", "COLOR")):
            a = vl.aovs.add()
            a.name, a.type = nm, ty
        t = bpy.data.node_groups.new(f"SESH Compositor {sc.name}", "CompositorNodeTree")
        t.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        r = Red(t)
        rl = r.add("CompositorNodeRLayers", scene=sc)
        g = r.grupo(self.tinta, Image=rl.outputs["Image"], Normal=rl.outputs["SESH Normal"], Datos=rl.outputs["SESH Datos"])
        r.put(r.add("NodeGroupOutput").inputs[0], g.outputs[0])
        sc.compositing_node_group = t
        sc.render.use_compositing = True


# ---- Mallas y materiales -------------------------------------------------------------

def cargar_imagenes(d):
    d.imgs = []
    tmp = tempfile.mkdtemp()
    for k, im in enumerate(d.h["images"]):
        p = os.path.join(tmp, f"{k:02d}_{im['name'].replace(' ', '_')}.png")
        with open(p, "wb") as f:
            f.write(d.arr(im["png"]).tobytes())
        img = bpy.data.images.load(p)
        img.name = "SESH " + im["name"]
        img.colorspace_settings.name = "Non-Color"
        img.alpha_mode = "CHANNEL_PACKED"
        img.pack()
        d.imgs.append(img)


def salidas(r, g):
    for motor in ("EEVEE", "CYCLES"):
        r.put(r.add("ShaderNodeOutputMaterial", motor.capitalize(), target=motor).inputs[0], g.outputs[motor.capitalize()])


def material(d, look, k, name=None):
    q = d.h["materials"][k]
    hx = "".join(f"{round(c * 255):02x}" for c in q["color"])
    m = bpy.data.materials.new(name or f"SESH {'cemento ' if q['concrete'] else ''}{'vidrio ' if q['opacity'] < 1 else ''}{'' if q['lit'] else 'luz '}{'' if q['vertex'] and hx == 'ffffff' else '#' + hx}".strip())
    m.use_nodes = True
    m.node_tree.nodes.clear()
    m.diffuse_color = (*[c ** 2.2 for c in q["color"]], 1)
    r = Red(m.node_tree)
    x = r.add("ShaderNodeCombineXYZ", "Color (sRGB 0-1)")
    for s, v in zip(x.inputs, q["color"]):
        s.default_value = v
    col, alpha = x.outputs[0], q["opacity"]
    if q["vertex"]:
        a = r.add("ShaderNodeVertexColor", layer_name="Col")
        col = r.v("MULTIPLY", col, a.outputs[0])
    if q["image"] >= 0:
        tx = r.imagen(d.imgs[q["image"]], extension={"repeat": "REPEAT", "mirror": "MIRROR", "clip": "EXTEND"}[d.h["images"][q["image"]]["wrap"]])
        r.put(tx.inputs[0], r.add("ShaderNodeUVMap", uv_map="UV").outputs[0])
        col = r.v("MULTIPLY", col, tx.outputs[0])
        if q["cutout"]:
            alpha = r.m("GREATER_THAN", tx.outputs[1], q["cutout"])
    if q["concrete"]:
        floor = q["concrete"] == "floor"
        col = r.grupo(look.cemento, Color=col, Mugre_alrededor=0.0 if floor else 1.0, Marcas_solo_arriba=0.0 if floor else 1.0).outputs[0]
    # (los vidrios y el alambrado no llevan tinta)
    g = r.grupo(look.toon, Color=col, Alpha=alpha, Con_luz=1.0 if q["lit"] else 0.0, Tinta=0.0 if q["opacity"] < 1 or q["cutout"] else 1.0)
    salidas(r, g)
    if q["opacity"] < 1:
        m.surface_render_method = "BLENDED"
        m.use_transparency_overlap = False
    return m


def material_liso(look):
    """Un color liso, sin marcas ni bruma, para fondos y para objetos nuevos: el color se cambia en "Color"."""
    m = bpy.data.materials.new("SESH color liso")
    m.use_nodes = True
    m.use_fake_user = True
    m.node_tree.nodes.clear()
    r = Red(m.node_tree)
    x = r.add("ShaderNodeCombineXYZ", "Color (sRGB 0-1)")
    for s, v in zip(x.inputs, (0.72, 0.72, 0.7)):
        s.default_value = v
    salidas(r, r.grupo(look.toon, Color=x.outputs[0], En_el_park=0.0))
    return m


def material_pintura(d, look, tool, img):
    m = bpy.data.materials.new(f"SESH graffiti {'fibrón' if tool == 'marker' else 'aerosol'}")
    m.use_nodes = True
    m.node_tree.nodes.clear()
    r = Red(m.node_tree)
    a = r.add("ShaderNodeVertexColor", layer_name="Col")
    tx = r.imagen(img)
    r.put(tx.inputs[0], r.add("ShaderNodeUVMap", uv_map="UV").outputs[0])
    col = r.grupo(look.cemento, Color=a.outputs[0], Grano=0.0).outputs[0]
    alpha = r.m("MULTIPLY", a.outputs[1], r.sep(tx.outputs[0])[1])
    # (una capa sobre otra, en el orden en que se pintaron)
    m.surface_render_method = "BLENDED"
    g = r.grupo(look.toon, Color=col, Alpha=alpha)
    salidas(r, g)
    return m


def malla(name, piezas, enderezar=False):
    """piezas: [(pos, normales, indices, uv | None, color | None, ranura)] en una sola malla."""
    P = np.concatenate([p[0] for p in piezas])
    N = np.concatenate([p[1] for p in piezas])
    off, idx, slot = 0, [], []
    for p in piezas:
        idx.append(p[2].astype(np.int64) + off)
        slot.append(np.full(len(p[2]) // 3, p[5], np.int32))
        off += len(p[0])
    I = np.concatenate(idx).astype(np.int32)
    M = np.concatenate(slot)
    # (triángulos sin superficie: afuera)
    t = I.reshape(-1, 3)
    ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    t, M = t[ok], M[ok]
    if enderezar:
        # (la cinta de un trazo se dobla en las curvas cerradas: todas las caras, mirando hacia afuera)
        cara = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
        al_reves = (cara * N[t].sum(1)).sum(1) < 0
        t[al_reves] = t[al_reves][:, ::-1]
    I = t.ravel()
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P))
    me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    me.loops.add(len(I))
    me.loops.foreach_set("vertex_index", I)
    me.polygons.add(len(M))
    me.polygons.foreach_set("loop_start", np.arange(0, len(I), 3, dtype=np.int32))
    me.polygons.foreach_set("material_index", M)
    if any(p[3] is not None for p in piezas):
        uv = np.concatenate([p[3] if p[3] is not None else np.zeros((len(p[0]), 2), np.float32) for p in piezas])
        me.uv_layers.new(name="UV").uv.foreach_set("vector", uv[I].astype(np.float32).ravel())
    if any(p[4] is not None for p in piezas):
        c = np.concatenate([p[4] if p[4] is not None else np.ones((len(p[0]), 4), np.float32) for p in piezas])
        me.color_attributes.new("Col", "FLOAT_COLOR", "POINT").data.foreach_set("color", c.astype(np.float32).ravel())
    me.update()
    me.polygons.foreach_set("use_smooth", np.ones(len(M), bool))
    me.normals_split_custom_set_from_vertices(N.astype(np.float32))
    return me


def leer(d, m, slot=0):
    f = lambda k, w: d.arr(m[k]).reshape(-1, w) if k in m else None
    return [f("p", 3), f("n", 3), d.arr(m["i"]), f("uv", 2), f("c", 4), slot]


def coleccion(name, parent):
    c = bpy.data.collections.new(name)
    parent.children.link(c)
    return c


# ---- El park --------------------------------------------------------------------------

def armar_park(d, look, mats, root):
    cols, juntos = {}, {}
    for o in d.h["park"]:
        # Las piezas chicas repetidas (postes, vigas, tirantes) van en una malla por material.
        small = o["mesh"]["i"]["n"] <= 36
        key = (o["group"], o["material"], o["cast"], o["shadowOnly"]) if small else (o["group"], id(o))
        juntos.setdefault(key, []).append(o)
    npcs = coleccion("Personajes del park", root)
    for os_ in juntos.values():
        o = os_[0]
        g = o["group"]
        if g not in cols:
            cols[g] = coleccion(g, npcs if g.startswith("NPC") else root)
        piezas = [leer(d, x["mesh"]) for x in os_]
        me = malla(f"{g}", piezas)
        me.materials.append(mats[o["material"]])
        ob = bpy.data.objects.new(g, me)
        cols[g].objects.link(ob)
        ob.visible_shadow = o["cast"]
        if o["shadowOnly"]:
            ob.name = "Sombra del deck (solo la ve el sol)"
            for a in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter"):
                setattr(ob, a, False)
    if "Luces de noche" in cols:
        c = cols["Luces de noche"]
        for ob in c.objects:
            for p in ("hide_render", "hide_viewport"):
                driver(ob, p, "m!=2", m=look.M)
    c = coleccion("Graffitis", root)
    for tool, nm in (("marker", "Graffitis fibrón"), ("spray", "Graffitis aerosol")):
        p = d.h["paint"].get(tool)
        if not p:
            continue
        me = malla(nm, [leer(d, p["mesh"])], enderezar=True)
        me.materials.append(material_pintura(d, look, tool, d.imgs[p["image"]]))
        ob = bpy.data.objects.new(nm, me)
        # (las capas van a milímetros una de otra: que no se hagan sombra ni se tapen los rebotes)
        ob.visible_shadow = ob.visible_diffuse = ob.visible_glossy = False
        c.objects.link(ob)
    return cols


# ---- Los personajes -----------------------------------------------------------------------

def euler_juego(q):
    """El giro en el orden del editor de posturas del juego (XYZ de three = ZYX de Blender)."""
    return q.to_euler("ZYX")


class Personajes:
    def __init__(self, d, look, mats):
        self.d, self.look, self.mats = d, look, mats
        self.post = d.h["postures"]
        self.items = {c: [i for i in d.h["items"] if i["category"] == c] for c in CATEGORIAS}
        self.num = {i["id"]: k + 1 for c in self.items.values() for k, i in enumerate(c)}
        self.accion = self._accion()
        self.cache = {}
        self.vistos = {}

    def huesos(self, r):
        """(nombre, padre, posición en el espacio del armature)"""
        j = {k: Vector(v) for k, v in r["rest"].items()}
        out = [("tabla", None, Vector()), ("personaje", None, Vector()), ("cuerpo", "personaje", j["body"])]
        for p in ("torso", "head", "tail", "frontArm", "backArm", "frontLeg", "backLeg"):
            out.append((NOMBRES[p], "cuerpo", j["body"] + j[p]))
        padre = "cola"
        for k, v in enumerate(r["tail"]):
            out.append((f"cola_{k + 1}", padre, j["body"] + j["tail"] + Vector(v)))
            padre = f"cola_{k + 1}"
        return out

    def _accion(self):
        """Una sola acción con una postura por cuadro: la lista "Postura" elige el cuadro."""
        act = bpy.data.actions.new("SESH Posturas")
        act.use_fake_user = True
        slot = act.slots.new("OBJECT", "SESH")
        st = act.layers.new("Posturas").strips.new(type="KEYFRAME")
        bag = st.channelbag(slot, ensure=True)
        n = len(self.post)
        frames = np.arange(1, n + 1, dtype=np.float32)

        def canal(bone, path, vals):
            for a in range(3):
                f = bag.fcurves.new(f'pose.bones["{bone}"].{path}', index=a)
                f.keyframe_points.add(n)
                f.keyframe_points.foreach_set("co", np.stack([frames, np.array([v[a] for v in vals], np.float32)], 1).ravel())
                for k in f.keyframe_points:
                    k.interpolation = "LINEAR"
                f.update()

        for bone, key in (("personaje", "rider"), ("tabla", "board")):
            canal(bone, "location", [p[key]["p"] for p in self.post])
            rot = []
            for p in self.post:
                x, y, z, w = p[key]["q"]
                rot.append(euler_juego(Quaternion((w, x, y, z))))
            canal(bone, "rotation_euler", rot)
        for j in ("body", "torso", "head", "tail", "frontArm", "backArm", "frontLeg", "backLeg"):
            for path, k in (("location", "p"), ("rotation_euler", "r"), ("scale", "s")):
                canal(NOMBRES[j], path, [p["joints"][j][k] for p in self.post])
        for k, p in enumerate(self.post):
            act.pose_markers.new(p["name"]).frame = k + 1
        self.slot = slot
        return act

    def armature(self, r):
        arm = bpy.data.armatures.new(f"SESH {r['name']}")
        arm.display_type = "STICK"
        ob = bpy.data.objects.new(f"SESH {r['name']}", arm)
        sc = bpy.context.scene
        sc.collection.objects.link(ob)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.mode_set(mode="EDIT")
        for nm, padre, p in self.huesos(r):
            b = arm.edit_bones.new(nm)
            b.head = C @ p
            b.tail = b.head + Vector((0, 0, 0.03 if nm.startswith("cola_") else 0.08))
            b.align_roll(Vector((0, -1, 0)))
            if padre:
                b.parent = arm.edit_bones[padre]
        bpy.ops.object.mode_set(mode="OBJECT")
        sc.collection.objects.unlink(ob)
        bpy.data.objects.remove(ob)
        return arm

    def mallas(self, r):
        """Las mallas de un personaje, una vez: (nombre, malla, ranuras de huesos por vértice, condición para verse)."""
        if r["id"] in self.cache:
            return self.cache[r["id"]]
        d = self.d
        at = {nm: p for nm, _, p in self.huesos(r)}
        Cn = np.array(C)

        def junta(name, partes, cuando):
            piezas, slots, gr, off = [], [], {}, 0
            for p in partes:
                x = leer(d, p["mesh"])
                hueso = NOMBRES[p["joint"]]
                x[0] = (x[0] + np.array(at[hueso])) @ Cn.T
                x[1] = x[1] @ Cn.T
                mt = self.mats[p["material"]]
                if mt not in slots:
                    slots.append(mt)
                x[5] = slots.index(mt)
                n = len(x[0])
                if "skin" in p:
                    idx, wt = d.arr(p["skin"]["index"]).reshape(-1, 4), d.arr(p["skin"]["weight"]).reshape(-1, 4)
                    for c in range(4):
                        for v in np.nonzero(wt[:, c] > 1e-4)[0]:
                            gr.setdefault(f"cola_{idx[v, c] + 1}", []).append((int(v) + off, float(wt[v, c])))
                else:
                    gr.setdefault(hueso, []).append((off, n))
                piezas.append(x)
                off += n
            me = malla(name, piezas)
            for mt in slots:
                me.materials.append(mt)
            return (name, me, gr, cuando)

        out = []
        if r["headUnderHat"]:
            out.append(junta("Cuerpo", r["body"], None))
            out.append(junta("Cabeza", r["head"], "g==0"))
            out.append(junta("Cabeza (bajo gorra)", r["headUnderHat"], "g!=0"))
        else:
            out.append(junta("Cuerpo", r["body"] + r["head"], None))
        names = {i["id"]: i for i in d.h["items"]}
        o_de = lambda var, ids: "(" + " or ".join(f"{var}=={self.num[i]}" for i in ids) + ")" if ids else f"{var}==0"
        for c in r["clothes"]:
            it = names[c["item"]]
            var = {"gorra": "g", "remera": "t", "pantalon": "p", "zapas": "z"}[it["category"]]
            cond, nm = f"{var}=={self.num[it['id']]}", it["name"]
            if c["part"] == "waist":
                cond += " and " + o_de("t", c["tops"])
                nm += " · cintura"
            if c["part"] == "legs":
                cond += " and " + o_de("z", c["shoes"])
                nm += " · piernas"
            out.append(junta(nm, c["parts"], cond))
        self.cache[r["id"]] = (self.armature(r), out)
        return self.cache[r["id"]]

    def tabla(self):
        if "tabla" not in self.vistos:
            piezas, slots = [], []
            for p in self.d.h["board"]:
                x = leer(self.d, p["mesh"])
                x[0], x[1] = x[0] @ np.array(C).T, x[1] @ np.array(C).T
                mt = self.mats[p["material"]]
                if mt not in slots:
                    slots.append(mt)
                x[5] = slots.index(mt)
                piezas.append(x)
            me = malla("Tabla", piezas)
            for mt in slots:
                me.materials.append(mt)
            self.vistos["tabla"] = me
        return self.vistos["tabla"]

    def poner(self, r, col, name, postura="stand", ropa=(), loc=(0, 0, 0), giro=0.0, incl=None):
        arm, mallas = self.mallas(r)
        c = coleccion(name, col)
        ob = bpy.data.objects.new(name, arm)
        c.objects.link(ob)
        ob.location = loc
        ob.rotation_euler = (0, 0, giro)
        ob.show_in_front = False
        ids = [p["id"] for p in self.post]
        ob["Postura"] = ids.index(postura) + 1
        ob.id_properties_ui("Postura").update(items=[(p["id"], p["name"], "", k + 1) for k, p in enumerate(self.post)], default=1, description="Las posturas del juego. Encima podés mover cada hueso en modo Pose")
        for cat, nm in CATEGORIAS.items():
            puesto = next((self.num[i["id"]] for i in self.items[cat] if i["id"] in ropa), 0)
            ob[nm] = puesto
            ob.id_properties_ui(nm).update(items=[("NADA", "Nada", "", 0)] + [(i["id"], i["name"], "", k + 1) for k, i in enumerate(self.items[cat])], default=0)
        n = len(self.post)
        # (la pose recién existe cuando Blender actualiza la escena)
        for sc in bpy.data.scenes:
            if not ob.pose:
                sc.view_layers[0].update()
        for b in ob.pose.bones:
            b.rotation_mode = "ZYX"
            if b.name.startswith("cola_"):
                continue
            k = b.constraints.new("ACTION")
            k.name = "Postura"
            k.action = self.accion
            k.action_slot = self.slot
            k.frame_start, k.frame_end = 1, n
            k.use_eval_time = True
            k.mix_mode = "BEFORE_FULL"
            driver(k, "eval_time", f"(p-1)/{n - 1}", p=(ob, '["Postura"]'))
        vs = {"g": (ob, '["Gorra"]'), "t": (ob, '["Remera"]'), "p": (ob, '["Pantalon"]'), "z": (ob, '["Zapatillas"]')}
        ropero = coleccion(f"{name} · ropa", c)
        for nm, me, gr, cuando in mallas:
            o = bpy.data.objects.new(f"{name} · {nm}", me)
            (ropero if cuando else c).objects.link(o)
            o.parent = ob
            for g, v in gr.items():
                vg = o.vertex_groups.new(name=g)
                if not self.vistos.get((me.name, g)):
                    # (los pesos viven en la malla, que se comparte)
                    self.vistos[(me.name, g)] = True
                    for a, b in v:
                        if isinstance(b, float):
                            vg.add([a], b, "ADD")
                        else:
                            vg.add(range(a, a + b), 1.0, "REPLACE")
            md = o.modifiers.new("Esqueleto", "ARMATURE")
            md.object = ob
            if cuando:
                usa = {k: v for k, v in vs.items() if f"{k}==" in cuando or f"{k}!=" in cuando}
                for p in ("hide_render", "hide_viewport"):
                    driver(o, p, f"not ({cuando})", **usa)
            o.hide_select = False
        t = bpy.data.objects.new(f"{name} · Tabla", self.tabla())
        c.objects.link(t)
        t.parent = ob
        t.vertex_groups.new(name="tabla")
        if not self.vistos.get("pesos tabla"):
            self.vistos["pesos tabla"] = True
            t.vertex_groups[0].add(range(len(t.data.vertices)), 1.0, "REPLACE")
        t.modifiers.new("Esqueleto", "ARMATURE").object = ob
        return ob


def camara(sc, name, ojo, mira, lente=35):
    c = bpy.data.cameras.new(name)
    c.lens = lente
    c.clip_start, c.clip_end = 0.05, 400
    o = bpy.data.objects.new(name, c)
    o.location = ojo
    o.rotation_euler = (Vector(mira) - Vector(ojo)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(o)
    return o


# ---- Todo junto ------------------------------------------------------------------------------

ROPA = {
    "gato_negro": ("fit:gorra-naranja", "fit:buzo-gris", "fit:baggy-jean", "fit:zapas-gordas"),
    "gato_gris": ("fit:gorro-lana", "fit:manga-larga", "fit:cargo", "fit:zapas-rojas"),
    "gato_blanco": ("fit:auris-negros", "fit:inflable-naranja", "fit:jogging", "fit:zapas-cuadros"),
    "gato_bru": ("fit:piluso", "fit:remera-blanca", "fit:bermuda", "fit:zapas-negras"),
    "gato_persia": ("fit:gorra-dorada", "fit:inflable-negra", "fit:franjas-negro", "fit:zapas-doradas"),
    "gato_brunito": ("fit:gorra-negra", "fit:remera-blanca", "fit:baggy-jean", "fit:zapas-rojas"),
    "gato_garfield": ("fit:auris-blancos", "fit:musculosa", "fit:franjas-rojo", "fit:zapas-gordas"),
    "gato_vaca": ("fit:gorro-navidad", "fit:manga-larga", "fit:jogging", "fit:zapas-negras"),
    "cucaracha": (),
}


def armar(path, salida):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    d = Datos(path)
    cargar_imagenes(d)
    look = Look(d)
    mats = [material(d, look, k) for k in range(len(d.h["materials"]))]
    park = bpy.context.scene
    park.name = "Park"
    todos = Personajes(d, look, mats)
    riders = {r["id"]: r for r in d.h["riders"]}

    ctl = coleccion("SESH Control y sol", park.collection)
    for o in (look.ctl, look.sol_base, look.sol):
        ctl.objects.link(o)
    raiz = coleccion("Villa Luro", park.collection)
    # Con la luz real y de noche, los faroles son luces de verdad (en el modo del juego van en el shader).
    faroles = coleccion("Faroles (luz real, noche)", ctl)
    for k, (x, y) in enumerate(FAROLES):
        l = bpy.data.lights.new(f"Farol {k + 1}", "POINT")
        l.color = [c ** 2.2 for c in hexc(0xFFDCA8)]
        l.shadow_soft_size = 0.25
        driver(l, "energy", "900*r if m==2 else 0", m=look.M, r=(look.ctl, '["Luz real"]'))
        o = bpy.data.objects.new(l.name, l)
        o.location = ((x + 15) / U, -(y + 15) / U, 98 / U)
        faroles.objects.link(o)
    armar_park(d, look, mats, raiz)
    look.escena(park)

    pj = bpy.data.scenes.new("Personajes")
    pj.collection.children.link(ctl)
    look.escena(pj)
    fila = coleccion("Personajes", pj.collection)
    # Un piso liso, del mismo cemento.
    liso = bpy.data.meshes.new("Piso liso")
    liso.from_pydata([(-40, -40, 0), (60, -40, 0), (60, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    liso.materials.append(material_liso(look))
    pj.collection.objects.link(bpy.data.objects.new("Piso liso", liso))
    for k, r in enumerate(d.h["riders"]):
        todos.poner(r, fila, r["name"], ropa=ROPA.get(r["id"], ()), loc=(k * 0.75, -3, 0), giro=math.radians(-55))
    pj.camera = camara(pj, "Camara fila", (3, -10.5, 0.9), (3, -3, 0.3), 40)

    demo(d, look, todos, riders, park)
    bpy.context.window.scene = park if bpy.context.window else park
    bpy.context.view_layer.update()
    if salida:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(salida), compress=True)
        print("Listo:", salida)
    return d, look, todos


def demo(d, look, todos, riders, park):
    """Unos personajes ya puestos en el park, para arrancar: parado, andando, en grind y con un grab."""
    c = coleccion("Escena de ejemplo", park.collection)
    pisos = [o for o in bpy.data.collections["Piso y bowls"].objects]
    park.view_layers[0].update()

    def suelo(x, y):
        """El punto más alto del piso en (x, y) y hacia dónde mira."""
        best = None
        for o in pisos:
            ok, at, n, _ = o.ray_cast((x, y, 4), (0, 0, -1))
            if ok and (best is None or at.z > best[0].z):
                best = (at, n)
        return best or (Vector((x, y, 0)), Vector((0, 0, 1)))

    def poner(id_, name, postura, x, y, giro, z=None):
        ob = todos.poner(riders[id_], c, name, postura, ROPA.get(id_, ()), (x, y, z or 0), 0)
        q = Quaternion((0, 0, 1), math.radians(giro))
        if z is None:
            at, n = suelo(x, y)
            ob.location = at
            q = Vector((0, 0, 1)).rotation_difference(n) @ q
        ob.rotation_euler = q.to_euler("XYZ")
        return ob

    def en_linea(id_, name, postura, linea, k):
        """Montado en una línea de grind del juego, a una fracción k del largo."""
        l = next(l for l in d.h["lines"] if l["id"] == linea)
        a, b = Vector(l["a"]), Vector(l["b"])
        p = a.lerp(b, k)
        return poner(id_, name, postura, p.x, p.y, math.degrees(math.atan2(b.y - a.y, b.x - a.x)), p.z)

    en_linea("gato_bru", "Grind en la baranda", "grind_50-50", "barra-cuadrada", 0.5)
    en_linea("gato_negro", "Crooked en el cajon", "grind_Crooked", "step-low-s", 0.55)
    poner("gato_persia", "Parado", "stand", 47.0, -28.7, -75)
    poner("gato_garfield", "Empujando", "pushKick", 46.2, -30.9, -25)
    poner("gato_gris", "Agachado", "crouch", 46.6, -32.5, -8)
    aire = poner("gato_blanco", "Grab", "grab_Melon", 48.9, -31.2, -40, 0.75)
    aire.rotation_euler.rotate_axis("Y", math.radians(-18))
    park.camera = camara(park, "Camara promo", (51.0, -32.7, 0.55), (43.5, -30.1, 1.0), 27)
    camara(park, "Camara general", (62, -36, 7), (36, -14, 0.5), 28)
    camara(park, "Camara bowl", (22, -6, 5), (12, -16, -0.5), 28)


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if not a:
        raise SystemExit(__doc__)
    armar(a[0], a[1] if len(a) > 1 else os.path.splitext(a[0])[0] + ".blend")
