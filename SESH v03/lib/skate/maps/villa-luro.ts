import { box, lobe, orientedBox, polyLobe, pool, ramp, type BoxObstacle, type DeckRail, type Entrepiso, type Lobe, type MapDef, type Obstacle, type Rail, type RampDir, type Shell } from "./types";
import * as PLAN from "./villa-luro-shapes";
import type { Pt } from "./villa-luro-shapes";

/**
 * Skatepark de Villa Luro, under the Perito Moreno highway at Av. Rivadavia
 * 9300 (Rivadavia y Cervantes, Buenos Aires).
 *
 * Built from the park's vector plan (Luro-02.svg) and its colour key
 * (Luro-OK.jpg): every outline in villa-luro-shapes.ts is one of the plan's
 * own paths; everything else is placed here in plan units (the SVG's).
 *
 *   Bowl pro (red): a level floor at 1.5 m (with the tube and the
 *     intermediate bowl), the deep end (4 m) in its round lobe by the beginner
 *     bowl; a bump in the middle; vert with an extension on its
 *     left wall; the cradle (a ball you ride up and over your head) in its
 *     biggest curve, on the far side; the tube out of its other corner.
 *   Tubo (violet): a full pipe into the intermediate bowl, loopable, level.
 *   Bowl intermedio (orange, 1.5 m): two bowls joined by the crail, an arch
 *     through the spine between them with the coping running over it.
 *   Bowl principiante (green, 70 cm), with a wall ride into a column.
 *   Piletón alto (teal): level floor, 1.5 m; the
 *     pyramid ("San Francisco") with two hubbas and a round bar over it; a
 *     hubba down its bank; a wallride column in it; its right
 *     wall a curved transition.
 *   Piletón bajo (teal): inclined floor, 1 m at its deep end.
 *   Bump at the end; half volcano round a column; two steps with a
 *     transition; a square and a round bar; gradas along the walls.
 *
 * The plan runs top to bottom; the game runs it left to right, turned a
 * quarter (not mirrored). One plan unit is 0.66 game units (15 units a metre).
 */

const S = 0.66;
/**
 * The park grew a metre all round (v04: more room between the obstacles and
 * the fence): its outline and the gradas moved GROW out, and so everything
 * else sits ORIGIN further in from the map's corner than the plan says.
 */
export const ORIGIN = 15;
const GROW = 15;
/** Plan y (down the plan) to game x. */
const gx = (py: number) => (py - 70) * S + ORIGIN;
/** Plan x (across the plan) to game y: the plan's right side is the game's top. */
const gy = (px: number) => (1236 - px) * S + ORIGIN;
/** The plan's outlines (already in game units) moved in by ORIGIN. */
const shifted = (pts: readonly Pt[]): Pt[] => pts.map((p) => ({ x: p.x + ORIGIN, y: p.y + ORIGIN }));
export const PRO = shifted(PLAN.PRO);
export const INTERMEDIO_A = shifted(PLAN.INTERMEDIO_A);
export const INTERMEDIO_B = shifted(PLAN.INTERMEDIO_B);
export const PRINCIPIANTE = shifted(PLAN.PRINCIPIANTE);
export const PILETON_ALTO = shifted(PLAN.PILETON_ALTO);
export const PILETON_BAJO = shifted(PLAN.PILETON_BAJO);
export const PIRAMIDE = shifted(PLAN.PIRAMIDE);
export const ALTO_TRANSICION = shifted(PLAN.ALTO_TRANSICION);

/** A polygon pushed out by `d` all round (each corner where its two moved sides meet, capped on sharp corners). */
function grown(outline: readonly Pt[], d: number): Pt[] {
  // (the plan repeats its first corner at the end)
  const pts = outline.filter((p, i) => {
    const q = outline[(i + 1) % outline.length]!;
    return Math.hypot(q.x - p.x, q.y - p.y) > 0.5;
  });
  let area = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    area += a.x * b.y - b.x * a.y;
  });
  // Outward is to the left or the right of travel depending on which way round it's listed.
  const turn = area > 0 ? 1 : -1;
  const normal = (a: Pt, b: Pt) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (turn * (b.y - a.y)) / len, y: (-turn * (b.x - a.x)) / len };
  };
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + pts.length) % pts.length]!;
    const next = pts[(i + 1) % pts.length]!;
    const n0 = normal(prev, p);
    const n1 = normal(p, next);
    const bx = n0.x + n1.x;
    const by = n0.y + n1.y;
    const bl = Math.hypot(bx, by) || 1;
    // Miter: d / cos(half the turn), at most twice d.
    const cos = Math.max(0.5, (bx / bl) * n0.x + (by / bl) * n0.y);
    return { x: p.x + (bx / bl) * (d / cos), y: p.y + (by / bl) * (d / cos) };
  });
}
/**
 * The fence's corner by the entrance (Julián's plan, 13 Dec): from game x863 y531 the bottom curve runs on
 * out under the highway's edge (y544), sweeps round and comes up to x1300 y424, then straight up to the
 * entrance's fence. In game units, after growing.
 */
const ENTRANCE_CORNER: readonly Pt[] = [
  { x: 950, y: 537 },
  { x: 990, y: 540.5 },
  { x: 1030, y: 542.5 },
  { x: 1060, y: 543.5 },
  { x: 1091, y: 544 },
  { x: 1126, y: 542.6 },
  { x: 1160, y: 533.6 },
  { x: 1195, y: 517 },
  { x: 1229, y: 493 },
  { x: 1264, y: 463 },
  // (x1300, not the entrance side's x1301.2: that side is left open)
  { x: 1300, y: 424 },
];
/** The park's fence line: the plan's outline, a metre further out, with the corner by the entrance redrawn. */
export const PARK: Pt[] = (() => {
  const plan = grown(shifted(PLAN.PARK), GROW);
  // plan[0] is the old corner's end (on the diagonal) and plan[1] the entrance side's corner; the bottom
  // curve's points past x900 give way to the new corner.
  const kept = plan.slice(1).filter((p, i) => i === 0 || !(p.y > 400 && p.x > 900));
  return [...kept, ...ENTRANCE_CORNER];
})();
/** The entrance side (the bottom of the plan), in plan y. */
const ENTRANCE_PY = 1996 + GROW / S;
const P = (px: number, py: number) => ({ x: gx(py), y: gy(px) });
/** Metres to game units. */
const m = (metres: number) => metres * 15;

const WIDTH = 1300 + 2 * ORIGIN;
const HEIGHT = 560 + 2 * ORIGIN;
/** Highway deck height (the columns reach it). */
const CEILING = 115;

/** The level colours painted on the deck round each bowl and piletón. */
const LEVEL = { principiante: 0x3bb1f1, amateur: 0x4da673, intermedio: 0xfad36b, profesional: 0xe83c3c } as const;
const RED_LINE = LEVEL.profesional;

/** Game rectangle from a plan rectangle (either corner order). */
function rect(px0: number, py0: number, px1: number, py1: number): [number, number, number, number] {
  return [Math.min(gx(py0), gx(py1)), Math.min(gy(px0), gy(px1)), Math.max(gx(py0), gx(py1)), Math.max(gy(px0), gy(px1))];
}
const B = (id: string, px0: number, py0: number, px1: number, py1: number, h: number, top: BoxObstacle["top"], side: BoxObstacle["side"], grindable: boolean): BoxObstacle =>
  box(id, ...rect(px0, py0, px1, py1), h, top, side, grindable);
/** Which way a ramp rises, in plan terms. */
type PlanDir = "up" | "down" | "left" | "right";
const DIR: Record<PlanDir, RampDir> = { up: "w", down: "e", left: "s", right: "n" };
const R = (id: string, px0: number, py0: number, px1: number, py1: number, h: number, dir: PlanDir, curve: "quarter" | "kicker", material: BoxObstacle["top"], base = 0) =>
  ramp(id, ...rect(px0, py0, px1, py1), h, DIR[dir], curve, 0, material, base);
/** Height of the transition round a wallride column's foot (about 1.8 m, like the real ones). */
const WALLRIDE_FILLET = m(1.8);
/** A highway column centred on a spot in game units (x, y), the plan's usual size and way round. */
const columnAt = (id: string, x: number, y: number): BoxObstacle => {
  const py = (x - ORIGIN) / S + 70;
  const px = 1236 - (y - ORIGIN) / S;
  return column(id, px - 21.6, py - 8.3, px + 21.6, py + 8.3);
};
/** Drinking fountains (a concrete foot with a grate, steel pipes bent over at the top), in game units. */
export const FOUNTAINS: readonly Pt[] = [
  { x: 1168, y: 376 }, // (beside column-11, moved down with it)
  // Centred on their column's short side, the foot's edge a hair off its face (the pipes clear of it;
  // by column-1 there was no room between the column and the steps).
  { x: 575.5, y: 372 },
  { x: 258.5, y: 404 },
];
/**
 * The drainpipe on the volcano's column, behind the volcano: up the column's back from the floor at
 * `foot` to `top`, then under the deck, over the bar, out to `out` (game x631 y511) and up into the
 * deck. Radius `r` (20 cm across).
 */
export const DRAIN_PIPE = { foot: { x: 631, y: 479 }, out: { x: 631, y: 511 }, top: 100, r: 1.5 } as const;
/** The fountain's foot: radius and height (about 1.2 m across, 25 cm high). */
export const FOUNTAIN_R = m(0.6);
export const FOUNTAIN_FOOT = m(0.25);
/** A highway column: the plan's rectangle, up to the deck. */
const column = (id: string, px0: number, py0: number, px1: number, py1: number, floor = -m(2)): BoxObstacle => ({
  ...B(id, px0, py0, px1, py1, CEILING, "concrete", "pillar", false),
  floor,
  tags: true,
});
/** A box from four plan corners (turned in the plan). */
function quadBox(id: string, corners: readonly (readonly [number, number])[], h: number, side: BoxObstacle["side"], grindable: boolean, floor = 0): BoxObstacle {
  const quad = corners.map(([px, py]) => P(px, py));
  const xs = quad.map((q) => q.x);
  const ys = quad.map((q) => q.y);
  return { ...box(id, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), h, "concrete", side, grindable), quad, floor };
}
/** A turned box along plan points a-b, `width` plan units across. */
const wallBox = (id: string, a: readonly [number, number], b: readonly [number, number], width: number, h: number, extra: Partial<BoxObstacle> = {}): BoxObstacle => {
  const A = P(a[0], a[1]);
  const Bp = P(b[0], b[1]);
  return { ...orientedBox(id, A.x, A.y, Bp.x, Bp.y, width * S, h, "concrete", "concrete", false), ...extra };
};
const rail = (id: string, px0: number, py0: number, px1: number, py1: number, h: number, hb = h, material: Rail["material"] = "steel"): Rail => ({
  id,
  ax: gx(py0),
  ay: gy(px0),
  bx: gx(py1),
  by: gy(px1),
  h,
  hb,
  material,
});

/** Inclined floor: `d0` deep at plan point a, `d1` at plan point b (and on along that line). */
function incline(l: Lobe, a: readonly [number, number], d0: number, b: readonly [number, number], d1: number): Lobe {
  const A = P(a[0], a[1]);
  const Bp = P(b[0], b[1]);
  const dx = Bp.x - A.x;
  const dy = Bp.y - A.y;
  const k = (d1 - d0) / (dx * dx + dy * dy);
  return { ...l, depth: d0, slope: { x0: A.x, y0: A.y, gx: dx * k, gy: dy * k } };
}
/** Depth of an inclined lobe's floor at a plan point. */
function depthAt(l: Lobe, px: number, py: number): number {
  if (!l.slope) return l.depth;
  const p = P(px, py);
  return Math.max(l.depth / 6, l.depth + l.slope.gx * (p.x - l.slope.x0) + l.slope.gy * (p.y - l.slope.y0));
}

/** The park's outline: a chain-link fence along each side, open at the entrance (the bottom of the plan). */
function outlineFence(): BoxObstacle[] {
  const out: BoxObstacle[] = [];
  PARK.forEach((a, i) => {
    const b = PARK[(i + 1) % PARK.length]!;
    // The entrance side: fenced only at its two ends.
    if (Math.abs(a.x - gx(ENTRANCE_PY)) < 1 && Math.abs(b.x - gx(ENTRANCE_PY)) < 1) return;
    // Grown a little past both corners so neighbours overlap.
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    out.push(orientedBox(`outline-${i}`, a.x - ux * 2, a.y - uy * 2, b.x + ux * 2, b.y + uy * 2, 5, 36, "fence", "fence", false));
  });
  // Either side of the entrance (plan x 815 to 1004 is open).
  out.push(wallBox("outline-entrance-w", [793 - GROW / S, ENTRANCE_PY], [815, ENTRANCE_PY], 7.5, 36, { top: "fence", side: "fence" }));
  out.push(wallBox("outline-entrance-e", [1004, ENTRANCE_PY], [1026 + GROW / S, ENTRANCE_PY], 7.5, 36, { top: "fence", side: "fence" }));
  return out;
}

/** Gradas: two steps along a stretch of the park's wall (plan points a to b), on the side toward plan point `toward`. */
function gradas(id: string, wallA: readonly [number, number], wallB: readonly [number, number], toward: readonly [number, number]): BoxObstacle[] {
  const dx = wallB[0] - wallA[0];
  const dy = wallB[1] - wallA[1];
  const len = Math.hypot(dx, dy);
  let nx = -dy / len;
  let ny = dx / len;
  if ((toward[0] - wallA[0]) * nx + (toward[1] - wallA[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // The wall moved out a metre with the fence, and the gradas with it (and a metre longer at each end, round the corners).
  const out = GROW / S;
  const a = [wallA[0] - nx * out - (dx / len) * out, wallA[1] - ny * out - (dy / len) * out] as const;
  const b = [wallB[0] - nx * out + (dx / len) * out, wallB[1] - ny * out + (dy / len) * out] as const;
  const WIDE = 22;
  const step = (k: number, from: number, to: number, h: number): BoxObstacle => {
    const mid = (from + to) / 2;
    return wallBox(`${id}-${k}`, [a[0] + nx * mid, a[1] + ny * mid], [b[0] + nx * mid, b[1] + ny * mid], to - from, h, { tags: true, grindable: true, tone: "bowl" });
  };
  return [step(0, 0, WIDE / 2, m(0.9)), step(1, WIDE / 2, WIDE, m(0.45))];
}

// --- Bowl pro, the tube, the intermediate bowls ------------------------------------
/**
 * Its floor is a tilted plane: level with the tube and the intermediate bowl
 * (1.5 m) where the tube leaves it, 3 m on the far side, down to the deep end
 * (4.5 m) by the beginner bowl.
 */
const PRO_LOBE = { ...polyLobe(PRO, m(1.5), 56), paint: RED_LINE };
/**
 * The roll-in on the bowl's lower rim (toward the beginner bowl): along most
 * of that straight rim, the deck bends down into the bowl in one long, even
 * transition (2.6 m) instead of a coping, starting just past the rim. A
 * capsule: its cross-section is the same all along (no dip to pump in), its
 * rounded ends blend into the bowl's wall. The red line runs along its edge.
 */
const ROLL_IN_EDGE = 652;
const ROLL_IN_REACH = 60;
const rollIn = (): Lobe => {
  const y = ROLL_IN_EDGE - ROLL_IN_REACH / S;
  const a = P(830, y);
  const b = P(985, y);
  return { ...lobe(a.x, a.y, b.x, b.y, ROLL_IN_REACH, m(1.5), ROLL_IN_REACH), noCoping: true, paint: RED_LINE, paintWide: true };
};

/** The deep end: the round lobe by the beginner bowl, sunk to 4 m (a hip down from the level floor), its rim pool coping. */
const DEEP_C = P(698.9, 635);
const DEEP_DEPTH = m(4);
const DEEP_TRANSITION = 49.2;
const deepEnd = (): Lobe => ({ ...lobe(DEEP_C.x, DEEP_C.y, DEEP_C.x, DEEP_C.y, 60, DEEP_DEPTH, DEEP_TRANSITION), poolRim: true, vert: true });

/**
 * The cradle: a ball 3 m in radius whose bottom is the bowl's floor, set in
 * the pro bowl's biggest curve (its far side, plan centre 946, 347). Its wall
 * takes over the bowl's there, goes vertical a metre and a half above the deck
 * and carries on over your head up to 3 m, facing out of the bowl (plan up).
 */
const CRADLE_R = m(3);
const CRADLE_CZ = CRADLE_R - m(1.5);
/** Its rim on the deck sits on the curve's rim: the curve is 52 across, the rim circle 39, so the centre moves 13 out. */
const CRADLE_RIM = Math.sqrt(CRADLE_R ** 2 - CRADLE_CZ ** 2);
const CRADLE_DIR = { x: -1, y: 0 };
const CRADLE_C = (() => {
  const c = P(946.1, 346.6);
  const out = 78.9 * S - CRADLE_RIM;
  return { x: c.x + CRADLE_DIR.x * out, y: c.y + CRADLE_DIR.y * out };
})();
/** Where it is, for the dictionary's arrow. */
export const CRADLE_SPOT: Pt = { x: CRADLE_C.x, y: CRADLE_C.y };
/** A half ball: its hood reaches the deck 90 degrees either side of facing, its round mouth upright (like the real one, seen side on). */
const CRADLE_SPREAD = Math.PI / 2;
const CRADLE_TILT = 0;
/** Its shell's outside (3 thick), and where the concrete filled in behind it meets it (the fill's concave transition ends there). */
const CRADLE_MOUND = { outer: CRADLE_R + 3, at: CRADLE_R - 1 };
const CRADLE: Shell = { kind: "sphere", cx: CRADLE_C.x, cy: CRADLE_C.y, cz: CRADLE_CZ, r: CRADLE_R, dx: CRADLE_DIR.x, dy: CRADLE_DIR.y, spread: CRADLE_SPREAD, top: (40 * Math.PI) / 180, tilt: CRADLE_TILT };
const cradleLobe = (): Lobe => ({
  ...lobe(CRADLE_C.x, CRADLE_C.y, CRADLE_C.x, CRADLE_C.y, CRADLE_RIM, m(1.5), CRADLE_RIM),
  shape: "sphere",
  sphere: { cz: CRADLE_CZ, R: CRADLE_R, dx: CRADLE_DIR.x, dy: CRADLE_DIR.y, spread: CRADLE_SPREAD, tilt: CRADLE_TILT, mound: CRADLE_MOUND },
});

/** Where the pro bowl's rim has no coping (asked for): the way in beside the deep end, and the bends in to the cradle's feet. */
const BARE_RIMS = [
  { x: 311.5, y: 364.5, r: 8 },
  { x: 184, y: 262, r: 11 },
  { x: 184, y: 152, r: 11 },
] as const;

/** The tube: a full pipe from the pro bowl's rim to the intermediate bowl's, its floor level with the intermediate bowl's. */
const TUBE_RIM_A = [1035.2, 676.0] as const;
const TUBE_RIM_B = [1080.8, 767.8] as const;
const TUBE_R = 45 * S;
/** The shell's concrete, as drawn (scenery.ts buildShells) and ridden over (world.ts roofAt). */
const SHELL_THICK = 3;
/** Level all the way, at the intermediate bowl's depth (the pro bowl's floor rises to meet it there). */
const TUBE_FLOOR = m(1.5);
/** The intermediate bowls (1.5 m): the tube runs level into them. */
const INTERMEDIO_DEPTH = m(1.5);
const TUBE_DIR = (() => {
  const dx = TUBE_RIM_B[0] - TUBE_RIM_A[0];
  const dy = TUBE_RIM_B[1] - TUBE_RIM_A[1];
  const len = Math.hypot(dx, dy);
  return { x: dx / len, y: dy / len };
})();
/** Its ends lean in as they rise, about 16° (as the real one's). */
const TUBE_LEAN = Math.tan((16 * Math.PI) / 180);
const TUBE_CZ = -TUBE_FLOOR + TUBE_R;
/** The roof runs from rim to rim; the foot carries on past them this far (what the ends lean over the shell's full height). */
const TUBE_FOOT = (TUBE_LEAN * (TUBE_CZ + TUBE_R + SHELL_THICK)) / S;
const TUBE_FOOT_A = [TUBE_RIM_A[0] - TUBE_DIR.x * TUBE_FOOT, TUBE_RIM_A[1] - TUBE_DIR.y * TUBE_FOOT] as const;
const TUBE_FOOT_B = [TUBE_RIM_B[0] + TUBE_DIR.x * TUBE_FOOT, TUBE_RIM_B[1] + TUBE_DIR.y * TUBE_FOOT] as const;
const TUBE: Shell = { kind: "pipe", ax: gx(TUBE_FOOT_A[1]), ay: gy(TUBE_FOOT_A[0]), bx: gx(TUBE_FOOT_B[1]), by: gy(TUBE_FOOT_B[0]), cz: TUBE_CZ, r: TUBE_R, lean: TUBE_LEAN };
/** Its channel: the bottom of the ring, running on a little into both bowls (their walls take over there). */
function tubeChannel(): Lobe {
  const a = P(TUBE_RIM_A[0] - TUBE_DIR.x * 45, TUBE_RIM_A[1] - TUBE_DIR.y * 45);
  const b = P(TUBE_RIM_B[0] + TUBE_DIR.x * 35, TUBE_RIM_B[1] + TUBE_DIR.y * 35);
  return { ...lobe(a.x, a.y, b.x, b.y, TUBE_R, TUBE_FLOOR, TUBE_R), shape: "circle" };
}
/** Its walls seen from the deck: you can't ride into the shell from outside. */
function tubeSides(): BoxObstacle[] {
  const out: BoxObstacle[] = [];
  for (const side of [-1, 1]) {
    const off = (TUBE_R / S + 4) * side;
    const nx = -TUBE_DIR.y * off;
    const ny = TUBE_DIR.x * off;
    // In two steps, so nothing solid is left in the air where the ends lean in.
    const top = TUBE.cz + 10;
    for (const [id, h, from] of [["", top, top / 2], ["-foot", top / 2, 0]] as const) {
      const inset = (from * TUBE_LEAN) / S;
      const a = [TUBE_FOOT_A[0] + nx + TUBE_DIR.x * inset, TUBE_FOOT_A[1] + ny + TUBE_DIR.y * inset] as const;
      const b = [TUBE_FOOT_B[0] + nx - TUBE_DIR.x * inset, TUBE_FOOT_B[1] + ny - TUBE_DIR.y * inset] as const;
      out.push(wallBox(`tube-side-${side}${id}`, a, b, 8, h, { hidden: true }));
    }
  }
  return out;
}
/**
 * Crail: an arch through the spine between the two intermediate bowls. You
 * ride through it from one bowl's floor to the other's; the coping carries on
 * over it.
 */
const CRAIL_X = 964.5;
const CRAIL_Y = 1000;
const CRAIL_R = 15;
const CRAIL_FLOOR = INTERMEDIO_DEPTH;
/** The spine rises in a hump over the arch, the coping following it up and down. */
const CRAIL_LIP = m(0.85);
const CRAIL_REACH = 34;
function crailChannel(): Lobe {
  const a = P(CRAIL_X, 955);
  const b = P(CRAIL_X, 1045);
  return { ...lobe(a.x, a.y, b.x, b.y, CRAIL_R, CRAIL_FLOOR, CRAIL_R), shape: "circle", tunnel: true };
}
function crailHump(): Lobe {
  const c = P(CRAIL_X, CRAIL_Y);
  return { ...lobe(c.x, c.y, c.x, c.y, CRAIL_REACH, -CRAIL_LIP, CRAIL_REACH), shape: "lip" };
}
/**
 * The extension on the pro bowl's left wall: the wall carries on up past the
 * deck, a metre higher, as one taller quarter (coping along its top), with a
 * little flat deck behind it. A plateau lip over the stretch of wall and the
 * strip of deck behind: it lifts the top of the wall and fades out lower down.
 */
const EXTENSION_H = m(1);
function extensionLip(): Lobe {
  return { ...polyLobe([P(686, 456), P(686, 509), P(754, 509), P(754, 456)], -EXTENSION_H, 4), shape: "plateau" };
}
const CRAIL: Shell = { kind: "pipe", ax: gx(986), ay: gy(CRAIL_X), bx: gx(1014), by: gy(CRAIL_X), cz: -CRAIL_FLOOR + CRAIL_R, r: CRAIL_R, bridge: { lip: CRAIL_LIP, reach: CRAIL_REACH } };

// --- Piletón alto ----------------------------------------------------------------
/** Level, 1.5 m deep. */
const ALTO = polyLobe(PILETON_ALTO, m(1.5), 40);
const altoFloor = (px: number, py: number) => -depthAt(ALTO, px, py);
/** The pyramid on its floor (San Francisco): 80 cm, banks all round, flat top. */
const PYRAMID_H = m(0.8);
const PYRAMID_BANK = 22;
/** Stairs: four steps down from the deck at its lower corner to its floor. */
const STAIR_FLOOR = depthAt(ALTO, 1128, 1466);
/** The four steps' plan corners, from the deck down. */
const STAIRS: readonly (readonly (readonly [number, number])[])[] = [
  [[1103.5, 1519.3], [1156.7, 1512.8], [1160.5, 1548], [1107.3, 1554.5]],
  [[1101.6, 1503.9], [1154.9, 1497.4], [1156.7, 1512.8], [1103.5, 1519.3]],
  [[1099.7, 1488.6], [1153.0, 1482.1], [1154.9, 1497.4], [1101.6, 1503.9]],
  [[1097.9, 1473.3], [1151.1, 1466.8], [1153.0, 1482.1], [1099.8, 1488.6]],
];

// --- Entrepiso -------------------------------------------------------------------
/**
 * The mezzanine over the beginner end, as in the park (Julián's photos and sketch, 26-dic): a steel deck
 * on posts hung between two trusses along its long sides, railings across its ends. A single straight
 * flight comes down from its corner to a concrete block with a railing round it, and a few steps beside
 * the flight go from the block down to the floor. Plan x 730 to 898, plan y 1568 to 1800.
 */
const ENTREPISO_Z = m(2.7);
const ENTREPISO = { x0: gx(1568.5), y0: gy(898.2), x1: gx(1800.2), y1: gy(730.4) };
const TRUSS_H = m(1.9);
const RAILING_H = m(1.05);
/** The block the stairs land on. */
const LANDING_H = m(0.8);
const FLIGHT_W = 16;
const STEPS_W = 14;
const FLIGHT_X = ENTREPISO.x1 + 45;
const STEPS_X = FLIGHT_X - 15;
const LANDING = { x0: FLIGHT_X, y0: ENTREPISO.y0, x1: FLIGHT_X + 28, y1: ENTREPISO.y0 + FLIGHT_W + STEPS_W };
/** The mini ramp at the far end from the stairs: two wooden quarters face to face across the deck, 1 m high. */
const MINI_H = m(1);
const MINI_RUN = 22;
const MINI_PLATFORM = 10;
const MINI_W = 54;
const ENTREPISO_DEF: Entrepiso = (() => {
  const e = ENTREPISO;
  const l = LANDING;
  const Z = ENTREPISO_Z;
  const H = LANDING_H;
  const mid = e.y0 + FLIGHT_W;
  const railing = (ax: number, ay: number, za: number, bx: number, by: number, zb: number): DeckRail => ({ ax, ay, za, bx, by, zb, h: RAILING_H, kind: "railing" });
  const truss = (y: number): DeckRail => ({ ax: e.x0, ay: y, za: Z, bx: e.x1, by: y, zb: Z, h: TRUSS_H, kind: "truss" });
  return {
    floor: { id: "entrepiso", ...e, h0: Z, h1: Z },
    stairs: [
      { id: "flight", x0: e.x1, y0: e.y0, x1: FLIGHT_X, y1: mid, h0: Z, h1: H },
      { id: "steps", x0: STEPS_X, y0: mid, x1: FLIGHT_X, y1: l.y1, h0: 0, h1: H },
    ],
    rails: [
      truss(e.y0),
      truss(e.y1),
      // (this end as tall as the trusses: the mini ramp backs onto it)
      { ...railing(e.x0, e.y0, Z, e.x0, e.y1, Z), h: TRUSS_H },
      // (the flight comes up at this end's corner)
      railing(e.x1, mid, Z, e.x1, e.y1, Z),
      railing(e.x1, e.y0, Z, FLIGHT_X, e.y0, H),
      railing(e.x1, mid, Z, FLIGHT_X, mid, H),
      railing(STEPS_X, l.y1, 0, FLIGHT_X, l.y1, H),
      railing(l.x0, l.y0, H, l.x1, l.y0, H),
      railing(l.x1, l.y0, H, l.x1, l.y1, H),
      railing(l.x1, l.y1, H, l.x0, l.y1, H),
    ],
    ramps: (() => {
      const x0 = e.x0 + 1.5;
      const depth = MINI_RUN + MINI_PLATFORM;
      const quarter = (id: string, y0: number, dir: RampDir) => ramp(id, x0, y0, x0 + MINI_W, y0 + depth, Z + MINI_H, dir, "quarter", MINI_PLATFORM, "wood", Z);
      return [quarter("mini-ramp-a", e.y0 + 1.5, "n"), quarter("mini-ramp-b", e.y1 - 1.5 - depth, "s")];
    })(),
  };
})();
/** Point inside a polygon (game coordinates). */
function inPoly(poly: readonly { x: number; y: number }[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** The entrepiso's steel posts: corners and along its edges, except where they'd stand in the piletón. */
function entrepisoPosts(): BoxObstacle[] {
  const e = ENTREPISO;
  const out: BoxObstacle[] = [];
  const at = (x: number, y: number, k: string) => {
    if (inPoly(PILETON_BAJO, x, y)) return;
    out.push(box(`entrepiso-post-${k}`, x - 1.4, y - 1.4, x + 1.4, y + 1.4, ENTREPISO_Z, "steel", "steel", false));
  };
  const nx = Math.max(1, Math.round((e.x1 - e.x0) / 50));
  for (let i = 0; i <= nx; i++) {
    const x = e.x0 + ((e.x1 - e.x0) * i) / nx;
    at(x, e.y0 + 1.5, `s${i}`);
    at(x, e.y1 - 1.5, `n${i}`);
  }
  // The block the stairs land on.
  out.push(box("entrepiso-landing", LANDING.x0, LANDING.y0, LANDING.x1, LANDING.y1, LANDING_H, "concrete", "concrete", false));
  return out;
}

/**
 * Chain-link between the entrepiso's posts, from the ground up to under its deck, along its two
 * short ends (like the photos; the long sides are open). Left open wherever the piletón runs under it.
 */
function entrepisoFences(): BoxObstacle[] {
  const e = ENTREPISO;
  const out: BoxObstacle[] = [];
  const corners = [
    [e.x0, e.y0],
    [e.x1, e.y0],
    [e.x1, e.y1],
    [e.x0, e.y1],
  ] as const;
  const STEP = 2;
  const CLEAR = 5;
  const clear = (x: number, y: number) => {
    for (const [dx, dy] of [[0, 0], [CLEAR, 0], [-CLEAR, 0], [0, CLEAR], [0, -CLEAR]] as const) if (inPoly(PILETON_BAJO, x + dx, y + dy)) return false;
    return true;
  };
  corners.forEach(([ax, ay], i) => {
    // Only its two short ends (east and west): the long sides stay open.
    if (i % 2 === 0) return;
    const [bx, by] = corners[(i + 1) % 4]!;
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(len / STEP));
    let start: number | null = null;
    const flush = (end: number) => {
      if (start === null) return;
      const t0 = start / n;
      const t1 = end / n;
      if ((t1 - t0) * len >= 6) {
        out.push(orientedBox(`entrepiso-fence-${i}-${start}`, ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, 2, ENTREPISO_Z - 3, "fence", "fence", false));
      }
      start = null;
    };
    for (let k = 0; k <= n; k++) {
      const ok = clear(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
      if (ok && start === null) start = k;
      if (!ok) flush(k - 1);
    }
    flush(n);
  });
  return out;
}

/**
 * The volcano by the left wall: round the column, a transition like the wallride columns' (a circle of
 * the same radius) but cut off at 90 cm with a steel coping, and a flat deck from the coping in to the
 * column. In plan a D: straight along both sides, a half circle round the front, and the back (facing
 * the fence) cut off flush with the column.
 */
const VOLCANO_H = m(0.9);
/** How far the transition runs across, for a circle of the wallride columns' radius reaching VOLCANO_H. */
const VOLCANO_RUN = Math.sqrt(WALLRIDE_FILLET ** 2 - (WALLRIDE_FILLET - VOLCANO_H) ** 2);
/** The deck between the coping and the column. */
const VOLCANO_DECK = 6;
function volcano(): Lobe {
  const col = rect(535.8, 995.8, 579, 1012.4);
  const reach = VOLCANO_DECK + VOLCANO_RUN;
  const cx = (col[0] + col[2]) / 2;
  const half = (col[2] - col[0]) / 2 + reach;
  const front = col[1] - reach;
  const back = col[3];
  // Straight sides from past the back (cut there) to the front, then a half circle round it.
  const outline: { x: number; y: number }[] = [{ x: cx - half, y: back + 30 }];
  for (let k = 0; k <= 24; k++) {
    const a = Math.PI - (Math.PI * k) / 24;
    outline.push({ x: cx + Math.cos(a) * half, y: front + half - Math.sin(a) * half });
  }
  outline.push({ x: cx + half, y: back + 30 });
  return { ...polyLobe(outline, -VOLCANO_H, VOLCANO_RUN), shape: "radius", coping: true, cut: { nx: 0, ny: 1, c: back } };
}

/** A bump: a smooth mound 60 cm high (plan circle centre and radius). */
const bump = (px: number, py: number, r: number): Lobe => {
  const c = P(px, py);
  return { ...lobe(c.x, c.y, c.x, c.y, r * S, -m(0.6), r * S), shape: "dome" };
};

const obstacles: readonly Obstacle[] = [
  ...outlineFence(),
  // Gradas along the top of the park and down its right side.
  ...gradas("gradas-nw", [427, 539], [967, 90], [800, 600]),
  ...gradas("gradas-ne", [967, 90], [1212, 414], [800, 600]),
  ...gradas("gradas-e", [1212, 414], [1213, 1058], [800, 600]),

  // Pro bowl (with its cradle and bump), tube, intermediate bowls and the crail: one connected pool (deepest wins where they overlap).
  {
    ...pool(
      "bowls",
      "curve",
      [PRO_LOBE, deepEnd(), rollIn(), cradleLobe(), tubeChannel(), polyLobe(INTERMEDIO_A, INTERMEDIO_DEPTH, 34, LEVEL.intermedio), polyLobe(INTERMEDIO_B, INTERMEDIO_DEPTH, 32, LEVEL.intermedio), crailChannel(), crailHump(), extensionLip(), bump(918.5, 466.2, 56.4)],
      true,
      "tagged",
    ),
    bare: BARE_RIMS,
  },
  ...tubeSides(),

  // Bowl principiante (70 cm).
  pool("bowl-principiante", "curve", [polyLobe(PRINCIPIANTE, m(0.7), 24, LEVEL.amateur)], true, "tagged"),

  // Wall rides: a transition at the foot of a column (by the pro bowl), and the beginner bowl's wall into its column.
  // Wallride columns: a transition all round the foot, up into the column's sides.
  // (1.5 m toward the fence from where the plan had it, clear of the pro bowl's deep end)
  { ...column("column-wallride", 492.2, 599, 535.4, 615.7), fillet: WALLRIDE_FILLET },
  { ...quadBox("column-principiante", [[891.6, 687.5], [934.7, 691.4], [933.2, 708], [890.1, 704.1]], CEILING, "pillar", false, -m(2)), tags: true, fillet: WALLRIDE_FILLET },

  // Volcano: a quarter pipe round three sides of a column (the blue U by the left wall), with coping and a little deck on top.
  column("column-volcano", 535.8, 995.8, 579, 1012.4),
  pool("volcano", "bank", [volcano()], false, "concrete"),

  // Two steps with a transition down from the higher one.
  { ...B("step-low", 673.4, 960.8, 700.4, 1101.8, m(0.3), "concrete", "graffiti", true), tags: true, tone: "bowl", metalEdges: true },
  { ...B("step-high", 700.4, 948.8, 718.6, 1113.8, m(0.6), "concrete", "graffiti", true), tags: true, tone: "bowl", metalEdges: true },
  { ...R("step-transition", 718.6, 948.8, 736.5, 1113.8, m(0.6), "left", "quarter", "concrete"), tone: "bowl" },

  // Piletón alto: bank all round, its right wall a curved transition.
  pool(
    "piletón-alto",
    "bank",
    [
      { ...ALTO, paint: LEVEL.amateur },
      // Where the stairs come down, the floor runs right up to the edge.
      polyLobe([P(1100, 1464), P(1152, 1458), P(1157, 1538), P(1105, 1544)], STAIR_FLOOR, 2),
      // The pyramid: a raised lobe standing on the inclined floor.
      { ...polyLobe(PIRAMIDE, -PYRAMID_H, PYRAMID_BANK), shape: "bank" },
    ],
    false,
    "concrete",
  ),
  pool("piletón-alto-transición", "curve", [polyLobe(ALTO_TRANSICION, m(1.5), 34)], false, "concrete"),
  // Stairs down into it (turned a little, as on the plan).
  ...STAIRS.map((q, i) => quadBox(`stair-${i + 1}`, q, (-STAIR_FLOOR * (i + 1)) / 5, "concrete", false, -STAIR_FLOOR)),
  // A wallride column like the others (it used to stand in a half volcano with coping).
  { ...column("column-alto", 718.6, 1369.2, 761.9, 1385.8, -m(2.5)), fillet: WALLRIDE_FILLET },

  // Piletón bajo: inclined, 1 m at its deep end.
  pool("piletón-bajo", "bank", [{ ...incline(polyLobe(PILETON_BAJO, m(1), 34), [640, 1690], m(1), [1140, 1690], m(0.4)), paint: LEVEL.principiante }], false, "concrete"),

  // Bump at the end.
  pool("bump", "bank", [bump(1108.1, 1845, 56.4)], false, "concrete"),

  // The entrepiso's posts and stairs, and the chain-link between its posts.
  ...entrepisoPosts(),
  ...entrepisoFences(),

  // Highway columns (Layer 4 of the plan).
  column("column-1", 710.1, 911, 753.3, 927.7),
  column("column-2", 1065.2, 582.4, 1108.5, 599),
  column("column-3", 663.4, 431.2, 706.7, 447.8),
  column("column-4", 850.9, 255.2, 894.1, 271.8),
  column("column-5", 907.9, 1132.9, 951.2, 1149.5),
  column("column-6", 1086.1, 1105.3, 1129.4, 1121.9),
  column("column-7", 545.4, 1380.6, 588.7, 1397.2),
  column("column-8", 902.8, 1573.1, 946, 1589.7),
  column("column-9", 1064.8, 1572.6, 1108.1, 1589.2),
  // (moved from game x1235 y320, out of the way)
  columnAt("column-10", 1108, 460),
  // A metre clear of the entrepiso's fence (it ends at y348.7 right above it).
  columnAt("column-11", 1153, 378),
  // The drainpipe down the column's side (drain-pipe.ts draws it).
  { ...box("drain-pipe", DRAIN_PIPE.foot.x - DRAIN_PIPE.r, DRAIN_PIPE.foot.y - DRAIN_PIPE.r, DRAIN_PIPE.foot.x + DRAIN_PIPE.r, DRAIN_PIPE.foot.y + DRAIN_PIPE.r, DRAIN_PIPE.top, "steel", "steel", false), hidden: true },
  // Drinking fountains by the columns: collision for the concrete foot and the pipes (fountains.ts draws them).
  ...FOUNTAINS.flatMap((f, i) => [
    { ...box(`fountain-${i}`, f.x - FOUNTAIN_R, f.y - FOUNTAIN_R, f.x + FOUNTAIN_R, f.y + FOUNTAIN_R, FOUNTAIN_FOOT, "concrete", "concrete", false), hidden: true },
    { ...box(`fountain-${i}-pipes`, f.x - 2.5, f.y - 2.5, f.x + 2.5, f.y + 2.5, m(1.15), "steel", "steel", false), hidden: true },
  ]),
];

/** A ledge over the pyramid, along plan points a to b: up its bank, across the top, down the other side. */
function overPyramid(id: string, a: readonly [number, number], b: readonly [number, number], material: Rail["material"]): Rail[] {
  const H = 6;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // The bank's width along this line, in plan units.
  const bank = Math.min(len / 3, PYRAMID_BANK / S + 4);
  const at = (t: number) => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len] as const;
  const h = (t: number, top: boolean) => altoFloor(...at(t)) + (top ? PYRAMID_H : 0) + H;
  const p0 = at(0);
  const p1 = at(bank);
  const p2 = at(len - bank);
  const p3 = at(len);
  return [
    rail(`${id}-up`, p0[0], p0[1], p1[0], p1[1], h(0, false), h(bank, true), material),
    rail(`${id}-top`, p1[0], p1[1], p2[0], p2[1], h(bank, true), h(len - bank, true), material),
    rail(`${id}-down`, p2[0], p2[1], p3[0], p3[1], h(len - bank, true), h(len, false), material),
  ];
}

const rails: readonly Rail[] = [
  // Barra cuadrada and barra circular, by the left wall.
  rail("barra-cuadrada", 502.3, 959, 497.5, 1053.4, 7),
  rail("barra-circular", 538.1, 1438.9, 561.5, 1555.2, 7),
  // The pyramid: two hubbas and the round bar across it.
  ...overPyramid("hubba-pyramid-left", [879.7, 1255.7], [900.5, 1381.9], "concrete"),
  ...overPyramid("hubba-pyramid-right", [1021.6, 1252.4], [991, 1376.6], "concrete"),
  ...overPyramid("barra-pyramid", [945.6, 1264], [945.6, 1376.9], "steel"),
  // Hubba from the deck down the piletón alto's bank.
  // Straight along the plan's rectangle (and as wide): its top end comes up out of the deck, flush with
  // it, to 40 cm where the bank starts, then runs down the bank (flat to down).
  { ...rail("hubba-bank-top", 654.4, 1171.2, 674.7, 1191.5, -0.6, 6, "concrete"), width: 18.89 * S },
  { ...rail("hubba-bank", 674.7, 1191.5, 726.9, 1243.6, 6, altoFloor(726.9, 1243.6) + 6, "concrete"), width: 18.89 * S },
];

/**
 * Facing down the park from the entrance, a little off square: straight ahead (Math.PI) the first pushes
 * ended dead against the entrepiso's stairs; this way they pass by Christian and out to the open floor.
 */
const START_HEADING = Math.PI + 0.24;

export const VILLA_LURO: MapDef = {
  id: "villa-luro",
  name: "Villa Luro",
  width: WIDTH,
  height: HEIGHT,
  outside: m(10),
  theme: "underpass",
  obstacles,
  rails,
  slowZones: [],
  spawn: { x: gx(1935), y: gy(900), heading: START_HEADING },
  // Where you can start (start screen), by level. World units; each on a floor, facing something to ride.
  areas: [
    // Beginners start at the park's entrance.
    // (anywhere round the entrance, in Julián's circle (23-dic): the same start every time wore a mark on the floor)
    { id: "principiante", name: "Principiante", x: gx(1935), y: gy(900), heading: START_HEADING, spread: { x: 1298, y: 231, r: 70 } },
    { id: "amateur", name: "Amateur", x: 794 + ORIGIN, y: 268 + ORIGIN, heading: 0.6 },
    { id: "avanzado", name: "Avanzado", x: 653 + ORIGIN, y: 177 + ORIGIN, heading: Math.PI },
    { id: "pro", name: "Profesional", x: 330 + ORIGIN, y: 265 + ORIGIN, heading: 1.1 },
  ],
  shells: [TUBE, CRADLE, CRAIL],
  entrepisos: [ENTREPISO_DEF],
};
