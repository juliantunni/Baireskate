import { deflateSync } from "node:zlib";
import type { GraffitiStroke } from "@/lib/legacy/types";

/**
 * A graffiti piece as a flat picture, for the automatic check (lib/server/graffiti-check.ts): the strokes are
 * 3D points on the park's surfaces, so they're laid flat on the plane of the wall or floor they were painted on,
 * as someone standing in front of it would see them (upright on a wall), and drawn black on white.
 */

/** Points this far (world units, 15 = 1 m) from the newest stroke belong to the same piece. */
export const PIECE_RADIUS = 150;
/** The picture's longest side, in pixels. */
const SIZE = 448;
const PAD = 16;

type V = [number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

interface Flat {
  /** Lines in the picture's plane (world units), each with its width. */
  lines: { pts: [number, number][]; width: number }[];
  /** The strokes that went into it. */
  ids: string[];
}

/** The newest stroke's piece: the strokes (same painter) near it, on the same surface. */
export function flatten(strokes: GraffitiStroke[], focus: GraffitiStroke): Flat | null {
  const point = (k: GraffitiStroke, i: number): V => [k.pts[i * 6], k.pts[i * 6 + 1], k.pts[i * 6 + 2]];
  const normal = (k: GraffitiStroke, i: number): V => [k.pts[i * 6 + 3], k.pts[i * 6 + 4], k.pts[i * 6 + 5]];
  const count = (k: GraffitiStroke) => Math.floor(k.pts.length / 6);
  const n0 = count(focus);
  if (n0 === 0) return null;
  // Where it is, and which way its surface faces.
  let c: V = [0, 0, 0];
  let n: V = [0, 0, 0];
  for (let i = 0; i < n0; i++) {
    const p = point(focus, i);
    const q = normal(focus, i);
    c = [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
    n = [n[0] + q[0], n[1] + q[1], n[2] + q[2]];
  }
  c = [c[0] / n0, c[1] / n0, c[2] / n0];
  n = unit(n);
  // Upright on a wall; on the floor (or a ramp), north up.
  const up: V = Math.abs(n[1]) < 0.7 ? [0, 1, 0] : [0, 0, -1];
  const right = unit(cross(up, n));
  const top = unit(cross(n, right));
  const lines: Flat["lines"] = [];
  const ids: string[] = [];
  for (const k of strokes) {
    const near = (i: number) => {
      const p = point(k, i);
      const d: V = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      return Math.hypot(d[0], d[1], d[2]) <= PIECE_RADIUS && dot(normal(k, i), n) > 0.5;
    };
    let line: [number, number][] = [];
    let used = false;
    const breaks = new Set(k.breaks ?? []);
    for (let i = 0; i < count(k); i++) {
      if (breaks.has(i) || !near(i)) {
        if (line.length) lines.push({ pts: line, width: k.width });
        line = [];
        if (!near(i)) continue;
      }
      const p = point(k, i);
      const d: V = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      line.push([dot(d, right), -dot(d, top)]);
      used = true;
    }
    if (line.length) lines.push({ pts: line, width: k.width });
    if (used) ids.push(k.id);
  }
  return lines.length ? { lines, ids } : null;
}

/** The piece drawn as a PNG (grey levels), or null if there's nothing to see. */
export function pieceImage(flat: Flat): Buffer | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const l of flat.lines)
    for (const [x, y] of l.pts) {
      minX = Math.min(minX, x - l.width / 2);
      maxX = Math.max(maxX, x + l.width / 2);
      minY = Math.min(minY, y - l.width / 2);
      maxY = Math.max(maxY, y + l.width / 2);
    }
  if (!Number.isFinite(minX)) return null;
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const scale = (SIZE - 2 * PAD) / span;
  const w = Math.max(32, Math.ceil((maxX - minX) * scale) + 2 * PAD);
  const h = Math.max(32, Math.ceil((maxY - minY) * scale) + 2 * PAD);
  const px = new Uint8Array(w * h).fill(255);
  const disc = (cx: number, cy: number, r: number) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) px[y * w + x] = 0;
  };
  for (const l of flat.lines) {
    const r = Math.max(1.5, (l.width * scale) / 2);
    const at = ([x, y]: [number, number]): [number, number] => [PAD + (x - minX) * scale, PAD + (y - minY) * scale];
    let [ax, ay] = at(l.pts[0]);
    disc(ax, ay, r);
    for (const p of l.pts.slice(1)) {
      const [bx, by] = at(p);
      const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(1, r / 2));
      for (let s = 1; s <= steps; s++) disc(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps, r);
      [ax, ay] = [bx, by];
    }
  }
  return png(px, w, h);
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** An 8-bit greyscale PNG. */
function png(px: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    raw.set(px.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
