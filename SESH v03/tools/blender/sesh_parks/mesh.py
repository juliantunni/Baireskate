"""Shapes modelled by hand ("Malla libre"): their triangles as the game's floor, and their marked edges as what you grind.

Any mesh object whose `sesh.kind` is MESH. What counts is how it looks with its modifiers on: the top of it,
seen from above, is the floor, and below 0 it digs into the ground. What has air under it (a Solid, see
export.py's Layout) is ridden on top and passed below. Edges marked as seams are ground: as a coping where they cap a transition, as a ledge if not.
What's on them (a pipe, a steel angle or nothing) is each edge's own, kept in an attribute of the mesh: FINISH.
"""

import math
import zlib

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from . import constants as C

KIND = "MESH"
# Steeper than this is a wall (free-mesh.ts MESH_CLIFF).
CLIFF = 6.0
# Two marked edges meeting at less than this turn are one run: a grind goes on round it.
BEND = math.radians(50)
# What a marked edge has on it, as kept in the mesh. 0, never picked (marked before there was a choice, or as a plain seam): a pipe on transitions.
FINISH = "sesh_borde"
FINISHES = ("none", "coping", "metal")


def finish_of(name):
    """As kept in the mesh."""
    return FINISHES.index(name) + 1


class Shape:
    """One object's mesh as it is now, in world metres."""

    def __init__(self, obj, deps):
        ev = obj.evaluated_get(deps)
        me = ev.to_mesh()
        self.obj = obj
        try:
            me.calc_loop_triangles()
            n, t = len(me.vertices), len(me.loop_triangles)
            co = np.empty(n * 3, dtype=np.float32)
            me.vertices.foreach_get("co", co)
            m = np.array(obj.matrix_world, dtype=np.float64)
            self.verts = co.reshape(-1, 3).astype(np.float64) @ m[:3, :3].T + m[:3, 3]
            tris = np.empty(t * 3, dtype=np.int32)
            me.loop_triangles.foreach_get("vertices", tris)
            self.tris = tris.reshape(-1, 3)
            if np.linalg.det(m[:3, :3]) < 0:
                self.tris = self.tris[:, ::-1]
            slots = np.empty(t, dtype=np.int32)
            me.loop_triangles.foreach_get("material_index", slots)
            self.slots = slots
            self.seams = [tuple(e.vertices) for e in me.edges if e.use_seam]
            kept = me.attributes.get(FINISH)
            kept = kept.data if kept and kept.domain == "EDGE" and kept.data_type == "INT" else None
            self.finish = {tuple(e.vertices): kept[e.index].value for e in me.edges if e.use_seam} if kept else {}
        finally:
            ev.to_mesh_clear()
        self.tree = BVHTree.FromPolygons(self.verts.tolist(), self.tris.tolist()) if t else None

    @classmethod
    def made(cls, obj, verts, tris, slots, seams, finish=None):
        """The same from arrays."""
        s = cls.__new__(cls)
        s.obj, s.verts, s.tris, s.slots, s.seams, s.finish = obj, verts, tris, slots, seams, finish or {}
        s.tree = BVHTree.FromPolygons(verts.tolist(), tris.tolist()) if len(tris) else None
        return s

    def part(self, solids):
        """Only these solids of it, one after the other, and the marked edges on them."""
        tris = np.concatenate([p.tris for p in solids])
        used = set(tris.ravel().tolist())
        s = Shape.made(self.obj, self.verts, tris, np.concatenate([self.slots[p.index] for p in solids]), [e for e in self.seams if e[0] in used and e[1] in used], self.finish)
        s.starts = (np.cumsum([0] + [len(p.tris) for p in solids[:-1]]) * 3).tolist()
        return s

    def signature(self):
        return zlib.crc32(np.round(self.verts, 4).tobytes()), zlib.crc32(self.tris.tobytes()), zlib.crc32(self.slots.tobytes()), hash((tuple(self.seams), tuple(self.finish.values())))

    def steepness(self):
        """Per triangle: how steep, and its area in plan."""
        a, b, c = (self.verts[self.tris[:, i]] for i in range(3))
        n = np.cross(b - a, c - a)
        flat = np.abs(n[:, 2])
        return np.hypot(n[:, 0], n[:, 1]) / np.maximum(flat, 1e-9), flat / 2


def shapes_of(scene):
    deps = bpy.context.evaluated_depsgraph_get()
    return [Shape(o, deps) for o in sorted(scene.objects, key=lambda o: o.name) if o.sesh.kind == KIND and o.type == "MESH"]


class Solid:
    """One joined-up piece of a shape: its triangles turned outwards, if it's closed."""

    def __init__(self, verts, tris, index, closed):
        self.verts, self.tris, self.index, self.closed = verts, tris, index, closed
        mine = verts[tris.ravel()]
        self.lo, self.hi = mine.min(axis=0), mine.max(axis=0)
        used, again = np.unique(tris.ravel(), return_inverse=True)
        self.tree = BVHTree.FromPolygons(verts[used].tolist(), again.reshape(-1, 3).tolist())
        a, b, c = (verts[tris[:, i]] for i in range(3))
        self.mid = (a + b + c) / 3
        # (twice its area in plan, up or down)
        self.nz = np.cross(b - a, c - a)[:, 2]
        self.corners = (a, b, c)

    def over(self, o):
        """They share some of the plan."""
        return bool((self.lo[:2] < o.hi[:2]).all() and (o.lo[:2] < self.hi[:2]).all())

    def under_points(self):
        """Points over its underside, and how much of it (m2) each stands for. One that isn't closed: its corners."""
        if not self.closed:
            pts = self.verts[np.unique(self.tris.ravel())]
            return pts[:: max(1, len(pts) // 200)], None
        down = np.nonzero(self.nz < -1e-6)[0]
        down = down[:: max(1, len(down) // 400)]
        pts, areas = [], []
        for i in down:
            a, b, c = (k[i] for k in self.corners)
            n = int(min(12, max(1, math.ceil(max(np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c)) / 0.35))))
            # (the middle of each of the n x n triangles it splits into)
            for u in range(n):
                for v in range(n - u):
                    pts.append(a + (b - a) * (u + 1 / 3) / n + (c - a) * (v + 1 / 3) / n)
                    areas.append(-self.nz[i] / 2 / (n * (n + 1) / 2))
        return np.array(pts).reshape(-1, 3), np.array(areas)

    def support(self, x, y, z):
        """How high it holds something up at (x, y, z): z itself when that's inside it, -inf when it's nowhere under."""
        if self.closed:
            hit, normal, i, _ = self.tree.ray_cast(Vector((x, y, z + 0.02)), DOWN)
            if hit is None:
                return -math.inf
            return z if self.nz[i] < 0 else min(z, hit.z)
        hit = self.tree.ray_cast(Vector((x, y, SKY)), DOWN)[0]
        return -math.inf if hit is None else min(z, hit.z)


_split = {}


def solids(shape):
    """A shape's joined-up pieces. Kept: it's the same until the shape changes."""
    key = (shape.obj.name, shape.signature()[:2])
    if key not in _split:
        if len(_split) > 400:
            _split.clear()
        _split[key] = [Solid(shape.verts, *p) for p in _pieces(shape)]
    return _split[key]


def _pieces(shape):
    def joined(ids):
        edges = {}
        for t, (a, b, c) in enumerate(ids):
            for p, q in ((a, b), (b, c), (c, a)):
                edges.setdefault((p, q) if p < q else (q, p), []).append((t, p < q))
        return edges

    ids = shape.tris.tolist()
    edges = joined(ids)
    if any(len(e) == 1 for e in edges.values()):
        # (loose corners in the same place are one: an Edge Split, an import)
        place = np.unique(np.round(shape.verts, 4), axis=0, return_inverse=True)[1].ravel()
        welded = place[shape.tris].tolist()
        by_place = joined(welded)
        if sum(len(e) == 1 for e in by_place.values()) < sum(len(e) == 1 for e in edges.values()):
            ids, edges = welded, by_place
    left = set(range(len(ids)))
    while left:
        first = left.pop()
        turned, todo, closed = {first: False}, [first], True
        while todo:
            t = todo.pop()
            a, b, c = ids[t]
            for p, q in ((a, b), (b, c), (c, a)):
                mine = p < q
                shared = edges[(p, q) if mine else (q, p)]
                if len(shared) % 2:
                    closed = False
                for o, way in shared:
                    if o not in turned:
                        # (neighbours that agree go along their shared edge opposite ways)
                        turned[o] = turned[t] ^ (way == mine)
                        left.discard(o)
                        todo.append(o)
        index = np.array(sorted(turned))
        tris = shape.tris[index].copy()
        flip = np.array([turned[i] for i in index])
        tris[flip] = tris[flip][:, ::-1]
        a, b, c = (shape.verts[tris[:, i]] - shape.verts[tris[0, 0]] for i in range(3))
        volume = float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum())
        if closed and volume < 0 or not closed and float(np.cross(b - a, c - a)[:, 2].sum()) < 0:
            tris = tris[:, ::-1]
        yield tris, index, closed and abs(volume) > 1e-6


SKY = 1000.0
DOWN = Vector((0, 0, -1))


def top(shapes, x, y):
    """The highest of them over a point (metres), or None."""
    best = None
    for s in shapes:
        hit = s.tree.ray_cast(Vector((x, y, SKY)), DOWN)[0] if s.tree else None
        if hit is not None and (best is None or hit.z > best):
            best = hit.z
    return best


def tops(shapes, x, y):
    """The same for arrays: -inf where there's none."""
    out = np.full(np.shape(x), -np.inf)
    fx, fy, flat = np.ravel(x), np.ravel(y), out.ravel()
    for s in shapes:
        if not s.tree:
            continue
        lo, hi = s.verts.min(axis=0), s.verts.max(axis=0)
        for i in np.nonzero((fx >= lo[0]) & (fx <= hi[0]) & (fy >= lo[1]) & (fy <= hi[1]))[0]:
            hit = s.tree.ray_cast(Vector((fx[i], fy[i], SKY)), DOWN)[0]
            if hit is not None and hit.z > flat[i]:
                flat[i] = hit.z
    return flat.reshape(np.shape(x))


# --- Marked edges ------------------------------------------------------------------


def _falls(shapes, mid, side, ground=0.0):
    """Going down that side from the edge: (how far down, how far out, how much of it in the first half, slope at the top)."""
    step = 0.05
    zs = [mid.z]
    for i in range(1, 121):
        p = mid + side * (step * i)
        z = top(shapes, p.x, p.y)
        z = ground if z is None else z
        if z is None:
            break
        if z > zs[-1] - 1e-3:
            break
        zs.append(z)
    run = (len(zs) - 1) * step
    fall = zs[0] - zs[-1]
    if run <= 0 or fall <= 0:
        return 0.0, 0.0, 0.0, 0.0
    half = zs[0] - zs[(len(zs) - 1) // 2]
    return fall, run, half / fall, (zs[0] - zs[1]) / step


def _is_transition(shapes, mid, side, ground=0.0):
    """A wall that eases out down to its foot, like a quarter's (a straight bank or a sheer drop isn't)."""
    fall, run, half, steep = _falls(shapes, mid, side, ground)
    return fall >= 0.25 and run >= 0.35 * fall and half > 0.58 and steep > 0.55


def runs(shape, shapes, ground=0.0):
    """The marked edges, chained: [{"kind", "pts", "closed", "out", "finish"}], in metres. `ground`: what's round it (None: air)."""
    spot = lambda i: tuple(np.round(shape.verts[i], 3))
    kinds = {"coping": [], "ledge": []}
    done = set()
    for i, j in shape.seams:
        a, b = Vector(spot(i)), Vector(spot(j))
        flat = (b - a).to_2d()
        key = frozenset((tuple(a), tuple(b)))
        if flat.length < 0.01 or key in done:
            continue
        done.add(key)
        kept = shape.finish.get((i, j), 0)
        finish = FINISHES[kept - 1] if 1 <= kept <= len(FINISHES) else None
        mid = (a + b) / 2
        across = Vector((-flat.y, flat.x, 0)).normalized()
        walls = [s for s in (across, -across) if _is_transition(shapes, mid, s, ground)]
        for s in walls:
            kinds["coping"].append((a, b, -s, finish or "coping"))
        if not walls:
            kinds["ledge"].append((a, b, None, finish or "none"))
    return [r for kind, edges in kinds.items() for r in _chain(kind, edges)]


def _chain(kind, edges):
    at = {}
    for n, (a, b, _, _) in enumerate(edges):
        for p in (a, b):
            at.setdefault(tuple(p), []).append(n)
    left = set(range(len(edges)))

    def onward(p, d, out):
        """The one marked edge that carries on from p, going the way d."""
        best = None
        for n in at[tuple(p)]:
            if n not in left:
                continue
            a, b, o, _ = edges[n]
            q = b if (a - p).length < 1e-6 else a
            turn = d.angle((q - p).to_2d(), math.pi)
            if turn < BEND and (out is None or out.dot(o) > 0.5) and (best is None or turn < best[0]):
                best = (turn, n, q)
        return best

    made = []
    while left:
        n = min(left)
        left.discard(n)
        a, b, out, finish = edges[n]
        pts, outs, on = [a, b], [out], [finish]
        for end in (False, True):
            while True:
                p, prev = (pts[-1], pts[-2]) if end else (pts[0], pts[1])
                go = onward(p, (p - prev).to_2d(), outs[-1] if end else outs[0])
                if not go:
                    break
                left.discard(go[1])
                if end:
                    pts.append(go[2])
                    outs.append(edges[go[1]][2])
                    on.append(edges[go[1]][3])
                else:
                    pts.insert(0, go[2])
                    outs.insert(0, edges[go[1]][2])
                    on.insert(0, edges[go[1]][3])
        closed = len(pts) > 3 and (pts[0] - pts[-1]).length < 1e-6
        made.append({"kind": kind, "pts": pts, "closed": closed, "out": outs if kind == "coping" else None, "finish": on})
    return made


def finish_layer(bm):
    return bm.edges.layers.int.get(FINISH) or bm.edges.layers.int.new(FINISH)


def set_finish(obj, name, chosen=False):
    """Puts that on the marked edges; `chosen` (editing it): on the picked ones, marking them. None unmarks. How many."""
    bm = bmesh.from_edit_mesh(obj.data) if chosen else bmesh.new()
    if not chosen:
        bm.from_mesh(obj.data)
    layer, count = finish_layer(bm), 0
    for e in bm.edges:
        if e.select if chosen else e.seam:
            e.seam, e[layer] = name is not None, finish_of(name) if name else 0
            count += 1
    if chosen:
        bmesh.update_edit_mesh(obj.data, loop_triangles=False, destructive=False)
    else:
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    return count


def mark_edges(obj):
    """Marks what a skater would grind: level-ish edges where the top turns into a wall or ends. How many. Those marked already keep what they have on."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = finish_layer(bm)
    turn = obj.matrix_world.to_3x3()
    normal = turn.inverted().transposed()
    count = 0
    for e in bm.edges:
        a, b = (obj.matrix_world @ v.co for v in e.verts)
        if (b - a).to_2d().length < 0.01 or abs(a.z - b.z) > 0.7 * (b - a).to_2d().length:
            continue
        tops_, walls = [], []
        for f in e.link_faces:
            n = (normal @ f.normal).normalized()
            mid = obj.matrix_world @ f.calc_center_median()
            if n.z > 0.87:
                tops_.append(mid)
            elif n.z < 0.87 and mid.z < (a.z + b.z) / 2 - 1e-4:
                walls.append(mid)
        rim = len(e.link_faces) == 1 and walls
        if (tops_ and walls) or rim:
            if not e.seam:
                e.seam, e[layer] = True, finish_of("none")
            count += 1
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return count


# --- What it's made of -------------------------------------------------------------


def _hex(linear):
    def channel(v):
        v = min(1.0, max(0.0, v))
        v = 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
        return round(v * 255)

    return channel(linear[0]) << 16 | channel(linear[1]) << 8 | channel(linear[2])


def _bsdf(m):
    tree = m.node_tree if m else None
    return next((n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if tree else None


def textured(obj):
    """A picture on it: then it goes in the .glb, as it is."""
    for s in obj.material_slots:
        tree = s.material.node_tree if s.material else None
        if tree and any(n.type == "TEX_IMAGE" and n.image for n in tree.nodes):
            return True
    return False


def colors(obj):
    """Each slot's colour; None is the park's own concrete."""
    out = []
    for s in obj.material_slots:
        m = s.material
        if m is None or m.name.split(".")[0] == "SESH hormigon":
            out.append(None)
            continue
        bsdf = _bsdf(m)
        out.append(_hex(bsdf.inputs["Base Color"].default_value if bsdf else m.diffuse_color))
    return out or [None]


# --- From the other pieces ---------------------------------------------------------


def grid(w, l, h, cell=0.25):
    """A block with its top cut in squares, ready to push and pull."""
    bm = bmesh.new()
    nx, ny = max(1, round(w / cell)), max(1, round(l / cell))
    rows = [[bm.verts.new((-w / 2 + w * i / nx, -l / 2 + l * j / ny, h)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    edge = rows[0] + [r[-1] for r in rows[1:]] + rows[-1][-2::-1] + [r[0] for r in rows[-2:0:-1]]
    foot = [bm.verts.new((v.co.x, v.co.y, 0)) for v in edge]
    n = len(edge)
    for i in range(n):
        bm.faces.new((edge[i], foot[i], foot[(i + 1) % n], edge[(i + 1) % n]))
    return bm


def rings(outline, heights, closed_top=True):
    """Outlines one inside the other (each: points and a height), joined up, the last one filled in."""
    bm = bmesh.new()
    loops = [[bm.verts.new((x, y, z)) for x, y in pts] for pts, z in zip(outline, heights)]
    n = len(loops[0])
    for a, b in zip(loops, loops[1:]):
        for i in range(n):
            f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            f.smooth = True
    if closed_top:
        bm.faces.new(loops[-1])
    for e in bm.edges:
        e.seam = False
    return bm, loops
