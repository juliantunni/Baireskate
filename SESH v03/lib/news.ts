/**
 * What's new for you, as little red dots on the HUD until you've seen it: an achievement just
 * unlocked or a trick just learned (the dot on the pause button, then on Logros / Trucos, then the
 * item glows in its list), and the game's updates (a new feature, a new season's clothes…): a dot on
 * the way to it, and a short explanation where it is, until you've read it (lib/seen.ts: with your account).
 */

import { CREW_FOUND_TRICKS } from "./crew/types";
import { seen } from "./seen";

export type NewsKind = "logro" | "truco";

/** The game's updates, newest last: each one points somewhere ("where") and explains itself there. */
export interface GameUpdate {
  id: string;
  /** Where it lives: the dot follows the way there (see `has`). */
  where: "crew";
  title: string;
  text: readonly string[];
}

export const UPDATES: readonly GameUpdate[] = [
  {
    id: "crew-2",
    where: "crew",
    title: "Nuevo: las crews",
    text: [
      "Una crew es tu grupo de amigos en el park: tienen su propio chat de texto y de voz, privado, y pueden filmarse clips entre ustedes.",
      `Para armar una crew alcanza con aprender ${CREW_FOUND_TRICKS} trucos. Para que te inviten, no hace falta ninguno.`,
      "Se entra con Google: las invitaciones y tu crew quedan guardadas en tu cuenta.",
    ],
  },
];

const NEW_KEY = "sesh-news";

/** Where a dot shows: the pause button, its two lists, the menu round the skater, a part of the game. */
export type NewsSpot = "pause" | "logro" | "truco" | "skater" | GameUpdate["where"];

interface Saved {
  logro: string[];
  truco: string[];
}

class News {
  private fresh: Saved = { logro: [], truco: [] };
  private loaded = false;
  private listeners = new Set<() => void>();
  private version = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** Changes whenever anything does (for useSyncExternalStore). */
  get = (): number => {
    this.load();
    return this.version;
  };

  private load(): void {
    if (this.loaded || typeof window === "undefined") return;
    this.loaded = true;
    seen.subscribe(() => this.emit());
    try {
      const saved = JSON.parse(localStorage.getItem(NEW_KEY) ?? "null") as Partial<Saved> | null;
      if (saved) this.fresh = { logro: (saved.logro ?? []).map(String).slice(0, 100), truco: (saved.truco ?? []).map(String).slice(0, 100) };
    } catch {
      // Nothing saved.
    }
  }

  private changed(): void {
    try {
      localStorage.setItem(NEW_KEY, JSON.stringify(this.fresh));
    } catch {
      // It lasts the visit.
    }
    this.emit();
  }

  private emit(): void {
    this.version += 1;
    this.listeners.forEach((l) => l());
  }

  /** Just unlocked or learned: new until it's seen in its list. */
  add(kind: NewsKind, id: string): void {
    this.load();
    if (this.fresh[kind].includes(id)) return;
    this.fresh[kind] = [...this.fresh[kind], id];
    this.changed();
  }

  /** Still new (it glows in its list). */
  isNew(kind: NewsKind, id: string): boolean {
    this.load();
    return this.fresh[kind].includes(id);
  }

  /** Looked at the list: what was new isn't any more. */
  seen(kind: NewsKind, ids?: readonly string[]): void {
    this.load();
    const before = this.fresh[kind].length;
    this.fresh[kind] = ids ? this.fresh[kind].filter((id) => !ids.includes(id)) : [];
    if (this.fresh[kind].length !== before) this.changed();
  }

  /** The updates not read yet that live there. */
  updates(where: GameUpdate["where"]): GameUpdate[] {
    this.load();
    return UPDATES.filter((u) => u.where === where && !this.isRead(u.id));
  }

  /** Read (the "Entendido" under its explanation). */
  readUpdate(id: string): void {
    seen.add(`news:${id}`);
  }

  /** Read already (an update, or the week's news: lib/weekly.ts), or not known yet if it was. */
  isRead(id: string): boolean {
    this.load();
    return seen.has(`news:${id}`) || !seen.known();
  }

  /** A dot here? */
  has(spot: NewsSpot): boolean {
    this.load();
    switch (spot) {
      case "pause":
        return this.fresh.logro.length > 0 || this.fresh.truco.length > 0;
      case "logro":
      case "truco":
        return this.fresh[spot].length > 0;
      case "skater":
        return UPDATES.some((u) => !this.isRead(u.id));
      default:
        return this.updates(spot).length > 0;
    }
  }
}

export const news = new News();
