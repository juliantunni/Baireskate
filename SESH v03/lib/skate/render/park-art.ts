import { MARGIN_TILES, TILE } from "../constants";
import { OBSTACLES, THEME, TOWEL_ZONES, WORLD_H as PARK_H, WORLD_W as PARK_W, type Material } from "../world";
import { gbcColor, hexToRgb, type RGB } from "./color";

/**
 * Procedural pixel art for the giant kitchen, Gold/Silver style: every
 * surface is a 4-shade GBC ramp with a strictly repeating pattern.
 */

const ramp = (...hex: [string, string, string, string]) => hex.map((h) => gbcColor(hexToRgb(h))) as [RGB, RGB, RGB, RGB];

/** Each ramp: lightest, light, dark, darkest. */
const GRASS = ramp("#78a058", "#4c7834", "#2c5020", "#102408");
const WOOD = ramp("#e0b070", "#c08848", "#8a5a28", "#3c2410");
const BARK = WOOD;
const CARD = ramp("#f8d848", "#e03c30", "#a02020", "#401010");
const TEA = ramp("#c0f0e0", "#40a088", "#206850", "#0c3028");
const BOOK_BLUE = ramp("#a8c0f0", "#4868b8", "#283c78", "#101830");
const BOOK_RED = ramp("#f8b0a0", "#c04038", "#802420", "#300c0c");
const PAGES = ramp("#fcf8e8", "#e8e0c0", "#b8ac88", "#504830");
const STEEL = ramp("#ffffff", "#ccd0dc", "#8890a0", "#303440");
const CERAMIC = ramp("#ffffff", "#eaeef2", "#b4c0d4", "#3858a0");
const SPONGE = ramp("#f8f080", "#e8cc30", "#a89018", "#403808");
const SCRUB = ramp("#90d868", "#4c9830", "#2c6018", "#102808");
const PLINTH = ramp("#fcf8f0", "#e4dccc", "#b4aa98", "#403830");
const TRAY = ramp("#c0c0c8", "#888890", "#55555e", "#202028");
const FLOOR_A = ramp("#f0e6cc", "#e2d4b4", "#c4b494", "#6c5c44");
const FLOOR_B = ramp("#d8a27c", "#c48862", "#9c6444", "#4c2c1c");
const TOWEL = ramp("#fcfcfc", "#9cc0f0", "#4878c8", "#20385c");
const CONCRETE = ramp("#d6d4ce", "#bcbab4", "#94928c", "#4c4a48");
const SIDEWALK = ramp("#c8c4bc", "#aca8a0", "#84807a", "#403c38");
const FENCE = ramp("#a0a8b0", "#707880", "#40484f", "#181c20");
/** Spray colours for the procedural tags (shapes are made up, not copies of real pieces). */
const SPRAY: readonly RGB[] = ["#f04890", "#48c848", "#f8d830", "#3870e0", "#f07830", "#a050e0"].map((h) => gbcColor(hexToRgb(h)));
const SPRAY_INK = gbcColor(hexToRgb("#181820"));

export const ATLAS_CELL = 16;
/** Side faces are painted this tall, so the toaster's walls don't stretch. */
export const ATLAS_H = 128;

const MATERIALS: readonly Material[] = [
  "wood",
  "cardboard",
  "teabox",
  "bookBlue",
  "bookRed",
  "steel",
  "ceramic",
  "sponge",
  "plinth",
  "tray",
  "concrete",
  "graffiti",
  "pillar",
  "fence",
  "tagged",
];

/** Atlas column per material face: top, front, side (3 columns each, in MATERIALS order). */
export const ATLAS = Object.fromEntries(MATERIALS.map((m, i) => [m, { top: i * 3, front: i * 3 + 1, side: i * 3 + 2 }])) as Record<
  Material,
  { top: number; front: number; side: number }
>;
export const ATLAS_COLUMNS = MATERIALS.length * 3;
export const ATLAS_W = ATLAS_COLUMNS * ATLAS_CELL;

/** A colour, or null for a see-through texel (the fence). */
type Painter = (px: number, py: number) => RGB | null;

function put(out: Uint8ClampedArray, width: number, x: number, y: number, rgb: RGB, alpha = 255): void {
  const i = (y * width + x) * 4;
  out[i] = rgb[0];
  out[i + 1] = rgb[1];
  out[i + 2] = rgb[2];
  out[i + 3] = alpha;
}

const tone = (palette: readonly RGB[], i: number, shade: number) => palette[Math.min(3, i + shade)] as RGB;
/** Rows counted up from the floor: face textures are anchored at the bottom. */
const up = (py: number) => ATLAS_H - 1 - py;

const woodTop: Painter = (px, py) => {
  if (py % 4 === 3) return WOOD[2];
  if (py % 4 === 0) return WOOD[0];
  if ((px + Math.floor(py / 4) * 5) % 16 === 0) return WOOD[2];
  return WOOD[1];
};
const woodFace = (shade: number): Painter => (px, py) => {
  if (py % 4 === 3) return tone(WOOD, 2, shade);
  if ((px + Math.floor(py / 4) * 7) % 16 === 0) return tone(WOOD, 2, shade);
  return tone(WOOD, 1, shade);
};

/** Cereal box: red with a yellow band and big round "O"s. */
const cardTop: Painter = (px, py) => {
  const ly = py % 16;
  const d = Math.hypot((px % 16) - 7.5, ly - 7.5);
  if (d < 5.5 && d > 3) return CARD[0];
  if (ly === 0 || ly === 15) return CARD[2];
  return CARD[1];
};
const cardFace = (shade: number): Painter => (px, py) => {
  const r = up(py) % 28;
  if (r === 27) return tone(CARD, 2, shade);
  if (r >= 9 && r <= 13) return (px + r) % 6 === 0 ? tone(CARD, 1, shade) : CARD[0];
  return tone(CARD, 1, shade);
};

const teaTop: Painter = (px, py) => {
  if (px % 16 === 0 || py % 16 === 0) return TEA[2];
  if (py % 16 >= 6 && py % 16 <= 9 && px % 16 >= 3 && px % 16 <= 12) return TEA[0];
  return TEA[1];
};
const teaFace = (shade: number): Painter => (px, py) => {
  const r = up(py) % 22;
  if (r >= 8 && r <= 12 && px % 16 >= 2 && px % 16 <= 13) return r === 10 ? tone(TEA, 2, 0) : TEA[0];
  if (r === 21) return tone(TEA, 2, shade);
  return tone(TEA, 1, shade);
};

/** Books: cover on top, stacked pages on the sides (one book every 16 texels). */
const bookTop = (cover: readonly RGB[]): Painter => (px, py) => {
  const lx = px % 16;
  const ly = py % 16;
  if (lx === 0 || ly === 0) return cover[2] as RGB;
  if (lx === 1 || ly === 1) return cover[0] as RGB;
  if (ly >= 6 && ly <= 8 && lx >= 4 && lx <= 11) return PAGES[0];
  return cover[1] as RGB;
};
const bookFace = (cover: readonly RGB[], shade: number): Painter => (px, py) => {
  const r = up(py) % 16;
  if (r <= 1 || r >= 14) return tone(cover, 1, shade);
  if (px % 16 === 15) return tone(PAGES, 2, shade);
  return r % 2 === 0 ? tone(PAGES, 0, shade) : tone(PAGES, 1, shade);
};

/** Toaster: brushed chrome, two dark slots on top. */
const steelTop: Painter = (px, py) => {
  const ly = py % 16;
  const lx = px % 16;
  if ((ly === 4 || ly === 5 || ly === 10 || ly === 11) && lx >= 2 && lx <= 13) return ly % 2 === 0 ? STEEL[3] : STEEL[2];
  return py % 2 === 0 ? STEEL[0] : STEEL[1];
};
const steelFace = (shade: number): Painter => (px, py) => {
  const lx = px % 16;
  if (lx === 3 || lx === 4) return STEEL[0];
  if (lx === 12) return tone(STEEL, 2, shade);
  if (up(py) < 3) return tone(STEEL, 2, shade);
  return tone(STEEL, 1, shade);
};

/** Ceramic: glossy white, blue band under the rim. */
const ceramicTop: Painter = (px, py) => ((px * 3 + py * 5) % 23 === 0 ? CERAMIC[2] : (px + py) % 11 === 0 ? CERAMIC[0] : CERAMIC[1]);
const ceramicFace = (shade: number): Painter => (px, py) => {
  const r = up(py);
  if (py <= 1) return CERAMIC[0];
  if (py >= 3 && py <= 5) return CERAMIC[3];
  if (r < 2) return tone(CERAMIC, 2, shade);
  return tone(CERAMIC, 1, shade);
};

/** Sponge: green scrub pad on yellow foam with holes. */
const spongeTop: Painter = (px, py) => ((px + py * 2) % 5 === 0 ? SCRUB[2] : (px * 2 + py) % 7 === 0 ? SCRUB[0] : SCRUB[1]);
const spongeFace = (shade: number): Painter => (px, py) => {
  const r = up(py);
  if (r >= 9) return r === 9 ? tone(SCRUB, 2, 0) : tone(SCRUB, 1, shade);
  if ((px * 5 + r * 3) % 9 === 0) return tone(SPONGE, 2, shade);
  return tone(SPONGE, 1, shade);
};

/** Cabinet plinth / baseboard. */
const plinthTop: Painter = (px, py) => (py % 16 === 15 ? PLINTH[2] : PLINTH[1]);
const plinthFace = (shade: number): Painter => (px, py) => {
  const r = up(py);
  if (r === 3 || r === 30) return tone(PLINTH, 2, shade);
  if (r === 31 || r === 4) return PLINTH[0];
  return tone(PLINTH, 1, shade);
};

/** Baking tray: dark metal with a rolled lip and rivets. */
const trayTop: Painter = (px, py) => {
  if (py % 16 === 0) return TRAY[0];
  if ((px % 8 === 3) && (py % 8 === 3)) return TRAY[3];
  return (px + py) % 2 === 0 ? TRAY[1] : TRAY[2];
};
const trayFace = (shade: number): Painter => (px, py) => {
  if (py === 0) return TRAY[0];
  if (px % 16 === 0) return tone(TRAY, 3, 0);
  return tone(TRAY, 2, shade);
};

// --- Under the highway: concrete and spray paint ---------------------------------------

function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Poured concrete: fine speckle and formwork joints. */
const concreteTop: Painter = (px, py) => {
  if (px % 32 === 31 || py % 32 === 31) return CONCRETE[2];
  const n = hash2(px, py);
  return n < 0.08 ? CONCRETE[2] : n > 0.93 ? CONCRETE[0] : CONCRETE[1];
};
const concreteFace = (shade: number): Painter => (px, py) => {
  if (py <= 1) return CONCRETE[0];
  const n = hash2(px + 91, py);
  if (up(py) < 3) return tone(CONCRETE, 2, shade);
  return n < 0.07 ? tone(CONCRETE, 2, shade) : tone(CONCRETE, 1, shade);
};

/**
 * Made-up spray-paint pieces: chunky rounded blobs of colour with a dark
 * outline, laid out on a jittered grid so walls look covered in tags.
 */
function spray(px: number, py: number, density: number): RGB | null {
  const cell = 24;
  const cx = Math.floor(px / cell);
  const cy = Math.floor(py / cell);
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gx = cx + ox;
      const gy = cy + oy;
      if (hash2(gx * 7 + 3, gy * 5 + 1) > density) continue;
      const bx = gx * cell + 4 + hash2(gx, gy * 3) * 16;
      const by = gy * cell + 4 + hash2(gx * 5, gy) * 16;
      const rx = 7 + hash2(gx + 11, gy) * 9;
      const ry = 5 + hash2(gx, gy + 17) * 6;
      const d = ((px - bx) / rx) ** 2 + ((py - by) / ry) ** 2;
      if (d > 1.25) continue;
      if (d > 0.85) return SPRAY_INK;
      const color = SPRAY[Math.floor(hash2(gx + 5, gy + 9) * SPRAY.length)] ?? SPRAY[0] ?? SPRAY_INK;
      // A highlight stripe through the letter like a fill-in.
      return Math.abs(py - by + (px - bx) * 0.3) < 1 ? CONCRETE[0] : color;
    }
  }
  return null;
}

const graffitiFace = (shade: number): Painter => (px, py) => spray(px, up(py), 0.55) ?? concreteFace(shade)(px, py);
const taggedTop: Painter = (px, py) => spray(px + 400, py + 300, 0.12) ?? concreteTop(px, py);
/** Highway column: graffiti up to head height, bare formwork concrete above. */
const pillarFace = (shade: number): Painter => (px, py) => {
  if (up(py) < 44) return spray(px + 50, up(py), 0.6) ?? concreteFace(shade)(px, py);
  return px % 16 === 0 ? tone(CONCRETE, 2, shade) : tone(CONCRETE, 1, shade);
};
/** Chain-link fence: wire diamonds you can see through, a pipe on top. */
const fenceTop: Painter = (px, py) => (py % 16 < 3 ? FENCE[1] : null);
const fenceFace = (shade: number): Painter => (px, py) => {
  if (py <= 2) return tone(FENCE, 0, shade);
  if (px % 16 === 0) return tone(FENCE, 2, shade);
  if ((px + py) % 6 === 0 || (px - py + 600) % 6 === 0) return tone(FENCE, 1, shade);
  return null;
};

const PAINTERS: Record<Material, [Painter, (shade: number) => Painter]> = {
  wood: [woodTop, woodFace],
  cardboard: [cardTop, cardFace],
  teabox: [teaTop, teaFace],
  bookBlue: [bookTop(BOOK_BLUE), (shade) => bookFace(BOOK_BLUE, shade)],
  bookRed: [bookTop(BOOK_RED), (shade) => bookFace(BOOK_RED, shade)],
  steel: [steelTop, steelFace],
  ceramic: [ceramicTop, ceramicFace],
  sponge: [spongeTop, spongeFace],
  plinth: [plinthTop, plinthFace],
  tray: [trayTop, trayFace],
  concrete: [concreteTop, concreteFace],
  graffiti: [concreteTop, graffitiFace],
  pillar: [concreteTop, pillarFace],
  fence: [fenceTop, fenceFace],
  tagged: [taggedTop, graffitiFace],
};

export function paintAtlas(out: Uint8ClampedArray): void {
  const columns: Painter[] = MATERIALS.flatMap((m) => {
    const [top, face] = PAINTERS[m];
    return [top, face(0), face(1)];
  });
  columns.forEach((paint, column) => {
    for (let py = 0; py < ATLAS_H; py++) {
      for (let px = 0; px < ATLAS_CELL; px++) {
        const rgb = paint(px, py);
        if (rgb) put(out, ATLAS_W, column * ATLAS_CELL + px, py, rgb);
        else put(out, ATLAS_W, column * ATLAS_CELL + px, py, [0, 0, 0], 0);
      }
    }
  });
}

// --- Ground --------------------------------------------------------------------

export const GROUND_MARGIN = MARGIN_TILES * TILE;
export const GROUND_W = PARK_W + GROUND_MARGIN * 2;
export const GROUND_H = PARK_H + GROUND_MARGIN * 2;

/** Giant kitchen floor tiles: a mouse sees each one as a plaza slab. */
const FLOOR_TILE = 64;

function floor(x: number, y: number): RGB {
  const tx = Math.floor(x / FLOOR_TILE);
  const ty = Math.floor(y / FLOOR_TILE);
  const lx = ((x % FLOOR_TILE) + FLOOR_TILE) % FLOOR_TILE;
  const ly = ((y % FLOOR_TILE) + FLOOR_TILE) % FLOOR_TILE;
  const palette = (tx + ty) % 2 === 0 ? FLOOR_A : FLOOR_B;
  if (lx <= 1 || ly <= 1) return FLOOR_A[3];
  if (lx === 2 || ly === 2) return palette[0];
  if ((x * 7 + y * 13) % 41 === 0) return palette[2];
  return palette[1];
}

/** Dish towel: blue gingham with a white hem. */
function towel(x: number, y: number, zone: { x0: number; y0: number; x1: number; y1: number }): RGB {
  if (x - zone.x0 < 3 || zone.x1 - x <= 3 || y - zone.y0 < 3 || zone.y1 - y <= 3) return TOWEL[0];
  const a = Math.floor(x / 8) % 2 === 0;
  const b = Math.floor(y / 8) % 2 === 0;
  return a && b ? TOWEL[2] : a || b ? TOWEL[1] : TOWEL[0];
}

function inRect(r: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): boolean {
  return x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
}

/**
 * Whole floor including the margin outside the plinths. Obstacles drop a hard
 * band of shadow to the south-east (round ones a round shadow).
 */
/** Polished concrete under the highway, sidewalk past the fence, grass beyond. */
function underpassFloor(x: number, y: number): RGB {
  const inside = x >= 0 && y >= 0 && x < PARK_W && y < PARK_H;
  if (inside) {
    const lx = ((x % 96) + 96) % 96;
    const ly = ((y % 96) + 96) % 96;
    if (lx === 0 || ly === 0) return CONCRETE[2];
    const n = hash2(x, y);
    // Big soft patches where the polish wore off.
    const patch = hash2(Math.floor(x / 48), Math.floor(y / 48)) > 0.8;
    return n < 0.05 ? CONCRETE[2] : patch ? CONCRETE[1] : n > 0.9 ? CONCRETE[0] : CONCRETE[1];
  }
  const out = Math.max(-x, -y, x - PARK_W, y - PARK_H);
  if (out < 80) {
    const lx = ((x % 32) + 32) % 32;
    const ly = ((y % 32) + 32) % 32;
    if (lx === 0 || ly === 0) return SIDEWALK[2];
    return hash2(x, y) < 0.06 ? SIDEWALK[2] : SIDEWALK[1];
  }
  const lx = ((x % 8) + 8) % 8;
  const ly = ((y % 8) + 8) % 8;
  if (ly === 3 && (lx === 2 || lx === 5)) return GRASS[2];
  if (ly === 2 && (lx === 2 || lx === 5)) return GRASS[0];
  return GRASS[1];
}

export function paintGround(out: Uint8ClampedArray): void {
  if (THEME === "underpass") {
    for (let gy = 0; gy < GROUND_H; gy++) {
      for (let gx = 0; gx < GROUND_W; gx++) put(out, GROUND_W, gx, gy, underpassFloor(gx - GROUND_MARGIN, gy - GROUND_MARGIN));
    }
    return;
  }
  const shadowed = new Uint8Array(GROUND_W * GROUND_H);
  const mark = (x: number, y: number) => {
    const gx = x + GROUND_MARGIN;
    const gy = y + GROUND_MARGIN;
    if (gx >= 0 && gy >= 0 && gx < GROUND_W && gy < GROUND_H) shadowed[gy * GROUND_W + gx] = 1;
  };
  for (const o of OBSTACLES) {
    if (o.id.startsWith("wall") || o.kind === "pool" || (o.kind === "box" && o.top === "fence")) continue;
    if (o.kind === "bowl") {
      const reach = 6;
      for (let y = o.y0; y < o.y1 + reach; y++) {
        for (let x = o.x0; x < o.x1 + reach; x++) {
          const inShadow = Math.hypot(x - o.cx - reach, y - o.cy - reach) < o.outer;
          const covered = Math.hypot(x - o.cx, y - o.cy) < o.outer;
          if (inShadow && !covered) mark(x, y);
        }
      }
      continue;
    }
    const reach = o.kind === "ramp" ? 5 : Math.min(8, Math.round(o.h / 4));
    for (let y = o.y0 + 2; y < o.y1 + reach; y++) {
      for (let x = o.x0 + 2; x < o.x1 + reach; x++) if (!inRect(o, x, y)) mark(x, y);
    }
  }

  for (let gy = 0; gy < GROUND_H; gy++) {
    for (let gx = 0; gx < GROUND_W; gx++) {
      const x = gx - GROUND_MARGIN;
      const y = gy - GROUND_MARGIN;
      const zone = TOWEL_ZONES.find((z) => inRect(z, x, y));
      let rgb: RGB = zone ? towel(x, y, zone) : floor(x, y);
      if (shadowed[gy * GROUND_W + gx]) rgb = zone ? TOWEL[3] : floor(x, y) === FLOOR_A[3] ? FLOOR_A[3] : FLOOR_A[2];
      put(out, GROUND_W, gx, gy, rgb);
    }
  }
}

// --- Trees (Ragnarena's round Gen 2 tree) -----------------------------------------

export const TREE_SIZE = { width: 16, height: 22 } as const;

export function paintTree(out: Uint8ClampedArray): void {
  const { width, height } = TREE_SIZE;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let rgb: RGB | null = null;
      const dx = px - 7.5;
      const dy = py - 8;
      const d = Math.hypot(dx, dy * 1.05);
      if (d <= 7.6) {
        if (d > 6.6) rgb = GRASS[3];
        else if (dx + dy < -6) rgb = GRASS[0];
        else if (dx + dy > 4) rgb = GRASS[2];
        else rgb = (px + py * 3) % 7 === 0 ? GRASS[2] : GRASS[1];
      } else if (py >= 15 && py <= 20 && px >= 6 && px <= 9) {
        rgb = px === 6 ? BARK[1] : px === 9 ? BARK[3] : BARK[2];
      } else if (py === 21 && px >= 5 && px <= 10) {
        rgb = BARK[3];
      }
      if (rgb) put(out, width, px, py, rgb);
      else out[(py * width + px) * 4 + 3] = 0;
    }
  }
}

/** Wooden spoon / chopsticks. */
export const SPOON = {
  light: 0xf0c888,
  mid: 0xc89050,
  dark: 0x805028,
  ink: 0x281808,
} as const;

/** Metal for cutlery rails and tray coping. */
export const METAL = {
  light: 0xe8f0f8,
  mid: 0xa8b0c8,
  dark: 0x585868,
  ink: 0x181820,
} as const;
