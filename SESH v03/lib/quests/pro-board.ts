import type { BoardDesign } from "../legacy/types";

/**
 * The board that comes with reaching the top category ("Profesional"): the player's own pro model. Plain
 * orange until the game prints their name under it (pro-print.ts; `proName` is the name it's printed with).
 */
export const PRO_BOARD: BoardDesign = { id: "b-pro", name: "Tabla Pro", deck: "#e87818", grip: "#141418", wheels: "#ffffff", trucks: "#393c44", top: null, bottom: null, proName: "" };

/** The first designs (28-dic-2026, a few hours in the preview), as whoever got one has it kept: swapped for this one. */
export const isOldProBoard = (b: BoardDesign): boolean => b.id === PRO_BOARD.id && b.proName === undefined && ("pro" in b || b.wheels === "#ffc93c" || b.trucks === "#17141f");
