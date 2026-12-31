import { OUTFIT_ITEMS } from "../outfit/catalog";
import type { GraffitiTool } from "./types";

/**
 * Coins: every combo you bank pays coins by tier (COIN_TIERS): under 2,000 points
 * nothing, then more the bigger it is, up to 14 from 200,000. The first time you
 * land each trick pays NEW_TRICK_COINS apart (lib/server/park-rules.ts). Coins add up
 * and stay with you between sessions (the server keeps them), but combos pay at
 * most DAILY_COIN_CAP a day (Buenos Aires).
 * Coins buy paint colours and tools.
 */
export function coinsFor(points: number): number {
  for (const [min, coins] of COIN_TIERS) if (points >= min) return coins;
  return 0;
}

/** Most coins combos can earn in a day (Buenos Aires). */
export const DAILY_COIN_CAP = 120;
/** What the first landing of each trick pays, once per trick (outside the day's cap). */
export const NEW_TRICK_COINS = 2;
/** The day's count, as the profile keeps it (`session.id`). */
export const coinDayKey = (day: number) => `day-${day}`;

/** Coins per banked combo, by its points: [from, coins], biggest first. */
const COIN_TIERS: readonly (readonly [number, number])[] = [
  [200000, 14],
  [100000, 10],
  [50000, 7],
  [25000, 5],
  [10000, 3],
  [5000, 2],
  [2000, 1],
];

/**
 * Shop items: paint colours and tools (with their width in world units; 15 = 1 m).
 * A colour is a can of paint that runs out (see paint.ts): any colour costs 15
 * a can. A tool with price 0 is yours from the start.
 */
export const COLORS: readonly { id: string; hex: string; name: string; price: number }[] = [
  { id: "color:negro", hex: "#141418", name: "Negro", price: 15 },
  { id: "color:blanco", hex: "#f4f2ec", name: "Blanco", price: 15 },
  { id: "color:rojo", hex: "#e8322e", name: "Rojo", price: 15 },
  { id: "color:amarillo", hex: "#ffd23f", name: "Amarillo", price: 15 },
  { id: "color:azul", hex: "#1f5fd7", name: "Azul", price: 15 },
  { id: "color:verde", hex: "#2fbf71", name: "Verde", price: 15 },
  { id: "color:rosa", hex: "#ff5fb0", name: "Rosa", price: 15 },
  { id: "color:violeta", hex: "#7b3fe0", name: "Violeta", price: 15 },
  { id: "color:naranja", hex: "#ff8a1f", name: "Naranja", price: 15 },
  { id: "color:celeste", hex: "#45c9f0", name: "Celeste", price: 15 },
  { id: "color:menta", hex: "#62f2b0", name: "Menta", price: 15 },
  { id: "color:marron", hex: "#8b5a2b", name: "Marrón", price: 15 },
  { id: "color:plateado", hex: "#b9c0cc", name: "Plateado", price: 15 },
  { id: "color:dorado", hex: "#d4a72c", name: "Dorado", price: 15 },
];

export const BRUSHES: readonly { id: string; tool: GraffitiTool; width: number; name: string; price: number }[] = [
  { id: "brush:marker-fine", tool: "marker", width: 0.6, name: "Marcador fino", price: 0 },
  { id: "brush:marker-thick", tool: "marker", width: 1.4, name: "Marcador grueso", price: 20 },
  { id: "brush:spray-fine", tool: "spray", width: 2.2, name: "Aerosol fino", price: 40 },
  { id: "brush:spray-mid", tool: "spray", width: 4, name: "Aerosol", price: 80 },
  { id: "brush:spray-fat", tool: "spray", width: 7, name: "Aerosol fat cap", price: 150 },
];

/**
 * Skins: everyone starts as the cockroach; the others are bought with coins
 * (once, for good). Ids are "skin:" + the character's id (prefs.CharacterId).
 */
export const SKINS: readonly { id: string; character: string; price: number }[] = [
  { id: "skin:cucaracha", character: "cucaracha", price: 0 },
  { id: "skin:rata", character: "rata", price: 60 },
  { id: "skin:gato", character: "gato", price: 120 },
  { id: "skin:ardilla", character: "ardilla", price: 200 },
];

export const skinOf = (character: string) => SKINS.find((s) => s.character === character);

/** Whether this character is yours (the cockroach always is). */
export function ownsSkin(owned: readonly string[], character: string): boolean {
  const skin = skinOf(character);
  return !!skin && owns(owned, skin);
}

/**
 * Filters for a clip or a photo: one use each (paid again next time). Bought for the clip or photo
 * open now, and kept while you re-edit it; nothing is added to what you own.
 */
export const FILTERS: readonly { id: string; price: number }[] = [
  { id: "filter:vhs", price: 20 },
  { id: "filter:polaroid", price: 10 },
];

export function priceOf(item: string): number | null {
  return (
    FILTERS.find((f) => f.id === item)?.price ??
    COLORS.find((c) => c.id === item)?.price ??
    BRUSHES.find((b) => b.id === item)?.price ??
    SKINS.find((s) => s.id === item)?.price ??
    OUTFIT_ITEMS.find((o) => o.id === item && !o.prize)?.price ??
    null
  );
}

export function owns(owned: readonly string[], item: { id: string; price: number }): boolean {
  return item.price === 0 || owned.includes(item.id);
}
