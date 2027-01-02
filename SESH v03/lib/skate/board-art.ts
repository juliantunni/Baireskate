import type { BoardShape } from "../legacy/types";

/** The deck seen from above, as the board editor draws it (and the achievement notice reuses). */

/**
 * The old-school deck's outline, nose to tail (Julián's reference, 30-dic): [how far along, half the width] as
 * parts of its length and of its widest. A short blunt nose, widest under the front foot, a waist at the back
 * truck and a square tail.
 */
const OLD_SCHOOL: readonly (readonly [number, number])[] = [
  [0, 0], [0.002, 0.13], [0.009, 0.27], [0.022, 0.39], [0.04, 0.5], [0.06, 0.59], [0.085, 0.67], [0.12, 0.745], [0.16, 0.825], [0.2, 0.9],
  [0.24, 0.965], [0.28, 0.995], [0.32, 1], [0.38, 0.995], [0.44, 0.98], [0.5, 0.945], [0.56, 0.9], [0.62, 0.857], [0.68, 0.825], [0.74, 0.81],
  [0.8, 0.822], [0.84, 0.848], [0.88, 0.885], [0.91, 0.9], [0.94, 0.89], [0.957, 0.855], [0.972, 0.76], [0.985, 0.6], [0.994, 0.39], [0.999, 0.17], [1, 0],
];
/** The seventies' one, Christian's (Julián's reference, 31-dic): narrow, a round pointy nose, tapering to an almost straight tail. */
const SEVENTIES: readonly (readonly [number, number])[] = [
  [0, 0], [0.002, 0.1], [0.008, 0.21], [0.018, 0.32], [0.034, 0.43], [0.052, 0.515], [0.072, 0.59], [0.1, 0.675], [0.13, 0.75], [0.163, 0.815],
  [0.2, 0.868], [0.24, 0.912], [0.29, 0.952], [0.34, 0.98], [0.42, 1], [0.5, 0.985], [0.57, 0.955], [0.64, 0.918], [0.7, 0.878], [0.76, 0.835],
  [0.82, 0.795], [0.87, 0.763], [0.91, 0.733], [0.94, 0.7], [0.962, 0.645], [0.979, 0.55], [0.991, 0.4], [0.998, 0.2], [1, 0],
];
/** How wide each shape is at its widest, the stock one being 1. */
export const deckWidth = (shape?: BoardShape): number => (shape === "vieja" ? 1.156 : shape === "setentera" ? 0.915 : 1);

/** No nose or tail kicked up: the board is flat from end to end (Julián, 31-dic: "va toda recta, es una tabla vieja escuela"). */
export const deckFlat = (shape?: BoardShape): boolean => shape === "setentera";

/** The outline as half widths (of its widest) along the board, 0 the tail's tip and 1 the nose's; null for the stock one (straight, round ends). */
export function deckProfile(shape?: BoardShape): readonly (readonly [number, number])[] | null {
  return shape ? PROFILES[shape] : null;
}
const fromTail = (outline: typeof OLD_SCHOOL) => outline.map(([t, w]) => [1 - t, w] as const).reverse();
const PROFILES: Record<BoardShape, readonly (readonly [number, number])[]> = { vieja: fromTail(OLD_SCHOOL), setentera: fromTail(SEVENTIES) };

/** The deck's outline, in picture pixels (nose on the right): the stock one, a rectangle with round ends. */
export function deckOutline(ctx: CanvasRenderingContext2D, w: number, h: number, shape?: BoardShape): void {
  const r = h / 2;
  ctx.beginPath();
  const profile = deckProfile(shape);
  if (profile) {
    for (const [u, half] of profile) ctx.lineTo(u * w, r - half * r);
    for (const [u, half] of [...profile].reverse()) ctx.lineTo(u * w, r + half * r);
    ctx.closePath();
    return;
  }
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(r, h);
  ctx.arc(r, r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
}

/** One side of the deck: its colour, the drawing on it (if any), the ink outline and the trucks' bolts. */
/**
 * The graphic some boards come with underneath (Julián's, 2-ene-2027), by board: a small file in public/boards/
 * read when someone uses that board, not kept in each player's data. Marker drawings go over it.
 */
const FACTORY_BOTTOM: Readonly<Record<string, string>> = { "b-sesh": "/boards/sesh.webp", "b-profe": "/boards/christian.webp" };
export const factoryBottom = (id: string): string | null => FACTORY_BOTTOM[id] ?? null;

export function paintDeck(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, drawing: CanvasImageSource | null, shape?: BoardShape, base?: CanvasImageSource | null): void {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  deckOutline(ctx, w, h, shape);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  if (base) ctx.drawImage(base, 0, 0, w, h);
  if (drawing) ctx.drawImage(drawing, 0, 0, w, h);
  ctx.restore();
  deckOutline(ctx, w, h, shape);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#1c1a24";
  ctx.stroke();
  // The trucks' bolts, to show where nose and tail are.
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  for (const x of [0.2, 0.8]) for (const dx of [-8, 8]) for (const dy of [-10, 10]) ctx.fillRect(x * w + dx - 2, h / 2 + dy - 2, 4, 4);
}
