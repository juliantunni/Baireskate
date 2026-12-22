import { account } from "./account";
import { legacy } from "./legacy/client";

/**
 * What you've already been told, once and for all: the regulars you've met, the tutorial's ending, the
 * week's news and the updates you've read. Kept on this device and, signed in, with your account: on
 * another device, or after signing out and back in, none of it comes up again.
 */
const STORAGE = "sesh-seen"; // (lib/account.ts, too: another player on this device)
const SEND_AFTER_MS = 800;

/** Where each kind was kept before there was one place for all of it. */
const OLD: readonly { key: string; prefix: string }[] = [
  { key: "sesh-npc-met", prefix: "npc:" },
  { key: "sesh-news-read", prefix: "news:" },
];

class Seen {
  private ids = new Set<string>();
  private unsent = new Set<string>();
  /** Sent this visit: once is enough, whatever the server makes of them. */
  private sent = new Set<string>();
  private started = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  has(id: string): boolean {
    this.start();
    return this.ids.has(id);
  }

  add(id: string): void {
    this.start();
    if (this.ids.has(id)) return;
    this.ids.add(id);
    this.unsent.add(id);
    this.changed();
    this.schedule();
  }

  /** Whether what's missing here is really new to you: signed in, not before your profile has come. */
  known(): boolean {
    const { status } = account.get();
    return status === "out" || (status === "in" && legacy.get().coins !== null);
  }

  private start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    const list = (key: string): string[] => {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
        return Array.isArray(saved) ? saved.map(String) : [];
      } catch {
        return [];
      }
    };
    for (const id of list(STORAGE)) this.ids.add(id);
    for (const { key, prefix } of OLD) for (const id of list(key)) this.ids.add(prefix + id);
    try {
      if (localStorage.getItem("sesh-profe-met") === "1") this.ids.add("npc:christian");
    } catch {
      // No storage.
    }
    let was = this.known();
    const merge = () => {
      const now = this.known();
      if (this.merge() || now !== was) this.changed();
      was = now;
    };
    legacy.subscribe(merge);
    account.subscribe(merge);
    if (this.merge()) this.save();
  }

  /** Your account's and this device's together; what it doesn't have yet, sent. */
  private merge(): boolean {
    const server = new Set(legacy.get().seen);
    let changed = false;
    for (const id of server) {
      if (this.ids.has(id)) continue;
      this.ids.add(id);
      changed = true;
    }
    for (const id of this.ids) if (!server.has(id) && !this.sent.has(id)) this.unsent.add(id);
    this.schedule();
    return changed;
  }

  private schedule(): void {
    if (this.timer || !this.unsent.size || legacy.get().coins === null || !account.earns()) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const ids = [...this.unsent];
      this.unsent.clear();
      for (const id of ids) this.sent.add(id);
      // (it didn't get there: the next visit)
      void legacy.markSeen(ids);
    }, SEND_AFTER_MS);
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE, JSON.stringify([...this.ids]));
    } catch {
      // It lasts the visit.
    }
  }

  private changed(): void {
    this.save();
    this.listeners.forEach((l) => l());
  }
}

export const seen = new Seen();
