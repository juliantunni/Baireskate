import { bowl, box, lobe, perimeter, polyLobe, pool, ramp, type BoxObstacle, type Lobe, type MapDef, type Obstacle, type PoolObstacle, type Rail, type RampDir } from "./types";
import { AMATEUR, INTERMEDIO_A, INTERMEDIO_B, PARK, PILETON_ALTO, PILETON_BAJO, PRO } from "./villa-luro-v1-shapes";

/**
 * Skatepark de Villa Luro, under the Perito Moreno highway at Av. Rivadavia
 * 9300 (Rivadavia y Cervantes, Buenos Aires).
 *
 * Traced from the park's annotated plan (with heights): the park's outline
 * and every bowl's and piletón's outline are the plan's own lines
 * (villa-luro-shapes.ts, generated from the image). Everything else is
 * placed here in plan pixels.
 *
 * The plan runs top to bottom; the game runs it left to right, turned a
 * quarter (not mirrored). One plan pixel is 0.84 units (~5.6 cm at 15 units
 * per metre).
 *
 *   Pro bowl (red): 4 m on the side lobe, 3 m on the other side, a bump in
 *     the middle, the cradle at its far end, the tube out of its corner.
 *   Tube (violet): full pipe down into the intermediate bowl.
 *   Amateur (green, 70 cm), sharing a spine with the intermediate (1.5 m),
 *     which joins its second bowl through the crail (a short channel).
 *   Wall rides: transitions into two columns. Half volcano with coping into
 *     a column (1 m). Box with a mini quarter (50 cm).
 *   Piletón alto: inclined floor down to 2 m by the stairs; funbox with a
 *     curved ledge, two hubbas (sloped down its banks) and a rail; a hubba
 *     from the deck down its bank; a half
 *     volcano into the column that stands in it.
 *   Piletón bajo: inclined floor, 1 m at its deep end, under the entrepiso.
 *   Bump at the end. Rails (barandas) where the plan marks them.
 */

const S = 0.84;
/** Plan y (down the plan) to game x. */
const gx = (py: number) => (py + 10) * S;
/** Plan x (across the plan) to game y: the plan's right side is the game's top. */
const gy = (px: number) => (765 - px) * S;
/** Metres to game units. */
const m = (metres: number) => metres * 15;

const WIDTH = 1300;
const HEIGHT = 560;
/** Highway deck height (the columns reach it). */
const CEILING = 115;

/** Floor paint colours for the level outlines. */
const LEVEL_COLOURS = {
  pro: 0xc8343c,
  tube: 0x5860b8,
  intermediate: 0xe0b830,
  amateur: 0x38a058,
  beginner: 0x3c9ad8,
} as const;

/** Game rectangle from a plan rectangle (either corner order). */
function rect(px0: number, py0: number, px1: number, py1: number): [number, number, number, number] {
  return [Math.min(gx(py0), gx(py1)), Math.min(gy(px0), gy(px1)), Math.max(gx(py0), gx(py1)), Math.max(gy(px0), gy(px1))];
}
const B = (id: string, px0: number, py0: number, px1: number, py1: number, h: number, top: BoxObstacle["top"], side: BoxObstacle["side"], grindable: boolean): BoxObstacle =>
  box(id, ...rect(px0, py0, px1, py1), h, top, side, grindable);
/** Which way a ramp rises, in plan terms. */
type PlanDir = "up" | "down" | "left" | "right";
const DIR: Record<PlanDir, RampDir> = { up: "w", down: "e", left: "s", right: "n" };
const R = (id: string, px0: number, py0: number, px1: number, py1: number, h: number, dir: PlanDir, curve: "quarter" | "kicker", deck: number, material: BoxObstacle["top"], base = 0) =>
  ramp(id, ...rect(px0, py0, px1, py1), h, DIR[dir], curve, deck, material, base);
const column = (id: string, px: number, py: number): BoxObstacle => box(id, gx(py) - 15, gy(px) - 15, gx(py) + 15, gy(px) + 15, CEILING, "concrete", "pillar", false);
const sunk = (b: BoxObstacle, floor: number): BoxObstacle => ({ ...b, floor });
const painted = (p: PoolObstacle, paint: number): PoolObstacle => ({ ...p, paint });
const rail = (id: string, px0: number, py0: number, px1: number, py1: number, h: number): Rail => ({ id, ax: gx(py0), ay: gy(px0), bx: gx(py1), by: gy(px1), h, material: "steel" });
/** Floor inclined along a game axis: `from` deep at one coordinate, `to` deep at another. */
function incline(l: Lobe, axis: "x" | "y", at0: number, depth0: number, at1: number, depth1: number): Lobe {
  const g = (depth1 - depth0) / (at1 - at0);
  return { ...l, depth: depth0, slope: axis === "x" ? { x0: at0, y0: 0, gx: g, gy: 0 } : { x0: 0, y0: at0, gx: 0, gy: g } };
}

/** The park's outline: fence posts along it, close enough to make a wall. */
function outlineFence(): BoxObstacle[] {
  const out: BoxObstacle[] = [];
  const STEP = 7;
  PARK.forEach((a, i) => {
    const b = PARK[(i + 1) % PARK.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < len; d += STEP) {
      const x = a.x + ((b.x - a.x) * d) / len;
      const y = a.y + ((b.y - a.y) * d) / len;
      out.push(box(`outline-${i}-${Math.round(d)}`, x - 5, y - 5, x + 5, y + 5, 36, "fence", "fence", false));
    }
  });
  return out;
}

// --- The tube -------------------------------------------------------------------
/** Its channel runs from inside the pro bowl to inside the intermediate one, its floor falling from the one to the other. */
const TUBE_A = { x: gx(412), y: gy(582) };
const TUBE_B = { x: gx(515), y: gy(632) };
const TUBE_R = 26;
function tubeChannel(): Lobe {
  const len = Math.hypot(TUBE_B.x - TUBE_A.x, TUBE_B.y - TUBE_A.y);
  const ux = (TUBE_B.x - TUBE_A.x) / len;
  const uy = (TUBE_B.y - TUBE_A.y) / len;
  const drop = (m(1.5) - m(3)) / len;
  return { ...lobe(TUBE_A.x, TUBE_A.y, TUBE_B.x, TUBE_B.y, TUBE_R, m(3), TUBE_R), slope: { x0: TUBE_A.x, y0: TUBE_A.y, gx: ux * drop, gy: uy * drop }, paint: LEVEL_COLOURS.tube };
}
/** The ring over the stretch between the two bowls' rims. */
const TUBE = { ax: gx(437.2), ay: gy(594.2), bx: gx(489.2), by: gy(619.5), r: TUBE_R, cz: -m(2.4) + TUBE_R } as const;
/** Low footings along both rims of the tube, where its shell rises: you can't ride out over them. */
function tubeFootings(): BoxObstacle[] {
  const len = Math.hypot(TUBE.bx - TUBE.ax, TUBE.by - TUBE.ay);
  const ux = (TUBE.bx - TUBE.ax) / len;
  const uy = (TUBE.by - TUBE.ay) / len;
  const out: BoxObstacle[] = [];
  for (const side of [-1, 1]) {
    for (let d = 4; d < len; d += 6) {
      const x = TUBE.ax + ux * d - uy * side * (TUBE.r + 2);
      const y = TUBE.ay + uy * d + ux * side * (TUBE.r + 2);
      out.push(box(`tube-footing-${side}-${d}`, x - 3.5, y - 3.5, x + 3.5, y + 3.5, 8, "concrete", "concrete", false));
    }
  }
  return out;
}

// --- Piletón alto: its floor and what stands on it --------------------------------
/** Inclined: about 1 m deep at its top end, 2 m by the stairs. */
const ALTO = incline(polyLobe(PILETON_ALTO, m(1), 40), "x", gx(830), m(1), gx(1110), m(2));
const altoFloor = (py: number) => -(m(1) + ((m(2) - m(1)) * (gx(py) - gx(830))) / (gx(1110) - gx(830)));
/** Funbox: a hexagon about 80 cm tall on the inclined floor, its top flat. */
const FUNBOX_TOP = altoFloor(1010) + m(0.8);

const obstacles: readonly Obstacle[] = [
  ...perimeter("fence", WIDTH, HEIGHT),
  ...outlineFence(),

  // Pro bowl, tube, intermediate bowls and the crail: one connected pool (deepest wins where they overlap).
  painted(
    pool(
      "bowls",
      "curve",
      [
        // 4 m at the side lobe, 3 m on the far side.
        incline(polyLobe(PRO, m(3), 58), "y", gy(670), m(3), gy(260), m(4)),
        tubeChannel(),
        polyLobe(INTERMEDIO_A, m(1.5), 34, LEVEL_COLOURS.intermediate),
        polyLobe(INTERMEDIO_B, m(1.5), 32, LEVEL_COLOURS.intermediate),
        // Crail: the short channel between the two intermediate bowls.
        { ...lobe(gx(684), gy(535), gx(718), gy(535), 15, m(1.2), 15), paint: LEVEL_COLOURS.tube },
      ],
      true,
      "tagged",
    ),
    LEVEL_COLOURS.pro,
  ),
  ...tubeFootings(),
  // The bump in the middle of the pro bowl's floor.
  { ...bowl("bowl-bump", gx(256), gy(492), 12, 0, 44, 0, 18, 18, "concrete"), base: -(m(3) + (m(1) * (gy(492) - gy(670))) / (gy(260) - gy(670))) },
  // Amateur bowl (70 cm), sharing the spine with the intermediate one.
  painted(pool("bowl-amateur", "curve", [polyLobe(AMATEUR, m(0.7), 24)], true, "tagged"), LEVEL_COLOURS.amateur),

  // Wall rides: a transition at the foot of a column, by the pro bowl and on the amateur bowl's rim.
  column("column-wallride", 190, 366),
  { ...R("wallride", 172, 384, 208, 404, 30, "up", "quarter", 0, "concrete"), wall: true },
  column("column-amateur", 515, 452),
  { ...R("wallride-amateur", 497, 470, 533, 488, 26, "up", "quarter", 0, "concrete"), wall: true },
  // Half volcano with coping (1 m), running into a column.
  column("column-volcano", 194, 692),
  bowl("half-volcano", gx(692), gy(194), 18, 2, 42, 0, m(1), m(1), "graffiti"),

  // Box with a mini quarter against it (50 cm).
  B("cajon", 305, 650, 335, 770, m(0.5), "concrete", "graffiti", true),
  R("mini-quarter", 335, 650, 356, 770, m(0.5), "left", "quarter", 0, "concrete"),

  // Piletón alto.
  painted(
    pool(
      "piletón-alto",
      "bank",
      [
        ALTO,
        // Where the stairs come down, the floor runs right up to the edge.
        polyLobe(
          [
            { x: gx(1072), y: gy(635) },
            { x: gx(1072), y: gy(702) },
            { x: gx(1128), y: gy(702) },
            { x: gx(1128), y: gy(635) },
          ],
          m(2),
          2,
        ),
      ],
      false,
      "concrete",
    ),
    LEVEL_COLOURS.amateur,
  ),
  // Funbox: flat top, banks on all four sides.
  sunk(B("funbox", 420, 925, 615, 975, FUNBOX_TOP, "concrete", "graffiti", true), altoFloor(1010) - 4),
  { ...R("funbox-up", 400, 890, 635, 925, FUNBOX_TOP, "down", "kicker", 0, "concrete", altoFloor(900)), onFloor: true },
  { ...R("funbox-down", 400, 975, 635, 1010, FUNBOX_TOP, "up", "kicker", 0, "concrete", altoFloor(1010)), onFloor: true },
  { ...R("funbox-left", 372, 925, 420, 975, FUNBOX_TOP, "right", "kicker", 0, "concrete", altoFloor(950)), onFloor: true },
  { ...R("funbox-right", 615, 925, 663, 975, FUNBOX_TOP, "left", "kicker", 0, "concrete", altoFloor(950)), onFloor: true },
  // Curved ledge along the top (the two hubbas across it are below, with the rails).
  sunk(B("funbox-ledge", 425, 941, 610, 957, FUNBOX_TOP + 5, "tagged", "graffiti", true), FUNBOX_TOP),
  // Half volcano into the column that stands in the piletón.
  column("column-alto", 336, 997),
  { ...bowl("half-volcano-alto", gx(997), gy(336), 18, 2, 40, 0, m(0.8), m(0.8), "graffiti"), base: altoFloor(997) },
  // Stairs down into it.
  sunk(B("stair-1", 635, 1114, 702, 1128, -m(0.5), "concrete", "concrete", false), -m(2)),
  sunk(B("stair-2", 635, 1100, 702, 1114, -m(1), "concrete", "concrete", false), -m(2)),
  sunk(B("stair-3", 635, 1086, 702, 1100, -m(1.5), "concrete", "concrete", false), -m(2)),

  // Piletón bajo: inclined, 1 m at its deep end.
  painted(pool("piletón-bajo", "bank", [incline(polyLobe(PILETON_BAJO, m(1), 34), "y", gy(260), m(1), gy(700), m(0.4))], false, "concrete"), LEVEL_COLOURS.beginner),

  // Bump at the end.
  bowl("bump", gx(1386), gy(653), 16, 0, 40, 0, m(0.8), m(0.8), "concrete"),

  // Highway columns, where the plan marks them.
  column("column-1", 442, 91),
  column("column-2", 294, 232),
  column("column-3", 639, 366),
  column("column-4", 338, 621),
  column("column-5", 648, 781),
  column("column-6", 494, 807),
  column("column-7", 189, 1007),
  column("column-8", 489, 1168),
  column("column-9", 631, 1174),
  column("column-10", 354, 1439),
];

const rails: readonly Rail[] = [
  // Barandas, where the plan marks them.
  rail("baranda-volcano", 160, 618, 160, 714, 6),
  rail("baranda-alto", 185, 1044, 185, 1152, 6),
  rail("baranda-funbox", 513, 903, 513, 990, FUNBOX_TOP + 6),
  // Hubba down the piletón alto's bank, from the deck to its floor.
  { ...rail("hubba-bank", 266, 816, 322, 872, 6), hb: -9, material: "concrete" },
  // The funbox's two hubbas: up one bank, across the top, down the other.
  ...funboxHubba("hubba-left", 472, 458),
  ...funboxHubba("hubba-right", 565, 552),
];

/** A hubba across the funbox, slanted from plan x `xTop` (its far end) to `xBottom`: three ledges, sloped on the banks. */
function funboxHubba(id: string, xTop: number, xBottom: number): Rail[] {
  const x = (py: number) => xTop + ((xBottom - xTop) * (py - 895)) / (1000 - 895);
  const H = 6;
  const seg = (part: string, py0: number, h0: number, py1: number, h1: number): Rail => ({ ...rail(`${id}-${part}`, x(py0), py0, x(py1), py1, h0), hb: h1, material: "concrete" });
  return [
    seg("up", 895, altoFloor(895) + H, 925, FUNBOX_TOP + H),
    seg("top", 925, FUNBOX_TOP + H, 975, FUNBOX_TOP + H),
    seg("down", 975, FUNBOX_TOP + H, 1005, altoFloor(1005) + H),
  ];
}

export const VILLA_LURO_V1: MapDef = {
  id: "villa-luro-v1",
  name: "Villa Luro (plano anterior)",
  width: WIDTH,
  height: HEIGHT,
  theme: "underpass",
  obstacles,
  rails,
  slowZones: [],
  spawn: { x: gx(1410), y: gy(460), heading: Math.PI },
  tubes: [TUBE],
  // The entrepiso over the piletón bajo.
  entrepisos: [{ x0: gx(1165), y0: gy(466), x1: gx(1338), y1: gy(338), z: 72 }],
};
