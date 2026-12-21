import type { StickMove } from "../quests/types";
import { TRICK_BY_ID } from "./catalog";

/**
 * How any trick on flat is done, from its name as the game says it ("Fakie FS 180 Kickflip", "Half Cab",
 * "Late Heelflip"…): the moves in order, and what else it asks for. The right stick's are a regular
 * rider's, to be mirrored for goofy as every tip is (stick-tip.tsx); a spin's already go the way you turn.
 */
export interface TrickMoves {
  moves: readonly StickMove[];
  /** The stance it's in, in words (empty: riding as always). */
  notes: readonly string[];
}

const OLLIE = TRICK_BY_ID.get("Ollie")!.tip.moves![0]!;
/** Clockwise from above (right) is BS for a regular rider, FS for a goofy one (physics.ts spinBS). */
const spin = (side: string, degrees: string, goofy: boolean): StickMove => {
  const x = (side === "BS") !== goofy ? 1 : -1;
  return { stick: "izq", path: [[0, 0], [x, 0]], hold: true, label: `Girá ${degrees}` };
};
/** The catalog's moves for a trick; a nollie one the list doesn't have, as the same off the tail. */
const listed = (name: string): readonly StickMove[] | null =>
  TRICK_BY_ID.get(name)?.tip.moves ?? (name.startsWith("Nollie ") ? (TRICK_BY_ID.get(name.slice(7))?.tip.moves ?? null) : null);

export function trickMoves(name: string, goofy = false): TrickMoves | null {
  const notes: string[] = [];
  let n = name;
  if (n.startsWith("Switch ")) {
    notes.push("En switch: con el otro pie adelante");
    n = n.slice(7);
  }
  let fakie = false;
  if (n.startsWith("Fakie ")) {
    fakie = true;
    n = n.slice(6);
  }
  let moves = listed(n);
  if (!moves) {
    let turn: StickMove | null = null;
    const cab = /^(Nollie )?(Half|Full) Cab(?: (.+))?$/.exec(n);
    const spun = /^(Nollie )?(FS|BS) (\d+)(?: (.+))?$/.exec(n);
    if (cab) {
      fakie = true;
      turn = spin("BS", cab[2] === "Half" ? "180" : "360", goofy);
      n = `${cab[1] ?? ""}${cab[3] ?? ""}`.trim() || "Ollie";
    } else if (spun) {
      turn = spin(spun[2]!, spun[3]!, goofy);
      n = `${spun[1] ?? ""}${spun[4] ?? ""}`.trim() || "Ollie";
    }
    const late = /^(Nollie )?Late (.+)$/.exec(n);
    if (late) {
      const base = late[2]!.replace(/^Shove-it$/, "Pop Shuvit").replace(/^FS Shove-it$/, "FS Pop Shuvit");
      const flick = listed(base);
      moves = flick && [OLLIE, ...flick.map((m) => ({ ...m, label: `${m.label ?? ""} en el aire` }))];
    } else moves = listed(n);
    if (moves && turn) moves = [...moves, turn];
  }
  if (!moves) return null;
  if (fakie) notes.push("De fakie: rodando para atrás");
  return { moves, notes };
}
