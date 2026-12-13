import { sfx } from "./sfx";

/**
 * The park's "wooooo": the crew cheering a big moment (a big combo banked, the park's new best,
 * winning a comp; later achievements and champion of the month). A few takes with random pitch,
 * kept under the rest of the mix, and never twice in a row too close together.
 */

/** A banked combo worth cheering (a clean 4-trick line is ~7,000). */
export const BIG_COMBO = 10_000;
/** No second cheer within this long (ms). */
const COOLDOWN_MS = 4000;

let last = Number.NEGATIVE_INFINITY;

/** `near`: your own moment (full level); false: someone else's, heard from further off. */
export function cheer(near = true): void {
  const now = performance.now();
  if (now - last < COOLDOWN_MS) return;
  const played = near
    ? sfx.playSample("wooo")
    : // Someone else's: the far takes if recorded, else the close ones dulled and in a room.
      (sfx.hasSample("woooFar") ? sfx.playSample("woooFar", { gain: 0.5 }) : sfx.playSample("wooo", { gain: 0.55 }, sfx.distantOut() ?? undefined));
  if (played) last = now;
}
