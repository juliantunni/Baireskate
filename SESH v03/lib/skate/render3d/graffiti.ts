import * as THREE from "three";
import { mulberry32 } from "../math";

/**
 * Graffiti, drawn procedurally on canvases: bubble-letter pieces with outlines,
 * 3D shadows, highlights and drips, cloud fill-ins and scribbled tags, in the
 * palette of the park's photos (hot pink, magenta, mint, teal, royal blue,
 * violet, red, yellow, white and black). Nothing is copied: the words are
 * made up and the letters are a plain heavy font, bent and jittered.
 */

/** Fill pairs (top, bottom of the gradient), outline and 3D shadow colours. */
const PALETTES: readonly { fill: [string, string]; line: string; shadow: string; cloud: string }[] = [
  { fill: ["#ff5fb0", "#c21d7a"], line: "#1b1030", shadow: "#3b1fb0", cloud: "#5fe3a1" },
  { fill: ["#62f2b0", "#14a37a"], line: "#101828", shadow: "#ff4fa0", cloud: "#ffffff" },
  { fill: ["#45c9f0", "#1f5fd7"], line: "#0e1022", shadow: "#ffd23f", cloud: "#e23b3b" },
  { fill: ["#b98cff", "#6a2fd0"], line: "#120c24", shadow: "#62f2b0", cloud: "#ffd23f" },
  { fill: ["#ff6a5a", "#c81e2c"], line: "#140c10", shadow: "#1f5fd7", cloud: "#ffffff" },
  { fill: ["#ffe45c", "#f29b1d"], line: "#1a1020", shadow: "#c21d7a", cloud: "#45c9f0" },
  { fill: ["#ffffff", "#c9d2e0"], line: "#141428", shadow: "#e23b3b", cloud: "#6a2fd0" },
  { fill: ["#ff8ad8", "#8a3fe0"], line: "#120a1e", shadow: "#14a37a", cloud: "#ffffff" },
];
const WORDS = ["SESH", "LURO", "SK8", "BSAS", "OLLIE", "VLR", "KROM", "ZETA", "FUNK", "TINTA", "RUEDA", "GRIND", "NOVA", "PIBE", "OESTE", "BOWL", "ZONA", "TRUKO"];
const TAGS = ["sesh", "luro", "k-ro", "zeta", "nvx", "tnt", "rk", "mno", "bsas", "jx", "kao", "dpl"];

/** Concrete: a light grey with blotches and hairline cracks. */
export function paintConcrete(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rand: () => number, base = "#c7c5c0"): void {
  ctx.save();
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const blots = Math.round((w * h) / 900);
  for (let i = 0; i < blots; i++) {
    ctx.globalAlpha = 0.04 + rand() * 0.06;
    ctx.fillStyle = rand() < 0.6 ? "#8f8c86" : "#e6e4df";
    ctx.beginPath();
    ctx.arc(x + rand() * w, y + rand() * h, 2 + rand() * Math.min(w, h) * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = "#7d7a74";
  ctx.lineWidth = 0.8;
  for (let i = 0; i < Math.round(blots / 12); i++) {
    let px = x + rand() * w;
    let py = y + rand() * h;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let k = 0; k < 5; k++) {
      px += (rand() - 0.5) * 30;
      py += (rand() - 0.5) * 30;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A cloud of overlapping circles behind a piece. */
function cloud(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, line: string, rand: () => number): void {
  ctx.save();
  const blobs: [number, number, number][] = [];
  const n = 7 + Math.floor(rand() * 5);
  for (let i = 0; i < n; i++) blobs.push([(rand() - 0.5) * w * 0.95, (rand() - 0.5) * h * 0.55, h * (0.28 + rand() * 0.22)]);
  ctx.fillStyle = line;
  for (const [bx, by, r] of blobs) {
    ctx.beginPath();
    ctx.arc(bx, by, r + h * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  for (const [bx, by, r] of blobs) {
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * A piece: bubble letters centred on (0, 0), about w wide and h tall, upright
 * along the canvas's current axes (callers rotate/translate the context).
 */
export function drawPiece(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  const pal = PALETTES[Math.floor(rand() * PALETTES.length)]!;
  const word = WORDS[Math.floor(rand() * WORDS.length)]!;
  ctx.save();
  if (rand() < 0.55) cloud(ctx, w, h, pal.cloud, pal.line, rand);
  const size = Math.min(h * 0.9, (w / Math.max(3, word.length)) * 1.45);
  ctx.font = `900 ${size}px "Arial Black", "Arial Bold", Impact, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const widths = [...word].map((c) => ctx.measureText(c).width * 0.86);
  const total = widths.reduce((a, b) => a + b, 0);
  let cursor = -total / 2;
  const letters = [...word].map((c, i) => {
    const cw = widths[i]!;
    const at = { c, x: cursor + cw / 2, y: (rand() - 0.5) * size * 0.22 + Math.sin(i * 1.3) * size * 0.06, rot: (rand() - 0.5) * 0.36, s: 0.9 + rand() * 0.25 };
    cursor += cw;
    return at;
  });
  const each = (draw: (l: (typeof letters)[number]) => void) => {
    for (const l of letters) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.rot);
      ctx.scale(l.s, l.s);
      draw(l);
      ctx.restore();
    }
  };
  // 3D block shadow, then the outline, the fill, a highlight.
  const depth = size * 0.12;
  each((l) => {
    ctx.fillStyle = pal.shadow;
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = size * 0.3;
    for (let k = 1; k <= 4; k++) {
      ctx.strokeText(l.c, (depth * k) / 4, (depth * k) / 4);
    }
    ctx.fillText(l.c, depth, depth);
  });
  each((l) => {
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = size * 0.26;
    ctx.strokeText(l.c, 0, 0);
  });
  const grad = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  grad.addColorStop(0, pal.fill[0]);
  grad.addColorStop(1, pal.fill[1]);
  each((l) => {
    ctx.fillStyle = grad;
    ctx.fillText(l.c, 0, 0);
  });
  each((l) => {
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = size * 0.035;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-size, -size, size * 2, size * 0.55);
    ctx.clip();
    ctx.strokeText(l.c, -size * 0.03, -size * 0.04);
    ctx.restore();
  });
  // Drips.
  ctx.fillStyle = pal.fill[1];
  for (let i = 0; i < 2 + Math.floor(rand() * 4); i++) {
    const dx = (rand() - 0.5) * total * 0.9;
    const top = size * 0.25;
    const len = size * (0.2 + rand() * 0.5);
    ctx.fillRect(dx - size * 0.025, top, size * 0.05, len);
    ctx.beginPath();
    ctx.arc(dx, top + len, size * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  // Stars and sparkles round it.
  ctx.fillStyle = "#ffffff";
  for (let i = 0; i < 3; i++) {
    const sx = (rand() - 0.5) * w;
    const sy = (rand() - 0.5) * h;
    const r = size * (0.05 + rand() * 0.06);
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const rr = k % 2 ? r * 0.35 : r;
      ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    ctx.fill();
  }
  ctx.restore();
}

/** A scribbled tag in marker or spray. */
export function drawTag(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  const word = TAGS[Math.floor(rand() * TAGS.length)]!;
  ctx.save();
  const colors = ["#141420", "#ffffff", "#ff4fa0", "#1f5fd7", "#14a37a", "#e23b3b"];
  ctx.strokeStyle = colors[Math.floor(rand() * colors.length)]!;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = Math.max(1.2, h * 0.08);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.font = `italic 700 ${h * 0.8}px "Brush Script MT", "Segoe Script", cursive, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.rotate(-0.18 + (rand() - 0.5) * 0.2);
  ctx.strokeText(word, 0, 0);
  // Underline swoosh.
  ctx.beginPath();
  ctx.moveTo(-w * 0.45, h * 0.42);
  ctx.quadraticCurveTo(0, h * (0.6 + rand() * 0.3), w * 0.5, h * 0.25);
  ctx.stroke();
  ctx.restore();
}

/** Atlas layout: 4 x 4 cells. Cell 0 is bare concrete, cell 15 plain white; the rest carry graffiti over concrete. */
export const ATLAS_GRID = 4;
export const PLAIN_CELL = 0;
export const WHITE_CELL = 15;
const CELL_PX = 256;

let atlas: THREE.CanvasTexture | null = null;

/** The wall atlas (columns, wall faces, gradas risers, extensions). */
export function graffitiAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const canvas = document.createElement("canvas");
  canvas.width = CELL_PX * ATLAS_GRID;
  canvas.height = CELL_PX * ATLAS_GRID;
  const ctx = canvas.getContext("2d")!;
  const rand = mulberry32(0x9a7f17);
  for (let cell = 0; cell < ATLAS_GRID * ATLAS_GRID; cell++) {
    const x = (cell % ATLAS_GRID) * CELL_PX;
    const y = Math.floor(cell / ATLAS_GRID) * CELL_PX;
    if (cell === WHITE_CELL) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x, y, CELL_PX, CELL_PX);
      continue;
    }
    paintConcrete(ctx, x, y, CELL_PX, CELL_PX, rand);
    if (cell === PLAIN_CELL) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, CELL_PX - 4, CELL_PX - 4);
    ctx.clip();
    // A main piece, sometimes two stacked, and tags round them.
    const two = rand() < 0.35;
    for (let k = 0; k < (two ? 2 : 1); k++) {
      ctx.save();
      ctx.translate(x + CELL_PX / 2 + (rand() - 0.5) * 20, y + (two ? CELL_PX * (0.3 + k * 0.42) : CELL_PX * 0.5));
      ctx.rotate((rand() - 0.5) * 0.25);
      drawPiece(ctx, CELL_PX * 0.86, two ? CELL_PX * 0.34 : CELL_PX * 0.5, rand);
      ctx.restore();
    }
    for (let k = 0; k < 3; k++) {
      ctx.save();
      ctx.translate(x + 30 + rand() * (CELL_PX - 60), y + 20 + rand() * (CELL_PX - 40));
      drawTag(ctx, 60, 22, rand);
      ctx.restore();
    }
    ctx.restore();
  }
  atlas = new THREE.CanvasTexture(canvas);
  atlas.flipY = false;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
  return atlas;
}

/** UV rectangle of an atlas cell (inset a little so neighbours don't bleed). */
export function cellUV(cell: number): { u0: number; v0: number; u1: number; v1: number } {
  const inset = 3 / (CELL_PX * ATLAS_GRID);
  const u0 = (cell % ATLAS_GRID) / ATLAS_GRID + inset;
  const v0 = Math.floor(cell / ATLAS_GRID) / ATLAS_GRID + inset;
  return { u0, v0, u1: u0 + 1 / ATLAS_GRID - inset * 2, v1: v0 + 1 / ATLAS_GRID - inset * 2 };
}
