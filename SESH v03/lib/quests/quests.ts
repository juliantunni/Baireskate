import { trickFamily } from "../skate/score";
import { PILETON_BAJO, PIRAMIDE } from "../skate/maps/villa-luro-shapes";
import { slopeAt, terrainAt } from "../skate/world";
import type { BankedCombo, ObjectiveDef, QuestDef, QuestInput, QuestMarker } from "./types";

/**
 * The first quests: the Profe teaches the game, one thing at a time. Each
 * objective watches what really happens (the physics' events, where you are,
 * the combos you bank). To add a quest: write it here (its objectives, what the
 * Profe says) and its reward in rewards.ts; nothing else changes.
 */

type Pt = { x: number; y: number };

function inPolygon(poly: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const near = (m: QuestMarker, x: number, y: number) => Math.hypot(x - m.x, y - m.y) <= m.r;
const isGrind = (name: string) => /Grind|slide|Stall|Invert|Rock and Roll/.test(name);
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

/** A banked combo that passes `test`. */
const bankedCombo = (id: string, label: string, test: (c: BankedCombo) => boolean): ObjectiveDef => once(id, label, (input) => input.kind === "bank" && test(input.combo));

// --- Places ------------------------------------------------------------------------

/** Round the principiante bank (the inclined plane by the entrance): its four sides. */
const LAP: readonly QuestMarker[] = [
  { x: 1068, y: 32, r: 20 },
  { x: 1140, y: 280, r: 20 },
  { x: 1068, y: 432, r: 20 },
  { x: 982, y: 232, r: 20 },
];
const LAP_SECONDS = 40;
/** The stairs down into the piletón alto: popping from the deck at their top, landing at their foot. */
const STAIR_TOP = { x0: 975, x1: 1008, y0: 42, y1: 102 };
const STAIR_LANDING: QuestMarker = { x: 902, y: 72, r: 16 };

const popAtStairs = (input: QuestInput, mem: Record<string, unknown>) => {
  if (input.kind !== "event") return;
  const { e, s } = input;
  if (e.type === "pop" && s.x >= STAIR_TOP.x0 && s.x <= STAIR_TOP.x1 && s.y >= STAIR_TOP.y0 && s.y <= STAIR_TOP.y1 && s.z > -2) mem.popped = s.time;
  if (e.type === "bail") mem.popped = undefined;
};
const downTheStairs = (input: QuestInput, mem: Record<string, unknown>): boolean => {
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
      once("push", "Empujá para arrancar", (i) => i.kind === "step" && i.s.mode === "ride" && i.s.speed > 45),
      {
        id: "turn",
        label: "Doblá para los dos lados",
        goal: 1,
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
      once("brake", "Frená hasta parar (stick izquierdo para atrás)", (i, mem) => {
        if (i.kind !== "step" || i.s.mode !== "ride") return false;
        // Braking from a decent roll down to a stop.
        if (!i.s.braking) mem.from = undefined;
        else if (mem.from === undefined && i.s.speed > 30) mem.from = i.s.speed;
        return i.s.braking && mem.from !== undefined && i.s.speed < 8;
      }),
      {
        id: "lap",
        label: `Vuelta al plano principiante en menos de ${LAP_SECONDS} s`,
        goal: 1,
        markers: LAP,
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
      seconds(
        "carve",
        "Carveá adentro del piletón principiante",
        3,
        ({ s }) =>
          s.mode === "ride" &&
          s.speed > 40 &&
          inPolygon(PILETON_BAJO, s.x, s.y) &&
          terrainAt(s.x, s.y) < -3 &&
          Math.hypot(slopeAt(s.x, s.y).x, slopeAt(s.x, s.y).y) > 0.08,
      ),
    ],
  },
  {
    id: "q2-ollie-manuals",
    name: "Ollie y manuals",
    description: "Ollie por las escaleras del piletón alto y manuals en la pirámide.",
    offer: [
      "Ahora a volar un poco. ¿Viste las escaleras que bajan al piletón alto?",
      "Tirá un ollie desde arriba y caé abajo, en la zona que te marco. Limpito.",
      "Después andá a la pirámide y haceme un manual y un nose manual arriba: stick derecho a fondo abajo, y a fondo arriba.",
    ],
    done: ["Mirá vos, ya volás y todo. Esto se pone lindo."],
    rewardText: "$10",
    objectives: [
      once("stairs", "Ollie bajando las escaleras", downTheStairs),
      once(
        "landing",
        "Caé en la zona marcada",
        (input, mem) => {
          const down = downTheStairs(input, mem);
          return down && input.kind === "event" && near(STAIR_LANDING, input.s.x, input.s.y);
        },
        [STAIR_LANDING],
      ),
      once("manual", "Manual en la pirámide (1 s)", (i) => i.kind === "step" && !!i.s.manual && !i.s.manual.nose && i.s.manual.time >= 1 && inPolygon(PIRAMIDE, i.s.x, i.s.y)),
      once("nose", "Nose manual en la pirámide (1 s)", (i) => i.kind === "step" && !!i.s.manual && i.s.manual.nose && i.s.manual.time >= 1 && inPolygon(PIRAMIDE, i.s.x, i.s.y)),
    ],
  },
  {
    id: "q3-primeros-trucos",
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
      bankedCombo("combo", "Una línea con tres trucos distintos (x3)", (c) => c.multiplier >= 3),
    ],
  },
  {
    id: "q4-grinds",
    name: "Grinds",
    description: "Deslizar en un rail o un borde, aguantarlo y salir parado.",
    offer: [
      "Hora de sacar chispas. Buscá un rail o un borde y engancháte: stick derecho apretado justo al tocarlo.",
      "Aguantalo un par de segundos, equilibrando con el stick izquierdo.",
      "Y salí parado, eh. Nada de terminar de cara contra el piso.",
    ],
    done: ["¡Escuchaste ese ruidito? Eso es música, loco."],
    rewardText: "$20",
    objectives: [
      once("grind", "Grindeá o slideá un rail o un borde", (i) => i.kind === "event" && i.e.type === "grindStart" && i.e.style !== "stall"),
      once("hold", "Aguantá un grind 2 segundos", (i) => i.kind === "step" && !!i.s.grind && i.s.grind.style !== "stall" && i.s.grind.time >= 2),
      once("exit", "Salí del grind y caé parado", (input, mem) => {
        if (input.kind !== "event") return false;
        const { e, s } = input;
        if (e.type === "grindStart") mem.style = e.style;
        if (e.type === "grindEnd" && mem.style !== "stall") mem.left = s.time;
        if (e.type === "bail") mem.left = undefined;
        return e.type === "land" && typeof mem.left === "number" && s.time - mem.left < 2.5;
      }),
    ],
  },
  {
    id: "q5-combos",
    name: "Combos",
    description: "Líneas largas: trucos, grinds y manuals encadenados.",
    offer: [
      "Última lección, y la más importante: los combos.",
      "Encadená trucos distintos, metele grinds o manuals en el medio y aterrizá una línea de 5.000 puntos.",
      "Si la sacás, te regalo una tabla. La mía, más o menos.",
    ],
    done: ["Listo, ya no tengo nada más para enseñarte. La tabla es tuya: está en Tunear tabla. Ahora andá y rompela."],
    rewardText: "una tabla nueva",
    objectives: [
      bankedCombo("chain", "Una línea con tres trucos distintos", (c) => tricksIn(c).size >= 3),
      bankedCombo("mix", "Una línea con trucos y un grind o un manual", (c) => tricksIn(c).size >= 1 && c.names.some((n) => isGrind(n) || isManual(n))),
      bankedCombo("score", "Una línea de 5.000 puntos o más", (c) => c.points >= 5000),
    ],
  },
];

export const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
