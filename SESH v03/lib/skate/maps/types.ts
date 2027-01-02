export type Material =
  | "wood"
  | "cardboard"
  | "teabox"
  | "bookBlue"
  | "bookRed"
  | "steel"
  | "ceramic"
  | "sponge"
  | "plinth"
  | "tray"
  | "concrete"
  | "graffiti"
  | "pillar"
  | "fence"
  | "tagged";
export type RampDir = "n" | "s" | "e" | "w";

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface BoxObstacle extends Rect {
  kind: "box";
  id: string;
  h: number;
  top: Material;
  side: Material;
  /** Top edges you can grind/slide. */
  grindable: boolean;
  /** Where its walls end at the bottom (below 0 when it stands inside a sunken pool). */
  floor?: number;
  /** Turned box: its four corners (convex, in order); x0..y1 is then just its bounding box. */
  quad?: readonly { x: number; y: number }[];
  /** Graffiti on its sides (drawn only). */
  tags?: boolean;
  /** Collision only: something else draws it (a pipe's shell). */
  hidden?: boolean;
  /**
   * A concave transition this high all round its foot (a wallride column): flat out on the floor,
   * curving up to meet its sides straight up, corners rounded. Ride up it and on up the wall.
   */
  fillet?: number;
  /** Drawn the bowls' darker grey instead of the light deck concrete. */
  tone?: "bowl";
  /** Steel angle along its free top edges (a ledge's grind edge). Drawn only. */
  metalEdges?: boolean;
  /** A fence hung up in the air, from `floor` up: drawn only, a FreeMesh is what you bump into. */
  air?: boolean;
}

export interface RampObstacle extends Rect {
  kind: "ramp";
  /** Drawn the bowls' darker grey instead of the light deck concrete. */
  tone?: "bowl";
  id: string;
  h: number;
  /** Height of the low edge: a ramp can sit on top of something (0 = the floor). */
  base: number;
  /** Direction the surface rises toward. */
  dir: RampDir;
  /** Quarter pipes curve up (transition); kickers are straight wedges. */
  curve: "quarter" | "kicker";
  /** A quarter whose curve is an arc of a circle, flat at the foot (left out: a parabola, gentler at the top). */
  round?: boolean;
  /** What a quarter's top edge has on it (left out: a coping). Ground the same whatever it is. */
  finish?: EdgeFinish;
  /** Flat platform behind the coping. */
  deck: number;
  top: Material;
  side: Material;
  /** Runs into a wall (a column): its top edge is a wall ride, not a coping. */
  wall?: boolean;
  /** Stands on a pool's (curved or inclined) floor: its foot follows the floor instead of `base`. */
  onFloor?: boolean;
  /**
   * Turned to any angle: the unit vector it rises along, and its corners (the low edge's two, then the high
   * edge's two, going round). x0..y1 is then just its bounding box and `dir` the nearest side.
   */
  up?: { x: number; y: number };
  quad?: readonly { x: number; y: number }[];
}

/**
 * A round bowl sitting on the floor: the outside slopes up to the rim, the
 * inside curves down to a flat bottom like a skate bowl.
 */
export interface BowlObstacle extends Rect {
  kind: "bowl";
  id: string;
  cx: number;
  cy: number;
  /** Rim radius (where the coping is), width of the flat deck around it, outer (base) radius and flat-bottom radius. */
  rim: number;
  deck: number;
  outer: number;
  bottom: number;
  /** Rim height and bottom height. */
  h: number;
  floor: number;
  /** Set on a mound inside a pool: it then stands on the pool's floor wherever that is (the value itself is only a hint). */
  base?: number;
  top: Material;
  side: Material;
}

/** One piece of a sunken pool: a capsule (segment a-b, radius r); a = b makes it round. */
export interface Lobe {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  /** Depth of its flat bottom below the deck, and how wide its transition (or bank) is. */
  depth: number;
  transition: number;
  /** Floor paint colour of its outline, over the pool's own. */
  paint?: number;
  /**
   * Free-form outline instead of a capsule: the depth then follows the
   * distance in from this polygon's edge. Its r is POLY_R (see polyLobe).
   */
  poly?: readonly { x: number; y: number }[];
  /**
   * Inclined floor: the depth changes by (gx, gy) per unit away from (x0, y0),
   * where it is `depth` (never shallower than a sixth of it).
   */
  slope?: { x0: number; y0: number; gx: number; gy: number };
  /**
   * Cross-section, when not the pool's own profile:
   *   circle: a round channel of radius r (the floor of a full pipe), clipped at the deck;
   *   sphere: a round lobe shaped as the lower half of a ball of radius r centred at deck level (a cradle);
   * and for raised lobes (negative depth): how they rise from their edge,
   *   bank (eased straight bank), dome (a bump), quarter (a transition up into a column), arch (a rounded ridge),
   *   radius (a true circular transition, flat at the floor, reaching its height `transition` in: a volcano with coping).
   */
  shape?: "circle" | "sphere" | "bank" | "dome" | "quarter" | "arch" | "lip" | "plateau" | "radius";
  /** Runs under the deck (a tunnel through a spine): the other lobes' coping carries on over it, and it has none of its own. */
  tunnel?: boolean;
  /**
   * A cradle's ball (shape "sphere"): radius R, centre cz above the deck, its
   * wall replacing the pool's within `spread` of facing (dx, dy). The lobe's
   * own r is where the ball meets the deck.
   */
  sphere?: {
    cz: number;
    R: number;
    dx: number;
    dy: number;
    spread: number;
    /** Opening tilted back by this (radians): the hood is the ball behind a plane leaning that far from vertical. */
    tilt?: number;
    /** Concrete filled in behind it: the outside of the ball down to the deck, through a concave transition meeting it at this distance from its centre. */
    mound?: { outer: number; at: number };
  };
  /** Cut off past a line: nothing of it where nx * x + ny * y > c (a volcano's open side, flush with its column). */
  cut?: { nx: number; ny: number; c: number };
  /** The bowl's rim round it is pool coping (concrete blocks), like a swimming pool's. */
  poolRim?: boolean;
  /** Its transition is an arc of a circle, flat at the bottom, going up `depth` in `transition`. */
  round?: boolean;
  /** Vert wall: a circular transition that goes (almost) straight up at the rim, so the edge is sharp. */
  vert?: boolean;
  /** Its painted line is a wide band (a roll-in's edge), drawn even close to other lobes. */
  paintWide?: boolean;
  /** No coping along its rim (a roll-in: the deck just bends down into the bowl). */
  noCoping?: boolean;
  /** A narrow slot cut into the deck (a euro gap): drawn with sharp edges. */
  slot?: boolean;
  /** A raised lobe's top edge carries a coping (a volcano's rim). */
  coping?: boolean;
}

/** Stand-in radius for polygon lobes: distance "from the centre" is POLY_R minus the distance in from the edge. */
export const POLY_R = 10000;

/** A lobe of any shape, from its outline (closed, either winding). */
/**
 * Cleans a traced outline: resamples it to even spacing, then smooths it with
 * a gaussian along the curve. Pixel steps and wobbles from tracing an image go;
 * the overall shape (and anything wider than a couple of metres) stays.
 */
export function smoothOutline(poly: readonly { x: number; y: number }[], spacing = 2.5, sigma = 5): { x: number; y: number }[] {
  // Even resampling along the closed curve.
  const n = poly.length;
  const lengths: number[] = [0];
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    lengths.push(lengths[i]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = lengths[n]!;
  const count = Math.max(8, Math.round(total / spacing));
  const even: { x: number; y: number }[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const t = (k / count) * total;
    while (seg < n - 1 && lengths[seg + 1]! < t) seg++;
    const a = poly[seg]!;
    const b = poly[(seg + 1) % n]!;
    const len = lengths[seg + 1]! - lengths[seg]! || 1;
    const u = (t - lengths[seg]!) / len;
    even.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  }
  if (sigma <= 0) return even;
  // Gaussian along the curve (wrapping round).
  const radius = Math.ceil((sigma * 3) / spacing);
  const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-(((i - radius) * spacing) ** 2) / (2 * sigma * sigma)));
  const sum = weights.reduce((a, b) => a + b, 0);
  return even.map((_, k) => {
    let x = 0;
    let y = 0;
    for (let j = -radius; j <= radius; j++) {
      const q = even[(k + j + count) % count]!;
      const w = weights[j + radius]! / sum;
      x += q.x * w;
      y += q.y * w;
    }
    return { x, y };
  });
}

/** A lobe of any shape, from its outline (closed, either winding); the outline is cleaned with smoothOutline. */
export function polyLobe(rawPoly: readonly { x: number; y: number }[], depth: number, transition: number, paint?: number): Lobe {
  const poly = rawPoly.length > 6 ? smoothOutline(rawPoly) : rawPoly;
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const l: Lobe = { ax: Math.min(...xs), ay: Math.min(...ys), bx: Math.max(...xs), by: Math.max(...ys), r: POLY_R, depth, transition, poly };
  return paint === undefined ? l : { ...l, paint };
}

/**
 * A pool dug into the floor: the union of its lobes, each with a curved
 * transition (bowls, the tube) or a straight bank (street plazas sunk into
 * the ground) down to a flat bottom. Overlapping lobes form hips.
 */
export interface PoolObstacle extends Rect {
  kind: "pool";
  id: string;
  lobes: readonly Lobe[];
  profile: "curve" | "bank";
  /** Metal coping on the rim (grindable). */
  coping: boolean;
  /** Stretches of rim left without coping: whatever falls in these circles (game coordinates). */
  bare?: readonly { x: number; y: number; r: number }[];
  top: Material;
  side: Material;
  /** Level colour painted along its outline on the floor. */
  paint?: number;
}

export type Obstacle = BoxObstacle | RampObstacle | BowlObstacle | PoolObstacle;

export interface Rail {
  id: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  h: number;
  /** Height at b, for rails and hubbas running down a slope (h at a). Same as h when left out. */
  hb?: number;
  /** Steel or wooden bar, or a concrete hubba ledge. */
  material: "steel" | "wood" | "concrete";
  /** A bar's own section (`w` across, `h` tall: a round one's are its diameter), its top where the usual one's is. Left out: the usual pipe. */
  bar?: { shape: "round" | "square"; w: number; h: number };
  /** How many posts hold it up (left out: as its length asks for). */
  posts?: number;
  /** A concrete hubba's width (world units), when not the usual. */
  width?: number;
  /** Up in the air: the height its posts end at, with room to pass under it (left out: they stand on the floor). */
  foot?: number;
}

/**
 * A curved shell you can ride over vert and upside down: a full pipe (its
 * axis level at height cz from a to b, radius r) or the hood of a cradle
 * (a ball of radius r centred at (cx, cy, cz), the part above its centre
 * facing (dx, dy) within `spread` radians and up to `top` radians of elevation).
 * `lean`: a pipe's mouths lean in over the deck, this far along the axis per unit of height (its roof is
 * shorter than its foot).
 */
export type Shell =
  | { kind: "pipe"; ax: number; ay: number; bx: number; by: number; cz: number; r: number; lean?: number; bridge?: { lip: number; reach: number } }
  | { kind: "sphere"; cx: number; cy: number; cz: number; r: number; dx: number; dy: number; spread: number; top: number; tilt?: number };

/**
 * A shape modelled by hand (made in Blender): the top of its triangles is the floor there (see free-mesh.ts),
 * and below 0 it digs into the ground.
 */
/** On an edge you grind: nothing (bare concrete), a round pipe, or a steel angle. */
export type EdgeFinish = "none" | "coping" | "metal";

export interface FreeMesh {
  id: string;
  /** x, y, height of each vertex. */
  verts: readonly number[];
  tris: readonly number[];
  /** Its colours (0xrrggbb; null: the park's concrete) and which one each triangle has (left out: all concrete). */
  colors?: readonly (number | null)[];
  paint?: readonly number[];
  /** It comes textured in the park's .glb (or something else draws it): not drawn from here. */
  textured?: boolean;
  /**
   * It has air under it: you ride on top and pass below where there's room. Each of its closed solids starts at
   * one of these places in `tris` (the first is 0), its faces turned outwards.
   */
  air?: readonly number[];
  /** Not a wall to ride (a fence). */
  fence?: boolean;
  /** Steel angle along its ledges. */
  metal?: boolean;
  /**
   * What can be ground: runs of edges. A coping caps a transition; `out` points over it, away from the wall, one per stretch.
   * `finish`: what each stretch has on it (left out: a pipe on copings; on ledges, steel angle if it's `metal`).
   */
  lines: readonly { kind: "coping" | "ledge"; pts: readonly (readonly [number, number, number])[]; closed?: boolean; out?: readonly (readonly [number, number])[]; finish?: readonly EdgeFinish[] }[];
}

/** A short full pipe over a channel, its axis from (ax, ay) to (bx, by), centre height cz. Drawn only (the channel below is what you ride). */
export interface Tube {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  cz: number;
}

/** "plaza": concrete out in the open, with nothing over it (the parks made in Blender). */
export type MapTheme = "kitchen" | "underpass" | "plaza";

/** One playable map: its size, obstacles, rails, slow zones, spawn point and the visual theme around it. */
export interface MapDef {
  /** Open ground all round the park you can ride out onto (world units); past it you start again inside. None: walls at the map's edge. */
  outside?: number;
  id: string;
  name: string;
  /** Playable area in world units (the skater is ~26 tall: about 15 units per metre at real scale). */
  width: number;
  height: number;
  /** Picks the floor, materials and backdrop the renderer paints around it. */
  theme: MapTheme;
  obstacles: readonly Obstacle[];
  rails: readonly Rail[];
  /** Cloth, grass...: rolling across these slows you down hard. */
  slowZones: readonly Rect[];
  spawn: { x: number; y: number; heading: number };
  /** Places to start from, picked on the start screen (the first is the default; without any, `spawn`). */
  /** Where you can start; `spread`: anywhere on clear floor inside that circle (world units), not always the same spot. */
  areas?: readonly { id: string; name: string; x: number; y: number; heading: number; spread?: { x: number; y: number; r: number } }[];
  tubes?: readonly Tube[];
  /** Shapes modelled by hand. */
  meshes?: readonly FreeMesh[];
  /** Rideable shells (full pipes, cradles): physics and drawing. */
  shells?: readonly Shell[];
  /** Overhead slabs (mezzanines): drawn only, at height z. */
  entrepisos?: readonly Entrepiso[];
}

/**
 * A floor up in the air (the entrepiso's deck, a flight of its stairs): you ride or walk on it, and under
 * it where there's room. Level, or sloping along x: `h0` high at x0, `h1` at x1.
 */
export interface Deck {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h0: number;
  h1: number;
}

/** A railing or a truss along a deck's edge, from (ax, ay) standing on height `za` to (bx, by) on `zb`, `h` tall: solid. */
export interface DeckRail {
  ax: number;
  ay: number;
  za: number;
  bx: number;
  by: number;
  zb: number;
  h: number;
  kind: "railing" | "truss";
}

/** A steel mezzanine: its floor, the flights up to it, the block they land on (an obstacle of its own) and what's round their edges. */
export interface Entrepiso {
  floor: Deck;
  stairs: readonly Deck[];
  rails: readonly DeckRail[];
  /** Quarters standing on its floor (their `base` is its height): a mini ramp, the flat between two of them the floor's. */
  ramps?: readonly RampObstacle[];
}

/** Perimeter walls: too tall to ollie. */
export const WALL_H = 36;

export function box(id: string, x0: number, y0: number, x1: number, y1: number, h: number, top: Material, side: Material, grindable: boolean): BoxObstacle {
  return { kind: "box", id, x0, y0, x1, y1, h, top, side, grindable };
}

export function ramp(
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h: number,
  dir: RampDir,
  curve: RampObstacle["curve"],
  deck: number,
  material: Material = "wood",
  base = 0,
): RampObstacle {
  return { kind: "ramp", id, x0, y0, x1, y1, h, base, dir, curve, deck, top: material, side: material };
}

export function bowl(
  id: string,
  cx: number,
  cy: number,
  rim: number,
  deck: number,
  outer: number,
  bottom: number,
  h: number,
  floor: number,
  material: Material = "ceramic",
): BowlObstacle {
  return { kind: "bowl", id, cx, cy, rim, deck, outer, bottom, h, floor, x0: cx - outer, y0: cy - outer, x1: cx + outer, y1: cy + outer, top: material, side: material };
}

/** A turned box along the segment a-b, `width` across it (centred on the segment). */
export function orientedBox(id: string, ax: number, ay: number, bx: number, by: number, width: number, h: number, top: Material, side: Material, grindable: boolean): BoxObstacle {
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = (-(by - ay) / len) * (width / 2);
  const ny = ((bx - ax) / len) * (width / 2);
  const quad = [
    { x: ax + nx, y: ay + ny },
    { x: bx + nx, y: by + ny },
    { x: bx - nx, y: by - ny },
    { x: ax - nx, y: ay - ny },
  ];
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  return { ...box(id, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), h, top, side, grindable), quad };
}

/** A capsule lobe from (ax, ay) to (bx, by); pass the same point twice for a round one. */
export function lobe(ax: number, ay: number, bx: number, by: number, r: number, depth: number, transition: number): Lobe {
  return { ax, ay, bx, by, r, depth, transition };
}

export function pool(id: string, profile: PoolObstacle["profile"], lobes: readonly Lobe[], coping: boolean, material: Material = "concrete"): PoolObstacle {
  // Polygon lobes keep their bounding box in (ax, ay)-(bx, by).
  // A cradle's fill reaches well past its rim (its transition runs out onto the deck).
  const pad = (l: Lobe) => (l.poly ? 0 : l.sphere?.mound ? l.sphere.mound.outer * 2.2 : l.r);
  const x0 = Math.min(...lobes.map((l) => Math.min(l.ax, l.bx) - pad(l))) - 2;
  const y0 = Math.min(...lobes.map((l) => Math.min(l.ay, l.by) - pad(l))) - 2;
  const x1 = Math.max(...lobes.map((l) => Math.max(l.ax, l.bx) + pad(l))) + 2;
  const y1 = Math.max(...lobes.map((l) => Math.max(l.ay, l.by) + pad(l))) + 2;
  return { kind: "pool", id, lobes, profile, coping, top: material, side: material, x0, y0, x1, y1 };
}
