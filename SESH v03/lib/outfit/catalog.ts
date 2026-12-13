import type { OutfitCategory, OutfitItemBase } from "./types";

/**
 * The clothes shop's first batch: four of each, few and good. Flat toon colours from the game's own
 * palette (ink, paper, the HUD's orange), nothing printed on them; the shapes are built in
 * render3d/outfit3d.ts from `style`, the thumbnails in components/sesh/shop-ui.tsx.
 *
 * No three.js here: the server imports this to check prices.
 */

export type OutfitStyle =
  // gorra
  | "cap"
  | "cap-back"
  | "beanie"
  | "bucket"
  // remera
  | "tee"
  | "longsleeve"
  | "hoodie"
  | "tank"
  // pantalón
  | "baggy"
  | "cargo"
  | "shorts"
  | "jogger"
  // zapas
  | "lowtop"
  | "hightop"
  | "slipon"
  | "chunky";

export interface OutfitItem extends OutfitItemBase {
  style: OutfitStyle;
  /** Main colour (0xrrggbb). */
  color: number;
  /** Second colour: a cap's visor, a hoodie's strings, a shoe's sole or stripe. */
  accent: number;
}

const INK = 0x1c1a22;
const PAPER = 0xf4f2ec;

export const OUTFIT_ITEMS: readonly OutfitItem[] = [
  { id: "fit:gorra-negra", category: "gorra", name: "Gorra negra", price: 0, style: "cap", color: INK, accent: INK },
  { id: "fit:gorra-naranja", category: "gorra", name: "Gorra al revés", price: 15, style: "cap-back", color: 0xe8781c, accent: INK },
  { id: "fit:gorro-lana", category: "gorra", name: "Gorro de lana", price: 20, style: "beanie", color: 0xd8a62c, accent: 0xb88a1c },
  { id: "fit:piluso", category: "gorra", name: "Piluso", price: 25, style: "bucket", color: 0x6f7a4a, accent: 0x5c653c },

  { id: "fit:remera-blanca", category: "remera", name: "Remera blanca", price: 0, style: "tee", color: PAPER, accent: PAPER },
  { id: "fit:manga-larga", category: "remera", name: "Manga larga a rayas", price: 20, style: "longsleeve", color: 0x2f3f6e, accent: PAPER },
  { id: "fit:buzo-gris", category: "remera", name: "Buzo con capucha", price: 30, style: "hoodie", color: 0x9a98a2, accent: PAPER },
  { id: "fit:musculosa", category: "remera", name: "Musculosa negra", price: 10, style: "tank", color: INK, accent: INK },

  { id: "fit:baggy-jean", category: "pantalon", name: "Jean baggy", price: 0, style: "baggy", color: 0x4a6aa0, accent: 0x3a5688 },
  { id: "fit:cargo", category: "pantalon", name: "Cargo verde", price: 25, style: "cargo", color: 0x5c6a3e, accent: 0x4a5632 },
  { id: "fit:bermuda", category: "pantalon", name: "Bermuda", price: 15, style: "shorts", color: 0xc8b088, accent: 0xb09a74 },
  { id: "fit:jogging", category: "pantalon", name: "Jogging negro", price: 20, style: "jogger", color: 0x2c2a34, accent: PAPER },

  { id: "fit:zapas-negras", category: "zapas", name: "Clásicas negras", price: 0, style: "lowtop", color: INK, accent: PAPER },
  { id: "fit:zapas-rojas", category: "zapas", name: "Caña alta rojas", price: 25, style: "hightop", color: 0xc8322e, accent: PAPER },
  { id: "fit:zapas-cuadros", category: "zapas", name: "Sin cordones", price: 20, style: "slipon", color: PAPER, accent: INK },
  { id: "fit:zapas-gordas", category: "zapas", name: "Gordas blancas", price: 30, style: "chunky", color: PAPER, accent: 0xe8781c },
];

export const OUTFIT_BY_ID: ReadonlyMap<string, OutfitItem> = new Map(OUTFIT_ITEMS.map((item) => [item.id, item]));

/** The shop's categories, top to bottom (the board opens the board editor). */
export const SHOP_CATEGORIES: readonly { id: OutfitCategory | "tabla"; label: string }[] = [
  { id: "gorra", label: "Gorras" },
  { id: "remera", label: "Remeras" },
  { id: "pantalon", label: "Pantalones" },
  { id: "zapas", label: "Zapatillas" },
  { id: "tabla", label: "Tablas" },
];
