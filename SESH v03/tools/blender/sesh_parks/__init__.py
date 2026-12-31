"""SESH Parks: modular skateparks in Blender, exported for the game (seshplay.com)."""

# (Blender 4.0 and 4.1; from 4.2 on it reads blender_manifest.toml)
bl_info = {
    "name": "SESH Parks",
    "author": "Art Potions",
    "version": (1, 0, 0),
    "blender": (4, 0, 0),
    "location": "Vista 3D > barra lateral (N) > SESH Parks",
    "description": "Skateparks modulares para SESH, listos para el juego",
    "category": "Object",
}

from . import floor, ui


def register():
    ui.register()
    floor.register()


def unregister():
    floor.unregister()
    ui.unregister()
