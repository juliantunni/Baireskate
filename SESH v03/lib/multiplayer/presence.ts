/**
 * Noticing the others: who's just come into the park, and who's waving at you (one tap on them, "Saludar").
 * One notice at a time, for a few seconds.
 */
export interface PresenceNotice {
  key: number;
  kind: "join" | "wave";
  id: string;
  name: string;
  /** For the menu that opens on a tap. */
  tag: string;
}

const SHOW_MS = 5000;
/** Someone who drops and comes back isn't announced again so soon. */
const AGAIN_MS = 120_000;

class Presence {
  private notice: PresenceNotice | null = null;
  private key = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seen = new Map<string, number>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): PresenceNotice | null => this.notice;

  private show(next: Omit<PresenceNotice, "key"> | null): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (next) {
      this.key += 1;
      this.notice = { ...next, key: this.key };
      this.timer = setTimeout(() => this.show(null), SHOW_MS);
    } else this.notice = null;
    this.listeners.forEach((l) => l());
  }

  joined(p: { id: string; name: string; tag: string }): void {
    const who = p.tag || p.id;
    const now = Date.now();
    const before = this.seen.get(who) ?? 0;
    this.seen.set(who, now);
    // (a wave on screen matters more)
    if (now - before < AGAIN_MS || this.notice?.kind === "wave") return;
    this.show({ kind: "join", ...p });
  }
  /** Already here when you came in: not news if they drop and come back. */
  here(tag: string): void {
    if (tag) this.seen.set(tag, Date.now());
  }
  waved(p: { id: string; name: string; tag: string }): void {
    this.show({ kind: "wave", ...p });
  }
  gone(id: string): void {
    if (this.notice?.id === id) this.show(null);
  }
  clear(): void {
    if (this.notice) this.show(null);
  }
}

export const presence = new Presence();
