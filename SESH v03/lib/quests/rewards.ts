import { DEFAULT_BOARD, type BoardDesign } from "../legacy/types";

/**
 * What each quest needs first and what it pays: the part of the quests the
 * server knows (it hands out each reward once, in order). What a quest asks you
 * to do lives in quests.ts, on the game's side.
 */
export interface QuestReward {
  /** Quests that must be done before this one. */
  requires: readonly string[];
  coins?: number;
  /** A new board for the collection. */
  board?: BoardDesign;
  /** A can of paint in a colour of your choosing (legacy/paint.ts: CUSTOM_COLOR), full. */
  customCan?: boolean;
}

/** The board the last of the first quests gives: Christian's, a seventies' deck (its own shape) in plain wood; his black grip and yellow wheels. */
export const PROFE_BOARD: BoardDesign = { id: "b-profe", name: "Tabla de Christian", deck: "#e2bf8e", grip: "#141418", wheels: "#ffd23f", top: null, bottom: null, shape: "setentera" };
/** Its first colour underneath (till 31-dic-2026): whoever left it as it came gets the wood. */
const OLD_PROFE_DECK = "#2b2420";
/** A board as it's kept, with its prize's shape (whatever saved it last, or from before it had one). */
export const withShape = (b: BoardDesign): BoardDesign =>
  b.id === SESH_BOARD.id
    ? { ...b, shape: SESH_BOARD.shape }
    : b.id === PROFE_BOARD.id
      ? { ...b, shape: PROFE_BOARD.shape, ...(!b.shape && b.deck === OLD_PROFE_DECK && !b.bottom ? { deck: PROFE_BOARD.deck } : {}) }
      : b;

/** Diógenes' board: the first time a streak of visits reaches 7 days. */
export const DIOGENES_BOARD: BoardDesign = { id: "b-diogenes", name: "Tabla del Tonel", deck: "#8b5a2b", grip: "#2b2420", wheels: "#d4a72c", top: null, bottom: null };

/** The SESH event's winner's: an old-school deck (its own shape) in plain wood; trucks, wheels and grip, the stock ones. */
export const SESH_BOARD: BoardDesign = { ...DEFAULT_BOARD, id: "b-sesh", name: "Tabla SESH", deck: "#cda36c", shape: "vieja" };

/** The park's quests now (quests.ts), for "Misión cumplida": the retired ones and the day's challenges don't count. */
export const CURRENT_QUESTS: readonly string[] = ["c1-ollie", "c2-flat", "t3-manual", "t4-grind", "m1-chat", "t5-clip", "c4-combos", "m2-tabla", "r1-graffiti", "p1-camara", "p2-foto"];

/** Lessons whose place an old one takes (the tutorial before 31-dic-2026): whoever did that one has them. */
export const SAME_AS: Readonly<Record<string, string>> = { "t3-manual": "c3-grinds", "t4-grind": "c3-grinds" };
/** Is it done, by itself or by the old one that covers it? */
export const questDone = (id: string, done: (quest: string) => boolean): boolean => done(id) || (SAME_AS[id] !== undefined && done(SAME_AS[id]!));

export const QUEST_REWARDS: Readonly<Record<string, QuestReward>> = {
  // The tutorial (tutorial.ts), then Christian's own.
  "c1-ollie": { requires: [], coins: 5 },
  "c2-flat": { requires: ["c1-ollie"], coins: 5 },
  "t3-manual": { requires: ["c2-flat"], coins: 5 },
  "t4-grind": { requires: ["t3-manual"], coins: 5 },
  "m1-chat": { requires: [], coins: 5 },
  "t5-clip": { requires: [], coins: 5 },
  "c4-combos": { requires: ["c2-flat"], board: PROFE_BOARD },
  // The other NPCs' own (any time).
  "m2-tabla": { requires: [], coins: 5 },
  "r1-graffiti": { requires: [], customCan: true },
  "p1-camara": { requires: [], coins: 5 },
  "p2-foto": { requires: ["p1-camara"], coins: 5 },
  // (retired: the first lessons, the grinds one, the fly's; still paid to whoever finished them)
  "c3-grinds": { requires: ["c2-flat"], coins: 5 },
  "q1-primeros-pasos": { requires: [], coins: 5 },
  "q2-ollie-manuals": { requires: ["q1-primeros-pasos"], coins: 10 },
  "q3-primeros-trucos": { requires: ["q2-ollie-manuals"], coins: 10 },
  "q4-grinds": { requires: ["q3-primeros-trucos"], coins: 20 },
  "q5-combos": { requires: ["q4-grinds"], board: PROFE_BOARD },
  "m1-menu": { requires: [], coins: 10 },
  "m3-comp": { requires: ["m2-tabla"], coins: 10 },
};
