/**
 * Clothes (the hanger in the menu round your skater): what you can wear, by category. The pieces and
 * their prices are in catalog.ts, how they look on each rider in render3d/outfit3d.ts, the shop's state
 * in shop.ts. What you bought goes in the profile's `owned` (ids start with "fit:"), what you wear in
 * `outfit`; the server checks both.
 */
export type OutfitCategory = "gorra" | "remera" | "pantalon" | "zapas";
export const OUTFIT_CATEGORIES: readonly OutfitCategory[] = ["gorra", "remera", "pantalon", "zapas"];

/** What you wear: one piece (its id) per category, or nothing there. */
export type Outfit = Partial<Record<OutfitCategory, string>>;

export interface OutfitItemBase {
  /** "fit:…" */
  id: string;
  category: OutfitCategory;
  name: string;
  /** Coins; 0: free, always yours. */
  price: number;
}

export const OUTFIT_PREFIX = "fit:";
/** An outfit id's shape (what the live server lets through). */
export const OUTFIT_ID = /^fit:[a-z0-9-]{1,32}$/;

/** "g=fit:x,r=fit:y": an outfit as one short string (the live server passes it along as is). */
const KEY: Record<OutfitCategory, string> = { gorra: "g", remera: "r", pantalon: "p", zapas: "z" };
export function encodeOutfit(o: Outfit): string {
  return OUTFIT_CATEGORIES.filter((c) => o[c]).map((c) => `${KEY[c]}=${o[c]}`).join(",");
}
export function decodeOutfit(s: unknown): Outfit {
  const out: Outfit = {};
  for (const part of String(s ?? "").split(",")) {
    const [k, id] = part.split("=");
    const cat = OUTFIT_CATEGORIES.find((c) => KEY[c] === k);
    if (cat && id && OUTFIT_ID.test(id)) out[cat] = id;
  }
  return out;
}
