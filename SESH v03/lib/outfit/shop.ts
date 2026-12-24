import { isYours, onSale, seasonPresent } from "./rotation";
import { diagEnabled } from "../skate/diag";
import { questAction } from "../quests/action-event";
import { account } from "../account";
import { legacy } from "../legacy/client";
import { track } from "../metrics";
import { hud } from "../skate/hud-store";
import { session } from "../skate/session";
import { OUTFIT_ITEMS } from "./catalog";
import type { Outfit, OutfitCategory } from "./types";

/**
 * The clothes shop (the hanger in the menu round your skater): the game pauses while it's open. You try
 * things on (only here, on the big rider), buy them with coins (the server checks and keeps them) and
 * wear them (everyone online sees them). The panel (components/sesh/shop-ui.tsx) reads `get()` and
 * calls the actions; "tabla" opens the board editor that already exists.
 */

export type ShopCategory = OutfitCategory | "tabla" | "semana";

export interface ShopView {
  open: boolean;
  category: ShopCategory;
  /** What the big rider has on: what you wear, with what you're trying on over it. */
  trying: Outfit;
  /** What you wear. */
  worn: Outfit;
  /** Ids you bought (free ones are always yours: see `owns`). */
  owned: readonly string[];
  /** null: not loaded yet (or a guest with no profile). */
  coins: number | null;
  /** A purchase or a change on its way to the server. */
  busy: boolean;
  /** Why the last action didn't go through. */
  error: string | null;
  /** Guests can try on and wear the free pieces; buying needs an account. */
  guest: boolean;
  /** "Tabla": the board editor (components/sesh/board-tuner.tsx) open over the shop. */
  boards: boolean;
}

const ITEM = new Map(OUTFIT_ITEMS.map((i) => [i.id, i]));

class Shop {
  private view: ShopView = { open: false, category: "remera", trying: {}, worn: {}, owned: [], coins: null, busy: false, error: null, guest: true, boards: false };
  private listeners = new Set<() => void>();
  /** The pieces being tried on (over what you wear), by category; null: taken off. */
  private tried: Partial<Record<OutfitCategory, string | null>> = {};
  private watching = false;

  subscribe = (listener: () => void): (() => void) => {
    this.watch();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): ShopView => this.view;

  /** Keeps up with the profile (coins, what's yours) and closes if the game leaves the pause some other way. */
  private watch(): void {
    if (this.watching || typeof window === "undefined") return;
    this.watching = true;
    legacy.subscribe(() => this.refresh());
    hud.subscribe(() => {
      if (this.view.open && hud.getSnapshot().phase !== "paused") this.close();
    });
    this.refresh();
  }

  private refresh(patch: Partial<ShopView> = {}): void {
    const p = legacy.get();
    const worn = p.outfit;
    const trying: Outfit = { ...worn };
    for (const [c, id] of Object.entries(this.tried) as [OutfitCategory, string | null][]) {
      if (id) trying[c] = id;
      else delete trying[c];
    }
    this.view = { ...this.view, worn, trying, owned: p.owned, coins: p.coins, guest: !account.earns(), ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Free, or bought. */
  owns = (id: string): boolean => {
    const item = ITEM.get(id);
    return !!item && isYours(item, this.view.owned);
  }

  /** The hanger: pause the game and open. */
  openShop = (): void => {
    if (hud.getSnapshot().phase !== "playing") return;
    this.watch();
    session.pause();
    this.tried = {};
    // (a holiday's present you don't have yet: straight to where it is)
    const gift = seasonPresent();
    const present = gift && !this.view.owned.includes(gift.id) && this.view.worn[gift.category] !== gift.id ? gift : undefined;
    this.refresh({ open: true, error: null, busy: false, ...(present ? { category: present.category, boards: false } : {}) });
    track("shop_open");
    questAction("shop");
  }

  close = (): void => {
    if (!this.view.open) return;
    this.tried = {};
    this.refresh({ open: false, error: null, boards: false });
    if (hud.getSnapshot().phase === "paused") session.resume();
  }

  /** "Tabla" opens the board editor; closing it goes back to the clothes. */
  setCategory = (category: ShopCategory): void => {
    // "Tabla": the board editor, inside the shop (shop-ui.tsx).
    this.refresh({ category, boards: category === "tabla", error: null });
  }

  closeBoards = (): void => {
    this.refresh({ boards: false });
  }

  /** On the big rider only (nothing bought or worn yet). Again on the same piece: back to what you wear. */
  tryOn = (id: string): void => {
    const item = ITEM.get(id);
    if (!item) return;
    const c = item.category;
    this.tried[c] = this.view.trying[c] === id && this.view.worn[c] !== id ? (this.view.worn[c] ?? null) : id;
    this.refresh({ error: null });
  }

  /** Buys it (the server checks the coins and keeps it) and puts it on. */
  buy = async (id: string): Promise<void> => {
    const item = ITEM.get(id);
    if (!item || this.view.busy) return;
    if (this.owns(id)) return this.wear(id);
    if (this.view.guest) {
      this.refresh({ error: "Entrá con Google para comprar ropa" });
      return;
    }
    if (!onSale(id)) {
      this.refresh({ error: "Esa prenda ya no está esta semana" });
      return;
    }
    if ((this.view.coins ?? 0) < item.price) {
      this.refresh({ error: "No te alcanzan las monedas" });
      return;
    }
    this.refresh({ busy: true, error: null });
    const error = await legacy.buy(id);
    if (error) {
      this.refresh({ busy: false, error });
      return;
    }
    track("buy", { id, price: item.price, ...(item.weekly ? { weekly: 1 } : {}) });
    this.refresh({ busy: false });
    await this.wear(id);
  }

  /** Puts on something of yours (in its category, instead of what was there). */
  wear = async (id: string): Promise<void> => {
    const item = ITEM.get(id);
    if (!item || !this.owns(id) || this.view.busy) return;
    await this.change({ ...this.view.worn, [item.category]: id }, item.category);
  }

  /** Nothing in that category. */
  takeOff = async (category: OutfitCategory): Promise<void> => {
    if (this.view.busy) return;
    const next = { ...this.view.worn };
    delete next[category];
    await this.change(next, category);
  }

  private async change(outfit: Outfit, category: OutfitCategory): Promise<void> {
    this.refresh({ busy: true, error: null });
    const error = await legacy.wearOutfit(outfit);
    if (!error) delete this.tried[category];
    this.refresh({ busy: false, error });
  }
}

export const shop = new Shop();
// Diag (?diag, local and preview only): the shop on window, to open it from the console or a test.
if (diagEnabled()) Object.assign(window as unknown as Record<string, unknown>, { __shop: shop });
