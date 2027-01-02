"""Packs the add-on, with the local game inside: python3 build.py [folder] -> sesh_parks.zip

Needs node (the game is bundled with esbuild). Run it again whenever the game's physics or drawing change.
"""

import os
import shutil
import subprocess
import sys
import zipfile

here = os.path.dirname(os.path.abspath(__file__))
app = os.path.dirname(os.path.dirname(here))
addon = os.path.join(here, "sesh_parks")
game = os.path.join(addon, "game")

shutil.rmtree(game, ignore_errors=True)
# (format esm with splitting: the map is read as the code loads, so the game's own goes in a later piece)
subprocess.run(
    ["npx", "--yes", "esbuild@0.25.12", "tools/blender/game/main.ts", "--bundle", "--minify", "--splitting", "--format=esm", "--target=es2022", f"--outdir={game}",
     "--entry-names=game", "--chunk-names=[hash]", "--tsconfig=tsconfig.json", '--define:process.env.NODE_ENV="production"', "--define:process.env={}", "--log-level=warning"],
    cwd=app, check=True)
shutil.copy(os.path.join(here, "game", "index.html"), game)
shutil.copytree(os.path.join(app, "public", "models", "riders"), os.path.join(game, "models", "riders"))
shutil.copy(os.path.join(app, "public", "concrete.png"), game)
shutil.copytree(os.path.join(app, "public", "fx"), os.path.join(game, "fx"))

out = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, "sesh_parks.zip")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for folder, _, files in os.walk(addon):
        for f in sorted(files):
            if f.endswith((".py", ".toml", ".js", ".html", ".glb", ".png", ".svg")):
                full = os.path.join(folder, f)
                z.write(full, os.path.join("sesh_parks", os.path.relpath(full, addon)))
print(out, f"{os.path.getsize(out) / 1e6:.1f} MB")
