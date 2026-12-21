import { account } from "../account";
import { achievements } from "./achievements";
import { diogenesToday } from "./diogenes";
import { QUESTS, QUEST_BY_ID } from "./quests";
import { quests } from "./tracker";
import { legacy } from "../legacy/client";
import { track } from "../metrics";
import { DAILY_COINS, STREAK_BONUS, STREAK_EVERY, dailyPay, dayNumber } from "./daily-picks";
import { nextStreak } from "./achievements-watch";
import { CREW_FOUND_SHARE, CREW_JOIN_SHARE } from "../crew/types";
import { TRICK_TOTAL } from "../progress/catalog";
import { TUTOR_NAME, tutorialAt, tutorialWaits, waitLines } from "./tutorial";
import type { NpcId, QuestDef, Tip } from "./types";

/**
 * The park's regulars. Stand next to one and talk (tap the bubble over their
 * head, E, or a gamepad's B): they welcome you, offer their quest, tell you
 * what's left of it, and congratulate you when it's done. None of them stops
 * you from riding: they're only there if you come over.
 * - Christian, by the entrance: tips if you want them (how to play, then his four lessons), random tips after.
 * - The rat, at the back on the left: graffiti.
 * - The fly: your menu (tap your skater) and using it: the chat, your board, a competition.
 * - The pigeon: the cameras.
 * The first four are the tutorial, in order (tutorial.ts): Christian, the fly, the pigeon, the rat.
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
/** What Diógenes mutters when you come close (instead of "PRESIONÁ PARA HABLAR"). */
export const DIOGENES_BUBBLE = "chhst, eh.. chchh";
export const NPC_BY_ID = new Map(NPCS.map((n) => [n.id, n]));
export const npcName = (id: NpcId) => NPC_BY_ID.get(id)?.name ?? id;

/** Close enough to talk. */
const TALK_RANGE = 26;
const MET_KEY = "sesh-npc-met";

export interface DialogOption {
  id: "accept" | "how" | "later" | "close" | "learn" | "shop" | "tips" | "nope" | "daily";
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

/** Christian's first words, until you take his tips. */
const CHRISTIAN_HELLO = "¡Qué hacés, che! Yo hace como 40 años que ando en skate, te puedo tirar unos tips para tu sesh si querés…";
/** His summary of how to play (the main menu's), before the first lesson. */
const HOW_TO_PLAY = [
  "Mirá, es así: con el dedo izquierdo te movés y con el derecho hacés los trucos. En la compu, WASD o las flechas para moverte y arrastrás con el mouse para los trucos.",
  "Para empujar, tocá la zona derecha. Encadenás trucos con grinds, slides y manuals y armás combos: eso te da monedas y te sube en el top semanal.",
  "Con las monedas te comprás ropa, tablas y aerosoles para dejar tu marca. Y si te querés medir, desafiás a los demás en competencias y subís de nivel.",
  "Divertite y respetá al resto, que el park es de todos y todas. Bueno, arranquemos por el principio.",
];
/** Once he's taught you everything: a tip, any of them. */
const CHRISTIAN_TIPS = [
  "Un truco repetido vale la mitad cada vez. Variá, que el multiplicador lo agradece.",
  "El manual es el pegamento de los combos: caé de un truco directo en manual y seguí.",
  "Si la cámara se te tuerce, doble tap al lado de tu personaje y vuelve atrás tuyo.",
  "En los grinds mirá la barrita de equilibrio y corregí para el otro lado con el stick izquierdo.",
  "Cuanto más alto llevás el dedo en el ollie, más alto saltás. Medilo.",
  "Llegá distinto a un coping y vas a ver stalls que ni conocías.",
  "¿Te salió algo zarpado? Tenés el play en tu menú: grabalo y compartilo.",
  "El túnel se puede dar vuelta entera. Con velocidad, eh.",
  "Si presionás sobre otro skater lo podés desafiar o chusmear qué tal anda.",
  "Los domingos a la tarde se llena. Andá temprano si querés el bowl para vos.",
  "El top del mes da placas. Los del podio quedan para siempre.",
];
/** The rat closes the tutorial: the crews, and what they ask for. */
const CREWS = [
  "Listo, ya te enseñamos todo. Te queda un secreto: las crews.",
  "Una crew es tu grupo en el park: tienen chat y voz propios y se filman entre ustedes.",
  `Para armar la tuya tenés que ser Profesional: ${Math.ceil(TRICK_TOTAL * CREW_FOUND_SHARE)} de los ${TRICK_TOTAL} trucos aprendidos. Con ${Math.ceil(TRICK_TOTAL * CREW_JOIN_SHARE)} ya sos Amateur y te pueden invitar.`,
  "Cuántos llevás lo ves en la pausa, en Progreso. Dale, a patinar.",
];
/** Kept with who you've met: the rat told you about the crews. */
const CREWS_TOLD = "rata:crews";
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
/** Took his tips already (a lesson of his under way or done). */
const christianStarted = () => QUESTS.some((q) => q.giver === "christian" && (quests.status(q.id) === "active" || quests.status(q.id) === "completed"));

export interface NpcView {
  /** Who you're standing next to. */
  near: NpcId | null;
  dialog: { npc: NpcId; lines: readonly DialogLine[]; index: number; options: readonly DialogOption[]; offer: string | null; crews?: boolean } | null;
  /** Who has a quest for you (the "!" over their head). */
  hasQuest: readonly NpcId[];
  /** Who to talk to now to go on with the tutorial (null: finished, or on one of their quests). */
  tutor: NpcId | null;
  /** Christian's boards are open (shop and editor). */
  shop: boolean;
}

const GREETING: Record<NpcId, readonly string[]> = {
  // (his first words are his offer: see christianHello)
  christian: [],
  rata: ["Shhh… no hagas ruido. Soy la Rata. De noche este park es mi lienzo."],
  mosca: ["Bzzz. Qué tal, soy la Mosca. Yo de este park sé todo, me meto en todos lados. Y en todos los menús."],
  paloma: ["Gru gru. Soy la Paloma. Desde los techos se ve todo."],
  diogenes: ["Chhst… eh. Diógenes. El último humano de este park; los demás son la plaga skater. Yo duermo donde me agarra la noche."],
};

const ALL_DONE: Record<NpcId, string> = {
  christian: "",
  rata: "Seguí pintando, que el gris aburre. Las latas se recargan en el modo graffiti.",
  mosca: "Acordate: presionás sobre tu personaje y tenés todo a mano, de la percha al chat. Y si presionás sobre otro, lo desafiás o lo chusmeás. Filmá tus mejores combos con el play y compartilos, que el park se entere.",
  diogenes: "Mañana estoy en otro lado. O no.",
  paloma: "Gru. Probá las dos cámaras patinando: cada una sirve para algo, y cuando te salga algo lindo, congelalo en el modo foto. Y si se te tuerce, doble tap al lado de tu personaje o del stick de movimiento (fuera de la zona de trucos) y vuelve detrás tuyo.",
};

class Npcs {
  private view: NpcView = { near: null, dialog: null, hasQuest: [], tutor: null, shop: false };
  /** Whose turn it was when each one last sent you on, to alternate what they say. */
  private sent = new Map<NpcId, number>();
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

  /** Who the tutorial is at (null: finished). */
  tutorialAt(): NpcId | null {
    const at = tutorialAt((q) => quests.status(q) === "completed" && !quests.isHeld(q), this.met(CREWS_TOLD));
    // (guests don't paint: met the rat, that's all she has for them)
    return at === "rata" && !account.earns() && this.met(CREWS_TOLD) ? null : at;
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
    const busy = new Set(quests.get().ongoing.map((o) => QUEST_BY_ID.get(o.id)?.giver));
    const at = this.tutorialAt();
    const hasQuest = NPCS.filter((n) => quests.next(n.id) !== null && !busy.has(n.id) && !tutorialWaits(n.id, at)).map((n) => n.id);
    // (signed in, what you've done elsewhere comes with the profile: not before it)
    const known = account.get().status !== "loading" && (account.get().status !== "in" || legacy.get().coins !== null);
    const tutor = known && at && !busy.has(at) ? at : null;
    if (near !== this.view.near || tutor !== this.view.tutor || hasQuest.join() !== this.view.hasQuest.join()) this.set({ near, hasQuest, tutor });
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
    // The tutorial hasn't got to them yet (and there's nothing between you two): go see whose turn it is.
    const at = this.tutorialAt();
    const pending = quests.get().ongoing.some((o) => QUEST_BY_ID.get(o.id)?.giver === id) || quests.get().done.some((q) => !this.praised.has(q) && QUEST_BY_ID.get(q)?.giver === id);
    if (at && tutorialWaits(id, at) && !pending) {
      const n = this.sent.get(id) ?? (id === "rata" ? 1 : 0);
      this.sent.set(id, n + 1);
      this.set({ dialog: { npc: id, lines: [say(waitLines(at)[n % 2]!)], index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    if (!this.met(id)) {
      lines.push(...GREETING[id].map(say));
      this.markMet(id);
    }
    if (id === "diogenes") {
      // Today's line, the day's coins (once a day, with the streak) and his challenges.
      const { quote } = placeDiogenes();
      const firstToday = achievements.get().diogenesDay !== dayNumber();
      const streak = nextStreak({ day: achievements.get().diogenesDay, days: achievements.get().diogenes }, dayNumber()).days;
      achievements.talkedToDiogenes();
      lines.push({ text: `“${quote.text}”`, by: `${quote.author}, ${quote.year}` });
      if (firstToday && account.earns()) {
        void legacy.claimDaily().then((paid) => {
          if (paid && paid.coins > 0) track("daily", { streak: paid.streak, coins: paid.coins });
        });
        const { coins, bonus } = dailyPay(streak);
        lines.push(
          say(
            bonus
              ? `${streak} días seguidos viniendo a verme. Tomá $${coins}.${streak === STREAK_EVERY ? " Y llevate mi tabla, la del tonel: está en la percha." : ""}`
              : `Tomá $${DAILY_COINS}, por venir. Llevás ${streak} ${streak === 1 ? "día" : "días"} seguidos; a los ${STREAK_EVERY * Math.ceil(streak / STREAK_EVERY)}, $${STREAK_BONUS} más.`,
          ),
        );
      } else if (firstToday) lines.push(say("Si entraras con Google te daría unas monedas por venir. Pero bueno, la riqueza es no desear."));
      const offer = quests.dailyOffer();
      const status = quests.dailyStatus();
      if (offer.length) {
        lines.push(say(offer.length === status.length ? "¿Te aburrís? Tengo tres retos para hoy:" : "Te quedan estos retos de hoy:"));
        for (const q of offer) lines.push(say(`• ${q.objectives[0]?.label ?? q.name} (${q.rewardText})`));
        this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "daily", label: "¡De una!" }, { id: "close", label: "Mmm…" }], offer: null } });
        return;
      }
      if (status.length && status.every((d) => d.status === "completed")) lines.push(say("Los retos de hoy ya los hiciste. Mañana, otros. Y yo, en otro lado."));
      else if (status.some((d) => d.status === "active")) lines.push(say("Tus retos de hoy los ves arriba a la izquierda. La flecha te lleva."));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Mmm…" }], offer: null } });
      return;
    }
    if (id === "christian" && !christianStarted()) {
      // Until you say yes: his offer of tips.
      lines.push(say(CHRISTIAN_HELLO));
      this.set({
        dialog: {
          npc: id,
          lines,
          index: 0,
          options: [
            { id: "tips", label: "¡Dale de una!" },
            { id: "nope", label: "No, gracias igual" },
          ],
          offer: null,
        },
      });
      return;
    }
    // The Rata teaches graffiti, and guests don't paint.
    if (id === "rata" && !account.earns()) {
      lines.push(say("¿Querés dejar tu marca en el park? Primero entrá con Google, si no tus graffitis no quedan."), say("Volvé cuando tengas cuenta y te enseño a pintar."));
      if (!this.met(CREWS_TOLD)) {
        lines.push(...CREWS.slice(1).map(say));
      }
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null, crews: true } });
      return;
    }
    this.quest(id, lines);
  }

  /** Their quest: congratulations, how it's going, or a new one. */
  private quest(id: NpcId, lines: DialogLine[]): void {
    let praised = false;
    for (const done of quests.get().done) {
      if (this.praised.has(done)) continue;
      const def = QUEST_BY_ID.get(done);
      if (def?.giver !== id) continue;
      this.praised.add(done);
      praised = true;
      lines.push(...def.done.map(say));
      // (his board, handed over now)
      if (def.payOnTalk) quests.release(def.id);
    }
    // Theirs in progress (followed or paused): how it's going, and it's the one followed now.
    const theirs = quests.get().ongoing.find((o) => QUEST_BY_ID.get(o.id)?.giver === id);
    for (let i = 0; theirs && quests.get().active?.def.id !== theirs.id && i < quests.get().ongoing.length; i++) quests.select(1);
    const active = quests.get().active;
    if (active && active.def.giver === id) {
      const left = (o: string) => (active.progress[o] ?? 0) < (active.def.objectives.find((x) => x.id === o)?.goal ?? 1);
      lines.push(say(`Seguís con "${active.def.name}". Te cuento lo que te falta.`));
      lines.push(...tips(active.def, left));
      lines.push(say("Lo que te falta lo ves arriba a la izquierda, con el dibujito de cómo se hace."));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    const next = tutorialWaits(id, this.tutorialAt()) ? null : quests.next(id);
    if (next) {
      lines.push(say(`${next.offer[0] ?? ""}`), ...next.offer.slice(1).map(say));
      lines.push(say(`Si lo hacés, te llevás ${next.rewardText}.`));
      // (theirs left over once the tutorial's further on: Christian's Combos)
      const further = this.tutorialAt();
      if (further && further !== id && TUTOR_NAME[id]) lines.push(say(`Esta es opcional: si preferís seguir, ${TUTOR_NAME[further]} te espera.`));
      if (active) lines.push(say(`("${active.def.name}" sigue en curso: cambiás de misión con las flechitas, arriba a la izquierda.)`));
      this.offer(id, lines, next.id, true);
      return;
    }
    // The end of the tutorial: the rat, once her own is done.
    if (id === "rata" && !this.met(CREWS_TOLD) && this.tutorialAt() === "rata") {
      lines.push(...CREWS.map(say));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "¡De una!" }], offer: null, crews: true } });
      return;
    }
    const then = this.tutorialAt();
    if (praised && then && then !== id) lines.push(say(`Ahora andá a ver a ${TUTOR_NAME[then]}: la flecha celeste te lleva.`));
    // (his goodbye is enough the day he hands you his board; a tip next time)
    else if (id !== "christian" || !praised) lines.push(say(id === "christian" ? pick(CHRISTIAN_TIPS) : ALL_DONE[id]));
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
    if (d.index < d.lines.length - 1) {
      this.set({ dialog: { ...d, index: d.index + 1 } });
      // (heard to the end: walking off halfway, she tells it again)
      if (d.crews && d.index + 1 === d.lines.length - 1) this.markMet(CREWS_TOLD);
    }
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
    if (option === "nope") {
      this.set({ dialog: { npc: d.npc, lines: [say("Tranqui, yo ando por acá cualquier cosa. ¡Divertite!")], index: 0, options: [{ id: "close", label: "Dale" }], offer: null } });
      return;
    }
    if (option === "tips") {
      // How to play, and then his first lesson.
      const first = quests.next("christian");
      const lines = HOW_TO_PLAY.map(say);
      if (!first) {
        this.set({ dialog: { npc: d.npc, lines, index: 0, options: [{ id: "close", label: "Gracias" }], offer: null } });
        return;
      }
      lines.push(...first.offer.map(say), say(`Si lo hacés, te llevás ${first.rewardText}.`));
      this.offer(d.npc, lines, first.id, true);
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
    // Diógenes' challenges: all taken, the first one followed.
    if (option === "daily") for (const q of quests.dailyOffer().reverse()) quests.accept(q.id);
    this.set({ dialog: null });
  }

  close(): void {
    if (this.view.dialog || this.view.shop) this.set({ dialog: null, shop: false });
  }

  closeShop(): void {
    if (this.view.shop) this.set({ shop: false });
  }

  /** Who you've met (kept on this device; read once, it's asked every frame). */
  private known: Set<string> | null = null;
  private met(id: string): boolean {
    if (!this.known) {
      try {
        this.known = new Set(JSON.parse(localStorage.getItem(MET_KEY) ?? "[]") as string[]);
        // (Christian's from before there were others)
        if (localStorage.getItem("sesh-profe-met") === "1") this.known.add("christian");
      } catch {
        this.known = new Set();
      }
    }
    return this.known.has(id);
  }
  private markMet(id: string): void {
    if (this.met(id)) return;
    this.known!.add(id);
    try {
      localStorage.setItem(MET_KEY, JSON.stringify([...this.known!]));
    } catch {
      // Fine: they'll introduce themselves again.
    }
  }

  /** Quests finished before this visit were already celebrated. */
  start(): void {
    // (one still to hand over gets its moment when you talk to them)
    for (const id of quests.get().done) if (!quests.isHeld(id)) this.praised.add(id);
  }
}

export const npc = new Npcs();
