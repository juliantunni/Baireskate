import { isBoardShape } from "./legacy/types";
import type { RemoteLook } from "./multiplayer/net";

/**
 * The lines the riders behind the home screen repeat (lib/skate/home-bots.ts): skated by hand and
 * recorded with ?diag&bots (previews and local only), kept on the server (lib/server/home-lines.ts).
 */
export const LINE_MAX_S = 30;
/** Between two states of a recording (ms). */
export const LINE_STEP_MS = 50;
/** Numbers in a state (encodeState, lib/skate/render3d/remote-skaters.ts). */
export const LINE_STATE = 28;
/** Riders at once in one place, and lines kept in all. */
export const LINES_PER_SPOT = 3;
export const LINES_MAX = 24;

export type LineLook = Pick<RemoteLook, "char" | "board" | "fit">;

export interface HomeLine {
  id: string;
  /** Which of the home's places (MENU_SPOTS ids, lib/skate/menu-view.ts). */
  spot: string;
  look: LineLook;
  /** When each state is, from the start (ms). */
  t: number[];
  states: number[][];
}

/** What the recorder lists. */
export interface HomeLineInfo {
  id: string;
  spot: string;
  /** Shown on the real site too, not just on the previews. */
  live: boolean;
  seconds: number;
}

const SHORT = /^[\w-]{1,24}$/;
const HEX = /^#[0-9a-f]{6}$/i;

/** A recording as it arrives, checked; null if it isn't one. */
export function cleanLine(raw: unknown): Omit<HomeLine, "id"> | null {
  const v = (raw ?? {}) as Partial<HomeLine>;
  if (typeof v.spot !== "string" || !SHORT.test(v.spot)) return null;
  const { char, board, fit } = (v.look ?? {}) as Partial<LineLook>;
  if (typeof char !== "string" || !SHORT.test(char) || !board) return null;
  for (const c of [board.deck, board.grip, board.wheels, board.trucks ?? "#000000"]) if (typeof c !== "string" || !HEX.test(c)) return null;
  const { t, states } = v;
  if (!Array.isArray(t) || !Array.isArray(states) || t.length !== states.length || t.length < 10 || t.length > (LINE_MAX_S * 1000) / LINE_STEP_MS + 20) return null;
  if (!t.every((at, i) => Number.isFinite(at) && at >= (t[i - 1] ?? 0)) || t.at(-1)! > LINE_MAX_S * 1000 + 1000) return null;
  if (!states.every((s) => Array.isArray(s) && s.length === LINE_STATE && s.every((n) => typeof n === "number" && Number.isFinite(n)))) return null;
  return {
    spot: v.spot,
    look: {
      char,
      board: { deck: board.deck, grip: board.grip, wheels: board.wheels, ...(board.trucks ? { trucks: board.trucks } : {}), ...(isBoardShape(board.shape) ? { shape: board.shape } : {}) },
      ...(typeof fit === "string" && fit.length <= 200 ? { fit } : {}),
    },
    t: t.map((at) => Math.round(at)),
    states,
  };
}
