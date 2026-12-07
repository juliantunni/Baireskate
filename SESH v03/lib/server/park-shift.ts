import type { GraffitiStroke, WearMark } from "@/lib/legacy/types";

/**
 * v04: the park grew a metre all round, so everything in it sits this much
 * further in from the map's corner (lib/skate/maps/villa-luro.ts, ORIGIN).
 * Graffiti and floor marks saved before then move by it, once.
 */
export const PARK_SHIFT = 15;

/**
 * Whether this server moves the saved park. Production only: preview
 * deployments share its database and would move it under the live game
 * (PARK_SHIFT_NOW=1 forces it, for a database of your own).
 */
export function shiftsPark(): boolean {
  return process.env.VERCEL_ENV === "production" || process.env.PARK_SHIFT_NOW === "1";
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** A stroke's points are x, height, y, nx, nh, ny...: x and y move. */
export function shiftStroke(stroke: GraffitiStroke, d = PARK_SHIFT): GraffitiStroke {
  return { ...stroke, pts: stroke.pts.map((v, i) => (i % 6 === 0 || i % 6 === 2 ? r2(v + d) : v)) };
}

/** A floor mark's points are x, y, x, y... */
export function shiftMark(mark: WearMark, d = PARK_SHIFT): WearMark {
  return { ...mark, pts: mark.pts.map((v) => Math.round((v + d) * 10) / 10) };
}
