"""Packs the add-on: python3 build.py [folder] -> sesh_parks.zip"""

import os
import sys
import zipfile

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(sys.argv[1] if len(sys.argv) > 1 else here, "sesh_parks.zip")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir(os.path.join(here, "sesh_parks"))):
        if f.endswith((".py", ".toml")):
            z.write(os.path.join(here, "sesh_parks", f), f"sesh_parks/{f}")
print(out)
