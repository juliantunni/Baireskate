/** The deck seen from above, as the board editor draws it (and the achievement notice reuses). */

/** The deck's outline, in picture pixels: a rectangle with round ends. */
export function deckOutline(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(r, h);
  ctx.arc(r, r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
}

/** One side of the deck: its colour, the drawing on it (if any), the ink outline and the trucks' bolts. */
export function paintDeck(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, drawing: CanvasImageSource | null): void {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  deckOutline(ctx, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  if (drawing) ctx.drawImage(drawing, 0, 0, w, h);
  ctx.restore();
  deckOutline(ctx, w, h);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#1c1a24";
  ctx.stroke();
  // The trucks' bolts, to show where nose and tail are.
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  for (const x of [0.2, 0.8]) for (const dx of [-8, 8]) for (const dy of [-10, 10]) ctx.fillRect(x * w + dx - 2, h / 2 + dy - 2, 4, 4);
}
