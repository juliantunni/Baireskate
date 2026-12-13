import { ACHIEVEMENT_BY_ID } from "../achievements-rewards";
import { legacy } from "../legacy/client";
import { track } from "../metrics";
import { achievementSound } from "../skate/audio/cheers";
import { AchievementWatch } from "./achievements-watch";
import type { QuestInput } from "./types";

/**
 * The park's achievements: unlocked here as you play (AchievementWatch, or `unlock` for what the game
 * reports), remembered on this device, and paid by the server once (op "achievement"). A guest keeps them
 * here and gets paid once they sign in.
 */

const STORAGE = "sesh-achievements";

export interface AchievementView {
  /** Unlocked: id → when. */
  done: Readonly<Record<string, number>>;
  /** Just unlocked: for the HUD's notice (`key` changes each time). */
  fresh: { key: number; id: string; name: string; coins: number } | null;
}

class Achievements {
  private watch = new AchievementWatch();
  private done: Record<string, number> = {};
  private listeners = new Set<() => void>();
  private view: AchievementView = { done: {}, fresh: null };
  private started = false;
  private freshKey = 0;
  private claiming = new Set<string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): AchievementView => this.view;

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Record<string, number> | null;
      if (saved && typeof saved === "object") for (const [id, at] of Object.entries(saved)) if (ACHIEVEMENT_BY_ID.has(id)) this.done[id] = Number(at) || Date.now();
    } catch {
      // Nothing saved.
    }
    legacy.subscribe(() => this.mergeServer());
    this.mergeServer();
    this.emit();
  }

  /** Fed by the quest tracker with everything it hears. */
  feed(input: QuestInput): void {
    for (const id of this.watch.feed(input)) this.unlock(id);
  }

  /** A fresh run: half-done things (a jump, the stairs) don't carry over. */
  resetRun(): void {
    this.watch.reset();
  }

  /** Unlocked (once): the notice, the metric, and the server pays. */
  unlock(id: string): void {
    const info = ACHIEVEMENT_BY_ID.get(id);
    if (!info || this.done[id]) return;
    this.done = { ...this.done, [id]: Date.now() };
    this.persist();
    this.freshKey += 1;
    this.view = { ...this.view, fresh: { key: this.freshKey, id, name: info.name, coins: info.coins } };
    this.emit();
    track("achievement", { id });
    achievementSound();
    this.claim(id);
  }

  private claim(id: string): void {
    if (this.claiming.has(id) || legacy.get().coins === null) return;
    this.claiming.add(id);
    void legacy.claimAchievement(id).finally(() => this.claiming.delete(id));
  }

  private mergeServer(): void {
    const server = legacy.get().achievements;
    let changed = false;
    for (const [id, at] of Object.entries(server)) {
      if (this.done[id] || !ACHIEVEMENT_BY_ID.has(id)) continue;
      this.done = { ...this.done, [id]: at };
      changed = true;
    }
    // Unlocked here but not paid yet (offline, or as a guest): ask again once the profile is in.
    for (const id of Object.keys(this.done)) if (!server[id]) this.claim(id);
    if (changed) {
      this.persist();
      this.emit();
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(this.done));
    } catch {
      // Private mode or full: they last the session.
    }
  }

  private emit(): void {
    this.view = { ...this.view, done: { ...this.done } };
    this.listeners.forEach((l) => l());
  }
}

export const achievements = new Achievements();
