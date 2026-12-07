import { QUESTS, QUEST_BY_ID } from "./quests";
import { ORIGIN } from "../skate/maps/villa-luro";
import { quests } from "./tracker";
import type { QuestDef, Tip } from "./types";

/**
 * Christian: the instructor by the park's entrance. Stand next to him and talk
 * (E, the A button, or the "Hablar" button on a phone): he welcomes you, offers
 * the next quest, tells you what's left of the one you're on, and congratulates
 * you when it's done. He never stops you from riding: he's only there if you
 * come over.
 */

/** Where he stands (park x, y) and which way he faces at rest. */
export const NPC_SPOT = { x: 1200 + ORIGIN, y: 252 + ORIGIN, heading: 0.35 };
export const NPC_NAME = "Christian";
/** Close enough to talk. */
const TALK_RANGE = 26;
const MET_KEY = "sesh-profe-met";

export interface DialogOption {
  id: "accept" | "how" | "later" | "close";
  label: string;
}

/** One thing he says; with how to do something, the HUD draws it. */
export interface DialogLine {
  text: string;
  tip?: Tip;
}

const say = (text: string): DialogLine => ({ text });
/** What he says to explain each objective (the ones with a tip). */
const tips = (def: QuestDef, only?: (id: string) => boolean): DialogLine[] =>
  def.objectives.filter((o) => o.tip && (!only || only(o.id))).map((o) => ({ text: `${o.label}: ${o.tip!.text}`, tip: o.tip }));

export interface NpcView {
  near: boolean;
  dialog: { lines: readonly DialogLine[]; index: number; options: readonly DialogOption[]; offer: string | null } | null;
  /** He has a quest for you (the "!" over his head). */
  hasQuest: boolean;
}

class Npc {
  private view: NpcView = { near: false, dialog: null, hasQuest: false };
  private listeners = new Set<() => void>();
  /** The last completed quest he congratulated you for. */
  private praised = new Set<string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): NpcView => this.view;
  private set(patch: Partial<NpcView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  get talking(): boolean {
    return this.view.dialog !== null;
  }

  /** Where the player is now (every frame): near enough to talk? Walking off ends the talk. */
  update(x: number, y: number): void {
    const near = Math.hypot(x - NPC_SPOT.x, y - NPC_SPOT.y) < TALK_RANGE;
    const hasQuest = quests.next() !== null && quests.get().active === null;
    if (near !== this.view.near || hasQuest !== this.view.hasQuest) this.set({ near, hasQuest });
    if (!near && this.view.dialog) this.set({ dialog: null });
  }

  /** E / A / the button: start talking, or go on to the next line. */
  interact(): void {
    if (this.view.dialog) {
      this.advance();
      return;
    }
    if (this.view.near) this.open();
  }

  private open(): void {
    const met = this.met();
    const active = quests.get().active;
    const lines: DialogLine[] = [];
    if (!met) {
      lines.push(say("¡Eh, bienvenido a Villa Luro! Yo soy Christian. Hace como veinte años que ando por acá."));
      lines.push(say("Si querés aprender a moverte en serio, te doy unas misiones y te explico cómo se hace cada cosa. Si no, andá y patiná tranqui, que el park es de todos."));
      this.markMet();
    }
    // Congratulate the quests done since last time.
    for (const id of quests.get().done) {
      if (this.praised.has(id)) continue;
      this.praised.add(id);
      if (met) lines.push(...(QUESTS.find((q) => q.id === id)?.done ?? []).map(say));
    }
    if (active) {
      const left = (id: string) => (active.progress[id] ?? 0) < (active.def.objectives.find((o) => o.id === id)?.goal ?? 1);
      lines.push(say(`Seguís con "${active.def.name}". Te cuento cómo se hace lo que te falta.`));
      lines.push(...tips(active.def, left));
      lines.push(say("Dale que sale. Lo que te falta lo ves arriba a la izquierda, con el dibujito de cómo se hace."));
      this.set({ dialog: { lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    const next = quests.next();
    if (next) {
      lines.push(say(`Misión: ${next.name}. ${next.offer[0] ?? ""}`), ...next.offer.slice(1).map(say), say(`Si la completás, te llevás ${next.rewardText}.`));
      this.offer(lines, next.id, true);
      return;
    }
    lines.push(say(quests.get().done.length >= QUESTS.length ? "Ya te enseñé todo lo que sé. Ahora el park te enseña el resto." : "Por ahora no tengo nada para vos. Patiná un rato."));
    this.set({ dialog: { lines, index: 0, options: [{ id: "close", label: "Nos vemos" }], offer: null } });
  }

  /** Ends on the choice: take it, hear how it's done first, or later. */
  private offer(lines: DialogLine[], quest: string, withHow: boolean): void {
    const options: DialogOption[] = [{ id: "accept", label: "¡De una!" }];
    if (withHow) options.push({ id: "how", label: "¿Cómo se hace?" });
    options.push({ id: "later", label: "Después" });
    this.set({ dialog: { lines, index: 0, options, offer: quest } });
  }

  private advance(): void {
    const d = this.view.dialog;
    if (!d) return;
    if (d.index < d.lines.length - 1) this.set({ dialog: { ...d, index: d.index + 1 } });
    // On the last line, E / A picks the first option.
    else this.choose(d.options[0]?.id ?? "close");
  }

  choose(option: DialogOption["id"]): void {
    const d = this.view.dialog;
    if (option === "how" && d?.offer) {
      const def = QUEST_BY_ID.get(d.offer);
      if (def) {
        this.offer([say("Mirá, es así:"), ...tips(def)], def.id, false);
        return;
      }
    }
    if (option === "accept" && d?.offer) quests.accept(d.offer);
    this.set({ dialog: null });
  }

  close(): void {
    if (this.view.dialog) this.set({ dialog: null });
  }

  private met(): boolean {
    try {
      return localStorage.getItem(MET_KEY) === "1";
    } catch {
      return true;
    }
  }
  private markMet(): void {
    try {
      localStorage.setItem(MET_KEY, "1");
    } catch {
      // Fine: he'll introduce himself again.
    }
  }

  /** Quests finished before this visit were already celebrated. */
  start(): void {
    for (const id of quests.get().done) this.praised.add(id);
  }
}

export const npc = new Npc();
