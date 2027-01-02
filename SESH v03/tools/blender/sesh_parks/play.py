"""The park in the game while you make it: a small server on this computer only, with the game inside the add-on.

Blender's own thread writes the park down (`refresh`); the server's only hands out the last copy. Nothing goes online.
"""

import json
import os
import tempfile
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

import bpy

from . import export, look, mesh, pieces

GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "game")
# (always the same one if it's free: the page keeps its place in the tab)
PORT = 38115
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".glb": "model/gltf-binary", ".png": "image/png", ".svg": "image/svg+xml"}
# The page asks every half a second: quiet for this long, nobody's playing.
IDLE_S = 6.0

_server = None
_shown = {"version": "0", "park": b"", "glb": b""}
_asked = 0.0
_decor = None
_decor_at = 0.0
# Something changed in Blender that the page hasn't been given.
pending = False


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def do_GET(self):
        global _asked
        # (only for pages opened from here: not a website that points its name at this computer)
        if self.headers.get("Host", "").split(":")[0] not in ("127.0.0.1", "localhost"):
            return self.reply(403, b"", "text/plain")
        path = urlsplit(self.path).path.lstrip("/") or "index.html"
        now = _shown
        if path == "version":
            _asked = time.monotonic()
            return self.reply(200, now["version"].encode(), "text/plain")
        if path == "park.json":
            return self.reply(200 if now["park"] else 503, now["park"], "application/json; charset=utf-8")
        if path == "park.glb":
            return self.reply(200 if now["glb"] else 404, now["glb"], TYPES[".glb"])
        full = os.path.normpath(os.path.join(GAME, path))
        kind = TYPES.get(os.path.splitext(full)[1])
        if not kind or not full.startswith(GAME + os.sep) or not os.path.isfile(full):
            return self.reply(404, b"", "text/plain")
        with open(full, "rb") as f:
            self.reply(200, f.read(), kind)

    def reply(self, code, body, kind):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # (one connection each: a kept one goes on talking to this copy of the add-on after a newer one takes over)
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


def url():
    return f"http://127.0.0.1:{_server.server_address[1]}/" if _server else ""


def running():
    return _server is not None


def playing():
    return _server is not None and time.monotonic() - _asked < IDLE_S


def available():
    return os.path.isfile(os.path.join(GAME, "index.html"))


def start():
    global _server
    if _server:
        return
    try:
        _server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        _server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    _server.daemon_threads = True
    threading.Thread(target=_server.serve_forever, name="SESH Parks", daemon=True).start()


def stop():
    global _server, _shown, _decor
    if _server:
        _server.shutdown()
        _server.server_close()
    _server, _decor = None, None
    _shown = {"version": "0", "park": b"", "glb": b""}


def _looks(objs):
    """What the decoration's file depends on."""
    out = []
    for o in objs:
        out.append((o.name, o.data.name if o.data else "", tuple(round(v, 4) for r in o.matrix_world for v in r), tuple(s.material.name if s.material else "" for s in o.material_slots),
                    tuple((m.name, m.show_viewport) for m in o.modifiers), tuple(mesh.colors(o)), tuple(look.pictures(s.material) for s in o.material_slots), len(o.data.vertices) if o.type == "MESH" else 0))
    return tuple(out)


def dirty_decor():
    """Its meshes changed in a way `_looks` doesn't tell (sculpted, painted): write its file again."""
    global _decor
    _decor = None


def refresh(scene, now=False):
    """Writes the park down for the page. False if there's nothing new, or no way in yet (no start)."""
    global _shown, _decor, _decor_at, pending
    pending = False
    lay = export.Layout(scene)
    if not lay.areas():
        return False
    objs = lay.in_file()
    glb = _shown["glb"]
    looks = _looks(objs)
    # (not in the middle of an edit: writing it leaves edit mode; and not more often than it takes)
    if looks != _decor and (now or bpy.context.mode == "OBJECT") and (now or time.monotonic() > _decor_at):
        began = time.monotonic()
        glb = b""
        if objs:
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "park.glb")
                export.write_glb(path, objs)
                with open(path, "rb") as f:
                    glb = f.read()
        _decor = looks
        _decor_at = time.monotonic() + 3 * (time.monotonic() - began)
    elif looks != _decor:
        pending = True
    park = json.dumps(lay.to_dict({"file": "park.glb"} if glb else None), ensure_ascii=False, separators=(",", ":")).encode()
    if park == _shown["park"] and glb == _shown["glb"]:
        return False
    _shown = {"version": f"{time.time():.3f}", "park": park, "glb": glb}
    return True


def open_page():
    webbrowser.open(url())
