import { legacy } from "../legacy/client";
import { BOARD_ART_H, BOARD_ART_W, type BoardDesign } from "../legacy/types";
import { cleanName } from "../profanity.mjs";
import { prefs } from "../skate/prefs";
import { PRO_BOARD } from "./pro-board";

/**
 * The name on the Tabla Pro: printed with the player's as soon as they have the board, and again when they
 * change it, until they draw on it themselves (the server drops `pro` then, and it's left as it is).
 */

/** What the trucks leave in sight of the underside, between them (picture pixels). */
const ROOM_W = 196;
const NAME_H = 88;
const MAX_SIZE = 92;
const SMALL = "pro model";
/** Its size, and never more than this much of the name's. */
const SMALL_SIZE = 21;
const SMALL_SHARE = 0.65;
const GAP = 9;

/** The name in one line, or in two if it has a space and that way it's bigger; at the size that fits. */
function fit(ctx: CanvasRenderingContext2D, name: string, font: (size: number) => string): { lines: string[]; size: number } {
  const words = name.split(" ");
  const ways = [[name], ...words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")])];
  let best = { lines: ways[0]!, size: 0 };
  for (const lines of ways) {
    ctx.font = font(100);
    const wide = Math.max(...lines.map((l) => ctx.measureText(l).width)) / 100;
    const size = Math.min(MAX_SIZE, ROOM_W / wide, NAME_H / lines.length);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

/** The picture under the board: white on nothing (the deck's colour shows). */
export function drawProModel(canvas: HTMLCanvasElement, name: string, family: string): void {
  canvas.width = BOARD_ART_W;
  canvas.height = BOARD_ART_H;
  const ctx = canvas.getContext("2d")!;
  const font = (size: number) => `900 ${size}px ${family}`;
  const { lines, size } = fit(ctx, name, font);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = font(size);
  // (as tall as the letters it has: "ana" sits in the middle just like "PABLO")
  const boxes = lines.map((l) => ctx.measureText(l));
  const leading = size * 0.96;
  const up = boxes[0]!.actualBoundingBoxAscent;
  const down = boxes.at(-1)!.actualBoundingBoxDescent;
  const tall = up + leading * (lines.length - 1) + down;
  ctx.font = font(Math.min(SMALL_SIZE, size * SMALL_SHARE));
  const small = ctx.measureText(SMALL);
  const total = tall + GAP + small.actualBoundingBoxAscent + small.actualBoundingBoxDescent;
  const top = (BOARD_ART_H - total) / 2;
  ctx.fillText(SMALL, BOARD_ART_W / 2, top + tall + GAP + small.actualBoundingBoxAscent);
  ctx.font = font(size);
  lines.forEach((l, i) => ctx.fillText(l, BOARD_ART_W / 2, top + up + leading * i));
}

/** What was looked at last, and the name last printed (a refusal isn't tried again until the next visit). */
let looked: { boards: readonly BoardDesign[]; name: string } | null = null;
let printed = "";

/** Asked all the time while playing: nothing to do unless the boards or the name have changed. */
export function printProBoard(): void {
  const { boards } = legacy.get();
  const own = prefs.get().name;
  if (looked && looked.boards === boards && looked.name === own) return;
  looked = { boards, name: own };
  const board = boards.find((b) => b.id === PRO_BOARD.id);
  const name = cleanName(own.trim()) || "Skater";
  if (!board || board.pro === undefined || board.pro === name || printed === name) return;
  printed = name;
  void print(board.id, name);
}

async function print(id: string, name: string): Promise<void> {
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-rubik").trim() || "Rubik, sans-serif";
  await document.fonts.load(`900 40px ${family}`, name + SMALL).catch(() => null);
  const canvas = document.createElement("canvas");
  drawProModel(canvas, name, family);
  // (as it is by now: its colours may have changed meanwhile)
  const board = legacy.get().boards.find((b) => b.id === id);
  if (board?.pro !== undefined) await legacy.printBoard({ ...board, bottom: canvas.toDataURL("image/png"), pro: name });
}
