"""From Blender to the game: the pieces as the game's own map (metres to units, y turned round), the checks, and the files.

What comes out:
  <id>.park.json  the map itself: what you ride, grind and bump into. lib/skate/maps/park-file.ts reads it.
  <id>.glb        the decoration (only looks), if there's any: metres, y up, the origin in the middle of the park.
"""

import json
import math
import os
import re
import unicodedata

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import interpolate_bezier

from . import constants as C
from . import mesh, pieces, shapes

U = C.UNITS
QUARTER_TURN = math.pi / 2


def slug(text):
    flat = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", flat).strip("-") or "park"


def curve_points(obj):
    """A closed curve's outline in world metres (Bezier or poly), without its last point repeated."""
    out = []
    for s in obj.data.splines[:1]:
        if s.type == "BEZIER":
            bp = s.bezier_points
            for i in range(len(bp)):
                a, b = bp[i], bp[(i + 1) % len(bp)]
                straight = a.handle_right_type == "VECTOR" and b.handle_left_type == "VECTOR"
                out += interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, 2 if straight else 13)[:-1]
        else:
            out += [p.co.to_3d() for p in s.points]
    return [tuple(obj.matrix_world @ Vector(p)) for p in out]


def self_crossing(pts):
    n = len(pts)

    def side(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        for j in range(i + 2, n - (i == 0)):
            c, d = pts[j], pts[(j + 1) % n]
            if side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0:
                return True
    return False


class Layout:
    """The scene's park, in the game's terms."""

    def __init__(self, scene):
        self.scene = scene
        park = scene.sesh_park
        self.w, self.h = park.width * U, park.length * U
        self.objs = sorted(pieces.pieces(scene), key=lambda o: o.name)
        self.ids = {}
        used = set()
        for o in self.objs:
            base = {"COLUMN": "column-"}.get(o.sesh.kind, "") + slug(o.name)
            # ("stair-" and "outline-" mean something else in the game)
            base = re.sub(r"^(stair|outline)-", r"pieza-\1-", base)
            name, n = base, 2
            while name in used:
                name, n = f"{base}-{n}", n + 1
            used.add(name)
            self.ids[o] = name
        self.meshes = mesh.shapes_of(scene)

    # --- Places ---

    def at(self, x, y):
        return x * U + self.w / 2, self.h / 2 - y * U

    def place(self, obj):
        """(x, y, z in metres, yaw) in the world."""
        loc, rot, _ = obj.matrix_world.decompose()
        return loc.x, loc.y, loc.z, rot.to_euler("XYZ").z

    def local(self, obj, pts):
        """Local (x, y) metres to game units, turned with the object."""
        x, y, _, a = self.place(obj)
        c, s = math.cos(a), math.sin(a)
        return [self.at(x + px * c - py * s, y + px * s + py * c) for px, py in pts]

    def square(self, obj):
        a = self.place(obj)[3]
        return abs(a / QUARTER_TURN - round(a / QUARTER_TURN)) < 1e-3

    # --- Floor ---

    def lobe(self, obj):
        p = obj.sesh
        k = p.kind
        x, y, _, _ = self.place(obj)
        cx, cy = self.at(x, y)
        extra = {}
        if k in pieces.SUNK_KINDS:
            if p.level != "none":
                extra["paint"] = C.LEVEL_PAINT[p.level]
            if not p.coping:
                extra["noCoping"] = True
        if k == "BOWL":
            r = min(p.width, p.length) / 2
            half = max(p.width, p.length) / 2 - r
            ends = [(-half, 0), (half, 0)] if p.width > p.length else [(0, -half), (0, half)]
            (ax, ay), (bx, by) = self.local(obj, ends)
            return shapes.circle_lobe(ax, ay, bx, by, r * U, p.depth * U, p.transition * U, **extra)
        if k == "BOWL_FREE":
            pts = [self.at(q[0], q[1]) for q in curve_points(obj)]
            return shapes.poly_lobe(pts, p.depth * U, p.transition * U, **extra) if len(pts) >= 3 else None
        r = p.width / 2
        if k == "BUMP":
            return shapes.circle_lobe(cx, cy, cx, cy, r * U, -p.height * U, r * U, shape="dome")
        if k == "VOLCANO":
            return shapes.circle_lobe(cx, cy, cx, cy, r * U, -p.height * U, p.transition * U, shape="radius", coping=True)
        return shapes.poly_lobe(self.local(obj, pieces.rectangle(p.width, p.length)), -p.height * U, p.transition * U, shape="bank")

    def pools(self):
        """Bowls that touch become one pool (their walls meet in hips and the coping runs round the whole of it); what rises from a bowl's floor goes in with it."""
        sunk, raised = [], []
        for o in self.objs:
            if o.sesh.kind not in pieces.FLOOR_KINDS or (o.sesh.height <= 0 and o.sesh.kind not in pieces.SUNK_KINDS):
                continue
            l = self.lobe(o)
            if l is not None:
                (sunk if o.sesh.kind in pieces.SUNK_KINDS else raised).append((o, l))
        group = list(range(len(sunk)))

        def root(i):
            while group[i] != i:
                i = group[i]
            return i

        for i, (a, la) in enumerate(sunk):
            for j, (b, lb) in enumerate(sunk[:i]):
                if a.sesh.profile == b.sesh.profile and root(i) != root(j) and (self._touch(la, lb) or self._touch(lb, la)):
                    group[root(i)] = root(j)
        pools = {}
        for i, (o, l) in enumerate(sunk):
            pool = pools.setdefault(root(i), {"kind": "pool", "id": self.ids[o], "profile": o.sesh.profile, "coping": False, "lobes": []})
            pool["lobes"].append(l)
            pool["coping"] = pool["coping"] or o.sesh.coping
        out = list(pools.values())
        for o, l in raised:
            x, y = np.array([(l["ax"] + l["bx"]) / 2]), np.array([(l["ay"] + l["by"]) / 2])
            home = next((q for q in pools.values() if any(s["depth"] > 0 and shapes.inset(s, x, y)[0] > 0 for s in q["lobes"])), None)
            if home:
                home["lobes"].append(l)
            else:
                out.append({"kind": "pool", "id": self.ids[o], "profile": "bank", "coping": False, "lobes": [l]})
        return out

    @staticmethod
    def _outline(l):
        if "poly" in l:
            return l["poly"]
        a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
        ring = np.stack([np.cos(a), np.sin(a)], axis=1) * l["r"]
        return np.concatenate([ring + (l["ax"], l["ay"]), ring + (l["bx"], l["by"]), [((l["ax"] + l["bx"]) / 2, (l["ay"] + l["by"]) / 2)]])

    def _touch(self, a, b):
        pts = self._outline(a)
        return bool((shapes.inset(b, pts[:, 0], pts[:, 1]) > 0).any())

    def fillets(self):
        out = []
        for o in self.objs:
            p = o.sesh
            if p.kind in ("WALL", "COLUMN") and p.fillet > 0:
                x, y, _, a = self.place(o)
                out.append((*self.at(x, y), p.width / 2 * U, p.length / 2 * U, -a, p.fillet * U))
        return out

    def ground(self, gx, gy, pools=None, fillets=None):
        """world.ts terrainAt: the floor with its bowls, and what hand-made shapes dig into it (game units)."""
        h = shapes.terrain(self.pools() if pools is None else pools, self.fillets() if fillets is None else fillets, gx, gy)
        if self.meshes:
            made = mesh.tops(self.meshes, (gx - self.w / 2) / U, (self.h / 2 - gy) / U) * U
            h = np.where((made > -np.inf) & (made < 0) & (h <= 0), np.minimum(h, made), h)
        return h

    # --- What stands on it ---

    def block(self, obj, name, rect, z0, z1, top="concrete", side="concrete", quad=False, **extra):
        """A box from a local rectangle (x0, y0, x1, y1)."""
        x0, y0, x1, y1 = rect
        q = self.local(obj, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
        xs, ys = [p[0] for p in q], [p[1] for p in q]
        out = {"kind": "box", "id": name, "x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "h": z1 * U, "top": top, "side": side, "grindable": False}
        if z0 < 0:
            out["floor"] = z0 * U
        if quad or not self.square(obj):
            out["quad"] = [{"x": a, "y": b} for a, b in q]
        out.update(extra)
        return out

    def obstacles(self):
        out = self.pools()
        for o in self.objs:
            p, name = o.sesh, self.ids[o]
            k = p.kind
            z = self.place(o)[2]
            half = (-p.width / 2, -p.length / 2, p.width / 2, p.length / 2)
            if k in pieces.RAMP_KINDS:
                d = (p.run + p.deck) / 2
                # (its low edge, then its high one, going round)
                q = self.local(o, [(-p.width / 2, -d), (p.width / 2, -d), (p.width / 2, d), (-p.width / 2, d)])
                xs, ys = [c[0] for c in q], [c[1] for c in q]
                a = self.place(o)[3]
                look = "wood" if p.wood else "concrete"
                out.append({
                    "kind": "ramp", "id": name, "x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys),
                    "h": (z + p.height) * U, "base": z * U, "dir": "nwse"[round(a / QUARTER_TURN) % 4], "curve": "quarter" if k == "QUARTER" else "kicker",
                    "deck": p.deck * U, "top": look, "side": look,
                    **({} if self.square(o) else {"up": {"x": -math.sin(a), "y": -math.cos(a)}, "quad": [{"x": c[0], "y": c[1]} for c in q]}),
                })
            elif k in ("LEDGE", "PLATFORM"):
                extra = {"metalEdges": True} if p.metal and k == "LEDGE" else {}
                out.append(self.block(o, name, half, z, z + p.height, **{**extra, "grindable": p.grindable}))
            elif k == "STAIRS":
                for i, (y0, y1, top) in enumerate(pieces.stair_steps(p)):
                    out.append(self.block(o, f"{name}-{i + 1}", (half[0], y0, half[2], y1), z, z + top))
            elif k in ("WALL", "COLUMN"):
                extra = {"fillet": p.fillet * U} if p.fillet > 0 else {}
                out.append(self.block(o, name, half, z, z + p.height, side="pillar" if k == "COLUMN" else "concrete", **extra))
            elif k == "FENCE":
                t = 2.5 / U
                out.append(self.block(o, name, (-t, -p.length / 2, t, p.length / 2), z, z + p.height, "fence", "fence", quad=True))
        for i, o in enumerate(o for o in self.decor() if o.sesh.solid):
            box = self.decor_box(o, f"decorado-{i + 1}-{slug(o.name)}")
            if box:
                out.append(box)
        return out

    def rails(self):
        out = []
        for o in self.objs:
            p = o.sesh
            if p.kind not in ("RAIL", "HUBBA"):
                continue
            z = self.place(o)[2]
            (ax, ay), (bx, by) = self.local(o, [(0, -p.length / 2), (0, p.length / 2)])
            r = {"id": self.ids[o], "ax": ax, "ay": ay, "bx": bx, "by": by, "h": (z + p.height) * U, "hb": (z + p.height_end) * U, "material": "steel"}
            if p.kind == "HUBBA":
                r.update(material="concrete", width=p.width * U)
            out.append(r)
        return out

    def free_meshes(self):
        out = []
        for s in self.meshes:
            if not len(s.tris):
                continue
            # (only the corners in use, each place once)
            places, index = np.unique(np.round(np.stack([s.verts[:, 0] * U + self.w / 2, self.h / 2 - s.verts[:, 1] * U, s.verts[:, 2] * U], axis=1), 2), axis=0, return_inverse=True)
            m = {"id": self.ids[s.obj], "verts": places.ravel().tolist(), "tris": index.ravel()[s.tris].ravel().tolist(), "lines": []}
            colors = mesh.colors(s.obj)
            if any(c is not None for c in colors):
                m.update(colors=colors, paint=np.clip(s.slots, 0, len(colors) - 1).tolist())
            if mesh.textured(s.obj):
                m["textured"] = True
            for r in mesh.runs(s, self.meshes):
                line = {"kind": r["kind"], "pts": [[*self.at(p.x, p.y), p.z * U] for p in r["pts"]]}
                if r["closed"]:
                    line["closed"] = True
                if r["out"]:
                    line["out"] = [[v.x, -v.y] for v in r["out"]]
                m["lines"].append(line)
            out.append(m)
        return out

    def areas(self):
        order = ["principiante", "amateur", "avanzado", "pro"]
        names = {"principiante": "Principiante", "amateur": "Amateur", "avanzado": "Avanzado", "pro": "Profesional"}
        out = []
        for o in sorted((o for o in self.objs if o.sesh.kind == "START"), key=lambda o: order.index(o.sesh.start_level)):
            x, y, _, a = self.place(o)
            gx, gy = self.at(x, y)
            out.append({"id": o.sesh.start_level, "name": names[o.sesh.start_level], "x": gx, "y": gy, "heading": math.atan2(-math.cos(a), -math.sin(a))})
        return out

    # --- Decoration ---

    def decor(self):
        c = pieces.collection(self.scene, C.DECOR)
        return sorted((o for o in c.all_objects if o.type in {"MESH", "CURVE", "FONT", "SURFACE"} and o.sesh.kind == "NONE" and not o.hide_render), key=lambda o: o.name)

    def in_file(self):
        """What goes in the .glb: the decoration, and the hand-made shapes with a picture on."""
        return self.decor() + [s.obj for s in self.meshes if len(s.tris) and mesh.textured(s.obj)]

    def decor_box(self, obj, name):
        """The invisible box round a solid thing: turned with it if it stands straight, square to the map if not."""
        m = obj.matrix_world
        corners = [m @ Vector(c) for c in obj.bound_box]
        z0, z1 = min(c.z for c in corners), max(c.z for c in corners)
        up = (m.to_3x3() @ Vector((0, 0, 1))).normalized()
        if up.z > 0.999:
            quad = [corners[i] for i in (0, 4, 7, 3)]
        else:
            xs, ys = [c.x for c in corners], [c.y for c in corners]
            quad = [Vector((x, y, 0)) for x, y in ((min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys)))]
        if (quad[1] - quad[0]).to_2d().length < 0.02 or (quad[3] - quad[0]).to_2d().length < 0.02 or z1 <= 0.01:
            return None
        q = [self.at(c.x, c.y) for c in quad]
        xs, ys = [p[0] for p in q], [p[1] for p in q]
        return {"kind": "box", "id": name, "x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "h": z1 * U, "top": "concrete", "side": "concrete",
                "grindable": obj.sesh.grind_top, "hidden": True, "quad": [{"x": a, "y": b} for a, b in q], **({"floor": z0 * U} if z0 < 0 else {})}

    def decor_tris(self):
        deps = bpy.context.evaluated_depsgraph_get()
        total = 0
        for o in self.decor():
            ev = o.evaluated_get(deps)
            me = ev.to_mesh()
            if me:
                me.calc_loop_triangles()
                total += len(me.loop_triangles)
                ev.to_mesh_clear()
        return total

    # --- The file ---

    def to_dict(self, decor=None):
        park = self.scene.sesh_park
        areas = self.areas()
        out = {
            "format": C.FORMAT, "version": C.VERSION, "id": slug(park.name), "name": park.name.strip(), "units": U,
            "width": self.w, "height": self.h, "outside": C.OUTSIDE_M * U,
            "obstacles": self.obstacles(), "rails": self.rails(), "areas": areas,
        }
        if self.meshes:
            out["meshes"] = self.free_meshes()
        if decor:
            out["decor"] = decor
        return clean(out)


def clean(v):
    """Plain JSON values: numbers to a thousandth, lobes with the outline as drawn (the game smooths it itself)."""
    if isinstance(v, dict):
        if "poly" in v:
            v = {"outline": [[float(a), float(b)] for a, b in v["outline"]], **{k: v[k] for k in v if k not in ("poly", "outline", "ax", "ay", "bx", "by", "r")}}
        return {k: clean(x) for k, x in v.items() if not k.startswith("_")}
    if isinstance(v, (list, tuple)):
        return [clean(x) for x in v]
    if isinstance(v, (bool, str, int)) or v is None:
        return v
    r = round(float(v), 3)
    # (headings are radians: a thousandth is a lot there, but 0.06 degrees is nothing to a skater)
    return int(r) if r == int(r) else r


# --- Checks ------------------------------------------------------------------------


def steepness(p):
    """The steepest a sloped piece gets, and the shortest run that would still ride, or None."""
    k = p.kind
    if k == "QUARTER":
        return 2 * p.height / p.run, 2 * p.height
    if k == "KICKER":
        return p.height / p.run, p.height
    if k in pieces.SUNK_KINDS:
        c = 2.65 if p.profile == "curve" else 1.0
        return c * p.depth / p.transition, c * p.depth
    if k == "BUMP":
        return math.pi / 2 * p.height / (p.width / 2), math.pi / 2 * p.height * 2
    if k == "PYRAMID":
        return 1.25 * p.height / p.transition, 1.25 * p.height
    if k == "VOLCANO":
        T, H = p.transition, p.height
        return (2 * H * T / (T * T - H * H) if T > H else math.inf), None
    return None


def check_mesh(lay, o, say):
    s = next(s for s in lay.meshes if s.obj == o)
    if not len(s.tris):
        return say("ERROR", "La malla no tiene caras.", o)
    if len(s.tris) > C.MESH_TRIS_MAX:
        say("ERROR", f"Tiene {len(s.tris):,} triángulos: el máximo es {C.MESH_TRIS_MAX:,}. Bajá la subdivisión o pasale un Decimate.".replace(",", "."), o)
    elif len(s.tris) > C.MESH_TRIS_WARN:
        say("WARN", f"Tiene {len(s.tris):,} triángulos: para celulares conviene menos de {C.MESH_TRIS_WARN:,}.".replace(",", "."), o)
    lo, hi = s.verts.min(axis=0), s.verts.max(axis=0)
    if max(-lo[0], hi[0]) > lay.w / U / 2 + 0.01 or max(-lo[1], hi[1]) > lay.h / U / 2 + 0.01:
        say("ERROR", "Se sale del terreno.", o)
    if lo[2] < -6:
        say("ERROR", "Baja más de 6 m: es demasiado hondo.", o)
    # Overhangs: an underside well above the floor with nothing but air below.
    a, b, c = (s.verts[s.tris[:, i]] for i in range(3))
    n = np.cross(b - a, c - a)
    size = np.linalg.norm(n, axis=1)
    mid = (a + b + c) / 3
    under = (n[:, 2] < -0.5 * np.maximum(size, 1e-9)) & (mid[:, 2] > max(lo[2], 0) + 0.3) & (size > 0.02)
    if under.any():
        say("WARN", "Tiene partes que quedan en el aire: el juego las rellena hasta el piso, no se puede pasar por debajo.", o)


def check(scene):
    """Everything that would go wrong in the game: a list of (level, text, object name or "")."""
    lay = Layout(scene)
    park = scene.sesh_park
    out = []

    def say(level, text, obj=None):
        out.append((level, text, obj.name if obj else ""))

    if not park.name.strip():
        say("ERROR", "El park no tiene nombre.")
    if max(park.width, park.length) > C.MAX_SIDE_M:
        say("ERROR", f"El terreno pasa los {C.MAX_SIDE_M:.0f} m de lado: es el máximo para jugar online.")
    if park.width * park.length > C.BIG_AREA_M2:
        say("WARN", f"El terreno tiene {park.width * park.length:.0f} m² (Villa Luro ronda los 3500): puede costarle a un celular.")

    starts = [o for o in lay.objs if o.sesh.kind == "START"]
    if not starts:
        say("ERROR", "Falta un punto de Inicio: no hay dónde arrancar.")
    seen = {}
    for o in starts:
        if o.sesh.start_level in seen:
            say("ERROR", f"Dos inicios con el mismo nivel ({o.name} y {seen[o.sesh.start_level]}).", o)
        seen[o.sesh.start_level] = o.name

    pools, fillets = lay.pools(), lay.fillets()

    def ground(x, y):
        return float(lay.ground(np.array([x]), np.array([y]), pools, fillets)[0]) / U

    solid = []
    for o in lay.objs:
        p = o.sesh
        k = p.kind
        x, y, z, a = lay.place(o)
        _, rot, scale = o.matrix_world.decompose()
        e = rot.to_euler("XYZ")
        if k not in ("BOWL_FREE", mesh.KIND):
            if abs(e.x) > 0.01 or abs(e.y) > 0.01:
                say("ERROR", "Está inclinada: las piezas solo giran sobre el eje vertical. La pendiente va en sus medidas.", o)
            if any(abs(v - 1) > 1e-3 for v in scale):
                say("ERROR", "Quedó escalada (¿por un objeto padre?): sacale el padre y cambiá sus medidas.", o)
        if o.library or o.type not in ("MESH", "CURVE"):
            say("ERROR", "No es una pieza válida: borrala y agregala de nuevo.", o)
            continue

        # Inside the ground.
        if k == mesh.KIND:
            check_mesh(lay, o, say)
            continue
        if k == "BOWL_FREE":
            pts = curve_points(o)
            sp = o.data.splines
            if len(sp) != 1 or sp[0].type == "NURBS" or not sp[0].use_cyclic_u or len(pts) < 3:
                say("ERROR", "El bowl de curva tiene que ser una sola curva Bezier cerrada (Alt+C para cerrarla).", o)
                continue
            if self_crossing(pts):
                say("ERROR", "La curva se cruza a sí misma.", o)
            corners = [lay.at(q[0], q[1]) for q in pts]
        else:
            hx, hy = p.width / 2, p.length / 2
            if k in pieces.RAMP_KINDS:
                hy = (p.run + p.deck) / 2
            elif k == "STAIRS":
                hy = (p.steps * p.tread + p.deck) / 2
            elif k in ("BUMP", "VOLCANO"):
                hy = hx
            elif k in ("RAIL", "FENCE"):
                hx = 0.05
            elif k == "START":
                hx = hy = 0.1
            corners = lay.local(o, pieces.rectangle(2 * hx, 2 * hy))
            if k in ("LEDGE", "PLATFORM", "STAIRS", "WALL", "COLUMN", *pieces.RAMP_KINDS):
                solid.append((o, x, y, a, hx, hy, z))
        if any(cx < -0.01 or cy < -0.01 or cx > lay.w + 0.01 or cy > lay.h + 0.01 for cx, cy in corners):
            say("ERROR", "Se sale del terreno.", o)

        # Rideable.
        s = steepness(p)
        if s and p.height + p.depth > 0:
            steep, need = s
            what = "transición" if k in (*pieces.SUNK_KINDS, "PYRAMID", "VOLCANO") else "ancho" if k == "BUMP" else "recorrido"
            fix = f" Dale por lo menos {math.ceil(need / C.CLIFF * 20 + 0.2) / 20:.2f} m de {what}." if need else " Dale más transición que altura."
            if steep > C.CLIFF:
                say("ERROR", "Tan empinada que el juego la toma como un escalón y no se puede subir." + fix, o)
        if k in pieces.SUNK_KINDS:
            l = lay.lobe(o)
            deep = float(shapes._field(l)[5].max()) if "poly" in l else l["r"]
            if deep < l["transition"] * 0.97:
                say("WARN", f"Es angosto para esa transición: no llega a los {p.depth:.2f} m. Achicá la transición a {deep / U:.2f} m o agrandalo.", o)
        if k == "PYRAMID" and min(p.width, p.length) / 2 < p.transition:
            say("WARN", "La transición se come la punta: no llega a su altura.", o)
        if k == "VOLCANO" and p.width / 2 <= p.transition:
            say("ERROR", "La transición tiene que ser menor que la mitad del ancho (si no, no queda borde arriba).", o)
        if k in ("WALL", "COLUMN") and p.fillet >= p.height:
            say("ERROR", "La transición al pie es más alta que la pared.", o)
        if k == "WALL" and p.height < C.WALLRIDE_MIN_M:
            say("WARN", f"Con menos de {C.WALLRIDE_MIN_M:.1f} m no se puede hacer wallride.", o)
        if k == "HUBBA" and min(p.height, p.height_end) <= 0 and max(p.height, p.height_end) <= 0:
            say("ERROR", "No tiene altura.", o)
        if k in ("QUARTER", "KICKER", "LEDGE", "PLATFORM", "STAIRS", "WALL", "COLUMN", "FENCE", "BUMP", "PYRAMID", "VOLCANO") and p.height <= 0.01:
            say("ERROR", "No tiene altura.", o)
        if k in pieces.FLOOR_KINDS and abs(z) > 0.02:
            say("WARN", "Es parte del piso: el juego ignora su altura (Z). Dejala en 0.", o)

    # Standing on something.
    def top_under(x, y, skip):
        best = -math.inf
        for o, cx, cy, a, hx, hy, z in solid:
            if o == skip:
                continue
            dx, dy = x - cx, y - cy
            c, s = math.cos(a), math.sin(a)
            if abs(dx * c + dy * s) < hx and abs(-dx * s + dy * c) < hy:
                best = max(best, z + o.sesh.height)
        return best

    for o in lay.objs:
        k = o.sesh.kind
        if k in pieces.FLOOR_KINDS or k == mesh.KIND:
            continue
        x, y, z, _ = lay.place(o)
        g = ground(*lay.at(x, y))
        under = max(top_under(x, y, o), mesh.top(lay.meshes, x, y) or -math.inf)
        if k == "START":
            if under > 0.05:
                say("ERROR", "El inicio cae adentro de otra pieza.", o)
            elif g < -0.1:
                say("WARN", "El inicio está adentro de un bowl.", o)
            continue
        if z > max(g, under) + 0.1:
            say("WARN", f"Está flotando a {z - max(g, under):.2f} m: el juego la rellena hasta el piso.", o)
        elif z < g - 0.1:
            say("WARN", "Está enterrada en el piso.", o)

    # Decoration.
    decor = lay.decor()
    tris = lay.decor_tris() if decor else 0
    if tris > C.DECOR_TRIS_MAX:
        say("ERROR", f"El decorado tiene {tris:,} triángulos: el máximo es {C.DECOR_TRIS_MAX:,}. Pasale un Decimate.".replace(",", "."))
    elif tris > C.DECOR_TRIS_WARN:
        say("WARN", f"El decorado tiene {tris:,} triángulos: para celulares conviene menos de {C.DECOR_TRIS_WARN:,}.".replace(",", "."))
    images = set()
    for o in decor:
        for slot in o.material_slots:
            tree = slot.material.node_tree if slot.material else None
            images |= {n.image for n in tree.nodes if n.type == "TEX_IMAGE" and n.image} if tree else set()
        if o.sesh.solid:
            zs = [(o.matrix_world @ Vector(c)).z for c in o.bound_box]
            if min(zs) > 0.5:
                say("WARN", "Se choca, pero está en el aire: el juego tapa también lo de abajo. Si querés pasar por debajo, destildá «Se choca».", o)
    for i in images:
        if max(i.size) > C.TEXTURE_MAX:
            say("WARN", f"La textura {i.name} mide {i.size[0]}×{i.size[1]}: con {C.TEXTURE_MAX} px alcanza.")
    out.sort(key=lambda i: i[0] != "ERROR")
    return out


# --- Files -------------------------------------------------------------------------


def write_glb(path, objs):
    # (from a timer there's no window at hand, and the exporter asks for one)
    wm = bpy.context.window_manager
    if bpy.context.window is None and wm and wm.windows:
        with bpy.context.temp_override(window=wm.windows[0]):
            return _write_glb(path, objs)
    return _write_glb(path, objs)


def _write_glb(path, objs):
    """Only these objects, modifiers applied, in one .glb. Leaves the selection and what's hidden as it was."""
    view = bpy.context.view_layer
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    selected, active = [o for o in view.objects if o.select_get()], view.objects.active
    hidden = [(o, o.hide_get(), o.hide_viewport, o.hide_select) for o in objs]
    try:
        for o in view.objects:
            o.select_set(False)
        for o in objs:
            o.hide_viewport = o.hide_select = False
            o.hide_set(False)
            o.select_set(True)
        view.objects.active = objs[0]
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_extras=False,
            export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
        )
    finally:
        for o in objs:
            o.select_set(False)
        for o, eye, viewport, select in hidden:
            o.hide_viewport, o.hide_select = viewport, select
            o.hide_set(eye)
        for o in selected:
            o.select_set(True)
        view.objects.active = active


def save(scene, folder, whole=False):
    """Writes the park's files in `folder`; returns their paths. Not checked here: see check()."""
    os.makedirs(folder, exist_ok=True)
    lay = Layout(scene)
    name = slug(scene.sesh_park.name)
    made = []
    decor = None
    objs = lay.in_file()
    glb = os.path.join(folder, f"{name}.glb")
    if objs:
        write_glb(glb, objs)
        made.append(glb)
        decor = {"file": f"{name}.glb", "tris": lay.decor_tris()}
    path = os.path.join(folder, f"{name}.park.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(lay.to_dict(decor), f, ensure_ascii=False, separators=(",", ":"))
    made.insert(0, path)
    if whole:
        everything = objs + [o for o in lay.objs if o not in objs and o.sesh.kind not in ("START", *pieces.FLOOR_KINDS)]
        if scene.sesh_park.floor:
            everything.append(scene.sesh_park.floor)
        full = os.path.join(folder, f"{name}-completo.glb")
        write_glb(full, everything)
        made.append(full)
    return made
