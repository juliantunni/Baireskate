import { cleanLine, type LineLook } from "./home-lines";
import { scoreLine, type LineReport } from "./skate/line";

/**
 * A ghost: a line someone skated, to challenge whoever opens its link (/f/<id>, which goes to ?fantasma=<id>) even when they're
 * not online. The rider's states (as the home's bots keep them), where it starts, and each combo with
 * when it was banked: the server counts the points from the combos themselves.
 */
/** How long a ghost is skated for (s), and the most it may run over to finish a combo. */
export const GHOST_S = 20;
export const GHOST_OVER_S = 6;
export const GHOST_PARAM = "fantasma";
export const GHOST_ID = /^g_[0-9a-f]{12}$/;
/** Its link: a page with its own card (app/f/[id]) that takes you to the game with the challenge. */
export const ghostPath = (id: string): string => `/f/${id}`;

/** A challenge said in the chat: the words, then the ghost's id (the chat shows a button in its place). */
const SAID = /\s*\b(g_[0-9a-f]{12})$/;
export const sayGhost = (text: string, id: string): string => `${text} ${id}`;
export function heardGhost(said: string): { text: string; ghost?: string } {
  const found = SAID.exec(said);
  return found ? { text: said.slice(0, found.index), ghost: found[1]! } : { text: said };
}
/** Each player's newest are kept. */
export const GHOSTS_EACH = 10;

export interface GhostStart {
  x: number;
  y: number;
  heading: number;
}
export interface GhostTake {
  look: LineLook;
  start: GhostStart;
  t: number[];
  states: number[][];
  combos: { at: number; line: LineReport }[];
}
export interface Ghost {
  id: string;
  name: string;
  look: LineLook;
  start: GhostStart;
  t: number[];
  states: number[][];
  points: number;
  /** When each combo was banked (ms from the start) and what it paid. */
  marks: { at: number; points: number }[];
}

/** A take as it arrives, checked and counted; null if it isn't one (or it has no points). */
export function cleanGhost(raw: unknown, world: { w: number; h: number }): Omit<Ghost, "id" | "name"> | null {
  const v = (raw ?? {}) as Partial<GhostTake>;
  const line = cleanLine({ spot: "fantasma", look: v.look, t: v.t, states: v.states });
  if (!line) return null;
  const { x, y, heading } = (v.start ?? {}) as Partial<GhostStart>;
  if (![x, y, heading].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (x! < 0 || y! < 0 || x! > world.w || y! > world.h) return null;
  // (it starts where it says: the first state's place in the park)
  const first = line.states[0]!;
  if (Math.hypot(first[0]! - x!, first[2]! - y!) > 40) return null;
  const length = line.t.at(-1)!;
  if (length > (GHOST_S + GHOST_OVER_S) * 1000 + 500) return null;
  if (!Array.isArray(v.combos) || v.combos.length === 0 || v.combos.length > 40) return null;
  const marks: Ghost["marks"] = [];
  let busy = 0;
  try {
    for (const c of v.combos) {
      const at = Number(c?.at);
      if (!Number.isFinite(at) || at < (marks.at(-1)?.at ?? 0) || at > length + 500) return null;
      const { points } = scoreLine(c.line);
      busy += Number(c.line.s);
      marks.push({ at: Math.round(at), points });
    }
  } catch {
    return null;
  }
  // (the combos fit in the time it took)
  if (busy > length / 1000 + 1) return null;
  const points = marks.reduce((sum, m) => sum + m.points, 0);
  if (points <= 0) return null;
  return { look: line.look, start: { x: x!, y: y!, heading: heading! }, t: line.t, states: line.states, points, marks };
}
