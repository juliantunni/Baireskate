import { legacy } from "../legacy/client";
import type { QuestInput } from "../quests/types";
import { news } from "../news";
import { grindKey, isGrab, trickKey, TRICK_BY_ID } from "./catalog";

/**
 * The tricks you've learned ("Trucos"): a trick or a grab landed, or a grind, slide or stall locked into, counts
 * once. Kept on this device and sent to the server (signed in), which keeps them for the count others see.
 */

const STORAGE = "sesh-learned";
/** Seconds to gather new ones before telling the server (one request for a whole line). */
const SEND_AFTER_S = 4;

/** What's learned from what the game says (pure, for the tests): `pending` holds tricks waiting to land. */
export function learnedFrom(input: QuestInput, pending: Set<string>): string[] {
  if (input.kind !== "event") return [];
  const { e } = input;
  if (e.type === "trick") {
    const key = trickKey(e.trick.name);
    // (a 360 shove-it takes the place of the first shove-it: that one wasn't landed)
    if (e.replaces) for (const id of pending) if (!isGrab(id)) pending.delete(id);
    if (key) pending.add(key);
    return [];
  }
  if (e.type === "grabStart") {
    if (isGrab(e.name)) pending.add(e.name);
    return [];
  }
  if (e.type === "bail") {
    pending.clear();
    return [];
  }
  if (e.type === "land") {
    const out = [...pending];
    pending.clear();
    return out;
  }
  if (e.type === "grindStart") {
    // (a grind straight off a trick: the trick counts as landed)
    const out = [...pending];
    pending.clear();
    const key = grindKey(e.name, e.style === "stall");
    if (key) out.push(key);
    return out;
  }
  return [];
}

class Learned {
  private done = new Set<string>();
  private pending = new Set<string>();
  private unsent = new Set<string>();
  private listeners = new Set<() => void>();
  private view: readonly string[] = [];
  private started = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): readonly string[] => this.view;
  has = (id: string): boolean => this.done.has(id);

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "[]") as unknown;
      if (Array.isArray(saved)) for (const id of saved) if (TRICK_BY_ID.has(String(id))) this.done.add(String(id));
    } catch {
      // Nothing saved.
    }
    legacy.subscribe(() => this.merge());
    this.merge();
    this.emit();
  }

  feed(input: QuestInput): void {
    const got = learnedFrom(input, this.pending).filter((id) => !this.done.has(id));
    if (!got.length) return;
    for (const id of got) {
      this.done.add(id);
      this.unsent.add(id);
      news.add("truco", id);
    }
    this.save();
    this.emit();
    this.schedule();
  }

  /** The server's and ours together; what it doesn't have yet, sent (once signed in). */
  private merge(): void {
    const server = legacy.get().learned;
    let changed = false;
    for (const id of server) {
      if (this.done.has(id) || !TRICK_BY_ID.has(id)) continue;
      this.done.add(id);
      changed = true;
    }
    const have = new Set(server);
    for (const id of this.done) if (!have.has(id)) this.unsent.add(id);
    if (changed) {
      this.save();
      this.emit();
    }
    if (this.unsent.size && legacy.get().coins !== null) this.schedule();
  }

  private schedule(): void {
    if (this.timer || typeof window === "undefined") return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const ids = [...this.unsent];
      if (!ids.length || legacy.get().coins === null) return;
      this.unsent.clear();
      void legacy.learn(ids).then((error) => {
        // (guests keep them here; offline, they go next time)
        if (error) for (const id of ids) this.unsent.add(id);
      });
    }, SEND_AFTER_S * 1000);
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE, JSON.stringify([...this.done]));
    } catch {
      // They last the session.
    }
  }

  private emit(): void {
    this.view = [...this.done];
    this.listeners.forEach((l) => l());
  }
}

export const learned = new Learned();
