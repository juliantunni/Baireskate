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
from . import look, mesh, pieces, shapes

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
        # Hand-made shapes: all of them; what stands on the ground or digs into it; and what has air under it.
        self.shapes = mesh.shapes_of(scene)
        self.meshes = self.shapes
        self.air = {}
        self.filled = set()
        self.boxes = {}
        self._pools = self._fillets = None
        self._lift()

    # --- Up in the air ---

    def _form(self, o):
        """A modular block as the shape it has, in the world."""
        bm = pieces.form(o.sesh)
        bm.verts.index_update()
        tris = np.array([[l.vert.index for l in t] for t in bm.calc_loop_triangles()], dtype=np.int32).reshape(-1, 3)
        m = np.array(o.matrix_world, dtype=np.float64)
        verts = np.array([v.co[:] for v in bm.verts]) @ m[:3, :3].T + m[:3, 3]
        seams = [(e.verts[0].index, e.verts[1].index) for e in bm.edges if e.seam]
        bm.free()
        return mesh.Shape.made(o, verts, tris, np.zeros(len(tris), dtype=np.int32), seams)

    def _box(self, o, quad, z0, z1, edges=False):
        """An upright box from its corners in plan."""
        verts = np.array([(x, y, z) for z in (z0, z1) for x, y in quad], dtype=np.float64)
        b = pieces.Builder()
        b.box(0, 0, 0, 1, 1, 1)
        tris = np.array([t for f in b.faces for t in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))], dtype=np.int32)
        return mesh.Shape.made(o, verts, tris, np.zeros(len(tris), dtype=np.int32), [(4, 5), (5, 6), (6, 7), (7, 4)] if edges else [])

    def _lift(self):
        """Sorts out what has air under it, going by what you see: not the floor, nor anything standing on it."""
        units = []  # (object, its shape, the solids that go together, holds others up)
        for s in self.shapes:
            units += [(s.obj, s, [p], True) for p in mesh.solids(s)] if len(s.tris) else []
        for o in self.objs:
            if o.type != "MESH" or not len(o.data.vertices):
                continue
            k = o.sesh.kind
            if k in pieces.SOLID_KINDS:
                s = self._form(o)
            elif k in ("RAIL", "FENCE"):
                half = (2.5 / U if k == "FENCE" else max(0.05, pieces.bar_size(o.sesh)[1] / 2), o.sesh.length / 2)
                x, y, z, a = self.place(o)
                c, n = math.cos(a), math.sin(a)
                quad = [(x + px * c - py * n, y + px * n + py * c) for px, py in pieces.rectangle(2 * half[0], 2 * half[1])]
                s = self._box(o, quad, z, z + max(o.sesh.height, 0.01))
            else:
                continue
            units.append((o, s, mesh.solids(s), k in pieces.SOLID_KINDS))
        for o in self.decor():
            box = self.decor_corners(o) if o.sesh.solid else None
            if box:
                s = self._box(o, *box, edges=o.sesh.grind_top)
                units.append((o, s, mesh.solids(s), True))
        up = set()
        for i, (o, _, _, _) in enumerate(units):
            if o.sesh.kind in pieces.SOLID_KINDS and self.leans(o):
                up.add(i)
        todo = [i for i in range(len(units)) if i not in up]
        while todo:
            standing = [p for i, u in enumerate(units) if i not in up and u[3] for p in u[2]]
            lifted = [i for i in todo if any(self._floats(p, [q for q in standing if q is not p and q.over(p) and not any(q is m for m in units[i][2])]) for p in units[i][2])]
            lifted = [i for i in lifted if not self._digs(units[i])]
            up.update(lifted)
            # (only what stood on those can change)
            gone = [p for i in lifted for p in units[i][2]]
            todo = [i for i in todo if i not in up and any(p.over(g) for p in units[i][2] for g in gone)]
        self._solids = [p for u in units if u[3] for p in u[2]]
        self.meshes = []
        for s in self.shapes:
            mine = [(i, u[2][0]) for i, u in enumerate(units) if u[1] is s]
            high, low = [p for i, p in mine if i in up], [p for i, p in mine if i not in up]
            if high:
                self.air[s.obj] = s.part(high)
            if low or not high:
                self.meshes.append(s.part(low) if high else s)
        for i in up:
            o, s, parts, _ = units[i]
            if o.sesh.kind != mesh.KIND:
                self.air[o] = s.part(parts)
        self._fillets = None

    def taken(self, x, y, g):
        """No room for a skater standing there (g: the ground)."""
        return any(p.support(x, y, g + 1) > g + 0.05 for p in self._solids if p.closed or p.lo[2] < g + 1)

    def leans(self, obj):
        e = obj.matrix_world.decompose()[1].to_euler("XYZ")
        return abs(e.x) > 0.01 or abs(e.y) > 0.01

    def _floor_under(self, pts, others):
        """The ground under points (metres), bowls and what others dig included."""
        if self._pools is None:
            self._pools = self.pools()
        x, y = pts[:, 0], pts[:, 1]
        h = shapes.terrain(self._pools, [], x * U + self.w / 2, self.h / 2 - y * U) / U
        for q in others:
            if q.lo[2] < -0.01:
                for i in range(len(pts)):
                    hit = q.tree.ray_cast(Vector((x[i], y[i], mesh.SKY)), mesh.DOWN)[0]
                    if hit is not None and hit.z < 0 and h[i] <= 0:
                        h[i] = min(h[i], hit.z)
        return h

    def _floats(self, p, others):
        pts, areas = p.under_points()
        if not len(pts):
            return False
        gap = pts[:, 2] - self._floor_under(pts, others)
        for i in np.nonzero(gap > C.AIR_GAP_M)[0]:
            for q in others:
                gap[i] = min(gap[i], pts[i, 2] - q.support(*pts[i]))
                if gap[i] <= C.AIR_GAP_M:
                    break
        high = gap > C.AIR_GAP_M
        # (one that isn't closed below is filled down to the ground, unless all of it is up in the air)
        return bool(high.all()) if areas is None else float(areas[high].sum()) > 0.03

    def _digs(self, unit):
        """A hand-made shape that's also a hole in the ground: that one stays the floor."""
        o, _, (p, *_), _ = unit
        if o.sesh.kind != mesh.KIND or p.lo[2] > -0.05:
            return False
        tops = p.mid[p.nz > 1e-6]
        tops = tops[tops[:, 2] < -0.05]
        digs = bool(len(tops)) and bool((tops[:, 2] < self._floor_under(tops, []) - 0.1).any())
        if digs:
            self.filled.add(o)
        return digs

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
            if pieces.is_round(p):
                extra["round"] = True
        if k == "BOWL":
            r = min(p.width, p.length) / 2
            half = max(p.width, p.length) / 2 - r
            ends = [(-half, 0), (half, 0)] if p.width > p.length else [(0, -half), (0, half)]
            (ax, ay), (bx, by) = self.local(obj, ends)
            return shapes.circle_lobe(ax, ay, bx, by, r * U, p.depth * U, pieces.run_of(p) * U, **extra)
        if k == "BOWL_FREE":
            pts = [self.at(q[0], q[1]) for q in curve_points(obj)]
            return shapes.poly_lobe(pts, p.depth * U, pieces.run_of(p) * U, **extra) if len(pts) >= 3 else None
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
            if p.kind in ("WALL", "COLUMN") and p.fillet > 0 and o not in self.air:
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
            if o in self.air and k != "FENCE":
                continue
            z = self.place(o)[2]
            half = (-p.width / 2, -p.length / 2, p.width / 2, p.length / 2)
            if k in pieces.RAMP_KINDS:
                d = (pieces.run_of(p) + p.deck) / 2
                arc = pieces.is_round(p)
                # (its low edge, then its high one, going round)
                q = self.local(o, [(-p.width / 2, -d), (p.width / 2, -d), (p.width / 2, d), (-p.width / 2, d)])
                xs, ys = [c[0] for c in q], [c[1] for c in q]
                a = self.place(o)[3]
                look = "wood" if p.wood else "concrete"
                out.append({
                    "kind": "ramp", "id": name, "x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys),
                    "h": (z + p.height) * U, "base": z * U, "dir": "nwse"[round(a / QUARTER_TURN) % 4], "curve": "quarter" if k == "QUARTER" else "kicker",
                    "deck": p.deck * U, "top": look, "side": look,
                    **({"round": True} if arc else {}), **({"finish": p.lip} if k == "QUARTER" and p.lip != "coping" else {}), **({} if self.square(o) and not arc else {"up": {"x": -math.sin(a), "y": -math.cos(a)}, "quad": [{"x": c[0], "y": c[1]} for c in q]}),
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
                out.append(self.block(o, name, (-t, -p.length / 2, t, p.length / 2), z, z + p.height, "fence", "fence", quad=True, **({"floor": z * U, "air": True} if o in self.air else {})))
        for i, o in enumerate(o for o in self.decor() if o.sesh.solid):
            self.boxes[o] = f"decorado-{i + 1}-{slug(o.name)}"
            box = self.decor_box(o, self.boxes[o]) if o not in self.air else None
            if box:
                out.append(box)
        return out

    def rails(self):
        out = []
        for o in self.objs:
            p = o.sesh
            if p.kind not in ("RAIL", "HUBBA") or p.kind == "HUBBA" and o in self.air:
                continue
            z = self.place(o)[2]
            (ax, ay), (bx, by) = self.local(o, [(0, -p.length / 2), (0, p.length / 2)])
            r = {"id": self.ids[o], "ax": ax, "ay": ay, "bx": bx, "by": by, "h": (z + p.height) * U, "hb": (z + p.height_end) * U, "material": "steel"}
            if p.kind == "HUBBA":
                r.update(material="concrete", width=p.width * U)
            else:
                high, wide = pieces.bar_size(p)
                r["bar"] = {"shape": p.bar, "w": wide * U, "h": high * U}
                r["posts"] = pieces.posts_of(p)
                if o in self.air:
                    r["foot"] = z * U
            out.append(r)
        return out

    def free_meshes(self):
        out = []
        both = [(s, False) for s in self.meshes] + [(s, True) for o, s in self.air.items() if o.sesh.kind != "RAIL"]
        standing = {s.obj for s in self.meshes}
        for s, high in both:
            if not len(s.tris):
                continue
            o, k = s.obj, s.obj.sesh.kind
            # (only the corners in use, each place once)
            places, index = np.unique(np.round(np.stack([s.verts[:, 0] * U + self.w / 2, self.h / 2 - s.verts[:, 1] * U, s.verts[:, 2] * U], axis=1), 2), axis=0, return_inverse=True)
            m = {"id": self.boxes.get(o) or self.ids[o] + ("-aire" if high and o in standing else ""), "verts": places.ravel().tolist(), "tris": index.ravel()[s.tris].ravel().tolist(), "lines": []}
            if high:
                m["air"] = s.starts
            if k == "FENCE":
                m["fence"] = True
            if k == "HUBBA" or k == "LEDGE" and o.sesh.metal:
                m["metal"] = True
            colors = mesh.colors(o) if k == mesh.KIND else [C.WOOD if k in pieces.RAMP_KINDS and o.sesh.wood else None]
            if any(c is not None for c in colors):
                m.update(colors=colors, paint=np.clip(s.slots, 0, len(colors) - 1).tolist())
            if k in ("NONE", "FENCE") or k == mesh.KIND and mesh.textured(o):
                m["textured"] = True
            if k == "QUARTER":
                # (its coping, whatever the size of it)
                a, b = (Vector(s.verts[i]) for i in s.seams[0])
                lines = [{"kind": "coping", "pts": [a, b], "closed": False, "out": [o.matrix_world.to_3x3().col[1].to_2d().normalized()]}]
            else:
                lines = mesh.runs(s, [s], None) if high else mesh.runs(s, self.meshes)
            for r in lines:
                line = {"kind": r["kind"], "pts": [[*self.at(p.x, p.y), p.z * U] for p in r["pts"]]}
                if r["closed"]:
                    line["closed"] = True
                # (the other pieces' follow from what they are: a quarter's pipe, `metal`)
                if k == mesh.KIND:
                    line["finish"] = r["finish"]
                elif k == "QUARTER" and o.sesh.lip != "coping":
                    line["finish"] = [o.sesh.lip]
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
        return self.decor() + [s.obj for s in self.shapes if len(s.tris) and mesh.textured(s.obj)]

    def decor_corners(self, obj):
        """The box round a solid thing, turned with it if it stands straight, square to the map if not: (plan, from, to)."""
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
        flat = [(c.x, c.y) for c in quad]
        turn = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(flat, flat[1:] + flat[:1]))
        return flat if turn > 0 else flat[::-1], z0, z1

    def decor_box(self, obj, name):
        """The same, invisible, as the game has it."""
        box = self.decor_corners(obj)
        if not box:
            return None
        quad, z0, z1 = box
        q = [self.at(*c) for c in quad]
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
        made = self.free_meshes()
        if made:
            out["meshes"] = made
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
    # (one that isn't a number is left empty: the game says which, and check() before it)
    if not math.isfinite(v):
        return None
    r = round(float(v), 3)
    # (headings are radians: a thousandth is a lot there, but 0.06 degrees is nothing to a skater)
    return int(r) if r == int(r) else r


# --- Checks ------------------------------------------------------------------------


def steepness(p):
    """The steepest a sloped piece gets, and the shortest run that would still ride, or None."""
    k = p.kind
    if pieces.is_round(p):
        return None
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
    s = next(s for s in lay.shapes if s.obj == o)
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
    if o in lay.filled:
        say("WARN", "Cava un pozo y además tiene partes en el aire, todo en la misma pieza: el juego rellena lo de abajo. Separala en dos (Tab, L, P) y se pasa por debajo.", o)


def broken(lay):
    """Measurements that came out empty, which the game won't open (park-file.ts badNumber): whose they are."""
    def empty(v):
        if isinstance(v, dict):
            return any(empty([c for c in x if c is not None] if k == "colors" and x else x) for k, x in v.items())
        return any(empty(x) for x in v) if isinstance(v, list) else v is None

    data = lay.to_dict()
    names = {v: o for o, v in (*lay.ids.items(), *lay.boxes.items())}
    for part in ("obstacles", "rails", "areas", "meshes"):
        for x in data.get(part, []):
            if empty(x):
                yield names.get(x["id"]) or names.get(x["id"].removesuffix("-aire"))


def nowhere(scene):
    """What has a place or a point that isn't a number: nothing can be worked out from it."""
    for o in pieces.pieces(scene):
        co = np.zeros(0)
        if o.type == "MESH":
            co = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
            o.data.vertices.foreach_get("co", co)
        if not np.isfinite(co).all() or not np.isfinite(np.array(o.matrix_world)).all():
            yield o


BROKEN = "Tiene una medida rota (un punto sin posición) y el juego no abre el park. Borrala y volvé a hacerla."


def check(scene):
    """Everything that would go wrong in the game: a list of (level, text, object name or "")."""
    lost = [("ERROR", BROKEN, o.name) for o in nowhere(scene)]
    if lost:
        return lost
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

    for o in lay.objs:
        p = o.sesh
        k = p.kind
        x, y, z, a = lay.place(o)
        _, rot, scale = o.matrix_world.decompose()
        e = rot.to_euler("XYZ")
        if k not in ("BOWL_FREE", mesh.KIND):
            if (abs(e.x) > 0.01 or abs(e.y) > 0.01) and k not in pieces.SOLID_KINDS:
                say("ERROR", "Está inclinada: esta pieza solo gira sobre el eje vertical. La pendiente va en sus medidas.", o)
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
                hy = (pieces.run_of(p) + p.deck) / 2
            elif k == "STAIRS":
                hy = (p.steps * p.tread + p.deck) / 2
            elif k in ("BUMP", "VOLCANO"):
                hy = hx
            elif k in ("RAIL", "FENCE"):
                hx = max(0.05, pieces.bar_size(p)[1] / 2) if k == "RAIL" else 0.05
            elif k == "START":
                hx = hy = 0.1
            corners = lay.local(o, pieces.rectangle(2 * hx, 2 * hy))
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
        if pieces.is_round(p) and p.radius < pieces.radius_min(p) - 1e-4:
            say("WARN", f"Con ese radio arriba queda vertical, que todavía no se puede: va con {pieces.radius_min(p):.2f} m, el mínimo para su altura.", o)
        if k in pieces.SUNK_KINDS:
            l = lay.lobe(o)
            deep = float(shapes._field(l)[5].max()) if "poly" in l else l["r"]
            if deep < l["transition"] * 0.97:
                say("WARN", f"Es angosto para esa transición: no llega a los {p.depth:.2f} m. " + ("Achicá el radio o agrandalo." if pieces.is_round(p) else f"Achicá la transición a {deep / U:.2f} m o agrandalo."), o)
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
            say("WARN", "Es parte del piso: el juego ignora su altura (Z). Dejala en 0, o convertila en malla libre para ponerla en altura.", o)

    for o in lay.objs:
        p, k = o.sesh, o.sesh.kind
        if k in pieces.FLOOR_KINDS or k == mesh.KIND:
            continue
        x, y, z, _ = lay.place(o)
        g = ground(*lay.at(x, y))
        if k == "START":
            if lay.taken(x, y, g):
                say("ERROR", "El inicio cae adentro de otra pieza.", o)
            elif g < -0.1:
                say("WARN", "El inicio está adentro de un bowl.", o)
            elif z > 0.3:
                say("WARN", "Se arranca siempre en el piso: el juego ignora la altura del inicio.", o)
            continue
        if z + max(p.height, p.height_end if k in ("RAIL", "HUBBA") else 0) < g - 0.01 and not lay.leans(o):
            say("WARN", "Quedó toda debajo del piso: no se ve ni se patina.", o)

    for o in broken(lay):
        say("ERROR", BROKEN, o)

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
        look.repaint(path)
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
