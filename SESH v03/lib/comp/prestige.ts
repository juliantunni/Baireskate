/**
 * Prestige: won by winning group competitions (the live server decides who
 * won; the game's server pays it, once per competition). Every so many points
 * your level goes up. Only for show: it doesn't change how you skate.
 */
export const PRESTIGE_PER_LEVEL = 50;
/** The most one competition can pay (the live server says how much; this keeps a typo there in check). */
export const PRESTIGE_MAX_WIN = 50;

export function levelOf(prestige: number): number {
  return 1 + Math.floor(Math.max(0, prestige) / PRESTIGE_PER_LEVEL);
}

/** Points into the current level, out of PRESTIGE_PER_LEVEL. */
export function levelProgress(prestige: number): number {
  return Math.max(0, prestige) % PRESTIGE_PER_LEVEL;
}
