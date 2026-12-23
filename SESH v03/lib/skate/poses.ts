/**
 * The riders' postures as data: for each one, how every piece of the rig is turned (degrees), moved
 * (game units: 15 to the metre) and stretched. skater3d.ts mixes them each frame by what the rider is
 * doing (crouching, pushing, in the air, a stall…), so changing a posture here changes the animation.
 * They can be edited live in /admin (Posturas), which hands back this table as JSON.
 *
 * Pieces' positions: the body's is where it sits (0 = standing on the board); every other piece's is
 * how far it's moved from where the character has it.
 */

import { GRABS, TRICKS, type TrickId } from "./tricks";
import SAVED from "./poses-default.json";

/** The rig's pieces. */
export const RIG_PIECES = ["body", "head", "tail", "frontArm", "backArm", "frontLeg", "backLeg"] as const;
export type RigPiece = (typeof RIG_PIECES)[number];
/**
 * Everything a posture sets: the rig's pieces and the board. The board's is a change on top of where
 * the game already puts it for that moment (physics.ts boardPose: tipped up on a tail stall, upside
 * down on an invert…), turned and moved in the board's own frame (x along it to the nose, y up).
 */
/**
 * "torso": the body's own shape alone (chest, belly, hips and the clothes on them), turned about the
 * hips without the head, arms, legs and tail hung from the body: on top of the body's own turn.
 */
export const PIECES = [...RIG_PIECES, "torso", "board"] as const;
export type PieceId = (typeof PIECES)[number];

export interface Joint {
  /** Turns, in degrees, about the piece's x, y and z. */
  rx: number;
  ry: number;
  rz: number;
  /** Moved (game units). */
  px: number;
  py: number;
  pz: number;
  /** Stretched along its length (legs: knee bend). */
  sy: number;
  /** Stretched sideways (X) and front to back (Z). Older saved postures lack them: 1. */
  sx: number;
  sz: number;
}

export type Posture = Record<PieceId, Joint>;

/** One posture per trick (its peak, halfway through it): "trick_kickflip", "trick_pop_shuvit"… */
export const TRICK_IDS = Object.keys(TRICKS) as TrickId[];
export type TrickPosture = `trick_${TrickId}`;
export const trickPosture = (id: TrickId): TrickPosture => `trick_${id}`;
/** A trick's in-between keyframe (optional, "Keyframe intermedio"): "trick_ollie_mid". */
export type TrickMidPosture = `${TrickPosture}_mid`;
export const trickMid = (id: TrickId): TrickMidPosture => `trick_${id}_mid`;
/** A trick's keyframe settings: on or not, and when it comes (0–1 of the trick; the trick's own posture is at 0.5). */
export type TrickKey = { on: boolean; at: number };
export type TrickKeys = Partial<Record<TrickPosture, TrickKey>>;

/** Grinds and slides by family (FS / BS, switch and fakie share one): their names in physics grindName. */
export const GRIND_FAMILIES = ["50-50", "5-0", "Nosegrind", "Crooked", "Overcrook", "Feeble", "Smith", "Noseslide", "Tailslide", "Boardslide", "Lipslide"] as const;
export type GrindFamily = (typeof GRIND_FAMILIES)[number];
/** A grind's family from its full name ("Switch BS Crooked Grind" → "Crooked"). */
export function grindFamily(name: string): GrindFamily | null {
  for (const f of GRIND_FAMILIES) if (new RegExp(`(^|\\s)${f}(\\s|$)`).test(name)) return f;
  return null;
}
export type GrindPosture = `grind_${GrindFamily}`;
/** The grinds that turn the board (crooked-type and slides): one posture each way, FS and BS. */
export const TURNING_GRINDS: readonly GrindFamily[] = ["Crooked", "Overcrook", "Feeble", "Smith", "Noseslide", "Tailslide", "Boardslide", "Lipslide"];
export const grindTurns = (f: GrindFamily) => TURNING_GRINDS.includes(f);
/** A turning grind's FS posture ("grind_Crooked" is its BS one). */
export type GrindFsPosture = `grind_FS_${GrindFamily}`;
export const grindFsPosture = (f: GrindFamily): GrindFsPosture => `grind_FS_${f}`;
/**
 * Which way the board turns under a regular rider, in the rider's own frame (physics lockGrind:
 * the edge's side times the end over it), +1 or -1, for the BS or the FS one; 0 for the straight ones.
 * The editor shows the board so; the game takes the posture whose turn is the board's.
 */
export function grindBoardTurn(f: GrindFamily, fs: boolean): -1 | 0 | 1 {
  if (!grindTurns(f)) return 0;
  // (board and lipslides: named the other way round from the rest, physics grindName)
  const bs = f === "Crooked" || f === "Feeble" || f === "Noseslide" || f === "Boardslide" || f === "Lipslide" ? -1 : 1;
  return (fs ? -bs : bs) as -1 | 1;
}
export const grindPosture = (f: GrindFamily): GrindPosture => `grind_${f}`;
/** Grabs by name (Indy, Melon…). */
export const GRAB_NAMES = [...new Set(Object.values(GRABS))];
export type GrabPosture = `grab_${string}`;
export const grabPosture = (name: string): GrabPosture => `grab_${name}`;

const BASE_IDS = [
  "stand",
  "crouch",
  "pushStart",
  "pushKick",
  "air",
  "grab",
  "lean",
  "ticTac",
  "powerslideFS",
  "powerslideBS",
  "manual",
  "noseManual",
  "stallTail",
  "stallNose",
  "stallRock",
  "stallDisaster",
  "stallBlunt",
  "stallNoseblunt",
  "stallInvert",
  "stallAxle",
  "land",
  "bail",
  "walkA",
  "walkB",
  "walkAir",
] as const;
export type PostureId = (typeof BASE_IDS)[number] | TrickPosture | TrickMidPosture | GrindPosture | GrindFsPosture | GrabPosture;
/** In the editor's order: the tricks after the manuals. */
export const POSTURE_IDS: readonly PostureId[] = (() => {
  const i = BASE_IDS.indexOf("noseManual") + 1;
  const list: PostureId[] = [...BASE_IDS.slice(0, i), ...TRICK_IDS.map(trickPosture), ...BASE_IDS.slice(i)];
  // The grabs in place of the one "Grab", the grinds before the stalls.
  list.splice(list.indexOf("grab"), 1, ...GRAB_NAMES.map(grabPosture));
  list.splice(list.indexOf("stallTail"), 0, ...GRIND_FAMILIES.flatMap((f) => (grindTurns(f) ? [grindPosture(f), grindFsPosture(f)] : [grindPosture(f)])));
  return list;
})();
/** Every posture kept: the list's, and the tricks' in-between keyframes (edited from their trick). */
export const ALL_POSTURE_IDS: readonly PostureId[] = [...POSTURE_IDS, ...TRICK_IDS.map(trickMid)];
/** The postures with the tricks' keyframe settings. */
export type PostureTable = Record<PostureId, Posture> & { _keys?: TrickKeys };

/**
 * What each posture is. `uses`: the pieces the game takes from it as they are (replacing what the
 * others gave them); every other piece adds on what it's changed from "Parado".
 */
export const POSTURE_INFO: Record<PostureId, { name: string; text: string; uses: readonly PieceId[] | "all" }> = {
  ...(Object.fromEntries(
    GRIND_FAMILIES.map((f) => [
      grindPosture(f),
      grindTurns(f)
        ? { name: `Grind: BS ${f}`, text: "Pose completa mientras dura el BS (la tabla girada como la gira el juego en BS; switch y fakie usan la misma).", uses: "all" }
        : { name: `Grind: ${f}`, text: "Pose completa mientras dura el grind (FS y BS, switch y fakie usan la misma).", uses: "all" },
    ]),
  ) as Record<GrindPosture, { name: string; text: string; uses: "all" }>),
  ...(Object.fromEntries(
    GRIND_FAMILIES.map((f) => [
      grindFsPosture(f),
      { name: `Grind: FS ${f}`, text: "Pose completa mientras dura el FS (la tabla girada para el otro lado que en BS).", uses: "all" },
    ]),
  ) as Record<GrindFsPosture, { name: string; text: string; uses: "all" }>),
  ...(Object.fromEntries(
    GRAB_NAMES.map((g) => [grabPosture(g), { name: `Grab: ${g}`, text: "Pose completa mientras dura el grab.", uses: "all" }]),
  ) as Record<GrabPosture, { name: string; text: string; uses: "all" }>),
  ...(Object.fromEntries(
    TRICK_IDS.map((id) => [
      trickPosture(id),
      {
        name: `Truco: ${TRICKS[id].name}`,
        text: "El 100%, en la mitad del truco. Va de Agachado (0%, al saltar) a esta y vuelve a Agachado al terminar.",
        uses: "all",
      },
    ]),
  ) as Record<TrickPosture, { name: string; text: string; uses: "all" }>),
  ...(Object.fromEntries(
    TRICK_IDS.map((id) => [
      trickMid(id),
      {
        name: `Truco: ${TRICKS[id].name} · intermedio`,
        text: "El keyframe intermedio: por donde pasa el cuerpo en el momento elegido, entre Agachado y el 100% (o después del 100%, de vuelta).",
        uses: "all",
      },
    ]),
  ) as Record<TrickMidPosture, { name: string; text: string; uses: "all" }>),
  stand: { name: "Parado", text: "Rodando derecho, sin agacharse. Es la base de todas.", uses: "all" },
  crouch: { name: "Agachado", text: "Agachado del todo, con el botón apretado antes de un ollie. Se suma: lo que cambia respecto de Parado, según cuánto apretás (rodando, empujando o en el aire). Los stalls, manuales y trucos no lo usan.", uses: "all" },
  pushStart: { name: "Empuje: inicio", text: "Pose completa: empujando, el pie de atrás bajando.", uses: "all" },
  pushKick: { name: "Empuje: patada", text: "Pose completa: el punto más fuerte de la patada. Va y viene entre inicio y patada.", uses: "all" },
  air: { name: "En el aire", text: "Pose completa en el aire (sin grab ni truco).", uses: "all" },
  grab: { name: "Grab", text: "Agarrando la tabla en el aire. Es la pose completa: reemplaza a \"En el aire\" y a \"Agachado\" mientras dura el grab.", uses: "all" },
  lean: { name: "Curva", text: "Inclinado del todo en una curva hacia el pecho. Se suma: lo que cambia respecto de Parado, según cuánto doblás (para el otro lado, al revés).", uses: "all" },
  ticTac: { name: "Tic-tac", text: "Pose completa: el peso atrás haciendo tic-tacs.", uses: "all" },
  powerslideFS: { name: "Powerslide FS", text: "Pose completa: la tabla cruzada frenando, girando hacia el pecho (frontside). El juego ya pone la tabla de costado.", uses: "all" },
  powerslideBS: { name: "Powerslide BS", text: "Pose completa: la tabla cruzada frenando, girando hacia la espalda (backside). El juego ya pone la tabla de costado.", uses: "all" },
  manual: { name: "Manual", text: "Pose completa: en manual sobre las ruedas de atrás.", uses: "all" },
  noseManual: { name: "Nose manual", text: "En manual sobre las ruedas de adelante.", uses: "all" },
  stallTail: { name: "Stall: tail", text: "Pose completa: parado sobre la cola en el borde. Todos los stalls salen de Parado, sin agacharse.", uses: "all" },
  stallNose: { name: "Stall: nose", text: "Sobre la nariz.", uses: "all" },
  stallRock: { name: "Stall: rock", text: "Rock to fakie: a caballo del borde.", uses: "all" },
  stallDisaster: { name: "Stall: disaster", text: "La tabla cruzada en el coping.", uses: "all" },
  stallBlunt: { name: "Stall: blunt", text: "La tabla parada sobre el coping, de cola.", uses: "all" },
  stallNoseblunt: { name: "Stall: noseblunt", text: "La tabla parada sobre el coping, de nariz (el juego da vuelta al rider sobre la tabla).", uses: "all" },
  stallInvert: { name: "Stall: invert", text: "Handplant: cabeza abajo sobre una mano.", uses: "all" },
  stallAxle: { name: "Stall: axle", text: "50-50 en el borde.", uses: "all" },
  land: { name: "Aterrizaje", text: "Al tocar el piso después de un salto: se llega de golpe y se vuelve a la pose de rodar en un ratito.", uses: "all" },
  bail: { name: "Caída", text: "Pose completa: tirado en el piso después de caerse. Se llega de a poco.", uses: "all" },
  walkA: { name: "Caminando: paso A", text: "Un extremo del paso. Camina yendo de A a B.", uses: "all" },
  walkB: { name: "Caminando: paso B", text: "El otro extremo del paso.", uses: "all" },
  walkAir: { name: "Caminando: salto", text: "Saltando a pie.", uses: "all" },
};

const J = (j: Partial<Joint> = {}): Joint => ({ rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0, sx: 1, sy: 1, sz: 1, ...j });
const deg = (rad: number) => Math.round(((rad * 180) / Math.PI) * 10) / 10;

const STAND: Posture = {
  torso: J(),
  board: J(),
  body: J(),
  head: J({ ry: deg(-0.45) }),
  tail: J({ rx: deg(0.15) }),
  frontArm: J({ rz: deg(0.9) }),
  backArm: J({ rz: deg(-0.9) }),
  frontLeg: J(),
  backLeg: J(),
};

const like = (base: Posture, changes: Partial<Record<PieceId, Partial<Joint>>>): Posture => {
  const out = {} as Posture;
  for (const p of PIECES) out[p] = { ...base[p], ...changes[p] };
  return out;
};

const walk = (swing: number): Posture => ({
  torso: J(),
  board: J(),
  body: J({ ry: 90 }),
  head: J({ ry: -90 }),
  tail: J({ rx: deg(0.15 + swing * 0.08) }),
  frontArm: J({ rz: deg(0.25), rx: deg(swing * 0.3) }),
  backArm: J({ rz: deg(-0.3), rx: deg(-swing * 0.8) }),
  frontLeg: J({ rx: deg(-swing), px: -0.95 }),
  backLeg: J({ rx: deg(swing), px: 0.95 }),
});

/** The postures as the game had them by code (the starting point; "Restablecer" in the editor). */
export const DEFAULT_POSTURES: Record<PostureId, Posture> = {
  stand: STAND,
  crouch: like(STAND, { body: { py: -1.3 }, frontLeg: { rz: deg(0.5), sy: 0.65 }, backLeg: { rz: deg(-0.5), sy: 0.65 } }),
  pushStart: like(STAND, { backLeg: { rz: deg(-0.2), pz: 1.4, sy: 1.15 } }),
  pushKick: like(STAND, { backLeg: { rz: deg(-0.8), pz: 1.4, sy: 1.15 } }),
  air: like(STAND, { frontArm: { rz: deg(1.25) }, backArm: { rz: deg(-1.25) }, tail: { rx: deg(0.35) } }),
  // (the whole pose: crouched all the way, the tail as in the air, the arms down to the board)
  grab: like(STAND, {
    body: { py: -1.3 },
    frontLeg: { rz: deg(0.5), sy: 0.65 },
    backLeg: { rz: deg(-0.5), sy: 0.65 },
    tail: { rx: deg(0.35) },
    frontArm: { rz: deg(-0.3) },
    backArm: { rz: deg(0.2) },
  }),
  lean: like(STAND, { body: { rx: deg(-0.28) }, head: { rx: deg(0.15) } }),
  ticTac: like(STAND, { body: { rz: deg(0.14) } }),
  // (agachado, tirado hacia el lado del giro, to start with)
  powerslideFS: like(STAND, { body: { py: -0.9, rx: deg(-0.3) }, frontLeg: { rz: deg(0.35), sy: 0.8 }, backLeg: { rz: deg(-0.35), sy: 0.8 }, head: { ry: deg(-0.45) } }),
  powerslideBS: like(STAND, { body: { py: -0.9, rx: deg(0.3) }, frontLeg: { rz: deg(0.35), sy: 0.8 }, backLeg: { rz: deg(-0.35), sy: 0.8 }, head: { ry: deg(-0.45) } }),
  // (new: as standing until they're posed in the editor)
  manual: like(STAND, {}),
  noseManual: like(STAND, {}),
  ...(Object.fromEntries(TRICK_IDS.map((id) => [trickPosture(id), like(STAND, {})])) as Record<TrickPosture, Posture>),
  ...(Object.fromEntries(TRICK_IDS.map((id) => [trickMid(id), like(STAND, { body: { py: -1.3 }, frontLeg: { rz: deg(0.5), sy: 0.65 }, backLeg: { rz: deg(-0.5), sy: 0.65 } })])) as Record<TrickMidPosture, Posture>),
  ...(Object.fromEntries(GRIND_FAMILIES.map((f) => [grindPosture(f), like(STAND, {})])) as Record<GrindPosture, Posture>),
  ...(Object.fromEntries(GRIND_FAMILIES.map((f) => [grindFsPosture(f), like(STAND, {})])) as Record<GrindFsPosture, Posture>),
  stallTail: like(STAND, { body: { rz: deg(0.42), px: -1.2 }, frontArm: { rz: deg(1.7) } }),
  stallNose: like(STAND, { body: { rz: deg(-0.32), px: 0.8 }, backArm: { rz: deg(-2.1) } }),
  stallRock: like(STAND, { body: { py: -0.7 }, frontArm: { rz: deg(1.6) }, backArm: { rz: deg(-1.6) } }),
  stallDisaster: like(STAND, { body: { py: -0.7 }, frontArm: { rz: deg(1.5) }, backArm: { rz: deg(-1.5) } }),
  stallBlunt: like(STAND, { body: { py: -0.6, rz: deg(-0.3), px: 0.6 }, frontArm: { rz: deg(1.4) }, backArm: { rz: deg(-1.9) } }),
  stallNoseblunt: like(STAND, {}),
  stallInvert: like(STAND, {
    body: { rz: deg(Math.PI * 0.94), py: 12, px: 0.6 },
    frontArm: { rz: deg(0.15) },
    backArm: { rz: deg(-2.6) },
    frontLeg: { rz: deg(0.25) },
    backLeg: { rz: deg(-0.25) },
  }),
  stallAxle: like(STAND, { body: { py: -0.5 }, frontArm: { rz: deg(1.35) }, backArm: { rz: deg(-1.35) } }),
  // (as "Agachado" to start with)
  land: like(STAND, { body: { py: -1.3 }, frontLeg: { rz: deg(0.5), sy: 0.65 }, backLeg: { rz: deg(-0.5), sy: 0.65 } }),
  bail: like(STAND, { body: { rx: deg(1.5), py: -3 } }),
  walkA: walk(0.75),
  walkB: walk(-0.75),
  walkAir: {
    torso: J(),
    board: J(),
    body: J({ ry: 90, py: -0.4 }),
    head: J({ ry: -90 }),
    tail: J({ rx: deg(0.15) }),
    frontArm: J({ rz: deg(0.25) }),
    backArm: J({ rz: deg(-1.2) }),
    frontLeg: J({ rx: deg(-0.5), px: -0.95 }),
    backLeg: J({ rx: deg(0.3), px: 0.95 }),
  },
};


// Every grab starts as the one "Grab" there was.
for (const g of GRAB_NAMES) DEFAULT_POSTURES[grabPosture(g)] = like(DEFAULT_POSTURES.grab, {});

/**
 * The pose a rider made in Blender is modelled in (custom-rider.ts bakes its pieces at it): the code's
 * own "Parado", as it was when the models and Julián's postures were made, fixed whatever "Parado"
 * becomes (baking at an edited one would turn every piece by the difference in every posture).
 */
export const MODEL_POSE: Posture = JSON.parse(JSON.stringify(DEFAULT_POSTURES.stand)) as Posture;

// Julián's postures: the game's own. The editor's JSON only holds what differs from the game's postures
// as they were when it was copied, so a new one goes ON TOP of this file (merged piece by piece), never
// in place of it: replacing it puts back the code's values for everything not touched since.
for (const [id, pose] of Object.entries(SAVED as Record<string, unknown>)) {
  if (id === "_keys" || !(id in DEFAULT_POSTURES)) continue;
  const into = DEFAULT_POSTURES[id as PostureId];
  for (const [piece, j] of Object.entries(pose as Record<string, Partial<Joint>>)) if (piece in into) into[piece as PieceId] = { ...into[piece as PieceId], ...j };
}
// (the noseblunt not made yet: the blunt it shared until now)
if (!("stallNoseblunt" in (SAVED as Record<string, unknown>))) DEFAULT_POSTURES.stallNoseblunt = JSON.parse(JSON.stringify(DEFAULT_POSTURES.stallBlunt)) as Posture;
// (a turning grind's FS posture not made yet: its BS one to start from)
for (const f of TURNING_GRINDS)
  if (!(grindFsPosture(f) in (SAVED as Record<string, unknown>))) DEFAULT_POSTURES[grindFsPosture(f)] = JSON.parse(JSON.stringify(DEFAULT_POSTURES[grindPosture(f)])) as Posture;
/** The tricks' in-between keyframes that come on by default. */
export const DEFAULT_KEYS: TrickKeys = (SAVED as { _keys?: TrickKeys })._keys ?? {};
(DEFAULT_POSTURES as PostureTable)._keys = DEFAULT_KEYS;

const clone = (all: Record<PostureId, Posture>) => JSON.parse(JSON.stringify(all)) as PostureTable;

/** The postures the game uses right now (the defaults, or the editor's while you try them). */
let current: PostureTable = clone(DEFAULT_POSTURES);

export const postures = {
  get: () => current,
  /** Replace some (missing ones and missing fields keep the defaults). */
  set(input: Partial<Record<PostureId, Partial<Record<PieceId, Partial<Joint>>>>> & { _keys?: TrickKeys }) {
    // (the first two trick postures had other names)
    const old = input as Record<string, Partial<Record<PieceId, Partial<Joint>>> | undefined>;
    const next = { ...input };
    if (old.trickFlip && !next.trick_kickflip) next.trick_kickflip = old.trickFlip;
    if (old.trickShove && !next.trick_pop_shuvit) next.trick_pop_shuvit = old.trickShove;
    // (the one "Grab" became one per grab)
    if (old.grab) for (const g of GRAB_NAMES) next[grabPosture(g)] ??= old.grab;
    const all = clone(DEFAULT_POSTURES);
    for (const id of ALL_POSTURE_IDS) {
      const p = next[id];
      if (!p) continue;
      for (const piece of PIECES) if (p[piece]) all[id][piece] = { ...all[id][piece], ...p[piece] };
    }
    // The tricks' keyframes (only the ones on).
    const keys: TrickKeys = {};
    for (const [k, v] of Object.entries(input._keys ?? DEFAULT_KEYS) as [TrickPosture, TrickKey][])
      if (v?.on && TRICK_IDS.some((t) => trickPosture(t) === k)) keys[k] = { on: true, at: Math.min(0.95, Math.max(0.05, Number(v.at) || 0.25)) };
    if (Object.keys(keys).length) all._keys = keys;
    current = all;
  },
  reset() {
    current = clone(DEFAULT_POSTURES);
  },
};

/** The editor's postures, kept on this device for trying them in the park (/?poses). */
export const POSES_KEY = "sesh-poses";

/** In the game: the editor's postures when opened with ?poses (only you see them). */
export function loadTriedPostures(): void {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("poses")) return;
  try {
    const raw = localStorage.getItem(POSES_KEY);
    if (raw) postures.set(JSON.parse(raw));
  } catch {
    // Nothing stored, or not readable: the game's own.
  }
}
