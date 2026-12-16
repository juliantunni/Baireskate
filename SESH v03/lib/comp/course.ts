/**
 * The race course round the park (Carrera): rings in order, the first being
 * the start / finish line (x1248 y160, by the entrance). Every lap goes ring 1, 2, … and
 * back over the line. `high` rings hang in the air: ollie through them.
 *
 * The live server keeps the same list (realtime/race-course.mjs) to check each
 * pass; scripts/comp-check.ts makes sure they match.
 */
export interface Ring {
  x: number;
  y: number;
  high: boolean;
}

export const RACE_RINGS: readonly Ring[] = [
  { x: 1248, y: 160, high: false },
  { x: 1188, y: 35, high: false },
  { x: 1065, y: 108, high: false },
  { x: 1077, y: 375, high: false },
  { x: 1046, y: 459, high: true },
  { x: 857, y: 500, high: false },
  { x: 713, y: 441, high: false },
  { x: 531, y: 457, high: false },
  { x: 402, y: 506, high: false },
  { x: 264, y: 454, high: false },
  { x: 184, y: 360, high: false },
  { x: 102, y: 244, high: false },
  { x: 159, y: 113, high: false },
  { x: 312, y: 49, high: false },
  { x: 485, y: 49, high: false },
  { x: 627, y: 56, high: false },
  { x: 771, y: 95, high: false },
  { x: 843, y: 126, high: true },
  { x: 928, y: 153, high: false },
  { x: 1029, y: 178, high: false },
  { x: 1179, y: 199, high: false },
];
export const RACE_LAPS = 2;
export const RACE_PASSES = RACE_RINGS.length * RACE_LAPS;

/** The ring pass number `n` goes through (each lap ends on the start line, ring 0). */
export const ringOfPass = (n: number): Ring => RACE_RINGS[(n + 1) % RACE_RINGS.length]!;
/** Which lap pass `n` is in (1-based). */
export const lapOfPass = (n: number): number => Math.min(RACE_LAPS, Math.floor(n / RACE_RINGS.length) + 1);

/** Ring size (15 units = 1 m): a ground ring stands on the floor; a high one starts this far up. */
export const RING_R = 18;
export const HIGH_LIFT = 8;

/** The ring's centre height above the floor under it. */
export const ringCentre = (ring: Ring): number => (ring.high ? HIGH_LIFT + RING_R : RING_R - 2);

/** Which way a ring faces: along the course there (from the ring before toward the one after). */
export function ringFacing(i: number): { x: number; y: number } {
  const n = RACE_RINGS.length;
  const a = RACE_RINGS[(i - 1 + n) % n]!;
  const b = RACE_RINGS[(i + 1) % n]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}

/**
 * Did a rider going from `a` to `b` (park x, y; `lift` = feet above the floor
 * at b) go through ring i? Crossing its plane, inside it sideways, and for a
 * high ring off the ground enough to clear its bottom.
 */
export function throughRing(i: number, a: { x: number; y: number }, b: { x: number; y: number }, lift: number): boolean {
  const ring = RACE_RINGS[i]!;
  const f = ringFacing(i);
  const da = (a.x - ring.x) * f.x + (a.y - ring.y) * f.y;
  const db = (b.x - ring.x) * f.x + (b.y - ring.y) * f.y;
  if (!(da < 0 && db >= 0)) return false;
  // Where it crossed the plane, and how far off centre sideways.
  const t = da / (da - db);
  const cx = a.x + (b.x - a.x) * t - ring.x;
  const cy = a.y + (b.y - a.y) * t - ring.y;
  const side = Math.abs(cx * -f.y + cy * f.x);
  if (side > RING_R + 2) return false;
  if (ring.high) return lift >= HIGH_LIFT - 1 && lift <= HIGH_LIFT + RING_R * 2;
  return lift <= RING_R * 2;
}

/** Where racers line up (same as the server's). */
export const RACE_GRID_HEADING = Math.PI;
