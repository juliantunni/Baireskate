import { legacy } from "../legacy/client";
import { BOARD_ART_H, BOARD_ART_W, type BoardDesign } from "../legacy/types";
import { cleanName } from "../profanity.mjs";
import { prefs } from "../skate/prefs";
import { PRO_BOARD } from "./pro-board";

/**
 * The name on the Tabla Pro: printed with the player's as soon as they have the board, and again when they
 * change it, until they draw on it themselves (the server drops `proName` then, and it's left as it is).
 */

/** The name goes from tip to tail, under the trucks too, this far from the deck's outline (picture pixels). */
const MARGIN = 16;
/** And this far from its long sides, at least. */
const EDGE = 7;
const MAX_SIZE = 118;
const SMALL = "SESH PRO MODEL";
const SMALL_SIZE = 20;
const GAP = 9;

/** How wide the deck is, less the margin, for something between two heights (its ends are round). */
function roomBetween(top: number, bottom: number): number {
  const r = BOARD_ART_H / 2;
  const away = Math.min(r, Math.max(Math.abs(top - r), Math.abs(bottom - r)));
  return BOARD_ART_W - 2 * (r - Math.sqrt(r * r - away * away)) - 2 * MARGIN;
}

/**
 * The picture under the board: the name in white and the model in black, on nothing (the deck's colour shows). The name as big as fits; a short
 * one, which the deck's width stops before its length, has its letters spread to get to the ends.
 */
export function drawProModel(canvas: HTMLCanvasElement, name: string, family: string): void {
  canvas.width = BOARD_ART_W;
  canvas.height = BOARD_ART_H;
  const ctx = canvas.getContext("2d")!;
  const font = (size: number) => `900 ${size}px ${family}`;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.font = font(SMALL_SIZE);
  const small = ctx.measureText(SMALL);
  const below = GAP + small.actualBoundingBoxAscent;
  let size = MAX_SIZE;
  let base = 0;
  let room = 0;
  let wide = 0;
  for (; size > 8; size -= 1) {
    ctx.font = font(size);
    // (centred by its capitals; an accent goes over, and pushes it down if there's no room)
    const capitals = ctx.measureText("H").actualBoundingBoxAscent;
    const box = ctx.measureText(name);
    const accent = Math.max(0, box.actualBoundingBoxAscent - capitals);
    const top = Math.max((BOARD_ART_H - capitals - below) / 2, accent + EDGE);
    base = top + capitals;
    room = roomBetween(top, base);
    wide = box.width;
    if (wide <= room && base + below <= BOARD_ART_H - EDGE) break;
  }
  const letters = [...name];
  const spread = letters.length > 1 ? (room - wide) / (letters.length - 1) : 0;
  const from = letters.length > 1 ? (BOARD_ART_W - room) / 2 : (BOARD_ART_W - wide) / 2;
  let before = "";
  letters.forEach((letter, i) => {
    ctx.fillText(letter, from + ctx.measureText(before + letter).width - ctx.measureText(letter).width + spread * i, base);
    before += letter;
  });
  ctx.font = font(SMALL_SIZE);
  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  ctx.fillText(SMALL, BOARD_ART_W / 2, base + below);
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
  const name = (cleanName(own.trim()) || "Skater").toUpperCase();
  if (!board || board.proName === undefined || board.proName === name || printed === name) return;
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
  if (board?.proName !== undefined) await legacy.printBoard({ ...board, bottom: canvas.toDataURL("image/png"), proName: name });
}
