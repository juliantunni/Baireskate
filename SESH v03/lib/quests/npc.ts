import { QUESTS } from "./quests";
import { quests } from "./tracker";

/**
 * El Profe: the instructor by the park's entrance. Stand next to him and talk
 * (E, the A button, or the "Hablar" button on a phone): he welcomes you, offers
 * the next quest, tells you what's left of the one you're on, and congratulates
 * you when it's done. He never stops you from riding: he's only there if you
 * come over.
 */

/** Where he stands (park x, y) and which way he faces at rest. */
export const NPC_SPOT = { x: 1200, y: 252, heading: 0.35 };
export const NPC_NAME = "El Profe";
/** Close enough to talk. */
const TALK_RANGE = 26;
const MET_KEY = "sesh-profe-met";

export interface DialogOption {
  id: "accept" | "later" | "close";
  label: string;
}

export interface NpcView {
  near: boolean;
  dialog: { lines: readonly string[]; index: number; options: readonly DialogOption[]; offer: string | null } | null;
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
    const lines: string[] = [];
    if (!met) {
      lines.push("¡Eh, bienvenido a Villa Luro! Yo soy el Profe. Hace como veinte años que ando por acá.");
      lines.push("Si querés aprender a moverte en serio, te doy unas misiones. Si no, andá y patiná tranqui, que el park es de todos.");
      this.markMet();
    }
    // Congratulate the quests done since last time.
    for (const id of quests.get().done) {
      if (this.praised.has(id)) continue;
      this.praised.add(id);
      if (met) lines.push(...(QUESTS.find((q) => q.id === id)?.done ?? []));
    }
    if (active) {
      const left = active.def.objectives.filter((o) => (active.progress[o.id] ?? 0) < o.goal);
      lines.push(`Seguís con "${active.def.name}". Te falta: ${left.map((o) => o.label.toLowerCase()).join("; ")}.`);
      lines.push("Dale que sale. Si te perdés, mirá arriba a la izquierda.");
      this.set({ dialog: { lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    const next = quests.next();
    if (next) {
      lines.push(`Misión: ${next.name}. ${next.offer[0] ?? ""}`, ...next.offer.slice(1), `Si la completás, te llevás ${next.rewardText}.`);
      this.set({
        dialog: {
          lines,
          index: 0,
          options: [
            { id: "accept", label: "¡De una!" },
            { id: "later", label: "Después" },
          ],
          offer: next.id,
        },
      });
      return;
    }
    lines.push(quests.get().done.length >= QUESTS.length ? "Ya te enseñé todo lo que sé. Ahora el park te enseña el resto." : "Por ahora no tengo nada para vos. Patiná un rato.");
    this.set({ dialog: { lines, index: 0, options: [{ id: "close", label: "Nos vemos" }], offer: null } });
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
