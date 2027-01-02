import { PHYS } from "./constants";
import { prefs } from "./prefs";
import { controls, type BoardEnd, type Stance } from "./input";
import { TAU, angleDiff, clamp, lerp, projectOnSegment, wrapAngle } from "./math";
import { BONELESS_OF, GRABS, NO_COMPLY_OF, POP_ONLY, TRICKS, airCombo, inNollieStance, spinCombo, type TrickDef, type TrickId } from "./tricks";
import {
  GRIND_LINES,
  lineHeight,
  GRIND_LINE_BY_ID,
  OBSTACLES,
  SPAWN,
  SHELLS,
  bowlAt,
  heightAt,
  roofAt,
  inPool,
  onVertWall,
  hoodPlane,
  lobeDistance,
  poolAt,
  isBlocked,
  wallAt, wallSlide,
  isSlow,
  transitionAt,
  onBank,
  floorSlope,
  floorAt,
  deckAt,
  ceilingAt,
  type GrindLine,
  hubbaEscape,
  pipeInset,
} from "./world";

export type SkaterMode = "ride" | "air" | "grind" | "bail";

export interface ManualState {
  nose: boolean;
  balance: number;
  balanceVel: number;
  time: number;
  /** Shakier from the start by this much: the manuals already in the combo (PHYS.manualFatigue each). */
  fatigue: number;
}

export interface GrabState {
  name: string;
  time: number;
}
export type GrindStyle = "grind" | "crooked" | "slide" | "stall";

/**
 * Keeps a transition air lined up with the wall you launched from, so you
 * come back down onto it (THPS / Skate style): either a fixed distance from a
 * bowl's center, or a fixed plane across a quarter pipe.
 */
export type VertLock = { kind: "bowl"; cx: number; cy: number; r: number } | { kind: "plane"; ox: number; oy: number; nx: number; ny: number };

export interface ActiveTrick {
  def: TrickDef;
  t: number;
}

export interface GrindState {
  line: GrindLine;
  s: number;
  dir: 1 | -1;
  speed: number;
  style: GrindStyle;
  name: string;
  balance: number;
  balanceVel: number;
  time: number;
  /** Board angle offset from the line while sliding (+/- 90 deg); riding it fakie adds a half turn. */
  boardOffset: number;
  /** Grinding it tail first (locked on rolling fakie): you ride away fakie. */
  fakie?: boolean;
}

/** Riding up a column off its transition: scored like a trick. */
const WALLRIDE: TrickDef = { id: "ollie", name: "Wallride", points: 300, roll: 0, yaw: 0, duration: 0, nose: false };
const WALLIE: TrickDef = { id: "ollie", name: "Wallie", points: 200, roll: 0, yaw: 0, duration: 0, nose: false };
/** How far off the wall the wheels ride (world units). */
const WALL_STANDOFF = 3.1;
/** Share of the air's gravity while wallriding: the wall holds you up a little, so you ride an arc along it. */
const WALL_GRAVITY = 0.7;
/** Longest a wallride lasts (seconds) before you drop off it. */
const WALL_MAX_S = 1.6;
/** Fastest you start up a wall (it takes the rest of the climb): an arc a couple of metres high at most. */
const WALL_MAX_UP = 85;
/** Slowest you can be going along (or up) a wall to ride it. */
const WALL_MIN_SPEED = 40;
/** Most the wall can turn away from the face you got on (radians): past a corner you're off it. */
const WALL_MAX_TURN = 0.35;

export type SkateEvent =
  | { type: "pop"; nose: boolean }
  /** `slow` (here and below): done on the flat almost standing still (SLOW_SPEED): it pays half and doesn't multiply (score.ts). */
  /** `replaces`: it takes the place of the jump's last trick (a 360 Shove-it out of two shuvits). */
  | { type: "trick"; trick: TrickDef; replaces?: boolean; slow?: boolean }
  /** `spin.replaces`: the spin and the jump's one trick land as one ("FS 180 Kickflip"): it takes that trick's place. */
  /** `feel`: how straight a trick's landing was: "clean", or "sketchy" (barely saved). Nothing if in between, or no trick. */
  | { type: "land"; hard: boolean; spin: { name: string; points: number; replaces?: boolean } | null; feel?: "clean" | "sketchy"; slow?: boolean }
  | { type: "grindStart"; name: string; style: GrindStyle; kind: GrindLine["kind"] }
  | { type: "grindEnd" }
  | { type: "bail"; reason: string }
  | { type: "manualStart"; name: string; slow?: boolean }
  | { type: "manualEnd" }
  | { type: "grabStart"; name: string; slow?: boolean }
  | { type: "grabEnd" }
  | { type: "stance"; stance: Stance; switchStance: boolean }
  | { type: "kick" }
  /** Off the board (walking) or back on it. */
  | { type: "foot"; on: boolean }
  /** A jump on foot. */
  | { type: "hop" }
  | { type: "wallTap" };

export interface Skater {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  mode: SkaterMode;
  /** Vertical speed implied by the terrain while riding (to launch off lips). */
  groundVz: number;
  pushing: boolean;
  braking: boolean;
  /** 0..1 crouch, shown while popping and in the air. */
  crouch: number;
  trick: ActiveTrick | null;
  airSpin: number;
  airTime: number;
  /** Launched straight up off a transition: lands facing back down it. */
  vert: boolean;
  vertLock: VertLock | null;
  grind: GrindState | null;
  bailTime: number;
  lastLineId: string | null;
  regrindCooldown: number;
  /** Distance travelled while pushing, drives the kick animation. */
  pushClock: number;
  /** O/N button: tricks pop off the tail (ollie) or the nose (nollie). */
  stance: Stance;
  /** Riding with the other foot forward (circle the left stick). */
  switchStance: boolean;
  /** Rolling backwards (tail first): fakie. */
  fakie: boolean;
  /** Drawn heading minus real heading: the board swinging round after a quick turnaround (decays to 0). */
  turnLag: number;
  /** Braking fast: the board is turned sideways. */
  powerslide: boolean;
  /** Which way the last powerslide turned (the stick's side: 1 or -1); a straight one keeps it. */
  slideSide: number;
  manual: ManualState | null;
  grab: GrabState | null;
  /** Seconds left in the current kick, its speed, and when the last one started (sim time). */
  kickLeft: number;
  kickBoost: number;
  lastKickAt: number;
  /** Riding a shell (full pipe or cradle): its index in SHELLS, and whether the wheels touch it. (vx, vy, vz) is then the full 3D velocity. */
  shell: { id: number; contact: boolean } | null;
  /** Tic-tacs: seconds left of the nose lifted for a turn at a crawl, and which way the last one went. */
  ticTac: number;
  ticTacSide: number;
  ticTacNose: boolean;
  /** Board frame on a shell (forward and up, unit vectors in world x, y, z); null on the heightfield. */
  frame: { fx: number; fy: number; fz: number; ux: number; uy: number; uz: number } | null;
  /** Wallriding: which wall, for how long, the face you got on (its way out) and how far it has turned from it. */
  wall: { id: string; t: number; nx: number; ny: number; turn: number } | null;
  /** Off the board, walking with it under the arm (mode stays "ride": nothing to score). */
  onFoot: boolean;
}

export function createSkater(): Skater {
  return {
    x: SPAWN.x,
    y: SPAWN.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: SPAWN.heading,
    mode: "ride",
    groundVz: 0,
    pushing: false,
    braking: false,
    crouch: 0,
    trick: null,
    airSpin: 0,
    airTime: 0,
    vert: false,
    grind: null,
    bailTime: 0,
    lastLineId: null,
    regrindCooldown: 0,
    pushClock: 0,
    stance: "ollie",
    switchStance: false,
    fakie: false,
    turnLag: 0,
    powerslide: false,
    slideSide: 1,
    manual: null,
    grab: null,
    kickLeft: 0,
    kickBoost: 0,
    lastKickAt: -10,
    vertLock: null,
    shell: null,
    frame: null,
    wall: null,
    ticTac: 0,
    ticTacSide: 0,
    ticTacNose: false,
    onFoot: false,
  };
}

export function horizontalSpeed(s: Skater): number {
  if (s.mode === "grind" && s.grind) return s.grind.speed;
  return Math.hypot(s.vx, s.vy);
}

/** How far off a ledge or rail you step when you let go of a stall on it (clear of a hubba's side). */
const EDGE_STEP = 5;
/** Nobody holds a stall forever: past this you drop back in even with perfect balance. */
const STALL_MAX_S = 12;

/** A cradle carries you from this height up (below it the bowl's own floor does). */
const SHELL_FLOOR = -12;

/** Tic-tacs top out at a slow roll; each swing adds this much. */
const TIC_TAC_MAX_SPEED = 55;
const TIC_TAC_GAIN = 13;

export type StallKind = "axle" | "tail" | "nose" | "rock" | "invert" | "disaster" | "blunt" | "noseblunt";

/** Which stall you're holding, if any (from its name: the right stick picked it as you locked on). */
export function stallKind(s: Skater): StallKind | null {
  if (s.mode !== "grind" || !s.grind || s.grind.style !== "stall") return null;
  const n = s.grind.name;
  return n.includes("Invert") ? "invert" : n.includes("Disaster") ? "disaster" : n.includes("Nose Blunt") ? "noseblunt" : n.includes("Blunt") ? "blunt" : n.includes("Rock") ? "rock" : n.includes("Tail") ? "tail" : n.includes("Nose") ? "nose" : "axle";
}

/** Board yaw/roll for the renderer, including the trick rotations in progress. */
/** Where the board sits on the coping for each stall (boardPose; also the postures editor). */
export const STALL_BOARD: Record<StallKind, { pitch: number; along: number; lift: number; roll?: number }> = {
  // Tail on the edge, the board tipped up nose-first over the ramp: its middle sits forward and up.
  tail: { pitch: 1.7, along: 4.3, lift: 2.5 },
  nose: { pitch: -1.7, along: 0, lift: 0 },
  // Front wheels over the coping, the nose down on the deck, the board stood up tail to the sky
  // (the rider faces back down into the ramp: engine3d turns them round).
  noseblunt: { pitch: -2.2, along: 2.5, lift: 4 },
  // Back wheels over the coping, the board stood up nose to the sky, its tail down on the deck behind.
  blunt: { pitch: 2.2, along: -2.5, lift: 4 },
  // Like a boardslide: the board across the edge, its middle on it, flat.
  rock: { pitch: 0, along: 0, lift: 0.6 },
  disaster: { pitch: 0, along: 0, lift: 0.6 },
  invert: { pitch: 0, along: 0, lift: 12, roll: Math.PI },
  axle: { pitch: 0, along: 0, lift: 0 },
};

export function boardPose(s: Skater, goofy = false): { yaw: number; roll: number; lift: number; pitch: number; along: number } {
  let yaw = s.heading + s.turnLag;
  /** Board (and rider) moved along the board (its yaw): a tail stall sits forward of its tail. */
  let along = 0;
  let roll = 0;
  let lift = 0;
  let pitch = 0;
  if (s.mode === "grind" && s.grind) {
    yaw += s.grind.boardOffset;
    // Tail or noseslide: only that end on the edge, the board's middle out on the side you came from.
    if (s.grind.style === "slide" && /Tailslide|Noseslide/.test(s.grind.name)) {
      const tailslide = s.grind.name.includes("Tailslide");
      along = tailslide ? END_SLIDE_SHIFT : -END_SLIDE_SHIFT;
      pitch = tailslide ? 0.45 : -0.45;
    }
  }
  if (s.mode === "ride" && s.powerslide) yaw += Math.PI / 2;
  if (s.mode === "ride" && s.manual) pitch = s.manual.nose ? -1 : 1;
  // Tic-tac: nose up, pivoting on the back wheels.
  else if (s.mode === "ride" && s.ticTacNose) pitch = 1.1;
  if (s.mode === "air" && s.grab) lift = 5;
  // Stalls: the board sits differently on the coping for each.
  const stall = stallKind(s);
  if (stall) ({ pitch, along, lift, roll } = { roll, ...STALL_BOARD[stall] });
  if (s.trick) {
    const p = clamp(s.trick.t / s.trick.def.duration, 0, 1);
    const eased = p < 1 ? 1 - (1 - p) * (1 - p) : 1;
    // Flips roll the other way for each stance, and so do shove-its.
    roll = s.trick.def.roll * TAU * eased * (goofy ? 1 : -1);
    // (shove-its: clockwise for a regular rider, so the other way round for a goofy one)
    yaw += s.trick.def.yaw * TAU * eased * (goofy ? -1 : 1);
    lift = Math.max(lift, Math.sin(Math.min(1, p) * Math.PI) * 4);
  }
  return { yaw, roll, lift, pitch, along };
}

/**
 * The grind or slide you lock into, the way a skater names it. How the board
 * meets the edge picks the family: along it a grind, a little across a
 * crooked / smith / feeble, straight across a slide. The end the right stick
 * loads picks the truck (up = nose, down = tail, neither = both), and the way
 * it turns the board picks the side of the edge it hangs on: with the nose
 * loaded, the nose over the edge is a Crooked Grind, the board over it an
 * Overcrook; with the tail loaded, the nose over it is a Feeble, the nose
 * hanging this side a Smith; across it with nothing loaded, the nose over it
 * is a Boardslide, the tail a Lipslide.
 * Grinds, nose and tailslides are FS / BS by the side the edge is on (your
 * toes: frontside); board and lipslides by the way you turn onto it, so a
 * boardslide on your toe side is an FS Boardslide and a lipslide there a BS one.
 */
function grindName(
  kind: GrindLine["kind"],
  style: GrindStyle,
  end: BoardEnd,
  frontside: boolean,
  switchStance: boolean,
  fakie = false,
  noseOver: boolean | null = null,
): string {
  const stance = `${switchStance ? "Switch " : ""}${fakie ? "Fakie " : ""}`;
  const side = `${stance}${frontside ? "FS" : "BS"}`;
  if (style === "grind") {
    if (end === "nose") return `${side} Nosegrind`;
    if (end === "tail") return `${side} 5-0 Grind`;
    return `${side} 50-50 Grind`;
  }
  if (style === "crooked") {
    if (end === "nose") return noseOver === false ? `${side} Overcrook Grind` : `${side} Crooked Grind`;
    if (noseOver !== null) return noseOver ? `${side} Feeble Grind` : `${side} Smith Grind`;
    return kind === "rail" ? `${side} Feeble Grind` : `${side} Smith Grind`;
  }
  if (end === "nose") return `${side} Noseslide`;
  if (end === "tail") return `${side} Tailslide`;
  // Board and lipslides: a regular rider's FS boardslide has the edge on their right (toe side), the
  // FS lipslide on the other (Julián, 2026-12-20).
  const over = noseOver ?? kind !== "coping";
  const turnedBS = over !== frontside;
  return `${stance}${turnedBS ? "BS" : "FS"} ${over ? "Boardslide" : "Lipslide"}`;
}

/** Switch tricks are harder: named and paid as such. */
function inSwitch(def: TrickDef): TrickDef {
  return { ...def, name: `Switch ${def.name}`, points: Math.round(def.points * 1.25) };
}

/** Fakie tricks (popped rolling backwards): named and paid a little more. */
function inFakie(def: TrickDef): TrickDef {
  return { ...def, name: `Fakie ${def.name}`, points: Math.round(def.points * 1.15) };
}

const SPIN_POINTS: ReadonlyArray<readonly [number, string, number]> = [
  [870, "900", 2600],
  [690, "720", 1600],
  [510, "540", 900],
  [330, "360", 450],
  [150, "180", 200],
];

/**
 * One skater, simulated in fixed steps. Movement is the skate prototype's:
 * a velocity vector the wheels pull toward the board's heading, push only up
 * to a cruising speed, coasting friction when you let go, and gravity along
 * ramp slopes. Grinds snap on automatically when you come down on an edge.
 */
/** Climb rate per unit of speed off a vert lip (what a lip as steep as a regular bowl's would give). */
const VERT_LAUNCH_SLOPE = 3;
/** Share of gravity along a sloped coping while grinding it (rails and hubbas get all of it). */
/** Kicking while riding fakie swings the board round to regular in this long (seconds, only how it looks). */
const TURNAROUND_S = 0.22;
/** Spun this far in the air (radians) onto a coping, a Disaster is named by the spin (FS / BS). */
const DISASTER_SPIN = 1.2;
/** Tail and noseslides: the board's middle this far out from the edge (its end on it). */
const END_SLIDE_SHIFT = 4.5;
/** A no comply pops off one foot: this share of an ollie's pop. */
const NO_COMPLY_POP = 0.62;
/** A boneless jumps off the planted foot: nearly an ollie's height. */
const BONELESS_POP = 0.9;
/** Popped (or into a manual) on the flat slower than this (2 m/s), a trick is `slow`. */
export const SLOW_SPEED = 30;
/** A small flick's pop: this share of the full one's speed (about half the height). */
const LOW_POP = 0.72;
/** For this long after the pop, the flick going further out still adds to it. */
const POP_GROW_S = 0.1;
/** A double: the same flick again within this long of the first (seconds), while it's still turning. */
const DOUBLE_WINDOW_S = 0.3;
/** ...and the two turns take this much longer than one. */
const DOUBLE_LONGER = 1.55;
const COPING_GRAVITY = 0.15;
/** Turn rate carving in a bowl, as a share of turnRateFast: the cradle's. */
const BOWL_CARVE = 0.8;
/** Share of the vertical speed kept flying off a cradle's edge. */
const CRADLE_EXIT = 0.6;
/** Fly out (forward held at a lip): from this speed up the wall; how much of the climb becomes height; and how much carries out over the deck. */
const FLY_OUT_MIN_SPEED = 45;
const FLY_OUT_LIFT = 0.9;
const FLY_OUT_CARRY = 0.5;
/** Landing into a transition within this angle of straight down it lines you up with it. */
/** Powerslide turn (left stick back and to a side): from this speed, how fast it turns (rad/s) and how much of the powerslide's braking it has. */
const POWERSLIDE_TURN_MIN_SPEED = 70;
const POWERSLIDE_TURN_RATE = 5.5;
const POWERSLIDE_TURN_DECEL = 0.35;
/** Most a single powerslide turn can swing you round (let go and slide again for more). */
const POWERSLIDE_TURN_MAX = (65 * Math.PI) / 180;
const TRANSITION_CATCH = (70 * Math.PI) / 180;
/** On foot: top walking speed (stick all the way), backing up is slower; turning rate (rad/s). */
const WALK_SPEED = 50;
const WALK_BACK = 0.45;
/** Running (Shift / RT held, or tapping): this much faster forward. */
const RUN_SPEED = 105;
const WALK_TURN = 4.2;
/** How fast walking speed follows the stick on the ground (per second), and in the air. */
const WALK_GRIP = 10;
const WALK_AIR_GRIP = 1.5;
/** A jump on foot (right stick, like an ollie): upward speed. */
const WALK_JUMP = 58;
/** Steepest slope you can walk up (rise over run): quarters and bowl walls are too steep. */
const WALK_MAX_SLOPE = 0.9;
/** Bailing: how fast sliding on your body slows you (units/s²: a meter and a half at top speed, a few cm slow), and the tallest ledge you slide onto rather than stop against. */
const BAIL_FRICTION = 150;
/** Share of the speed the hit on the floor leaves you to slide with. */
const BAIL_KEEP = 0.75;
const BAIL_STEP = 1.5;
/** Step down further than this and you fall instead of stepping. */
const WALK_STEP_DOWN = 2.5;

export class SkaterSim {
  /** The rider stands goofy (set by the game from the player's choice): spins are named from that. */
  goofy = false;
  /** A spin that turns the positive way (airSpin > 0, clockwise seen from above) is BS for a regular rider, FS for a goofy one. */
  private spinBS(positive: boolean): boolean {
    return positive !== this.goofy;
  }

  readonly s: Skater = createSkater();
  /** Nitro (races): seconds left of it, and the extra top speed it leaves behind (fades away after). */
  nitro = 0;
  /** "Modo chill": the top speed times this (PHYS.chillSpeed), the push top speed (chillPush) and a push's strength (chillKick). */
  topScale = 1;
  pushScale = 1;
  kickScale = 1;
  private nitroCap = 0;
  /** A landed combo's kick (comboBoost): seconds left, how fast it can take you, how hard it pushes. */
  private kick = { t: 0, top: 0, accel: 0 };
  /** Which way along the board you're rolling: 1 forwards, -1 fakie (the nitro pushes you the way you go). */
  private travelDir(): 1 | -1 {
    const s = this.s;
    const forward = s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading);
    return Math.abs(forward) > 2 ? (forward < 0 ? -1 : 1) : s.fakie ? -1 : 1;
  }

  /**
   * A landed combo: a short push forward, `gain` faster than you're going (or than the top push speed),
   * past the usual top speed, up to `cap`. One after another they stack up.
   */
  comboBoost(seconds: number, gain: number, accel: number, cap = PHYS.maxSpeed): void {
    const s = this.s;
    const now = Math.max(PHYS.pushTopSpeed, Math.hypot(s.vx, s.vy), this.kick.t > 0 ? this.kick.top : 0);
    this.kick = { t: Math.max(this.kick.t, seconds), top: Math.max(this.kick.t > 0 ? this.kick.top : 0, Math.min(cap, now + gain)), accel: Math.max(this.kick.accel, accel) };
  }
  private events: SkateEvent[] = [];
  private time = 0;
  /** When you last came off a wall (no hopping straight back on). */
  private wallLeftAt = -10;
  /** How far the powerslide turn in progress has swung you (radians). */
  private slideTurned = 0;
  /** Seconds rolling without moving an inch (pinned in a crease of the map). */
  private pinned = 0;

  /**
   * Pinned: trying to roll (or pushed) but not moving at all for a while, wedged where every small step is
   * blocked (a crease between a hubba and a bank's foot): set down on the nearest clear floor beside it.
   */
  private unpin(prevX: number, prevY: number, impact: number, dt: number): void {
    const s = this.s;
    // (only pushing into something and getting nowhere: standing still on the floor is not being pinned)
    const stuck = Math.hypot(s.x - prevX, s.y - prevY) < 1e-4 && impact > 0 && (Math.hypot(s.vx, s.vy) > 0.3 || s.kickBoost > 0);
    this.pinned = stuck ? this.pinned + dt : 0;
    if (this.pinned < 0.5) return;
    this.pinned = 0;
    for (const r of [1.5, 3, 5, 8]) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        const x = s.x + Math.cos(a) * r;
        const y = s.y + Math.sin(a) * r;
        const h = floorAt(x, y, s.z);
        if (Math.abs(h - s.z) > 2.5) continue;
        // (somewhere you can roll on from: a small step from there, any way, is free)
        const free = [0, 1, 2, 3].some((k) => !isBlocked(x, y, x + Math.cos((k * TAU) / 4) * 0.2, y + Math.sin((k * TAU) / 4) * 0.2, h));
        if (!free || isBlocked(x, y, x, y, h)) continue;
        s.x = x;
        s.y = y;
        s.z = h;
        return;
      }
    }
  }
  /** A pop still growing with the flick (see pop / air): seconds left, its full speed and what it got so far. */
  private popGrow: { left: number; full: number; given: number } | null = null;
  /** A trick flicked just before landing: it pops on the ground (see air), until `until` (this.time). */
  private landTrick: { id: TrickId; until: number } | null = null;
  /** In the air from rolling off an edge, not popped: for a moment a trick still pops (PHYS.coyote). */
  private rolledOff = false;
  /** When you last asked to get up from a fall. */
  private getUpAt = -10;
  /** The tricks of the jump in progress (to name combinations: late, doubles, a spin with a flip). */
  private jump: TrickDef[] = [];
  /** The jump in progress was popped on the flat almost standing still. */
  private slowJump = false;
  /** Manuals already in the combo (the game sets it, from the combo tracker): the next one starts shakier. */
  comboManuals = 0;

  /** On a shell's wall at its very bottom (flat enough to stand on), hardly moving. */
  private shellFloorSlow(): boolean {
    const s = this.s;
    if (!s.shell || Math.hypot(s.vx, s.vy, s.vz) >= SLOW_SPEED) return false;
    return this.shellAt(s.shell.id, s.x, s.y, s.z).nz < -0.95;
  }

  /** On the flat, almost standing still (not on a ramp, a bowl or a tube). */
  private slowOnFlat(): boolean {
    const s = this.s;
    if (s.mode !== "ride" || s.shell || Math.hypot(s.vx, s.vy) >= SLOW_SPEED) return false;
    const g = floorSlope(s.x, s.y, s.z);
    return Math.hypot(g.x, g.y) < 0.05;
  }

  /** Events since the last call (pops, landings, grinds, bails). */
  drain(): SkateEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  reset(): void {
    Object.assign(this.s, createSkater());
    this.events = [];
    this.landTrick = null;
    this.rolledOff = false;
    this.getUpAt = -10;
    this.slideTurned = 0;
    this.nitro = 0;
    this.nitroCap = 0;
    this.kick = { t: 0, top: 0, accel: 0 };
  }

  /** Whether the player's input counts this step (land() needs it to catch a manual). */
  private acceptInput = false;

  step(dt: number, acceptInput: boolean): void {
    const s = this.s;
    this.acceptInput = acceptInput;
    this.time += dt;
    controls.tick(dt);
    // A turnaround's board swing plays out over TURNAROUND_S.
    if (s.turnLag !== 0) {
      const step = (Math.PI / TURNAROUND_S) * dt;
      s.turnLag = Math.abs(s.turnLag) <= step ? 0 : s.turnLag - Math.sign(s.turnLag) * step;
    }
    let trick = acceptInput ? controls.takeTrick() : null;
    if (!acceptInput) controls.clearTricks();
    // One flicked just before landing pops now that you're down; on a rail, falling, or too late, it's forgotten.
    if (this.landTrick && (s.mode !== "air" || this.time > this.landTrick.until)) {
      if (s.mode === "ride" && !s.onFoot && !s.shell && this.time <= this.landTrick.until) trick ??= this.landTrick.id;
      this.landTrick = null;
    }
    s.regrindCooldown = Math.max(0, s.regrindCooldown - dt);

    // Off the board (only rolling on the ground, nothing going on) or back on it.
    if (acceptInput && controls.takeFootToggle()) {
      if (s.onFoot) this.boardOn();
      else if (s.mode === "ride" && !s.shell && !s.manual) this.boardOff();
      // (at the bottom of the tube, slow: off the shell onto its floor, and on foot; Julián 28-dic, stuck in there)
      else if (s.shell && s.shell.contact && !s.manual && this.shellFloorSlow()) {
        s.shell = null;
        s.frame = null;
        s.mode = "ride";
        s.z = Math.max(s.z, this.floor());
        this.boardOff();
      }
    }
    if (s.onFoot) {
      this.walk(dt, acceptInput, trick);
      controls.setMode(s.mode);
      s.crouch = lerp(s.crouch, 0, 1 - Math.exp(-dt * 14));
      return;
    }

    if (s.shell && s.mode !== "bail") this.shellStep(dt, acceptInput, trick);
    else switch (s.mode) {
      case "ride":
        this.ride(dt, acceptInput, trick);
        break;
      case "air":
        if (s.wall) this.wallStep(dt, acceptInput, trick);
        else this.air(dt, acceptInput, trick);
        break;
      case "grind":
        this.grindStep(dt, acceptInput, trick);
        break;
      case "bail":
        this.bailStep(dt);
        break;
    }
    this.keepOutOfHubbas();
    if (s.trick) s.trick.t += dt;
    // (a tap's grind catch follows what you're doing: see controls.tap)
    controls.setMode(s.mode);
    const crouchTarget =
      s.mode === "air" ? (s.grab ? 0.95 : 0.6) : s.mode === "grind" ? 0.35 : s.manual ? 0.15 : 0;
    s.crouch = lerp(s.crouch, crouchTarget, 1 - Math.exp(-dt * 14));
  }

  // --- On foot ----------------------------------------------------------------

  private boardOff(): void {
    const s = this.s;
    s.onFoot = true;
    s.vx *= 0.3;
    s.vy *= 0.3;
    s.vz = 0;
    s.pushing = s.braking = s.powerslide = s.fakie = false;
    s.kickLeft = 0;
    s.ticTac = 0;
    s.ticTacNose = false;
    s.turnLag = 0;
    this.events.push({ type: "foot", on: true });
  }

  private boardOn(): void {
    const s = this.s;
    // In the air you land on it first.
    if (s.z > this.floor() + 0.5) return;
    s.onFoot = false;
    s.mode = "ride";
    s.vz = 0;
    s.groundVz = 0;
    this.events.push({ type: "foot", on: false });
  }

  /**
   * Walking: the left stick turns you (sideways) and walks you forward or back
   * (up / down); the right stick jumps, the way it pops an ollie. No tricks, no
   * grinds: nothing scores on foot. Steps and box tops are fine, steep ramps aren't.
   */
  private walk(dt: number, acceptInput: boolean, trick: TrickId | null): void {
    const s = this.s;
    const m = acceptInput ? controls.moveVector() : { x: 0, y: 0 };
    // (no pushing on foot: a kick now doesn't wait for the board)
    if (acceptInput) controls.takeKick();
    const ground0 = this.floor();
    const grounded = s.z <= ground0 + 0.05 && s.vz <= 0;

    const turn = Math.abs(m.x) > 0.15 ? m.x : 0;
    s.heading = wrapAngle(s.heading + turn * WALK_TURN * dt);
    const ahead = -m.y;
    const forward = acceptInput && controls.running() ? RUN_SPEED : WALK_SPEED;
    const want = Math.abs(ahead) < 0.15 ? 0 : ahead > 0 ? ahead * forward : ahead * WALK_SPEED * WALK_BACK;
    const k = 1 - Math.exp(-dt * (grounded ? WALK_GRIP : WALK_AIR_GRIP));
    s.vx = lerp(s.vx, Math.cos(s.heading) * want, k);
    s.vy = lerp(s.vy, Math.sin(s.heading) * want, k);

    if (grounded && trick) {
      s.vz = WALK_JUMP;
      s.z = ground0 + 0.06;
      this.events.push({ type: "hop" });
    }

    // Too steep ahead (a quarter's face, a bowl wall): you don't walk up it.
    const nx = s.x + s.vx * dt;
    const ny = s.y + s.vy * dt;
    const run = Math.hypot(nx - s.x, ny - s.y);
    if (run > 1e-4 && s.z <= ground0 + 0.5) {
      const g = floorSlope(nx, ny, s.z);
      const climb = (g.x * (nx - s.x) + g.y * (ny - s.y)) / run;
      if (climb > WALK_MAX_SLOPE) {
        s.vx = 0;
        s.vy = 0;
      }
    }
    const before = { x: s.x, y: s.y };
    this.moveXY(dt);
    s.pushClock += Math.hypot(s.x - before.x, s.y - before.y);

    const ground = this.floor();
    const airborne = s.vz > 0 || s.z > ground + (grounded ? WALK_STEP_DOWN : 0.05);
    if (airborne) {
      s.vz -= PHYS.airGravity * dt;
      s.z += s.vz * dt;
      this.bumpHead();
      if (s.z <= ground) {
        s.z = ground;
        s.vz = 0;
      }
    } else {
      s.z = ground;
      s.vz = 0;
    }
    s.groundVz = 0;
  }

  // --- Riding ---------------------------------------------------------------

  /** A manual (on the floor, or on a shell's wall): start, hold and balance it. False: you bailed off it. */
  private manualStep(dt: number, acceptInput: boolean): boolean {
    const s = this.s;
    const intent = acceptInput ? controls.manual() : null;
    if (!s.manual && intent) this.startManual(intent.nose);
    // (only while in one: asking marks the press as a manual's, and a manual's press lets go without a trick,
    // which ate every nollie flick: down and let go at once)
    const hold = acceptInput && s.manual ? controls.manualHold() : null;
    if (s.manual && !intent && !(hold && hold.held)) {
      s.manual = null;
      this.events.push({ type: "manualEnd" });
    }
    if (s.manual) {
      const m = s.manual;
      const lean = intent ? intent.lean : (hold?.lean ?? 0);
      m.time += dt;
      const instability = PHYS.manualDrift + m.fatigue + m.time * PHYS.manualGrowth;
      m.balanceVel += (m.balance * instability * 2.2 + (Math.random() - 0.5) * instability * 1.6 + lean * PHYS.manualControl) * dt;
      m.balanceVel *= Math.exp(-dt * 2.4);
      m.balance += m.balanceVel * dt;
      if (Math.abs(m.balance) >= 1) {
        this.bail(m.nose ? "¡Se te fue el nose manual!" : "¡Se te fue el manual!");
        return false;
      }
    }
    return true;
  }

  private ride(dt: number, acceptInput: boolean, trick: TrickId | null): void {
    const s = this.s;
    let speed = Math.hypot(s.vx, s.vy);
    s.pushing = false;

    // Manual: push the right stick all the way down on the ground (all the way up: nose manual), or
    // land with it there (see land). Then ease it back and balance with it, up and down.
    if (!this.manualStep(dt, acceptInput)) return;

    // Brake: left stick held back. Slow = foot brake, fast = powerslide. Back and to one side
    // (down-left / down-right) at speed: a sharp powerslide turn that way.
    s.braking = acceptInput && !s.manual && controls.braking() && speed > 2;
    const slideTurn = acceptInput && !s.manual ? controls.slideTurn() : 0;
    // Up a bowl's wall (the deep end, any transition) most of the speed is up or down it, not
    // across the ground: what counts for a powerslide is the speed along the surface.
    const slideSpeed = Math.hypot(speed, s.groundVz);
    if (!s.braking && slideTurn !== 0 && slideSpeed > POWERSLIDE_TURN_MIN_SPEED) s.braking = true;
    // (the side it goes to, for the rider's FS or BS posture: the stick's, or the steer's as one starts)
    if (slideTurn !== 0) s.slideSide = slideTurn;
    else if (!s.powerslide && acceptInput && controls.steer() !== 0) s.slideSide = Math.sign(controls.steer());
    if (!s.braking) s.powerslide = false;
    else if (slideSpeed > (slideTurn !== 0 ? POWERSLIDE_TURN_MIN_SPEED : PHYS.powerslideMinSpeed)) s.powerslide = true;
    else if (slideSpeed < 30) s.powerslide = false;
    const sliding = s.powerslide && slideTurn !== 0 && this.slideTurned < POWERSLIDE_TURN_MAX;
    if (!(s.powerslide && slideTurn !== 0)) this.slideTurned = 0;

    // Left stick: sideways turns the board (carving never adds speed), forward pushes.
    const steer = acceptInput ? controls.steer() : 0;
    // Tic-tacs: turning at a crawl lifts the nose and pivots on the back wheels; swinging
    // left-right-left like that scoots you forward, a little more each swing up to a slow roll.
    // ticTac: how long the swing window stays open after a turn (alternating inside it scoots you);
    // the nose is up only while you're actually turning (ticTacNose).
    s.ticTac = Math.max(0, s.ticTac - dt);
    s.ticTacNose = false;
    // In a manual too, slow: swinging on the back wheels scoots you on toward the nose; in a nose manual
    // the pivot is the front wheels, so it scoots you back toward the tail.
    if (Math.abs(steer) > 0.35 && speed < TIC_TAC_MAX_SPEED) {
      s.ticTac = 0.3;
      s.ticTacNose = !s.manual;
      const side = Math.sign(steer);
      if (s.ticTacSide !== 0 && side !== s.ticTacSide) {
        const dir = s.manual ? (s.manual.nose ? -1 : 1) : s.fakie ? -1 : 1;
        const forward = (s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading)) * dir;
        const gain = Math.min(TIC_TAC_GAIN, Math.max(0, TIC_TAC_MAX_SPEED - Math.max(0, forward)));
        s.vx += Math.cos(s.heading) * gain * dir;
        s.vy += Math.sin(s.heading) * gain * dir;
        this.events.push({ type: "kick" });
      }
      s.ticTacSide = side;
    } else if (speed >= TIC_TAC_MAX_SPEED || s.ticTac === 0) {
      s.ticTacSide = 0;
    }
    // In a bowl (on its walls and floor, rolling at speed) you carve the way you do in the cradle:
    // the whole velocity turns about the surface's normal, at one steady rate, keeping its speed
    // along the surface. Up a wall that means turning up or down it, not just round in plan.
    const surf = floorSlope(s.x, s.y, s.z);
    // On a wall at any speed (like the cradle); on a bowl's flat floor only rolling, so tic-tacs still work there.
    const onWall = Math.hypot(surf.x, surf.y) > 0.15;
    const inBowl = onWall ? speed > 5 : this.floor() < -0.5 && speed >= TIC_TAC_MAX_SPEED;
    if (onWall && speed > 5 && !s.braking && !s.manual) {
      // On a wall the board points where you're going (as in the cradle), forwards or fakie.
      const going = Math.atan2(s.vy, s.vx);
      s.heading = Math.cos(s.heading - going) >= 0 ? going : wrapAngle(going + Math.PI);
    }
    if (steer !== 0 && inBowl && !s.braking && !s.manual) {
      const a = steer * PHYS.turnRateFast * BOWL_CARVE * dt;
      // Surface velocity (the horizontal one lifted onto the surface) and the surface's up.
      const vz = surf.x * s.vx + surf.y * s.vy;
      const nl = Math.hypot(surf.x, surf.y, 1);
      const nx = -surf.x / nl;
      const ny = -surf.y / nl;
      const nz = 1 / nl;
      const cx = ny * vz - nz * s.vy;
      const cy = nz * s.vx - nx * vz;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const before = Math.atan2(s.vy, s.vx);
      s.vx = s.vx * cos + cx * sin;
      s.vy = s.vy * cos + cy * sin;
      // The board turns with it (riding fakie it stays the other way round).
      s.heading = wrapAngle(s.heading + angleDiff(before, Math.atan2(s.vy, s.vx)));
    } else if (sliding) {
      // Powerslide turn: the board swings sideways and the whole line turns hard, scrubbing speed.
      const turn = slideTurn * Math.min(POWERSLIDE_TURN_RATE * dt, POWERSLIDE_TURN_MAX - this.slideTurned);
      this.slideTurned += Math.abs(turn);
      s.heading = wrapAngle(s.heading + turn);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const vx = s.vx * cos - s.vy * sin;
      s.vy = s.vx * sin + s.vy * cos;
      s.vx = vx;
    } else if (steer !== 0) {
      const rate = lerp(PHYS.turnRateSlow, PHYS.turnRateFast, clamp(speed / PHYS.pushTopSpeed, 0, 1)) * (s.powerslide ? 0.35 : 1);
      const turn = steer * rate * dt;
      s.heading = wrapAngle(s.heading + turn);
      const keep = turn * PHYS.carveKeep;
      const cos = Math.cos(keep);
      const sin = Math.sin(keep);
      const vx = s.vx * cos - s.vy * sin;
      s.vy = s.vx * sin + s.vy * cos;
      s.vx = vx;
    }

    // Kick button: one push per press; pressing again quickly (a cadence) pushes harder.
    if (acceptInput && controls.takeKick() && !s.manual && !s.braking) {
      const quick = this.time - s.lastKickAt < PHYS.kickCadence;
      s.lastKickAt = this.time;
      s.kickBoost = quick ? PHYS.kickGainFast : PHYS.kickGain;
      s.kickLeft = PHYS.kickSeconds;
      this.events.push({ type: "kick" });
      // Nobody pushes fakie: the rider swings the board round (a quick pivot) and pushes away regular.
      if (s.fakie) {
        s.heading = wrapAngle(s.heading + Math.PI);
        s.turnLag = wrapAngle(s.turnLag - Math.PI);
        s.fakie = false;
      }
    }
    if (s.kickLeft > 0) {
      s.kickLeft -= dt;
      if (!s.manual && !s.braking) {
        const forward = s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading);
        const gain = Math.min((s.kickBoost / PHYS.kickSeconds) * dt, Math.max(0, PHYS.pushTopSpeed * this.pushScale - Math.max(0, forward)));
        s.vx += Math.cos(s.heading) * gain;
        s.vy += Math.sin(s.heading) * gain;
        s.pushing = true;
      }
    }

    // Wheels: friction along the board, grip across it.
    const hx = Math.cos(s.heading);
    const hy = Math.sin(s.heading);
    let forward = s.vx * hx + s.vy * hy;
    let lateral = -s.vx * hy + s.vy * hx;
    const brake = s.braking ? (s.powerslide ? PHYS.powerslideDecel * (sliding ? POWERSLIDE_TURN_DECEL : 1) : PHYS.footBrakeDecel) : 0;
    // Smooth transitions barely scrub speed, so a bowl keeps flowing like in THPS / Skate.
    const transition = transitionAt(s.x, s.y, s.z);
    const roll = isSlow(s.x, s.y) ? PHYS.grassFriction : transition ? PHYS.rollFriction * 0.25 : PHYS.rollFriction;
    // (in a manual, only as much as manualFriction says: by default none, it doesn't slow you)
    const friction = (roll + (transition ? 0 : PHYS.drag * forward * forward)) * (s.manual ? PHYS.manualFriction : 1) + brake;
    const decel = friction * dt;
    forward = Math.abs(forward) <= decel ? 0 : forward - Math.sign(forward) * decel;
    lateral *= Math.exp(-PHYS.grip * dt);
    // Rolling backwards (down a ramp, or off a 180) is riding fakie: the board keeps its way round.
    if (forward < -6) s.fakie = true;
    else if (forward > 6) s.fakie = false;
    else if (Math.abs(forward) < 1 && Math.hypot(s.vx, s.vy) < 1) s.fakie = false;
    const nhx = Math.cos(s.heading);
    const nhy = Math.sin(s.heading);
    s.vx = nhx * forward - nhy * lateral;
    s.vy = nhy * forward + nhx * lateral;

    // Gravity along the surface; riding down a quarter pipe or bowl wall pumps extra speed.
    const slope = floorSlope(s.x, s.y, s.z);
    const k = 1 / (1 + slope.x * slope.x + slope.y * slope.y);
    const along = s.vx * slope.x + s.vy * slope.y;
    const downhill = along < 0;
    // Down a transition: pumped; up a slope: eased (a slow climb still makes it out of the bowl).
    const pump = downhill && transition ? PHYS.transitionPump : along > 2 ? PHYS.uphillEase : 1;
    s.vx -= PHYS.gravity * slope.x * k * dt * pump;
    s.vy -= PHYS.gravity * slope.y * k * dt * pump;

    // Nitro: a strong push forward, past the usual top speed (rolling, not in a manual or braking).
    if (this.nitro > 0) {
      this.nitro = Math.max(0, this.nitro - dt);
      this.nitroCap = PHYS.nitroTopSpeed - PHYS.maxSpeed;
      if (!s.braking) {
        const dir = this.travelDir();
        const ahead = (s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading)) * dir;
        const gain = Math.min(PHYS.nitroAccel * dt, Math.max(0, PHYS.nitroTopSpeed - Math.max(0, ahead)));
        s.vx += Math.cos(s.heading) * gain * dir;
        s.vy += Math.sin(s.heading) * gain * dir;
      }
    } else if (this.kick.t > 0 && s.mode === "ride") {
      // A landed combo's kick: the same push, shorter and as strong as the combo was big.
      this.kick.t = Math.max(0, this.kick.t - dt);
      this.nitroCap = Math.max(this.nitroCap, this.kick.top - PHYS.maxSpeed);
      if (!s.braking && !s.manual) {
        const dir = this.travelDir();
        const ahead = (s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading)) * dir;
        const gain = Math.min(this.kick.accel * dt, Math.max(0, this.kick.top - Math.max(0, ahead)));
        s.vx += Math.cos(s.heading) * gain * dir;
        s.vy += Math.sin(s.heading) * gain * dir;
      }
    } else if (this.nitroCap > 0) {
      this.nitroCap = Math.max(0, this.nitroCap - ((PHYS.nitroTopSpeed - PHYS.maxSpeed) / PHYS.nitroFade) * dt);
    }
    speed = Math.hypot(s.vx, s.vy);
    const cap = PHYS.maxSpeed * this.topScale + this.nitroCap;
    if (speed > cap) {
      s.vx *= cap / speed;
      s.vy *= cap / speed;
    }
    if (s.pushing) s.pushClock += dt;

    if (trick) {
      if (s.manual) {
        s.manual = null;
        this.events.push({ type: "manualEnd" });
      }
      this.pop(trick);
      return;
    }
    if (acceptInput && !s.manual) {
      // Kicks pressed while busy don't pile up.
      if (s.braking) controls.takeKick();
    }

    const prevX = s.x;
    const prevY = s.y;
    const climbing = s.groundVz;
    const speedBefore = Math.hypot(s.vx, s.vy);
    const impact = this.moveXY(dt);
    this.unpin(prevX, prevY, impact, dt);
    // Up a column's transition into its side (or glancing along a wall): ride the wall.
    if (impact > 0 && this.tryWallride(climbing)) return;
    // On nitro, stopped dead square against a wall or an obstacle: you fall (and the nitro goes).
    const boosting = this.nitro > 0 || this.kick.t > 0 || this.nitroCap > 0;
    if (boosting && impact > PHYS.nitroBailImpact && impact > speedBefore * 0.7) {
      this.bail("¡Te comiste la pared!");
      return;
    }
    if (impact > PHYS.bailImpact) {
      this.bail("¡Te comiste la pared!");
      return;
    }
    if (impact > 40) this.events.push({ type: "wallTap" });

    if (this.enterShell(prevX, prevY)) return;
    // Roll-on: pressing grind right as you reach a coping or an edge at your height locks onto it.
    if (acceptInput && controls.grindPressedWithin(PHYS.grindPressWindow) && this.tryRollOn()) return;
    const ground = this.floor();
    if (this.transitionLip(prevX, prevY, acceptInput)) return;
    const predicted = s.z + s.groundVz * dt;
    // Up against a wall the ground stops rising because you stopped, not because you passed a lip.
    if (impact > 0) s.groundVz = Math.min(s.groundVz, 0);
    // Down a vert wall the ground falls away steeply but it's one surface: follow it (rolling up it is handled at the lip).
    const vertWall = onVertWall(prevX, prevY, s.z) && onVertWall(s.x, s.y, s.z) && ground < s.z;
    if (!vertWall && (ground < s.z - PHYS.step || (s.groundVz > 35 && ground < predicted - 1.2))) {
      // Rolled off an edge or a kicker lip.
      this.enterAir(clamp(s.groundVz * 0.95 * PHYS.launchScale, 0, PHYS.maxLaunch));
      this.rolledOff = true;
      return;
    }
    // How fast the ground lifts you (what launches you off a lip). Stepping up onto something,
    // a curb or the edge of a box or bank beside you, is not a ramp: the height changes all at
    // once just behind you. Those don't count; smooth slopes and transitions do.
    const climbed = dt > 0 ? (ground - s.z) / dt : 0;
    let stepUp = false;
    if (climbed > 0) {
      // Walk the path just travelled in short hops: a step shows up as a jump between two of
      // them, steeper than any ramp or transition gets (those top out around 3-4).
      const n = 8;
      let prev = floorAt(prevX, prevY, s.z);
      const hop = Math.hypot(s.x - prevX, s.y - prevY) / n;
      for (let i = 1; i <= n && hop > 0.01; i++) {
        const h = floorAt(prevX + ((s.x - prevX) * i) / n, prevY + ((s.y - prevY) * i) / n, s.z);
        if (h - prev > Math.max(0.6, hop * 6)) {
          stepUp = true;
          break;
        }
        prev = h;
      }
    }
    s.groundVz = stepUp ? 0 : climbed;
    s.z = ground;
  }

  /**
   * Reaching the coping of a quarter pipe or bowl. Holding the left stick
   * forward rides out over it. Otherwise the uphill speed becomes a straight-up
   * air locked to the wall, so you come back down into it; with the right
   * stick held you lock onto the coping instead: a grind if you came in at an
   * angle, a stall if you came in square.
   */
  private transitionLip(prevX: number, prevY: number, acceptInput: boolean): boolean {
    const s = this.s;
    const aloft = this.onDeck();
    // (a lip with nothing behind it: over it, what you were on is already behind you)
    const wasAloft = aloft || deckAt(prevX, prevY, s.z) !== null;
    for (const line of GRIND_LINES) {
      if (line.kind !== "coping" || line.bowlId || !line.out || (line.onDeck ? !wasAloft : aloft)) continue;
      const up = line.out;
      const along = (x: number, y: number) => (x - line.ax) * up.x + (y - line.ay) * up.y;
      const before = along(prevX, prevY);
      const after = along(s.x, s.y);
      if (!(before < 0 && after >= 0)) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      // (round a bend, the sliver between two stretches belongs to both)
      const over = Math.abs((s.x - line.ax) * line.dx + (s.y - line.ay) * line.dy - line.length / 2) - line.length / 2;
      if (over > (line.next || line.prev ? 1 : 0)) continue;
      const uphill = s.vx * up.x + s.vy * up.y;
      if (acceptInput && controls.exitIntent()) return this.flyOut(up, uphill, lineHeight(line, proj.t * line.length), line.id);
      // Back just inside the coping.
      s.x -= up.x * (after + 0.5);
      s.y -= up.y * (after + 0.5);
      if (uphill < 30 && !(acceptInput && controls.lipLockHeld())) return this.peakAtLip(up);
      return this.atLip(line, up, uphill, null, acceptInput);
    }
    // (the ground's bowls and pools aren't yours up there)
    if (aloft) return false;
    const bowl = bowlAt(prevX, prevY);
    if (bowl) {
      const dx = s.x - bowl.cx;
      const dy = s.y - bowl.cy;
      const r = Math.hypot(dx, dy) || 1;
      if (r >= bowl.rim - 0.5) {
        const out = { x: dx / r, y: dy / r };
        const uphill = s.vx * out.x + s.vy * out.y;
        if (acceptInput && controls.exitIntent()) return this.flyOut(out, uphill, Math.max(s.z, this.floor()), null);
        s.x = bowl.cx + out.x * (bowl.rim - 1);
        s.y = bowl.cy + out.y * (bowl.rim - 1);
        if (uphill < 30 && !(acceptInput && controls.lipLockHeld())) return this.peakAtLip(out);
        let line: GrindLine | null = null;
        let best = Infinity;
        for (const l of GRIND_LINES) {
          if (l.bowlId !== bowl.id) continue;
          const d = projectOnSegment(s.x, s.y, l.ax, l.ay, l.bx, l.by).distance;
          if (d < best) {
            best = d;
            line = l;
          }
        }
        if (line) return this.atLip(line, out, uphill, { kind: "bowl", cx: bowl.cx, cy: bowl.cy, r: bowl.rim - 1.5 }, acceptInput);
      }
    }
    // Sunken pools: leaving the union of its lobes through the rim.
    const pool = poolAt(prevX, prevY);
    // Out through the rim onto the deck (not just from one pool into another's floor, as where two overlap).
    // A vert lobe's rim counts on its own: other lobes' soft edges can reach past it onto the deck.
    const vertLobe = pool?.lobes.find((l) => l.vert && l.depth > 0 && lobeDistance(l, prevX, prevY).d < l.r && lobeDistance(l, s.x, s.y).d >= l.r);
    if (pool && (vertLobe || !inPool(pool, s.x, s.y)) && this.floor() > -2) {
      // The lobe whose wall you were riding: the one you were deepest inside.
      let best = vertLobe ?? pool.lobes[0];
      let bestInside = -Infinity;
      for (const l of vertLobe ? [] : pool.lobes) {
        const inside = l.r - lobeDistance(l, prevX, prevY).d;
        if (inside > bestInside) {
          bestInside = inside;
          best = l;
        }
      }
      if (!best) return false;
      const c = lobeDistance(best, s.x, s.y);
      const out = { x: (s.x - c.cx) / (c.d || 1), y: (s.y - c.cy) / (c.d || 1) };
      const uphill = s.vx * out.x + s.vy * out.y;
      if (acceptInput && controls.exitIntent()) {
        if (vertLobe) s.groundVz = Math.max(s.groundVz, Math.max(0, uphill) * VERT_LAUNCH_SLOPE);
        return this.flyOut(out, uphill, Math.max(s.z, this.floor()), null);
      }
      // Up a vert wall the ground's climb rate means nothing (it's near vertical): launch from the speed instead,
      // the way a transition as steep as the others' lips would.
      if (vertLobe) s.groundVz = Math.max(0, uphill) * VERT_LAUNCH_SLOPE;
      // Back just inside the rim (on a vert, only a hair: a unit in is already well down the sheer top).
      const back = best.vert ? 0.25 : 1;
      s.x = c.cx + out.x * (best.r - back);
      s.y = c.cy + out.y * (best.r - back);
      const stallIntent = acceptInput && controls.lipLockHeld();
      if (uphill < 30 && !stallIntent) return this.peakAtLip(out);
      let line: GrindLine | null = null;
      let near = Infinity;
      for (const l of GRIND_LINES) {
        if (l.bowlId !== pool.id) continue;
        const d = projectOnSegment(s.x, s.y, l.ax, l.ay, l.bx, l.by).distance;
        if (d < near) {
          near = d;
          line = l;
        }
      }
      // Off a round vert wall the air follows its curve (you come back down into it, not out over the deck).
      const round: VertLock | null = best.vert ? { kind: "bowl", cx: c.cx, cy: c.cy, r: best.r - back } : null;
      if (line && near < 6) return this.atLip(line, out, uphill, round, acceptInput);
      if (uphill < 30) return this.peakAtLip(out);
      // No coping right here (a hip between lobes): just air straight up.
      const vz = clamp(Math.max(s.groundVz, uphill) * 0.95 * PHYS.launchScale, 0, PHYS.maxLaunch);
      s.vx -= out.x * uphill;
      s.vy -= out.y * uphill;
      s.z = 0;
      this.enterAir(vz);
      s.vert = true;
      s.vertLock = { kind: "plane", ox: s.x, oy: s.y, nx: out.x, ny: out.y };
      return true;
    }
    return false;
  }

  /**
   * Left stick held forward at the lip: fly out over it (THPS / Skate). The
   * climb becomes height, as a straight-up air would, and part of the speed up
   * the wall carries you out over the deck, so the faster you hit it the more
   * air and the further out you go, with time for a trick. Slow, you just roll
   * over onto the deck as before. Landing into another bowl lines you up with it (land).
   */
  private flyOut(out: { x: number; y: number }, uphill: number, lipZ: number, lineId: string | null): boolean {
    const s = this.s;
    if (uphill < FLY_OUT_MIN_SPEED) return false;
    const vz = clamp(Math.max(s.groundVz, uphill) * 0.95 * PHYS.launchScale * FLY_OUT_LIFT, 0, PHYS.maxLaunch);
    // Over the lip the board's speed up the wall mostly turns upward: a share of it carries on outward.
    s.vx -= out.x * uphill * (1 - FLY_OUT_CARRY);
    s.vy -= out.y * uphill * (1 - FLY_OUT_CARRY);
    s.z = lipZ;
    this.enterAir(vz);
    // Facing where you fly (riding fakie, the other way round).
    const going = Math.atan2(s.vy, s.vx);
    s.heading = s.fakie ? wrapAngle(going + Math.PI) : going;
    s.turnLag = 0;
    if (lineId) {
      s.lastLineId = lineId;
      s.regrindCooldown = 0.35;
    }
    this.events.push({ type: "pop", nose: false });
    return true;
  }

  /** Barely made it to the coping: stop there and roll back in instead of creeping over the lip. */
  private peakAtLip(out: { x: number; y: number }): boolean {
    const s = this.s;
    const outward = s.vx * out.x + s.vy * out.y;
    if (outward > 0) {
      s.vx -= out.x * outward;
      s.vy -= out.y * outward;
    }
    s.z = this.floor();
    s.groundVz = 0;
    return true;
  }

  private atLip(line: GrindLine, out: { x: number; y: number }, uphill: number, lock: VertLock | null, acceptInput: boolean): boolean {
    const s = this.s;
    const along = s.vx * line.dx + s.vy * line.dy;
    if (line.wall) return this.wallRide(line, out, uphill);
    if (acceptInput && controls.lipLockHeld()) {
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      // Within ~15 degrees of square to the coping is a stall; any more angle grinds along it.
      if (Math.abs(along) >= Math.max(20, uphill * 0.27)) {
        this.lockGrind(line, proj.t * line.length, along, Math.hypot(s.vx, s.vy));
      } else {
        this.lockStall(line, proj.t * line.length, out);
      }
      return true;
    }
    // Straight-up air: the climb becomes height, the sideways carve is kept.
    const vz = clamp(Math.max(s.groundVz, uphill) * 0.95 * PHYS.launchScale, 0, PHYS.maxLaunch);
    s.vx -= out.x * uphill;
    s.vy -= out.y * uphill;
    s.z = lineHeight(line, projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by).t * line.length);
    this.enterAir(vz);
    s.vert = true;
    s.vertLock = lock ?? { kind: "plane", ox: s.x, oy: s.y, nx: out.x, ny: out.y };
    s.lastLineId = line.id;
    s.regrindCooldown = 0.25;
    return true;
  }

  /**
   * Top of a transition into a wall (a column): you ride up the wall a little,
   * keeping your speed along it, then drop back onto the transition. The wall
   * takes most of the climb, so it never throws you up like an open lip.
   */
  private wallRide(line: GrindLine, out: { x: number; y: number }, uphill: number): boolean {
    const s = this.s;
    const vz = clamp(Math.min(Math.max(s.groundVz, uphill), PHYS.wallRideMaxClimb) * 0.6 * PHYS.launchScale, 0, PHYS.maxLaunch);
    s.vx -= out.x * uphill;
    s.vy -= out.y * uphill;
    s.z = lineHeight(line, projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by).t * line.length);
    this.enterAir(vz);
    s.vert = true;
    s.vertLock = { kind: "plane", ox: s.x, oy: s.y, nx: out.x, ny: out.y };
    s.lastLineId = line.id;
    s.regrindCooldown = 0.25;
    if (vz > 40) this.events.push({ type: "trick", trick: WALLRIDE });
    return true;
  }

  /**
   * Onto a wall: riding up a column's transition into its side (`climbing` is how fast the ground
   * was lifting you), or flying into a wall side-on. Into-the-wall speed turns upward (the
   * transition curls you up it), along-the-wall speed is kept. Head-on with nothing to climb with
   * isn't a wallride: that's left to the bounce (or the bail).
   */
  private tryWallride(climbing: number): boolean {
    const s = this.s;
    // Not straight back onto it as you come down off it.
    if (this.time - this.wallLeftAt < 0.35) return false;
    const w = wallAt(s.x, s.y, s.z, WALL_STANDOFF + 2.5);
    if (!w) return false;
    const into = -(s.vx * w.nx + s.vy * w.ny);
    const tx = -w.ny;
    const ty = w.nx;
    const along = s.vx * tx + s.vy * ty;
    const fromTransition = s.mode === "ride" && climbing > 20;
    // Side-on: more along the wall than into it.
    const sideOn = Math.abs(along) > WALL_MIN_SPEED && Math.abs(along) > into * 0.6;
    if (!fromTransition && !sideOn) return false;
    const up = Math.min(WALL_MAX_UP, fromTransition ? Math.max(climbing, into) * 0.75 : Math.max(0, s.vz) + Math.max(0, into) * 0.25 + 25);
    if (Math.hypot(along, up) < WALL_MIN_SPEED) return false;
    s.vx = tx * along;
    s.vy = ty * along;
    s.vz = up;
    s.x += w.nx * (WALL_STANDOFF - w.d);
    s.y += w.ny * (WALL_STANDOFF - w.d);
    if (s.mode !== "air") this.enterAir(up);
    s.vz = up;
    s.vert = false;
    s.vertLock = null;
    s.grab = null;
    s.wall = { id: w.id, t: 0, nx: w.nx, ny: w.ny, turn: 0 };
    this.jump = [];
    // A fresh powerslide allowance on the wall (one held from the ground doesn't use it up).
    this.slideTurned = 0;
    this.wallFrame(w.nx, w.ny);
    this.events.push({ type: "trick", trick: WALLRIDE });
    return true;
  }

  /** On a wall: along it under lighter gravity, pinned to it, until you come down, it ends, or you pop off. */
  private wallStep(dt: number, acceptInput: boolean, trickId: TrickId | null): void {
    const s = this.s;
    const wall = s.wall!;
    wall.t += dt;
    if (acceptInput) controls.takeKick();
    let w = wallAt(s.x, s.y, s.z, WALL_STANDOFF + 3);
    if (!w || wall.t > WALL_MAX_S) return this.leaveWall(w, 18);
    if (trickId) {
      // Wallie: pop off the wall, out and up.
      s.vz = Math.max(0, s.vz) + PHYS.ollieSpeed * 0.85;
      this.events.push({ type: "pop", nose: false });
      this.events.push({ type: "trick", trick: WALLIE });
      return this.leaveWall(w, 45);
    }
    // Keep only the speed along the wall (and up/down it).
    const n = s.vx * w.nx + s.vy * w.ny;
    s.vx -= w.nx * n;
    s.vy -= w.ny * n;
    // Powerslide turn on the wall (back and to one side): the line swings round on the wall, up or
    // down it, scrubbing speed; as far as on the flat, no more.
    const slideTurn = acceptInput ? controls.slideTurn() : 0;
    const wallSpeed = Math.hypot(s.vx, s.vy, s.vz);
    s.powerslide = slideTurn !== 0 && wallSpeed > WALL_MIN_SPEED && this.slideTurned < POWERSLIDE_TURN_MAX;
    if (slideTurn !== 0) s.slideSide = slideTurn;
    if (slideTurn === 0) this.slideTurned = 0;
    if (s.powerslide) {
      const a = slideTurn * Math.min(POWERSLIDE_TURN_RATE * dt, POWERSLIDE_TURN_MAX - this.slideTurned);
      this.slideTurned += Math.abs(a);
      // (the wall's normal points out of it, toward you: turning about it keeps you on the wall)
      this.turnAbout(w.nx, w.ny, 0, a);
      const slow = Math.max(0, 1 - (PHYS.powerslideDecel * POWERSLIDE_TURN_DECEL * dt) / wallSpeed);
      s.vx *= slow;
      s.vy *= slow;
      s.vz *= slow;
    }
    s.vz -= PHYS.airGravity * WALL_GRAVITY * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    w = wallAt(s.x, s.y, s.z, WALL_STANDOFF + 3);
    if (!w) return this.leaveWall(null, 10);
    // You ride one face: where it ends (a column's corner, the end of a fence) you carry on off it,
    // you don't wrap round onto the next one.
    wall.turn = Math.abs(Math.atan2(wall.nx * w.ny - wall.ny * w.nx, wall.nx * w.nx + wall.ny * w.ny));
    if (wall.turn > WALL_MAX_TURN) return this.leaveWall(null, 0);
    s.x += w.nx * (WALL_STANDOFF - w.d);
    s.y += w.ny * (WALL_STANDOFF - w.d);
    if (Math.hypot(s.vx, s.vy) > 5) s.heading = Math.atan2(s.vy, s.vx);
    this.wallFrame(w.nx, w.ny);
    // Back down onto the ground (the transition, or the floor): ride on along the wall.
    const ground = this.floor();
    if (s.z <= ground && s.vz <= 0) {
      this.wallLeftAt = this.time;
      s.wall = null;
      s.frame = null;
      s.z = ground;
      s.mode = "ride";
      s.groundVz = 0;
      // The drop rolls you on down the transition, away from the wall.
      const drop = Math.min(80, -s.vz * 0.35);
      s.vx += w.nx * drop;
      s.vy += w.ny * drop;
      s.vz = 0;
      this.events.push({ type: "land", hard: false, spin: null });
    }
  }

  private leaveWall(w: { nx: number; ny: number } | null, push: number): void {
    const s = this.s;
    s.powerslide = false;
    this.wallLeftAt = this.time;
    s.wall = null;
    s.frame = null;
    if (w) {
      s.vx += w.nx * push;
      s.vy += w.ny * push;
    }
    s.mode = "air";
  }

  /** The board flat against the wall: up out of it, forward along the way you're going. */
  private wallFrame(nx: number, ny: number): void {
    const s = this.s;
    let fx = s.vx;
    let fy = s.vy;
    let fz = s.vz;
    const fn = fx * nx + fy * ny;
    fx -= nx * fn;
    fy -= ny * fn;
    let l = Math.hypot(fx, fy, fz);
    if (l < 1e-3) {
      fx = -ny;
      fy = nx;
      fz = 0;
      l = 1;
    }
    s.frame = { fx: fx / l, fy: fy / l, fz: fz / l, ux: nx, uy: ny, uz: 0 };
  }

  /** Square onto the coping with the right stick held: a stall until you let go. */
  private lockStall(line: GrindLine, along: number, out: { x: number; y: number }): void {
    const s = this.s;
    // No stalling on a slope (a hubba, a sloped rail): it slides (tail/nose stall) or grinds (axle stall) down it instead.
    if (Math.abs(line.hb - line.h) / (line.length || 1) > 0.08) {
      const down = line.hb < line.h ? 1 : -1;
      const lineAngle = Math.atan2(line.dy, line.dx);
      const end = controls.lockEnd();
      s.heading = wrapAngle(end === "center" ? lineAngle + (down > 0 ? 0 : Math.PI) : lineAngle + Math.PI / 2);
      const start = PHYS.grindMinSpeed + 12;
      if (this.lockGrind(line, along, down * start, start)) return;
    }
    const fromAir = s.mode === "air";
    s.mode = "grind";
    s.x = line.ax + line.dx * along;
    s.y = line.ay + line.dy * along;
    s.z = lineHeight(line, along);
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    // The right stick picks it (input.ts stallName) and the way it turns the board names it FS / BS.
    // Inverts need a coping (a quarter's, a bowl's): anywhere else it's an axle stall.
    let picked = controls.stallName();
    if (picked === "Invert" && line.kind !== "coping") picked = "Axle Stall";
    let turn = controls.lockTurn();
    // Held still: a Rock and Roll, or spun round in the air onto it a Disaster (FS / BS by the spin).
    if (picked === "Rock and Roll" && fromAir && Math.abs(s.airSpin) >= DISASTER_SPIN) {
      picked = "Disaster";
      turn = this.spinBS(s.airSpin > 0);
    }
    // Nose loaded coming down from a spin in the air (turned round to face back into the ramp): a Nose
    // Blunt, FS / BS by the spin.
    if ((picked === "Nose Stall" || picked === "Invert") && fromAir && Math.abs(s.airSpin) >= DISASTER_SPIN) {
      picked = "Nose Blunt";
      turn = this.spinBS(s.airSpin > 0);
    } else if (picked === "Nose Stall" && s.fakie) {
      // Rolling up it fakie (already facing back into the ramp), nose loaded: a Nose Blunt too, no spin needed.
      picked = "Nose Blunt";
    }
    // Tail loaded but not turned: straight up onto the back wheels, a Blunt (back in fakie).
    if (picked === "Tail Stall" && turn === null) picked = "Blunt Stall";
    const lineAngle = Math.atan2(line.dy, line.dx);
    if (picked === "Axle Stall") {
      // Both trucks on the edge, like a 50-50: the board lies along it, turned onto it the way the stick says.
      const along = turn === null ? s.heading : Math.atan2(out.y, out.x) + (turn !== this.goofy ? 1 : -1) * (Math.PI / 2);
      s.heading = Math.abs(angleDiff(lineAngle, along)) <= Math.PI / 2 ? lineAngle : lineAngle + Math.PI;
    } else if (picked === "Tail Stall" || picked === "Disaster") {
      // Tail hooked on the edge, the nose up over the ramp; a Disaster faces down into the ramp too
      // (the board across the coping, its middle on it, after the 180).
      s.heading = Math.atan2(-out.y, -out.x);
    } else {
      s.heading = Math.atan2(out.y, out.x);
    }
    // A nose stall goes straight up onto it: it doesn't turn.
    if (picked === "Nose Stall") turn = null;
    if (turn !== null) picked = `${turn ? "BS" : "FS"} ${picked}`;
    s.trick = null;
    s.grab = null;
    const name = `${s.switchStance ? "Switch " : ""}${picked}`;
    s.grind = {
      line,
      s: along,
      dir: 1,
      speed: 0,
      style: "stall",
      name,
      balance: (Math.random() - 0.5) * 0.16,
      balanceVel: (Math.random() - 0.5) * 0.4,
      time: 0,
      boardOffset: 0,
    };
    controls.calibrateBalance();
    this.jump = [];
    this.events.push({ type: "grindStart", name, style: "stall", kind: line.kind });
  }

  /** Back down into the transition from a stall: facing down the wall with a little speed. */
  private dropIn(vz: number): void {
    const s = this.s;
    const held = s.grind?.line;
    // Off a ledge (a hubba's edge) or a rail, letting go: step down off its side, onto the floor beside it.
    // (Dropping "back in" there left you on the edge itself, half inside the hubba: stuck.)
    // Popping a trick out of it too: off its side, straight up (no "vert" back onto a wall that isn't there).
    if (held && held.kind !== "coping") {
      this.stepOffEdge(held, vz);
      return;
    }
    const out = s.grind?.line.out ?? { x: -Math.cos(s.heading), y: -Math.sin(s.heading) };
    const bowlId = s.grind?.line.bowlId;
    // Off a nose stall or a blunt you come back in the way you went up: fakie.
    const kind = stallKind(s);
    const toFakie = vz <= 0 && (kind === "nose" || kind === "blunt");
    s.grind = null;
    this.events.push({ type: "grindEnd" });
    s.regrindCooldown = PHYS.regrindCooldown;
    s.x -= out.x * 2.5;
    s.y -= out.y * 2.5;
    s.heading = toFakie ? Math.atan2(out.y, out.x) : Math.atan2(-out.y, -out.x);
    s.fakie = toFakie;
    if (vz > 0) {
      this.enterAir(vz);
      s.vert = true;
      const bowl = bowlId ? OBSTACLES.find((o) => o.id === bowlId) : undefined;
      s.vertLock =
        bowl && bowl.kind === "bowl"
          ? { kind: "bowl", cx: bowl.cx, cy: bowl.cy, r: Math.hypot(s.x - bowl.cx, s.y - bowl.cy) }
          : { kind: "plane", ox: s.x, oy: s.y, nx: out.x, ny: out.y };
      return;
    }
    s.mode = "ride";
    s.z = this.floor();
    s.vx = -out.x * 50;
    s.vy = -out.y * 50;
    s.groundVz = 0;
  }

  /**
   * The hubbas are solid: whatever got you there (a stall's exit, a landing on the edge, a collision that
   * slipped), you're never left inside one below its top. Out past its nearest face, not moving into it.
   */
  private keepOutOfHubbas(): void {
    const s = this.s;
    if (s.mode === "grind" || s.mode === "bail") return;
    for (let i = 0; i < 3; i++) {
      const out = hubbaEscape(s.x, s.y, s.z);
      if (!out) return;
      s.x = out.x;
      s.y = out.y;
      const into = s.vx * out.nx + s.vy * out.ny;
      if (into < 0) {
        s.vx -= out.nx * into;
        s.vy -= out.ny * into;
      }
      if (s.mode === "ride") s.z = this.floor();
    }
  }

  /** Letting go of a stall on a ledge or rail: off its lower side (away from a hubba's top), rolling a little. */
  private stepOffEdge(line: GrindLine, vz = 0): void {
    const s = this.s;
    s.grind = null;
    this.events.push({ type: "grindEnd" });
    s.regrindCooldown = PHYS.regrindCooldown;
    const nx = -line.dy;
    const ny = line.dx;
    const z = s.z;
    // The side that's lower (the floor, not the hubba's top), and clear to stand on.
    const sides = [1, -1]
      .map((k) => ({ x: nx * k, y: ny * k, h: floorAt(s.x + nx * k * EDGE_STEP, s.y + ny * k * EDGE_STEP, z) }))
      .sort((a, b) => a.h - b.h);
    const side = sides.find((o) => !isBlocked(s.x, s.y, s.x + o.x * EDGE_STEP, s.y + o.y * EDGE_STEP, Math.max(o.h, z))) ?? sides[0]!;
    s.x += side.x * EDGE_STEP;
    s.y += side.y * EDGE_STEP;
    s.heading = Math.atan2(side.y, side.x);
    s.vx = side.x * 35;
    s.vy = side.y * 35;
    // Popped, or higher than the floor there: in the air (landing as usual).
    if (vz > 0 || side.h < z - 0.5) {
      s.z = Math.max(z, side.h);
      this.enterAir(vz);
      return;
    }
    s.mode = "ride";
    s.z = side.h;
    s.groundVz = 0;
  }

  /** A trick as done in the current stance: switch and/or fakie. */
  private stanced(def: TrickDef): TrickDef {
    const s = this.s;
    const fakie = s.fakie ? inFakie(def) : def;
    return s.switchStance ? inSwitch(fakie) : fakie;
  }

  /** `late`: just off an edge (PHYS.coyote): never lower than the edge threw you, and no wall to climb. */
  private pop(id: TrickId, late = false): void {
    const s = this.s;
    const slow = this.slowOnFlat();
    const thrown = late ? s.vz : 0;
    // Left stick pushed up with a shove-it flick: a no comply 180, rider and board round together.
    const noComply = this.acceptInput && s.stance !== "nollie" && controls.leftPushedUp() ? NO_COMPLY_OF[id] : undefined;
    if (noComply) {
      this.noComply(noComply);
      return;
    }
    // Left stick pushed up with a flick straight up: a boneless (a foot plant, the board grabbed up).
    if (this.acceptInput && s.stance !== "nollie" && BONELESS_OF[id] && controls.leftPushedUp()) {
      const def = this.stanced(TRICKS[BONELESS_OF[id]!]);
      this.enterAir(PHYS.ollieSpeed * BONELESS_POP);
      this.slowJump = slow;
      s.trick = { def, t: 0 };
      this.events.push({ type: "pop", nose: false });
      this.jump = [];
      this.trickEvent(def);
      return;
    }
    const base = s.stance === "nollie" ? inNollieStance(TRICKS[id]) : TRICKS[id];
    const def = this.stanced(base);
    // Popping while riding up a quarter pipe or bowl wall: go straight up it and come back down onto it.
    // (Not up a bank: off a sloped bank you fly on forward, the way you were going.)
    const slope = floorSlope(s.x, s.y, s.z);
    const steep = Math.hypot(slope.x, slope.y);
    const climbing = !late && steep > 0.45 && transitionAt(s.x, s.y, s.z) && (this.onDeck() || !onBank(s.x, s.y)) ? (s.vx * slope.x + s.vy * slope.y) / steep : 0;
    const groundVz = s.groundVz;
    // How high: as far as the flick has gone yet (input popPower), growing for a moment as it goes on (air).
    const full = def.nose ? PHYS.nollieSpeed : PHYS.ollieSpeed;
    const power = this.acceptInput ? controls.popPower() : 1;
    const given = full * lerp(LOW_POP, 1, power);
    this.enterAir(given);
    this.slowJump = slow;
    this.popGrow = { left: POP_GROW_S, full, given };
    if (thrown > given) {
      s.vz = thrown;
      this.popGrow = null;
    }
    if (climbing > 25) {
      const nx = slope.x / steep;
      const ny = slope.y / steep;
      s.vx -= nx * climbing;
      s.vy -= ny * climbing;
      s.vz = clamp(s.vz + Math.max(0, groundVz) * 0.9 * PHYS.launchScale, 0, PHYS.maxLaunch);
      s.vert = true;
      const bowl = bowlAt(s.x, s.y);
      s.vertLock = bowl
        ? { kind: "bowl", cx: bowl.cx, cy: bowl.cy, r: Math.hypot(s.x - bowl.cx, s.y - bowl.cy) }
        : { kind: "plane", ox: s.x, oy: s.y, nx, ny };
    }
    s.trick = { def, t: 0 };
    this.events.push({ type: "pop", nose: def.nose });
    this.jump = [];
    this.trickEvent(def);
    this.backToOllie();
  }

  /**
   * A no comply 180: a low pop off the back foot, the front one down on the ground; you and the board
   * turn round together (the board's swing plays out over TURNAROUND_S) and land rolling fakie.
   */
  private noComply(id: TrickId): void {
    const s = this.s;
    const def = this.stanced(TRICKS[id]);
    const bs = id === "no_comply";
    // Backside: clockwise for a regular rider (spinBS), the other way for a goofy one.
    const turn = (bs !== this.goofy ? 1 : -1) * Math.PI;
    const slow = this.slowOnFlat();
    this.enterAir(PHYS.ollieSpeed * NO_COMPLY_POP);
    this.slowJump = slow;
    s.heading = wrapAngle(s.heading + turn);
    s.turnLag -= turn;
    s.trick = { def, t: 0 };
    this.events.push({ type: "pop", nose: false });
    this.jump = [];
    this.trickEvent(def);
  }

  /** Into a manual (on the tail) or a nose manual. */
  private startManual(nose: boolean): void {
    const s = this.s;
    s.manual = { nose, balance: (Math.random() - 0.5) * 0.12, balanceVel: (Math.random() - 0.5) * 0.3, time: 0, fatigue: this.comboManuals * PHYS.manualFatigue };
    controls.manualStarted();
    this.events.push({ type: "manualStart", name: `${s.switchStance ? "Switch " : ""}${nose ? "Nose Manual" : "Manual"}`, slow: this.slowOnFlat() });
  }

  /** After a nollie trick the feet go back to ollie position (regular or switch, whichever you're riding). */
  private backToOllie(): void {
    const s = this.s;
    if (s.stance !== "nollie") return;
    s.stance = "ollie";
    this.events.push({ type: "stance", stance: s.stance, switchStance: s.switchStance });
  }

  private enterAir(vz: number): void {
    const s = this.s;
    this.popGrow = null;
    this.slowJump = false;
    this.rolledOff = false;
    s.mode = "air";
    s.vz = vz;
    s.airSpin = 0;
    s.airTime = 0;
    s.vert = false;
    s.vertLock = null;
    s.groundVz = 0;
    s.pushing = false;
    s.braking = false;
    s.powerslide = false;
    s.grab = null;
    if (s.manual) {
      s.manual = null;
      this.events.push({ type: "manualEnd" });
    }
  }

  // --- Air ------------------------------------------------------------------

  /** Seconds until you touch the ground, the way you're falling (Infinity: not within `within`). */
  private landsIn(within: number): number {
    const s = this.s;
    for (let t = 0; t <= within; t += 1 / 60) {
      const z = s.z + s.vz * t - (PHYS.airGravity * t * t) / 2;
      if (z <= floorAt(s.x + s.vx * t, s.y + s.vy * t, z)) return t;
    }
    return Infinity;
  }

  private air(dt: number, acceptInput: boolean, trickId: TrickId | null): void {
    const s = this.s;
    s.airTime += dt;
    if (trickId && this.rolledOff && s.airTime <= PHYS.coyote) {
      this.pop(trickId, true);
      return;
    }
    // No time left to turn it (or nothing to pop off): kept for the ground (see step).
    if (trickId) {
      const window = POP_ONLY.has(trickId) ? PHYS.landBufferPop : PHYS.landBufferFlip;
      if (this.landsIn(window) <= window) {
        this.landTrick = { id: trickId, until: this.time + window + 0.1 };
        trickId = null;
      }
    }
    // The flick still going out: the pop gets the rest of its height.
    const grow = this.popGrow;
    if (grow && grow.left > 0) {
      grow.left -= dt;
      const target = grow.full * lerp(LOW_POP, 1, acceptInput ? controls.popPower() : 1);
      if (target > grow.given) {
        s.vz += target - grow.given;
        grow.given = target;
      }
    }
    const steer = acceptInput ? controls.steer() : 0;
    if (steer !== 0) {
      const turn = steer * PHYS.spinRate * dt;
      s.heading = wrapAngle(s.heading + turn);
      s.airSpin += turn;
    }
    const flipDone = !s.trick || s.trick.t >= s.trick.def.duration;
    // Grab: hold the right stick in any direction once the flip is done.
    const grab = acceptInput ? controls.grab() : null;
    if (grab && flipDone && !s.grab) {
      s.grab = { name: GRABS[grab], time: 0 };
      this.events.push({ type: "grabStart", name: s.grab.name, slow: this.slowJump });
    } else if (!grab && s.grab) {
      s.grab = null;
      this.events.push({ type: "grabEnd" });
    }
    if (s.grab) s.grab.time += dt;
    if (trickId && !s.grab && !POP_ONLY.has(trickId) && !this.doubleUp(trickId) && flipDone) {
      const def = this.stanced(TRICKS[trickId]);
      s.trick = { def, t: 0 };
      this.airTrick(def);
    }

    if (acceptInput) controls.takeKick();
    s.vz -= PHYS.airGravity * dt;
    const vxBefore = s.vx;
    const vyBefore = s.vy;
    const impact = this.moveXY(dt);
    if (impact > 0) {
      // Flying into a wall side-on: ride it (moveXY bounced the velocity, so judge by the one before).
      const vx = s.vx;
      const vy = s.vy;
      s.vx = vxBefore;
      s.vy = vyBefore;
      if (this.tryWallride(0)) return;
      s.vx = vx;
      s.vy = vy;
    }
    if (impact > PHYS.bailImpact) {
      this.bail("¡Te comiste la pared!");
      return;
    }
    this.applyVertLock();
    s.z += s.vz * dt;
    this.bumpHead();
    if (this.enterShell(s.x - s.vx * dt, s.y - s.vy * dt)) return;

    if (s.vz <= 40 && acceptInput && controls.grindPressedWithin(PHYS.grindPressWindow) && (this.trySnapGrind() || this.trySnapStall())) return;

    const ground = this.floor();
    if (s.z <= ground) this.land(ground);
  }

  /** Transition air: stay lined up with the wall (bowl radius or quarter-pipe plane), keep only the sideways speed. */
  private applyVertLock(): void {
    const s = this.s;
    const lock = s.vertLock;
    if (!lock) return;
    if (lock.kind === "bowl") {
      const dx = s.x - lock.cx;
      const dy = s.y - lock.cy;
      const r = Math.hypot(dx, dy) || 1;
      const nx = dx / r;
      const ny = dy / r;
      s.x = lock.cx + nx * lock.r;
      s.y = lock.cy + ny * lock.r;
      const radial = s.vx * nx + s.vy * ny;
      s.vx -= nx * radial;
      s.vy -= ny * radial;
    } else {
      const d = (s.x - lock.ox) * lock.nx + (s.y - lock.oy) * lock.ny;
      s.x -= lock.nx * d;
      s.y -= lock.ny * d;
      const normal = s.vx * lock.nx + s.vy * lock.ny;
      s.vx -= lock.nx * normal;
      s.vy -= lock.ny * normal;
    }
  }

  private land(ground: number): void {
    const s = this.s;
    const fall = s.vz;
    s.z = ground;
    s.vz = 0;
    if (s.grab) {
      s.grab = null;
      this.events.push({ type: "grabEnd" });
    }
    if (s.trick && s.trick.t < s.trick.def.duration * 0.82) {
      this.bail(`¡No terminaste el ${s.trick.def.name}!`);
      return;
    }
    // Coming down into a transition (another bowl's wall, a bank) facing down it: line up with it,
    // as in THPS / Skate. The board turns to run down the wall and a big drop is absorbed by it.
    let intoTransition = false;
    if (!s.vert) {
      const slope = floorSlope(s.x, s.y, s.z);
      const steep = Math.hypot(slope.x, slope.y);
      if (steep > 0.25) {
        const down = Math.atan2(-slope.y, -slope.x);
        const going = Math.atan2(s.vy, s.vx);
        const off = angleDiff(down, going);
        if (Math.abs(off) < TRANSITION_CATCH && Math.hypot(s.vx, s.vy) > 1) {
          intoTransition = true;
          // Most of the way round to straight down the wall; the speed comes along.
          const turn = -off * 0.75;
          const cos = Math.cos(turn);
          const sin = Math.sin(turn);
          const vx = s.vx * cos - s.vy * sin;
          s.vy = s.vx * sin + s.vy * cos;
          s.vx = vx;
          s.heading = wrapAngle(s.heading + turn);
        }
      }
    }
    if (fall < -PHYS.bailFall * (intoTransition ? 1.7 : 1)) {
      this.bail("¡Caída muy alta!");
      return;
    }

    let spin: { name: string; points: number } | null = null;
    const travelSpeed = Math.hypot(s.vx, s.vy);
    // (rolling too slowly to land crooked: a first ollie is a clean one too)
    let feel: "clean" | "sketchy" | undefined = travelSpeed <= 30 ? "clean" : undefined;
    if (s.vert) {
      // Transition air: you come back down the wall facing down it, keeping your sideways carve,
      // and the drop turns into speed down the transition.
      const slope = floorSlope(s.x, s.y, s.z);
      const steep = Math.hypot(slope.x, slope.y);
      const lock = s.vertLock;
      let down = { x: -Math.cos(s.heading), y: -Math.sin(s.heading) };
      if (steep > 0.05) down = { x: -slope.x / steep, y: -slope.y / steep };
      else if (lock?.kind === "plane") down = { x: -lock.nx, y: -lock.ny };
      // Launches are scaled down (launchScale) but the wall gives it all back: speed is kept round a bowl.
      const drop = (Math.max(0, -fall) * 0.8 * clamp(steep, 0.3, 1)) / PHYS.launchScale;
      s.vx += down.x * drop;
      s.vy += down.y * drop;
      s.heading = Math.atan2(s.vy, s.vx);
      s.fakie = false;
      feel = "clean";
      // Every transition air comes back around 180; spinning more makes it a 360, 540...
      const degrees = 180 + Math.abs((s.airSpin * 180) / Math.PI);
      const match = SPIN_POINTS.find(([min]) => degrees >= min) ?? [0, "180", 200];
      spin = match[1] === "180" ? { name: "Air", points: 220 } : { name: `${this.spinBS(s.airSpin >= 0) ? "BS" : "FS"} ${match[1]}`, points: match[2] + 120 };
    } else if (travelSpeed > 30) {
      const travel = Math.atan2(s.vy, s.vx);
      const off = Math.abs(angleDiff(s.heading, travel));
      if (off > PHYS.bailLandAngle && off < Math.PI - PHYS.bailLandAngle) {
        this.bail("¡Aterrizaste cruzado!");
        return;
      }
      const crooked = Math.min(off, Math.PI - off);
      feel = crooked <= PHYS.cleanAngle ? "clean" : crooked >= PHYS.sketchyAngle ? "sketchy" : undefined;
      // Landing backwards (a 180) rides away fakie, the board on the line of travel.
      s.fakie = off >= Math.PI - PHYS.bailLandAngle;
      s.heading = s.fakie ? wrapAngle(travel + Math.PI) : travel;
    }
    if (!s.vert) {
      const degrees = Math.abs((s.airSpin * 180) / Math.PI);
      const match = SPIN_POINTS.find(([min]) => degrees >= min);
      if (match) spin = { name: `${this.spinBS(s.airSpin > 0) ? "BS" : "FS"} ${match[1]}`, points: match[2] };
    }
    // Slow landings: rolling tail first is fakie, whatever you took off as.
    if (!s.vert && travelSpeed <= 30 && travelSpeed > 1) s.fakie = Math.cos(angleDiff(s.heading, Math.atan2(s.vy, s.vx))) < 0;
    // Riding fakie the board's line runs the other way: you roll tail first.
    const dir = s.fakie ? -1 : 1;
    // Keep the speed you carried in, but on the board's line.
    if (!s.vert) {
      // Landing on a bank or into a transition, facing down it: the fall turns into speed (Skate 3 style).
      const slope = floorSlope(s.x, s.y, s.z);
      const steep = Math.hypot(slope.x, slope.y);
      if (steep > 0.12) {
        const downX = -slope.x / steep;
        const downY = -slope.y / steep;
        const facing = (Math.cos(s.heading) * downX + Math.sin(s.heading) * downY) * dir;
        if (facing > 0.3) {
          const gain = Math.max(0, -fall) * 0.5 * Math.min(steep, 1) * facing;
          s.vx += downX * gain;
          s.vy += downY * gain;
        }
      }
    }
    const keep = Math.min(PHYS.maxSpeed, Math.hypot(s.vx, s.vy) * PHYS.landKeep);
    s.vx = Math.cos(s.heading) * keep * dir;
    s.vy = Math.sin(s.heading) * keep * dir;
    s.mode = "ride";
    s.trick = null;
    s.vert = false;
    s.vertLock = null;
    s.groundVz = 0;
    const hard = fall < -170;
    // Only a jump with something in it feels like anything: hopping off a kerb doesn't.
    if (this.jump.length === 0 && !spin) feel = undefined;
    else if (hard && feel === "clean") feel = undefined;
    this.events.push({ type: "land", hard, spin: this.landSpin(spin), feel, slow: this.slowJump });
    // Landing with the right stick all the way down (or up, or a manual key held) catches a manual, to keep the combo going.
    // (not with a trick waiting to pop: the stick's still where its flick ended)
    const caught = this.acceptInput && !this.landTrick ? controls.manualOnLanding() : null;
    if (caught) this.startManual(caught === "nose");
  }

  // --- Grinds ---------------------------------------------------------------

  private trySnapGrind(): boolean {
    const s = this.s;
    const hs = Math.hypot(s.vx, s.vy);
    if (hs < 25) return false;
    // The nearest edge in reach wins (a wide hubba has one each side: the one you come down on).
    const near: { line: GrindLine; along: number; d: number }[] = [];
    for (const line of GRIND_LINES) {
      if (line.wall || (line.id === s.lastLineId && s.regrindCooldown > 0)) continue;
      // A coping needs the stick held on purpose (a quick touch there is an ollie out: see lipLockHeld).
      if (line.kind === "coping" && !controls.lipLockHeld()) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      const lineZ = lineHeight(line, proj.t * line.length);
      if (s.z < lineZ - 3 || s.z > lineZ + 9) continue;
      // Ledges are a full block: landing on a thin one's top still catches its edge.
      if (proj.distance > (line.kind === "ledge" ? PHYS.grindSnap + 3 : PHYS.grindSnap)) continue;
      const along = proj.t * line.length;
      if (along < (line.prev ? 0 : 2) || line.length - along < (line.next ? 0 : 2)) continue;
      near.push({ line, along, d: proj.distance });
    }
    near.sort((a, b) => a.d - b.d);
    for (const { line, along } of near) {
      const alongSpeed = s.vx * line.dx + s.vy * line.dy;
      if (s.vert && line.kind === "coping" && Math.abs(alongSpeed) < 40) continue;
      if (this.lockGrind(line, along, alongSpeed, hs)) return true;
    }
    return false;
  }

  /**
   * From riding: an edge (coping or ledge) within reach and level with your
   * wheels. Moving along it grinds; coming at it slow or square stalls on it.
   */
  private tryRollOn(): boolean {
    const s = this.s;
    const hs = Math.hypot(s.vx, s.vy);
    // Climbing a ramp to its top (whatever edge is up there, a coping or a ledge): only a held stick locks on.
    if (s.groundVz > 20 && !controls.lipLockHeld()) return false;
    let best: GrindLine | null = null;
    let bestD = Infinity;
    let bestAlong = 0;
    for (const line of GRIND_LINES) {
      if (line.wall || (line.id === s.lastLineId && s.regrindCooldown > 0)) continue;
      // A coping needs the stick held on purpose (a quick touch there is an ollie out: see lipLockHeld).
      if (line.kind === "coping" && !controls.lipLockHeld()) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      if (proj.distance > PHYS.grindSnap) continue;
      const along = proj.t * line.length;
      if (along < (line.prev ? 0 : 1) || line.length - along < (line.next ? 0 : 1)) continue;
      const lineZ = lineHeight(line, along);
      // Level with the wheels: copings on the deck, low ledges (a curb you roll up against).
      if (Math.abs(s.z - lineZ) > 4) continue;
      // Heading toward it or along it, not away.
      const toward = (line.ax + line.dx * along - s.x) * s.vx + (line.ay + line.dy * along - s.y) * s.vy;
      const alongSpeed = Math.abs(s.vx * line.dx + s.vy * line.dy);
      if (toward < 0 && alongSpeed < hs * 0.7) continue;
      if (proj.distance < bestD) {
        bestD = proj.distance;
        best = line;
        bestAlong = along;
      }
    }
    if (!best) return false;
    const alongSpeed = s.vx * best.dx + s.vy * best.dy;
    if (Math.abs(alongSpeed) >= PHYS.grindMinSpeed + 6 && this.lockGrind(best, bestAlong, alongSpeed, hs)) return true;
    // Slow, or square to it: a stall, facing back the way you came.
    const nx = -best.dy;
    const ny = best.dx;
    const side = (s.x - best.ax) * nx + (s.y - best.ay) * ny;
    const out = best.out ?? (side >= 0 ? { x: nx, y: ny } : { x: -nx, y: -ny });
    this.lockStall(best, bestAlong, out);
    return true;
  }

  /** In the air, slow, right over an edge: stall on it (no speed needed). */
  private trySnapStall(): boolean {
    const s = this.s;
    for (const line of GRIND_LINES) {
      if (line.wall || (line.id === s.lastLineId && s.regrindCooldown > 0)) continue;
      // A coping needs the stick held on purpose (a quick touch there is an ollie out: see lipLockHeld).
      if (line.kind === "coping" && !controls.lipLockHeld()) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      const along = proj.t * line.length;
      if (along < (line.prev ? 0 : 1) || line.length - along < (line.next ? 0 : 1)) continue;
      const lineZ = lineHeight(line, along);
      if (s.z < lineZ - 3 || s.z > lineZ + 9 || proj.distance > PHYS.grindSnap) continue;
      const nx = -line.dy;
      const ny = line.dx;
      const side = (s.x - line.ax) * nx + (s.y - line.ay) * ny;
      this.lockStall(line, along, line.out ?? (side >= 0 ? { x: nx, y: ny } : { x: -nx, y: -ny }));
      return true;
    }
    return false;
  }

  /** Locks onto an edge: grind, feeble/smith/crooked or slide depending on the board angle. */
  private lockGrind(line: GrindLine, along: number, alongSpeed: number, hs: number): boolean {
    const s = this.s;
    {
      const t = along / line.length;
      const lineAngle = Math.atan2(line.dy, line.dx);
      const boardOff = Math.abs(Math.cos(s.heading - lineAngle));
      const boardAngle = Math.acos(clamp(boardOff, 0, 1));
      let style: GrindStyle = boardAngle < PHYS.grindAngle ? "grind" : boardAngle > PHYS.slideAngle ? "slide" : "crooked";
      // Grinds need to roll along the edge; a board coming in crossed slides with whatever speed it carries.
      if (style !== "slide" && Math.abs(alongSpeed) < PHYS.grindMinSpeed + 6) return false;
      const dir: 1 | -1 = alongSpeed > 4 ? 1 : alongSpeed < -4 ? -1 : t < 0.5 ? 1 : -1;
      const travelAngle = dir === 1 ? lineAngle : lineAngle + Math.PI;
      // Frontside when the obstacle is on the toe side (regular stance: right of travel).
      const nx = -line.dy;
      const ny = line.dx;
      const offset = (s.x - line.ax) * nx + (s.y - line.ay) * ny;
      const lateralV = s.vx * nx + s.vy * ny;
      const towardSign = Math.abs(offset) > 1 ? -Math.sign(offset) : Math.sign(lateralV) || 1;
      // Which way the rider faces (where their toes are) is the way they came in, not where the board
      // is turned: a board swung across the edge (a boardslide, a lipslide) points its toes along it,
      // either way round, and that's not a side. Lined up with the edge: forwards or fakie as it points;
      // across it: as they were rolling when they popped (fakie or not).
      const travel = Math.atan2(s.vy, s.vx);
      const lined = Math.abs(Math.cos(angleDiff(s.heading, travel)));
      const facing = Math.hypot(s.vx, s.vy) < 1 ? s.heading : lined > 0.5 ? (Math.cos(angleDiff(s.heading, travel)) >= 0 ? travel : travel + Math.PI) : travel + (s.fakie ? Math.PI : 0);
      const toeX = -Math.sin(facing);
      const toeY = Math.cos(facing);
      // Switch: the other foot leads, so toes and heels swap sides.
      // Goofy riders' toes point the other way (and switch flips it again).
      const frontside = (nx * toeX + ny * toeY) * towardSign * (s.switchStance !== prefs.goofy() ? -1 : 1) > 0;
      // Rolling tail first onto it (along it, not across): a fakie grind, ridden away fakie.
      // Slides too: facing back the way you go (popped rolling fakie, or spun round onto it) is a fakie slide,
      // the board's turn and the rider's posture taken from that side (else the name's FS / BS and the board
      // turned under the rider disagreed: the other side's posture, the board stood up like a blunt).
      const fakie = Math.cos(angleDiff(style === "slide" ? facing : s.heading, travelAngle)) < 0;
      // Where the edge is from you (ox, oy) and where the nose points now.
      const ox = nx * towardSign;
      const oy = ny * towardSign;
      const noseNowOver = Math.cos(s.heading) * ox + Math.sin(s.heading) * oy > 0;
      // The right stick: the end it loaded and the way it turns the board (backside = nose to the toes).
      const loaded = controls.lockEnd();
      const end: BoardEnd = loaded === "center" && s.stance === "nollie" ? "nose" : loaded;
      const turn = controls.lockTurn();
      // A turn with an end loaded hangs the board over one side of the edge: a crooked-type grind.
      if (style === "grind" && turn !== null && end !== "center") style = "crooked";
      // Nose over the edge: turned that way with the stick, else the way the board came in.
      const noseOver = turn !== null ? turn === frontside : style === "grind" ? null : noseNowOver;
      // The board on the line, the nose turned over the edge or away from it (and back to front riding fakie).
      const baseAngle = travelAngle + (fakie ? Math.PI : 0);
      const towardEdge = Math.sign(Math.cos(baseAngle) * oy - Math.sin(baseAngle) * ox) || 1;
      const hang = style === "slide" ? Math.PI / 2 : style === "crooked" ? 0.55 : 0;
      // (a noseslide has its nose over the edge, a tailslide its tail: the nose points back where you came from)
      const tilt =
        style === "slide" && end !== "center" ? (end === "nose" ? 1 : -1) : noseOver === null ? (style === "slide" ? 1 : 0) : noseOver ? 1 : -1;
      const boardOffset = (fakie ? Math.PI : 0) + towardEdge * tilt * hang;
      const speed = style === "slide" ? Math.max(Math.abs(alongSpeed), hs * 0.7) : Math.abs(alongSpeed);

      s.mode = "grind";
      s.x = line.ax + line.dx * along;
      s.y = line.ay + line.dy * along;
      s.z = lineHeight(line, along);
      s.vz = 0;
      s.heading = wrapAngle(travelAngle);
      s.vert = false;
      s.vertLock = null;
      if (s.grab) {
        s.grab = null;
        this.events.push({ type: "grabEnd" });
      }
      if (s.trick && s.trick.t < s.trick.def.duration * 0.82) {
        // Locked into a grind mid-flip: the board never came back around.
        this.bail(`¡No terminaste el ${s.trick.def.name}!`);
        return true;
      }
      s.trick = null;
      const name = grindName(line.kind, style, end, frontside, s.switchStance, fakie, noseOver);
      s.grind = {
        line,
        s: along,
        dir,
        speed: Math.min(speed, PHYS.maxSpeed),
        style,
        name,
        balance: (Math.random() - 0.5) * 0.16,
        balanceVel: (Math.random() - 0.5) * 0.4,
        time: 0,
        boardOffset,
        fakie,
      };
      controls.calibrateBalance();
      this.jump = [];
      this.events.push({ type: "grindStart", name, style, kind: line.kind });
      return true;
    }
  }

  private grindStep(dt: number, acceptInput: boolean, trickId: TrickId | null): void {
    const s = this.s;
    const g = s.grind;
    if (!g) {
      this.enterAir(0);
      return;
    }
    g.time += dt;
    if (acceptInput) controls.takeKick();
    if (g.style === "stall") {
      // Sitting on the coping: let go of the right stick to drop back in, flick to pop out of it.
      s.vx = 0;
      s.vy = 0;
      if (trickId) {
        this.dropIn(PHYS.ollieSpeed * 0.9);
        this.events.push({ type: "pop", nose: false });
        this.jump = [];
        if (!POP_ONLY.has(trickId)) {
          const def = this.stanced(TRICKS[trickId]);
          s.trick = { def, t: 0 };
          this.trickEvent(def);
        }
        return;
      }
      if (acceptInput && !controls.grindHeld()) {
        this.dropIn(0);
        return;
      }
      // Balance: the grinds' pendulum, but it gets away from you faster (a stall sits still, nothing carries
      // you). Lose it and you drop back in off the coping: the stall is over but you ride on, no bail.
      this.sway(g, dt, acceptInput, PHYS.stallBalanceGrowth);
      if (Math.abs(g.balance) >= 1 || g.time > STALL_MAX_S) this.dropIn(0);
      return;
    }
    g.speed -= (g.style === "slide" ? PHYS.slideFriction : PHYS.grindFriction) * dt;
    // Down a sloped rail or hubba gravity pulls you along it; up one it slows you.
    const rise = (g.line.hb - g.line.h) / (g.line.length || 1);
    // Copings that hump (the crail's, over its arch) pull far less: a grind carries up and over it.
    const pull = g.line.kind === "coping" ? COPING_GRAVITY : 1;
    if (rise !== 0) g.speed -= g.dir * PHYS.gravity * pull * (rise / Math.hypot(1, rise)) * dt;
    if (g.speed < 0) {
      g.speed = -g.speed;
      g.dir = g.dir === 1 ? -1 : 1;
      s.heading = wrapAngle(s.heading + Math.PI);
      // The board stays put: rolling back along it swaps forward and fakie.
      g.boardOffset = wrapAngle(g.boardOffset + Math.PI);
      g.fakie = !g.fakie;
    }
    g.s += g.dir * g.speed * dt;

    this.sway(g, dt, acceptInput, PHYS.balanceGrowth);

    // Round rims are chains of segments: roll straight onto the next one.
    const linked = g.s >= g.line.length ? g.line.next : g.s <= 0 ? g.line.prev : undefined;
    const nextLine = linked ? GRIND_LINE_BY_ID.get(linked) : undefined;
    if (nextLine) {
      g.s = g.s >= g.line.length ? g.s - g.line.length : nextLine.length + g.s;
      g.line = nextLine;
      s.heading = wrapAngle(Math.atan2(nextLine.dy * g.dir, nextLine.dx * g.dir));
    }
    const line = g.line;
    s.x = line.ax + line.dx * g.s;
    s.y = line.ay + line.dy * g.s;
    s.z = lineHeight(line, g.s);
    s.vx = line.dx * g.dir * g.speed;
    s.vy = line.dy * g.dir * g.speed;

    if (Math.abs(g.balance) >= 1) {
      const side = g.balance > 0 ? 1 : -1;
      s.x += -line.dy * side * 6;
      s.y += line.dx * side * 6;
      this.exitGrind(0);
      this.bail("¡Perdiste el equilibrio!");
      return;
    }
    if (trickId) {
      // Pop out of the grind; the flick also picks the trick out. Steering pushes you off to that side.
      const steer = acceptInput ? controls.steer() : 0;
      s.vx += -line.dy * g.dir * steer * 45;
      s.vy += line.dx * g.dir * steer * 45;
      this.exitGrind(PHYS.ollieSpeed * 0.82);
      this.events.push({ type: "pop", nose: false });
      this.jump = [];
      if (!POP_ONLY.has(trickId)) {
        const def = this.stanced(TRICKS[trickId]);
        s.trick = { def, t: 0 };
        this.trickEvent(def);
      }
      return;
    }
    if (acceptInput && !controls.grindHeld()) {
      // Let go of the stick: hop off toward the side you lean.
      const side = g.balance >= 0 ? 1 : -1;
      s.vx += -line.dy * side * 22;
      s.vy += line.dx * side * 22;
      this.exitGrind(42);
      return;
    }
    if (g.s <= 0 || g.s >= line.length) {
      this.exitGrind(18);
      return;
    }
    if (g.speed < PHYS.grindMinSpeed) {
      // Stalled: hop off to the side you lean toward.
      const side = g.balance >= 0 ? 1 : -1;
      s.vx += -line.dy * side * 30;
      s.vy += line.dx * side * 30;
      this.exitGrind(30);
    }
  }

  /** Grind and stall balance: an unstable pendulum that drifts harder the longer you hold it; lean to correct. */
  private sway(g: GrindState, dt: number, acceptInput: boolean, growth: number): void {
    const lean = acceptInput ? controls.balanceInput() : 0;
    const instability = PHYS.balanceDrift + g.time * growth;
    g.balanceVel += (g.balance * instability * 2.2 + (Math.random() - 0.5) * instability * 1.6 - lean * PHYS.balanceControl) * dt;
    g.balanceVel *= Math.exp(-dt * 2.4);
    g.balance += g.balanceVel * dt;
  }

  private exitGrind(vz: number): void {
    const s = this.s;
    const g = s.grind;
    if (g) {
      s.lastLineId = g.line.id;
      // Off a fakie grind you roll away fakie: the board's nose points back the way you came.
      s.heading = wrapAngle(s.heading + (g.fakie && g.style !== "stall" ? Math.PI : 0));
    }
    s.regrindCooldown = PHYS.regrindCooldown;
    s.grind = null;
    this.events.push({ type: "grindEnd" });
    this.enterAir(vz);
    // Leaving the coping: drop back into the transition (hold the left stick forward to go out over the deck instead).
    const out = g?.line.kind === "coping" ? g.line.out : undefined;
    if (g && out) {
      if (controls.exitIntent()) {
        s.vx += out.x * 40;
        s.vy += out.y * 40;
        return;
      }
      s.x -= out.x * 2.5;
      s.y -= out.y * 2.5;
      s.vert = true;
      const bowl = g.line.bowlId ? OBSTACLES.find((o) => o.id === g.line.bowlId) : undefined;
      s.vertLock =
        bowl && bowl.kind === "bowl"
          ? { kind: "bowl", cx: bowl.cx, cy: bowl.cy, r: Math.hypot(s.x - bowl.cx, s.y - bowl.cy) }
          : { kind: "plane", ox: s.x, oy: s.y, nx: out.x, ny: out.y };
    }
  }

  // --- Bails ----------------------------------------------------------------

  private bail(reason: string): void {
    const s = this.s;
    this.jump = [];
    // (falling cancels any nitro: the race's and the combos')
    this.nitro = 0;
    this.nitroCap = 0;
    this.kick = { t: 0, top: 0, accel: 0 };
    if (s.wall) {
      s.wall = null;
      s.frame = null;
    }
    if (s.shell) {
      s.shell = null;
      s.frame = null;
      s.z = Math.max(s.z, this.floor());
    }
    if (s.mode === "grind") this.events.push({ type: "grindEnd" });
    s.mode = "bail";
    s.bailTime = PHYS.bailSeconds;
    s.trick = null;
    s.grind = null;
    s.pushing = false;
    s.braking = false;
    s.powerslide = false;
    if (s.manual) this.events.push({ type: "manualEnd" });
    if (s.grab) this.events.push({ type: "grabEnd" });
    s.manual = null;
    s.grab = null;
    // (falling on the floor the hit takes half the speed; in the air you keep it till you come down)
    this.bailDown = s.z <= this.floor() + 0.5;
    if (this.bailDown) {
      s.vx *= BAIL_KEEP;
      s.vy *= BAIL_KEEP;
    }
    this.landTrick = null;
    this.getUpAt = -10;
    this.events.push({ type: "bail", reason });
  }

  /** Bailing: whether you've hit the floor yet (the hit, and the count to getting up, start there). */
  private bailDown = false;

  private bailStep(dt: number): void {
    const s = this.s;
    const ground0 = this.floor();
    const down = s.z <= ground0 + 0.01;
    if (down) {
      if (!this.bailDown) {
        // The hit: most of the speed goes into it.
        this.bailDown = true;
        s.vx *= BAIL_KEEP;
        s.vy *= BAIL_KEEP;
      }
      // Asked to get up, and down long enough: up you get, already pushing off.
      if (this.acceptInput && controls.takeKick()) this.getUpAt = this.time;
      if (s.bailTime <= PHYS.bailSeconds - PHYS.bailGetUp && this.time - this.getUpAt <= PHYS.bailGetUpEarly) {
        s.bailTime = 0;
        this.getUpAt = -10;
        controls.kick();
      }
      // The count to getting up runs once you're down (a long fall still leaves you there a while).
      s.bailTime -= dt;
      // Sliding on your body: friction slows you at a steady rate (fast, you slide a way; slow, you
      // stop where you fell), and a slope pulls you down it, never up.
      const g = floorSlope(s.x, s.y, s.z);
      const gx = clamp(g.x, -1.5, 1.5);
      const gy = clamp(g.y, -1.5, 1.5);
      const k = 1 / (1 + gx * gx + gy * gy);
      s.vx -= PHYS.gravity * gx * k * dt;
      s.vy -= PHYS.gravity * gy * k * dt;
      const sp = Math.hypot(s.vx, s.vy);
      const slow = Math.min(sp, BAIL_FRICTION * dt);
      if (sp > 1e-6) {
        s.vx -= (s.vx / sp) * slow;
        s.vy -= (s.vy / sp) * slow;
      }
    }
    const fx = s.x;
    const fy = s.y;
    this.moveXY(dt);
    // A body sliding doesn't climb onto a ledge: it stops against it.
    if (this.floor() > s.z + BAIL_STEP) {
      s.x = fx;
      s.y = fy;
      s.vx *= -0.15;
      s.vy *= -0.15;
    }
    const ground = this.floor();
    if (s.z > ground) {
      s.vz -= PHYS.airGravity * dt;
      s.z = Math.max(ground, s.z + s.vz * dt);
    } else {
      s.z = ground;
      s.vz = 0;
    }
    if (s.bailTime <= 0 && s.z <= ground + 0.01) {
      s.mode = "ride";
      s.vx = 0;
      s.vy = 0;
      s.groundVz = 0;
      s.crouch = 0;
    }
  }

  // --- Shells (full pipe, cradle) ------------------------------------------------

  /** Where a point sits against a shell: its outward unit normal there, distance from the axis/centre, and whether it's within the shell's extent. */
  private shellAt(id: number, x: number, y: number, z: number): { nx: number; ny: number; nz: number; dist: number; within: boolean; cx: number; cy: number; cz: number } {
    const sh = SHELLS[id]!;
    if (sh.kind === "pipe") {
      const L = Math.hypot(sh.bx - sh.ax, sh.by - sh.ay) || 1;
      const ux = (sh.bx - sh.ax) / L;
      const uy = (sh.by - sh.ay) / L;
      const t = (x - sh.ax) * ux + (y - sh.ay) * uy;
      const cx = sh.ax + ux * t;
      const cy = sh.ay + uy * t;
      const qx = x - cx;
      const qy = y - cy;
      const qz = z - sh.cz;
      const dist = Math.hypot(qx, qy, qz) || 1e-6;
      const inset = pipeInset(sh, z);
      return { nx: qx / dist, ny: qy / dist, nz: qz / dist, dist, within: t >= inset && t <= L - inset, cx, cy, cz: sh.cz };
    }
    const qx = x - sh.cx;
    const qy = y - sh.cy;
    const qz = z - sh.cz;
    const dist = Math.hypot(qx, qy, qz) || 1e-6;
    const flat = Math.hypot(qx, qy) || 1e-6;
    const facing = (qx * sh.dx + qy * sh.dy) / flat;
    const elevation = Math.atan2(qz, flat);
    // The hood above the rim, and the ball's wall below it (the bowl's floor takes over further down).
    // A tilted mouth: above the deck the hood is the ball behind its plane (the sides come down to the deck).
    const rim = Math.sqrt(Math.max(0, sh.r * sh.r - sh.cz * sh.cz));
    const pl = sh.tilt !== undefined ? hoodPlane(sh, rim) : null;
    const hood = pl ? (z <= 0 ? facing >= Math.cos(sh.spread) : qx * pl.nx + qy * pl.ny + qz * pl.nz < pl.k) : facing >= Math.cos(sh.spread) && elevation <= sh.top;
    const within = z >= SHELL_FLOOR && hood;
    return { nx: qx / dist, ny: qy / dist, nz: qz / dist, dist, within, cx: sh.cx, cy: sh.cy, cz: sh.cz };
  }

  /** The ground under you: the heightfield, or a shell's top when you're up on its outside. */
  private floor(): number {
    const s = this.s;
    const h = heightAt(s.x, s.y);
    return s.shell ? h : Math.max(h, roofAt(s.x, s.y, s.z));
  }

  /** Up on the entrepiso or its stairs: whatever the ground does underneath isn't yours. */
  private onDeck(): boolean {
    return deckAt(this.s.x, this.s.y, this.s.z) !== null;
  }

  /** Jumping under a deck: your head stops against it. */
  private bumpHead(): void {
    const s = this.s;
    const top = ceilingAt(s.x, s.y, s.z);
    if (s.z <= top || s.vz <= 0) return;
    s.z = Math.max(this.floor(), top);
    s.vz = 0;
    this.popGrow = null;
  }

  /** Rolling (or flying) into a shell: from here on it carries you, upside down if you're fast enough. */
  private enterShell(_prevX: number, _prevY: number): boolean {
    const s = this.s;
    // On (or over) a shell's outside: that's its roof, not a way in.
    if (roofAt(s.x, s.y, s.z) > -Infinity) return false;
    for (let id = 0; id < SHELLS.length; id++) {
      const sh = SHELLS[id]!;
      const at = this.shellAt(id, s.x, s.y, s.z);
      if (!at.within) continue;
      if (sh.kind === "pipe") {
        // Anywhere inside the pipe: riding its floor, or flying into its wall.
        const lateral = Math.hypot(at.nx, at.ny) * at.dist;
        if (s.mode === "ride" && (lateral > sh.r - 0.6 || at.dist > sh.r + 1.5)) continue;
        if (s.mode === "air" && (at.dist < sh.r - 0.5 || at.dist > sh.r + 8)) continue;
        const vz = s.mode === "ride" ? s.groundVz : s.vz;
        this.startShell(id, s.mode === "air", vz);
        return true;
      }
      // Cradle: riding up its wall toward the hood, or flying into it.
      if (s.mode === "ride") {
        const flat = Math.hypot(s.x - sh.cx, s.y - sh.cy) || 1;
        const outward = (s.vx * (s.x - sh.cx) + s.vy * (s.y - sh.cy)) / flat;
        // On the ball's own wall (not the bowl's floor past it), heading out.
        if (Math.abs(at.dist - sh.r) > 2.5 || outward < 15) continue;
        // Climbing the ball's wall: the climb the heightfield gave becomes the vertical speed.
        this.startShell(id, false, Math.max(0, s.groundVz) * 0.92);
        return true;
      }
      // Flying into the hood from inside (not landing on the fill over its outside).
      if (s.mode === "air" && at.dist >= sh.r - 0.5 && at.dist <= sh.r + 2 && at.nz > 0) {
        this.startShell(id, true, s.vz);
        return true;
      }
    }
    return false;
  }

  private startShell(id: number, flying: boolean, vz: number): void {
    const s = this.s;
    s.shell = { id, contact: !flying };
    this.slideTurned = 0;
    s.vz = vz;
    s.groundVz = 0;
    s.vertLock = null;
    s.vert = false;
    // (rolling into it in a manual, the manual goes on up the wall; flying in, it's over)
    if (s.manual && flying) {
      s.manual = null;
      this.events.push({ type: "manualEnd" });
    }
    s.powerslide = false;
    s.braking = false;
    if (!flying) s.mode = "ride";
    this.constrainShell(true);
  }

  /** Keeps you on (inside) the shell; returns the speed you hit it with if you were flying. */
  private constrainShell(snap: boolean): number {
    const s = this.s;
    const sh = SHELLS[s.shell!.id]!;
    const at = this.shellAt(s.shell!.id, s.x, s.y, s.z);
    if (at.dist < sh.r - (snap ? 6 : s.shell?.contact ? 0.6 : 0)) return -1;
    s.x = at.cx + at.nx * sh.r + (sh.kind === "pipe" ? 0 : 0);
    s.y = at.cy + at.ny * sh.r;
    s.z = at.cz + at.nz * sh.r;
    const vn = s.vx * at.nx + s.vy * at.ny + s.vz * at.nz;
    if (vn > 0) {
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      s.vx -= at.nx * vn;
      s.vy -= at.ny * vn;
      s.vz -= at.nz * vn;
      // Rolling round the curve (not hitting it): turn the velocity along the wall without losing speed,
      // or the step-by-step projection would bleed energy on every frame.
      if (s.shell?.contact && vn < speed * 0.2) {
        const left = Math.hypot(s.vx, s.vy, s.vz) || 1;
        s.vx *= speed / left;
        s.vy *= speed / left;
        s.vz *= speed / left;
      }
    }
    return Math.max(0, vn);
  }

  private shellStep(dt: number, acceptInput: boolean, trickId: TrickId | null): void {
    const s = this.s;
    const shell = s.shell!;
    let at = this.shellAt(shell.id, s.x, s.y, s.z);
    // Inward normal: the board's up while you're on the wall.
    const ux = -at.nx;
    const uy = -at.ny;
    const uz = -at.nz;
    const speed = Math.hypot(s.vx, s.vy, s.vz);
    s.pushing = false;
    if (shell.contact) {
      // A manual goes on round the wall (balanced as on the floor).
      if (!this.manualStep(dt, acceptInput)) return;
      const steer = acceptInput ? controls.steer() : 0;
      // Powerslide turn (back and to one side, at speed): the board goes sideways and the line
      // swings round the wall's normal, hard, scrubbing speed; as far as on the flat, no more.
      const slideTurn = acceptInput ? controls.slideTurn() : 0;
      const sliding = slideTurn !== 0 && speed > POWERSLIDE_TURN_MIN_SPEED && this.slideTurned < POWERSLIDE_TURN_MAX;
      if (slideTurn === 0) this.slideTurned = 0;
      s.powerslide = sliding;
      if (slideTurn !== 0) s.slideSide = slideTurn;
      if (sliding) {
        const a = slideTurn * Math.min(POWERSLIDE_TURN_RATE * dt, POWERSLIDE_TURN_MAX - this.slideTurned);
        this.slideTurned += Math.abs(a);
        this.turnAbout(ux, uy, uz, a);
        const slow = Math.max(0, 1 - (PHYS.powerslideDecel * POWERSLIDE_TURN_DECEL * dt) / speed);
        s.vx *= slow;
        s.vy *= slow;
        s.vz *= slow;
      } else if (steer !== 0 && speed <= 1) {
        // Standing still on the wall: turn the board where it points (as on the flat), so a kick has somewhere to go.
        s.heading = wrapAngle(s.heading + steer * PHYS.turnRateFast * 0.8 * dt);
      } else if (steer !== 0 && speed > 1) {
        // Carve: turn the velocity about the wall's normal.
        const a = steer * PHYS.turnRateFast * 0.8 * dt;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const cx = uy * s.vz - uz * s.vy;
        const cy = uz * s.vx - ux * s.vz;
        const cz = ux * s.vy - uy * s.vx;
        s.vx = s.vx * cos + cx * sin;
        s.vy = s.vy * cos + cy * sin;
        s.vz = s.vz * cos + cz * sin;
      }
      if (acceptInput && !s.manual && controls.takeKick()) {
        const quick = this.time - s.lastKickAt < PHYS.kickCadence;
        s.lastKickAt = this.time;
        const gain = Math.min((quick ? PHYS.kickGainFast : PHYS.kickGain) * this.kickScale, Math.max(0, PHYS.pushTopSpeed * this.pushScale - speed));
        if (speed > 1) {
          const k = gain / speed;
          s.vx += s.vx * k;
          s.vy += s.vy * k;
          s.vz += s.vz * k;
        } else {
          // From a standstill (stopped at the bottom of the tube): along where the board points, flat on the wall.
          let fx = Math.cos(s.heading);
          let fy = Math.sin(s.heading);
          let fz = 0;
          const dn = fx * ux + fy * uy + fz * uz;
          fx -= ux * dn;
          fy -= uy * dn;
          fz -= uz * dn;
          const fl = Math.hypot(fx, fy, fz) || 1;
          s.vx += (fx / fl) * gain;
          s.vy += (fy / fl) * gain;
          s.vz += (fz / fl) * gain;
        }
        this.events.push({ type: "kick" });
      }
      // Brake (left stick back), as on the floor: the foot brake, or a powerslide at speed.
      s.braking = acceptInput && !s.manual && !sliding && controls.braking() && speed > 2;
      if (s.braking) s.powerslide = speed > PHYS.powerslideMinSpeed;
      // Smooth concrete: barely any friction, like a bowl's transition.
      const drop = PHYS.rollFriction * 0.25 * dt + (s.braking ? (s.powerslide ? PHYS.powerslideDecel : PHYS.footBrakeDecel) * dt : 0);
      // (the speed now: a kick from a standstill just gave it some)
      const moving = Math.hypot(s.vx, s.vy, s.vz);
      const keep = moving > drop ? (moving - drop) / moving : 0;
      s.vx *= keep;
      s.vy *= keep;
      s.vz *= keep;
      if (trickId) {
        if (s.manual) {
          s.manual = null;
          this.events.push({ type: "manualEnd" });
        }
        // Pop off the wall, straight out from it.
        const base = s.stance === "nollie" ? inNollieStance(TRICKS[trickId]) : TRICKS[trickId];
        const def = this.stanced(base);
        const pop = (def.nose ? PHYS.nollieSpeed : PHYS.ollieSpeed) * 0.75;
        s.vx += ux * pop;
        s.vy += uy * pop;
        s.vz += uz * pop;
        shell.contact = false;
        s.mode = "air";
        s.airTime = 0;
        s.airSpin = 0;
        this.slowJump = false;
        s.trick = { def, t: 0 };
        this.events.push({ type: "pop", nose: def.nose });
        this.jump = [];
        this.trickEvent(def);
        this.backToOllie();
      }
    } else {
      s.powerslide = false;
      s.airTime += dt;
      const steer = acceptInput ? controls.steer() : 0;
      if (steer !== 0) {
        const turn = steer * PHYS.spinRate * dt;
        s.heading = wrapAngle(s.heading + turn);
        s.airSpin += turn;
      }
      const flipDone = !s.trick || s.trick.t >= s.trick.def.duration;
      if (trickId && !POP_ONLY.has(trickId) && !this.doubleUp(trickId) && flipDone) {
        const def = this.stanced(TRICKS[trickId]);
        s.trick = { def, t: 0 };
        this.airTrick(def);
      }
      if (acceptInput) controls.takeKick();
    }
    s.vz -= PHYS.shellGravity * dt;
    const top = PHYS.shellTopSpeed * this.topScale;
    const now = Math.hypot(s.vx, s.vy, s.vz);
    if (now > top) {
      s.vx *= top / now;
      s.vy *= top / now;
      s.vz *= top / now;
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;

    // The wall holds you in; with too little speed over the top you peel off and fall.
    const hit = this.constrainShell(false);
    if (hit >= 0 && !shell.contact) {
      // Landing back on the wall.
      if (s.trick && s.trick.t < s.trick.def.duration * 0.82) {
        this.bail(`¡No terminaste el ${s.trick.def.name}!`);
        return;
      }
      if (hit > PHYS.bailFall) {
        this.bail("¡Caída muy alta!");
        return;
      }
      shell.contact = true;
      s.mode = "ride";
      s.trick = null;
      const spin = Math.abs((s.airSpin * 180) / Math.PI) >= 150 ? { name: `${this.spinBS(s.airSpin > 0) ? "BS" : "FS"} 180`, points: 200 } : null;
      this.events.push({ type: "land", hard: hit > 170, spin: this.landSpin(spin) });
    } else if (hit < 0 && shell.contact) {
      shell.contact = false;
      s.mode = "air";
      s.airTime = 0;
      s.airSpin = 0;
    }
    at = this.shellAt(shell.id, s.x, s.y, s.z);

    // Board frame for the renderer, and a heading the camera can follow.
    const v = Math.hypot(s.vx, s.vy, s.vz);
    if (shell.contact) {
      let fx = s.vx;
      let fy = s.vy;
      let fz = s.vz;
      if (v < 2) {
        fx = Math.cos(s.heading);
        fy = Math.sin(s.heading);
        fz = 0;
      }
      // Forward along the wall (remove any normal part), then unit.
      const dn = fx * -at.nx + fy * -at.ny + fz * -at.nz;
      fx += at.nx * dn;
      fy += at.ny * dn;
      fz += at.nz * dn;
      const fl = Math.hypot(fx, fy, fz) || 1;
      s.frame = { fx: fx / fl, fy: fy / fl, fz: fz / fl, ux: -at.nx, uy: -at.ny, uz: -at.nz };
    } else {
      s.frame = null;
    }

    // Leaving it: out of a pipe's ends, below the cradle's rim, or off the hood's edge.
    if (!at.within) {
      const ground = heightAt(s.x, s.y);
      s.shell = null;
      s.frame = null;
      if (shell.contact && s.z - ground < 3) {
        s.z = ground;
        s.groundVz = s.vz;
        s.vz = 0;
        s.mode = "ride";
        if (Math.hypot(s.vx, s.vy) > 5) s.heading = Math.atan2(s.vy, s.vx);
        return;
      }
      // Flying out of it. Off a cradle's edge the climb is scaled like any other lip's (a pipe keeps it all: that's the loop).
      if (SHELLS[shell.id]?.kind === "sphere" && s.vz > 0) s.vz *= CRADLE_EXIT;
      s.mode = "air";
      s.vert = false;
      s.vertLock = null;
    }
  }

  /**
   * Rubbing along a fence or a wall on the ground: the board turns to run along it, the way you're
   * going (forwards or fakie, whichever it's nearer), so the wheels' grip doesn't steer you back into
   * it and stop you dead. A head-on hit (hardly any speed along it) is left alone.
   */
  private alongWall(): void {
    const s = this.s;
    if (s.mode !== "ride") return;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 12) return;
    let target = Math.atan2(s.vy, s.vx);
    const diff = Math.atan2(Math.sin(target - s.heading), Math.cos(target - s.heading));
    if (Math.abs(diff) > Math.PI / 2) target += Math.PI;
    s.heading = Math.atan2(Math.sin(target), Math.cos(target));
  }

  // --- Collision ------------------------------------------------------------

  /** Moves on the floor plane; blocked axes bounce softly. Returns the impact speed. */
  /** A trick of the jump in progress. */
  private trickEvent(def: TrickDef): void {
    this.jump.push(def);
    this.events.push({ type: "trick", trick: def, slow: this.slowJump });
  }

  /** A flick already in the air: on its own, late after an ollie, or one with the flick before it (tricks.ts airCombo). */
  private airTrick(def: TrickDef): void {
    const prev = this.jump.at(-1);
    const combo = prev ? airCombo(prev, def) : null;
    // (the same flick again once the first is done is just that trick again: a double is one quick motion, doubleUp)
    this.trickEvent(combo && !combo.replaces ? combo.def : def);
  }

  /**
   * The same flick again quickly, while the first one is still turning: one trick of the two (Double
   * Kickflip, 360 Shove-it…) that goes on turning as one: twice the flip or shove, a little longer.
   */
  private doubleUp(trickId: TrickId): boolean {
    const s = this.s;
    const prev = this.jump.at(-1);
    if (!s.trick || !prev || s.trick.def !== prev || s.trick.t > DOUBLE_WINDOW_S) return false;
    const combo = airCombo(prev, this.stanced(TRICKS[trickId]));
    if (!combo?.replaces) return false;
    const def: TrickDef = { ...combo.def, roll: prev.roll * 2, yaw: prev.yaw * 2, duration: prev.duration * DOUBLE_LONGER };
    s.trick = { def, t: s.trick.t };
    this.jump[this.jump.length - 1] = def;
    this.events.push({ type: "trick", trick: def, replaces: true, slow: this.slowJump });
    return true;
  }

  /** Landing: a spin with the jump's one trick is one trick (tricks.ts spinCombo). The jump is over. */
  private landSpin(spin: { name: string; points: number } | null): { name: string; points: number; replaces?: boolean } | null {
    const only = this.jump.length === 1 ? this.jump[0] : undefined;
    this.jump = [];
    const combined = spin && only ? spinCombo(only, spin) : null;
    return combined ? { ...combined, replaces: true } : spin;
  }

  /** Turns the velocity by `a` about the unit axis (ux, uy, uz) (a wall's normal: the velocity runs along the wall). */
  private turnAbout(ux: number, uy: number, uz: number, a: number): void {
    const s = this.s;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const cx = uy * s.vz - uz * s.vy;
    const cy = uz * s.vx - ux * s.vz;
    const cz = ux * s.vy - uy * s.vx;
    s.vx = s.vx * cos + cx * sin;
    s.vy = s.vy * cos + cy * sin;
    s.vz = s.vz * cos + cz * sin;
  }

  private moveXY(dt: number): number {
    const s = this.s;
    const nx = s.x + s.vx * dt;
    const ny = s.y + s.vy * dt;
    if (!isBlocked(s.x, s.y, nx, ny, s.z)) {
      s.x = nx;
      s.y = ny;
      return 0;
    }
    // Against a wall or a fence (whatever way it runs): slide along it, losing only the speed into it.
    const w = wallSlide(s.x, s.y, s.z, 4);
    if (w) {
      const into = s.vx * w.nx + s.vy * w.ny;
      if (into < 0) {
        const tx = s.vx - w.nx * into;
        const ty = s.vy - w.ny * into;
        const sx = s.x + tx * dt + w.nx * 0.05;
        const sy = s.y + ty * dt + w.ny * 0.05;
        if (!isBlocked(s.x, s.y, sx, sy, s.z)) {
          s.x = sx;
          s.y = sy;
          s.vx = tx - w.nx * into * 0.25;
          s.vy = ty - w.ny * into * 0.25;
          this.alongWall();
          return -into;
        }
      }
    }
    if (!isBlocked(s.x, s.y, nx, s.y, s.z)) {
      s.x = nx;
      const impact = Math.abs(s.vy);
      s.vy *= -0.25;
      this.alongWall();
      return impact;
    }
    if (!isBlocked(s.x, s.y, s.x, ny, s.z)) {
      s.y = ny;
      const impact = Math.abs(s.vx);
      s.vx *= -0.25;
      this.alongWall();
      return impact;
    }
    const impact = Math.hypot(s.vx, s.vy);
    s.vx *= -0.25;
    s.vy *= -0.25;
    return impact;
  }
}
