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

/** The board the last of the first quests gives: Christian's colours. */
export const PROFE_BOARD: BoardDesign = { id: "b-profe", name: "Tabla de Christian", deck: "#2b2420", grip: "#141418", wheels: "#ffd23f", top: null, bottom: null };

/** Diógenes' board: the first time a streak of visits reaches 7 days. */
export const DIOGENES_BOARD: BoardDesign = { id: "b-diogenes", name: "Tabla del Tonel", deck: "#8b5a2b", grip: "#2b2420", wheels: "#d4a72c", top: null, bottom: null };

/** The SESH event's winner's: an old-school deck (its own shape) in plain wood; trucks, wheels and grip, the stock ones. */
export const SESH_BOARD: BoardDesign = { ...DEFAULT_BOARD, id: "b-sesh", name: "Tabla SESH", deck: "#cda36c", shape: "vieja" };

/** The park's quests now (quests.ts), for "Misión cumplida": the retired ones and the day's challenges don't count. */
export const CURRENT_QUESTS: readonly string[] = ["c1-ollie", "c2-flat", "c3-grinds", "c4-combos", "r1-graffiti", "m1-chat", "m2-tabla", "m3-comp", "p1-camara", "p2-foto"];

export const QUEST_REWARDS: Readonly<Record<string, QuestReward>> = {
  // Christian's lessons (v04).
  "c1-ollie": { requires: [], coins: 5 },
  "c2-flat": { requires: ["c1-ollie"], coins: 5 },
  "c3-grinds": { requires: ["c2-flat"], coins: 5 },
  "c4-combos": { requires: ["c3-grinds"], board: PROFE_BOARD },
  // (retired: Christian's first lessons and the fly's old one, still paid to whoever finished them)
  "q1-primeros-pasos": { requires: [], coins: 5 },
  "q2-ollie-manuals": { requires: ["q1-primeros-pasos"], coins: 10 },
  "q3-primeros-trucos": { requires: ["q2-ollie-manuals"], coins: 10 },
  "q4-grinds": { requires: ["q3-primeros-trucos"], coins: 20 },
  "q5-combos": { requires: ["q4-grinds"], board: PROFE_BOARD },
  // The other NPCs' own (any time).
  "r1-graffiti": { requires: [], customCan: true },
  "m1-menu": { requires: [], coins: 10 },
  "m1-chat": { requires: [], coins: 5 },
  "m2-tabla": { requires: ["m1-chat"], coins: 5 },
  "m3-comp": { requires: ["m2-tabla"], coins: 10 },
  "p1-camara": { requires: [], coins: 5 },
  "p2-foto": { requires: ["p1-camara"], coins: 5 },
};
