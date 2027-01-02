import type { Outfit } from "../outfit/types";
/**
 * Legacy: the park remembers. Shared by the game (client) and the park server.
 *
 *   - Wear: rolling slowly dirties the concrete, braking and sliding leave wheel
 *     marks. Kept as a picture of the floor seen from above (a PNG, `base`) plus
 *     the marks made since (`marks`), which every player replays on top.
 *   - Graffiti: strokes painted anywhere in the park, kept as 3D ribbons.
 *   - Profiles: each player's coins (earned with combos, spent on colours and
 *     tools), what they've bought and their best combo.
 */
import type { LineReport } from "@/lib/skate/line";

/** Paint tools: a marker draws a hard, thin line; a spray can a soft, wider one. */
export type GraffitiTool = "marker" | "spray";

export interface GraffitiStroke {
  id: string;
  author: string;
  tool: GraffitiTool;
  /** CSS hex colour, e.g. "#ff3366". */
  color: string;
  /** Line width in world units (15 units = 1 m). */
  width: number;
  /**
   * Points in three.js space (x, height, y of the park), each followed by the
   * surface normal there: x, h, y, nx, nh, ny, … rounded to 0.01.
   */
  pts: number[];
  /** Point indices where the line jumps to another surface (a new piece starts). */
  breaks: number[];
  /**
   * How far the surface reaches either side of each point (left, right; at most
   * half the width), measured while painting: the paint stops at an edge
   * instead of hanging off it. Missing (older strokes): the full width.
   */
  reach?: number[];
  /** Same, past the stroke's first and last point (its rounded ends). */
  caps?: [number, number];
  /** Milliseconds since 1970, when it was painted. */
  at: number;
  /** Already thinned out (lib/legacy/simplify.ts). */
  lite?: true;
}

/**
 * One wear mark on the floor, in park coordinates (x, y; 15 units = 1 m):
 *   - dirt: rolling greys the concrete a little more on every pass;
 *   - skid: black rubber from a powerslide or a hard landing;
 *   - scuff: a shoe dragged to brake;
 *   - clean: scrubbed back to clean concrete.
 */
export type WearKind = "dirt" | "skid" | "scuff" | "clean";

export interface WearMark {
  /** Order on the server (set by it); marks are replayed in this order. */
  seq: number;
  kind: WearKind;
  /** Width in world units and opacity (0..1) of the line. */
  w: number;
  a: number;
  /** x, y, x, y, … rounded to 0.1. */
  pts: number[];
}

export interface WearState {
  /** The floor as a PNG data URL (everything up to mark `upto`), or null while it's clean. */
  base: string | null;
  upto: number;
  /** Marks after `upto`, in order. */
  marks: WearMark[];
  /** Changes when the floor is cleaned or a new base is saved: clients then redraw it all. */
  epoch: number;
}

export interface ParkSnapshot {
  /** Changes with every edit, so a client can ask "anything new?". */
  rev: number;
  strokes: GraffitiStroke[];
  wear: WearState;
}

/**
 * Answer to GET /api/park?since=<rev>&seq=<last mark>: what changed since then.
 * Strokes come with `author` swapped for a public tag (see `authorTag`), never the player's id.
 */
export interface ParkSync {
  rev: number;
  /** true: `strokes` is the whole list; false: only the new ones, and `erased` says which went. */
  full: boolean;
  strokes: GraffitiStroke[];
  erased: string[];
  /** The floor's state without its picture (GET /api/park?wear=1 has it) and the marks after `seq`. */
  wear: { epoch: number; upto: number; marks: WearMark[] };
  /** The park is shared online: each player can only erase their own graffiti and nobody cleans the floor. */
  shared: boolean;
  /** There's more to come (a big park arrives in parts): ask again right away, from `rev` and the last mark. */
  more?: boolean;
}

/** Answer to GET /api/park?wear=1: the floor's picture and every mark after it. */
export interface WearBase {
  epoch: number;
  upto: number;
  base: string | null;
  marks: WearMark[];
}

/**
 * A skateboard of the player's collection: deck (the graphic underneath), grip tape and wheel colours,
 * plus marker drawings on the grip (top) and on the graphic (bottom), as PNG data URLs (BOARD_ART_W x
 * BOARD_ART_H: the board's length across, its width down; nose on the right).
 */
export interface BoardDesign {
  id: string;
  name: string;
  deck: string;
  grip: string;
  wheels: string;
  /** The trucks' colour (older boards have none: the stock steel). */
  trucks?: string;
  top: string | null;
  bottom: string | null;
  /** The Tabla Pro: the player's name it's printed with ("" not yet; gone once they draw over it). */
  model?: string;
  /** The deck's outline: none is the stock popsicle; "vieja", the old-school one the SESH's winner gets; "setentera", Christian's (board-art.ts). */
  shape?: BoardShape;
}
export const BOARD_SHAPES = ["vieja", "setentera"] as const;
export type BoardShape = (typeof BOARD_SHAPES)[number];
export const isBoardShape = (v: unknown): v is BoardShape => BOARD_SHAPES.includes(v as BoardShape);

export const BOARD_ART_W = 512;
export const BOARD_ART_H = 146;
/** A new blank board for the collection costs this many coins (the first is free). */
export const BOARD_PRICE = 60;
export const MAX_BOARDS = 12;
/** Largest drawing a board side may carry (characters of data URL). */
export const MAX_BOARD_ART = 400_000;

// Underneath, plain wood (Julián, 2-ene-2027: for boards made from then on; the ones players had keep their colour).
export const DEFAULT_BOARD: BoardDesign = { id: "b-1", name: "Tabla 1", deck: "#dba364", grip: "#34303e", wheels: "#f8f0d0", trucks: "#a8b0c8", top: null, bottom: null };

export interface PlayerProfile {
  id: string;
  /** The board collection and which one you ride. */
  boards: BoardDesign[];
  activeBoard: string;
  /** Coins to spend in the graffiti shop. */
  coins: number;
  /** Shop items bought (ids from legacy/unlocks). */
  owned: string[];
  /** The biggest combo ever banked. */
  bestCombo: number;
  /** Paint left in each colour's can (see legacy/paint.ts); missing in profiles from before cans. */
  paint?: Record<string, number>;
  /** The colour of your own can (legacy/paint.ts: CUSTOM_COLOR), once you have it. */
  customColor?: string;
  /** Quests done (their rewards paid), and when. */
  quests?: Record<string, number>;
  /** Coins from combos today (capped at DAILY_COIN_CAP): `id` is "day-<dayNumber>". */
  session?: { id: string; earned: number; since: number };
  /** Coins earned playing as a guest on this device, not yours yet: they move to your account when you sign in. */
  pending?: number;
  /** Talking to Diógenes: the last day (dayNumber), the streak, and the longest one. */
  daily?: { day: number; streak: number; best: number };
  /** Competition modes won at least once ("skate", "race"…), for the achievements. */
  wonModes?: string[];
  /** Prestige from competitions won (lib/comp/prestige.ts), and the last competitions it was paid for. */
  prestige?: number;
  prestigeComps?: string[];
  /** When the server last counted one of your lines: the next one can't have lasted longer than the time since. */
  lineAt?: number;
  /** Others see the drawings on the board you ride (and can look at it closely). Missing: yes. */
  boardPublic?: boolean;
  /** Your public tag (see authorTag), kept so your public board can be found by it. */
  tag?: string;
  /** Months (YYYY-MM) you finished first in the monthly ranking: the champion's plaque. */
  champion?: string[];
  /** Months whose ranking prize was paid to you (once each). */
  monthPrizes?: string[];
  /** Where you finished those months (YYYY-MM → place): the ranking plaques. */
  ranks?: Record<string, number>;
  /** Competitions won (paid prestige for). */
  compWins?: number;
  /** Park achievements unlocked (lib/achievements.ts), and when. */
  achievements?: Record<string, number>;
  /** Tricks learned (lib/progress/catalog.ts ids): "Progreso". */
  learned?: string[];
  /** Tricks whose first landing was paid (NEW_TRICK_COINS each, once). */
  trickPaid?: string[];
  /** Came with someone's invitation (lib/invite.ts): their public tag, and when it paid. */
  invite?: { by: string; paidAt?: number };
  /** Invitations of yours that paid you. */
  invited?: number;
  /** Regulars met, news and updates read (lib/seen.ts): not told again on any device. */
  seen?: string[];
  /** What they wear (lib/outfit): one piece per category, each bought (or free). */
  outfit?: Outfit;
}

/** What others see when they look you up ("Chusmear"): your board and your record. */
export interface PublicCard {
  board: BoardDesign | null;
  prestige: number;
  /** Achievements unlocked. */
  achievements: number;
  /** Competitions won. */
  compWins: number;
  /** Tricks learned (of TRICK_TOTAL). */
  tricks: number;
  /** Months you made the monthly podium, and where (newest first). */
  plaques: { month: string; place: number }[];
  /** The crew you're in, by name (none: not in one). */
  crew?: string;
}

/** What someone reports to the moderators: a chat line or a graffiti. */
export interface ParkReport {
  kind: "chat" | "graffiti";
  /** The public tag of who said or painted it. */
  target: string;
  /** Their name as shown, for the moderators. */
  name?: string;
  /** The chat line, or the graffiti's stroke ids (comma-separated). */
  text?: string;
  ids?: string[];
  /** Where (graffiti): park x, y. */
  spot?: { x: number; y: number };
  /**
   * Filed by the automatic graffiti check (lib/server/graffiti-check.ts), never by the game: `bad` (it erased the
   * piece) or `unsure` (left for a moderator), and why, with the picture it looked at (a data: URL).
   */
  auto?: { verdict: "bad" | "unsure"; reason: string; png?: string };
}

/** Requests to the park server (POST /api/park). */
export type ParkOp =
  /** `free`: painted by a moderator, anywhere (set by the server after checking, never by the game). */
  | { op: "stroke"; stroke: GraffitiStroke; free?: boolean }
  | { op: "erase"; player: string; ids: string[] }
  | { op: "clearGraffiti"; player: string }
  | { op: "marks"; marks: Omit<WearMark, "seq">[] }
  | { op: "wearBase"; png: string; upto: number; epoch: number }
  | { op: "clearWear" }
  /** `line`: the line itself (lib/skate/line.ts); the server counts the points from it, `points` is only what the game showed. */
  | { op: "combo"; player: string; points: number; line?: LineReport; name?: string; char?: string; session?: string }
  /** A guest's combo (not signed in): counted the same, but its coins wait in `pending` until they sign in. */
  | { op: "guestCombo"; player: string; points: number; line?: LineReport; session?: string }
  /** Talked to Diógenes today: the day's coins and the streak (once a day, the server's day). */
  | { op: "daily"; player: string }
  | { op: "boardSave"; player: string; board: BoardDesign }
  | { op: "boardSelect"; player: string; id: string }
  | { op: "boardBuy"; player: string }
  | { op: "boardPublic"; player: string; on: boolean }
  | { op: "report"; player: string; report: ParkReport }
  /** `hex`: for your own colour's can, the colour (changing it is free while the can is full). */
  | { op: "buy"; player: string; item: string; hex?: string }
  | { op: "profile"; player: string }
  | { op: "quest"; player: string; quest: string }
  | { op: "achievement"; player: string; id: string }
  /** Tricks learned (catalog ids): added to the ones already there. */
  | { op: "learn"; player: string; ids: string[] }
  /** What you've been told already (lib/seen.ts): added to what was there. */
  | { op: "seen"; player: string; ids: string[] }
  | { op: "outfit"; player: string; outfit: Outfit }
  /** A competition won: the server checks with the live server before paying (as prestigeGrant, which only it sends). */
  | { op: "prestige"; player: string; comp: string }
  /** A SESH won: the server checks with the live server, then gives its board (as seshBoard). */
  | { op: "seshWin"; player: string; sesh: string }
  /** The SESH event's winner's board (rewards.ts SESH_BOARD): only the server sends it, once it has checked they won. */
  | { op: "seshBoard"; player: string }
  | { op: "prestigeGrant"; player: string; comp: string; points: number; mode?: string };

/** One row of the weekly ranking (GET /api/park?top=1). `tag` is the player's public tag, never their id. */
export interface WeeklyEntry {
  tag: string;
  name: string;
  char: string;
  best: number;
  /** Weekly ranking: the points this place scores for the month (top 5 only). */
  points?: number;
}

/** The week's skaters by biggest combo (everyone, up to a long list); it starts over every Monday at 00:00 (Buenos Aires). The top 5 score points for the month. */
export interface WeeklyTop {
  week: string;
  /** Milliseconds since 1970 when this week's ranking ends. */
  endsAt: number;
  top: WeeklyEntry[];
  /** Who won last week (null: nobody skated). */
  last?: { tag: string; name: string; best: number } | null;
  /** How many skated this week (the list may be cut). */
  total?: number;
}

/** One row of the monthly ranking, with its place's prize. `best`: biggest combo of its weeks. */
export interface MonthlyEntry extends WeeklyEntry {
  /** The month's points (from the weekly top 5s). */
  points: number;
  /** Weeks won. */
  wins: number;
  prize: MonthPrize | null;
}

/** What a place in the monthly ranking pays when the month closes. */
export interface MonthPrize {
  coins: number;
  prestige: number;
  /** First place: the champion's plaque. */
  plaque?: boolean;
}

/** The month's best (GET /api/park?top=month): top 5 by points from the weekly top 5s; from the 1st to the last day of the month (Buenos Aires). The top 3 win prizes. */
export interface MonthlyTop {
  /** YYYY-MM */
  month: string;
  endsAt: number;
  top: MonthlyEntry[];
  /** Last month's winner: the reigning champion (a crown by their name). */
  champion: (WeeklyEntry & { month: string }) | null;
}

/** Someone on a month's podium, as they were when it was taken. */
export interface PodiumEntry {
  /** 1, 2 or 3 (a deleted account leaves its step empty). */
  place: number;
  name: string;
  char: string;
  outfit: Outfit;
}
/** A closed month's podium: its Polaroid hangs on the fence by the entrance. */
export interface Podium {
  /** YYYY-MM */
  month: string;
  top: PodiumEntry[];
}
/** GET /api/park?podiums=1, newest first, and the month being played now. */
export interface Podiums {
  podiums: Podium[];
  next: { month: string; endsAt: number };
}
/** GET /api/park?podium=<month>: the boards they carry, by place (apart: their drawings weigh). */
export type PodiumBoards = Record<string, BoardDesign>;

/** Wear canvas resolution: pixels per world unit. */
export const WEAR_PX = 3;
/** When this many points of marks pile up after the base, a client folds them into a new base. */
export const WEAR_COMPACT_POINTS = 6000;
/** Limits the server enforces. */
export const MAX_STROKE_POINTS = 4000;
export const MAX_STROKES = 15000;
/** The floor keeps this many marks: each new one rubs out the oldest. */
export const WEAR_MAX_MARKS = 3000;
