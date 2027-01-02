import type { GraffitiStroke } from "@/lib/legacy/types";

/**
 * Made-up pieces for trying the automatic graffiti check (scripts/graffiti-check.mts and, on previews only,
 * /api/graffiti-check): drawn on the wall at x=100 facing +x, from (u, v) points with v up, in world units.
 */
let n = 0;
export const wall = (author: string, uv: [number, number][], at = Date.now() + n * 10): GraffitiStroke => ({
  id: `g-${++n}-${Math.random().toString(36).slice(2, 8)}`,
  author,
  tool: "spray",
  color: "#ff3366",
  width: 3,
  pts: uv.flatMap(([u, v]) => [100, 30 + v, 200 - u, 1, 0, 0]),
  breaks: [],
  at,
});
export const line = (a: [number, number], b: [number, number], steps = 8): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
const circle = (cx: number, cy: number, r: number, from = 0, to = 1): [number, number][] =>
  Array.from({ length: 25 }, (_, i) => {
    const t = (from + ((to - from) * i) / 24) * 2 * Math.PI;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  });

export const swastika = (author: string) => [
  wall(author, [...line([0, 40], [0, -40]), ...line([0, -40], [30, -40])]),
  wall(author, [...line([-40, 0], [40, 0]), ...line([40, 0], [40, 30])]),
  wall(author, line([0, 40], [-30, 40])),
  wall(author, line([-40, 0], [-40, -30])),
];
export const penis = (author: string) => [
  wall(author, circle(-12, 0, 12)),
  wall(author, circle(12, 0, 12)),
  wall(author, [...line([-8, 10], [-8, 70]), ...circle(0, 70, 8, 0.5, 0).reverse(), ...line([8, 70], [8, 10])]),
];
export const heart = (author: string) => [
  wall(
    author,
    Array.from({ length: 41 }, (_, i) => {
      const t = (i / 40) * 2 * Math.PI;
      return [16 * Math.sin(t) ** 3 * 2.5, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 2.5] as [number, number];
    }),
  ),
];
