import { legacy } from "../legacy/client";
import { hud } from "../skate/hud-store";
import { QUESTS, QUEST_BY_ID } from "./quests";
import { dailyQuest, dailyQuests } from "./daily";
import { DAILY_POOL, dayNumber, parseDailyQuest } from "./daily-picks";
import { QUEST_REWARDS } from "./rewards";
import { track } from "../metrics";
import { achievements } from "./achievements";
import { learned } from "../progress/learned";
import { sfx } from "../skate/audio/sfx";
import { cameraMode } from "../skate/camera-mode";
import { radialMenu } from "../skate/screen-anchor";
import { QUEST_ACTION } from "./action-event";
import type { NpcId, QuestAction, QuestDef, QuestHighlight, QuestInput, QuestMarker, QuestSample, QuestStatus } from "./types";

/**
 * Quest progress: which quest you're on, how far along each objective is, which
 * are done. Saved on this device as you go (so it survives a reload); what's
 * done is also saved on the server, which pays each reward once. The engine
 * feeds it every step, event and banked combo; it only listens while a quest is
 * active, so free riding is untouched.
 */

const STORAGE = "sesh-quests";

/** A quest by id: one of the park's, or a challenge of the day. */
export const questDef = (id: string): QuestDef | undefined => QUEST_BY_ID.get(id) ?? dailyQuest(id) ?? undefined;

interface Saved {
  /** The one being followed now (only it moves forward); one of `ongoing`. */
  active: string | null;
  /** Taken and not done yet, in the order they were taken (the HUD's arrows go through them). */
  ongoing?: string[];
  progress: Record<string, Record<string, number>>;
  /** Done here (the server may not have heard yet, if it was offline). */
  done: string[];
  /** Done, but paid when you talk to who gave it again (payOnTalk). */
  held?: string[];
  /** The last day (dayNumber) its challenges came up on their own. */
  dailyDay?: number;
}

export interface QuestView {
  active: { def: QuestDef; progress: Record<string, number> } | null;
  /** Every quest taken and not done yet (the active one among them), for the HUD's arrows. */
  ongoing: readonly { id: string; name: string }[];
  done: readonly string[];
  /** Just finished: for the HUD's notice (`id` changes each time). */
  /** The day's challenges just came up, or one was just done (`key` changes each time). */
  daily: { key: number } | null;
  finished: { id: number; quest: string; reward: string; giver: NpcId; talk: boolean } | null;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Saved | null;
    if (s && typeof s === "object") {
      const active = s.active ?? null;
      const ongoing = Array.isArray(s.ongoing) ? s.ongoing.map(String) : active ? [active] : [];
      return { active, ongoing, progress: s.progress ?? {}, done: Array.isArray(s.done) ? s.done : [], held: Array.isArray(s.held) ? s.held : [], dailyDay: Number(s.dailyDay) || 0 };
    }
  } catch {
    // Nothing saved.
  }
  return { active: null, ongoing: [], progress: {}, done: [] };
}

class QuestTracker {
  private saved: Saved = { active: null, ongoing: [], progress: {}, done: [] };
  private mem: Record<string, Record<string, unknown>> = {};
  private listeners = new Set<() => void>();
  private view: QuestView = { active: null, ongoing: [], done: [], daily: null, finished: null };
  private started = false;
  private lastBank = 0;
  private finishedId = 0;
  private claiming = new Set<string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): QuestView => this.view;

  /** Drops what can't be followed any more: done, unknown, or a challenge from another day. */
  private prune(): void {
    const today = dayNumber();
    const keep = (id: string) => {
      const daily = parseDailyQuest(id);
      if (daily && daily.day !== today) return false;
      return !this.saved.done.includes(id) && questDef(id) !== undefined;
    };
    const ongoing = (this.saved.ongoing ?? []).filter(keep);
    if (this.saved.active && !ongoing.includes(this.saved.active)) {
      if (keep(this.saved.active)) ongoing.push(this.saved.active);
      else this.saved.active = null;
    }
    this.saved.ongoing = ongoing;
    this.saved.active ??= ongoing[0] ?? null;
    // (old days' challenges: their progress goes too)
    for (const id of Object.keys(this.saved.progress)) {
      const daily = parseDailyQuest(id);
      if (daily && daily.day !== today) delete this.saved.progress[id];
    }
  }

  private emit(): void {
    this.prune();
    const def = this.saved.active ? questDef(this.saved.active) : undefined;
    this.view = {
      active: def ? { def, progress: { ...(this.saved.progress[def.id] ?? {}) } } : null,
      ongoing: (this.saved.ongoing ?? []).map((id) => ({ id, name: questDef(id)?.name ?? id })),
      done: [...this.saved.done],
      daily: this.view.daily,
      finished: this.view.finished,
    };
    this.listeners.forEach((l) => l());
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(this.saved));
    } catch {
      // Private mode or full: progress lasts the session.
    }
  }

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.saved = load();
    achievements.start();
    learned.start();
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    // What the server says is done counts too (another device, or a cleared browser).
    legacy.subscribe(() => this.mergeServer());
    this.mergeServer();
    // What's done on screen: the camera changed, the menu round the skater opened, into graffiti mode.
    cameraMode.subscribe(() => this.action("camera"));
    // (and what others tell: a chat line, the shop, a board saved, a competition: action-event.ts)
    window.addEventListener(QUEST_ACTION, (event) => this.action((event as CustomEvent<QuestAction>).detail));
    radialMenu.subscribe(() => {
      if (radialMenu.get()) this.action("menu");
    });
    let phase = hud.getSnapshot().phase;
    hud.subscribe(() => {
      const next = hud.getSnapshot().phase;
      if (next === "graffiti" && phase !== "graffiti") this.action("graffiti");
      phase = next;
    });
    this.emit();
  }

  /** Something done on screen (see QuestAction). */
  action(action: QuestAction): void {
    achievements.feed({ kind: "action", action });
    if (this.saved.active) this.feed({ kind: "action", action });
  }

  /** What to make pulse on the HUD: the step to do now of the quest you're on. */
  highlight(): QuestHighlight | null {
    const a = this.view.active;
    if (!a) return null;
    return a.def.objectives.find((o) => (a.progress[o.id] ?? 0) < o.goal)?.highlight ?? null;
  }

  private mergeServer(): void {
    const server = legacy.get().quests;
    let changed = false;
    for (const id of Object.keys(server)) {
      if (!this.saved.done.includes(id)) {
        this.saved.done.push(id);
        changed = true;
      }
      if (this.saved.active === id || this.saved.ongoing?.includes(id)) {
        if (this.saved.active === id) this.saved.active = null;
        this.saved.ongoing = (this.saved.ongoing ?? []).filter((o) => o !== id);
        changed = true;
      }
    }
    // Done here but the server hasn't paid yet (it was offline): ask again (once the profile is in).
    if (legacy.get().coins !== null) {
      for (const id of this.saved.done) {
        if (server[id] || this.claiming.has(id) || this.isHeld(id)) continue;
        this.claiming.add(id);
        void legacy.claimQuest(id).finally(() => this.claiming.delete(id));
      }
    }
    if (changed) {
      this.persist();
      this.emit();
    }
    this.checkAll();
  }

  /** Every quest done: "Misión cumplida" (the achievement). */
  private checkAll(): void {
    if (QUESTS.every((q) => this.saved.done.includes(q.id))) achievements.unlock("misiones");
  }

  /** Done but not handed over yet (payOnTalk: you have to go back and talk to them). */
  isHeld(id: string): boolean {
    return this.saved.held?.includes(id) ?? false;
  }

  /** Talked to them after it: the reward, now (the server pays it once). */
  release(id: string): void {
    if (!this.isHeld(id)) return;
    this.saved.held = (this.saved.held ?? []).filter((h) => h !== id);
    this.persist();
    this.claiming.add(id);
    void legacy.claimQuest(id).finally(() => this.claiming.delete(id));
  }

  status(id: string): QuestStatus {
    if (this.saved.done.includes(id)) return "completed";
    if (this.saved.active === id || this.saved.ongoing?.includes(id)) return "active";
    const daily = parseDailyQuest(id);
    if (daily) return daily.day === dayNumber() && dailyQuest(id) ? "available" : "locked";
    const reward = QUEST_REWARDS[id];
    return reward && reward.requires.every((r) => this.saved.done.includes(r)) ? "available" : "locked";
  }

  /** The next quest this one has for you (in order), if any. */
  next(giver: NpcId): QuestDef | null {
    return QUESTS.find((q) => q.giver === giver && this.status(q.id) === "available") ?? null;
  }

  /** Taken: it joins the ones in progress and becomes the one followed (the others wait, paused). */
  accept(id: string): void {
    if (this.status(id) !== "available") return;
    this.saved.ongoing = [...(this.saved.ongoing ?? []).filter((o) => o !== id), id];
    this.saved.active = id;
    this.saved.progress[id] ??= {};
    this.mem = {};
    this.persist();
    this.emit();
  }

  /** Today's challenges not taken or done yet (Diógenes offers them). */
  dailyOffer(): QuestDef[] {
    return dailyQuests().filter((q) => this.status(q.id) === "available");
  }

  /**
   * The day's challenges, taken on their own with the first combo (nobody has to find Diógenes for them):
   * once a day, after the mission you're on if there's one. Someone on their very first mission gets them later.
   */
  private takeDaily(): void {
    const today = dayNumber();
    if (this.saved.dailyDay === today || (this.saved.active && !this.saved.done.length)) return;
    this.saved.dailyDay = today;
    const offer = this.dailyOffer().map((q) => q.id);
    if (offer.length) {
      this.saved.ongoing = [...(this.saved.ongoing ?? []), ...offer];
      this.saved.active ??= offer[0]!;
      for (const id of offer) this.saved.progress[id] ??= {};
      this.view = { ...this.view, daily: { key: (this.view.daily?.key ?? 0) + 1 } };
    }
    this.persist();
    this.emit();
  }

  /** Today's challenges, taken or not, with how each stands. */
  dailyStatus(): { def: QuestDef; status: QuestStatus }[] {
    return dailyQuests().map((def) => ({ def, status: this.status(def.id) }));
  }

  /** The HUD's arrows: follow the next (or previous) of the quests in progress; only that one moves forward. */
  select(step: 1 | -1): void {
    const list = this.saved.ongoing ?? [];
    if (list.length < 2) return;
    const i = Math.max(0, list.indexOf(this.saved.active ?? ""));
    this.saved.active = list[(i + step + list.length) % list.length]!;
    this.mem = {};
    this.persist();
    this.emit();
  }

  /** Where the step to do now is done, if it's somewhere in particular (the HUD's arrow points there). */
  target(): QuestMarker | null {
    const a = this.view.active;
    if (!a) return null;
    return a.def.objectives.find((o) => (a.progress[o.id] ?? 0) < o.goal)?.where ?? null;
  }

  /** The markers of what's left to do (checkpoints, landing zones). */
  markers(): QuestMarker[] {
    const a = this.view.active;
    if (!a) return [];
    return a.def.objectives.filter((o) => (a.progress[o.id] ?? 0) < o.goal).flatMap((o) => o.markers ?? []);
  }

  // --- Fed by the engine ---------------------------------------------------------

  step(s: QuestSample, dt: number): void {
    // Combos are banked by the score keeper: pick them up here, in step with everything else.
    const banked = hud.getSnapshot().banked;
    if (banked && banked.id !== this.lastBank) {
      this.lastBank = banked.id;
      const bank: QuestInput = { kind: "bank", combo: { names: banked.names, base: banked.base, multiplier: banked.multiplier, points: banked.points }, s };
      achievements.feed(bank);
      if (this.saved.active) this.feed(bank);
      this.takeDaily();
    }
    const step: QuestInput = { kind: "step", s, dt };
    achievements.feed(step);
    if (this.saved.active) this.feed(step);
  }

  event(input: Extract<QuestInput, { kind: "event" }>): void {
    achievements.feed(input);
    learned.feed(input);
    if (this.saved.active) this.feed(input);
  }

  /** A fresh run (the start screen): banked combos from before don't count. */
  resetRun(): void {
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    this.mem = {};
    achievements.resetRun();
  }

  private feed(input: QuestInput): void {
    const id = this.saved.active;
    const def = id ? questDef(id) : undefined;
    if (!id || !def) return;
    const progress = (this.saved.progress[id] ??= {});
    let changed = false;
    let crossed = false;
    for (const o of def.objectives) {
      const before = progress[o.id] ?? 0;
      if (before >= o.goal) continue;
      const mem = (this.mem[`${id}/${o.id}`] ??= {});
      const after = Math.min(o.goal, Math.max(o.resets ? 0 : before, o.update(input, before, mem)));
      // (time-based ones tick every step: save them as they cross a tenth of a second)
      if (after !== before) {
        progress[o.id] = after;
        if (after >= o.goal) crossed = true;
        if (after >= o.goal) objectiveDone(id, o.id, o.label);
        if (after >= o.goal || Math.floor(after * 10) !== Math.floor(before * 10)) changed = true;
      }
    }
    const allDone = def.objectives.every((o) => (progress[o.id] ?? 0) >= o.goal);
    // A task crossed off: its "yesh"; the last one, "Misión cumplida" instead.
    if (crossed) sfx.playSample(allDone ? "questDone" : "questCheck");
    if (allDone) {
      this.complete(def);
      return;
    }
    if (changed) {
      this.persist();
      this.emit();
    }
  }

  private complete(def: QuestDef): void {
    this.saved.ongoing = (this.saved.ongoing ?? []).filter((o) => o !== def.id);
    // (the next one in progress, if any, is followed now)
    this.saved.active = this.saved.ongoing[0] ?? null;
    this.mem = {};
    if (!this.saved.done.includes(def.id)) this.saved.done.push(def.id);
    this.persist();
    this.finishedId += 1;
    this.view = { ...this.view, finished: { id: this.finishedId, quest: def.name, reward: def.rewardText, giver: def.giver, talk: !def.daily } };
    this.emit();
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<QuestDoneEvent>(QUEST_DONE, { detail: { quest: def.id, name: def.name } }));
    // (the day's challenges apart: they'd swamp the park's quests in the numbers)
    const daily = parseDailyQuest(def.id);
    if (daily) {
      this.view = { ...this.view, daily: { key: (this.view.daily?.key ?? 0) + 1 } };
      this.emit();
    }
    if (daily) track("reto", { id: daily.challenge, tier: DAILY_POOL.find((d) => d.id === daily.challenge)?.tier ?? 0 });
    else track("quest", { id: def.id });
    this.checkAll();
    // Handed over when you talk to them again: kept till then.
    if (def.payOnTalk) {
      this.saved.held = [...new Set([...(this.saved.held ?? []), def.id])];
      this.persist();
      return;
    }
    // The server pays (once).
    this.claiming.add(def.id);
    void legacy.claimQuest(def.id).finally(() => this.claiming.delete(def.id));
  }
}

export const quests = new QuestTracker();

/**
 * Hooks for the HUD and the sound (window events, fired once, the moment it happens):
 * - "sesh:objective-done": one of a quest's tasks done (the line is struck out, the "ting").
 * - "sesh:quest-done": the whole quest done ("Misión cumplida"); comes right after its last task's.
 */
export const OBJECTIVE_DONE = "sesh:objective-done";
export const QUEST_DONE = "sesh:quest-done";
export interface ObjectiveDoneEvent {
  quest: string;
  objective: string;
  label: string;
}
export interface QuestDoneEvent {
  quest: string;
  name: string;
}
function objectiveDone(quest: string, objective: string, label: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ObjectiveDoneEvent>(OBJECTIVE_DONE, { detail: { quest, objective, label } }));
}
