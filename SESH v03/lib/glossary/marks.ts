/** What a moderator draws over a dictionary picture (components/sesh/glossary-draw.tsx), kept as shapes so it can be changed later. */
export const MARK_TOOLS = ["flecha", "lapiz", "resaltador", "circulo"] as const;
export type MarkTool = (typeof MARK_TOOLS)[number];

export interface Mark {
  t: MarkTool;
  /** #rrggbb. */
  c: string;
  /** x, y, x, y…: whole numbers, 1000 = the picture's width (both ways). An arrow's ends; a circle's opposite corners. */
  p: number[];
}

/** The unit marks are measured in: the picture's width is this many. */
export const MARK_UNIT = 1000;
export const MARKS_MAX = 80;
/** The most numbers a mark has (half as many points). */
export const MARK_POINTS_MAX = 1200;
export const MARK_COLORS = ["#e87818", "#f8f0d0", "#181820", "#e8322e", "#3aa6e0"] as const;

const INK = "#181820";
const PAPER = "#f8f0d0";

/** Draws the marks on a picture `w` px wide: the lines edged so they're seen over anything, the highlighter see-through. */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: readonly Mark[], w: number): void {
  const k = w / MARK_UNIT;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const m of marks) {
    const p = m.p.map((v) => v * k);
    if (p.length < 2) continue;
    if (m.t === "resaltador") {
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = m.c;
      ctx.lineWidth = 38 * k;
      line(ctx, p);
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }
    if (m.t !== "lapiz" && p.length < 4) continue;
    const width = (m.t === "flecha" ? 12 : 8) * k;
    const shape = m.t === "flecha" ? arrow : m.t === "circulo" ? ring : line;
    ctx.strokeStyle = m.c === INK ? PAPER : INK;
    ctx.lineWidth = width + 7 * k;
    shape(ctx, p, k);
    ctx.stroke();
    ctx.strokeStyle = m.c;
    ctx.lineWidth = width;
    shape(ctx, p, k);
    ctx.stroke();
  }
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, p: number[]): void {
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  // (a tap: a dot)
  if (p.length < 4) ctx.lineTo(p[0]! + 0.01, p[1]!);
  for (let i = 2; i + 3 < p.length; i += 2) ctx.quadraticCurveTo(p[i]!, p[i + 1]!, (p[i]! + p[i + 2]!) / 2, (p[i + 1]! + p[i + 3]!) / 2);
  if (p.length >= 4) ctx.lineTo(p.at(-2)!, p.at(-1)!);
}

function arrow(ctx: CanvasRenderingContext2D, p: number[], k: number): void {
  const [x0, y0, x1, y1] = p as [number, number, number, number];
  const a = Math.atan2(y1 - y0, x1 - x0);
  const head = Math.min(42 * k, Math.hypot(x1 - x0, y1 - y0) * 0.6);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.moveTo(x1 - Math.cos(a - 0.6) * head, y1 - Math.sin(a - 0.6) * head);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(a + 0.6) * head, y1 - Math.sin(a + 0.6) * head);
}

function ring(ctx: CanvasRenderingContext2D, p: number[]): void {
  const [x0, y0, x1, y1] = p as [number, number, number, number];
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
}
