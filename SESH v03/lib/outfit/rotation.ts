import { OUTFIT_ITEMS, type OutfitItem } from "./catalog";

/**
 * The shop's week: three of the dear pieces (`weekly` in catalog.ts) on sale, a new three every Monday
 * at 00:00 in Buenos Aires (UTC-3, no daylight saving), when the weekly top closes too. Worked out from
 * the date alone, so the shop and the server always agree on what's for sale. No three.js here.
 */

const WEEK_MS = 7 * 24 * 3600e3;
/** Buenos Aires is UTC-3 all year. */
const ART_MS = 3 * 3600e3;
/** 1970-01-05, a Monday (the epoch was a Thursday). */
const FIRST_MONDAY_MS = 4 * 24 * 3600e3;
export const PER_WEEK = 3;

export const WEEKLY_POOL: readonly OutfitItem[] = OUTFIT_ITEMS.filter((i) => i.weekly);

/** Which week it is (Mondays 00:00 ART). */
export function shopWeek(now = Date.now()): number {
  return Math.floor((now - ART_MS - FIRST_MONDAY_MS) / WEEK_MS);
}

/** When this week's pieces go (the next Monday 00:00 ART), in ms since the epoch. */
export function weekEndsAt(now = Date.now()): number {
  return (shopWeek(now) + 1) * WEEK_MS + FIRST_MONDAY_MS + ART_MS;
}

/** This week's three: walking the pool three at a time, so each piece comes back every few weeks. */
export function weeklyItems(now = Date.now()): readonly OutfitItem[] {
  const n = WEEKLY_POOL.length;
  if (!n) return [];
  const start = (shopWeek(now) * PER_WEEK) % n;
  return Array.from({ length: Math.min(PER_WEEK, n) }, (_, k) => WEEKLY_POOL[(start + k) % n]!);
}

/** A holiday's piece whose days are over (they end at midnight in Buenos Aires). */
export function seasonOver(item: OutfitItem, now = Date.now()): boolean {
  return !!item.season && now >= Date.parse(`${item.season.until}T00:00:00-03:00`) + 24 * 3600e3;
}

/** The holidays' present in the shop these days, if there's one. */
export function seasonPresent(now = Date.now()): OutfitItem | undefined {
  return OUTFIT_ITEMS.find((i) => i.season && !seasonOver(i, now));
}

/** Yours: bought, won, or free (a holiday's free piece, after its days, only if you put it on then: it's in `owned`). */
export function isYours(item: OutfitItem, owned: readonly string[], now = Date.now()): boolean {
  return owned.includes(item.id) || (item.price === 0 && !item.prize && !seasonOver(item, now));
}

/** On sale now (a prize never is): any piece that isn't a weekly one, or one of this week's; a holiday's, in its days. */
export function onSale(id: string, now = Date.now()): boolean {
  const item = OUTFIT_ITEMS.find((i) => i.id === id);
  if (!item || item.prize || seasonOver(item, now)) return false;
  return !item.weekly || weeklyItems(now).some((i) => i.id === id);
}

/** "2d 4h", "5h 12m": how long this week's pieces have left. */
export function timeLeft(now = Date.now()): string {
  const ms = Math.max(0, weekEndsAt(now) - now);
  const d = Math.floor(ms / 86400e3);
  const h = Math.floor((ms % 86400e3) / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
}
