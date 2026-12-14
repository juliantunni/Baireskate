export type TrickId =
  | "ollie"
  | "nollie"
  | "kickflip"
  | "heelflip"
  | "pop_shuvit"
  | "fs_shuvit"
  | "tre_flip"
  | "hardflip"
  | "nollie_kickflip"
  | "nollie_heelflip"
  | "nollie_tre_flip"
  | "nollie_hardflip"
  | "varial_kickflip"
  | "varial_heelflip"
  | "inward_heelflip"
  | "nollie_varial_kickflip"
  | "nollie_varial_heelflip"
  | "nollie_inward_heelflip"
  | "no_comply"
  | "fs_no_comply"
  | "boneless";

export interface TrickDef {
  id: TrickId;
  name: string;
  points: number;
  /** Board turns around its long axis (kickflip +, heelflip -). */
  roll: number;
  /** Board turns around the vertical axis, in full turns (0.5 = shuvit). */
  yaw: number;
  /** Seconds the board needs to finish its rotation; land before that and you bail. */
  duration: number;
  /** Nose pop: slightly lower, but it counts as harder. */
  nose: boolean;
}

export const TRICKS: Readonly<Record<TrickId, TrickDef>> = {
  ollie: { id: "ollie", name: "Ollie", points: 100, roll: 0, yaw: 0, duration: 0.22, nose: false },
  nollie: { id: "nollie", name: "Nollie", points: 160, roll: 0, yaw: 0, duration: 0.22, nose: true },
  kickflip: { id: "kickflip", name: "Kickflip", points: 300, roll: 1, yaw: 0, duration: 0.4, nose: false },
  heelflip: { id: "heelflip", name: "Heelflip", points: 300, roll: -1, yaw: 0, duration: 0.4, nose: false },
  pop_shuvit: { id: "pop_shuvit", name: "Pop Shuvit", points: 250, roll: 0, yaw: 0.5, duration: 0.36, nose: false },
  fs_shuvit: { id: "fs_shuvit", name: "FS Pop Shuvit", points: 260, roll: 0, yaw: -0.5, duration: 0.36, nose: false },
  tre_flip: { id: "tre_flip", name: "360 Flip", points: 650, roll: 1, yaw: 1, duration: 0.52, nose: false },
  // Hardflip: a kickflip with a frontside shove-it (it flips the kickflip's way).
  hardflip: { id: "hardflip", name: "Hardflip", points: 520, roll: 1, yaw: -0.5, duration: 0.48, nose: false },
  // Varials: a flip and a 180 shove-it. Kickflip + BS shove; heelflip + FS shove; inward: heelflip + BS shove.
  varial_kickflip: { id: "varial_kickflip", name: "Varial Kickflip", points: 450, roll: 1, yaw: 0.5, duration: 0.46, nose: false },
  varial_heelflip: { id: "varial_heelflip", name: "Varial Heelflip", points: 470, roll: -1, yaw: -0.5, duration: 0.46, nose: false },
  inward_heelflip: { id: "inward_heelflip", name: "Inward Heelflip", points: 560, roll: -1, yaw: 0.5, duration: 0.48, nose: false },
  nollie_kickflip: { id: "nollie_kickflip", name: "Nollie Kickflip", points: 420, roll: 1, yaw: 0, duration: 0.42, nose: true },
  nollie_heelflip: { id: "nollie_heelflip", name: "Nollie Heelflip", points: 420, roll: -1, yaw: 0, duration: 0.42, nose: true },
  nollie_tre_flip: { id: "nollie_tre_flip", name: "Nollie 360 Flip", points: 880, roll: 1, yaw: 1, duration: 0.54, nose: true },
  nollie_hardflip: { id: "nollie_hardflip", name: "Nollie Hardflip", points: 700, roll: 1, yaw: -0.5, duration: 0.5, nose: true },
  // No comply 180: the front foot steps off onto the ground, the back foot pops the tail and the rider and
  // board turn round together (backside or frontside): you land rolling fakie. Low, quick.
  no_comply: { id: "no_comply", name: "BS No Comply 180", points: 280, roll: 0, yaw: 0, duration: 0.25, nose: false },
  fs_no_comply: { id: "fs_no_comply", name: "FS No Comply 180", points: 280, roll: 0, yaw: 0, duration: 0.25, nose: false },
  // Boneless: the front foot off onto the ground, the hand grabs the board and you jump up with it.
  boneless: { id: "boneless", name: "Boneless", points: 240, roll: 0, yaw: 0, duration: 0.3, nose: false },
  nollie_varial_kickflip: { id: "nollie_varial_kickflip", name: "Nollie Varial Kickflip", points: 610, roll: 1, yaw: 0.5, duration: 0.48, nose: true },
  nollie_varial_heelflip: { id: "nollie_varial_heelflip", name: "Nollie Varial Heelflip", points: 640, roll: -1, yaw: -0.5, duration: 0.48, nose: true },
  nollie_inward_heelflip: { id: "nollie_inward_heelflip", name: "Nollie Inward Heelflip", points: 760, roll: -1, yaw: 0.5, duration: 0.5, nose: true },
};

/** Tricks that don't need a pop (you're already airborne) are every flip/shuv; the plain ollie only pops (and a no comply, a foot on the ground). */
export const POP_ONLY: ReadonlySet<TrickId> = new Set(["ollie", "nollie", "no_comply", "fs_no_comply", "boneless"]);
/** Popped with the left stick pulled back, a shove-it flick is a no comply that way round. */
export const NO_COMPLY_OF: Partial<Record<TrickId, TrickId>> = { pop_shuvit: "no_comply", fs_shuvit: "fs_no_comply" };
/** ...and an ollie flick (straight up) a boneless. */
export const BONELESS_OF: Partial<Record<TrickId, TrickId>> = { ollie: "boneless" };

/** Stick positions, quantized to 8 directions (screen space: up is forward). */
export type Token = "U" | "UR" | "R" | "DR" | "D" | "DL" | "L" | "UL";

const TOKENS: readonly Token[] = ["R", "DR", "D", "DL", "L", "UL", "U", "UR"];
/** Share of the stick travel the knob must reach to register a direction. */
const TOKEN_RADIUS = 0.55;

export function tokenFor(x: number, y: number): Token | null {
  if (Math.hypot(x, y) < TOKEN_RADIUS) return null;
  // Screen y grows downward, so atan2(y, x) runs clockwise from the right.
  const index = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  return TOKENS[(index + 8) % 8] ?? null;
}

const isDown = (t: Token | undefined) => t === "D" || t === "DL" || t === "DR";
const isUp = (t: Token | undefined) => t === "U" || t === "UL" || t === "UR";

/**
 * Skate-style flick-it: the stick is pulled into the tail (down) and flicked
 * toward the nose. Where the flick ends picks the flip; swinging around the
 * left or right side on the way up adds a shuv (360 flip / hardflip).
 */
export function recognize(tokens: readonly Token[]): TrickId | null {
  if (tokens.length === 0) return null;
  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  const viaLeft = tokens.some((t, i) => i > 0 && i < tokens.length - 1 && (t === "L" || t === "UL" || t === "DL"));
  const viaRight = tokens.some((t, i) => i > 0 && i < tokens.length - 1 && (t === "R" || t === "UR" || t === "DR"));

  // Varials: half a 360 flip. From the side (left = backside shove, right = frontside) up to the top
  // a varial kickflip / varial heelflip; down to the bottom, the nollie ones.
  if (tokens.length > 1 && (first === "L" || first === "R")) {
    if (last === "U") return first === "L" ? "varial_kickflip" : "varial_heelflip";
    if (last === "D") return first === "L" ? "nollie_varial_kickflip" : "nollie_varial_heelflip";
  }

  // The nollie side: the same gestures upside down (pull up, flick down).
  // Round the left is a backside shove, round the right a frontside one: to D or DL the 360 flip,
  // to D or DR the hardflip; round the left and on past the bottom to DR, the inward heelflip.
  if (isUp(first) && tokens.length > 1 && isDown(last)) {
    const round = tokens.length >= 3;
    if (last === "D") {
      if (viaLeft && round) return "nollie_tre_flip";
      if (viaRight && round) return "nollie_hardflip";
      return "nollie";
    }
    if (last === "DL") return viaLeft && round ? "nollie_tre_flip" : "nollie_kickflip";
    if (last === "DR") {
      if (viaLeft && round) return "nollie_inward_heelflip";
      return viaRight && round ? "nollie_hardflip" : "nollie_heelflip";
    }
    return "nollie";
  }

  // Pulled back (down) and flicked up: round the left side is a backside shove (pop shuvit), round the
  // right a frontside one. Up to the top or its corner: 360 flip (left) / hardflip (right); round the
  // left and on past the top to the heel corner: inward heelflip (backside shove, heelflip).
  if (isDown(first) && tokens.length > 1) {
    const round = tokens.length >= 3;
    if (last === "U") {
      if (viaLeft && round) return "tre_flip";
      if (viaRight && round) return "hardflip";
      return "ollie";
    }
    if (last === "UL") return viaLeft && round ? "tre_flip" : "kickflip";
    if (last === "UR") {
      if (viaLeft && round) return "inward_heelflip";
      return viaRight && round ? "hardflip" : "heelflip";
    }
    if (last === "L" || last === "DL") return "pop_shuvit";
    if (last === "R" || last === "DR") return "fs_shuvit";
    return null;
  }

  // Forgiving single flicks (no pull-down first).
  switch (last) {
    case "U":
      return "ollie";
    case "UL":
      return "kickflip";
    case "UR":
      return "heelflip";
    case "L":
      return "pop_shuvit";
    case "R":
      return "fs_shuvit";
    // Flicked down (and let go at once; held, it's a manual): the nollie ones.
    case "D":
      return "nollie";
    case "DL":
      return "nollie_kickflip";
    case "DR":
      return "nollie_heelflip";
    default:
      return null;
  }
}

/** How long a swing round the side can rest at the top before it pops (a quick flick that goes on round doesn't). */
export const SWING_REST_S = 0.07;

/**
 * Collects one gesture from a virtual stick (-1..1 on each axis). Fires when
 * the stick is released, or as soon as a pulled-back stick reaches the nose
 * so the pop feels instant.
 */
export class FlickRecognizer {
  private tokens: Token[] = [];
  private active = false;
  private fired = false;

  begin(): void {
    this.tokens = [];
    this.active = true;
    this.fired = false;
    this.waiting = -1;
  }

  /** Seconds a swing round the side has rested at the top (it may still be going on round: see move). */
  private waiting = -1;

  /** Returns a trick when the gesture completes mid-drag. */
  move(x: number, y: number): TrickId | null {
    if (!this.active || this.fired) return null;
    const token = tokenFor(x, y);
    if (!token || this.tokens[this.tokens.length - 1] === token) return null;
    this.tokens.push(token);
    const last = token;
    this.waiting = -1;
    // From the side straight up to the top: a varial, at once.
    if (this.tokens.length >= 2 && (this.tokens[0] === "L" || this.tokens[0] === "R") && last === "U") {
      this.fired = true;
      return recognize(this.tokens);
    }
    // Pulled back and now at the nose: pop right away, unless a swing round the left may still go on
    // round (at the top a 360 flip, on to UR an inward heelflip): then it pops when the stick stops
    // there a moment (tick) or lets go.
    if (this.tokens.length >= 2 && isDown(this.tokens[0]) && isUp(last)) {
      const round = this.tokens.length >= 3;
      const viaLeft = round && this.tokens.slice(1, -1).some((t) => t === "L" || t === "UL" || t === "DL");
      const viaRight = round && this.tokens.slice(1, -1).some((t) => t === "R" || t === "UR" || t === "DR");
      const goingOn = viaLeft && !viaRight && last === "U";
      if (goingOn) {
        this.waiting = 0;
        return null;
      }
      this.fired = true;
      return recognize(this.tokens);
    }
    return null;
  }

  /** A swing that stopped at the top long enough pops what it is so far. */
  tick(dt: number): TrickId | null {
    if (!this.active || this.fired || this.waiting < 0) return null;
    this.waiting += dt;
    if (this.waiting < SWING_REST_S) return null;
    this.fired = true;
    return recognize(this.tokens);
  }

  end(): TrickId | null {
    if (!this.active) return null;
    this.active = false;
    if (this.fired) return null;
    return recognize(this.tokens);
  }

  get isActive(): boolean {
    return this.active;
  }
}

const NOLLIE_OF: Partial<Record<TrickId, TrickId>> = {
  ollie: "nollie",
  kickflip: "nollie_kickflip",
  heelflip: "nollie_heelflip",
  tre_flip: "nollie_tre_flip",
  hardflip: "nollie_hardflip",
  varial_kickflip: "nollie_varial_kickflip",
  varial_heelflip: "nollie_varial_heelflip",
  inward_heelflip: "nollie_inward_heelflip",
};

/**
 * In nollie position (left stick flicked all the way up) every flick pops off
 * the nose: the named nollie tricks where they exist, otherwise a nollie
 * version of the same trick worth a bit more.
 */
export function inNollieStance(def: TrickDef): TrickDef {
  if (def.nose) return def;
  const mapped = NOLLIE_OF[def.id];
  if (mapped) return TRICKS[mapped];
  return { ...def, name: `Nollie ${def.name}`, points: Math.round(def.points * 1.35), nose: true };
}

/** Grabs by the direction the right stick is held (screen space, up = nose). */
export const GRABS: Readonly<Record<Token, string>> = {
  U: "Nosegrab",
  D: "Tailgrab",
  L: "Melon",
  R: "Indy",
  UL: "Japan",
  UR: "Airwalk",
  DL: "Stalefish",
  DR: "Benihana",
};

// --- Combined tricks -------------------------------------------------------------

/** "Fakie Nollie Kickflip" → stance words ("Fakie Nollie ") and the trick ("Kickflip"); a plain nollie is an ollie off the nose. */
export function splitStance(name: string): { stance: string; base: string } {
  const m = /^((?:Switch |Fakie |Nollie )*)(.*)$/.exec(name);
  let stance = m?.[1] ?? "";
  let base = m?.[2] ?? name;
  if (base === "Nollie") {
    base = "Ollie";
    stance += "Nollie ";
  }
  return { stance, base };
}

/** The tricks a spin, a late flick or a second flick can combine with (not wallrides, airs…). */
export const COMBO_BASES: readonly string[] = [
  ...new Set(Object.values(TRICKS).filter((d) => !/No Comply|Boneless/.test(d.name)).map((d) => splitStance(d.name).base)),
];

/** A late flick's name (popped as an ollie, flicked once already up). */
const LATE_NAMES: Readonly<Record<string, string>> = { "Pop Shuvit": "Shove-it", "FS Pop Shuvit": "FS Shove-it" };
/** The same flick twice in one air. */
export const DOUBLES: Readonly<Record<string, string>> = {
  "Pop Shuvit": "360 Shove-it",
  "FS Pop Shuvit": "FS 360 Shove-it",
  Kickflip: "Double Kickflip",
  Heelflip: "Double Heelflip",
};
/** A 360 Shove-it with a 180 of the body the same way round is a Bigspin. */
export const BIGSPINS: Readonly<Record<string, { spin: string; name: string }>> = {
  "360 Shove-it": { spin: "BS 180", name: "Bigspin" },
  "FS 360 Shove-it": { spin: "FS 180", name: "FS Bigspin" },
};
/** What a late flick pays over the plain one, and a combination (spin + flip, doubles) over its parts. */
export const LATE_BONUS = 1.3;
export const COMBO_BONUS = 1.2;

export const lateName = (base: string) => `Late ${LATE_NAMES[base] ?? base}`;

/**
 * A second flick in the same air: after a plain ollie it's a late one (Late
 * Shove-it, Late Kickflip); the same flick again makes one trick of the two
 * (360 Shove-it, Double Kickflip) that takes the first one's place. Else null.
 */
export function airCombo(prev: TrickDef, next: TrickDef): { def: TrickDef; replaces: boolean } | null {
  const p = splitStance(prev.name);
  const n = splitStance(next.name);
  if (!COMBO_BASES.includes(n.base) || n.base === "Ollie") return null;
  if (p.base === "Ollie") return { def: { ...next, name: `${n.stance}${lateName(n.base)}`, points: Math.round(next.points * LATE_BONUS) }, replaces: false };
  const double = DOUBLES[n.base];
  if (double && p.base === n.base) {
    return { def: { ...next, name: `${p.stance}${double}`, points: Math.round((prev.points + next.points) * COMBO_BONUS) }, replaces: true };
  }
  return null;
}

/**
 * A spin landed with the one flick of its jump, as one trick: "FS 180 Kickflip",
 * "BS 360 Heelflip"; with a plain ollie just the spin ("FS 180"); fakie and
 * spun backside, a half cab or a full cab ("Half Cab Kickflip"). Null when the
 * jump's trick doesn't combine (a wallride, an air) or the spin is a plain air.
 * A 360 Shove-it and a 180 the same way: a Bigspin.
 */
export function spinCombo(trick: TrickDef, spin: { name: string; points: number }): { name: string; points: number } | null {
  const m = /^(FS|BS) (\d+)$/.exec(spin.name);
  if (!m) return null;
  let { stance, base } = splitStance(trick.name);
  const big = BIGSPINS[base];
  if (big && big.spin === spin.name) return { name: `${stance}${big.name}`, points: Math.round((trick.points + spin.points) * COMBO_BONUS) };
  if (!COMBO_BASES.includes(base)) return null;
  let spinName = spin.name;
  if (stance.includes("Fakie ") && m[1] === "BS" && (m[2] === "180" || m[2] === "360")) {
    stance = stance.replace("Fakie ", "");
    spinName = m[2] === "180" ? "Half Cab" : "Full Cab";
  }
  const name = base === "Ollie" ? `${stance}${spinName}` : `${stance}${spinName} ${base}`;
  const points = base === "Ollie" ? trick.points + spin.points : Math.round((trick.points + spin.points) * COMBO_BONUS);
  return { name, points };
}
