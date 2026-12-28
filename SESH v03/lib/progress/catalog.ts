import type { StickMove, Tip } from "../quests/types";
import { FLICK, FORWARD, SLIDE, THEN, finger, flick, hook, slide, still, turning } from "../skate/device-words";

/**
 * Every trick there is to learn ("Trucos" in the pause menu, and the count others see when they look you
 * up): the flip tricks and the grabs, the grinds and slides, and the stalls. Each with how it's done. One you've landed
 * (or locked into, a grind or a stall) counts as learned, whatever the stance: a switch kickflip is a
 * kickflip learned.
 */

export type TrickTab = "trucos" | "grinds" | "stalls";
export const TRICK_TABS: readonly { id: TrickTab; label: string }[] = [
  { id: "trucos", label: "Flat y Air" },
  { id: "grinds", label: "Grinds y Slides" },
  { id: "stalls", label: "Stalls" },
];

export interface TrickEntry {
  /** As the game names it (without Switch / Fakie). */
  id: string;
  /** As the list shows it. */
  name: string;
  tab: TrickTab;
  tip: Tip;
}

// The right stick's moves (x right, y down), as the quests draw them.
const D = 0.72;
const der = (label: string, path: readonly (readonly [number, number])[], hold = false): StickMove => ({ stick: "der", path, label, hold });
const izq = (label: string, path: readonly (readonly [number, number])[], hold = false): StickMove => ({ stick: "izq", path, label, hold });
const PUSH_UP: StickMove = izq("Arriba", [[0, 0], [0, -1]], true);
const SPIN: StickMove = izq("Girá", [[-0.8, 0.2], [0, -0.6], [0.8, 0.2]]);
const TAP: StickMove = { stick: "der", path: [[0, 0]], tap: true, label: "Tocá" };

const trick = (id: string, name: string, text: string, moves: readonly StickMove[]): TrickEntry => ({ id, name, tab: "trucos", tip: { text, moves } });

const TRICKS: TrickEntry[] = [
  trick("Ollie", "Ollie", `${FLICK} para arriba de un tirón. Cuanto más lo subís, más alto saltás.`, [der("Ollie", [[0, 0], [0, -1]])]),
  trick("Nollie", "Nollie", `Al revés del ollie: ${flick} para abajo de un tirón y soltá (si lo dejás ahí es un manual). Salta de la punta.`, [der("Nollie", [[0, 0], [0, 1]])]),
  trick("Pop Shuvit", "Shove-it", `${FLICK} a la izquierda. La tabla gira media vuelta abajo tuyo.`, [der("Shove-it", [[0, 0], [-1, 0]])]),
  trick("FS Pop Shuvit", "FS Shove-it", `${FLICK} a la derecha: el shove-it para el otro lado.`, [der("FS Shove-it", [[0, 0], [1, 0]])]),
  trick("Kickflip", "Kickflip", `${FLICK} en diagonal, arriba a la izquierda.`, [der("Kickflip", [[0, 0], [-D, -D]])]),
  trick("Heelflip", "Heelflip", `${FLICK} en diagonal, arriba a la derecha.`, [der("Heelflip", [[0, 0], [D, -D]])]),
  trick("360 Flip", "360 Flip", `${SLIDE} para abajo y subí rodeando por la izquierda hasta arriba.`, [der("360 Flip", [[0, 0], [0, 1], [-1, 0], [0, -1]])]),
  trick("Hardflip", "Hardflip", `${SLIDE} para abajo y subí rodeando por la derecha hasta arriba.`, [der("Hardflip", [[0, 0], [0, 1], [1, 0], [0, -1]])]),
  trick("Inward Heelflip", "Inward Heelflip", `${SLIDE} para abajo, rodeá por la izquierda y seguí hasta arriba a la derecha.`, [der("Inward Heelflip", [[0, 0], [0, 1], [-1, 0], [0, -1], [D, -D]])]),
  trick("Varial Kickflip", "Varial Kickflip", "Arrancá desde la izquierda y subí hasta arriba.", [der("Varial Kickflip", [[0, 0], [-1, 0], [0, -1]])]),
  trick("Varial Heelflip", "Varial Heelflip", "Arrancá desde la derecha y subí hasta arriba.", [der("Varial Heelflip", [[0, 0], [1, 0], [0, -1]])]),
  trick("Nollie Kickflip", "Nollie Kickflip", `Como el kickflip pero al revés: ${flick} en diagonal, abajo a la izquierda, y soltá.`, [der("Nollie Kickflip", [[0, 0], [-D, D]])]),
  trick("Nollie Heelflip", "Nollie Heelflip", `${FLICK} en diagonal, abajo a la derecha, y soltá.`, [der("Nollie Heelflip", [[0, 0], [D, D]])]),
  trick("Nollie 360 Flip", "Nollie 360 Flip", `${SLIDE} para arriba y bajá rodeando por la izquierda hasta abajo.`, [der("Nollie 360 Flip", [[0, 0], [0, -1], [-1, 0], [0, 1]])]),
  trick("Nollie Hardflip", "Nollie Hardflip", `${SLIDE} para arriba y bajá rodeando por la derecha hasta abajo.`, [der("Nollie Hardflip", [[0, 0], [0, -1], [1, 0], [0, 1]])]),
  trick("Nollie Inward Heelflip", "Nollie Inward Heelflip", `${SLIDE} para arriba, rodeá por la izquierda y seguí hasta abajo a la derecha.`, [der("Nollie Inward Heelflip", [[0, 0], [0, -1], [-1, 0], [0, 1], [D, D]])]),
  trick("Nollie Varial Kickflip", "Nollie Varial Kickflip", "Arrancá desde la izquierda y bajá hasta abajo.", [der("Nollie Varial Kickflip", [[0, 0], [-1, 0], [0, 1]])]),
  trick("Nollie Varial Heelflip", "Nollie Varial Heelflip", "Arrancá desde la derecha y bajá hasta abajo.", [der("Nollie Varial Heelflip", [[0, 0], [1, 0], [0, 1]])]),
  trick("BS No Comply 180", "BS No Comply 180", `${FORWARD} (el pie al piso) y un shove-it. Caés de fakie.`, [PUSH_UP, der("Shove-it", [[0, 0], [-1, 0]])]),
  trick("FS No Comply 180", "FS No Comply 180", `${FORWARD} y un FS shove-it.`, [PUSH_UP, der("FS Shove-it", [[0, 0], [1, 0]])]),
  trick("Boneless", "Boneless", `${FORWARD} (el pie al piso) y un ollie: saltás agarrando la tabla.`, [PUSH_UP, der("Ollie", [[0, 0], [0, -1]])]),
  trick("360 Shove-it", "360 Shove-it", "Dos shove-its seguidos en el mismo salto: la tabla da la vuelta entera.", [der("Shove-it", [[0, 0], [-1, 0]]), der("Otra vez", [[0, 0], [-1, 0]])]),
  trick("FS 360 Shove-it", "FS 360 Shove-it", "Dos FS shove-its seguidos en el mismo salto.", [der("FS Shove-it", [[0, 0], [1, 0]]), der("Otra vez", [[0, 0], [1, 0]])]),
  trick("Double Kickflip", "Double Kickflip", "Dos kickflips en el mismo salto: saltá alto y tirá el segundo enseguida.", [der("Kickflip", [[0, 0], [-D, -D]]), der("Otra vez", [[0, 0], [-D, -D]])]),
  trick("Double Heelflip", "Double Heelflip", "Dos heelflips en el mismo salto.", [der("Heelflip", [[0, 0], [D, -D]]), der("Otra vez", [[0, 0], [D, -D]])]),
  trick("Bigspin", "Bigspin", `Un 360 shove-it mientras girás el cuerpo 180 para el mismo lado, ${turning}.`, [der("360 Shove-it", [[0, 0], [-1, 0]]), SPIN]),
  trick("FS Bigspin", "FS Bigspin", "Un FS 360 shove-it girando el cuerpo 180 para el mismo lado.", [der("FS 360 Shove-it", [[0, 0], [1, 0]]), SPIN]),
];

// --- Grabs: a direction held in the air (tricks.ts, GRABS) --------------------------------
const GRAB_ENTRIES: TrickEntry[] = (
  [
    ["Nosegrab", "para arriba", [0, -1]],
    ["Tailgrab", "para abajo", [0, 1]],
    ["Melon", "a la izquierda", [-1, 0]],
    ["Indy", "a la derecha", [1, 0]],
    ["Japan", "en diagonal, arriba a la izquierda", [-D, -D]],
    ["Airwalk", "en diagonal, arriba a la derecha", [D, -D]],
    ["Stalefish", "en diagonal, abajo a la izquierda", [-D, D]],
    ["Benihana", "en diagonal, abajo a la derecha", [D, D]],
  ] as const
).map(([id, where, to]) => trick(id, id, `En el aire (mejor saliendo de una rampa), ${flick} ${where} y mantenelo. Soltalo antes de caer.`, [der(id, [[0, 0], to], true)]));
const GRAB_IDS = new Set(GRAB_ENTRIES.map((t) => t.id));
export const isGrab = (id: string): boolean => GRAB_IDS.has(id);

// --- Grinds and slides: FS and BS of each ---------------------------------------------
const ALONG = `Llegá casi paralelo al borde y, en el aire, ${hook}.`;
const ACROSS = `Llegá cruzado al borde (casi de costado) y, en el aire, ${hook}.`;
const SIDE = "FS: el borde del lado de tus dedos. BS: del lado de los talones.";
const TURNED = "BS: la punta gira hacia tus dedos. FS: hacia los talones.";
const LOAD_TAIL = der("Cola", [[0, 0], [0, 1]], true);
const LOAD_NOSE = der("Punta", [[0, 0], [0, -1]], true);
const GRINDS: [string, string, readonly StickMove[], string][] = [
  ["50-50 Grind", `${ALONG} Sin cargar ninguna punta: los dos trucks en el borde.`, [TAP], SIDE],
  ["5-0 Grind", `${ALONG} Con ${finger} para abajo: cargás la cola.`, [LOAD_TAIL], SIDE],
  ["Nosegrind", `${ALONG} Con ${finger} para arriba: cargás la punta.`, [LOAD_NOSE], SIDE],
  ["Crooked Grind", `${ALONG} ${THEN} para arriba (la punta) y giralo: la punta queda pasada del otro lado del borde.`, [der("Punta y girá", [[0, 0], [0, -1], [-D, -D]])], SIDE],
  ["Overcrook Grind", "Como el crooked, pero girando para el otro lado: la tabla queda encima del borde.", [der("Punta y girá", [[0, 0], [0, -1], [D, -D]])], SIDE],
  ["Feeble Grind", `${ALONG} ${THEN} para abajo (la cola) y giralo: la punta pasa por encima del borde.`, [der("Cola y girá", [[0, 0], [0, 1], [-D, D]])], SIDE],
  ["Smith Grind", `${ALONG} ${THEN} para abajo (la cola) y giralo para el otro lado: la punta cuelga de tu lado.`, [der("Cola y girá", [[0, 0], [0, 1], [D, D]])], SIDE],
  ["Noseslide", `${ACROSS} ${THEN} para arriba: deslizás sobre la punta.`, [LOAD_NOSE], SIDE],
  ["Tailslide", `${ACROSS} ${THEN} para abajo: deslizás sobre la cola.`, [LOAD_TAIL], SIDE],
  ["Boardslide", `${ACROSS} Sin cargar punta: la tabla pasa por encima y deslizás sobre el medio.`, [TAP], TURNED],
  ["Lipslide", `${ACROSS} Sin cargar punta, pasando la cola por encima del borde (típico en los copings).`, [TAP], TURNED],
];
const GRIND_ENTRIES: TrickEntry[] = GRINDS.flatMap(([base, text, moves, side]) =>
  (["FS", "BS"] as const).map((s) => ({ id: `${s} ${base}`, name: `${s} ${base}`, tab: "grinds" as const, tip: { text: `${text} ${side}`, moves } })),
);

// --- Stalls (on a coping or an edge; FS / BS count as one) -----------------------------
const COPING = `Subí por la pared hasta el coping (o llegá a un borde) y, al llegar, ${hook}:`;
const STALLS: TrickEntry[] = [
  ["Axle Stall", `${COPING} soltá enseguida. Los dos trucks clavados.`, [TAP]],
  ["Rock and Roll", `${COPING} ${still}. La tabla queda a caballo del coping.`, [der("Quieto", [[0, 0]], true)]],
  ["Tail Stall", `${COPING} ${slide} para abajo y giralo un poco para un lado.`, [der("Cola y girá", [[0, 0], [0, 1], [D, D]])]],
  ["Blunt Stall", `${COPING} ${slide} para abajo sin girar: la cola clavada y la tabla para arriba.`, [LOAD_TAIL]],
  ["Nose Stall", `${COPING} ${slide} para arriba, sin girar.`, [LOAD_NOSE]],
  ["Invert", `${COPING} ${slide} para arriba y giralo. Solo en copings: te quedás de cabeza.`, [der("Punta y girá", [[0, 0], [0, -1], [-D, -D]])]],
  ["Disaster", `Llegá volando al coping girando más de media vuelta ${turning} y, al llegar, ${hook}: ${still} y caés con la tabla atravesada.`, [SPIN, der("Quieto", [[0, 0]], true)]],
  ["Nose Blunt", `Llegá volando al coping girando más de media vuelta y cargá la punta (${slide} para arriba).`, [SPIN, LOAD_NOSE]],
].map(([id, text, moves]) => ({ id: id as string, name: id as string, tab: "stalls" as const, tip: { text: text as string, moves: moves as readonly StickMove[] } }));

export const TRICK_CATALOG: readonly TrickEntry[] = [...TRICKS, ...GRAB_ENTRIES, ...GRIND_ENTRIES, ...STALLS];
export const TRICK_BY_ID = new Map(TRICK_CATALOG.map((t) => [t.id, t]));
export const TRICK_TOTAL = TRICK_CATALOG.length;

const STANCE = /^(?:(?:Switch|Fakie) )+/;
/** A trick's name as the game says it ("Switch Late Kickflip") → its entry's id ("Kickflip"), or null. */
export function trickKey(name: string): string | null {
  let n = name.replace(STANCE, "");
  // (a late one is the trick: "Late Shove-it" is a shove-it)
  if (n.startsWith("Late ")) n = n.slice(5).replace(/^Shove-it$/, "Pop Shuvit").replace(/^FS Shove-it$/, "FS Pop Shuvit");
  return TRICK_BY_ID.has(n) ? n : null;
}
/** A grind or stall's name as the game says it → its entry's id (stalls without FS / BS), or null. */
export function grindKey(name: string, stall: boolean): string | null {
  const n = name.replace(STANCE, "");
  const key = stall ? n.replace(/^(?:FS|BS) /, "") : n;
  return TRICK_BY_ID.has(key) ? key : null;
}

/**
 * The catalog's trick a banked piece is, or null. A flip landed with a spin or a cab is that flip
 * ("FS 180 Kickflip", "Half Cab Heelflip"); a stall, with or without FS / BS.
 */
export function pieceKey(name: string): string | null {
  const plain = name.replace(STANCE, "").replace(/^(?:(?:Nollie )?(?:FS|BS) \d+|(?:Nollie )?(?:Half|Full) Cab) /, "");
  return trickKey(plain) ?? grindKey(plain, false) ?? grindKey(plain, true);
}

/** What you are, by tricks learned (of all of them). */
export const LEVELS = [
  { name: "Principiante", from: 0 },
  { name: "Amateur", from: 0.25 },
  { name: "Avanzado", from: 0.5 },
  { name: "Profesional", from: 0.75 },
] as const;
export type LevelName = (typeof LEVELS)[number]["name"];
/** How many tricks learned a category asks. */
export const tricksForLevel = (name: LevelName): number => Math.ceil(LEVELS.find((l) => l.name === name)!.from * TRICK_TOTAL);
export function trickLevel(learned: number, total = TRICK_TOTAL): string {
  const share = total ? learned / total : 0;
  let name: string = LEVELS[0].name;
  for (const l of LEVELS) if (share >= l.from) name = l.name;
  return name;
}
