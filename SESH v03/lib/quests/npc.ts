import { L, english } from "../i18n";
import { seen } from "../seen";
import { account } from "../account";
import { chill } from "../skate/chill";
import { prefs } from "../skate/prefs";
import { nextSesh, nextSeshAt } from "../weekly";
import { achievements } from "./achievements";
import { diogenesToday } from "./diogenes";
import { QUEST_BY_ID } from "./quests";
import { quests } from "./tracker";
import { legacy } from "../legacy/client";
import { track, tutorialStep } from "../metrics";
import { DAILY_COINS, STREAK_BONUS, STREAK_EVERY, dailyPay, dayNumber } from "./daily-picks";
import { nextStreak } from "./achievements-watch";
import { CREW_FOUND_TRICKS } from "../crew/types";
import type { NpcId } from "./types";
import { by, finger, openMenu, other, press, recenter, turning } from "../skate/device-words";

/**
 * The park's regulars. Stand next to one and talk (tap the bubble over their
 * head, E, or a gamepad's B). What they say is Julián's (31-dic). The tutorial goes on by itself without them (tutorial.ts); what
 * they ask for starts as they tell you about it, and none of them stops you from riding.
 * - Christian, by the entrance: once the tutorial's over, a combo in the pro bowl for his board; tips after.
 * - The fly: no mission: when the next SESH is, the chill mode, @seshplay.
 * - The rat, at the back on the left: the marker on your board, then graffiti, for a can.
 * - The pigeon: the cameras, then a photo together.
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
  { id: "christian", name: "Christian", x: 1216, y: 234.9, heading: -Math.PI / 2, height: 14 }, // in his chair, its back to the block the entrepiso's stairs land on
  { id: "rata", name: L("Rata", "Rat"), x: 248, y: 40, heading: 1.2, height: 8 },
  { id: "mosca", name: L("Mosca", "Fly"), x: 874, y: 457, heading: -1.6, height: 8 },
  { id: "paloma", name: L("Paloma", "Pigeon"), x: 583, y: 367, heading: 2.4, height: 9 }, // on the drinking fountain's rim
];
/** The regulars who never move (Diógenes keeps clear of them). */
const FIXED = NPCS.map((n) => ({ x: n.x, y: n.y }));
const DIOGENES: NpcDef = { id: "diogenes", name: "Diógenes", x: 0, y: 0, heading: 0, height: 9 };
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

export interface DialogOption {
  id: "close" | "shop";
  label: string;
}

/** One thing they say. */
export interface DialogLine {
  text: string;
  /** Who said it first (a quote): shown under it. */
  by?: string;
}

/** Where the challenges and the missions are. */
const GOALS_BUTTON = by("en el botón de la diana, arriba a la derecha", "en el botón de la diana, arriba a la derecha (o con la O)", "en la pausa");

const say = (text: string): DialogLine => ({ text });
/** Christian, once he's given you his board: a tip, any of them (and always when the next SESH is). */
const CHRISTIAN_TIPS: readonly string[] = [
  L("Un truco repetido vale la mitad cada vez. Variá, que el multiplicador lo agradece.", "A repeated trick is worth half each time. Mix it up, your multiplier will thank you."),
  L("El manual es el pegamento de los combos: caé de un truco directo en manual y seguí.", "Manuals are the glue of a combo: land a trick straight into one and keep going."),
  L(`Si la cámara se te tuerce, ${recenter} y vuelve atrás tuyo.`, `If the camera gets twisted, ${recenter} and it goes back behind you.`),
  L(`En los grinds mirá la barrita de equilibrio y corregí para el otro lado ${turning}.`, `On grinds, watch the balance bar and lean the other way ${turning}.`),
  L(`Cuanto más alto llevás ${finger} en el ollie, más alto saltás. Medilo.`, `The higher you take ${finger} on an ollie, the higher you jump. Get the feel of it.`),
  L("Llegá distinto a un coping y vas a ver stalls que ni conocías.", "Hit a coping a different way and you'll see stalls you never knew about."),
  L(`¿Te salió algo zarpado? Grabalo: ${openMenu} y ${press} la filmadora. Lo recortás y lo compartís.`, `Pulled off something sick? Film it: ${openMenu} and ${press} the video camera. Trim it and share it.`),
  L("Filmá clips cortos: el combo entero y la caída bien parado. Nadie mira un minuto de empujar.", "Film short clips: the whole combo and a clean landing. Nobody watches a minute of pushing."),
  L("El túnel se puede dar vuelta entera. Entrá con un combo cargado, que el nitro te sube.", "You can loop the whole tunnel. Go in with a combo charged up, the nitro will carry you."),
  L(`Si ${other}, lo podés desafiar o chusmear qué tal anda.`, `If ${other}, you can challenge them or check out how they're doing.`),
  L("El top del mes da placas. Los del podio quedan para siempre.", "The month's top riders get plaques. The podium stays up forever."),
  L(`Con ${CREW_FOUND_TRICKS} trucos aprendidos podés armar tu crew: chat y voz propios, y se filman entre ustedes.`, `With ${CREW_FOUND_TRICKS} tricks learned you can start your own crew: your own chat and voice, and you film each other.`),
];
/** The pigeon's, once you've had your photo together: photo mode and clips. */
const PALOMA_TIPS: readonly string[] = [
  L("En el modo foto podés girar alrededor tuyo y acercarte todo lo que quieras. Buscá la luz de atrás, queda hermosa.", "In photo mode you can turn all the way round yourself and get as close as you like. Look for the light behind you, it's gorgeous."),
  L("Congelate justo en el aire: entrá al modo foto en la parte más alta del truco.", "Freeze yourself mid-air: go into photo mode at the very top of the trick."),
  L("Ponele el marco de polaroid y escribile algo con el marcador.", "Put the polaroid frame on it and write something with the marker."),
  L("Las fotos bien de cerca salen con el fondo borroso si usás el modo réflex.", "Close-ups come out with a blurry background in reflex mode."),
  L("Los clips quedan mejor con la cámara baja, la de siempre. Desde arriba filmá las líneas largas.", "Clips look better with the low camera, the usual one. From above, film the long lines."),
  L("Recortá el clip antes de compartirlo: que empiece justo antes del truco.", "Trim your clip before sharing it: start it right before the trick."),
];
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** How long till the next SESH: "2 días y 3 horas", "1 hora y 20 minutos" (null: it's on now, or there's none). */
export function untilSesh(now = Date.now()): string | null {
  const at = nextSeshAt(now);
  if (at === null || at <= now) return null;
  const min = Math.ceil((at - now) / 60_000);
  const n = (k: number, es: string, en: string) => (k ? `${k} ${L(es, en)}${k === 1 ? "" : "s"}` : "");
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  const parts = days ? [n(days, "día", "day"), n(hours, "hora", "hour")] : [n(hours, "hora", "hour"), n(min % 60, "minuto", "minute")];
  return parts.filter(Boolean).join(L(" y ", " and "));
}
const seshReminder = (): string => {
  const next = nextSesh();
  if (!next) return L("Nos vemos en la próxima Sesh.", "See you at the next Sesh.");
  if (nextSeshAt()! <= Date.now()) return L("Y quedate, que la Sesh es ahora.", "And stick around, the Sesh is on right now.");
  return L(`Y no te olvides: la próxima Sesh es ${next}.`, `And don't forget: the next Sesh is ${next}.`);
};

export interface NpcView {
  /** Who you're standing next to. */
  near: NpcId | null;
  dialog: { npc: NpcId; lines: readonly DialogLine[]; index: number; options: readonly DialogOption[] } | null;
  /** Who has a quest for you (the "!" over their head). */
  hasQuest: readonly NpcId[];
  /** Who to go talk to now: whoever's waiting to hear you did what they asked, or Christian as the tutorial ends (null: nobody). */
  tutor: NpcId | null;
  /** Christian's boards are open (shop and editor). */
  shop: boolean;
  /** The fly told you about the chill mode: the HUD shows where it is (till you've been to the pause). */
  chillHint: boolean;
}

const DIOGENES_HELLO = "Chhst… eh. Diógenes. El último humano de este park; los demás son la plaga skater. Yo duermo donde me agarra la noche.";

class Npcs {
  private view: NpcView = { near: null, dialog: null, hasQuest: [], tutor: null, shop: false, chillHint: false };
  /** How many times you've talked to each one this visit, to alternate what they say. */
  private talks = new Map<NpcId, number>();
  private listeners = new Set<() => void>();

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
    const busy = new Set(quests.get().ongoing.map((o) => QUEST_BY_ID.get(o.id)?.giver));
    // (signed in, what you've done elsewhere comes with the profile: not before it. In the tutorial, nobody calls you.)
    const over = seen.known() && quests.tutorialOver();
    const waiting = NPCS.find((n) => toHear(n.id).length > 0)?.id ?? null;
    const hasQuest = over ? NPCS.filter((n) => n.id !== waiting && !busy.has(n.id) && quests.next(n.id) !== null && (n.id !== "rata" || account.earns())).map((n) => n.id) : [];
    const tutor = !over ? null : (waiting ?? (hasQuest.includes("christian") ? "christian" : null));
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
    if (id !== "diogenes") tutorialStep("talk", { npc: id });
    const lines: DialogLine[] = [];
    const first = !this.met(id);
    this.markMet(id);
    if (id !== "diogenes") {
      const visit = this.talks.get(id) ?? 0;
      this.talks.set(id, visit + 1);
      const said = id === "christian" ? this.christian(first, visit) : id === "mosca" ? this.mosca(visit) : id === "rata" ? this.rata() : this.paloma();
      this.set({ dialog: { npc: id, lines: said.map(say), index: 0, options: [{ id: "close", label: L("¡Dale!", "Ok!") }] } });
      return;
    }
    if (first) lines.push(say(DIOGENES_HELLO));
    {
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
      const status = quests.dailyStatus();
      if (!quests.tutorialOver()) lines.push(say("Terminá el tutorial y vas a tener retos nuevos todos los días."));
      else if (status.length && status.every((d) => d.status === "completed")) lines.push(say("Los retos de hoy ya los hiciste. Mañana, otros. Y yo, en otro lado."));
      else lines.push(say(`¿Te aburrís? Los retos de hoy están ${GOALS_BUTTON}.`));
      this.set({ dialog: { npc: id, lines, index: 0, options: [{ id: "close", label: "Mmm…" }] } });
    }
  }
  /** Theirs, from now on: taken as they tell you about it (nothing to accept), or followed again. */
  private take(quest: string): void {
    if (quests.status(quest) === "available") quests.accept(quest);
    else quests.follow(quest);
  }
  /** What of theirs is done and they hadn't heard: they have now (and hand over what they owe). */
  private hear(id: NpcId): readonly string[] {
    const list = toHear(id);
    for (const q of list) quests.told(q);
    return list;
  }

  private christian(first: boolean, visit: number): readonly string[] {
    const heard = this.hear("christian");
    if (heard.includes("c4-combos"))
      return [
        L("¡Terribleee! ¡Pura sangre! Yo sabía igual... hace como 40 años que patino.", "Siiick! Pure blood! I knew it anyway... I've been skating for like 40 years."),
        L("Mirá, esta tabla es especial, te la regalo. ¡Ahora andá y rompela toda!", "Look, this board is special, it's yours. Now go and tear it up!"),
      ];
    if (!quests.tutorialOver()) {
      const come = L("Terminá el tutorial y venite, que tengo algo para vos...", "Finish the tutorial and come back, I've got something for you...");
      if (first) return [L("¡Eh, bien ahí que llegaste!", "Hey, glad you made it!") + " " + come];
      return [come, L("Seguí las indicaciones en tu pantalla, arriba a la izquierda.", "Follow the steps on your screen, top left.")];
    }
    const status = quests.status("c4-combos");
    if (status !== "completed") this.take("c4-combos");
    if (status === "available")
      return [
        L("¡Bien, volviste! Quiero darte un regalo de bienvenida al park, pero primero probá que sos un skater pura cepa.", "Nice, you're back! I want to give you a welcome gift, but first prove you're the real deal."),
        L("Andá y bajate terrible combo en el bowl pro del fondo.", "Go land a killer combo in the pro bowl at the back."),
      ];
    if (status === "active")
      return [visit % 2 ? L("¡Andá al bowl pro, dale que bajaaaa!", "Get to the pro bowl, come on, you'll land it!") : L("Dale, vos podés. Rompela en el bowl grande y venite.", "Come on, you can do it. Tear up the big bowl and come back.")];
    return [pick(CHRISTIAN_TIPS), seshReminder()];
  }

  private mosca(visit: number): readonly string[] {
    if (visit > 0)
      return [L("Andá a @seshplay para estar al tanto de las novedades. Algún día quizás me veas en las fotos del podio que comparten en redes... bzzz", "Check out @seshplay to keep up with the news. Maybe one day you'll see me in the podium photos they share... bzzz")];
    const left = untilSesh();
    const lines = [
      left
        ? L(`Eh, qué hacé... bzzz... yo acá muy chill matando el tiempo hasta que empiece la próxima Sesh... faltan ${left}.`.replace("faltan 1 ", "falta 1 "), `Hey, what's up... bzzz... just chilling here, killing time till the next Sesh starts... ${left} to go.`)
        : L("Eh, qué hacé... bzzz... la Sesh es ahora, ¿qué hacés hablando con una mosca?", "Hey, what's up... bzzz... the Sesh is on right now, why are you talking to a fly?"),
      L("A ver si esta vez me gano esa tabla de edición limitada...", "Let's see if I win that limited edition board this time..."),
    ];
    // (already on it: nothing to show)
    if (!chill.on()) {
      this.set({ chillHint: true });
      lines.push(
        L("¿Querés andar más chill? Poné pausa y seleccioná el Modo Chill, ahí vas a andar más tranqui y podés probar líneas más técnicas, sin tanta velocidad re loca.", "Want to skate more chill? Hit pause and pick Chill mode: you'll cruise easier and can try more technical lines, without all that crazy speed."),
      );
    }
    return lines;
  }

  private rata(): readonly string[] {
    // (guests don't paint)
    if (!account.earns())
      return [
        L("¿Qué ondaaaa? Rata MC representando a Villa Luro. ¿Querés dejar tu marca en el park?", "What's gooood? Rat MC representing Villa Luro. Want to leave your mark on the park?"),
        L("Primero entrá con Google, si no tus graffitis no quedan. Volvé cuando tengas cuenta y te regalo un aerosol especial.", "Sign in with Google first, or your graffiti won't stay. Come back when you have an account and I'll give you a special spray can."),
      ];
    const heard = this.hear("rata");
    if (heard.includes("r1-graffiti"))
      return [
        L("¡Buenaaa! Tomá, esta lata la podés recargar con cualquier color.", "Niiice! Here, you can refill this can with any colour."),
        L("¡Ahh! No te olvides del respeto eh... no pintes giladas que no caben ni bardees, que acá viene gente de todas las edades.", "Ahh! And don't forget about respect, ok... don't paint nasty stuff or start trouble, people of all ages come here."),
        L("Si no, te meto un roscazo y no entrás más al park.", "Or I'll smack you and you're never getting back in the park."),
        L("Na, todo bien igual, no te persigas jajaj. Ubicate nomás. ¡Suerte, compa!", "Nah, it's all good, don't freak out haha. Just behave. Good luck, buddy!"),
      ];
    const board = quests.status("m2-tabla");
    if (board !== "completed") {
      this.take("m2-tabla");
      if (board === "available")
        return [
          L("¿Qué ondaaaa? Rata MC representando a Villa Luro. Veo que tenés un marcador, ¿hacés graffiti? Yo te puedo regalar un aerosol especial.", "What's gooood? Rat MC representing Villa Luro. I see you've got a marker, do you do graffiti? I could give you a special spray can."),
          L("A ver, primero probá el marcador en tu tabla, no sea cosa que hagas cualquier mamarracho a la vista y después me culpen a mí.", "Let's see, try the marker on your board first, I don't want you making a mess in plain sight and me getting the blame."),
        ];
      return [L(`Dale, ${openMenu} para abrir tu menú, ${press} la percha, después la tabla y ahí el lápiz para escracharla como quieras.`, `Come on, ${openMenu} to open your menu, ${press} the hanger, then the board, and then the pencil to scrawl on it however you like.`)];
    }
    const wall = quests.status("r1-graffiti");
    if (wall !== "completed") {
      this.take("r1-graffiti");
      const go = L(`Ahora abrí de nuevo tu menú. Si ${by("tocás", "hacés click en", "elegís")} el aerosol, entrás al modo graffiti. Hacelo, dejá tu marca y te doy la lata.`, `Now open your menu again. If you ${press} the spray can, you go into graffiti mode. Do it, leave your mark and I'll give you the can.`);
      return wall === "available" ? [L("¡Buenísima, eh! Bien.", "That's awesome! Good."), go] : [go];
    }
    if (heard.includes("m2-tabla")) return [L("¡Buenísima, eh!", "That's awesome!")];
    return [
      L("No te olvides del respeto, eh... Tanto en el chat como en las pintadas, nada de giladas que no caben ni armes bardo mala onda, que acá viene gente de todas las edades. Vos sabés.", "Don't forget about respect, ok... In the chat and on the walls, no nasty stuff and no stirring up trouble, people of all ages come here. You know."),
      L("Si no, me ocupo de que no entres más al park. Fijate.", "Or I'll make sure you never get back in the park. Watch it."),
      L("Divertite, nos vemo'.", "Have fun, see ya."),
    ];
  }

  private paloma(): readonly string[] {
    const heard = this.hear("paloma");
    const look = L(
      `Te tiro un trucazo: si ${by("tocás el botón de la cámara, arriba a la derecha,", "apretás V (o el botón de la cámara, arriba a la derecha)", "apretás %camera%")} podés ver todo desde arriba, como lo suelo ver yo cuando paso volando. Fijate, probá.`,
      `Here's a great trick: if you ${by("tap the camera button, top right,", "press V (or the camera button, top right)", "press %camera%")} you can see everything from above, like I do when I fly by. Go on, try it.`,
    );
    const camera = quests.status("p1-camara");
    if (camera !== "completed") {
      this.take("p1-camara");
      return camera === "available" ? [L("¡Ah! Me asustaste... solo estoy tomando agua, por favor no me comas.", "Ah! You scared me... I'm just drinking water, please don't eat me."), look] : [look];
    }
    const picture = quests.status("p2-foto");
    if (picture !== "completed") {
      this.take("p2-foto");
      const how = L(`Entrá al modo foto con ${by("la cámara de fotos, arriba a la derecha", "la cámara de fotos, arriba a la derecha", "el stick izquierdo (L3)")}, sacá la foto y compartila.`, `Go into photo mode with ${by("the photo camera, top right", "the photo camera, top right", "the left stick (L3)")}, take the photo and share it.`);
      if (picture !== "available") return [how];
      const you = account.earns() ? L("un gato", "a cat") : L("una cucaracha", "a cockroach");
      return [
        L(`¿Viste? Ah, para enderezar la cámara aérea, ${recenter}.`, `See? Oh, to straighten the aerial camera, ${recenter}.`),
        L(`Ahora que entendés un poco más de cámaras... nadie va a creerme que estuve hablando con ${you} si no nos sacamos una foto.`, `Now that you know a bit more about cameras... nobody's going to believe I was talking to ${you} if we don't take a photo.`),
        how,
      ];
    }
    if (heard.includes("p2-foto")) {
      const name = prefs.get().name.trim();
      return [name ? L(`¡Gracias, ${name}!`, `Thanks, ${name}!`) : L("¡Gracias!", "Thanks!")];
    }
    return [pick(PALOMA_TIPS)];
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
    if (option === "shop") {
      this.set({ dialog: null, shop: true });
      return;
    }
    this.set({ dialog: null });
  }

  close(): void {
    if (this.view.dialog || this.view.shop) this.set({ dialog: null, shop: false });
  }

  closeShop(): void {
    if (this.view.shop) this.set({ shop: false });
  }

  /** Who you've met, and what they've told you (lib/seen.ts). */
  private met(id: string): boolean {
    return seen.has(`npc:${id}`);
  }
  private markMet(id: string): void {
    seen.add(`npc:${id}`);
  }

  /** Been to the pause (or on the chill mode already): they know where it is. */
  chillFound(): void {
    if (this.view.chillHint) this.set({ chillHint: false });
  }
}

/** What this one asked for that's done and they haven't heard about. */
const toHear = (id: NpcId): string[] => [...QUEST_BY_ID.values()].filter((q) => q.giver === id && quests.toTell(q.id)).map((q) => q.id);

export const npc = new Npcs();
