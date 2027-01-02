import { clamp, type Vec2 } from "./math";
import { DUG, MESH_CLIFF, buildAirFloor, buildMeshFloor, type AirEdge, type AirLayer, type MeshEdge } from "./free-mesh";
import { ACTIVE_MAP } from "./maps";
import { WALL_H, type BoxObstacle, type BowlObstacle, type Deck, type DeckRail, type EdgeFinish, type FreeMesh, type Lobe, type Obstacle, type PoolObstacle, type RampDir, type RampObstacle, type Rail, type Rect, type Shell } from "./maps/types";

export type { BoxObstacle, BowlObstacle, Lobe, Material, MapDef, Obstacle, PoolObstacle, Rail, RampDir, RampObstacle } from "./maps/types";

export type GrindKind = "ledge" | "rail" | "coping";

export interface GrindLine {
  id: string;
  kind: GrindKind;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Height at a; at b it is hb (sloped rails and hubbas). */
  h: number;
  hb: number;
  length: number;
  /** Unit direction a -> b. */
  dx: number;
  dy: number;
  /** For coping: the uphill direction of the ramp it caps, so you can drop back in. */
  rampDir?: RampDir;
  /** Up on the entrepiso: someone passing under it isn't at this lip. */
  onDeck?: boolean;
  /** Lines that continue this one at b (next) and at a (prev): round rims are chains of segments. */
  next?: string;
  prev?: string;
  /** Drawn as a metal bar (rails, coping); a ceramic rim is part of its bowl. */
  bar: boolean;
  /** Pool coping: rounded concrete blocks along the rim instead of a steel bar (still grindable). */
  pool?: boolean;
  /** On a hand-made shape: what this stretch has on it. However it looks, `kind` is how it's ridden. */
  finish?: EdgeFinish;
  /** Coping only: horizontal direction out of the transition (toward the deck). */
  out?: Vec2;
  /** Coping only: the bowl it rims, if any. */
  bowlId?: string;
  /** Top of a transition that runs into a wall: ride up the wall instead of airing out or grinding. */
  wall?: boolean;
}

/** The active map's contents (see maps/). */
export const WORLD_W = ACTIVE_MAP.width;
export const WORLD_H = ACTIVE_MAP.height;
/** Ground open round the map (see MapDef.outside): how far out you can go before starting again inside. */
export const OUTSIDE = ACTIVE_MAP.outside ?? 0;
/** The very end, a bit past where you're taken back in (0 = right at the map's edge). */
const EDGE = OUTSIDE > 0 ? OUTSIDE + 40 : 0;
const pastEdge = (x: number, y: number) => x < -EDGE || y < -EDGE || x >= WORLD_W + EDGE || y >= WORLD_H + EDGE;
/** How far out of the map a point is (0 in it), round the corners. */
export function outsideBy(x: number, y: number): number {
  return Math.hypot(Math.max(0, -x, x - WORLD_W), Math.max(0, -y, y - WORLD_H));
}
export const THEME = ACTIVE_MAP.theme;
export const OBSTACLES: readonly Obstacle[] = ACTIVE_MAP.obstacles;
/** Boxes with a transition round their foot (wallride columns). */
const FENCES: readonly BoxObstacle[] = OBSTACLES.filter((o): o is BoxObstacle => o.kind === "box" && o.side === "fence" && !o.hidden && !o.air);
const FILLETS: readonly BoxObstacle[] = OBSTACLES.filter((o): o is BoxObstacle => o.kind === "box" && (o.fillet ?? 0) > 0);

export const RAILS: readonly Rail[] = ACTIVE_MAP.rails;
/** Usual width of a concrete hubba (world units), when its rail doesn't say. */
export const CONCRETE_HUBBA_W = 6;

/** The concrete hubbas as blocks (see heightAt): each with its bounds, to skip it quickly. */
const HUBBA_BLOCKS = RAILS.filter((r) => r.material === "concrete").map((rail) => {
  const half = (rail.width ?? CONCRETE_HUBBA_W) / 2;
  const dx = rail.bx - rail.ax;
  const dy = rail.by - rail.ay;
  return {
    rail,
    half,
    dx,
    dy,
    len2: dx * dx + dy * dy || 1,
    x0: Math.min(rail.ax, rail.bx) - half,
    x1: Math.max(rail.ax, rail.bx) + half,
    y0: Math.min(rail.ay, rail.by) - half,
    y1: Math.max(rail.ay, rail.by) + half,
  };
});

// --- Spatial grid ------------------------------------------------------------------
// Every lookup below only needs the obstacles under one point; a map can have
// hundreds (the Villa Luro fence alone is ~400 posts), so they're bucketed by area.
const GRID_CELL = 32;
/** Bigger than any query's padding (isBlocked's radius). */
const GRID_PAD = 8;
const GRID_COLS = Math.ceil(ACTIVE_MAP.width / GRID_CELL) + 1;
const GRID_ROWS = Math.ceil(ACTIVE_MAP.height / GRID_CELL) + 1;
const GRID: Obstacle[][] = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);
const NOTHING: readonly Obstacle[] = [];
for (const o of ACTIVE_MAP.obstacles) {
  if (o.kind === "box" && o.air) continue;
  const c0 = Math.max(0, Math.floor((o.x0 - GRID_PAD) / GRID_CELL));
  const c1 = Math.min(GRID_COLS - 1, Math.floor((o.x1 + GRID_PAD) / GRID_CELL));
  const r0 = Math.max(0, Math.floor((o.y0 - GRID_PAD) / GRID_CELL));
  const r1 = Math.min(GRID_ROWS - 1, Math.floor((o.y1 + GRID_PAD) / GRID_CELL));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) GRID[r * GRID_COLS + c]!.push(o);
}
/** Obstacles whose box (grown by up to GRID_PAD) may contain this point. */
function obstaclesNear(x: number, y: number): readonly Obstacle[] {
  const c = Math.floor(x / GRID_CELL);
  const r = Math.floor(y / GRID_CELL);
  if (c < 0 || r < 0 || c >= GRID_COLS || r >= GRID_ROWS) return NOTHING;
  return GRID[r * GRID_COLS + c]!;
}
export const TOWEL_ZONES: readonly Rect[] = ACTIVE_MAP.slowZones;
export const SPAWN = ACTIVE_MAP.spawn;
/** Starting places (start screen): the map's areas, or just its spawn. */
export const AREAS = ACTIVE_MAP.areas ?? [{ id: "spawn", name: "Inicio", ...ACTIVE_MAP.spawn }];
export const TUBES = ACTIVE_MAP.tubes ?? [];
export const SHELLS = ACTIVE_MAP.shells ?? [];
/** The shapes modelled by hand, as floor (null: none in this map). */
const SHAPES = ACTIVE_MAP.meshes ?? [];
const MESHES = buildMeshFloor(SHAPES.filter((m) => !m.air));
/** The ones with air under them: on top of them or below, by how high you are. */
const AIR = buildAirFloor(SHAPES.filter((m) => m.air));
/** The edges round what they dig into the ground, in plan. */
export const MESH_RIM = MESHES?.rim ?? [];
/** Dug out by a hand-made shape: it's the floor there, the ground isn't drawn. */
export const dugAt = (x: number, y: number): boolean => {
  const top = MESHES ? MESHES.top(x, y) : -Infinity;
  return top > -Infinity && top < DUG;
};
export const ENTREPISOS = ACTIVE_MAP.entrepisos ?? [];
/** Every floor up in the air, and the railings round them. */
const DECKS: readonly Deck[] = ENTREPISOS.flatMap((e) => [e.floor, ...e.stairs]);
/** The ramps standing up there (left out of OBSTACLES: the ground under them is still the ground). */
const DECK_RAMPS: readonly RampObstacle[] = ENTREPISOS.flatMap((e) => e.ramps ?? []);
const DECK_RAILS: readonly DeckRail[] = ENTREPISOS.flatMap((e) => e.rails);
/** Round all of them, with room to spare: nothing to look at anywhere else. */
const DECK_BOUNDS = [...DECKS.flatMap((d) => [[d.x0, d.y0], [d.x1, d.y1]] as const), ...DECK_RAILS.flatMap((r) => [[r.ax, r.ay], [r.bx, r.by]] as const)].reduce(
  (b, [x, y]) => ({ x0: Math.min(b.x0, x - 8), y0: Math.min(b.y0, y - 8), x1: Math.max(b.x1, x + 8), y1: Math.max(b.y1, y + 8) }),
  { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
);
/** A deck's steel, from its top down. */
export const DECK_THICK = 2;
/** The room you take, from the floor up: less than this under a deck and you don't fit. */
const HEADROOM = 15;
/** How far below a deck's top you still count as on it. */
const DECK_REACH = 2.5;
/** The same for a ramp up there: near its coping it climbs faster than you move in a step. */
const DECK_RAMP_REACH = 5;

/** Distance from a point to a segment. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/** Distance from a point to a rectangle: positive outside, negative inside (depth to the nearest side). */
function rectDistance(r: Rect & { quad?: readonly { x: number; y: number }[] }, x: number, y: number): number {
  if (r.quad) return quadDistance(r.quad, x, y);
  const dx = Math.max(r.x0 - x, x - r.x1);
  const dy = Math.max(r.y0 - y, y - r.y1);
  if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}

function inside(rect: Rect & { quad?: readonly { x: number; y: number }[] }, x: number, y: number, pad = 0): boolean {
  if (!(x >= rect.x0 - pad && x < rect.x1 + pad && y >= rect.y0 - pad && y < rect.y1 + pad)) return false;
  return !rect.quad || quadDistance(rect.quad, x, y) < pad;
}

/** Signed distance to a convex quad (corners in order, either winding): negative inside. */
export function quadDistance(q: readonly { x: number; y: number }[], x: number, y: number): number {
  let inside = true;
  let edge = Infinity;
  let worst = -Infinity;
  // Winding sign from the first corner's cross product.
  const a0 = q[0]!;
  const a1 = q[1]!;
  const a2 = q[2]!;
  const wind = Math.sign((a1.x - a0.x) * (a2.y - a1.y) - (a1.y - a0.y) * (a2.x - a1.x)) || 1;
  for (let i = 0; i < q.length; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % q.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    // Outward distance from this edge's line.
    const out = (-(ex * (y - a.y) - ey * (x - a.x)) * wind) / len;
    if (out > 0) inside = false;
    worst = Math.max(worst, out);
    edge = Math.min(edge, segmentDistance(x, y, a.x, a.y, b.x, b.y));
  }
  return inside ? worst : edge;
}

/** A turned ramp: how far off its middle line, and half its width. */
function rampAcross(r: RampObstacle, x: number, y: number): { off: number; half: number } {
  const up = r.up!;
  const [a, b] = [r.quad![0]!, r.quad![1]!];
  return { off: Math.abs((x - (a.x + b.x) / 2) * up.y - (y - (a.y + b.y) / 2) * up.x), half: Math.hypot(b.x - a.x, b.y - a.y) / 2 };
}

/** Distance from the ramp's low edge along the rising direction, and the ramp's full depth. */
function rampAxis(r: RampObstacle, x: number, y: number): { s: number; depth: number } {
  if (r.up && r.quad) {
    const [a, b, c] = [r.quad[0]!, r.quad[1]!, r.quad[2]!];
    return { s: (x - a.x) * r.up.x + (y - a.y) * r.up.y, depth: Math.hypot(c.x - b.x, c.y - b.y) };
  }
  switch (r.dir) {
    case "n":
      return { s: r.y1 - y, depth: r.y1 - r.y0 };
    case "s":
      return { s: y - r.y0, depth: r.y1 - r.y0 };
    case "w":
      return { s: r.x1 - x, depth: r.x1 - r.x0 };
    case "e":
      return { s: x - r.x0, depth: r.x1 - r.x0 };
  }
}

/** How high an arc of a circle is, `at` from where it leaves the floor, if it goes up `h` in `run`. */
export function arcHeight(at: number, run: number, h: number): number {
  const R = (run * run + h * h) / (2 * h || 1);
  return R - Math.sqrt(Math.max(0, R * R - at * at));
}

export function rampHeight(r: RampObstacle, x: number, y: number): number {
  const { s, depth } = rampAxis(r, x, y);
  const slopeLength = depth - r.deck;
  const u = clamp(s / slopeLength, 0, 1);
  const base = r.onFloor ? terrainAt(x, y) : r.base;
  if (r.round) return base + Math.min(r.h - base, arcHeight(u * slopeLength, slopeLength, r.h - base));
  return base + (r.h - base) * (r.curve === "quarter" ? u * u : u);
}

/** A ramp's slope (dh/dx, dh/dy): none on its platform. */
function rampSlope(r: RampObstacle, x: number, y: number): Vec2 {
  const { s, depth } = rampAxis(r, x, y);
  const run = depth - r.deck;
  if (s < 0 || s >= run) return { x: 0, y: 0 };
  const R = (run * run + (r.h - r.base) ** 2) / (2 * (r.h - r.base) || 1);
  const k = r.round ? s / Math.sqrt(Math.max(1e-6, R * R - s * s)) : ((r.h - r.base) / run) * (r.curve === "quarter" ? (2 * s) / run : 1);
  const up = rampUphill(r);
  return { x: up.x * k, y: up.y * k };
}

export function bowlHeight(b: BowlObstacle, x: number, y: number): number {
  const r = Math.hypot(x - b.cx, y - b.cy);
  // A mound with a base stands on whatever floor is under it (a pool's floor may be curved or inclined).
  const base = b.base === undefined ? 0 : terrainAt(x, y);
  if (r >= b.outer) return base;
  return base + bowlShape(b, r);
}

function bowlShape(b: BowlObstacle, r: number): number {
  const edge = b.rim + b.deck;
  if (r >= edge) return (b.h * (b.outer - r)) / (b.outer - edge);
  if (r >= b.rim) return b.h;
  if (r <= b.bottom) return b.floor;
  // Steepens toward the coping (about 62 degrees at the lip), like a real bowl.
  const u = (r - b.bottom) / (b.rim - b.bottom);
  return b.floor + (b.h - b.floor) * (0.35 * u * u + 0.65 * u * u * u);
}

/** The bowl whose inside (transition) you're in, if any. */
export function bowlAt(x: number, y: number): BowlObstacle | null {
  for (const o of obstaclesNear(x, y)) {
    if (o.kind !== "bowl" || o.deck <= 0) continue;
    if (Math.hypot(x - o.cx, y - o.cy) < o.rim) return o;
  }
  return null;
}

/** On a curved transition (quarter pipe or inside a bowl): these pump speed when you ride down them. */
export function onTransition(x: number, y: number): boolean {
  for (const o of obstaclesNear(x, y)) {
    if (!inside(o, x, y)) continue;
    if (o.kind === "bowl") {
      const r = Math.hypot(x - o.cx, y - o.cy);
      if (r > o.bottom && r < o.rim) return true;
    } else if (o.kind === "pool") {
      const h = poolHeight(o, x, y);
      // On a wall unless you're on some lobe's floor (floors may be inclined, so go by distance from the rim).
      const onFloor = o.lobes.some((l) => l.depth >= 0 && l.r - lobeDistance(l, x, y).d >= l.transition);
      if (h < -0.01 && !onFloor) return true;
    } else if (o.kind === "ramp" && o.curve === "quarter") {
      return true;
    }
  }
  return onMeshTransition(x, y);
}

/**
 * Polygon lobes answer in the capsule's terms: d = r - (distance in from the
 * edge), and (cx, cy) sits d behind the point along the outward normal, so
 * "out" = (point - c) / d is the outward direction everywhere.
 */
/**
 * Polygon lobes answer from a smoothed signed-distance field (see polyField):
 * d = r - (distance in from the edge), and (cx, cy) sits d behind the point
 * along the outward normal (the field's gradient), so "out" = (point - c) / d.
 */
function polyDistance(l: Lobe, poly: readonly { x: number; y: number }[], x: number, y: number): { d: number; cx: number; cy: number } {
  const f = polyField(l, poly);
  const gx = (x - f.x0) / FIELD_RES;
  const gy = (y - f.y0) / FIELD_RES;
  if (gx < 0 || gy < 0 || gx >= f.cols - 1 || gy >= f.rows - 1) {
    // Outside the field: well away from the pool.
    const d = l.r + f.reach;
    return { d, cx: x - d, cy: y };
  }
  const c = Math.floor(gx);
  const r = Math.floor(gy);
  const u = gx - c;
  const v = gy - r;
  const at = (cc: number, rr: number) => f.values[rr * f.cols + cc]!;
  const s00 = at(c, r);
  const s10 = at(c + 1, r);
  const s01 = at(c, r + 1);
  const s11 = at(c + 1, r + 1);
  const inside = s00 * (1 - u) * (1 - v) + s10 * u * (1 - v) + s01 * (1 - u) * v + s11 * u * v;
  // Outward normal: down the field's gradient (the field grows inward).
  let ox = -((s10 - s00) * (1 - v) + (s11 - s01) * v);
  let oy = -((s01 - s00) * (1 - u) + (s11 - s10) * u);
  const len = Math.hypot(ox, oy);
  if (len > 1e-6) {
    ox /= len;
    oy /= len;
  } else {
    ox = 1;
    oy = 0;
  }
  const d = l.r - inside;
  return { d, cx: x - ox * d, cy: y - oy * d };
}

/** Field cell size (world units) and the blur that rounds off creases where the distance field folds. */
const FIELD_RES = 1.5;
const FIELD_BLUR = 3;

interface PolyField {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  /** Signed distance from the edge, positive inside, blurred. */
  values: Float32Array;
  reach: number;
}
const POLY_FIELD = new WeakMap<Lobe, PolyField>();

/**
 * The exact distance to a polygon has creases: ridges along the middle of
 * every narrow part and kinks off every corner, which show as folds in the
 * transitions. Sampling it onto a fine grid and blurring it a little rounds
 * those off while the rim stays where it is.
 */
function polyField(l: Lobe, poly: readonly { x: number; y: number }[]): PolyField {
  const cached = POLY_FIELD.get(l);
  if (cached) return cached;
  const reach = l.transition + 8;
  const margin = reach + 6;
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x0 = Math.min(...xs) - margin;
  const y0 = Math.min(...ys) - margin;
  const cols = Math.ceil((Math.max(...xs) + margin - x0) / FIELD_RES) + 1;
  const rows = Math.ceil((Math.max(...ys) + margin - y0) / FIELD_RES) + 1;
  const raw = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const d = polyDistanceExact(l, poly, x0 + c * FIELD_RES, y0 + r * FIELD_RES).d;
      // Past the transition nothing changes: clamp so the blur doesn't drag the floor around.
      raw[r * cols + c] = clamp(l.r - d, -reach, reach);
    }
  }
  // Separable gaussian blur.
  const k = Math.ceil((FIELD_BLUR * 2.5) / FIELD_RES);
  const weights: number[] = [];
  for (let i = -k; i <= k; i++) weights.push(Math.exp(-((i * FIELD_RES) ** 2) / (2 * FIELD_BLUR * FIELD_BLUR)));
  const total = weights.reduce((a, b) => a + b, 0);
  const tmp = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let i = -k; i <= k; i++) sum += raw[r * cols + clamp(c + i, 0, cols - 1)]! * weights[i + k]!;
      tmp[r * cols + c] = sum / total;
    }
  }
  const values = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let i = -k; i <= k; i++) sum += tmp[clamp(r + i, 0, rows - 1) * cols + c]! * weights[i + k]!;
      values[r * cols + c] = sum / total;
    }
  }
  const field = { x0, y0, cols, rows, values, reach };
  POLY_FIELD.set(l, field);
  return field;
}

/** Exact distance to the polygon (used to build the field). */
function polyDistanceExact(l: Lobe, poly: readonly { x: number; y: number }[], x: number, y: number): { d: number; cx: number; cy: number } {
  const acc = polyAccel(l, poly);
  // Inside or out: count crossings to the left, using only the edges spanning this row.
  let inside = false;
  const band = acc.bands[clamp(Math.floor((y - acc.y0) / BAND), 0, acc.bands.length - 1)] ?? [];
  for (const i of band) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  // Nearest edge, among those that can be within reach of this cell.
  const col = Math.floor((x - acc.x0) / CELL);
  const row = Math.floor((y - acc.y0) / CELL);
  const near = col >= 0 && row >= 0 && col < acc.cols && row < acc.rows ? acc.near[row * acc.cols + col]! : null;
  if (!near || near.length === 0) {
    // Nothing close: at least `reach` from the edge, which is all heights need (deep floor or plain deck).
    const d = l.r - (inside ? acc.reach : -acc.reach);
    return { d, cx: x - d, cy: y };
  }
  let best = Infinity;
  let ex = x;
  let ey = y;
  let nx = 0;
  let ny = 0;
  for (const i of near) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / len2, 0, 1);
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const dist = Math.hypot(x - px, y - py);
    if (dist < best) {
      best = dist;
      ex = px;
      ey = py;
      const len = Math.sqrt(len2);
      nx = dy / len;
      ny = -dx / len;
    }
  }
  // Outward normal: away from the edge point when outside, toward it when inside.
  let ox: number;
  let oy: number;
  if (best > 1e-4) {
    ox = (x - ex) / best;
    oy = (y - ey) / best;
    if (inside) {
      ox = -ox;
      oy = -oy;
    }
  } else {
    // On the edge: the edge's own normal, flipped to point out.
    const probeInside = pointInPoly(poly, x + nx * 0.5, y + ny * 0.5);
    ox = probeInside ? -nx : nx;
    oy = probeInside ? -ny : ny;
  }
  const signed = inside ? best : -best;
  const d = l.r - signed;
  return { d, cx: x - ox * d, cy: y - oy * d };
}

/** Polygon lookup tables: edges by row band (inside test) and edges within reach of each cell (distance). */
interface PolyAccel {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  /** Edge indices within `reach` of some point of each cell. */
  near: number[][];
  bands: number[][];
  /** Beyond this from the edge nothing changes: the whole transition plus a margin. */
  reach: number;
}
const CELL = 12;
const BAND = 4;
const POLY_ACCEL = new WeakMap<Lobe, PolyAccel>();
function polyAccel(l: Lobe, poly: readonly { x: number; y: number }[]): PolyAccel {
  const cached = POLY_ACCEL.get(l);
  if (cached) return cached;
  const reach = l.transition + 8;
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x0 = Math.min(...xs) - reach - CELL;
  const y0 = Math.min(...ys) - reach - CELL;
  const cols = Math.ceil((Math.max(...xs) + reach + CELL - x0) / CELL);
  const rows = Math.ceil((Math.max(...ys) + reach + CELL - y0) / CELL);
  const half = (CELL / 2) * Math.SQRT2;
  const near: number[][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = x0 + (c + 0.5) * CELL;
      const cy = y0 + (r + 0.5) * CELL;
      const list: number[] = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i]!;
        const b = poly[(i + 1) % poly.length]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        const t = clamp(((cx - a.x) * dx + (cy - a.y) * dy) / len2, 0, 1);
        if (Math.hypot(cx - a.x - dx * t, cy - a.y - dy * t) <= reach + half) list.push(i);
      }
      near.push(list);
    }
  }
  const bandCount = Math.ceil((Math.max(...ys) + reach + CELL - y0) / BAND);
  const bands: number[][] = Array.from({ length: bandCount }, () => []);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const b0 = clamp(Math.floor((Math.min(a.y, b.y) - y0) / BAND), 0, bandCount - 1);
    const b1 = clamp(Math.floor((Math.max(a.y, b.y) - y0) / BAND), 0, bandCount - 1);
    for (let k = b0; k <= b1; k++) bands[k]!.push(i);
  }
  const acc = { x0, y0, cols, rows, near, bands, reach };
  POLY_ACCEL.set(l, acc);
  return acc;
}

function pointInPoly(poly: readonly { x: number; y: number }[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a lobe's center segment, and the closest point on it. */
export function lobeDistance(l: Lobe, x: number, y: number): { d: number; cx: number; cy: number } {
  if (l.poly) return polyDistance(l, l.poly, x, y);
  const dx = l.bx - l.ax;
  const dy = l.by - l.ay;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? clamp(((x - l.ax) * dx + (y - l.ay) * dy) / len, 0, 1) : 0;
  const cx = l.ax + dx * t;
  const cy = l.ay + dy * t;
  return { d: Math.hypot(x - cx, y - cy), cx, cy };
}

/** Width of a vert wall's sheer top (world units). */
export const VERT_LIP = 1.2;
/** How far past a vert rim it decides the deck's height (other lobes' soft edges are flattened). */
const VERT_OWN = 8;
/** How far below the deck a vert lobe's rim has to sit (beside another lobe's floor) to leave that floor as it is. */
const VERT_ENTRY_DROP = 5;

function lobeHeight(l: Lobe, profile: PoolObstacle["profile"], x: number, y: number, vert = !!l.vert): number {
  const { d } = lobeDistance(l, x, y);
  if (d >= l.r) return 0;
  if (l.depth < 0) {
    if (l.cut && l.cut.nx * x + l.cut.ny * y > l.cut.c) return 0;
    // Raised: rises from its edge to its full height `transition` in.
    if (l.shape === "radius") {
      // A circle tangent to the floor at the edge, through (transition, height): concave all the way up.
      const H = -l.depth;
      const R = (l.transition * l.transition + H * H) / (2 * H);
      const u = Math.min(l.r - d, l.transition);
      return Math.min(H, R - Math.sqrt(Math.max(0, R * R - u * u)));
    }
    const t = clamp((l.r - d) / l.transition, 0, 1);
    const f =
      l.shape === "plateau" ? t * t * (3 - 2 * t) : l.shape === "quarter" ? t * t : l.shape === "arch" ? Math.sqrt(1 - (1 - t) * (1 - t)) : l.shape === "dome" || l.shape === "lip" ? 0.5 - 0.5 * Math.cos(Math.PI * t) : t * t * (3 - 2 * t) * 0.5 + t * 0.5;
    return -l.depth * f;
  }
  if (l.shape === "circle") {
    // Round channel: the bottom of a ring of radius r, its lowest point `depth` down.
    const depth = lobeDepth(l, x, y);
    return Math.min(0, -depth + l.r - Math.sqrt(Math.max(0, l.r * l.r - d * d)));
  }
  if (l.shape === "sphere") return l.sphere ? Math.min(0, Math.max(-l.depth, l.sphere.cz - Math.sqrt(Math.max(0, l.sphere.R ** 2 - d * d)))) : Math.max(-lobeDepth(l, x, y), -Math.sqrt(Math.max(0, l.r * l.r - d * d)));
  if (vert) {
    // Vert: a quarter circle (radius transition − VERT_LIP) that ends straight up, then a short sheer
    // drop to the rim, so the wall reads as a wall and the edge is sharp.
    const D = lobeDepth(l, x, y);
    const R = Math.min(D, l.transition - VERT_LIP);
    const V = D - R;
    const s = l.r - d;
    if (s <= VERT_LIP) return -V * (s / VERT_LIP);
    const t = s - VERT_LIP;
    return t >= R ? -D : -V - Math.sqrt(Math.max(0, R * R - (R - t) * (R - t)));
  }
  const u = clamp(1 - (l.r - d) / l.transition, 0, 1);
  if (l.round) return Math.min(0, arcHeight(u * l.transition, l.transition, l.depth) - l.depth);
  const f = profile === "curve" ? 0.35 * u * u + 0.65 * u * u * u : u;
  return -lobeDepth(l, x, y) * (1 - f);
}

/** Depth of a lobe's floor here: constant, or inclined. */
function lobeDepth(l: Lobe, x: number, y: number): number {
  if (!l.slope) return l.depth;
  const k = l.slope;
  return Math.max(l.depth / 6, l.depth + k.gx * (x - k.x0) + k.gy * (y - k.y0));
}

/** How far down a wall a lip (a hump on the rim) carries on before it's gone. */
const LIP_FADE = 16;

/**
 * A tilted cradle's mouth: the plane its hood is cut by. Above a ball point the
 * hood is there when it's behind the plane: q . n < k, with q from the ball's
 * centre and n the mouth's normal (into the bowl, leaning up by tilt). k puts
 * the plane through the deck rim `spread` either side of facing.
 */
export function hoodPlane(b: { cz: number; dx: number; dy: number; spread: number; tilt?: number }, rim: number): { nx: number; ny: number; nz: number; k: number } {
  const t = b.tilt ?? 0;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  return { nx: -b.dx * ct, ny: -b.dy * ct, nz: st, k: -rim * Math.cos(b.spread) * ct - b.cz * st };
}

/** Height of a cradle's fill behind it: the ball's outside above the deck, a concave transition down to it, cut by its mouth's plane. */
/** Round a cradle's sides (cosine of the angle from facing) its fill starts to taper, and where it's gone. */
const MOUND_SIDE_START = Math.cos((40 * Math.PI) / 180);
const MOUND_SIDE_END = Math.cos((72 * Math.PI) / 180);

/** How far from a cradle's centre its fill reaches (where its transition meets the deck). */
export function moundExtent(l: Lobe): number {
  const b = l.sphere;
  if (!b?.mound) return 0;
  const top0 = Math.sqrt(Math.max(0, b.mound.outer ** 2 - b.mound.at ** 2));
  return b.mound.at + (2 * (b.cz + top0) * top0) / b.mound.at;
}

function moundHeight(l: Lobe, x: number, y: number): number {
  const b = l.sphere;
  if (!b?.mound) return 0;
  const qx = x - l.ax;
  const qy = y - l.ay;
  const d = Math.hypot(qx, qy);
  if (d < l.r) return 0;
  const Ro = b.mound.outer;
  const d0 = b.mound.at;
  const top0 = Math.sqrt(Math.max(0, Ro * Ro - d0 * d0));
  const Hf = b.cz + top0;
  // Concave transition whose top is tangent to the ball where it meets it.
  const T = (2 * Hf * top0) / d0;
  let z = d < d0 ? b.cz + Math.sqrt(Math.max(0, Ro * Ro - d * d)) : d < d0 + T ? Hf * ((d0 + T - d) / T) ** 2 : 0;
  if (z <= 0) return 0;
  const pl = hoodPlane(b, l.r);
  if (pl.nz > 1e-3) z = Math.min(z, b.cz + (pl.k - (qx * pl.nx + qy * pl.ny)) / pl.nz);
  // The fill is behind the ball: it tapers away round its sides, clear of the bowl's rim either side.
  const facing = (qx * b.dx + qy * b.dy) / (d || 1);
  const t = clamp((facing - MOUND_SIDE_END) / (MOUND_SIDE_START - MOUND_SIDE_END), 0, 1);
  return Math.max(0, z) * t * t * (3 - 2 * t);
}

/** Round a vert lobe's rim: how high the lobes beside it stand just outside it, smoothed round the circle. */
const vertRimTables = new WeakMap<Lobe, { level: Float32Array; meet: Float32Array }>();
const VERT_RIM_STEPS = 360;
/** Half-width of the smoothing round a vert lobe's rim (in steps of a degree). */
const VERT_RIM_SMOOTH = 40;

/** The other lobes' height just outside a vert lobe, round its rim (a smoothed table per lobe). */
function rimTable(p: PoolObstacle, l: Lobe, out: number): Float32Array {
  const raw = new Float32Array(VERT_RIM_STEPS);
  for (let k = 0; k < VERT_RIM_STEPS; k++) {
    const a = (k / VERT_RIM_STEPS) * Math.PI * 2;
    const rx = l.ax + Math.cos(a) * (l.r + out);
    const ry = l.ay + Math.sin(a) * (l.r + out);
    let other = 0;
    for (const o of p.lobes) if (o !== l && o.depth >= 0 && !o.sphere) other = Math.min(other, lobeHeight(o, p.profile, rx, ry));
    raw[k] = other;
  }
  const table = new Float32Array(VERT_RIM_STEPS);
  for (let k = 0; k < VERT_RIM_STEPS; k++) {
    let sum = 0;
    let wsum = 0;
    for (let j = -VERT_RIM_SMOOTH; j <= VERT_RIM_SMOOTH; j++) {
      const w = Math.cos((j / (VERT_RIM_SMOOTH + 1)) * (Math.PI / 2)) ** 2;
      sum += (raw[(k + j + VERT_RIM_STEPS) % VERT_RIM_STEPS] ?? 0) * w;
      wsum += w;
    }
    table[k] = sum / wsum;
  }
  return table;
}

/**
 * Round a vert lobe's rim, smoothed: `level` how far down the lobes beside it stand a little way out
 * (deck or another lobe's floor: picks sheer wall or entry), `meet` how high its slope down starts.
 */
function vertRim(p: PoolObstacle, l: Lobe, angle: number): { level: number; meet: number } {
  let tables = vertRimTables.get(l);
  if (!tables) {
    tables = { level: rimTable(p, l, VERT_OWN), meet: rimTable(p, l, 0.5) };
    vertRimTables.set(l, tables);
  }
  const f = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * VERT_RIM_STEPS;
  const k0 = Math.floor(f) % VERT_RIM_STEPS;
  const k1 = (k0 + 1) % VERT_RIM_STEPS;
  const m = f - Math.floor(f);
  const at = (t: Float32Array) => (t[k0] ?? 0) * (1 - m) + (t[k1] ?? 0) * m;
  return { level: at(tables.level), meet: at(tables.meet) };
}

const smooth01 = (v: number) => {
  const c = clamp(v, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Height inside a sunken pool (0 on the deck, negative inside): the deepest of its lobes, so overlaps make hips. */
export function poolHeight(p: PoolObstacle, x: number, y: number): number {
  let h = 0;
  // Lobes with a negative depth are raised (a pyramid on the pool's floor): they stand on the deepest floor.
  let raised = 0;
  for (const l of p.lobes) if (l.depth >= 0 && !l.sphere && !l.vert) h = Math.min(h, lobeHeight(l, p.profile, x, y));
  // Vert lobes: on the deck side they own the rim (the other lobes' soft edges are flattened next to it,
  // so the wall drops sheer from flat deck). Where they meet another lobe's floor (the entry from the
  // level floor) it's the plain hip: the deeper surface wins, the floor running on until the vert wall
  // drops away below it.
  for (const l of p.lobes) {
    if (l.depth < 0 || l.sphere || !l.vert) continue;
    const { d, cx, cy } = lobeDistance(l, x, y);
    if (d >= l.r + VERT_OWN + 4) continue;
    // 0 on the deck side, 1 where the rim is down at another lobe's floor.
    const { level } = vertRim(p, l, Math.atan2(y - cy, x - cx));
    const t = smooth01(-level / VERT_ENTRY_DROP);
    if (d >= l.r) {
      const own = smooth01((d - l.r - VERT_OWN) / 4);
      h = (1 - t) * h * own + t * h;
      continue;
    }
    // Inside: on the deck side the wall is its own (another lobe's soft edge reaching in would notch
    // its sheer top); at the entry, whichever surface is deeper.
    h = Math.min(h * t, lobeHeight(l, p.profile, x, y));
  }
  // A cradle's ball takes over the bowl's wall in the direction it faces (blending in at its sides).
  for (const l of p.lobes) {
    const b = l.sphere;
    if (!b) continue;
    const dx = x - l.ax;
    const dy = y - l.ay;
    const d = Math.hypot(dx, dy);
    if (d >= l.r) continue;
    const facing = d > 0.01 ? (dx * b.dx + dy * b.dy) / d : 1;
    const edge = Math.cos(b.spread + 0.3);
    const w = d < l.r * 0.35 ? 1 : clamp((facing - edge) / (Math.cos(b.spread) - edge), 0, 1);
    if (w <= 0) continue;
    const hs = Math.min(0, Math.max(-l.depth, b.cz - Math.sqrt(Math.max(0, b.R * b.R - d * d))));
    h += (hs - h) * w;
  }
  // A cradle's fill behind it, on the deck.
  for (const l of p.lobes) {
    if (!l.sphere?.mound) continue;
    const z = moundHeight(l, x, y) * clamp(1 + h / 4, 0, 1);
    if (z > raised) raised = z;
  }
  for (const l of p.lobes) {
    if (l.depth >= 0) continue;
    // A lip rises off the deck and the top of the walls, fading out down into the pool.
    const fade = l.shape === "lip" || l.shape === "plateau" ? clamp(1 + h / LIP_FADE, 0, 1) : 1;
    if (fade > 0) raised = Math.max(raised, lobeHeight(l, p.profile, x, y) * fade);
  }
  return h + raised;
}

/** Inside any of the pool's lobes. */
/** The vert lobe whose steep upper wall (or rim) this is on, if any: the ground drops away fast there, but it's still ground. */
function vertWallAt(x: number, y: number): Lobe | null {
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) {
      if (!l.vert || l.depth <= 0) continue;
      const d = lobeDistance(l, x, y).d;
      if (d < l.r + 1 && d > l.r - l.transition * 0.7) return l;
    }
  }
  return null;
}

/** Inside a vert lobe (the deep end), `margin` in from its rim (negative: that far out past it). */
export function inVertBowl(x: number, y: number, margin = 0): boolean {
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) if (l.vert && l.depth > 0 && lobeDistance(l, x, y).d < l.r - margin) return true;
  }
  return false;
}

export function onVertWall(x: number, y: number, z = -Infinity): boolean {
  if (AIR) {
    const on = airAt(x, y, z);
    if (on && on.top >= heightAt(x, y)) return Math.hypot(on.slope.x, on.slope.y) > 1.5;
  }
  if (vertWallAt(x, y) !== null) return true;
  if (!onCurved(x, y, heightAt(x, y))) return false;
  const g = slopeAt(x, y);
  return Math.hypot(g.x, g.y) > 1.5;
}

/** A hand-made shape is what you're on here (`h`: the height there). */
function onMesh(x: number, y: number, h: number): boolean {
  return MESHES !== null && Math.abs(MESHES.top(x, y) - h) < 0.01;
}

const ANY_ROUND = OBSTACLES.some((o) => (o.kind === "ramp" ? o.round : o.kind === "pool" && o.lobes.some((l) => l.round)));
/** On something whose slope is to be taken as it comes, however steep: a hand-made shape, or an arc of a circle. */
function onCurved(x: number, y: number, h: number): boolean {
  if (onMesh(x, y, h)) return true;
  if (!ANY_ROUND) return false;
  return obstaclesNear(x, y).some((o) => {
    if (o.kind === "ramp") return !!o.round && inside(o, x, y) && Math.abs(rampHeight(o, x, y) - h) < 0.01;
    return o.kind === "pool" && h < -0.01 && o.lobes.some((l) => l.round && lobeDistance(l, x, y).d < l.r);
  });
}

/** On a hand-made shape where it curves up like a transition (a flat bank doesn't). */
function onMeshTransition(x: number, y: number): boolean {
  const h = heightAt(x, y);
  if (!onMesh(x, y, h)) return false;
  const g = slopeAt(x, y);
  const steep = Math.hypot(g.x, g.y);
  if (steep < 0.15) return false;
  const k = 5;
  const [dx, dy] = [(g.x / steep) * k, (g.y / steep) * k];
  // (a lip's far side, flat or falling away, says nothing: look from as far up as there's wall)
  for (const back of [0, k]) {
    const at = (t: number) => heightAt(x + dx * t - (dx / k) * back, y + dy * t - (dy / k) * back);
    if (at(1) + at(-1) - 2 * at(0) > 0.1 * k) return true;
  }
  return false;
}

/** The nearest point of a mesh's edge: how far, how high it is there, and the way from it to (x, y). */
function edgeNear(e: MeshEdge, x: number, y: number): { d: number; top: number; nx: number; ny: number } {
  const dx = e.bx - e.ax;
  const dy = e.by - e.ay;
  const t = clamp(((x - e.ax) * dx + (y - e.ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const [ox, oy] = [x - e.ax - dx * t, y - e.ay - dy * t];
  const d = Math.hypot(ox, oy);
  return { d, top: e.za + (e.zb - e.za) * t, nx: d > 1e-6 ? ox / d : 0, ny: d > 1e-6 ? oy / d : 0 };
}

/** The side of a hand-made shape you're up against, standing above z by more than a step (`ride`: to ride on it, so not a fence). */
function meshWall(x: number, y: number, z: number, reach: number, ride = false): { nx: number; ny: number; d: number; top: number } | null {
  let best: { nx: number; ny: number; d: number; top: number } | null = null;
  if (AIR) {
    for (const e of AIR.edges(x, y)) {
      if ((ride && e.fence) || z >= Math.max(e.za, e.zb) - 3) continue;
      const c = edgeNear(e, x, y);
      if (c.d < 1e-6 || c.d > reach || z >= c.top - 3 || (best && c.d >= best.d) || inwards(e, x, y) || z < airLow(e, c, x, y) - 2 || flushEdge(c, x, y, z)) continue;
      best = c;
    }
  }
  if (!MESHES) return best;
  for (const e of MESHES.edges(x, y)) {
    if (e.lip || z >= Math.max(e.za, e.zb) - 3) continue;
    const c = edgeNear(e, x, y);
    if (c.d < 1e-6 || c.d > reach || z >= c.top - 3 || (best && c.d >= best.d) || flushEdge(c, x, y, z)) continue;
    best = c;
  }
  return best;
}

/** The floor runs up level to that edge from this side: nothing to bump into. */
function flushEdge(c: { d: number; top: number; nx: number; ny: number }, x: number, y: number, z: number): boolean {
  const k = c.d - 0.3;
  return sideFloor(x - c.nx * k, y - c.ny * k, z) >= c.top - 1.5;
}

// --- In the air --------------------------------------------------------------------

/** Less air than this under something and it's taken as standing there: nobody passes. */
const AIR_GAP = 3;
/** How far below its top you still count as on it: more where it's steep, which climbs faster than you move in a step. */
const airReach = (l: AirLayer): number => 4 + Math.min(6, 2 * Math.hypot(l.gx, l.gy));

/** The highest of what's in the air that someone at height z is on (or over). */
function airAt(x: number, y: number, z: number): { top: number; slope: Vec2; layer: AirLayer } | null {
  let best: AirLayer | null = null;
  for (const l of AIR?.layers(x, y) ?? []) if (z >= l.top - airReach(l) && (!best || l.top > best.top)) best = l;
  if (!best) return null;
  const g = Math.hypot(best.gx, best.gy);
  const k = g > MESH_CLIFF ? 0 : Math.min(1, VERT_MAX_SLOPE / (g || 1));
  return { top: best.top, slope: { x: best.gx * k, y: best.gy * k }, layer: best };
}

/** The ground, or what someone at height z rides up in the air there (what's over their head doesn't count). */
function sideFloor(x: number, y: number, z: number): number {
  return Math.max(heightAt(x, y), airAt(x, y, z)?.top ?? -Infinity);
}

const inwards = (e: AirEdge, x: number, y: number): boolean => (x - e.ax) * e.ix + (y - e.ay) * e.iy > 0;

/** How low the solid goes at the nearest point of its edge (c, from edgeNear). */
function airLow(e: AirEdge, c: { d: number; top: number; nx: number; ny: number }, x: number, y: number): number {
  const [px, py] = [x - c.nx * c.d + e.ix * 0.3, y - c.ny * c.d + e.iy * 0.3];
  let low = -Infinity;
  let off = Infinity;
  for (const l of AIR!.layers(px, py)) {
    if (l.part !== e.part || Math.abs(l.top - c.top) >= off) continue;
    off = Math.abs(l.top - c.top);
    low = l.low;
  }
  return low === -Infinity ? c.top - 0.5 : low;
}

/** Something in the air in the way of someone at height z: its side, or no room for them under it. */
function airBlocks(fx: number, fy: number, x: number, y: number, z: number, radius: number): boolean {
  const flush = new Set<number>();
  for (const e of AIR!.edges(x, y)) {
    if (z >= Math.max(e.za, e.zb) - 3) continue;
    const from = edgeNear(e, fx, fy);
    if (from.d < radius + 4 && flushEdge(from, fx, fy, z)) {
      flush.add(e.part);
      continue;
    }
    // (a lip is ridden up to and over, from its own side)
    if (e.lip && inwards(e, fx, fy)) continue;
    const c = edgeNear(e, x, y);
    if (c.d >= radius || z >= c.top - 3 || c.d >= from.d - 1e-6) continue;
    if (z + HEADROOM > airLow(e, c, x, y)) return true;
  }
  const inTheWay = (l: AirLayer) => l.top > z + 3 && l.low < z + HEADROOM;
  const over = AIR!.layers(x, y).filter(inTheWay);
  if (!over.length) return false;
  const before = AIR!.layers(fx, fy);
  return over.some((l) => {
    if (flush.has(l.part)) return false;
    // (riding up it; or somehow in there already: the way out, where there's more room, is free)
    return !before.some((b) => b.part === l.part && (z >= b.top - 3 || (inTheWay(b) && l.low >= b.low)));
  });
}

/** On something in the air where it curves up like a transition (see onMeshTransition). */
function onAirTransition(x: number, y: number, z: number): boolean {
  const on = airAt(x, y, z);
  const steep = on ? Math.hypot(on.slope.x, on.slope.y) : 0;
  if (!on || steep < 0.15) return false;
  const k = 5;
  const [ux, uy] = [on.slope.x / steep, on.slope.y / steep];
  for (const back of [0, k]) {
    const at = (t: number): number => {
      const d = t * k - back;
      let best = NaN;
      for (const l of AIR!.layers(x + ux * d, y + uy * d)) if (l.part === on.layer.part && !(Math.abs(l.top - on.top) >= Math.abs(best - on.top))) best = l.top;
      return best;
    };
    // (NaN past its end: says nothing)
    if (at(1) + at(-1) - 2 * at(0) > 0.1 * k) return true;
  }
  return false;
}

/** Steepest a vert wall reads to the riding physics (enough to pull you back down it, never a "cliff"). */
const VERT_MAX_SLOPE = 4;

export function inPool(p: PoolObstacle, x: number, y: number): boolean {
  return p.lobes.some((l) => l.depth >= 0 && lobeDistance(l, x, y).d < l.r);
}

export function obstacleHeight(o: Obstacle, x: number, y: number): number {
  if (o.kind === "box") return o.h;
  if (o.kind === "bowl") return bowlHeight(o, x, y);
  if (o.kind === "pool") return poolHeight(o, x, y);
  return rampHeight(o, x, y);
}

/** Bottom of an obstacle's walls: the floor, or the pool bottom it stands in. */
export function obstacleFloor(o: Obstacle): number {
  return o.kind === "box" ? (o.floor ?? 0) : o.kind === "ramp" ? Math.min(0, o.base) : o.kind === "bowl" ? Math.min(0, o.base ?? 0) : 0;
}

/** The floor itself: 0, or below it inside a sunken pool. */
/** How far apart (in height) two pools' surfaces blend where they meet. */
const POOL_JOIN = 10;
function smoothMin(a: number, b: number, k: number): number {
  const d = k - Math.abs(a - b);
  return k > 0 && d > 0 ? Math.min(a, b) - (d * d) / (4 * k) : Math.min(a, b);
}

export function terrainAt(x: number, y: number): number {
  let h = 0;
  for (const o of obstaclesNear(x, y)) {
    if (o.kind !== "pool" || !inside(o, x, y)) continue;
    const ph = poolHeight(o, x, y);
    // Where two pools' walls meet (a bank and a curved transition), a smooth minimum: the joint is
    // rounded instead of a crease.
    h = ph > 0 ? Math.max(h, ph) : h < 0 && ph < 0 ? smoothMin(h, ph, Math.min(POOL_JOIN, -h, -ph)) : Math.min(h, ph);
  }
  h += filletHeight(x, y);
  if (MESHES) {
    const top = MESHES.top(x, y);
    if (top > -Infinity && top < 0) h = h > 0 ? h : Math.min(h, top);
  }
  return h;
}

/**
 * Height of the transition round a wallride column's foot here: a quarter circle as high as it is
 * wide, flat out on the floor and straight up where it meets the column (round its corners too).
 */
export function filletHeight(x: number, y: number): number {
  let best = 0;
  for (const o of FILLETS) {
    const H = o.fillet ?? 0;
    if (x < o.x0 - H || x > o.x1 + H || y < o.y0 - H || y > o.y1 + H) continue;
    const d = rectDistance(o, x, y);
    if (d <= 0 || d >= H) continue;
    const z = H - Math.sqrt(Math.max(0, H * H - (H - d) * (H - d)));
    if (z > best) best = z;
  }
  return best;
}

/**
 * The wall you're against, if any: the side of a box that stands taller than you (a column, a
 * wall; not a fence or its posts), within `reach`. `nx, ny` points out of it, `d` is how far you are from it.
 */
export function wallAt(x: number, y: number, z: number, reach: number): { id: string; nx: number; ny: number; d: number; top: number } | null {
  let best: { id: string; nx: number; ny: number; d: number; top: number } | null = null;
  for (const o of obstaclesNear(x, y)) {
    // Fences (chain link) and the steel posts they hang from aren't ridden (you slide along them: see wallSlide).
    if (o.kind !== "box" || o.hidden || o.h < WALL_RIDE_MIN_H || o.side === "fence" || o.side === "steel") continue;
    if (z > o.h - WALL_RIDE_TOP || z < (o.floor ?? 0) - 2) continue;
    const d = rectDistance(o, x, y);
    if (d < -0.5 || d > reach || (best && d >= best.d)) continue;
    const e = 0.2;
    let nx = rectDistance(o, x + e, y) - rectDistance(o, x - e, y);
    let ny = rectDistance(o, x, y + e) - rectDistance(o, x, y - e);
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) continue;
    nx /= l;
    ny /= l;
    best = { id: o.id, nx, ny, d, top: o.h };
  }
  const m = meshWall(x, y, z, reach, true);
  if (m && (!best || m.d < best.d) && z <= m.top - WALL_RIDE_TOP && m.top - Math.min(heightAt(x, y), heightAt(x + m.nx * 20, y + m.ny * 20)) >= WALL_RIDE_MIN_H) best = { id: "malla", ...m };
  return best;
}
/**
 * Which way the side of whatever box you're up against faces (a fence, a wall, a column), if one is
 * within `reach` and stands above you: so a glancing hit slides you along it instead of stopping you.
 */
export function wallSlide(x: number, y: number, z: number, reach: number): { nx: number; ny: number } | null {
  let best: { nx: number; ny: number; d: number } | null = null;
  for (const o of obstaclesNear(x, y)) {
    if (o.kind !== "box" || o.hidden || z >= o.h - 3 || z < (o.floor ?? 0) - 2) continue;
    const d = rectDistance(o, x, y);
    if (d < -1 || d > reach || (best && d >= best.d)) continue;
    const e = 0.2;
    const nx = rectDistance(o, x + e, y) - rectDistance(o, x - e, y);
    const ny = rectDistance(o, x, y + e) - rectDistance(o, x, y - e);
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) continue;
    best = { nx: nx / l, ny: ny / l, d };
  }
  // A concrete hubba's sides (they run every which way: an axis-by-axis slide stops you dead against one).
  for (const b of HUBBA_BLOCKS) {
    if (x < b.x0 - reach || x > b.x1 + reach || y < b.y0 - reach || y > b.y1 + reach) continue;
    const t = clamp(((x - b.rail.ax) * b.dx + (y - b.rail.ay) * b.dy) / b.len2, 0, 1);
    const top = railHeightAt(b.rail, b.rail.ax + b.dx * t, b.rail.ay + b.dy * t);
    if (z >= top - 3) continue;
    const len = Math.sqrt(b.len2);
    const along = ((x - b.rail.ax) * b.dx + (y - b.rail.ay) * b.dy) / len;
    const cross = ((x - b.rail.ax) * b.dy - (y - b.rail.ay) * b.dx) / len;
    // Distance out of the block (its sides, or its square ends) and the outward normal there.
    const ux = b.dx / len, uy = b.dy / len;
    const outSide = Math.abs(cross) - b.half;
    const outEnd = Math.max(-along, along - len);
    let nx: number, ny: number, d: number;
    if (outSide >= outEnd) {
      const sg = cross >= 0 ? 1 : -1;
      nx = uy * sg; ny = -ux * sg; d = outSide;
    } else {
      const sg = along > len / 2 ? 1 : -1;
      nx = ux * sg; ny = uy * sg; d = outEnd;
    }
    if (d < -1 || d > reach || (best && d >= best.d)) continue;
    best = { nx, ny, d };
  }
  const m = meshWall(x, y, z, reach);
  if (m && (!best || m.d < best.d)) best = m;
  return best;
}

/** Walls lower than this (a ledge, a step) aren't wallrides: you ollie onto them. */
const WALL_RIDE_MIN_H = 24;
/** You can ride a wall up to this far below its top. */
const WALL_RIDE_TOP = 6;

/** The sunken pool you're in (curved ones only: banks are just slopes), if any. */
/** On a bank (a pool with straight sloped sides, like the piletones, or a bump): a ramp, not a wall. */
export function onBank(x: number, y: number): boolean {
  for (const o of obstaclesNear(x, y)) {
    if (o.kind === "pool" && o.profile === "bank" && inside(o, x, y) && poolHeight(o, x, y) < -0.01) return true;
  }
  return false;
}

export function poolAt(x: number, y: number): PoolObstacle | null {
  for (const o of obstaclesNear(x, y)) {
    if (o.kind === "pool" && o.profile === "curve" && inside(o, x, y) && inPool(o, x, y)) return o;
  }
  return null;
}

/** Uphill unit vector of a ramp. */
function rampUphill(r: RampObstacle): Vec2 {
  if (r.up) return r.up;
  switch (r.dir) {
    case "n":
      return { x: 0, y: -1 };
    case "s":
      return { x: 0, y: 1 };
    case "w":
      return { x: -1, y: 0 };
    case "e":
      return { x: 1, y: 0 };
  }
}

/** Ground height under a point: the floor, a box top or a ramp surface. Past the map's end counts as a wall. */
export function heightAt(x: number, y: number): number {
  if (pastEdge(x, y)) return WALL_H;
  // Pools carve the floor; everything else stands on whatever is there.
  let h = terrainAt(x, y);
  for (const o of obstaclesNear(x, y)) {
    if (o.kind === "pool" || !inside(o, x, y)) continue;
    const top = obstacleHeight(o, x, y);
    // A round bowl/mound is flat floor in the corners of its square: that must not fill in a pool next to it.
    if (o.kind === "bowl" && Math.hypot(x - o.cx, y - o.cy) >= o.outer) continue;
    h = Math.max(h, top);
  }
  const made = MESHES ? MESHES.top(x, y) : -Infinity;
  if (made > h && made >= 0) h = made;
  // Concrete hubbas are solid blocks: their top is floor you ride up onto (one that comes up out of the
  // deck like a ramp included), not something you pass through.
  h = Math.max(h, hubbaTopAt(x, y));
  // What's in the air counts only where it comes down to the ground.
  if (AIR) for (const l of AIR.layers(x, y)) if (l.low <= h + AIR_GAP && l.top > h) h = l.top;
  return h;
}



/** Surface gradient (dh/dx, dh/dy) from central differences. */
export function slopeAt(x: number, y: number): Vec2 {
  // Vert walls: straight up the wall (radially), measured close in, capped: steep is real there, not a box edge.
  const v = vertWallAt(x, y);
  if (v) {
    const c = lobeDistance(v, x, y);
    if (c.d > 0.01) {
      const ox = (x - c.cx) / c.d;
      const oy = (y - c.cy) / c.d;
      const k = 0.25;
      const g = clamp((heightAt(x + ox * k, y + oy * k) - heightAt(x - ox * k, y - oy * k)) / (2 * k), -VERT_MAX_SLOPE, VERT_MAX_SLOPE);
      return { x: ox * g, y: oy * g };
    }
  }
  const e = 1;
  const h = heightAt(x, y);
  // One-sided differences, keeping the gentler one (zero if they disagree): a step or the edge
  // of a box beside you is not a slope, but a smooth ramp or curve reads the same either way.
  const minmod = (a: number, b: number) => (a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b);
  const hx = minmod((heightAt(x + e, y) - h) / e, (h - heightAt(x - e, y)) / e);
  const hy = minmod((heightAt(x, y + e) - h) / e, (h - heightAt(x, y - e)) / e);
  // A hand-made shape's faces are as steep as they were modelled, up to where they count as walls.
  if ((Math.abs(hx) > 2.5 || Math.abs(hy) > 2.5) && onCurved(x, y, h)) {
    const g = Math.hypot(hx, hy);
    const k = g > MESH_CLIFF ? 0 : Math.min(1, VERT_MAX_SLOPE / g);
    return { x: hx * k, y: hy * k };
  }
  // Box edges look like cliffs to a finite difference; only ramps have real slopes.
  return { x: Math.abs(hx) > 2.5 ? 0 : hx, y: Math.abs(hy) > 2.5 ? 0 : hy };
}

/** On a dish towel: slow. */
export function isSlow(x: number, y: number): boolean {
  return TOWEL_ZONES.some((zone) => inside(zone, x, y));
}

/**
 * Can you move from (fx, fy) into (x, y) at height z? Boxes block unless you
 * clear their top; ramps can only be entered from their low edge unless you
 * are above the surface. Rails block at ankle height.
 */
/** Is the ground just outside this box, toward (x, y), level with its top? (a ramp running up to it) */
function flushSide(o: { x0: number; y0: number; x1: number; y1: number; h: number }, x: number, y: number, z: number): boolean {
  const px = clamp(x, o.x0, o.x1);
  const py = clamp(y, o.y0, o.y1);
  const d = Math.hypot(x - px, y - py);
  if (d < 1e-6) return false;
  return sideFloor(px + ((x - px) / d) * 0.6, py + ((y - py) / d) * 0.6, z) >= o.h - 1.5;
}

/** A ramp's side or back in the way (coming at it from outside: see isBlocked). */
function rampBlocks(o: RampObstacle, fx: number, fy: number, x: number, y: number, z: number, radius: number): boolean {
  // A ramp sitting on something can't be climbed into from below its base.
  if (z < (o.onFloor ? terrainAt(x, y) : o.base) - 3) return true;
  if (enteredFromLowEdge(o, fx, fy, radius)) return false;
  if (o.up) return z < rampHeight(o, x, y) - 3;
  return z < rampHeight(o, clamp(x, o.x0, o.x1 - 0.01), clamp(y, o.y0, o.y1 - 0.01)) - 3;
}

export function isBlocked(fx: number, fy: number, x: number, y: number, z: number, radius = 3): boolean {
  if (pastEdge(x, y) || deckBlocks(fx, fy, x, y, z) || (AIR && airBlocks(fx, fy, x, y, z, radius))) return true;
  for (const o of obstaclesNear(x, y)) {
    // Bowls and pools are smooth all the way round: you just roll over them.
    if (o.kind === "bowl" || o.kind === "pool") continue;
    const to = rectDistance(o, x, y);
    if (to >= radius) continue;
    const from = rectDistance(o, fx, fy);
    // Already on it (riding a box top or a ramp), or moving along / away from its side: free.
    // (Skipping only when the start was within the padding let a rider grazing a
    // column slip into it and get thrown up onto its top.)
    if (from < 0 || to >= from - 1e-6) continue;
    if (o.kind === "box") {
      if (z >= o.h - 3) continue;
      // A box whose side is met flush by the top of a ramp (a quarter with a deck behind it):
      // that side is the ramp's lip, not a wall. Only climbing into the box itself from below blocks.
      if (to >= 0 && flushSide(o, x, y, z)) continue;
      return true;
    }
    if (rampBlocks(o, fx, fy, x, y, z, radius)) return true;
  }
  // Where a hand-made shape stops or drops sheer.
  if (MESHES) {
    for (const e of MESHES.edges(x, y)) {
      if (e.lip || z >= Math.max(e.za, e.zb) - 3) continue;
      const c = edgeNear(e, x, y);
      if (c.d >= radius || z >= c.top - 3) continue;
      if (c.d < edgeNear(e, fx, fy).d - 1e-6 && !flushEdge(edgeNear(e, fx, fy), fx, fy, z)) return true;
    }
  }
  for (const rail of RAILS) {
    if (rail.material === "concrete") continue;
    if (z >= railHeightAt(rail, x, y) - 2 || (rail.foot !== undefined && z + HEADROOM < rail.foot)) continue;
    const before = distanceToRail(rail, fx, fy);
    const after = distanceToRail(rail, x, y);
    if (after < Math.max(3, (rail.bar?.w ?? 0) / 2 + 0.5) && after < before) return true;
  }
  // A concrete hubba is a block: a step up onto it you can roll (its low end, coming up out of the deck),
  // a face you can't; riding along its top onto the next piece is fine.
  for (const b of HUBBA_BLOCKS) {
    const top = hubbaTop(b, x, y, 0.5);
    if (top === null || z >= top - 3) continue;
    if (hubbaTopAt(fx, fy) >= top - 3) continue;
    // Already inside this block (shouldn't happen, but never leave you trapped in one): let you out.
    if (hubbaTop(b, fx, fy, -1) !== null) continue;
    return true;
  }
  return false;
}

/** Whether a chain-link fence stands between two points of the floor (the camera's behind it). */
export function fenceBetween(ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
  for (let i = 0; i <= n; i++) {
    const x = ax + ((bx - ax) * i) / n;
    const y = ay + ((by - ay) * i) / n;
    for (const o of FENCES) if (rectDistance(o, x, y) < 1.5) return true;
  }
  return false;
}

/** The top of a hubba block at (x, y), or null outside it (`pad`: a little wider, for collisions). */
function hubbaTop(b: (typeof HUBBA_BLOCKS)[number], x: number, y: number, pad = 0): number | null {
  if (x < b.x0 - pad || x > b.x1 + pad || y < b.y0 - pad || y > b.y1 + pad) return null;
  const t = ((x - b.rail.ax) * b.dx + (y - b.rail.ay) * b.dy) / b.len2;
  if (t < 0 || t > 1) return null;
  const side = Math.abs((x - b.rail.ax) * b.dy - (y - b.rail.ay) * b.dx) / Math.sqrt(b.len2);
  return side <= b.half + pad ? railHeightAt(b.rail, x, y) : null;
}

/**
 * Inside a hubba block, below its top (you can't be: it's solid)? Where to put you back out: just past its
 * nearest side or end, with that side's outward normal. Null when you're clear of every hubba.
 */
export function hubbaEscape(x: number, y: number, z: number): { x: number; y: number; nx: number; ny: number } | null {
  for (const b of HUBBA_BLOCKS) {
    if (x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1) continue;
    const len = Math.sqrt(b.len2);
    const along = ((x - b.rail.ax) * b.dx + (y - b.rail.ay) * b.dy) / len;
    const cross = ((x - b.rail.ax) * b.dy - (y - b.rail.ay) * b.dx) / len;
    if (along <= 0 || along >= len || Math.abs(cross) >= b.half) continue;
    const top = railHeightAt(b.rail, b.rail.ax + (b.dx * along) / len, b.rail.ay + (b.dy * along) / len);
    if (z >= top - 3) continue;
    const ux = b.dx / len, uy = b.dy / len;
    const sideIn = b.half - Math.abs(cross);
    const endIn = Math.min(along, len - along);
    const OUT = 0.6;
    if (sideIn <= endIn) {
      const sg = cross >= 0 ? 1 : -1;
      const nx = uy * sg, ny = -ux * sg;
      return { x: x + nx * (sideIn + OUT), y: y + ny * (sideIn + OUT), nx, ny };
    }
    const sg = along > len / 2 ? 1 : -1;
    const nx = ux * sg, ny = uy * sg;
    return { x: x + nx * (endIn + OUT), y: y + ny * (endIn + OUT), nx, ny };
  }
  return null;
}

/** The highest hubba top at (x, y) (-Infinity off every hubba). */
function hubbaTopAt(x: number, y: number): number {
  let h = -Infinity;
  for (const b of HUBBA_BLOCKS) {
    const top = hubbaTop(b, x, y);
    if (top !== null) h = Math.max(h, top);
  }
  return h;
}

function distanceToRail(rail: Rail, x: number, y: number): number {
  const dx = rail.bx - rail.ax;
  const dy = rail.by - rail.ay;
  const len = dx * dx + dy * dy;
  const u = clamp(((x - rail.ax) * dx + (y - rail.ay) * dy) / len, 0, 1);
  return Math.hypot(x - (rail.ax + dx * u), y - (rail.ay + dy * u));
}

function enteredFromLowEdge(r: RampObstacle, fx: number, fy: number, radius: number): boolean {
  if (r.up) {
    const { off, half } = rampAcross(r, fx, fy);
    return rampAxis(r, fx, fy).s <= 0 && off < half + radius;
  }
  const withinX = fx >= r.x0 - radius && fx < r.x1 + radius;
  const withinY = fy >= r.y0 - radius && fy < r.y1 + radius;
  switch (r.dir) {
    case "n":
      return fy >= r.y1 && withinX;
    case "s":
      return fy < r.y0 && withinX;
    case "w":
      return fx >= r.x1 && withinY;
    case "e":
      return fx < r.x0 && withinY;
  }
}

function line(id: string, kind: GrindKind, ax: number, ay: number, bx: number, by: number, h: number, rampDir?: RampDir, hb = h): GrindLine {
  const length = Math.hypot(bx - ax, by - ay);
  return { id, kind, ax, ay, bx, by, h, hb, length, dx: (bx - ax) / length, dy: (by - ay) / length, rampDir, bar: kind !== "ledge" };
}

/** Height of a grind line `along` units from its a end. */
export function lineHeight(l: GrindLine, along: number): number {
  return l.h + ((l.hb - l.h) * clamp(along / (l.length || 1), 0, 1));
}

/** Height of a rail over the point of it nearest to (x, y). */
function railHeightAt(rail: Rail, x: number, y: number): number {
  const hb = rail.hb ?? rail.h;
  if (hb === rail.h) return rail.h;
  const dx = rail.bx - rail.ax;
  const dy = rail.by - rail.ay;
  const t = clamp(((x - rail.ax) * dx + (y - rail.ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return rail.h + (hb - rail.h) * t;
}

const RIM_SEGMENTS = 28;

/** A bowl rim as a closed chain of short coping segments, so a grind follows it all the way round. */
function rimLines(b: BowlObstacle): GrindLine[] {
  const id = (i: number) => `${b.id}-rim-${(i + RIM_SEGMENTS) % RIM_SEGMENTS}`;
  const at = (i: number) => {
    const a = (i / RIM_SEGMENTS) * Math.PI * 2;
    return { x: b.cx + Math.cos(a) * b.rim, y: b.cy + Math.sin(a) * b.rim };
  };
  return Array.from({ length: RIM_SEGMENTS }, (_, i) => {
    const p = at(i);
    const q = at(i + 1);
    const mid = ((i + 0.5) / RIM_SEGMENTS) * Math.PI * 2;
    // A mound standing in a pool: its rim is that high above the pool's floor.
    return { ...line(id(i), "coping", p.x, p.y, q.x, q.y, (b.base ?? 0) + b.h), next: id(i + 1), prev: id(i - 1), bar: true, out: { x: Math.cos(mid), y: Math.sin(mid) }, bowlId: b.id };
  });
}

function copingLine(r: RampObstacle): GrindLine {
  const l = { ...copingSegment(r), ...(r.finish && { finish: r.finish, bar: r.finish === "coping" }) };
  if (!r.wall) return l;
  // The wall stops you a body-width short of the top: the wall ride starts there.
  const up = rampUphill(r);
  const k = 4;
  return { ...l, ax: l.ax - up.x * k, ay: l.ay - up.y * k, bx: l.bx - up.x * k, by: l.by - up.y * k, wall: true, bar: false };
}

function copingSegment(r: RampObstacle): GrindLine {
  const id = `${r.id}-coping`;
  if (r.up && r.quad) {
    const [b, c] = [r.quad[2]!, r.quad[3]!];
    const k = r.deck;
    return line(id, "coping", b.x - r.up.x * k, b.y - r.up.y * k, c.x - r.up.x * k, c.y - r.up.y * k, r.h, r.dir);
  }
  switch (r.dir) {
    case "n":
      return line(id, "coping", r.x0, r.y0 + r.deck, r.x1, r.y0 + r.deck, r.h, r.dir);
    case "s":
      return line(id, "coping", r.x0, r.y1 - r.deck, r.x1, r.y1 - r.deck, r.h, r.dir);
    case "w":
      return line(id, "coping", r.x0 + r.deck, r.y0, r.x0 + r.deck, r.y1, r.h, r.dir);
    case "e":
      return line(id, "coping", r.x1 - r.deck, r.y0, r.x1 - r.deck, r.y1, r.h, r.dir);
  }
}

/** Points around a lobe's outline, counter-clockwise, about `step` apart. */
function lobeOutline(l: Lobe, step: number): Array<{ x: number; y: number }> {
  if (l.poly) {
    // The polygon walked at about `step` spacing (long edges split, dense runs thinned).
    const pts: Array<{ x: number; y: number }> = [];
    let carried = step;
    for (let i = 0; i < l.poly.length; i++) {
      const a = l.poly[i]!;
      const b = l.poly[(i + 1) % l.poly.length]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      let t = step - carried;
      while (t < len) {
        const u = len > 0 ? t / len : 0;
        pts.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
        t += step;
      }
      carried = len - (t - step);
    }
    return pts;
  }
  const dx = l.bx - l.ax;
  const dy = l.by - l.ay;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const arcSteps = Math.max(6, Math.round((Math.PI * l.r) / step));
  const points: Array<{ x: number; y: number }> = [];
  if (len < 0.01) {
    const n = arcSteps * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      points.push({ x: l.ax + Math.cos(a) * l.r, y: l.ay + Math.sin(a) * l.r });
    }
    return points;
  }
  const side = Math.max(1, Math.round(len / step));
  // Around the b end, back along one side, around the a end, along the other side.
  for (let i = 0; i < arcSteps; i++) {
    const a = angle - Math.PI / 2 + (i / arcSteps) * Math.PI;
    points.push({ x: l.bx + Math.cos(a) * l.r, y: l.by + Math.sin(a) * l.r });
  }
  for (let i = 0; i < side; i++) {
    const t = i / side;
    const a = angle + Math.PI / 2;
    points.push({ x: l.bx - dx * t + Math.cos(a) * l.r, y: l.by - dy * t + Math.sin(a) * l.r });
  }
  for (let i = 0; i < arcSteps; i++) {
    const a = angle + Math.PI / 2 + (i / arcSteps) * Math.PI;
    points.push({ x: l.ax + Math.cos(a) * l.r, y: l.ay + Math.sin(a) * l.r });
  }
  for (let i = 0; i < side; i++) {
    const t = i / side;
    const a = angle - Math.PI / 2;
    points.push({ x: l.ax + dx * t + Math.cos(a) * l.r, y: l.ay + dy * t + Math.sin(a) * l.r });
  }
  return points;
}

/** Outline polygon of each lobe, for drawing (the pool is their union). */
export function poolOutlines(p: PoolObstacle, step = 10): Array<Array<{ x: number; y: number }>> {
  return p.lobes.map((l) => lobeOutline(l, step));
}

/** Something standing over a pool's rim here, above where its coping would run. */
function rimBlocked(p: PoolObstacle, x: number, y: number): boolean {
  // (A lip the coping itself runs over, like the crail's hump, doesn't count: the coping is up on it.)
  if (poolHeight(p, x, y) > lipTop(p, x, y) + RIM_CLEAR) return true;
  for (const o of OBSTACLES) {
    if (o.kind === "pool" || (o.kind === "box" && (o.hidden || o.top === "fence"))) continue;
    if (inside(o, x, y) && obstacleHeight(o, x, y) > RIM_CLEAR) return true;
  }
  return false;
}
/** How high something over a rim can be before the coping there gives way to it. */
const RIM_CLEAR = 4;

/**
 * Coping around a pool: each lobe's outline, minus the parts inside another
 * lobe (where they merge into hips), as chained segments.
 */
function poolCoping(p: PoolObstacle): GrindLine[] {
  const lines: GrindLine[] = [];
  const lipped = p.lobes.some((l) => l.shape === "lip" || l.shape === "plateau");
  p.lobes.forEach((l, li) => {
    if (l.depth < 0) {
      if (l.coping) lines.push(...raisedRim(p, l, li));
      return;
    }
    if (l.tunnel || l.sphere || l.noCoping || !p.coping) return;
    const pts = lobeOutline(l, 5);
    const n = pts.length;
    const keep = pts.map((a, i) => {
      const b = pts[(i + 1) % n] ?? a;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (p.bare?.some((z) => Math.hypot(mx - z.x, my - z.y) < z.r)) return false;
      // No coping where a full pipe's shell rises out of the rim.
      if (TUBES.some((t) => segmentDistance(mx, my, t.ax, t.ay, t.bx, t.by) <= t.r + 3)) return false;
      // Nor where something stands over the rim (a column, a box, a volcano's ramp): you'd grind through it.
      if (rimBlocked(p, mx, my) || rimBlocked(p, a.x, a.y) || rimBlocked(p, b.x, b.y)) return false;
      if (SHELLS.some((sh) => (sh.kind === "pipe" ? !sh.bridge && segmentDistance(mx, my, sh.ax, sh.ay, sh.bx, sh.by) <= sh.r + 3 : underHood(sh, mx, my)))) return false;
      // A vert lobe owns its rim on the deck side: other lobes' outlines there give way to its own.
      if (!l.vert && p.lobes.some((v) => v.vert && v.depth > 0 && lobeDistance(v, mx, my).d < v.r + VERT_OWN)) return false;
      if (l.vert) {
        const c = lobeDistance(l, mx, my);
        const k = c.d > 0.01 ? (l.r + VERT_OWN + 0.5) / c.d : 0;
        return poolHeight(p, c.cx + (mx - c.cx) * k, c.cy + (my - c.cy) * k) > -1;
      }
      return p.lobes.every((other, oi) => oi === li || other.depth < 0 || other.tunnel || other.sphere || lobeDistance(other, mx, my).d > other.r + 1);
    });
    const allKept = keep.every(Boolean);
    const id = (i: number) => `${p.id}-coping-${li}-${(i + n) % n}`;
    pts.forEach((a, i) => {
      if (!keep[i]) return;
      const b = pts[(i + 1) % n] ?? a;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const c = lobeDistance(l, mx, my);
      const out = { x: (mx - c.cx) / (c.d || 1), y: (my - c.cy) / (c.d || 1) };
      const next = allKept || keep[(i + 1) % n] ? id(i + 1) : undefined;
      const prev = allKept || keep[(i - 1 + n) % n] ? id(i - 1) : undefined;
      // On the deck just outside: 0, or the top of a lip (the crail's hump) the coping runs over.
      // On the deck just outside: 0, the top of a lip (the crail's hump) the coping runs over,
      // or lower where the deck itself steps down (a corner set lower than the rest).
      const ha = (lipped ? lipTop(p, a.x, a.y) : 0) + deckDrop(p, a.x + out.x * 2, a.y + out.y * 2);
      const hb = (lipped ? lipTop(p, b.x, b.y) : 0) + deckDrop(p, b.x + out.x * 2, b.y + out.y * 2);
      // Round a deep end the rim is pool coping (concrete blocks), not a steel bar.
      const pool = p.lobes.some((d) => d.poolRim && lobeDistance(d, mx, my).d < d.r + 14);
      lines.push({ ...line(id(i), "coping", a.x, a.y, b.x, b.y, ha, undefined, hb), next, prev, bar: !pool, pool, out, bowlId: p.id });
    });
  });
  return withoutMouthStubs(lines);
}

/** A coping piece shorter than this beside a tube's mouth is a leftover: cut off on both sides, too short to grind. */
const MOUTH_STUB = 30;
/** A single loose block anywhere (where two bowls' rims meet) goes too. */
const LONE_STUB = 8;

/** The rims without the loose bits of coping left between lobes and at either side of a full pipe's mouths. */
function withoutMouthStubs(lines: GrindLine[]): GrindLine[] {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const drop = new Set<string>();
  const byMouth = (x: number, y: number) =>
    SHELLS.some((sh) => sh.kind === "pipe" && !sh.bridge && (Math.hypot(x - sh.ax, y - sh.ay) < sh.r + 20 || Math.hypot(x - sh.bx, y - sh.by) < sh.r + 20));
  for (const start of lines) {
    if (start.kind !== "coping" || start.prev) continue;
    const chain: GrindLine[] = [];
    for (let l: GrindLine | undefined = start; l; l = l.next ? byId.get(l.next) : undefined) chain.push(l);
    const end = chain[chain.length - 1]!;
    const length = chain.reduce((a, l) => a + l.length, 0);
    if (length < LONE_STUB || (length < MOUTH_STUB && (byMouth(start.ax, start.ay) || byMouth(end.bx, end.by)))) for (const l of chain) drop.add(l.id);
  }
  return lines.filter((l) => !drop.has(l.id));
}

/** The edges marked on a hand-made shape, each run a chain. */
function meshLines(m: FreeMesh): GrindLine[] {
  return m.lines.flatMap((l, k) => {
    const n = l.pts.length - 1;
    const id = (i: number) => `${m.id}-${l.kind}-${k}-${(i + n) % n}`;
    return Array.from({ length: n }, (_, i) => {
      const [a, b, out] = [l.pts[i]!, l.pts[i + 1]!, l.out?.[i]];
      const next = i < n - 1 || (l.closed && n > 2) ? id(i + 1) : undefined;
      const prev = i > 0 || (l.closed && n > 2) ? id(i - 1) : undefined;
      const finish = l.finish?.[i] ?? (l.kind === "coping" ? "coping" : m.metal ? "metal" : undefined);
      return { ...line(id(i), l.kind, a[0], a[1], b[0], b[1], a[2], undefined, b[2]), next, prev, out: out ? { x: out[0], y: out[1] } : undefined, onDeck: !!m.air, bar: finish === "coping", finish };
    });
  });
}

function buildGrindLines(): GrindLine[] {
  const lines: GrindLine[] = (ACTIVE_MAP.meshes ?? []).flatMap(meshLines);
  for (const o of OBSTACLES) {
    if (o.kind === "box" && o.grindable && o.quad) {
      o.quad.forEach((a, i) => {
        const b = o.quad![(i + 1) % o.quad!.length]!;
        lines.push(line(`${o.id}-${i}`, "ledge", a.x, a.y, b.x, b.y, o.h));
      });
    } else if (o.kind === "box" && o.grindable) {
      lines.push(line(`${o.id}-n`, "ledge", o.x0, o.y0, o.x1, o.y0, o.h));
      lines.push(line(`${o.id}-s`, "ledge", o.x0, o.y1, o.x1, o.y1, o.h));
      lines.push(line(`${o.id}-w`, "ledge", o.x0, o.y0, o.x0, o.y1, o.h));
      lines.push(line(`${o.id}-e`, "ledge", o.x1, o.y0, o.x1, o.y1, o.h));
    } else if (o.kind === "ramp" && o.curve === "quarter") {
      lines.push({ ...copingLine(o), out: rampUphill(o) });
    } else if (o.kind === "bowl" && o.deck > 0) {
      lines.push(...rimLines(o));
    } else if (o.kind === "pool" && (o.coping || o.lobes.some((l) => l.coping))) {
      lines.push(...poolCoping(o));
    }
  }
  for (const r of DECK_RAMPS) if (r.curve === "quarter") lines.push({ ...copingLine(r), out: rampUphill(r), onDeck: true });
  // Steel and wooden rails: one bar down the middle. Concrete hubbas: a ledge along each top edge (you
  // grind and slide their corners, like a box's), half their width out either side.
  const railLines = RAILS.flatMap((rail) => {
    const hb = rail.hb ?? rail.h;
    if (rail.material !== "concrete") return [{ ...line(rail.id, "rail", rail.ax, rail.ay, rail.bx, rail.by, rail.h, undefined, hb), bar: true }];
    const len = Math.hypot(rail.bx - rail.ax, rail.by - rail.ay) || 1;
    const half = (rail.width ?? CONCRETE_HUBBA_W) / 2;
    const nx = (-(rail.by - rail.ay) / len) * half;
    const ny = ((rail.bx - rail.ax) / len) * half;
    return [1, -1].map((s) => line(`${rail.id}-${s > 0 ? "l" : "r"}`, "ledge", rail.ax + nx * s, rail.ay + ny * s, rail.bx + nx * s, rail.by + ny * s, rail.h, undefined, hb));
  });
  // Rails that end where another starts (a hubba up a bank, across, and down) grind straight through
  // (a hubba's edges where it turns don't quite meet: they're half its width out).
  for (const a of railLines) {
    for (const b of railLines) {
      const gap = a.kind === "ledge" ? 4 : 0.5;
      if (a !== b && a.kind === b.kind && Math.hypot(a.bx - b.ax, a.by - b.ay) < gap && Math.abs(a.hb - b.h) < 0.5) {
        a.next = b.id;
        b.prev = a.id;
      }
    }
  }
  lines.push(...railLines);
  return lines;
}

export const GRIND_LINES: readonly GrindLine[] = buildGrindLines();
export const GRIND_LINE_BY_ID: ReadonlyMap<string, GrindLine> = new Map(GRIND_LINES.map((l) => [l.id, l]));

/** Is this point inside the obstacle that owns a coping line (used to drop back into the ramp)? */
export function rampForCoping(lineId: string): RampObstacle | null {
  const found = OBSTACLES.find((o) => o.kind === "ramp" && `${o.id}-coping` === lineId);
  return found && found.kind === "ramp" ? found : null;
}

/** How far in from its ends a pipe starts at height z (its mouths lean in over the deck). */
export function pipeInset(sh: { lean?: number }, z: number): number {
  return (sh.lean ?? 0) * Math.max(0, z);
}

const deckTop = (d: Deck, x: number): number => d.h0 + (d.h1 - d.h0) * clamp((x - d.x0) / (d.x1 - d.x0 || 1), 0, 1);
const nearDecks = (x: number, y: number): boolean => x > DECK_BOUNDS.x0 && x < DECK_BOUNDS.x1 && y > DECK_BOUNDS.y0 && y < DECK_BOUNDS.y1;

/** The deck someone at height z is on (or over): the highest one there, null if none or the ground is higher. */
export function deckAt(x: number, y: number, z: number): { top: number; slope: Vec2 } | null {
  let best: { top: number; slope: Vec2 } | null = AIR ? airAt(x, y, z) : null;
  if (!nearDecks(x, y)) return best && best.top >= heightAt(x, y) ? best : null;
  for (const d of DECKS) {
    if (x < d.x0 || x > d.x1 || y < d.y0 || y > d.y1) continue;
    const top = deckTop(d, x);
    if (z >= top - DECK_REACH && (!best || top > best.top)) best = { top, slope: { x: (d.h1 - d.h0) / (d.x1 - d.x0 || 1), y: 0 } };
  }
  for (const r of DECK_RAMPS) {
    if (!inside(r, x, y)) continue;
    const top = rampHeight(r, x, y);
    if (z >= top - DECK_RAMP_REACH && (!best || top > best.top)) best = { top, slope: rampSlope(r, x, y) };
  }
  return best && best.top >= heightAt(x, y) ? best : null;
}

/** The underside of the lowest deck over someone at height z (Infinity: open air). */
function deckOver(x: number, y: number, z: number, pad = 0): number {
  let under = Infinity;
  for (const d of DECKS) {
    if (x < d.x0 - pad || x > d.x1 + pad || y < d.y0 - pad || y > d.y1 + pad) continue;
    const top = deckTop(d, x);
    if (z < top - DECK_REACH) under = Math.min(under, top - DECK_THICK);
  }
  return under;
}

/** How high someone at height z can go before their head meets a deck. */
export function ceilingAt(x: number, y: number, z: number): number {
  let under = nearDecks(x, y) ? deckOver(x, y, z) : Infinity;
  if (AIR) for (const l of AIR.layers(x, y)) if (z < l.top - airReach(l) && l.low > z) under = Math.min(under, l.low);
  return under - HEADROOM;
}

/** How far out from a deck's edge, or from a railing, it stops you. */
const DECK_PAD = 2;

/** In the way of someone at height z: a railing round the level they're on, or a deck with no room for them under it. */
function deckBlocks(fx: number, fy: number, x: number, y: number, z: number): boolean {
  if (!nearDecks(x, y)) return false;
  const under = deckOver(x, y, z, DECK_PAD);
  if (under < z + HEADROOM) {
    // (somehow in there already: the way out, where there's more room, is free)
    const before = deckOver(fx, fy, z, DECK_PAD);
    if (before >= z + HEADROOM || under < before) return true;
  }
  for (const r of DECK_RAMPS) {
    // (from below the deck it isn't there)
    if (z < r.base - 3) continue;
    const to = rectDistance(r, x, y);
    const from = rectDistance(r, fx, fy);
    if (to < 3 && from >= 0 && to < from - 1e-6 && rampBlocks(r, fx, fy, x, y, z, 3)) return true;
  }
  for (const r of DECK_RAILS) {
    const after = segmentDistance(x, y, r.ax, r.ay, r.bx, r.by);
    if (after >= DECK_PAD || after >= segmentDistance(fx, fy, r.ax, r.ay, r.bx, r.by)) continue;
    const len2 = (r.bx - r.ax) ** 2 + (r.by - r.ay) ** 2 || 1;
    const t = clamp(((x - r.ax) * (r.bx - r.ax) + (y - r.ay) * (r.by - r.ay)) / len2, 0, 1);
    const base = r.za + (r.zb - r.za) * t;
    if (z >= base - 3 && z < base + r.h - 3) return true;
  }
  return false;
}

/** The slope under someone at height z: a deck's, or the ground's. */
export function floorSlope(x: number, y: number, z: number): Vec2 {
  const deck = deckAt(x, y, z);
  return deck ? deck.slope : slopeAt(x, y);
}

/** On a curved transition at height z: a ramp's up on the entrepiso, or the ground's (onTransition). */
export function transitionAt(x: number, y: number, z: number): boolean {
  return deckAt(x, y, z) ? DECK_RAMPS.some((r) => r.curve === "quarter" && inside(r, x, y)) || (AIR !== null && onAirTransition(x, y, z)) : onTransition(x, y);
}

/** How far above a shell's outside a rider still counts as on it (it's 3 thick: never reached from inside). */
const ROOF_REACH = 2.5;

/**
 * The tops of the shells seen from outside (the tube, the crail's arch, the cradle's hood): solid to
 * land and ride on. The heightfield under them is the floor inside, so these only count for someone
 * at or above them (z): the highest one there, or -Infinity. The entrepiso's deck and stairs, the same.
 */
export function roofAt(x: number, y: number, z: number): number {
  let best = deckAt(x, y, z)?.top ?? -Infinity;
  for (const sh of SHELLS) {
    let top = -Infinity;
    if (sh.kind === "pipe") {
      const L = Math.hypot(sh.bx - sh.ax, sh.by - sh.ay) || 1;
      const ux = (sh.bx - sh.ax) / L;
      const uy = (sh.by - sh.ay) / L;
      const t = (x - sh.ax) * ux + (y - sh.ay) * uy;
      if (t < 0 || t > L) continue;
      const d = Math.abs((x - sh.ax) * -uy + (y - sh.ay) * ux);
      // (the crail's arch: up to the spine's hump over it)
      const out = Math.max(sh.r + 3, sh.bridge ? sh.bridge.lip - sh.cz : 0);
      if (d < out) top = sh.cz + Math.sqrt(out * out - d * d);
      const inset = pipeInset(sh, top);
      if (t < inset || t > L - inset) continue;
    } else {
      const qx = x - sh.cx;
      const qy = y - sh.cy;
      const flat = Math.hypot(qx, qy);
      const out = sh.r + 3;
      // The hood: the half of the ball behind its mouth (as shellAt has it).
      if (flat >= out || (flat > 1e-6 && (qx * sh.dx + qy * sh.dy) / flat < Math.cos(sh.spread))) continue;
      top = sh.cz + Math.sqrt(out * out - flat * flat);
    }
    if (top > 0 && z >= top - ROOF_REACH) best = Math.max(best, top);
  }
  return best;
}

/** The ground under someone at height z: the heightfield, or a shell's top when they're up on it. */
export function floorAt(x: number, y: number, z: number): number {
  return Math.max(heightAt(x, y), roofAt(x, y, z));
}

/** Under a cradle's hood: the rim stretch it rises from (no coping there). */
export function underHood(sh: Shell, x: number, y: number): boolean {
  if (sh.kind !== "sphere") return false;
  const dx = x - sh.cx;
  const dy = y - sh.cy;
  const r = Math.hypot(dx, dy);
  // Where the ball meets the deck.
  const rim = Math.sqrt(Math.max(0, sh.r * sh.r - sh.cz * sh.cz));
  if (r < rim - 8 || r > rim + 8) return false;
  return (dx * sh.dx + dy * sh.dy) / (r || 1) >= Math.cos(sh.spread);
}

/**
 * A raised lobe's rim (a volcano's lip): its outline walked `transition` in
 * from the edge, at the height of its top, as a closed chain of coping.
 */
function raisedRim(p: PoolObstacle, l: Lobe, li: number): GrindLine[] {
  const all = lobeOutline(l, 4).map((a) => {
    const c = lobeDistance(l, a.x, a.y);
    const nx = (a.x - c.cx) / (c.d || 1);
    const ny = (a.y - c.cy) / (c.d || 1);
    const x = a.x - nx * l.transition;
    const y = a.y - ny * l.transition;
    // Not on a cut-off side (the volcano's open side by its column).
    const keep = !l.cut || l.cut.nx * x + l.cut.ny * y <= l.cut.c - 0.5;
    return { x, y, nx, ny, keep };
  });
  const n = all.length;
  const id = (i: number) => `${p.id}-rim-${li}-${(i + n) % n}`;
  const lines: GrindLine[] = [];
  all.forEach((a, i) => {
    const b = all[(i + 1) % n]!;
    if (!a.keep || !b.keep) return;
    const h = poolHeight(p, (a.x + b.x) / 2, (a.y + b.y) / 2);
    const prevKept = all[(i - 1 + n) % n]!.keep;
    const nextKept = all[(i + 2) % n]!.keep;
    lines.push({ ...line(id(i), "coping", a.x, a.y, b.x, b.y, h), next: nextKept ? id(i + 1) : undefined, prev: prevKept ? id(i - 1) : undefined, bar: true, out: { x: -a.nx, y: -a.ny }, bowlId: p.id });
  });
  return lines;
}

/** Top of a pool's lips (humps on its rim) at a point: what the coping rides up over. */
function lipTop(p: PoolObstacle, x: number, y: number): number {
  let h = 0;
  for (const l of p.lobes) if (l.shape === "lip" || l.shape === "plateau") h = Math.max(h, lobeHeight(l, p.profile, x, y));
  return h;
}

/** How far other pools sink the deck at a point just outside a pool's rim (a lowered corner): 0 or negative. */
function deckDrop(p: PoolObstacle, x: number, y: number): number {
  let h = 0;
  for (const q of OBSTACLES) {
    if (q === p || q.kind !== "pool" || !inside(q, x, y)) continue;
    h = Math.min(h, poolHeight(q, x, y));
  }
  return h;
}
