"""The SESH Parks tab in the 3D view's sidebar (N)."""

import os

import bpy
from bpy.props import BoolProperty, CollectionProperty, EnumProperty, FloatProperty, PointerProperty, StringProperty
from bpy_extras.io_utils import ImportHelper

from . import constants as C
from . import export, floor, mesh, pieces, play


class SESH_PG_issue(bpy.types.PropertyGroup):
    level: StringProperty()
    text: StringProperty()
    obj: StringProperty()


def _resized(self, _context):
    floor._on_change(self.id_data)


class SESH_PG_park(bpy.types.PropertyGroup):
    active: BoolProperty(default=False)
    root: PointerProperty(type=bpy.types.Collection)
    floor: PointerProperty(type=bpy.types.Object)
    name: StringProperty(name="Nombre", description="Como se va a ver en el juego", default="Mi park")
    width: FloatProperty(name="Ancho (X)", min=10, max=C.MAX_SIDE_M, default=40, subtype="DISTANCE", unit="LENGTH", update=_resized)
    length: FloatProperty(name="Largo (Y)", min=10, max=C.MAX_SIDE_M, default=30, subtype="DISTANCE", unit="LENGTH", update=_resized)
    live: BoolProperty(name="Piso en vivo", description="Redibuja el piso solo, con cada cambio en los bowls", default=True, update=_resized)
    floor_step: EnumProperty(name="Detalle", description="Tamaño de la grilla del piso en Blender (no cambia nada en el juego)", items=[("0.5", "Bajo", ""), ("0.25", "Medio", ""), ("0.125", "Alto", "")], default="0.25", update=_resized)
    follow: BoolProperty(name="Actualizar solo", description="Cada cambio que hacés acá aparece en el juego abierto, sin tocar nada", default=True)
    folder: StringProperty(name="Carpeta", description="Dónde guardar los archivos. // es la carpeta del .blend", subtype="DIR_PATH", default="//")
    whole: BoolProperty(name="Sumar .glb completo", description="Además, todo el park en un solo modelo, para verlo en otros programas. El juego no lo usa", default=False)
    issues: CollectionProperty(type=SESH_PG_issue)
    checked: BoolProperty(default=False)


def _has_park(context):
    return context.scene.sesh_park.active


def _drop_point(context):
    c = context.scene.cursor.location
    return (c.x, c.y, c.z)


def _select_only(context, objs):
    for o in context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    context.view_layer.objects.active = objs[0]


class SESH_OT_new_park(bpy.types.Operator):
    bl_idname = "sesh.new_park"
    bl_label = "Empezar un park"
    bl_description = "Prepara esta escena: terreno, colecciones y medidas en metros. No borra nada"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        scene = context.scene
        scene.unit_settings.system = "METRIC"
        scene.unit_settings.scale_length = 1
        scene.unit_settings.length_unit = "METERS"
        scene.sesh_park.active = True
        for name in (C.PIECES, C.DECOR, C.REFERENCE, C.FLOOR):
            pieces.collection(scene, name)
        if not any(o.sesh.kind == "START" for o in scene.objects):
            pieces.new_piece(scene, "START", (0, -scene.sesh_park.length / 2 + 3, 0))
        floor.update(scene)
        return {"FINISHED"}


class SESH_OT_add_piece(bpy.types.Operator):
    bl_idname = "sesh.add_piece"
    bl_label = "Agregar pieza"
    bl_description = "La agrega donde está el cursor 3D (Shift + clic derecho lo mueve)"
    bl_options = {"REGISTER", "UNDO"}
    kind: EnumProperty(items=[(k, v[0], "") for k, v in pieces.KINDS.items()])

    @classmethod
    def poll(cls, context):
        return _has_park(context) and context.mode == "OBJECT"

    def execute(self, context):
        extra = {}
        if self.kind == "START":
            used = {o.sesh.start_level for o in context.scene.objects if o.sesh.kind == "START"}
            extra["start_level"] = next((n for n in ("principiante", "amateur", "avanzado", "pro") if n not in used), "pro")
        x, y, z = _drop_point(context)
        flat = self.kind in pieces.FLOOR_KINDS
        _select_only(context, [pieces.new_piece(context.scene, self.kind, (x, y, 0 if flat else z), **extra)])
        return {"FINISHED"}


class SESH_OT_add_combo(bpy.types.Operator):
    bl_idname = "sesh.add_combo"
    bl_label = "Agregar combo"
    bl_description = "Varias piezas ya armadas, sueltas para editarlas"
    bl_options = {"REGISTER", "UNDO"}
    combo: EnumProperty(items=[(k, v[0], "") for k, v in pieces.COMBOS.items()])
    poll = SESH_OT_add_piece.poll

    def execute(self, context):
        _select_only(context, pieces.COMBOS[self.combo][1](context.scene, _drop_point(context)))
        return {"FINISHED"}


class SESH_OT_to_decor(bpy.types.Operator):
    bl_idname = "sesh.to_decor"
    bl_label = "Usar lo seleccionado como decorado"
    bl_description = "Mueve los modelos seleccionados a SESH Decorado: salen en el .glb y se ven en el juego"
    bl_options = {"REGISTER", "UNDO"}

    @classmethod
    def poll(cls, context):
        return _has_park(context) and any(o.sesh.kind == "NONE" for o in context.selected_objects)

    def execute(self, context):
        to = pieces.collection(context.scene, C.DECOR)
        for o in context.selected_objects:
            if o.sesh.kind != "NONE" or o == context.scene.sesh_park.floor:
                continue
            for c in list(o.users_collection):
                c.objects.unlink(o)
            to.objects.link(o)
        return {"FINISHED"}


class SESH_OT_to_mesh(bpy.types.Operator):
    bl_idname = "sesh.to_mesh"
    bl_label = "Convertir en malla libre"
    bl_description = "El juego toma la forma del modelo tal cual: se edita con Tab, se esculpe y acepta modificadores. Una pieza convertida deja de tener medidas"
    bl_options = {"REGISTER", "UNDO"}

    @classmethod
    def poll(cls, context):
        return _has_park(context) and context.mode in ("OBJECT", "EDIT_MESH") and any(o.type == "MESH" and o.sesh.kind != mesh.KIND for o in context.selected_objects)

    def execute(self, context):
        scene = context.scene
        # (from Tab: out to change it, and back in to go on with the free shape)
        editing = context.mode == "EDIT_MESH"
        if editing:
            bpy.ops.object.mode_set(mode="OBJECT")
        home = pieces.collection(scene, C.PIECES)
        done, left = 0, []
        for o in context.selected_objects:
            if o.type != "MESH" or o.sesh.kind == mesh.KIND or o == scene.sesh_park.floor:
                continue
            if o.sesh.kind != "NONE":
                if not pieces.to_free(o, scene):
                    left.append(o.name)
                    continue
            else:
                for c in list(o.users_collection):
                    c.objects.unlink(o)
                home.objects.link(o)
                o.sesh.kind = mesh.KIND
            done += 1
        if editing:
            bpy.ops.object.mode_set(mode="EDIT")
        if left:
            self.report({"WARNING"}, "Estas no se pueden convertir: " + ", ".join(left))
        return {"FINISHED"} if done else {"CANCELLED"}


class SESH_OT_mark(bpy.types.Operator):
    bl_idname = "sesh.mark"
    bl_label = "Marcar bordes para grindear"
    bl_description = "Los bordes marcados (en rojo, en modo edición) se grindean"
    bl_options = {"REGISTER", "UNDO"}
    clear: BoolProperty(name="Desmarcar", default=False)
    finish: EnumProperty(
        name="Qué lleva el borde",
        items=[("auto", "Automático", "Busca los bordes que se grindean y los marca, sin nada arriba"), ("none", "Nada", "Se grindea el borde tal cual, sin nada arriba"), ("coping", "Coping", "Un caño redondo a lo largo del borde"), ("metal", "Metal", "Un ángulo de metal sobre el borde")],
        default="auto",
    )

    @classmethod
    def description(cls, context, properties):
        if properties.clear:
            return "Los bordes dejan de grindearse"
        what = {"none": "sin nada arriba", "coping": "con un caño redondo (coping)", "metal": "con un ángulo de metal"}.get(properties.finish)
        if what is None:
            return cls.bl_description if context.mode == "EDIT_MESH" else "Busca los bordes que se grindean y los marca, sin nada arriba. Los que ya estaban marcados quedan como están"
        return ("Marca los bordes elegidos para grindear, " if context.mode == "EDIT_MESH" else "Deja todos los bordes marcados ") + what

    @classmethod
    def poll(cls, context):
        return _has_park(context) and context.object is not None and context.object.sesh.kind == mesh.KIND

    def execute(self, context):
        o = context.object
        editing = context.mode == "EDIT_MESH"
        if editing or self.clear or self.finish != "auto":
            name = None if self.clear else "none" if self.finish == "auto" else self.finish
            if not mesh.set_finish(o, name, chosen=editing):
                self.report({"WARNING"}, "Elegí primero los bordes" if editing else "No hay bordes marcados")
                return {"CANCELLED"}
            return {"FINISHED"}
        n = mesh.mark_edges(o)
        self.report({"INFO"}, f"{n} borde(s) marcados" if n else "No encontré bordes para grindear")
        return {"FINISHED"}


class SESH_OT_play(bpy.types.Operator):
    bl_idname = "sesh.play"
    bl_label = "Probar en el juego"
    bl_description = "Abre el park en el navegador con los personajes y la física del juego. Corre en esta compu, sin internet, y sigue tus cambios"

    @classmethod
    def poll(cls, context):
        return _has_park(context)

    def execute(self, context):
        if not play.available():
            self.report({"ERROR"}, "A este add-on le falta el juego: instalalo desde sesh_parks.zip")
            return {"CANCELLED"}
        scene = context.scene
        if not any(o.sesh.kind == "START" for o in scene.objects):
            self.report({"ERROR"}, "Falta un punto de Inicio: agregalo desde Entorno")
            return {"CANCELLED"}
        errors = run_check(context)
        floor.update(scene)
        play.start()
        play.dirty_decor()
        play.refresh(scene, now=True)
        floor.follow()
        # (already open: it changes on its own)
        if not play.playing():
            play.open_page()
        if errors:
            self.report({"WARNING"}, f"Hay {errors} error(es) en la lista de Revisar: puede andar raro")
        return {"FINISHED"}


class SESH_OT_plan(bpy.types.Operator, ImportHelper):
    bl_idname = "sesh.plan"
    bl_label = "Cargar plano o foto aérea"
    bl_description = "Pone una imagen acostada en el piso, a escala, para calcar un park real"
    bl_options = {"REGISTER", "UNDO"}
    filter_glob: StringProperty(default="*.png;*.jpg;*.jpeg;*.webp;*.tif", options={"HIDDEN"})
    meters: FloatProperty(name="Ancho real (m)", description="Cuántos metros mide la imagen de lado a lado", default=40, min=1, max=500)

    @classmethod
    def poll(cls, context):
        return _has_park(context)

    def execute(self, context):
        try:
            img = bpy.data.images.load(self.filepath, check_existing=True)
        except RuntimeError:
            self.report({"ERROR"}, "No pude abrir esa imagen")
            return {"CANCELLED"}
        w, h = img.size
        if not w or not h:
            self.report({"ERROR"}, "La imagen está vacía o dañada")
            return {"CANCELLED"}
        o = bpy.data.objects.new("Plano", None)
        o.empty_display_type = "IMAGE"
        o.data = img
        # (its size is its longest side)
        o.empty_display_size = self.meters * max(1, h / w)
        o.empty_image_depth = "FRONT"
        o.use_empty_image_alpha = True
        o.color[3] = 0.45
        pieces.collection(context.scene, C.REFERENCE).objects.link(o)
        return {"FINISHED"}


class SESH_OT_floor(bpy.types.Operator):
    bl_idname = "sesh.floor"
    bl_label = "Redibujar el piso"
    bl_description = "Vuelve a dibujar el piso con los bowls"
    poll = classmethod(lambda cls, context: _has_park(context))

    def execute(self, context):
        floor.tidy(context.scene)
        context.view_layer.update()
        floor.update(context.scene)
        return {"FINISHED"}


def run_check(context):
    scene = context.scene
    floor.tidy(scene)
    context.view_layer.update()
    park = scene.sesh_park
    park.issues.clear()
    for level, text, obj in export.check(scene):
        i = park.issues.add()
        i.level, i.text, i.obj = level, text, obj
    park.checked = True
    return sum(i.level == "ERROR" for i in park.issues)


class SESH_OT_check(bpy.types.Operator):
    bl_idname = "sesh.check"
    bl_label = "Revisar"
    bl_description = "Busca lo que andaría mal en el juego"
    poll = classmethod(lambda cls, context: _has_park(context) and context.mode == "OBJECT")

    def execute(self, context):
        errors = run_check(context)
        self.report({"WARNING"} if errors else {"INFO"}, f"{errors} error(es) para arreglar" if errors else "Listo para exportar")
        return {"FINISHED"}


class SESH_OT_goto(bpy.types.Operator):
    bl_idname = "sesh.goto"
    bl_label = "Ir a la pieza"
    bl_description = "Selecciona la pieza con el problema"
    name: StringProperty()

    def execute(self, context):
        o = context.view_layer.objects.get(self.name)
        if not o:
            return {"CANCELLED"}
        _select_only(context, [o])
        if context.area and context.area.type == "VIEW_3D":
            for region in context.area.regions:
                if region.type == "WINDOW":
                    with context.temp_override(region=region):
                        bpy.ops.view3d.view_selected()
        return {"FINISHED"}


class SESH_OT_export(bpy.types.Operator):
    bl_idname = "sesh.export"
    bl_label = "Exportar para SESH"
    bl_description = "Revisa y guarda el .park.json (y el .glb si hay decorado)"
    poll = SESH_OT_check.poll

    def execute(self, context):
        park = context.scene.sesh_park
        if park.folder.startswith("//") and not bpy.data.filepath:
            self.report({"ERROR"}, "Guardá el .blend primero, o elegí una carpeta")
            return {"CANCELLED"}
        if run_check(context):
            self.report({"ERROR"}, "Hay errores: están en la lista de Revisar")
            return {"CANCELLED"}
        floor.update(context.scene)
        try:
            made = export.save(context.scene, bpy.path.abspath(park.folder), park.whole)
        except OSError as e:
            self.report({"ERROR"}, f"No pude guardar: {e}")
            return {"CANCELLED"}
        self.report({"INFO"}, "Guardado: " + ", ".join(os.path.basename(m) for m in made))
        return {"FINISHED"}


# --- Panels ------------------------------------------------------------------------


class Tab:
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "SESH Parks"


class NeedsPark(Tab):
    @classmethod
    def poll(cls, context):
        return _has_park(context)


class SESH_PT_park(Tab, bpy.types.Panel):
    bl_label = "Park"
    bl_idname = "SESH_PT_park"

    def draw(self, context):
        park = context.scene.sesh_park
        col = self.layout.column(align=True)
        if not park.active:
            col.scale_y = 1.5
            col.operator("sesh.new_park", icon="ADD")
            return
        col.prop(park, "name")
        col.prop(park, "width")
        col.prop(park, "length")
        row = self.layout.row(align=True)
        row.prop(park, "live", toggle=True, icon="MOD_OCEAN")
        row.prop(park, "floor_step", text="")
        row.operator("sesh.floor", text="", icon="FILE_REFRESH")
        self.layout.operator("sesh.plan", icon="IMAGE_REFERENCE")


def mesh_panel(layout, context):
    col = layout.column(align=True)
    if context.mode == "EDIT_MESH":
        col.label(text="Elegí bordes y marcalos para grindear:", icon="EDGESEL")
    else:
        col.label(text="Tab para modelar la forma", icon="EDITMODE_HLT")
        col.operator("sesh.mark", text="Marcar bordes automático").finish = "auto"
        col.label(text="Todos los bordes marcados, con:")
    row = col.row(align=True)
    for name, text in (("none", "Nada"), ("coping", "Coping"), ("metal", "Metal")):
        row.operator("sesh.mark", text=text).finish = name
    col.operator("sesh.mark", text="Desmarcar" if context.mode == "EDIT_MESH" else "Desmarcar todos").clear = True


# (the rail's sizes that only one of its forms has)
BAR_ONLY = {"diameter": "round", "bar_width": "square", "bar_height": "square"}


class SESH_PT_piece(NeedsPark, bpy.types.Panel):
    bl_label = "Pieza seleccionada"

    def draw(self, context):
        o = context.object
        col = self.layout.column(align=True)
        if not o or not o.select_get():
            col.label(text="Elegí una pieza para editarla", icon="INFO")
            return
        p = o.sesh
        if p.kind != "NONE":
            label, icon, _, shown, _, _ = pieces.KINDS[p.kind]
            col.label(text=label, icon=icon)
            arc = pieces.is_round(p)
            for name in shown:
                if name in ("run", "transition") and arc or name == "radius" and p.kind in pieces.SUNK_KINDS and p.profile != "curve":
                    continue
                if name in BAR_ONLY and p.bar != BAR_ONLY[name] or name == "posts" and p.posts_auto:
                    continue
                col.prop(p, name)
                if name == "radius" and arc:
                    if p.radius < pieces.radius_min(p) - 1e-4:
                        col.label(text=f"Mínimo para esa altura: {pieces.radius_min(p):.2f} m", icon="INFO")
                    col.label(text=f"La curva ocupa {pieces.run_of(p):.2f} m de piso")
            if p.kind == "BOWL_FREE":
                col.label(text="Tab para editar la forma", icon="EDITMODE_HLT")
            if p.kind == mesh.KIND:
                mesh_panel(self.layout, context)
            elif p.kind in pieces.FREEABLE:
                if context.mode == "EDIT_MESH":
                    wrapped(self.layout, "Esta pieza sale de sus medidas: lo que edites acá no llega al juego. Convertila en malla libre y seguí editando (arranca de las medidas de arriba).", 38, "ERROR")
                self.layout.operator("sesh.to_mesh", icon="SCULPTMODE_HLT")
        elif any(c.name.split(".")[0] == C.DECOR for c in o.users_collection):
            col.label(text="Decorado: " + o.name, icon="OUTLINER_OB_MESH")
            col.prop(p, "solid")
            if p.solid:
                col.prop(p, "grind_top")
            if o.type == "MESH":
                self.layout.operator("sesh.to_mesh", text="Que se pueda patinar", icon="SCULPTMODE_HLT")
        else:
            col.label(text="No es parte del park", icon="QUESTION")
            col.operator("sesh.to_decor", text="Usarlo como decorado")
            if o.type == "MESH":
                col.operator("sesh.to_mesh", text="Usarlo como malla libre", icon="SCULPTMODE_HLT")


class SESH_PT_add(NeedsPark, bpy.types.Panel):
    bl_label = "Agregar"

    def draw(self, context):
        for key, title in pieces.GROUPS:
            box = self.layout.box()
            box.label(text=title)
            grid = box.grid_flow(columns=2, even_columns=True, align=True)
            for kind, v in pieces.KINDS.items():
                if v[2] == key:
                    grid.operator("sesh.add_piece", text=v[0], icon=v[1]).kind = kind
        box = self.layout.box()
        box.label(text="Combos")
        for key, (title, _) in pieces.COMBOS.items():
            box.operator("sesh.add_combo", text=title, icon="PACKAGE").combo = key
        self.layout.operator("sesh.to_decor", icon="OUTLINER_OB_MESH")


def wrapped(layout, text, width, icon="NONE"):
    """A long line as several labels that fit the panel."""
    line, first = "", True
    for word in text.split() + [None]:
        if word is not None and len(line) + len(word) < width:
            line = f"{line} {word}".strip()
            continue
        layout.label(text=line, icon=icon if first else "BLANK1")
        line, first = word or "", False


class SESH_PT_export(NeedsPark, bpy.types.Panel):
    bl_label = "Probar y exportar"

    def draw(self, context):
        park = context.scene.sesh_park
        layout = self.layout
        col = layout.column(align=True)
        col.scale_y = 1.4
        col.operator("sesh.play", icon="PLAY")
        layout.prop(park, "follow")
        layout.operator("sesh.check", icon="VIEWZOOM")
        width = max(18, int((context.region.width if context.region else 260) / 8) - 6)
        if park.checked and not park.issues:
            layout.label(text="Sin problemas", icon="CHECKMARK")
        for i in park.issues:
            box = layout.box().column(align=True)
            if i.obj:
                box.operator("sesh.goto", text=i.obj, icon="RESTRICT_SELECT_OFF").name = i.obj
            wrapped(box, i.text, width, "CANCEL" if i.level == "ERROR" else "ERROR")
        layout.separator()
        layout.prop(park, "folder")
        layout.prop(park, "whole")
        col = layout.column(align=True)
        col.scale_y = 1.4
        col.operator("sesh.export", icon="EXPORT")


CLASSES = (SESH_PG_issue, pieces.SESH_PG_piece, SESH_PG_park, SESH_OT_new_park, SESH_OT_add_piece, SESH_OT_add_combo, SESH_OT_to_decor, SESH_OT_to_mesh, SESH_OT_mark, SESH_OT_play, SESH_OT_plan,
           SESH_OT_floor, SESH_OT_check, SESH_OT_goto, SESH_OT_export, SESH_PT_park, SESH_PT_piece, SESH_PT_add, SESH_PT_export)


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)
    bpy.types.Object.sesh = PointerProperty(type=pieces.SESH_PG_piece)
    bpy.types.Scene.sesh_park = PointerProperty(type=SESH_PG_park)


def unregister():
    del bpy.types.Scene.sesh_park
    del bpy.types.Object.sesh
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)
