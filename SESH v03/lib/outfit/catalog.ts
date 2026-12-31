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
  | "headphones"
  | "santa"
  | "crown"
  // remera
  | "tee"
  | "longsleeve"
  | "hoodie"
  | "tank"
  | "puffer"
  // pantalón
  | "baggy"
  | "cargo"
  | "shorts"
  | "jogger"
  | "track"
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
  /** Sold only in the week it rotates in (rotation.ts); yours for good once bought. */
  weekly?: true;
  /** A holiday's piece: in the shop up to that day (Buenos Aires, included; rotation.ts). Free: it's yours
   * for good if you put it on while it's there. `label`: until when, as the shop says it. */
  season?: { until: string; label: string };
  /** Not for sale: won, and kept while you hold the title (the month's champion's crown). Only whoever has it sees it. */
  prize?: true;
  /** Made by hand in Blender: public/models/ropa/<model>.glb (or <model>_gato_negro.glb… per cat),
   * worn instead of the moulded one (render3d/outfit-models.ts says how to make it). */
  model?: string;
}

const INK = 0x1c1a22;
const PAPER = 0xf4f2ec;

export const OUTFIT_ITEMS: readonly OutfitItem[] = [
  { id: "fit:gorra-negra", category: "gorra", name: "Gorra negra", price: 0, style: "cap", color: INK, accent: INK },
  { id: "fit:gorra-naranja", category: "gorra", name: "Gorra al revés", price: 15, style: "cap-back", color: 0xe8781c, accent: INK },
  { id: "fit:gorro-lana", category: "gorra", name: "Gorro de lana", price: 20, style: "beanie", color: 0xd8a62c, accent: 0xb88a1c },
  { id: "fit:piluso", category: "gorra", name: "Piluso", price: 25, style: "bucket", color: 0x6f7a4a, accent: 0x5c653c },

  { id: "fit:remera-blanca", category: "remera", name: "Remera blanca", price: 0, style: "tee", color: PAPER, accent: PAPER },
  { id: "fit:manga-larga", category: "remera", name: "Manga larga azul", price: 20, style: "longsleeve", color: 0x2f3f6e, accent: PAPER },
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

  // The week's pieces: dear ones to save up for (3 to 5 days of good sessions), three a week (rotation.ts).
  { id: "fit:auris-negros", category: "gorra", name: "Auriculares", price: 350, style: "headphones", color: INK, accent: 0xe8781c, weekly: true },
  { id: "fit:auris-blancos", category: "gorra", name: "Auriculares blancos", price: 350, style: "headphones", color: PAPER, accent: 0x2f3f6e, weekly: true },
  { id: "fit:gorra-dorada", category: "gorra", name: "Gorra dorada", price: 300, style: "cap", color: 0xd8a62c, accent: INK, weekly: true },
  { id: "fit:inflable-naranja", category: "remera", name: "Campera inflable", price: 450, style: "puffer", color: 0xe8781c, accent: INK, weekly: true },
  { id: "fit:inflable-negra", category: "remera", name: "Inflable negra", price: 450, style: "puffer", color: 0x2c2a34, accent: 0xd8a62c, weekly: true },
  { id: "fit:franjas-negro", category: "pantalon", name: "Deportivo con franjas", price: 350, style: "track", color: INK, accent: PAPER, weekly: true },
  { id: "fit:franjas-rojo", category: "pantalon", name: "Deportivo rojo", price: 350, style: "track", color: 0xb02a2a, accent: PAPER, weekly: true },
  { id: "fit:zapas-doradas", category: "zapas", name: "Doradas", price: 500, style: "chunky", color: 0xd8a62c, accent: INK, weekly: true },

  // The holidays' present.
  { id: "fit:gorro-navidad", category: "gorra", name: "Gorrito navideño", price: 0, style: "santa", color: 0xc8322e, accent: PAPER, season: { until: "2027-01-06", label: "Hasta Reyes" } },

  // The month's champion's (park-rules.ts: from their month's close to the next one).
  { id: "fit:coronita", category: "gorra", name: "Coronita del mes", price: 0, style: "crown", color: 0xf2b632, accent: 0xc8322e, prize: true },
];
export const CROWN = "fit:coronita";

export const OUTFIT_BY_ID: ReadonlyMap<string, OutfitItem> = new Map(OUTFIT_ITEMS.map((item) => [item.id, item]));

/** The shop's categories, top to bottom (the board opens the board editor; "semana", the week's pieces). */
export const SHOP_CATEGORIES: readonly { id: OutfitCategory | "tabla" | "semana"; label: string }[] = [
  { id: "semana", label: "Esta semana" },
  { id: "gorra", label: "Gorras" },
  { id: "remera", label: "Remeras" },
  { id: "pantalon", label: "Pantalones" },
  { id: "zapas", label: "Zapatillas" },
  { id: "tabla", label: "Tablas" },
];
