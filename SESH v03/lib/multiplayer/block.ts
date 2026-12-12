/**
 * Players you blocked, by their public tag (kept on this device). You don't see
 * their chat or their bubbles, their challenges and private messages are turned
 * down without asking you, and their voice is muted.
 */
const KEY = "sesh-blocked";

function load(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.map(String).slice(0, 500) : [];
  } catch {
    return [];
  }
}

class Blocked {
  private list: readonly string[] = typeof window === "undefined" ? [] : load();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): readonly string[] => this.list;

  has(tag: string | undefined | null): boolean {
    return !!tag && this.list.includes(tag);
  }

  set(tag: string, on: boolean): void {
    if (!tag || on === this.has(tag)) return;
    this.list = on ? [...this.list, tag] : this.list.filter((t) => t !== tag);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
    } catch {
      // No storage: blocked for this visit only.
    }
    this.listeners.forEach((l) => l());
  }
}

export const blocked = new Blocked();
