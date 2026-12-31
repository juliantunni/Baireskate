import { ORIGIN as O, PRINCIPIANTE, PRO } from "../skate/maps/villa-luro";
import { L, english } from "../i18n";
import { GRIND_LINES } from "../skate/world";
import type { TrickId } from "../skate/tricks";
import { FLICK, OPEN_MENU, PRESS, by, finger, flick, hook, openMenu, other, press, slide, turning } from "../skate/device-words";
import type { BankedCombo, ObjectiveDef, QuestAction, QuestDef, QuestHighlight, QuestInput, QuestMarker, QuestSample, StickMove, Tip } from "./types";

/**
 * The park's quests: Christian teaches the game, one thing at a time (the others, their own corner of it). Each
 * objective watches what really happens (the physics' events, where you are,
 * the combos you bank). To add a quest: write it here (its objectives, what the
 * Christian says, how to do each thing) and its reward in rewards.ts; nothing else changes.
 */

type Pt = { x: number; y: number };

export function inPolygon(poly: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const isGrind = (name: string) => /Grind|slide|Stall|Invert|Rock and Roll|Disaster|Blunt/.test(name);
const isManual = (name: string) => /Manual/.test(name);

/** Something to do once: `done` says when it happened. */
function once(id: string, label: string, done: (input: QuestInput, mem: Record<string, unknown>) => boolean, markers?: readonly QuestMarker[]): ObjectiveDef {
  return { id, label, goal: 1, markers, update: (input, progress, mem) => (progress >= 1 || done(input, mem) ? 1 : 0) };
}

/** Something done on screen (the HUD reports it), with what to touch for it pulsing. */
const did = (id: string, label: string, action: QuestAction, highlight: QuestHighlight | undefined, text: string): ObjectiveDef => ({
  ...once(id, label, (input) => input.kind === "action" && input.action === action),
  highlight,
  tip: { text },
});

/** A banked combo that passes `test` (`s`: where it was banked). */
const bankedCombo = (id: string, label: string, test: (c: BankedCombo, s: QuestSample) => boolean): ObjectiveDef => once(id, label, (input) => input.kind === "bank" && test(input.combo, input.s));

/** A trick landed (thrown and landed without bailing). */
const landed = (id: string, label: string, is: (trick: TrickId) => boolean): ObjectiveDef =>
  once(id, label, (input, mem) => {
    if (input.kind !== "event") return false;
    const { e } = input;
    if (e.type === "trick" && is(e.trick.id)) mem.thrown = true;
    if (e.type === "bail") mem.thrown = false;
    return e.type === "land" && mem.thrown === true;
  });

/** A grind or slide on a line (world.ts ids) held a moment. */
const onLine = (id: string, label: string, is: (line: string) => boolean): ObjectiveDef =>
  once(id, label, (input) => input.kind === "step" && !!input.s.grind?.line && input.s.grind.style !== "stall" && is(input.s.grind.line) && input.s.grind.time >= 0.3);

/** An objective with how to do it. */
const how = (o: ObjectiveDef, tip: Tip): ObjectiveDef => ({ ...o, tip });
/** …and where it's done (the HUD's arrow). */
const at = (o: ObjectiveDef, where: QuestMarker | undefined): ObjectiveDef => (where ? { ...o, where } : o);
const centreOf = (poly: readonly Pt[]): QuestMarker => ({ x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length, r: 0 });
const lineMid = (is: (id: string) => boolean): QuestMarker | undefined => {
  const l = GRIND_LINES.find((g) => is(g.id));
  return l ? { x: (l.ax + l.bx) / 2, y: (l.ay + l.by) / 2, r: 0 } : undefined;
};

// The stick moves, drawn in the HUD (x right, y down).
const DIAG = 0.72;
// (one flick of the right stick: up the ollie, up-left the kickflip, to the side a shove-it)
export const OLLIE: StickMove = { stick: "der", path: [[0, 0], [0, -1]], label: "Ollie" };
const KICKFLIP: StickMove = { stick: "der", path: [[0, 0], [-DIAG, -DIAG]], label: "Kickflip" };
const SHOVE: StickMove = { stick: "der", path: [[0, 0], [-1, 0]], label: "Shove-it" };
export const MANUAL: StickMove = { stick: "der", path: [[0, 0], [0, 1]], hold: true, label: "Manual" };
const NOSE_MANUAL: StickMove = { stick: "der", path: [[0, 0], [0, -1]], hold: true, label: "Nose manual" };
const TAP: StickMove = { stick: "der", path: [[0, 0]], tap: true, label: "Tocá" };
const FORWARD_HOLD: StickMove = { stick: "izq", path: [[0, 0], [0, -1]], hold: true, label: "Arriba" };
const BALANCE: StickMove = { stick: "izq", path: [[-0.6, 0], [0.6, 0]], label: "Equilibrio" };

/** A step: your menu, open. (Short, it shares the top with the combo; how, over your skater: SkaterHint.) */
const OPEN_STEP = L(by("Abrí tu menú", "Abrí tu menú", "Abrí tu menú con %menu%"), by("Open your menu", "Open your menu", "Open your menu with %menu%"));

// --- Places ------------------------------------------------------------------------

/** The stairs down into the piletón alto: popping from the deck at their top, landing at their foot. */
export const STAIR_TOP = { x0: 975 + O, x1: 1008 + O, y0: 42 + O, y1: 102 + O };
const popAtStairs = (input: QuestInput, mem: Record<string, unknown>) => {
  if (input.kind !== "event") return;
  const { e, s } = input;
  if (e.type === "pop" && s.x >= STAIR_TOP.x0 && s.x <= STAIR_TOP.x1 && s.y >= STAIR_TOP.y0 && s.y <= STAIR_TOP.y1 && s.z > -2) mem.popped = s.time;
  if (e.type === "bail") mem.popped = undefined;
};
export const downTheStairs = (input: QuestInput, mem: Record<string, unknown>): boolean => {
  popAtStairs(input, mem);
  if (input.kind !== "event" || input.e.type !== "land" || typeof mem.popped !== "number") return false;
  const recent = input.s.time - mem.popped < 2.5;
  if (!recent) mem.popped = undefined;
  return recent && input.s.z < -15;
};

/** Off the ground and back on it without falling: the first ollie (one that came out as a flip is fine too). */
const anyPop = (input: QuestInput, mem: Record<string, unknown>): boolean => {
  if (input.kind !== "event") return false;
  if (input.e.type === "pop") mem.up = true;
  if (input.e.type === "bail") mem.up = false;
  return input.e.type === "land" && mem.up === true;
};

/** "El cajón": the two steps by the Paloma's bowl (x595-704, y356-386), 30 and 60 cm. */
export const BOX = { x0: 595, x1: 704, y0: 356, y1: 386 };
const BOX_MARK: QuestMarker = { x: (BOX.x0 + BOX.x1) / 2, y: (BOX.y0 + BOX.y1) / 2, r: 50 };
export const onBox = (s: QuestSample) => s.x >= BOX.x0 && s.x <= BOX.x1 && s.y >= BOX.y0 && s.y <= BOX.y1 && s.z >= 3;
/** One of the box's edges (its two steps' ledges and the coping on the high one). */
const boxLine = (line: string | undefined) => !!line && line.startsWith("step-");
/**
 * The box (Julián 28-dic, in place of the manual on it): a grind or a slide on one of its edges (not a stall), out of it with a trick
 * (any, the ollie too: popped as you leave it, or right after), and landed without falling.
 */
const grindOutOfTheBox = (input: QuestInput, mem: Record<string, unknown>): boolean => {
  if (input.kind === "step") {
    const g = input.s.grind;
    if (g && boxLine(g.line) && g.style !== "stall") mem.on = input.s.time;
    return false;
  }
  if (input.kind !== "event") return false;
  const { e, s } = input;
  const grinding = typeof mem.on === "number" && s.time - mem.on < 0.5;
  if (e.type === "bail") {
    mem.on = mem.off = mem.trick = undefined;
    return false;
  }
  if (e.type === "grindEnd" && grinding) mem.off = s.time;
  // (popped out of it: in the same moment it ends, or just after)
  if (e.type === "trick" && (grinding || (typeof mem.off === "number" && s.time - mem.off < 1))) mem.trick = true;
  if (e.type !== "land") return false;
  const ok = mem.trick === true;
  mem.on = mem.off = mem.trick = undefined;
  return ok;
};

/** The Paloma's little bowl (the principiante bowl, by her fountain), with its coping. */
const inPalomaBowl = (x: number, y: number) => {
  const pad = 14;
  return PRINCIPIANTE.some((p) => Math.hypot(p.x - x, p.y - y) < pad) || inPolygon(PRINCIPIANTE, x, y);
};
/** What makes stalls different (FS / BS of the same one count once). */
const stallOf = (name: string) =>
  /Invert/.test(name) ? "invert" : /Disaster/.test(name) ? "disaster" : /Blunt/.test(name) ? "blunt" : /Rock/.test(name) ? "rock" : /Tail/.test(name) ? "tail" : /Nose/.test(name) ? "nose" : "axle";
/** `goal` different stalls on the Paloma's bowl's coping. */
function stallsAt(id: string, label: string, goal: number): ObjectiveDef {
  return {
    id,
    label,
    goal,
    update: (input, progress, mem) => {
      if (input.kind !== "event" || input.e.type !== "grindStart" || input.e.style !== "stall" || !inPalomaBowl(input.s.x, input.s.y)) return progress;
      const seen = (mem.seen as Set<string>) ?? new Set<string>();
      mem.seen = seen;
      seen.add(stallOf(input.e.name));
      return Math.max(progress, Math.min(goal, seen.size));
    },
  };
}

/** In order (others may come between): a trick, a manual, a trick, a nose manual, a trick. */
export function flatLine(c: BankedCombo): boolean {
  const wanted: ((n: string) => boolean)[] = [
    (n) => !isGrind(n) && !isManual(n),
    (n) => isManual(n) && !/Nose/.test(n),
    (n) => !isGrind(n) && !isManual(n),
    (n) => /Nose Manual/.test(n),
    (n) => !isGrind(n) && !isManual(n),
  ];
  let k = 0;
  for (const n of c.names) if (k < wanted.length && wanted[k]!(n)) k++;
  return k === wanted.length;
}

/** The one that starts by itself: the first tricks, and your menu. */
export const FIRST_QUEST = "c1-ollie";
/** Taken on their own, one after the other: the first tricks, and the flat ones after them. */
export const AUTO_QUESTS: readonly string[] = [FIRST_QUEST, "c2-flat"];

// --- The quests --------------------------------------------------------------------

export const QUESTS: readonly QuestDef[] = [
  // --- Christian, by the entrance: the skating lessons (after "¡Dale de una!") ------------
  // (taken on its own as you first start riding: tracker.ts takeFirst. Nobody has to find him for it)
  {
    id: FIRST_QUEST,
    giver: "christian",
    name: L("Primeros pasos", "First steps"),
    description: L("Un ollie, otro truco y tu menú.", "An ollie, another trick and your menu."),
    offer: english
      ? ["It all starts with the ollie. No ollie, no nothing.", `Land one, then any other trick you like, and open your menu: ${openMenu}.`]
      : ["Todo arranca con el ollie. Sin ollie no hay nada.", `Clavate uno, después otro truco, el que quieras, y abrí tu menú: ${openMenu}.`],
    done: english
      ? ["Nice! You're off the ground. And your menu has it all: clothes, graffiti, chat, competitions and photos.", "Here, for a beer… I mean, for paint."]
      : ["¡Esa! Ya despegás del piso. Y en tu menú tenés todo: la ropa, el graffiti, el chat, las compes y las fotos.", "Tomá, para la birra… digo, para la pintura."],
    rewardText: "$5",
    objectives: [
      how(once("flat", L("Hacé un ollie", "Do an ollie"), anyPop), {
        text: english
          ? `The ollie: ${by("on the right side, flick your finger", "drag with the left mouse button", "push the right stick")} straight up in one go. The further up, the higher you jump.`
          : `El ollie: ${by("en la zona derecha, llevá el dedo", "arrastrá con el click izquierdo", "llevá el stick derecho")} para arriba de un tirón. Cuanto más lo subís, más alto saltás.`,
        moves: [OLLIE],
      }),
      how(landed("trick", L("Hacé otro truco", "Do another trick"), (id) => id !== "ollie"), {
        text: L(`${FLICK} para un costado o en diagonal: cada dirección es un truco distinto. Caé sin caerte.`, `${FLICK} sideways or diagonally: each direction is a different trick. Land it without falling.`),
        moves: [SHOVE, KICKFLIP],
      }),
      did("menu", OPEN_STEP, "menu", "skater", L(`${OPEN_MENU}: se abre tu menú, con la ropa, el graffiti, el chat, las competencias y las fotos.`, `${OPEN_MENU}: your menu opens, with clothes, graffiti, chat, competitions and photos.`)),
    ],
  },
  {
    id: "c2-flat",
    giver: "christian",
    name: L("Trucos en flat", "Flat tricks"),
    description: L("Shove-it, kickflip y no comply.", "Shove-it, kickflip and no comply."),
    offer: english
      ? ["Now some flat tricks, the classics.", "Give me a shove-it, a kickflip and a no comply. Landed, ok? If you fall it doesn't count."]
      : ["Ahora trucos en el flat, los de toda la vida.", "Clavame un shove-it, un kickflip y un no comply. Aterrizados, eh: si te caés no cuenta."],
    done: [L("¡Uh, qué lindo! Ya me estás haciendo quedar mal.", "Whoa, sweet! You're already making me look bad.")],
    rewardText: "$5",
    objectives: [
      how(landed("shove", "Shove-it", (id) => id === "pop_shuvit" || id === "fs_shuvit"), {
        text: L(`Shove-it: ${flick} para un costado. La tabla gira abajo tuyo sin dar vuelta.`, `Shove-it: ${flick} sideways. The board spins under you without flipping.`),
        moves: [SHOVE],
      }),
      how(landed("kickflip", "Kickflip", (id) => id === "kickflip"), {
        text: L(`Kickflip: ${flick} en diagonal, para arriba a la izquierda.`, `Kickflip: ${flick} diagonally, up and to the left.`),
        moves: [KICKFLIP],
      }),
      how(landed("nocomply", "No comply", (id) => id === "no_comply" || id === "fs_no_comply"), {
        text: english
          ? `No comply: ${by("push the left stick up", "hold W", "push the left stick up")} (foot to the ground) and do a shove-it${by(" with the right one", " (left-click and drag sideways)", " with the right one")}. You land fakie.`
          : `No comply: ${by("tirá el stick izquierdo para arriba", "mantené W", "tirá el stick izquierdo para arriba")} (el pie al piso) y hacé un shove-it${by(" con el derecho", " (click izquierdo y arrastrá al costado)", " con el derecho")}. Caés de fakie.`,
        moves: [FORWARD_HOLD, SHOVE],
      }),
    ],
  },
  {
    id: "c3-grinds",
    giver: "christian",
    name: "Grinds, slides y stalls",
    description: "El cajón, la baranda circular, el hubba que baja a la zona amateur y tres stalls en el bowlsito de la Paloma.",
    offer: [
      `Hora de sacar chispas. Prestá atención: según cómo encares el obstáculo y para dónde lleves ${finger}, cambia el truco.`,
      `De frente o de costado, ${finger} para un lado o para el otro: cada combinación es un grind, un slide o un stall distinto. Probá.`,
      "Arrancá por el cajón (los escalones al lado de la Paloma): saltale de un ollie, grindá o slideá uno de sus bordes y salí con un truco, el que quieras.",
      "Después deslizá la baranda circular, el hubba que baja a la zona amateur, y haceme tres stalls distintos en el bowlsito de la Paloma.",
    ],
    done: ["¿Escuchaste ese ruidito? Eso es música, loco."],
    rewardText: "$5",
    objectives: [
      how(at(once("box-grind", "Ollie, grind o slide y un truco de salida en el cajón", grindOutOfTheBox, [BOX_MARK]), BOX_MARK), {
        text: `Llegá al cajón con velocidad, saltá hacia uno de sus bordes con un ollie y, en el aire, ${hook}: la tabla se engancha. Antes de que se termine, saltá con un truco (un ollie también vale) y caé sin caerte.`,
        moves: [OLLIE, TAP, OLLIE],
      }),
      how(at(onLine("circular", "Deslizá la baranda circular", (line) => line === "barra-circular"), lineMid((l) => l === "barra-circular")), {
        text: `Saltá hacia la baranda y, en el aire, ${hook}: la tabla se engancha sola. Cambiá cómo llegás y para dónde movés ${finger} y vas a ver otros grinds.`,
        moves: [OLLIE, TAP],
      }),
      how(at(onLine("hubba", "Deslizá el hubba que baja a la zona amateur", (line) => line.startsWith("hubba-bank")), lineMid((l) => l.startsWith("hubba-bank"))), {
        text: `El hubba que baja del deck al piletón alto. Engancháte arriba y dejate llevar. Equilibrá ${turning}.`,
        moves: [TAP, BALANCE],
      }),
      how(at(stallsAt("stalls", "Tres stalls distintos en el bowlsito de la Paloma", 3), centreOf(PRINCIPIANTE)), {
        text: `Subí por la pared del bowl principiante y, al llegar al coping, ${hook}: te quedás clavado. Mové ${finger} para un lado o el otro y llegá distinto para sacar otros stalls.`,
        moves: [TAP],
      }),
    ],
  },
  {
    id: "c4-combos",
    giver: "christian",
    name: "Combos",
    description: "Una línea en el flat y un combo de 10.000 en el bowl pro.",
    offer: [
      "Acá está la papa… si querés romperla en el rank, acordate de esto.",
      "En el flat: un truco, manual, otro truco, nose manual y otro truco. Todo seguido, sin caerte.",
      "Y en el bowl pro, un combo de más de 10.000. Si lo sacás, volvé a hablarme que te tengo un regalo.",
    ],
    done: [
      "¡Aguantiaaaaaa! ¡Bajaron todas! Cualquier cosa ando por acá, hay que laburar y andar en skate, no queda de otra…",
      "Tomá, mi tabla. Es tuya: la encontrás en la percha, en Tablas.",
    ],
    rewardText: "la tabla de Christian (volvé a hablarle)",
    payOnTalk: true,
    objectives: [
      how(bankedCombo("flat", "Truco, manual, truco, nose manual, truco", flatLine), {
        text: `Caé de un truco directo en manual (${slide} para abajo, mantené), saltá con otro truco, caé en nose manual (${slide} para arriba, mantené) y cerrá con un truco más.`,
        moves: [KICKFLIP, MANUAL, SHOVE, NOSE_MANUAL, OLLIE],
      }),
      how(at(bankedCombo("pro", "Un combo de más de 10.000 en el bowl pro", (c, s) => c.points > 10_000 && inPolygon(PRO, s.x, s.y)), centreOf(PRO)), {
        text: "Cada truco distinto suma al multiplicador y los grinds y manuals largos suman por segundo. No repitas: el mismo truco vale la mitad cada vez.",
      }),
    ],
  },
  // --- The rat at the back: graffiti ---------------------------------------------
  {
    id: "r1-graffiti",
    giver: "rata",
    name: "Tu primer graffiti",
    description: "Pintar algo en el park.",
    offer: [
      "Pssst. ¿Ves todas estas paredes? Son nuestras. Bueno, de todos.",
      `${OPEN_MENU} y se abre tu menú: ahí está el aerosol. Entrás al modo graffiti y pintás lo que quieras, cerca tuyo.`,
      "Mandate algo, aunque sea tu firma. Si lo hacés te regalo una lata del color que quieras.",
    ],
    done: [
      "¡Eso! Ya dejaste tu marca. Tomá, una lata de regalo: elegí el color en el modo graffiti (la lata con el arcoíris).",
      "Cuando se te acabe, la recargás ahí mismo, del mismo color o de otro.",
    ],
    rewardText: "una lata del color que quieras",
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", `${OPEN_MENU}: se abre un menú alrededor.`),
      did("open", "Elegí el aerosol", "graffiti", "graffiti", `En el menú de tu skater, ${press} la lata de aerosol: entrás al modo graffiti.`),
      did("paint", "Pintá algo", "paint", undefined, `En el modo graffiti, ${by("arrastrá el dedo", "arrastrá con el mouse", "arrastrá con el mouse (el joystick no pinta)")} sobre una pared o el piso cerca tuyo (adentro del cubo amarillo) y soltá. Con un trazo alcanza. Cada color es una lata que se gasta.`),
    ],
  },
  // --- The fly: your menu (tap your skater twice), and using it ------------------------------
  {
    id: "m1-chat",
    giver: "mosca",
    name: "Hablale al park",
    description: "Abrir tu menú y escribir en el chat.",
    offer: [
      `Eh, vos, el nuevo. ¿Ya viste tu menú? ${OPEN_MENU} y se abre. Ahí tenés todo a mano.`,
      "De izquierda a derecha: caminar, el aerosol, las competencias, el play para grabar clips, la cámara de fotos, la percha con tu ropa y tus tablas, tu crew, el micrófono y el chat.",
      "Arranquemos por saludar: abrí tu menú y escribí algo en el chat.",
    ],
    done: ["¡Bzzz! Ya te leyeron todos. Ojo con lo que decís, que yo me entero de todo."],
    rewardText: "$5",
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", `${OPEN_MENU}: alrededor se abre tu menú.`),
      did("chat", "Escribí en el chat", "chat", "chat", `En tu menú, el globito es el chat${by("", " (o apretá T)", "")}: escribí algo y mandalo. Necesitás estar en línea.`),
    ],
  },
  {
    id: "m2-tabla",
    giver: "mosca",
    name: "Tu tabla",
    description: "Personalizar tu tabla desde la percha.",
    offer: [
      "Ahora hacete una tabla con onda, que la de fábrica no la quiere nadie.",
      `Abrí tu menú, ${press} la percha y entrá a Tablas. Con el lápiz la editás: pintala como quieras y guardala.`,
    ],
    done: ["Uh, qué linda. Los demás la ven cuando patinás, y si te chusmean la ven de cerca."],
    rewardText: "$5",
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", `${OPEN_MENU} para abrir tu menú.`),
      did("shop", `${PRESS} la percha`, "shop", "shop", "En tu menú, la percha abre tus cosas: ropa y tablas."),
      did("board", "Editá tu tabla y guardala", "boardSave", undefined, `En la percha, entrá a Tablas, ${press} el lápiz de tu tabla, pintala y guardala.`),
    ],
  },
  {
    id: "m3-comp",
    giver: "mosca",
    name: "A competir",
    description: "Arrancar una competencia (con gente en línea).",
    offer: [
      "La última: medite con los demás. En tu menú está la copa: ahí arrancás una competencia.",
      "Necesitás gente en línea para que alguien se sume. Ganando sumás prestigio y subís de nivel, que se ve al lado de tu nombre.",
      `Y un dato: si ${other}, lo podés desafiar a un duelo o chusmear su progreso: su tabla, su nivel, sus logros y sus placas.`,
    ],
    done: [
      "¡Bzzz! Eso es competir.",
      "Y no te olvides de filmarte con el play cuando te salga algo zarpado: lo recortás y lo compartís, que se entere todo el mundo.",
    ],
    rewardText: "$10",
    objectives: [did("comp", "Arrancá una competencia", "comp", "comp", `En tu menú, ${press} la copa y elegí un modo. Tiene que haber otros jugadores en línea para que se sumen.`)],
  },
  // --- The pigeon: cameras -------------------------------------------------------------
  {
    id: "p1-camara",
    giver: "paloma",
    name: "Otra mirada",
    description: "Cambiar la cámara.",
    offer: [
      "Gru gru. Yo veo todo desde arriba, ¿sabés? Vos también podés.",
      `${by("Arriba a la derecha, debajo de la pausa, está el botón de la cámara.", "Arriba a la derecha, debajo de la pausa, está el botón de la cámara. También la cambiás con la V.", "La cámara se cambia con %camera%.")} Probala y mirá el park de otra forma.`,
    ],
    done: [
      `Gru. Ahora ves como una paloma. Volvé a la otra cuando quieras, ${by("desde el mismo botón", "desde el mismo botón o con la V", "con %camera%")}.`,
      `Y un truco de paloma vieja: si la cámara te queda torcida, ${by("hacé doble tap al lado de tu personaje o al lado del stick de movimiento (en cualquier lado menos la zona de los trucos)", "apretá R (o hacé doble click al lado de tu personaje)", "apretá %recenter%")} y se pone otra vez detrás tuyo.`,
    ],
    rewardText: "$5",
    objectives: [
      did("camera", "Cambiá la cámara", "camera", "camera", `${by("Arriba a la derecha, el botón de abajo de la pausa.", "Apretá V, o hacé click arriba a la derecha en el botón de abajo de la pausa.", "Apretá %camera%.")}`),
    ],
  },
  {
    id: "p2-foto",
    giver: "paloma",
    name: "Sonría",
    description: "Sacar una foto en el modo foto.",
    offer: [
      "Gru gru. Ahora que ves como paloma, sacale una foto al park. O a vos.",
      `${by("Tocá la cámara de fotos, arriba a la derecha", "Hacé click en la cámara de fotos, arriba a la derecha", "Apretá el stick izquierdo (L3)")}: entrás al modo foto. Ahí el park se queda quieto, movés la cámara como quieras y sacás con ${by("el botón redondo", "el botón redondo", "A")}.`,
    ],
    done: [
      "Gru. Linda foto. La podés bajar o compartir, y si le ponés el marco de polaroid queda más linda todavía.",
    ],
    rewardText: "$5",
    objectives: [
      did("photo", "Entrá al modo foto", "photo", "photo", `${by("Tocá la cámara de fotos, arriba a la derecha (también está en tu menú).", "Hacé click en la cámara de fotos, arriba a la derecha (también está en tu menú).", "Apretá el stick izquierdo (L3).")}`),
      did("shot", "Sacá una foto", "photoShot", "photo", `Encuadrá y ${by("tocá el botón redondo de abajo", "hacé click en el botón redondo de abajo", "apretá A")}.`),
    ],
  },
];

export const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
