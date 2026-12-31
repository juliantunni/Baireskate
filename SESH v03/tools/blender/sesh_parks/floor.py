"""The floor with its bowls, drawn in Blender as the game will: refreshed on its own while you edit."""

import bpy
import numpy as np
from bpy.app.handlers import persistent

from . import constants as C
from . import export, pieces, shapes

NAME = "SESH Piso"
WAIT_S = 0.25


def update(scene):
    """Rebuilds the floor's mesh from the park's pieces."""
    park = scene.sesh_park
    game = export.Layout(scene)
    step = float(park.floor_step)
    nx, ny = max(2, round(park.width / step)) + 1, max(2, round(park.length / step)) + 1
    xs, ys = np.linspace(0, game.w, nx), np.linspace(0, game.h, ny)
    gx, gy = np.meshgrid(xs, ys)
    z = shapes.terrain(game.pools(), game.fillets(), gx, gy) / C.UNITS
    co = np.empty((nx * ny, 3), dtype=np.float32)
    co[:, 0] = (gx.ravel() - game.w / 2) / C.UNITS
    co[:, 1] = (game.h / 2 - gy.ravel()) / C.UNITS
    co[:, 2] = z.ravel()
    obj = park.floor
    if obj is None or obj.name not in scene.objects:
        obj = bpy.data.objects.new(NAME, bpy.data.meshes.new(NAME))
        pieces.collection(scene, C.FLOOR).objects.link(obj)
        obj.hide_select = True
        park.floor = obj
    me = obj.data
    if len(me.vertices) != nx * ny or me.get("sesh_nx") != nx:
        i = np.arange(nx * ny).reshape(ny, nx)
        # (y runs down the plan: this way round the faces look up)
        quads = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], axis=-1).reshape(-1, 4)
        me.clear_geometry()
        me.vertices.add(nx * ny)
        me.loops.add(quads.size)
        me.polygons.add(len(quads))
        me.loops.foreach_set("vertex_index", quads.ravel().astype(np.int32))
        me.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
        me.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))
        me["sesh_nx"] = nx
        me.materials.clear()
        me.materials.append(pieces.material("piso"))
    me.vertices.foreach_set("co", co.ravel())
    me.update(calc_edges=True)
    return obj


# --- Live --------------------------------------------------------------------------

_last = {}


def _signature(scene):
    park = scene.sesh_park
    sig = [park.width, park.length, park.floor_step]
    for o in pieces.pieces(scene):
        p = o.sesh
        if p.kind not in pieces.FLOOR_KINDS and p.fillet <= 0:
            continue
        sig += [o.name, p.kind, tuple(round(v, 4) for r in o.matrix_world for v in r), p.width, p.length, p.height, p.depth, p.transition, p.fillet, p.coping, p.profile]
        if o.type == "CURVE":
            sig += [tuple(round(v, 4) for v in pt) for pt in export.curve_points(o)]
    return tuple(sig)


def _transforming():
    wm = bpy.context.window_manager
    for w in wm.windows if wm else ():
        # (window.modal_operators: Blender 4.2 on)
        if any(op.bl_idname.startswith("TRANSFORM_OT") for op in getattr(w, "modal_operators", ())):
            return True
    return False


def tidy(scene):
    """What S and R leave: scale into measurements, ramps square to the map."""
    for o in pieces.pieces(scene):
        if o.mode != "OBJECT":
            continue
        pieces.absorb_scale(o)
        if o.sesh.kind in pieces.SQUARE_KINDS and o.parent is None and o.rotation_mode == "XYZ":
            q = np.pi / 2
            want = round(o.rotation_euler.z / q) * q
            if abs(o.rotation_euler.z - want) > 1e-5:
                o.rotation_euler.z = want


def _tick():
    scene = bpy.context.scene
    if scene is None or not scene.sesh_park.active or not scene.sesh_park.live:
        return None
    if _transforming():
        return WAIT_S
    try:
        tidy(scene)
        bpy.context.view_layer.update()
        sig = _signature(scene)
        if _last.get(scene.name) != sig or scene.sesh_park.floor is None:
            update(scene)
            _last[scene.name] = sig
    except Exception as e:  # (a timer that raises is dropped in silence: say why, and carry on at the next change)
        print("SESH Parks: no se pudo actualizar el piso:", e)
    return None


@persistent
def _on_change(scene, _depsgraph=None):
    park = getattr(scene, "sesh_park", None)
    if park and park.active and park.live and not bpy.app.timers.is_registered(_tick):
        bpy.app.timers.register(_tick, first_interval=WAIT_S)


@persistent
def _on_load(*_):
    _last.clear()


HANDLERS = ((bpy.app.handlers.depsgraph_update_post, _on_change), (bpy.app.handlers.undo_post, _on_change),
            (bpy.app.handlers.redo_post, _on_change), (bpy.app.handlers.load_post, _on_load))


def register():
    for where, fn in HANDLERS:
        where.append(fn)


def unregister():
    if bpy.app.timers.is_registered(_tick):
        bpy.app.timers.unregister(_tick)
    for where, fn in HANDLERS:
        if fn in where:
            where.remove(fn)
