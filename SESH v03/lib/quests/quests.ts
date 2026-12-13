import { trickFamily } from "../skate/score";
import { ORIGIN as O, PILETON_BAJO, PIRAMIDE } from "../skate/maps/villa-luro";
import { slopeAt, terrainAt } from "../skate/world";
import type { BankedCombo, ObjectiveDef, QuestAction, QuestDef, QuestHighlight, QuestInput, QuestMarker, StickMove, Tip } from "./types";

/**
 * The first quests: Christian teaches the game, one thing at a time. Each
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

const near = (m: QuestMarker, x: number, y: number) => Math.hypot(x - m.x, y - m.y) <= m.r;
const isGrind = (name: string) => /Grind|slide|Stall|Invert|Rock and Roll|Disaster|Blunt/.test(name);
const isManual = (name: string) => /Manual/.test(name);
const tricksIn = (c: BankedCombo) => new Set(c.names.filter((n) => !isGrind(n) && !isManual(n)).map(trickFamily));
const secs = (goal: number) => (p: number) => `${p.toFixed(1).replace(".", ",")} / ${goal} s`;

/** Something to do once: `done` says when it happened. */
function once(id: string, label: string, done: (input: QuestInput, mem: Record<string, unknown>) => boolean, markers?: readonly QuestMarker[]): ObjectiveDef {
  return { id, label, goal: 1, markers, update: (input, progress, mem) => (progress >= 1 || done(input, mem) ? 1 : 0) };
}

/** Seconds spent doing something (added up, step by step). */
function seconds(id: string, label: string, goal: number, doing: (input: Extract<QuestInput, { kind: "step" }>) => boolean): ObjectiveDef {
  return {
    id,
    label,
    goal,
    format: secs(goal),
    update: (input, progress) => (input.kind === "step" && doing(input) ? Math.min(goal, progress + input.dt) : progress),
  };
}

/** Something done on screen (the HUD reports it), with what to touch for it pulsing. */
const did = (id: string, label: string, action: QuestAction, highlight: QuestHighlight | undefined, text: string): ObjectiveDef => ({
  ...once(id, label, (input) => input.kind === "action" && input.action === action),
  highlight,
  tip: { text },
});

/** A banked combo that passes `test`. */
const bankedCombo = (id: string, label: string, test: (c: BankedCombo) => boolean): ObjectiveDef => once(id, label, (input) => input.kind === "bank" && test(input.combo));

/** An objective with how to do it. */
const how = (o: ObjectiveDef, tip: Tip): ObjectiveDef => ({ ...o, tip });

// The stick moves, drawn in the HUD (x right, y down).
const DIAG = 0.72;
const OLLIE: StickMove = { stick: "der", path: [[0, 0], [0, -1]], label: "Ollie" };
const KICKFLIP: StickMove = { stick: "der", path: [[0, 0], [-DIAG, -DIAG]], label: "Kickflip" };
const HEELFLIP: StickMove = { stick: "der", path: [[0, 0], [DIAG, -DIAG]], label: "Heelflip" };
const TRE: StickMove = { stick: "der", path: [[0, 0], [0, 1], [-1, 0], [0, -1]], label: "360 Flip" };
const MANUAL: StickMove = { stick: "der", path: [[0, 0], [0, 1]], hold: true, label: "Manual" };
const NOSE_MANUAL: StickMove = { stick: "der", path: [[0, 0], [0, -1]], hold: true, label: "Nose manual" };
const TAP: StickMove = { stick: "der", path: [[0, 0]], tap: true, label: "Tocá" };
const LEFT: StickMove = { stick: "izq", path: [[0, 0], [-1, 0]], label: "Izquierda" };
const RIGHT: StickMove = { stick: "izq", path: [[0, 0], [1, 0]], label: "Derecha" };
const BRAKE: StickMove = { stick: "izq", path: [[0, 0], [0, 1]], hold: true, label: "Frenar" };
const BALANCE: StickMove = { stick: "izq", path: [[-0.6, 0], [0.6, 0]], label: "Equilibrio" };

// --- Places ------------------------------------------------------------------------

/** Round the principiante bank (the inclined plane by the entrance): its four sides. */
const LAP: readonly QuestMarker[] = [
  { x: 1068 + O, y: 32 + O, r: 20 },
  { x: 1140 + O, y: 280 + O, r: 20 },
  { x: 1068 + O, y: 432 + O, r: 20 },
  { x: 982 + O, y: 232 + O, r: 20 },
];
const LAP_SECONDS = 40;
/** The stairs down into the piletón alto: popping from the deck at their top, landing at their foot. */
const STAIR_TOP = { x0: 975 + O, x1: 1008 + O, y0: 42 + O, y1: 102 + O };
/** Where to land: the floor at the foot of the stairs, wide enough for a normal ollie at any speed. */
const STAIR_LANDING: QuestMarker = { x: 876 + O, y: 72 + O, r: 45 };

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

// --- The quests --------------------------------------------------------------------

export const QUESTS: readonly QuestDef[] = [
  {
    id: "q1-primeros-pasos",
    giver: "christian",
    name: "Primeros pasos",
    description: "Arrancar, doblar, frenar y moverse por la zona principiante.",
    offer: [
      "Arranquemos por lo básico, que sin eso no hay truco que valga.",
      "Empujá, doblá para los dos lados y frená. Después dale una vuelta al plano principiante en menos de 40 segundos.",
      "Y para cerrar, carveame un rato adentro del piletón. Suelto, sin miedo.",
    ],
    done: ["¡Eso! Ya tenés las patas para patinar. Tomá, para la birra… digo, para la pintura."],
    rewardText: "$5",
    objectives: [
      how(once("push", "Empujá para arrancar", (i) => i.kind === "step" && i.s.mode === "ride" && i.s.speed > 45), {
        text: "Para empujar, tocá la zona derecha de la pantalla, varias veces seguidas. Cuanto más rápido tocás, más velocidad.",
        keys: "W o click derecho",
        moves: [TAP],
      }),
      {
        id: "turn",
        label: "Doblá para los dos lados",
        goal: 1,
        tip: { text: "Para doblar, llevá el stick izquierdo para el costado mientras rodás.", keys: "A / D", moves: [LEFT, RIGHT] },
        update: (input, progress, mem) => {
          if (progress >= 1 || input.kind !== "step") return progress;
          const { s } = input;
          const last = mem.heading as number | undefined;
          mem.heading = s.heading;
          if (last === undefined || s.mode !== "ride" || s.speed < 15) return 0;
          const d = Math.atan2(Math.sin(s.heading - last), Math.cos(s.heading - last));
          if (d > 0) mem.left = ((mem.left as number) ?? 0) + d;
          else mem.right = ((mem.right as number) ?? 0) - d;
          return ((mem.left as number) ?? 0) > Math.PI / 2 && ((mem.right as number) ?? 0) > Math.PI / 2 ? 1 : 0;
        },
      },
      how(once("brake", "Frená hasta parar", (i, mem) => {
        if (i.kind !== "step" || i.s.mode !== "ride") return false;
        // Braking from a decent roll down to a stop.
        if (!i.s.braking) mem.from = undefined;
        else if (mem.from === undefined && i.s.speed > 30) mem.from = i.s.speed;
        return i.s.braking && mem.from !== undefined && i.s.speed < 8;
      }), { text: "Para frenar, tirá el stick izquierdo para atrás y mantenelo hasta quedar quieto.", keys: "S", moves: [BRAKE] }),
      {
        id: "lap",
        label: `Vuelta al plano en menos de ${LAP_SECONDS} s`,
        goal: 1,
        markers: LAP,
        tip: { text: "Pasá por los cuatro aros amarillos que rodean el plano inclinado, sin frenar. Tenés 40 segundos para todos." },
        update: (input, progress, mem) => {
          if (progress >= 1 || input.kind !== "step") return progress;
          const { s } = input;
          const seen = (mem.seen as Record<number, number>) ?? {};
          mem.seen = seen;
          LAP.forEach((m, i) => {
            if (near(m, s.x, s.y)) seen[i] = s.time;
          });
          const times = Object.values(seen);
          return times.length === LAP.length && Math.max(...times) - Math.min(...times) <= LAP_SECONDS ? 1 : 0;
        },
      },
      how(seconds(
        "carve",
        "Carveá adentro del piletón bajo",
        3,
        ({ s }) =>
          s.mode === "ride" &&
          s.speed > 40 &&
          inPolygon(PILETON_BAJO, s.x, s.y) &&
          terrainAt(s.x, s.y) < -3 &&
          Math.hypot(slopeAt(s.x, s.y).x, slopeAt(s.x, s.y).y) > 0.08,
      ), { text: "Metete en el piletón con velocidad y andá por las paredes inclinadas, doblando suave con el stick izquierdo. Cuenta el tiempo que pasás arriba de las paredes.", keys: "A / D", moves: [LEFT, RIGHT] }),
    ],
  },
  {
    id: "q2-ollie-manuals",
    giver: "christian",
    name: "Ollie y manuals",
    description: "Ollie por las escaleras del piletón alto y manuals en la pirámide.",
    offer: [
      "Ahora a volar un poco. ¿Viste las escaleras que bajan al piletón alto?",
      "Tirá un ollie desde arriba y caé abajo, en la zona que te marco. Limpito.",
      "Después andá a la pirámide y haceme un manual y un nose manual arriba: en la zona derecha, deslizá para abajo y mantené el dedo; y para arriba.",
    ],
    done: ["Mirá vos, ya volás y todo. Esto se pone lindo."],
    rewardText: "$10",
    objectives: [
      how(once("stairs", "Ollie bajando las escaleras", downTheStairs), {
        text: "El ollie: en la zona derecha, deslizá el dedo para arriba de un tirón y soltá. Saltá justo antes del primer escalón.",
        keys: "click izq. y arrastrá para arriba",
        moves: [OLLIE],
      }),
      how(once(
        "landing",
        "Caé en la zona marcada",
        (input, mem) => {
          const down = downTheStairs(input, mem);
          return down && input.kind === "event" && near(STAIR_LANDING, input.s.x, input.s.y);
        },
        [STAIR_LANDING],
      ), { text: "Andá a velocidad media: ni muy lento ni a fondo. Caé con la tabla derecha adentro del aro amarillo." }),
      how(once("manual", "Manual en la pirámide (1 s)", (i) => i.kind === "step" && !!i.s.manual && !i.s.manual.nose && i.s.manual.time >= 1 && inPolygon(PIRAMIDE, i.s.x, i.s.y)), {
        text: "Manual: en la zona derecha, deslizá para abajo y dejá el dedo apoyado. Para no caerte, corregí moviéndolo un poco arriba o abajo.",
        keys: "click izq. y arrastrá para abajo, mantené",
        moves: [MANUAL],
      }),
      how(once("nose", "Nose manual en la pirámide (1 s)", (i) => i.kind === "step" && !!i.s.manual && i.s.manual.nose && i.s.manual.time >= 1 && inPolygon(PIRAMIDE, i.s.x, i.s.y)), {
        text: "Nose manual: lo mismo, pero deslizando para arriba y dejando el dedo apoyado.",
        keys: "click izq. y arrastrá para arriba, mantené",
        moves: [NOSE_MANUAL],
      }),
    ],
  },
  {
    id: "q3-primeros-trucos",
    giver: "christian",
    name: "Primeros trucos",
    description: "Flips distintos y una primera combinación.",
    offer: [
      "Bueno, a lo que vinimos: trucos.",
      "Clavame tres flips distintos, bien aterrizados. Kickflip, heelflip, el que te salga.",
      "Y después juntá tres trucos distintos en una misma línea, sin caerte.",
    ],
    done: ["¡Uh, qué lindo flip! Ya me estás haciendo quedar mal."],
    rewardText: "$10",
    objectives: [
      {
        id: "flips",
        label: "Tres flips distintos (aterrizados)",
        goal: 3,
        tip: {
          text: "Los flips son como el ollie, pero deslizás en diagonal: arriba a la izquierda es kickflip, arriba a la derecha heelflip. Para el 360 flip, arrancá abajo y subí dando la vuelta por la izquierda.",
          keys: "click izq. y arrastrá en diagonal",
          moves: [KICKFLIP, HEELFLIP, TRE],
        },
        update: (input, progress, mem) => {
          if (input.kind !== "event") return progress;
          const { e } = input;
          const pending = (mem.pending as Set<string>) ?? new Set<string>();
          const landed = (mem.landed as Set<string>) ?? new Set<string>();
          mem.pending = pending;
          mem.landed = landed;
          if (e.type === "trick" && /flip/i.test(e.trick.name)) pending.add(trickFamily(e.trick.name));
          if (e.type === "bail") pending.clear();
          if (e.type === "land") {
            pending.forEach((f) => landed.add(f));
            pending.clear();
          }
          return Math.max(progress, Math.min(3, landed.size));
        },
      },
      how(bankedCombo("combo", "Una línea con tres trucos distintos (x3)", (c) => c.multiplier >= 3), {
        text: "Una línea: hacé un truco, caé y antes de medio segundo tirá otro distinto. Repetir el mismo no suma. Para cerrar, rodá limpio un ratito.",
        moves: [OLLIE, KICKFLIP, HEELFLIP],
      }),
    ],
  },
  {
    id: "q4-grinds",
    giver: "christian",
    name: "Grinds",
    description: "Deslizar en un rail o un borde, aguantarlo y salir parado.",
    offer: [
      "Hora de sacar chispas. Buscá un rail o un borde y engancháte: tocá la zona derecha justo cuando caés sobre él.",
      "Aguantalo un par de segundos, equilibrando con el stick izquierdo.",
      "Y salí parado, eh. Nada de terminar de cara contra el piso.",
    ],
    done: ["¡Escuchaste ese ruidito? Eso es música, loco."],
    rewardText: "$20",
    objectives: [
      how(once("grind", "Grindeá o slideá un rail o un borde", (i) => i.kind === "event" && i.e.type === "grindStart" && i.e.style !== "stall"), {
        text: "Saltá con un ollie hacia el rail y, en el aire, tocá la zona derecha: cuando la tabla llega al rail se engancha sola y sigue deslizando sin que tengas que mantener nada. Lo mismo arriba de un quarter: tocá al llegar al coping para un stall.",
        keys: "click izq. en el aire",
        moves: [OLLIE, TAP],
      }),
      how(once("hold", "Aguantá un grind 2 segundos", (i) => i.kind === "step" && !!i.s.grind && i.s.grind.style !== "stall" && i.s.grind.time >= 2), {
        text: "Arriba del rail fijate la barrita de equilibrio: corregí con el stick izquierdo para el lado contrario.",
        keys: "A / D",
        moves: [BALANCE],
      }),
      how(once("exit", "Salí del grind y caé parado", (input, mem) => {
        if (input.kind !== "event") return false;
        const { e, s } = input;
        if (e.type === "grindStart") mem.style = e.style;
        if (e.type === "grindEnd" && mem.style !== "stall") mem.left = s.time;
        if (e.type === "bail") mem.left = undefined;
        return e.type === "land" && typeof mem.left === "number" && s.time - mem.left < 2.5;
      }), { text: "Para salir, tirá un ollie desde el rail (deslizá para arriba) o tocá la zona derecha para soltarte, y caé derecho.", keys: "click izq.", moves: [OLLIE, TAP] }),
    ],
  },
  {
    id: "q5-combos",
    giver: "christian",
    name: "Combos",
    description: "Líneas largas: trucos, grinds y manuals encadenados.",
    offer: [
      "Última lección, y la más importante: los combos.",
      "Encadená trucos distintos, metele grinds o manuals en el medio y aterrizá una línea de 5.000 puntos.",
      "Si la sacás, te regalo una tabla. La mía, más o menos.",
    ],
    done: ["Listo, ya no tengo nada más para enseñarte. La tabla es tuya: la ves cuando me pedís Ver tablas. Ahora andá y rompela."],
    rewardText: "una tabla nueva",
    objectives: [
      how(bankedCombo("chain", "Una línea con tres trucos distintos", (c) => tricksIn(c).size >= 3), {
        text: "Encadená tres trucos distintos sin cortar: caé y tirá el siguiente enseguida.",
        moves: [KICKFLIP, HEELFLIP, TRE],
      }),
      how(bankedCombo("mix", "Una línea con trucos y un grind o un manual", (c) => tricksIn(c).size >= 1 && c.names.some((n) => isGrind(n) || isManual(n))), {
        text: "El manual es el pegamento de los combos: caé de un truco directo en manual (deslizá para abajo y mantené) y salí con otro truco.",
        keys: "click izq. y arrastrá para abajo, mantené",
        moves: [KICKFLIP, MANUAL, OLLIE],
      }),
      how(bankedCombo("score", "Una línea de 5.000 puntos o más", (c) => c.points >= 5000), {
        text: "Cada truco distinto suma al multiplicador. Grinds y manuals largos suman puntos por segundo. No repitas: el mismo truco vale la mitad cada vez.",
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
      "Presioná sobre tu personaje y se abre tu menú: ahí está el aerosol. Entrás al modo graffiti y pintás lo que quieras, cerca tuyo.",
      "Mandate algo, aunque sea tu firma. Si lo hacés te regalo una lata del color que quieras.",
    ],
    done: [
      "¡Eso! Ya dejaste tu marca. Tomá, una lata de regalo: elegí el color en el modo graffiti (la lata con el arcoíris).",
      "Cuando se te acabe, la recargás ahí mismo, del mismo color o de otro.",
    ],
    rewardText: "una lata del color que quieras",
    objectives: [
      did("menu", "Tocá sobre tu skater", "menu", "skater", "Presioná sobre tu personaje en la pantalla: se abre un menú alrededor."),
      did("open", "Elegí el aerosol", "graffiti", "graffiti", "En el menú de tu skater, tocá la lata de aerosol: entrás al modo graffiti."),
      did("paint", "Pintá algo", "paint", undefined, "En el modo graffiti, arrastrá el dedo sobre una pared o el piso cerca tuyo (adentro del cubo amarillo) y soltá. Con un trazo alcanza. Cada color es una lata que se gasta."),
    ],
  },
  // --- The fly: the menu round your skater ------------------------------------------
  {
    id: "m1-menu",
    giver: "mosca",
    name: "El menú del skater",
    description: "Abrir el menú tocando a tu personaje.",
    offer: [
      "Eh, vos, el nuevo. ¿Sabías que si presionás sobre tu personaje se abre un menú? Así de fácil.",
      "Ahí tenés el chat de texto para hablarle al park, el micrófono para el chat de voz, las competencias para subir tu prestigio y el aerosol para pintar.",
      "Y el botón de play: filmás un clip de hasta 30 segundos con tu combo y el puntaje en pantalla. Lo recortás y lo compartís directo a WhatsApp o a las stories. Si clavás algo zarpado, que se entere todo el mundo.",
      "Probalo, dale.",
    ],
    done: [
      "¿Viste? Todo a mano. Las competencias te dan prestigio y subís de nivel: se ve al lado de tu nombre.",
      "Y no te olvides de filmarte: cuando te salga ese combo, grabalo con el play y compartilo. Bzzz, yo lo veo seguro.",
    ],
    rewardText: "$10",
    objectives: [did("menu", "Tocá sobre tu skater para abrir el menú", "menu", "skater", "Presioná sobre tu personaje: alrededor aparecen el aerosol, el play para filmar clips, las competencias, el micrófono y el chat.")],
  },
  // --- The pigeon: cameras -------------------------------------------------------------
  {
    id: "p1-camara",
    giver: "paloma",
    name: "Otra mirada",
    description: "Cambiar la cámara.",
    offer: [
      "Gru gru. Yo veo todo desde arriba, ¿sabés? Vos también podés.",
      "Arriba a la derecha, el botón de las tres rayitas: ahí está la cámara. Cambiala y mirá el park de otra forma.",
    ],
    done: [
      "Gru. Ahora ves como una paloma. Volvé a la otra cuando quieras, desde el mismo botón.",
      "Y un truco de paloma vieja: si la cámara te queda torcida, hacé doble tap al lado de tu personaje o al lado del stick de movimiento (en cualquier lado menos la zona de los trucos) y se pone otra vez detrás tuyo.",
    ],
    rewardText: "$5",
    objectives: [
      did("settings", "Abrí los ajustes (☰ arriba a la derecha)", "settings", "burger", "Tocá el botón de las tres rayitas, arriba a la derecha, debajo del engranaje."),
      did("camera", "Cambiá la cámara", "camera", "camera", "En los ajustes, tocá el botón de la cámara."),
    ],
  },
];

export const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
