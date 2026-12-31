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

const isGrind = (name: string) => /[Gg]rind|slide|Stall|Invert|Rock and Roll|Disaster|Blunt/.test(name);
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
/** These, in this order (others may come between). */
const inOrder = (c: BankedCombo, wanted: readonly ((name: string) => boolean)[]): boolean => {
  let k = 0;
  for (const n of c.names) if (k < wanted.length && wanted[k]!(n)) k++;
  return k === wanted.length;
};
const isTrick = (n: string) => !isGrind(n) && !isManual(n);
/** A trick, a manual (either) and a trick, in one combo. */
export const manualLine = (c: BankedCombo): boolean => inOrder(c, [isTrick, isManual, isTrick]);
/** A trick, a grind or a slide (not a stall) and a trick, in one combo. */
export const grindLine = (c: BankedCombo): boolean => inOrder(c, [isTrick, (n) => /[Gg]rind|slide/.test(n), isTrick]);

/** The one that starts by itself: the first tricks, and your menu. */
export const FIRST_QUEST = "c1-ollie";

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
    description: L("Shove-it y kickflip.", "Shove-it and kickflip."),
    offer: english
      ? ["Now some flat tricks, the classics.", "Give me a shove-it and a kickflip. Landed, ok? If you fall it doesn't count."]
      : ["Ahora trucos en el flat, los de toda la vida.", "Clavame un shove-it y un kickflip. Aterrizados, eh: si te caés no cuenta."],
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
    ],
  },
  {
    id: "t3-manual",
    giver: "christian",
    name: "Manual",
    description: L("Un truco, un manual y otro truco, sin cortar.", "A trick, a manual and another trick, all in one go."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      how(bankedCombo("line", L("Truco + manual + truco", "Trick + manual + trick"), manualLine), {
        text: L(
          `Tirá un truco y caé en manual (${slide} para abajo y mantené). Equilibrá, salí con otro truco y seguí andando: el combo se cuenta cuando rodás limpio.`,
          `Do a trick and land in a manual (${slide} down and hold). Keep your balance, pop out with another trick and ride away: the combo counts once you roll clean.`,
        ),
        moves: [KICKFLIP, MANUAL, OLLIE],
      }),
    ],
  },
  {
    id: "t4-grind",
    giver: "christian",
    name: "Grind",
    description: L("Un truco, un grind y otro truco, sin cortar.", "A trick, a grind and another trick, all in one go."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      how(at(bankedCombo("line", L("Truco + grind + truco", "Trick + grind + trick"), grindLine), lineMid((l) => l === "barra-circular")), {
        text: L(
          `En cualquier baranda o borde (la flecha te lleva a una): saltá con un truco (el ollie vale) y en el aire ${hook}. Antes de que se termine, salí con otro truco y caé rodando. Un slide también sirve.`,
          `On any rail or ledge (the arrow takes you to one): pop a trick (an ollie counts) and in the air ${hook}. Before it ends, pop out with another trick and roll away. A slide works too.`,
        ),
        moves: [OLLIE, TAP, OLLIE],
      }),
    ],
  },
  {
    id: "m1-chat",
    giver: "christian",
    name: L("Saludá al park", "Say hi to the park"),
    description: L("Abrir tu menú y saludar en el chat.", "Open your menu and say hi in the chat."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", L(`${OPEN_MENU}: alrededor se abre tu menú.`, `${OPEN_MENU}: your menu opens around you.`)),
      did("chat", L("Saludá en el chat", "Say hi in the chat"), "chat", "chat", L(`En tu menú, el globito es el chat${by("", " (o apretá T)", "")}: escribí un saludo y mandalo.`, `In your menu, the speech bubble is the chat${by("", " (or press T)", "")}: write a hello and send it.`)),
    ],
  },
  {
    id: "t5-clip",
    giver: "christian",
    name: L("Tu primer clip", "Your first clip"),
    description: L("Filmar un clip y compartirlo.", "Film a clip and share it."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      did("clip", L("Filmá un clip", "Film a clip"), "clip", "clip", L(`${OPEN_MENU} y ${press} la filmadora. Patiná y, cuando tengas lo tuyo, ${by("tocá el botón naranja de la derecha", "hacé click en el botón naranja de la derecha", "volvé a tu menú y elegí el cuadrado")} para terminar.`, `${OPEN_MENU} and ${press} the video camera. Skate and, once you've got it, ${by("tap the orange button on the right", "click the orange button on the right", "go back to your menu and pick the square")} to stop.`)),
      did("share", L("Compartilo o bajalo", "Share it or download it"), "clipShare", "clip", L("Con el clip listo: recortalo si querés, seguí, y compartilo o descargalo. Si lo descartaste, filmá otro.", "With the clip ready: trim it if you like, go on, and share it or download it. If you threw it away, film another.")),
    ],
  },
  // --- Christian, once the tutorial's over: his board -----------------------------------------
  // (what they all say is in npc.ts; these start on their own as you talk to them)
  {
    id: "c4-combos",
    giver: "christian",
    name: L("Pura cepa", "The real deal"),
    description: L("Un combo de más de 10.000 en el bowl pro.", "A combo over 10,000 in the pro bowl."),
    offer: [],
    done: [],
    rewardText: L("la tabla de Christian", "Christian's board"),
    payOnTalk: true,
    objectives: [
      how(at(bankedCombo("pro", L("Un combo de más de 10.000 en el bowl pro", "A combo over 10,000 in the pro bowl"), (c, s) => c.points > 10_000 && inPolygon(PRO, s.x, s.y)), centreOf(PRO)), {
        text: L("Cada truco distinto suma al multiplicador y los grinds y manuals largos suman por segundo. No repitas: el mismo truco vale la mitad cada vez.", "Every different trick adds to the multiplier, and long grinds and manuals add up by the second. Don't repeat: the same trick is worth half each time."),
      }),
    ],
  },
  // --- The rat at the back: your board first, then the walls -------------------------------------
  {
    id: "m2-tabla",
    giver: "rata",
    name: L("Probá el marcador", "Try the marker"),
    description: L("Dibujar tu tabla con el marcador.", "Draw on your board with the marker."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", L(`${OPEN_MENU} para abrir tu menú.`, `${OPEN_MENU} to open your menu.`)),
      did("shop", L(`${PRESS} la percha`, `${PRESS} the hanger`), "shop", "shop", L("En tu menú, la percha abre tus cosas: ropa y tablas.", "In your menu, the hanger opens your stuff: clothes and boards.")),
      did("board", L("Dibujá tu tabla con el marcador", "Draw on your board with the marker"), "boardDraw", "board", L(`En la percha, ${press} la tabla, después el lápiz, y dibujá encima con el marcador. Se guarda solo.`, `In the hanger, ${press} the board, then the pencil, and draw on it with the marker. It saves itself.`)),
    ],
  },
  {
    id: "r1-graffiti",
    giver: "rata",
    name: L("Tu primer graffiti", "Your first graffiti"),
    description: L("Pintar algo en el park.", "Paint something in the park."),
    offer: [],
    done: [],
    rewardText: L("una lata del color que quieras", "a can in any colour you like"),
    payOnTalk: true,
    objectives: [
      did("menu", OPEN_STEP, "menu", "skater", L(`${OPEN_MENU}: se abre un menú alrededor.`, `${OPEN_MENU}: a menu opens around you.`)),
      did("open", L("Elegí el aerosol", "Pick the spray can"), "graffiti", "graffiti", L(`En el menú de tu skater, ${press} la lata de aerosol: entrás al modo graffiti.`, `In your skater's menu, ${press} the spray can: you're in graffiti mode.`)),
      did("paint", L("Pintá algo", "Paint something"), "paint", undefined, L(`En el modo graffiti, ${by("arrastrá el dedo", "arrastrá con el mouse", "arrastrá con el mouse (el joystick no pinta)")} sobre una pared o el piso cerca tuyo (adentro del cubo amarillo) y soltá. Con un trazo alcanza. Cada color es una lata que se gasta.`, `In graffiti mode, ${by("drag your finger", "drag with the mouse", "drag with the mouse (the controller can't paint)")} over a wall or the ground near you (inside the yellow cube) and let go. One stroke is enough. Every colour is a can that runs out.`)),
    ],
  },
  // --- The pigeon: cameras -------------------------------------------------------------
  {
    id: "p1-camara",
    giver: "paloma",
    name: L("Otra mirada", "Another view"),
    description: L("Cambiar la cámara.", "Change the camera."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      did("camera", L("Cambiá la cámara", "Change the camera"), "camera", "camera", L(by("Arriba a la derecha, el botón de abajo de la pausa.", "Apretá V, o hacé click arriba a la derecha en el botón de abajo de la pausa.", "Apretá %camera%."), by("Top right, the button below the pause.", "Press V, or click the button below the pause, top right.", "Press %camera%."))),
    ],
  },
  {
    id: "p2-foto",
    giver: "paloma",
    name: L("Una foto con la Paloma", "A photo with the Pigeon"),
    description: L("Sacar una foto y compartirla.", "Take a photo and share it."),
    offer: [],
    done: [],
    rewardText: "$5",
    objectives: [
      did("photo", L("Entrá al modo foto", "Open photo mode"), "photo", "photo", L(by("Tocá la cámara de fotos, arriba a la derecha (también está en tu menú).", "Hacé click en la cámara de fotos, arriba a la derecha (también está en tu menú).", "Apretá el stick izquierdo (L3)."), by("Tap the photo camera, top right (it's in your menu too).", "Click the photo camera, top right (it's in your menu too).", "Press the left stick (L3)."))),
      did("shot", L("Sacate una foto con la Paloma", "Take a photo with the Pigeon"), "photoShot", "photo", L(`El park se queda quieto y la cámara es tuya. Encuadrá y ${by("tocá el botón redondo de abajo", "hacé click en el botón redondo de abajo", "apretá A")}.`, `The park stands still and the camera is yours. Frame it and ${by("tap the round button below", "click the round button below", "press A")}.`)),
      did("share", L("Compartila o bajala", "Share it or download it"), "photoShare", "photo", L("Con la foto en pantalla, compartila o descargala. Si la descartaste, sacá otra.", "With the photo on screen, share it or download it. If you threw it away, take another.")),
    ],
  },
];

export const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
