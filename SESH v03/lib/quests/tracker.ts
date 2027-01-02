import { LEVEL } from "../skate/level";
import { legacy } from "../legacy/client";
import { hud } from "../skate/hud-store";
import { QUESTS, QUEST_BY_ID } from "./quests";
import { seen } from "../seen";
import { dailyQuest, dailyQuests } from "./daily";
import { DAILY_POOL, dayNumber, parseDailyQuest } from "./daily-picks";
import { QUEST_REWARDS, questDone } from "./rewards";
import { TUTORIAL, tutorialOver } from "./tutorial";
import { track, tutorialStep } from "../metrics";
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
  /** The one being followed now (the HUD's line and arrow); one of `ongoing`. The day's challenges move forward followed or not. */
  active: string | null;
  /** Taken and not done yet, in the order they were taken. */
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
  /** Every quest taken and not done yet (the active one among them). */
  ongoing: readonly { id: string; name: string }[];
  done: readonly string[];
  /** Just finished: for the HUD's notice (`id` changes each time; `reward` empty: they hand it over when you talk). */
  finished: { id: number; quest: string; reward: string; giver: NpcId; talk: boolean; next?: string } | null;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as Saved | null;
    if (s && typeof s === "object") {
      const active = s.active ?? null;
      const ongoing = Array.isArray(s.ongoing) ? s.ongoing.map(String) : active ? [active] : [];
      // (a challenge of the day is followed by choice, for the visit: the screen starts clean)
      return { active: active && parseDailyQuest(active) ? null : active, ongoing, progress: s.progress ?? {}, done: Array.isArray(s.done) ? s.done : [], held: Array.isArray(s.held) ? s.held : [], dailyDay: Number(s.dailyDay) || 0 };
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
  private view: QuestView = { active: null, ongoing: [], done: [], finished: null };
  private started = false;
  private lastBank = 0;
  private finishedId = 0;
  private claiming = new Set<string>();
  /** Done this visit, and whoever gave it hasn't heard yet. */
  private untold = new Set<string>();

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
    this.saved.active ??= this.nextMission();
    // (old days' challenges: their progress goes too)
    for (const id of Object.keys(this.saved.progress)) {
      const daily = parseDailyQuest(id);
      if (daily && daily.day !== today) delete this.saved.progress[id];
    }
  }

  /** What's followed when nothing's been picked: a mission in progress, never one of the day's challenges. */
  private nextMission(): string | null {
    return this.saved.ongoing?.find((id) => !parseDailyQuest(id)) ?? null;
  }

  private emit(): void {
    this.prune();
    const def = this.saved.active ? questDef(this.saved.active) : undefined;
    this.view = {
      active: def ? { def, progress: { ...(this.saved.progress[def.id] ?? {}) } } : null,
      ongoing: (this.saved.ongoing ?? []).map((id) => ({ id, name: questDef(id)?.name ?? id })),
      done: [...this.saved.done],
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
    if (LEVEL) return;
    achievements.feed({ kind: "action", action });
    this.feedAll({ kind: "action", action });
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
    if (QUESTS.every((q) => this.isDone(q.id))) achievements.unlock("misiones");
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

  /** Done, by itself or by the old one that covers it (rewards.ts SAME_AS). */
  private isDone(id: string): boolean {
    return questDone(id, (q) => this.saved.done.includes(q));
  }

  /** The tutorial's behind you: the day's challenges are on, and Christian has something for you. */
  tutorialOver(): boolean {
    return tutorialOver((q) => this.isDone(q));
  }

  /** Whoever gave it still has to hear it's done (and hand over what they owe you). */
  toTell(id: string): boolean {
    return this.saved.done.includes(id) && (this.untold.has(id) || this.isHeld(id));
  }
  /** They heard. */
  told(id: string): void {
    this.untold.delete(id);
    this.release(id);
  }

  status(id: string): QuestStatus {
    if (this.isDone(id)) return "completed";
    if (this.saved.active === id || this.saved.ongoing?.includes(id)) return "active";
    const daily = parseDailyQuest(id);
    if (daily) return daily.day === dayNumber() && dailyQuest(id) ? "available" : "locked";
    const reward = QUEST_REWARDS[id];
    return reward && reward.requires.every((r) => this.isDone(r)) ? "available" : "locked";
  }

  /** The next quest this one has for you apart from the tutorial (in order), if any. */
  next(giver: NpcId): QuestDef | null {
    return QUESTS.find((q) => q.giver === giver && !TUTORIAL.includes(q.id) && this.status(q.id) === "available") ?? null;
  }

  /** Taken: it joins the ones in progress and becomes the one followed (the others wait, paused). */
  accept(id: string): void {
    if (this.status(id) !== "available") return;
    if (!parseDailyQuest(id)) tutorialStep("accept", { quest: id });
    this.saved.ongoing = [...(this.saved.ongoing ?? []).filter((o) => o !== id), id];
    this.saved.active = id;
    this.saved.progress[id] ??= {};
    this.dropMem();
    this.persist();
    this.emit();
  }

  /** What the tutorial's at: its first mission not done. */
  private nextLesson(): string | undefined {
    return TUTORIAL.find((q) => this.status(q) === "available");
  }

  /** The tutorial, taken on its own from the first time you ride, one after the other (Julián 31-dic): hardly anyone went looking for who gave them. */
  private takeNext(): void {
    // (signed in, what's done elsewhere comes with the profile: not before it)
    if (TUTORIAL.some((q) => this.status(q) === "active") || !seen.known()) return;
    const id = this.nextLesson();
    if (!id) return;
    const { active } = this.saved;
    this.accept(id);
    if (active) this.follow(active);
  }

  /** The day's challenges, taken on their own as you start riding (nobody has to find Diógenes for them), all at once, once the tutorial's over (Julián 31-dic). */
  private takeDaily(): void {
    const today = dayNumber();
    if (this.saved.dailyDay === today || !this.tutorialOver()) return;
    this.saved.dailyDay = today;
    const offer = dailyQuests().filter((q) => this.status(q.id) === "available").map((q) => q.id);
    this.saved.ongoing = [...(this.saved.ongoing ?? []), ...offer];
    for (const id of offer) this.saved.progress[id] ??= {};
    this.persist();
    this.emit();
  }

  /** How far along each step of a quest is. */
  progressOf(id: string): Record<string, number> {
    return this.saved.progress[id] ?? {};
  }

  /** Today's challenges, taken or not, with how each stands. */
  dailyStatus(): { def: QuestDef; status: QuestStatus }[] {
    return dailyQuests().map((def) => ({ def, status: this.status(def.id) }));
  }

  /** Follow this one of the quests in progress on the HUD (its line, its arrow), or none (null). */
  follow(id: string | null): void {
    if (id === this.saved.active || (id && !this.saved.ongoing?.includes(id))) return;
    this.saved.active = id ?? this.nextMission();
    this.dropMem();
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
    this.takeNext();
    this.takeDaily();
    // Combos are banked by the score keeper: pick them up here, in step with everything else.
    const banked = hud.getSnapshot().banked;
    if (banked && banked.id !== this.lastBank) {
      this.lastBank = banked.id;
      const bank: QuestInput = { kind: "bank", combo: { names: banked.names, base: banked.base, multiplier: banked.multiplier, points: banked.points }, s };
      achievements.feed(bank);
      this.feedAll(bank);
    }
    const step: QuestInput = { kind: "step", s, dt };
    achievements.feed(step);
    this.feedAll(step);
  }

  event(input: Extract<QuestInput, { kind: "event" }>): void {
    achievements.feed(input);
    learned.feed(input);
    this.feedAll(input);
  }

  /** A fresh run (the start screen): banked combos from before don't count. */
  resetRun(): void {
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    this.mem = {};
    achievements.resetRun();
  }

  /** Another mission's followed: what the last one was in the middle of (a trick thrown, a pop) starts over. */
  private dropMem(): void {
    for (const key of Object.keys(this.mem)) if (!parseDailyQuest(key.split("/")[0]!)) delete this.mem[key];
  }

  /** To the one followed and to every challenge of the day in progress. */
  private feedAll(input: QuestInput): void {
    const { active } = this.saved;
    if (active) this.feed(active, input);
    // (any left from before the tutorial was asked for wait for it too)
    if (this.tutorialOver()) for (const id of [...(this.saved.ongoing ?? [])]) if (id !== active && parseDailyQuest(id)) this.feed(id, input);
  }

  private feed(id: string, input: QuestInput): void {
    const def = questDef(id);
    if (!def) return;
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
    // (the next mission in progress, if any, is followed now)
    if (this.saved.active === def.id) this.saved.active = this.nextMission();
    if (!this.saved.done.includes(def.id)) this.saved.done.push(def.id);
    this.persist();
    this.finishedId += 1;
    // (in the tutorial: straight on to the next one; the rest, and its end, back to whoever's waiting to hear)
    const next = TUTORIAL.includes(def.id) ? this.nextLesson() : undefined;
    if (!def.daily && !TUTORIAL.includes(def.id)) this.untold.add(def.id);
    this.view = { ...this.view, finished: { id: this.finishedId, quest: def.name, reward: def.payOnTalk ? "" : def.rewardText, giver: def.giver, talk: !def.daily && !next && !(TUTORIAL.includes(def.id) && this.status("c4-combos") !== "available"), ...(next && !def.daily ? { next: questDef(next)?.name } : {}) } };
    this.emit();
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<QuestDoneEvent>(QUEST_DONE, { detail: { quest: def.id, name: def.name } }));
    // (the day's challenges apart: they'd swamp the park's quests in the numbers)
    const daily = parseDailyQuest(def.id);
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
  if (!parseDailyQuest(quest)) tutorialStep("objective", { quest, id: objective });
  window.dispatchEvent(new CustomEvent<ObjectiveDoneEvent>(OBJECTIVE_DONE, { detail: { quest, objective, label } }));
}
