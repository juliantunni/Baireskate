"""The game's floor (world.ts: pools, their lobes, the wallride transitions), on numpy arrays.

Everything here is in game units and game axes (x right, y down the plan). No bpy, so it can be
checked on its own against the game: scripts/park-file-check.mts compares both, point by point.
"""

import math

import numpy as np

POLY_R = 10000.0
FIELD_RES = 1.5
FIELD_BLUR = 3.0
POOL_JOIN = 10.0


def smooth_outline(poly, spacing=2.5, sigma=5.0):
    """types.ts smoothOutline: even spacing, then a gaussian along the closed curve."""
    pts = np.asarray(poly, dtype=float)
    nxt = np.roll(pts, -1, axis=0)
    seg = np.hypot(*(nxt - pts).T)
    lengths = np.concatenate([[0.0], np.cumsum(seg)])
    total = lengths[-1]
    count = max(8, int(math.floor(total / spacing + 0.5)))
    t = np.arange(count) / count * total
    i = np.clip(np.searchsorted(lengths[1:], t, side="left"), 0, len(pts) - 1)
    span = np.where(seg[i] == 0, 1.0, seg[i])
    u = ((t - lengths[i]) / span)[:, None]
    even = pts[i] + (nxt[i] - pts[i]) * u
    radius = math.ceil(sigma * 3 / spacing)
    k = np.arange(-radius, radius + 1)
    w = np.exp(-((k * spacing) ** 2) / (2 * sigma * sigma))
    w /= w.sum()
    out = np.zeros_like(even)
    for j, wj in zip(k, w):
        out += even[(np.arange(count) + j) % count] * wj
    return out


def circle_lobe(ax, ay, bx, by, r, depth, transition, **extra):
    return {"ax": ax, "ay": ay, "bx": bx, "by": by, "r": r, "depth": depth, "transition": transition, **extra}


def poly_lobe(outline, depth, transition, **extra):
    """types.ts polyLobe."""
    raw = np.asarray(outline, dtype=float)
    poly = smooth_outline(raw) if len(raw) > 6 else raw
    lo, hi = poly.min(axis=0), poly.max(axis=0)
    return {"ax": lo[0], "ay": lo[1], "bx": hi[0], "by": hi[1], "r": POLY_R, "depth": depth, "transition": transition,
            "poly": poly, "outline": raw, **extra}


def polygon_distance(poly, x, y):
    """Signed distance in from a closed polygon's edge (positive inside), exact."""
    px, py = np.ravel(x), np.ravel(y)
    best = np.full(px.shape, np.inf)
    inside = np.zeros(px.shape, dtype=bool)
    for (ax, ay), (bx, by) in zip(poly, np.roll(poly, -1, axis=0)):
        dx, dy = bx - ax, by - ay
        len2 = dx * dx + dy * dy or 1.0
        t = np.clip(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1)
        best = np.minimum(best, (px - ax - dx * t) ** 2 + (py - ay - dy * t) ** 2)
        if ay != by:
            inside ^= ((ay > py) != (by > py)) & (px < dx * (py - ay) / dy + ax)
    d = np.sqrt(best)
    return np.where(inside, d, -d).reshape(np.shape(x))


def _blur(a, axis):
    k = math.ceil(FIELD_BLUR * 2.5 / FIELD_RES)
    offs = np.arange(-k, k + 1)
    w = np.exp(-((offs * FIELD_RES) ** 2) / (2 * FIELD_BLUR * FIELD_BLUR))
    w /= w.sum()
    n = a.shape[axis]
    out = np.zeros_like(a)
    for o, wi in zip(offs, w):
        out += np.take(a, np.clip(np.arange(n) + o, 0, n - 1), axis=axis) * wi
    return out


def _field(l):
    if "_field" not in l:
        reach = l["transition"] + 8
        margin = reach + 6
        x0, y0 = l["ax"] - margin, l["ay"] - margin
        cols = math.ceil((l["bx"] + margin - x0) / FIELD_RES) + 1
        rows = math.ceil((l["by"] + margin - y0) / FIELD_RES) + 1
        gx, gy = np.meshgrid(x0 + np.arange(cols) * FIELD_RES, y0 + np.arange(rows) * FIELD_RES)
        raw = np.clip(polygon_distance(l["poly"], gx, gy), -reach, reach)
        l["_field"] = (x0, y0, cols, rows, reach, _blur(_blur(raw, 1), 0))
    return l["_field"]


def inset(l, x, y):
    """How far in from the lobe's edge each point is (negative outside): the game's r - d."""
    if "poly" in l:
        x0, y0, cols, rows, reach, values = _field(l)
        gx, gy = (x - x0) / FIELD_RES, (y - y0) / FIELD_RES
        ok = (gx >= 0) & (gy >= 0) & (gx < cols - 1) & (gy < rows - 1)
        c = np.clip(np.floor(gx).astype(int), 0, cols - 2)
        r = np.clip(np.floor(gy).astype(int), 0, rows - 2)
        u, v = gx - c, gy - r
        s = values[r, c] * (1 - u) * (1 - v) + values[r, c + 1] * u * (1 - v) + values[r + 1, c] * (1 - u) * v + values[r + 1, c + 1] * u * v
        return np.where(ok, s, -reach)
    dx, dy = l["bx"] - l["ax"], l["by"] - l["ay"]
    len2 = dx * dx + dy * dy
    t = np.clip(((x - l["ax"]) * dx + (y - l["ay"]) * dy) / len2, 0, 1) if len2 > 0 else 0.0
    return l["r"] - np.hypot(x - l["ax"] - dx * t, y - l["ay"] - dy * t)


def arc_height(at, run, h):
    """world.ts arcHeight."""
    R = (run * run + h * h) / (2 * h)
    return R - np.sqrt(np.maximum(0, R * R - at * at))


def lobe_height(l, profile, x, y):
    s = inset(l, x, y)
    T = l["transition"]
    if l["depth"] < 0:
        H = -l["depth"]
        if l.get("shape") == "radius":
            R = (T * T + H * H) / (2 * H)
            u = np.clip(s, 0, T)
            h = np.minimum(H, R - np.sqrt(np.maximum(0, R * R - u * u)))
        else:
            t = np.clip(s / T, 0, 1)
            h = H * (0.5 - 0.5 * np.cos(np.pi * t) if l.get("shape") == "dome" else t * t * (3 - 2 * t) * 0.5 + t * 0.5)
    else:
        u = np.clip(1 - s / T, 0, 1)
        h = arc_height(u * T, T, l["depth"]) - l["depth"] if l.get("round") else -l["depth"] * (1 - (0.35 * u * u + 0.65 * u ** 3 if profile == "curve" else u))
    return np.where(s > 0, h, 0.0)


def pool_bounds(lobes):
    pad = [0 if "poly" in l else l["r"] for l in lobes]
    return (min(min(l["ax"], l["bx"]) - p for l, p in zip(lobes, pad)) - 2, min(min(l["ay"], l["by"]) - p for l, p in zip(lobes, pad)) - 2,
            max(max(l["ax"], l["bx"]) + p for l, p in zip(lobes, pad)) + 2, max(max(l["ay"], l["by"]) + p for l, p in zip(lobes, pad)) + 2)


def pool_height(pool, x, y):
    h = np.zeros(np.shape(x))
    raised = np.zeros(np.shape(x))
    for l in pool["lobes"]:
        z = lobe_height(l, pool["profile"], x, y)
        if l["depth"] >= 0:
            h = np.minimum(h, z)
        else:
            raised = np.maximum(raised, z)
    return h + raised


def terrain(pools, fillets, x, y):
    """world.ts terrainAt: `fillets` are (cx, cy, half width, half length, yaw, height) of the columns with a transition."""
    h = np.zeros(np.shape(x))
    for p in pools:
        x0, y0, x1, y1 = pool_bounds(p["lobes"])
        sel = (x >= x0) & (x < x1) & (y >= y0) & (y < y1)
        if not sel.any():
            continue
        a, b = h[sel], pool_height(p, x[sel], y[sel])
        k = np.minimum(POOL_JOIN, np.minimum(-a, -b))
        d = k - np.abs(a - b)
        low = np.minimum(a, b)
        soft = np.where((k > 0) & (d > 0), low - d * d / (4 * np.where(k > 0, k, 1)), low)
        h[sel] = np.where(b > 0, np.maximum(a, b), np.where((a < 0) & (b < 0), soft, low))
    foot = np.zeros(np.shape(x))
    for cx, cy, hw, hl, yaw, H in fillets:
        c, s = math.cos(yaw), math.sin(yaw)
        qx, qy = np.abs((x - cx) * c + (y - cy) * s) - hw, np.abs(-(x - cx) * s + (y - cy) * c) - hl
        d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0))
        z = H - np.sqrt(np.maximum(0, H * H - (H - d) ** 2))
        foot = np.maximum(foot, np.where((d > 0) & (d < H), z, 0))
    return h + foot
