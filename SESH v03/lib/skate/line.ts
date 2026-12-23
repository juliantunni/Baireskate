import { BIGSPINS, COMBO_BASES, COMBO_BONUS, DOUBLES, GRABS, LATE_BONUS, TRICKS, lateName } from "./tricks";

/**
 * A banked line as the game reports it to the server, and the server's own
 * count of it (lib/server/park-rules.ts). The game sends each piece's name,
 * its entry points (before the repeat halving) and how long it was held; the
 * server checks every piece is a real trick worth at most what that trick can
 * pay, that the holds fit in the line's time, and works out the points with
 * the same rules as the combo tracker (score.ts). So a forged request can't
 * invent tricks, pump the multiplier or hold a grind for an hour.
 */
export interface LinePiece {
  /** Its name, as the HUD shows it ("Switch FS 50-50 Grind"). */
  n: string;
  /** Entry points, before halving for repeats. */
  p: number;
  /** Seconds held (grinds, stalls, manuals, grabs). */
  h?: number;
  /** 1: done on the flat almost standing still (pays SLOW_FACTOR, doesn't raise the multiplier). */
  q?: 1;
}

export interface LineReport {
  pieces: LinePiece[];
  /** Seconds from the first piece to the bank (game time). */
  s: number;
}

/** Stance words that make a variant of a trick rather than a different trick. */
const STANCE_WORDS = /^(Switch|Fakie|Nollie) /;

/**
 * What a piece of a line is a variant of, for the multiplier: its name without
 * the stance it was done in. "Kickflip", "Fakie Kickflip", "Switch Kickflip",
 * "Nollie Kickflip" and "Switch Fakie Kickflip" are all the kickflip; "Nollie"
 * is the ollie off the nose. Everything else stays apart (see score.ts).
 */
export function trickFamily(name: string): string {
  let family = name;
  while (STANCE_WORDS.test(family)) family = family.replace(STANCE_WORDS, "");
  return family === "Nollie" || family === "" ? "Ollie" : family;
}

/** Each time the very same trick repeats in a line its points halve again (100%, 50%, 25%…). */
export const REPEAT_FACTOR = 0.5;

/** What a trick on the flat almost standing still pays (physics.ts SLOW_SPEED); it doesn't multiply either. */
export const SLOW_FACTOR = 0.5;

/** Points per second while held, by kind (score.ts uses the same). */
export const HOLD_RATE = { grind: 240, stall: 100, manual: 200, grab: 260 } as const;
export type HoldKind = keyof typeof HOLD_RATE;

/** Entry points of the held pieces at most (a slide pays 200, the most). */
const HOLD_ENTRY_MAX: Record<HoldKind, number> = { grind: 200, stall: 100, manual: 120, grab: 150 };
/** Nobody holds a stall forever (physics.ts STALL_MAX_S is 12); the rest, a generous half minute. */
const HOLD_MAX_S: Record<HoldKind, number> = { grind: 30, stall: 13, manual: 30, grab: 30 };
/** Switch (×1.25), fakie (×1.15) and nollie (×1.35) can stack on one trick: the most a variant pays over its family. */
const VARIANT_MAX = 1.35 * 1.25 * 1.15;

const GRIND_NAMES = ["Nosegrind", "5-0 Grind", "50-50 Grind", "Crooked Grind", "Overcrook Grind", "Feeble Grind", "Smith Grind", "Noseslide", "Tailslide", "Lipslide", "Boardslide"];
const STALL_NAMES = ["Invert", "Rock and Roll", "Disaster", "Blunt Stall", "Nose Blunt", "Tail Stall", "Nose Stall", "Axle Stall"];

/** Every trick family there is: flips, spins, grinds, stalls, manuals and grabs, with what each can pay. */
const FAMILIES: ReadonlyMap<string, { max: number; hold?: HoldKind }> = (() => {
  const map = new Map<string, { max: number; hold?: HoldKind }>();
  const air = (name: string, points: number) => {
    const family = trickFamily(name);
    map.set(family, { max: Math.max(map.get(family)?.max ?? 0, points) });
  };
  for (const def of Object.values(TRICKS)) air(def.name, def.points);
  air("Wallride", 300);
  air("Wallie", 200);
  air("Air", 220);
  // Spins (physics.ts SPIN_POINTS; off a transition they pay 120 more).
  for (const [deg, points] of [["180", 200], ["360", 570], ["540", 1020], ["720", 1720], ["900", 2720]] as const) {
    map.set(`FS ${deg}`, { max: points });
    map.set(`BS ${deg}`, { max: points });
  }
  // Combined tricks (tricks.ts airCombo / spinCombo): each pays at most its parts with the bonus.
  const baseMax = (base: string) => map.get(base)?.max ?? 0;
  const ollieMax = Math.max(baseMax("Ollie"), TRICKS.nollie.points);
  for (const base of COMBO_BASES) {
    if (base === "Ollie") continue;
    map.set(trickFamily(lateName(base)), { max: Math.ceil(baseMax(base) * LATE_BONUS) });
    const double = DOUBLES[base];
    if (double) map.set(double, { max: Math.ceil(baseMax(base) * 2 * COMBO_BONUS) });
  }
  for (const [deg, points] of [["180", 200], ["360", 570], ["540", 1020], ["720", 1720], ["900", 2720]] as const) {
    for (const side of ["FS", "BS"]) {
      // Ollie and spin: the spin's name, paying both.
      map.set(`${side} ${deg}`, { max: points + ollieMax });
      for (const base of COMBO_BASES) if (base !== "Ollie") map.set(`${side} ${deg} ${base}`, { max: Math.ceil((baseMax(base) + points) * COMBO_BONUS) });
    }
  }
  for (const [shove, big] of Object.entries(BIGSPINS)) map.set(big.name, { max: Math.ceil(((map.get(shove)?.max ?? 0) + 200) * COMBO_BONUS) });
  for (const cab of ["Half Cab", "Full Cab"]) {
    const spin = cab === "Half Cab" ? 200 : 570;
    map.set(cab, { max: spin + ollieMax });
    for (const base of COMBO_BASES) if (base !== "Ollie") map.set(`${cab} ${base}`, { max: Math.ceil((baseMax(base) + spin) * COMBO_BONUS) });
  }
  for (const side of ["FS", "BS"]) for (const g of GRIND_NAMES) map.set(`${side} ${g}`, { max: HOLD_ENTRY_MAX.grind, hold: "grind" });
  // Stalls: plain, or FS / BS by the way you turned onto it (a nose stall doesn't turn, but it costs nothing).
  for (const s of STALL_NAMES) for (const side of ["", "FS ", "BS "]) map.set(`${side}${s}`, { max: HOLD_ENTRY_MAX.stall, hold: "stall" });
  map.set("Manual", { max: HOLD_ENTRY_MAX.manual, hold: "manual" });
  map.set("Nose Manual", { max: HOLD_ENTRY_MAX.manual, hold: "manual" });
  for (const g of Object.values(GRABS)) map.set(g, { max: HOLD_ENTRY_MAX.grab, hold: "grab" });
  return map;
})();

/** What kind of hold a piece is (grind, stall, manual or grab), or null for a trick done once. */
export function holdKind(name: string): HoldKind | null {
  return FAMILIES.get(trickFamily(name))?.hold ?? null;
}

/** Longest line counted, and most pieces in one. */
export const LINE_MAX_S = 300;
export const LINE_MAX_PIECES = 80;

export class LineRefused extends Error {}

/**
 * The points a reported line is worth, counted as the combo tracker does:
 * each piece's entry points plus what it earned while held, halved for each
 * time the very same trick was already in the line; times how many different
 * families it had (tricks done almost standing still pay half and don't count there). Throws LineRefused when something in it can't happen.
 */
export function scoreLine(report: unknown): { points: number; base: number; multiplier: number; names: string[] } {
  const r = report as Partial<LineReport> | null;
  if (!r || typeof r !== "object" || !Array.isArray(r.pieces)) throw new LineRefused("combo inválido");
  const seconds = Number(r.s);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > LINE_MAX_S) throw new LineRefused("combo inválido");
  if (r.pieces.length === 0 || r.pieces.length > LINE_MAX_PIECES) throw new LineRefused("combo inválido");
  const seen = new Map<string, number>();
  const families = new Set<string>();
  let base = 0;
  let held = 0;
  let grabbed = 0;
  let airTricks = 0;
  const names: string[] = [];
  for (const piece of r.pieces) {
    const name = typeof piece?.n === "string" ? piece.n : "";
    const family = name.length <= 48 ? FAMILIES.get(trickFamily(name)) : undefined;
    const entry = Number(piece?.p);
    const time = piece?.h === undefined ? 0 : Number(piece.h);
    if (!family || !Number.isFinite(entry) || entry < 0 || !Number.isFinite(time) || time < 0) throw new LineRefused("combo inválido");
    // A variant pays more than its family's plain trick, but never more than all the stances stacked.
    if (entry > Math.ceil(family.max * VARIANT_MAX) + 1) throw new LineRefused("combo inválido");
    if (family.hold) {
      if (time > HOLD_MAX_S[family.hold]) throw new LineRefused("combo inválido");
      if (family.hold === "grab") grabbed += time;
      else held += time;
    } else if (time > 0) throw new LineRefused("combo inválido");
    else if (!/^(FS|BS) \d+$|^Air$/.test(trickFamily(name))) airTricks += 1;
    const repeats = seen.get(name) ?? 0;
    seen.set(name, repeats + 1);
    const weight = REPEAT_FACTOR ** repeats * (piece.q === 1 ? SLOW_FACTOR : 1);
    base += (entry + (family.hold ? HOLD_RATE[family.hold] * time : 0)) * weight;
    if (piece.q !== 1) families.add(trickFamily(name));
    names.push(name);
  }
  // Holds happen one after another (a grab can overlap a grind's air, so it's counted apart); a flip takes a moment.
  const slack = 0.5;
  if (held > seconds + slack || grabbed > seconds + slack || airTricks * 0.18 > seconds + slack) throw new LineRefused("combo inválido");
  const rounded = Math.round(base);
  const multiplier = Math.max(1, families.size);
  return { points: Math.round(rounded * multiplier), base: rounded, multiplier, names };
}
