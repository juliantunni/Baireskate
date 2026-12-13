import { sfx, type SampleName } from "./sfx";

/**
 * The park cheering a big moment: the crew's "wooooo" with whistles, claps and boards slapped on
 * the ground, layered by how big it is. Takes are picked at random (never the same twice running),
 * pitch varies a little and each layer comes in a beat apart, so no two cheers sound alike. Kept
 * under the rest of the mix, and never two within COOLDOWN_MS.
 */

/** A banked combo worth cheering (a clean 4-trick line is ~7,000), and one worth a bigger one. */
export const BIG_COMBO = 10_000;
export const HUGE_COMBO = 25_000;
/** No second cheer within this long (ms). */
const COOLDOWN_MS = 4000;

/**
 * small: a big combo (a "wooo", sometimes a whistle). big: an achievement, the park's new best, a
 * monster combo (a "wooo", whistle and claps). huge: winning a comp (two "wooo"s, whistles, claps
 * and boards on the ground).
 */
export type CheerSize = "small" | "big" | "huge";

const LAYERS: Record<CheerSize, { name: SampleName; chance: number; gain: number }[]> = {
  small: [
    { name: "wooo", chance: 1, gain: 1 },
    { name: "whistle", chance: 0.5, gain: 0.8 },
  ],
  big: [
    { name: "wooo", chance: 1, gain: 1 },
    { name: "whistle", chance: 0.8, gain: 1 },
    { name: "clap", chance: 1, gain: 0.9 },
  ],
  huge: [
    { name: "wooo", chance: 1, gain: 1 },
    { name: "wooo", chance: 1, gain: 0.75 },
    { name: "whistle", chance: 1, gain: 1 },
    { name: "clap", chance: 1, gain: 1 },
    { name: "boardClap", chance: 1, gain: 1 },
  ],
};

let last = Number.NEGATIVE_INFINITY;

/** An achievement unlocked: its own sound (the scratch and the applause), and no cheer on top of it. */
export function achievementSound(): void {
  if (sfx.playSample("achievement")) last = performance.now();
}

/** `near`: your own moment; false: someone else's, heard from across the park (dulled, in a room, quieter). */
export function cheer(near = true, size: CheerSize = "big"): void {
  const now = performance.now();
  if (now - last < COOLDOWN_MS) return;
  const out = near ? undefined : (sfx.distantOut() ?? undefined);
  // Someone else's: one size down, and softer.
  const layers = LAYERS[near ? size : size === "huge" ? "big" : "small"];
  let played = false;
  layers.forEach((layer, i) => {
    if (Math.random() > layer.chance) return;
    // The first "wooo" right away, the rest joining in over the next half second.
    const delay = i === 0 ? 0 : 0.08 + Math.random() * 0.45;
    if (sfx.playSample(layer.name, { gain: layer.gain * (near ? 1 : 0.5), delay }, out)) played = true;
  });
  if (played) last = now;
}
