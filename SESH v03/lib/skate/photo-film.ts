/**
 * The photo mode's light and film: the lens flare the sun makes when it's in (or near) the frame,
 * drawn the same over the live view and into the photo, and the reflex camera's film look for the
 * developed photo (grain, dust, a hair, a scratch, a light leak, a hint of chromatic aberration).
 */

/** Where the sun is on the picture (0..1 across and down, may be a little outside) and how strong its flare is (0..1). */
export interface Flare {
  x: number;
  y: number;
  k: number;
  /** The light's colour (#rrggbb): warm in the morning, orange at sunset, cold moonlight at night. */
  color: string;
}

/** The ghosts down the line from the sun through the middle: where (1 = the sun, -1 = mirrored), size (of the picture's short side), colour, strength. */
const GHOSTS: readonly [number, number, string, number][] = [
  [0.55, 0.035, "#ffd9a0", 0.35],
  [0.25, 0.06, "#a0ffd0", 0.18],
  [-0.15, 0.025, "#ffb070", 0.4],
  [-0.4, 0.09, "#b0a0ff", 0.14],
  [-0.62, 0.045, "#80e0ff", 0.25],
  [-0.9, 0.16, "#ffe0b0", 0.08],
  [-1.15, 0.03, "#ff9a70", 0.3],
];

/**
 * A lens flare on a 2D canvas the size of the picture: the sun's glow and its starburst, a faint
 * ring round it and the lens's ghosts (soft hexagons of tinted light) along the line through the
 * middle, all added light. Fades as the sun leaves the frame, is hidden or is weak.
 */
export function drawFlare(ctx: CanvasRenderingContext2D, w: number, h: number, f: Flare): void {
  if (f.k <= 0.01) return;
  const s = Math.min(w, h);
  const sx = f.x * w;
  const sy = f.y * h;
  const cx = w / 2;
  const cy = h / 2;
  // Off the frame: still some light spilling in near its edge, none far out.
  const out = Math.max(0, Math.max(Math.abs(f.x - 0.5), Math.abs(f.y - 0.5)) - 0.5);
  const k = f.k * Math.max(0, 1 - out * 4);
  if (k <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // The glow.
  const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, s * 0.5);
  glow.addColorStop(0, rgba(f.color, 0.9 * k));
  glow.addColorStop(0.06, rgba(f.color, 0.45 * k));
  glow.addColorStop(0.3, rgba(f.color, 0.08 * k));
  glow.addColorStop(1, rgba(f.color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  // The starburst: thin rays from the aperture's blades, tapering out.
  const rays = 12;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + 0.3;
    const len = s * (i % 2 ? 0.16 : 0.32) * (0.7 + 0.3 * k);
    const g = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    g.addColorStop(0, rgba("#ffffff", 0.55 * k));
    g.addColorStop(1, rgba(f.color, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = Math.max(1, s * 0.0025);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
    ctx.stroke();
  }
  // A faint ring of light round it.
  const ringR = s * 0.22;
  const ring = ctx.createRadialGradient(sx, sy, ringR * 0.9, sx, sy, ringR * 1.08);
  ring.addColorStop(0, rgba("#ffffff", 0));
  ring.addColorStop(0.5, rgba("#c8e0ff", 0.06 * k));
  ring.addColorStop(1, rgba("#ffffff", 0));
  ctx.fillStyle = ring;
  ctx.fillRect(sx - ringR * 1.2, sy - ringR * 1.2, ringR * 2.4, ringR * 2.4);
  // The ghosts.
  for (const [t, size, color, a] of GHOSTS) {
    const gx = cx + (sx - cx) * t;
    const gy = cy + (sy - cy) * t;
    const r = s * size;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, rgba(color, a * 0.5 * k));
    g.addColorStop(0.8, rgba(color, a * k));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      if (i === 0) ctx.moveTo(gx + Math.cos(ang) * r, gy + Math.sin(ang) * r);
      else ctx.lineTo(gx + Math.cos(ang) * r, gy + Math.sin(ang) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  // The whole picture a touch washed by the light.
  ctx.fillStyle = rgba(f.color, 0.06 * k);
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * The reflex camera's film, on the developed photo: a hint of chromatic aberration toward the
 * edges, a warm filmic curve, grain, darker corners, and the marks of a roll: dust specks, a hair,
 * a fine scratch down it and a warm light leak at one edge. `seed` varies the marks shot to shot.
 */
export function reflexFilm(ctx: CanvasRenderingContext2D, w: number, h: number, seed = Date.now()): void {
  const src = ctx.getImageData(0, 0, w, h);
  const s = src.data;
  const out = ctx.createImageData(w, h);
  const d = out.data;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.hypot(cx, cy);
  // Red out and blue in by up to this many pixels at the corners (very slight).
  const ca = Math.max(1, Math.min(w, h) * 0.0025);
  let r0 = (seed >>> 0) % 2147483647 || 1;
  const rand = () => {
    r0 = (r0 * 16807) % 2147483647;
    return r0 / 2147483647;
  };
  const at = (x: number, y: number) => {
    const xi = x < 0 ? 0 : x >= w ? w - 1 : x | 0;
    const yi = y < 0 ? 0 : y >= h ? h - 1 : y | 0;
    return (yi * w + xi) * 4;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const rr = Math.hypot(dx, dy) / maxR;
      const off = ca * rr * rr;
      const ux = rr > 0 ? dx / (rr * maxR) : 0;
      const uy = rr > 0 ? dy / (rr * maxR) : 0;
      let r = s[at(x - ux * off, y - uy * off)]! / 255;
      let g = s[i + 1]! / 255;
      let b = s[at(x + ux * off, y + uy * off) + 2]! / 255;
      // A filmic S curve, a touch warm, the blacks not quite black.
      r = film(r) * 1.03;
      g = film(g) * 1.0;
      b = film(b) * 0.95;
      r = 0.035 + r * 0.95;
      g = 0.03 + g * 0.95;
      b = 0.04 + b * 0.93;
      const v = 1 - 0.38 * Math.pow(rr, 2.4);
      const n = (rand() + rand() - 1) * 0.07;
      d[i] = clamp255((r * v + n) * 255);
      d[i + 1] = clamp255((g * v + n) * 255);
      d[i + 2] = clamp255((b * v + n * 0.9) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);

  // The marks of the roll.
  const m = Math.min(w, h);
  ctx.save();
  // A warm light leak at one edge.
  const left = rand() < 0.5;
  const leak = ctx.createLinearGradient(left ? 0 : w, 0, left ? w * 0.35 : w * 0.65, 0);
  leak.addColorStop(0, "rgba(255,120,40,0.32)");
  leak.addColorStop(0.4, "rgba(255,170,80,0.1)");
  leak.addColorStop(1, "rgba(255,170,80,0)");
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = leak;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
  // Dust: small specks, light and dark.
  for (let k = 0; k < 40; k++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = m * (0.0008 + rand() * 0.0022);
    ctx.fillStyle = rand() < 0.6 ? `rgba(255,252,240,${0.35 + rand() * 0.4})` : `rgba(20,16,12,${0.3 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // A hair: a thin dark curl.
  {
    let x = rand() * w;
    let y = rand() * h;
    let a = rand() * Math.PI * 2;
    ctx.strokeStyle = "rgba(15,12,10,0.45)";
    ctx.lineWidth = Math.max(1, m * 0.0012);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 24; k++) {
      a += (rand() - 0.5) * 0.6;
      x += Math.cos(a) * m * 0.006;
      y += Math.sin(a) * m * 0.006;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // A fine scratch down the length of the frame.
  {
    const x = w * (0.15 + rand() * 0.7);
    ctx.strokeStyle = "rgba(255,255,245,0.22)";
    ctx.lineWidth = Math.max(1, m * 0.0008);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += h / 12) ctx.lineTo(x + (rand() - 0.5) * m * 0.004, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** A gentle filmic tone curve (0..1). */
const film = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return c * c * (3 - 2 * c) * 0.55 + c * 0.45;
};

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
