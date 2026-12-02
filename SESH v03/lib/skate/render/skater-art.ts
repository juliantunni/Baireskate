import { gbcColor, hexToRgb, shade, type RGB } from "./color";

/**
 * The skater is a little squirrel, hand-drawn pixel art (22x24): in profile
 * when riding with the board running into the screen (the usual chase-cam
 * view), from the back or front when the board runs across the screen or
 * while pushing. Same size as the old characters, so the maps keep their scale.
 *
 * Feet: row 20 is the top of the board (the sprite is anchored at row 21).
 * A kicking foot reaches the floor three rows lower.
 *
 *   .  transparent   o outline   f/F fur / shade   w cream (cheeks, belly, paws)
 */

export const SPRITE_W = 22;
export const SPRITE_H = 24;
/** Row whose top edge sits on the board: the anchor. */
export const SPRITE_FOOT_ROW = 21;

/** Screen directions, from the camera's point of view. */
export type Dir = "away" | "toward" | "right" | "left";
export type PushFrame = 0 | 1 | 2;
export type SkaterPose = { kind: "push"; dir: Dir; frame: PushFrame } | { kind: "ride"; chest: Dir; look: Dir };

const DIRS: readonly Dir[] = ["away", "toward", "right", "left"];
/** Push kick: stand, kick, stand, kick. */
export const PUSH_CYCLE: readonly PushFrame[] = [0, 1, 0, 1];

export function poseKey(pose: SkaterPose): string {
  return pose.kind === "push" ? `push:${pose.dir}:${pose.frame}` : `ride:${pose.chest}:${pose.look}`;
}

function perpendicular(dir: Dir): readonly Dir[] {
  return dir === "away" || dir === "toward" ? ["right", "left"] : ["away", "toward"];
}

export const ALL_POSES: readonly SkaterPose[] = [
  ...DIRS.flatMap((dir) => ([0, 1, 2] as const).map((frame) => ({ kind: "push", dir, frame }) as const)),
  ...DIRS.flatMap((chest) => perpendicular(chest).map((look) => ({ kind: "ride", chest, look }) as const)),
];

/** Side view facing right: bushy tail curled up behind, ear tufts, cream cheek, paws and feet. */
const PROFILE = [
  "..........ooo.ooo.....",
  ".........ofFFoFFFo....",
  ".........ofFFoFFFo....",
  "..oooo...offffoooo....",
  ".offffoo.offfffffo....",
  "offffffooffffffffoo...",
  "offffffFoffffffffffo..",
  "ofFFFffFoffffofffffo..",
  ".oooofffFoffffowwowo..",
  "..oofffFoffffowwwwo...",
  "..offFFofffffwwwwwo...",
  ".offFFoffffffoFFoo....",
  ".offFFoffffffoFFwo....",
  ".offFoffffFfffoowo....",
  ".offFoffffFFffffo.....",
  ".oFfFoffffffooowo.....",
  "..oFFoffffffwwwwo.....",
  "..oFFoffffffwwwwo.....",
  "...ooFofffffoowoo.....",
  ".....ooffffffooFFo....",
  "......owwoooowwoo.....",
];

/** Facing the camera: ears up, face, cream belly, tail peeking up behind one shoulder. */
const FRONT = [
  "........oo....oo......",
  ".......oFFo..oFFo.....",
  ".ooo...oFfoooofFo.....",
  "offfo..offffffffo.....",
  "offffooffoffffoffo....",
  "offfffoffffffffffo....",
  ".offffoffwwoowwffo....",
  "..offfooffwwwwffo.....",
  "..offFFooffffffo......",
  "..oFFFofffwwwfffo.....",
  "..oFFofffwwwwwfffo....",
  "..oFFofFowwwwwoFfo....",
  "..oFFofwowwwwwowfo....",
  "...ooofffwwwwwfffo....",
  ".....offfwwwwwfffo....",
  ".....offffwwwffffo....",
  ".....offffffffffo.....",
  ".....offfoooofffo.....",
  ".....offfo..offfo.....",
  ".....owwwo..owwwo.....",
  ".....ooooo..ooooo.....",
];

/** From behind: ears, back of the head, and the big tail covering the back. */
const BACK = [
  "........oo....oo......",
  ".......oFFo..oFFo.....",
  ".......oFfoooofFo.....",
  ".......offffffffo.....",
  "......offffffffffo....",
  "......offffffffffo....",
  ".......offffffffo.....",
  "......ooooffffoooo....",
  ".....offffooooffffo...",
  "....offffffffffffffo..",
  "....offfoooooooofffo..",
  "....ofFoffffffffoFfo..",
  "....ofFofFffffFfoFfo..",
  "....ofFoffFffFffoFfo..",
  ".....ooffffFFffffoo...",
  "......offfffffffffo...",
  "......offffFFffffo....",
  ".......offffffffo.....",
  ".......ofoooooofo.....",
  ".......owwo..owwo.....",
  ".......oooo..oooo.....",
];

const mirrorRow = (row: string) => row.split("").reverse().join("");

/** Pads to the sprite size (feet stay on row 20; rows 21-23 are for a kicking foot). */
function frame(rows: readonly string[]): string[] {
  const out = rows.map((row) => row.padEnd(SPRITE_W, ".").slice(0, SPRITE_W));
  while (out.length < SPRITE_H) out.push(".".repeat(SPRITE_W));
  return out;
}

/** Lifts one foot off the board and plants it on the floor, behind and to the side: a push. */
function kick(rows: readonly string[], footX: number, toX: number): string[] {
  const grid = frame(rows).map((row) => row.split(""));
  // Clear the foot on the board.
  for (let y = 19; y <= 20; y++) for (let x = footX - 1; x <= footX + 3; x++) if (grid[y]) grid[y][x] = ".";
  // Leg down to the floor, then the foot.
  const steps = 4;
  for (let k = 0; k <= steps; k++) {
    const y = 18 + k;
    const x = Math.round(footX + ((toX - footX) * k) / steps);
    for (const dx of [0, 1]) if (grid[y]) grid[y][x + dx] = "f";
    if (grid[y]) {
      if (grid[y][x - 1] === ".") grid[y][x - 1] = "o";
      if (grid[y][x + 2] === ".") grid[y][x + 2] = "o";
    }
  }
  for (const [y, ch] of [
    [22, "w"],
    [23, "o"],
  ] as const) {
    for (let x = toX - 1; x <= toX + 2; x++) if (grid[y]) grid[y][x] = ch;
  }
  if (grid[22]) {
    grid[22][toX - 2] = "o";
    grid[22][toX + 3] = "o";
  }
  return grid.map((row) => row.join(""));
}

export function buildSkaterGrid(pose: SkaterPose): string[] {
  if (pose.kind === "push") {
    const { dir, frame: f } = pose;
    if (dir === "right" || dir === "left") {
      const rows = f === 0 ? frame(PROFILE) : kick(PROFILE, 7, 4);
      return dir === "left" ? rows.map(mirrorRow) : rows;
    }
    const base = dir === "away" ? BACK : FRONT;
    if (f === 0) return frame(base);
    // Frame 1 kicks with the screen-right foot, frame 2 with the screen-left one.
    const rows = kick(base, dir === "away" ? 13 : 12, dir === "away" ? 16 : 15);
    return f === 1 ? rows : kick(base.map(mirrorRow), dir === "away" ? 13 : 12, dir === "away" ? 16 : 15).map(mirrorRow);
  }
  const { chest } = pose;
  // Sideways on a board running into the screen: the profile, chest to the right (left in switch).
  if (chest === "right") return frame(PROFILE);
  if (chest === "left") return frame(PROFILE).map(mirrorRow);
  return frame(chest === "toward" ? FRONT : BACK);
}

const OUTLINE = hexToRgb("#5a3424");
const FUR = hexToRgb("#e0965a");
const CREAM = hexToRgb("#f8d4b4");

export function buildSkaterPalette(): Record<string, RGB> {
  const palette: Record<string, RGB> = {
    o: OUTLINE,
    f: FUR,
    F: shade(FUR, 0.72),
    w: CREAM,
  };
  return Object.fromEntries(Object.entries(palette).map(([key, rgb]) => [key, gbcColor(rgb)]));
}

/** One canvas per pose, keyed by poseKey: for any renderer to turn into textures. */
export function createSkaterCanvases(): Map<string, HTMLCanvasElement> {
  const palette = buildSkaterPalette();
  const map = new Map<string, HTMLCanvasElement>();
  for (const pose of ALL_POSES) map.set(poseKey(pose), gridToCanvas(buildSkaterGrid(pose), palette));
  return map;
}

function gridToCanvas(rows: readonly string[], palette: Record<string, RGB>): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(SPRITE_W, SPRITE_H);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const rgb = palette[row[x] ?? "."];
      if (!rgb) continue;
      const i = (y * SPRITE_W + x) * 4;
      image.data[i] = rgb[0];
      image.data[i + 1] = rgb[1];
      image.data[i + 2] = rgb[2];
      image.data[i + 3] = 255;
    }
  });
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Quantizes a screen-space angle (0 = right, PI/2 = toward the camera) to a direction. */
export function dirForAngle(angle: number): Dir {
  const deg = ((((angle * 180) / Math.PI) % 360) + 360) % 360;
  if (deg >= 45 && deg < 135) return "toward";
  if (deg >= 135 && deg < 225) return "left";
  if (deg >= 225 && deg < 315) return "away";
  return "right";
}
