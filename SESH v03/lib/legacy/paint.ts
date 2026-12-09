import { COLORS } from "./unlocks";
import type { GraffitiStroke, PlayerProfile } from "./types";

/**
 * Paint is a limited thing: each colour is a can that empties as you paint, and
 * you can only paint right around yourself. The same rules run in the game (to
 * show the can and stop the line) and on the server (which keeps the cans).
 */

/** What a full can holds: area in world units² (15 units = 1 m), about 3.6 m² of paint. */
export const CAN_INK = 816;
/** A can of any colour (a new one, or refilling an empty or half-used one). */
export const CAN_PRICE = 15;
/** Cans you start with, full. */
export const STARTER_COLORS: readonly string[] = ["color:negro", "color:blanco"];

/**
 * Where you can paint: a box round the skater's feet, 2 m out to each side and
 * 2 m up from their base (15 units = 1 m); a little below it too, for the floor.
 */
export const PAINT_HALF = 30;
export const PAINT_UP = 30;
export const PAINT_BELOW = 1.5;

/** Is a point (three.js x, height, z) inside the paint zone round a skater standing at `base`? */
export function inPaintZone(p: { x: number; y: number; z: number }, base: { x: number; y: number; z: number }): boolean {
  return Math.abs(p.x - base.x) <= PAINT_HALF && Math.abs(p.z - base.z) <= PAINT_HALF && p.y >= base.y - PAINT_BELOW && p.y <= base.y + PAINT_UP;
}

/** The paint a stroke uses: its length times its width (a dot, a small round blob). */
export function strokeInk(stroke: Pick<GraffitiStroke, "pts" | "breaks" | "width">): number {
  const n = stroke.pts.length / 6;
  const starts = new Set(stroke.breaks);
  let length = 0;
  for (let i = 1; i < n; i++) {
    if (starts.has(i)) continue;
    length += Math.hypot(
      stroke.pts[i * 6]! - stroke.pts[(i - 1) * 6]!,
      stroke.pts[i * 6 + 1]! - stroke.pts[(i - 1) * 6 + 1]!,
      stroke.pts[i * 6 + 2]! - stroke.pts[(i - 1) * 6 + 2]!,
    );
  }
  return Math.max(length * stroke.width, stroke.width * stroke.width * 0.8);
}

/**
 * The can of your own colour (the rat's present, lib/quests): one can whose
 * colour you choose, and can change when it's full or as you refill it.
 */
export const CUSTOM_COLOR = "color:custom";
/** It comes in this colour, until you pick another. */
export const CUSTOM_DEFAULT_HEX = "#18b8a8";

/** Which can a colour comes from: one of the shop's, or your own colour (`custom`: its hex). */
export function colorIdOf(hex: string, custom?: string | null): string | null {
  const shop = COLORS.find((c) => c.hex.toLowerCase() === hex.toLowerCase())?.id;
  if (shop) return shop;
  return custom && custom.toLowerCase() === hex.toLowerCase() ? CUSTOM_COLOR : null;
}

/** Paint left in each can (0..CAN_INK). Profiles from before cans get a full can of every colour they had. */
export function paintOf(profile: Pick<PlayerProfile, "owned"> & { paint?: Record<string, number> }): Record<string, number> {
  if (profile.paint) return profile.paint;
  const paint: Record<string, number> = {};
  for (const id of STARTER_COLORS) paint[id] = CAN_INK;
  for (const id of profile.owned) if (id.startsWith("color:")) paint[id] = CAN_INK;
  return paint;
}
