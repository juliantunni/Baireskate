import { account } from "../account";
import { achievements } from "./achievements";
import { diogenesToday } from "./diogenes";
import { QUESTS, QUEST_BY_ID } from "./quests";
import { quests } from "./tracker";
import type { NpcId, QuestDef, Tip } from "./types";

/**
 * The park's regulars. Stand next to one and talk (tap the bubble over their
 * head, E, or a gamepad's B): they welcome you, offer their quest, tell you
 * what's left of it, and congratulate you when it's done. None of them stops
 * you from riding: they're only there if you come over.
 * - Christian, by the entrance: the skating lessons, and the boards (shop and editor).
 * - The rat, at the back on the left: graffiti.
 * - The fly: the menu round your skater (chat, voice, competitions, graffiti).
 * - The pigeon: the cameras.
 * - Diógenes, the only human in the park: somewhere new every day, no "!", a quote a day (diogenes.ts).
 */

export interface NpcDef {
  id: NpcId;
  name: string;
  /** Where they stand (park x, y) and which way they face at rest (Diógenes moves every day). */
  x: number;
  y: number;
  heading: number;
  /** How tall, to the top of the head (for the bubble over it). */
  height: number;
}

export const NPCS: readonly NpcDef[] = [
  { id: "christian", name: "Christian", x: 1177, y: 227, heading: 0.35, height: 14 },
  { id: "rata", name: "Rata", x: 248, y: 40, heading: 1.2, height: 13 },
  { id: "mosca", name: "Mosca", x: 874, y: 457, heading: -1.6, height: 12 },
  { id: "paloma", name: "Paloma", x: 583, y: 367, heading: 2.4, height: 9 }, // on the drinking fountain's rim
];
/** The regulars who never move (Diógenes keeps clear of them). */
const FIXED = NPCS.map((n) => ({ x: n.x, y: n.y }));
const DIOGENES: NpcDef = { id: "diogenes", name: "Diógenes", x: 0, y: 0, heading: 0, height: 13 };
let diogenesDay = -1;
/** Diógenes to today's spot (a new one at midnight in Buenos Aires). */
function placeDiogenes(now = Date.now()): ReturnType<typeof diogenesToday> {
  const today = diogenesToday(FIXED, now);
  if (today.day !== diogenesDay) {
    diogenesDay = today.day;
    Object.assign(DIOGENES, { x: today.x, y: today.y, heading: today.heading });
  }
  return today;
}
placeDiogenes();
(NPCS as NpcDef[]).push(DIOGENES);
/** What Diógenes mutters when you come close (instead of "PRESIONA PARA HABLAR"). */
export const DIOGENES_BUBBLE = "chhst, eh.. chchh";
export const NPC_BY_ID = new Map(NPCS.map((n) => [n.id, n]));
export const npcName = (id: NpcId) => NPC_BY_ID.get(id)?.name ?? id;

/** Close enough to talk. */
const TALK_RANGE = 26;
const MET_KEY = "sesh-npc-met";

export interface DialogOption {
  id: "accept" | "how" | "later" | "close" | "learn" | "shop";
  label: string;
}

/** One thing they say; with how to do something, the HUD draws it. */
export interface DialogLine {
  text: string;
  tip?: Tip;
  /** Who said it first (a quote): shown under it. */
  by?: string;
}

const say = (text: string): DialogLine => ({ text });
/** What they say to explain each objective (the ones with a tip). */
const tips = (def: QuestDef, only?: (id: string) => boolean): DialogLine[] =>
  def.objectives.filter((o) => o.tip && (!only || only(o.id))).map((o) => ({ text: `${o.label}: ${o.tip!.text}`, tip: o.tip }));

export interface NpcView {
  /** Who you're standing next to. */
  near: NpcId | null;
  dialog: { npc: NpcId; lines: readonly DialogLine[]; index: number; options: readonly DialogOption[]; offer: string | null } | null;
  /** Who has a quest for you (the "!" over their head). */
  hasQuest: readonly NpcId[];
  /** Christian's boards are open (shop and editor). */
  shop: boolean;
}

const GREETING: Record<NpcId, readonly string[]> = {
  christian: [
    "¡Eh, bienvenido a Villa Luro! Yo soy Christian. Hace como veinte años que ando por acá.",
    "Si querés aprender a moverte en serio, te enseño. Y si querés una tabla nueva o pintar la tuya, también tengo.",
  ],
  rata: ["Shhh… no hagas ruido. Soy la Rata. De noche este park es mi lienzo."],
  mosca: ["Bzzz. Qué tal, soy la Mosca. Yo de este park sé todo, me meto en todos lados."],
  paloma: ["Gru gru. Soy la Paloma. Desde los techos se ve todo."],
  diogenes: ["Chhst… eh. Diógenes. El último humano de este park; los demás son la plaga skater. Yo duermo donde me agarra la noche."],
};

const ALL_DONE: Record<NpcId, string> = {
  christian: "Ya te enseñé todo lo que sé. Ahora el park te enseña el resto.",
  rata: "Seguí pintando, que el gris aburre. Las latas se recargan en el modo graffiti.",
  mosca: "Acordate: presionás sobre tu personaje y tenés todo a mano. Filmá tus mejores combos con el play y compartilos, que el park se entere. Y si nadie te gana en las competencias, subís de nivel.",
  diogenes: "Mañana estoy en otro lado. O no.",
  paloma: "Gru. Probá las dos cámaras patinando: cada una sirve para algo. Y si se te tuerce, doble tap al lado de tu personaje o del stick de movimiento (fuera de la zona de trucos) y vuelve detrás tuyo.",
};

class Npcs {
  private view: NpcView = { near: null, dialog: null, hasQuest: [], shop: false };
  private listeners = new Set<() => void>();
  /** The completed quests they've congratulated you for. */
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

  /** Talking, or looking at Christian's boards: the game doesn't take the sticks. */
  get talking(): boolean {
    return this.view.dialog !== null || this.view.shop;
  }

  /** Where the player is now (every frame): next to whom? Walking off ends the talk. */
  update(x: number, y: number): void {
    placeDiogenes();
    let near: NpcId | null = null;
    let best = TALK_RANGE;
    for (const n of NPCS) {
      const d = Math.hypot(x - n.x, y - n.y);
      if (d < best) {
        best = d;
        near = n.id;
      }
    }
    const active = quests.get().active;
    const hasQuest = NPCS.filter((n) => quests.next(n.id) !== null && active?.def.giver !== n.id).map((n) => n.id);
    if (near !== this.view.near || hasQuest.join() !== this.view.hasQuest.join()) this.set({ near, hasQuest });
    if (this.view.dialog && this.view.dialog.npc !== near) this.set({ dialog: null });
  }

  /** E / B / the bubble: start talking to whoever's near (or `who`), or go on to the next line. */
  interact(who?: NpcId): void {
    if (this.view.dialog) {
      this.advance();
      return;
    }
    const id = who ?? this.view.near;
    if (id && id === this.view.near) this.open(id);
  }

  private open(id: NpcId): void {
    const lines: DialogLine[] = [];
    if (!this.met(id)) {
      lines.push(...GREETING[id].map(say));
      this.markMet(id);
    }
    if (id === "diogenes") {
      // Today's line, and nothing else to offer.
      const { quote } = placeDiogenes();
      achievements.talkedToDiogenes();
      lines.push({ text: `“${quote.text}”`, by: `${quote.author}, ${quote.year}` });
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Mmm…" }], offer: null } });
      return;
    }
    if (id === "christian") {
      // First: what you're after.
      lines.push(say(lines.length ? "¿Qué te traigo?" : "¿Qué andás necesitando?"));
      this.set({
        dialog: {
          npc: id,
          lines,
          index: 0,
          options: [
            { id: "learn", label: "Quiero aprender" },
            { id: "shop", label: "Ver tablas" },
            { id: "close", label: "Nada, gracias" },
          ],
          offer: null,
        },
      });
      return;
    }
    // The Rata teaches graffiti, and guests don't paint.
    if (id === "rata" && !account.earns()) {
      lines.push(say("¿Querés dejar tu marca en el park? Primero entrá con Google, si no tus graffitis no quedan."), say("Volvé cuando tengas cuenta y te enseño a pintar."));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    this.quest(id, lines);
  }

  /** Their quest: congratulations, how it's going, or a new one. */
  private quest(id: NpcId, lines: DialogLine[]): void {
    for (const done of quests.get().done) {
      if (this.praised.has(done)) continue;
      const def = QUEST_BY_ID.get(done);
      if (def?.giver !== id) continue;
      this.praised.add(done);
      lines.push(...def.done.map(say));
    }
    const active = quests.get().active;
    if (active && active.def.giver === id) {
      const left = (o: string) => (active.progress[o] ?? 0) < (active.def.objectives.find((x) => x.id === o)?.goal ?? 1);
      lines.push(say(`Seguís con "${active.def.name}". Te cuento lo que te falta.`));
      lines.push(...tips(active.def, left));
      lines.push(say("Lo que te falta lo ves arriba a la izquierda, con el dibujito de cómo se hace."));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    const next = quests.next(id);
    if (next) {
      lines.push(say(`${next.offer[0] ?? ""}`), ...next.offer.slice(1).map(say));
      if (id === "mosca" && quests.status("r1-graffiti") !== "completed") lines.push(say("Ah, y andá a ver a la Rata, al fondo a la izquierda. Te enseña a pintar y te regala una lata."));
      lines.push(say(`Si lo hacés, te llevás ${next.rewardText}.`));
      if (active) lines.push(say(`(Dejás en pausa "${active.def.name}": lo retomás cuando quieras.)`));
      this.offer(id, lines, next.id, true);
      return;
    }
    if (id === "mosca" && quests.status("r1-graffiti") !== "completed") lines.push(say("¿Fuiste a ver a la Rata? Al fondo a la izquierda. Te enseña a pintar."));
    else lines.push(say(ALL_DONE[id]));
    this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Nos vemos" }], offer: null } });
  }

  /** Ends on the choice: take it, hear how it's done first, or later. */
  private offer(id: NpcId, lines: DialogLine[], quest: string, withHow: boolean): void {
    const options: DialogOption[] = [{ id: "accept", label: "¡De una!" }];
    if (withHow) options.push({ id: "how", label: "¿Cómo se hace?" });
    options.push({ id: "later", label: "Después" });
    this.set({ dialog: { npc: id, lines, index: 0, options, offer: quest } });
  }

  private advance(): void {
    const d = this.view.dialog;
    if (!d) return;
    if (d.index < d.lines.length - 1) this.set({ dialog: { ...d, index: d.index + 1 } });
    // On the last line, E / B picks the first option.
    else this.choose(d.options[0]?.id ?? "close");
  }

  choose(option: DialogOption["id"]): void {
    const d = this.view.dialog;
    if (!d) return;
    if (option === "learn") {
      this.quest(d.npc, []);
      return;
    }
    if (option === "shop") {
      this.set({ dialog: null, shop: true });
      return;
    }
    if (option === "how" && d.offer) {
      const def = QUEST_BY_ID.get(d.offer);
      if (def) {
        this.offer(d.npc, [say("Mirá, es así:"), ...tips(def)], def.id, false);
        return;
      }
    }
    if (option === "accept" && d.offer) quests.accept(d.offer);
    this.set({ dialog: null });
  }

  close(): void {
    if (this.view.dialog || this.view.shop) this.set({ dialog: null, shop: false });
  }

  closeShop(): void {
    if (this.view.shop) this.set({ shop: false });
  }

  private met(id: NpcId): boolean {
    try {
      const all = JSON.parse(localStorage.getItem(MET_KEY) ?? "[]") as string[];
      // (Christian's from before there were others)
      return all.includes(id) || (id === "christian" && localStorage.getItem("sesh-profe-met") === "1");
    } catch {
      return true;
    }
  }
  private markMet(id: NpcId): void {
    try {
      const all = JSON.parse(localStorage.getItem(MET_KEY) ?? "[]") as string[];
      localStorage.setItem(MET_KEY, JSON.stringify([...new Set([...all, id])]));
    } catch {
      // Fine: they'll introduce themselves again.
    }
  }

  /** Quests finished before this visit were already celebrated. */
  start(): void {
    for (const id of quests.get().done) this.praised.add(id);
  }
}

export const npc = new Npcs();
