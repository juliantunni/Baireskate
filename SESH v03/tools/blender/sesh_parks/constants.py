"""Numbers shared with the game (SESH v03/lib/skate). Change them there first."""

# World units per metre.
UNITS = 15.0
FORMAT = "sesh-park"
VERSION = 3

# Online positions reach 1638 units; the 10 m of open ground round the park and its edge go in there too.
OUTSIDE_M = 10.0
MAX_SIDE_M = 95.0
# Bigger than this and the floor gets heavy on phones (Villa Luro: about 3500 m2).
BIG_AREA_M2 = 3600.0

# world.ts slopeAt: anything steeper than this reads as a cliff, not as a slope.
CLIFF = 2.5
# An arc of a circle: its radius, at least this many times its height (about 75 degrees at the top: steeper is vert).
ARC_MIN = 1.35
# world.ts WALL_RIDE_MIN_H.
WALLRIDE_MIN_M = 24 / UNITS
# constants.ts PHYS.step: what you roll up without an ollie.
STEP_M = 3 / UNITS

# free-mesh.ts AIR_GAP: less air than this under something and the game takes it as standing there.
AIR_GAP_M = 3 / UNITS

MESH_TRIS_WARN = 20000
MESH_TRIS_MAX = 60000
DECOR_TRIS_WARN = 60000
DECOR_TRIS_MAX = 200000
TEXTURE_MAX = 1024

# scenery.ts SURFACE, the ramps' plywood.
WOOD = 0xD29A5C
LEVEL_PAINT = {"principiante": 0x3BB1F1, "amateur": 0x4DA673, "intermedio": 0xFAD36B, "profesional": 0xE83C3C}

COLLECTION = "SESH Park"
PIECES = "SESH Piezas"
DECOR = "SESH Decorado"
FLOOR = "SESH Piso"
REFERENCE = "SESH Referencia"

# The material pieces come with (linear): left as it is, the game draws its own concrete.
CONCRETE = (0.60, 0.59, 0.56)
