import { LEVEL } from "../skate/level";
import { ACHIEVEMENT_BY_ID, CATEGORY_ACHIEVEMENTS } from "../achievements-rewards";
import { legacy } from "../legacy/client";
import { track } from "../metrics";
import { achievementSound } from "../skate/audio/cheers";
import { news } from "../news";
import { learned } from "../progress/learned";
import { AchievementWatch, DIOGENES_DAYS, nextStreak, streakNow, type AchievementCounts, type Streak } from "./achievements-watch";
import { dayNumber } from "./diogenes";
import { printProBoard } from "./pro-print";
import type { QuestInput } from "./types";

/**
 * The park's achievements: unlocked here as you play (AchievementWatch, or `unlock` for what the game
 * reports), remembered on this device, and paid by the server once (op "achievement"). A guest keeps them
 * here and gets paid once they sign in.
 */

const STORAGE = "sesh-achievements";
const COUNTS = "sesh-achievement-counts";
const DIOGENES = "sesh-diogenes-streak";

export interface AchievementView {
  /** Unlocked: id → when. */
  done: Readonly<Record<string, number>>;
  /** Just unlocked: for the HUD's notice (`key` changes each time). */
  fresh: { key: number; id: string; name: string; coins: number } | null;
  /** Days in a row you've talked to Diógenes (0 if the streak is over), and the last day you did (dayNumber). */
  diogenes: number;
  diogenesDay: number;
}

class Achievements {
  private watch = new AchievementWatch();
  private done: Record<string, number> = {};
  private listeners = new Set<() => void>();
  private view: AchievementView = { done: {}, fresh: null, diogenes: 0, diogenesDay: -10 };
  private streak: Streak = { day: -10, days: 0 };
  private started = false;
  private freshKey = 0;
  private claiming = new Set<string>();
  /** The tricks learned when the categories were last looked at. */
  private counted: readonly string[] | null = null;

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
    try {
      const counts = JSON.parse(localStorage.getItem(COUNTS) ?? "null") as AchievementCounts | null;
      if (counts) this.watch.counts = { falls: Number(counts.falls) || 0, fallsInRow: Number(counts.fallsInRow) || 0 };
      const streak = JSON.parse(localStorage.getItem(DIOGENES) ?? "null") as Streak | null;
      if (streak) this.streak = { day: Number(streak.day) || -10, days: Number(streak.days) || 0 };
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
    this.categories();
    printProBoard();
    if (this.watch.changed) {
      this.watch.changed = false;
      this.save(COUNTS, this.watch.counts);
    }
  }

  /** A category reached with what you've learned (or reached before they were achievements: just the highest is told). */
  private categories(): void {
    const tricks = learned.get();
    if (tricks === this.counted) return;
    this.counted = tricks;
    const got = CATEGORY_ACHIEVEMENTS.filter((a) => tricks.length >= a.tricks! && !this.done[a.id]);
    got.forEach((a, i) => this.unlock(a.id, i < got.length - 1));
  }

  /** You talked to Diógenes today: the streak goes on ("Discípulo" at 30 days). */
  talkedToDiogenes(): void {
    const next = nextStreak(this.streak, dayNumber());
    if (next === this.streak) return;
    this.streak = next;
    this.save(DIOGENES, next);
    this.emit();
    if (next.days >= DIOGENES_DAYS) this.unlock("diogenes-30");
  }

  private save(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // It lasts the session.
    }
  }

  /** A fresh run: half-done things (a jump, the stairs) don't carry over. */
  resetRun(): void {
    this.watch.reset();
  }

  /** Unlocked (once): the notice (unless `quiet`), the metric, and the server pays. */
  unlock(id: string, quiet = false): void {
    const info = ACHIEVEMENT_BY_ID.get(id);
    if (!info || this.done[id] || LEVEL) return;
    this.done = { ...this.done, [id]: Date.now() };
    this.persist();
    if (!quiet) {
      this.freshKey += 1;
      this.view = { ...this.view, fresh: { key: this.freshKey, id, name: info.name, coins: info.coins } };
    }
    this.emit();
    track("achievement", { id });
    news.add("logro", id);
    if (!quiet) achievementSound();
    this.claim(id);
  }

  private claim(id: string): void {
    if (this.claiming.has(id) || legacy.get().coins === null) return;
    // (a category: once the server has heard of the tricks, learned.ts sends them a moment later)
    if (legacy.get().learned.length < (ACHIEVEMENT_BY_ID.get(id)?.tricks ?? 0)) return;
    this.claiming.add(id);
    void legacy.claimAchievement(id).finally(() => this.claiming.delete(id));
  }

  private mergeServer(): void {
    const server = legacy.get().achievements;
    let changed = false;
    // Diógenes: the account's streak wins over this device's (Julián 31-dic: it counted on each device apart).
    const daily = legacy.get().daily;
    if (daily && (daily.day > this.streak.day || (daily.day === this.streak.day && daily.streak !== this.streak.days))) {
      this.streak = { day: daily.day, days: daily.streak };
      this.save(DIOGENES, this.streak);
      changed = true;
    }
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
    this.view = { ...this.view, done: { ...this.done }, diogenes: streakNow(this.streak, dayNumber()), diogenesDay: this.streak.day };
    this.listeners.forEach((l) => l());
  }
}

export const achievements = new Achievements();
