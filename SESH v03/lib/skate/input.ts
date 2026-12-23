import { clamp, wrapAngle, type Vec2 } from "./math";
import type { SkaterMode } from "./physics";
import { FlickRecognizer, tokenFor, type Token, type TrickId } from "./tricks";

/** On foot, Space jumps (on the board the keyboard does no tricks: they're the mouse's or the stick's gestures). */
const JUMP_KEY = "Space";

const MOVE_KEYS: Readonly<Record<string, Vec2>> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
const UP_KEYS = new Set(["KeyW", "ArrowUp"]);
const DOWN_KEYS = new Set(["KeyS", "ArrowDown"]);
/** Held: lock into a grind/slide (the keyboard's "press the right stick"). */
const GRIND_KEYS = new Set(["PadGrind"]);
/** Held in the air: grab (Indy). */
const GRAB_KEYS = new Set(["PadGrab"]);
/** Manual / nose manual held: Z / X, or a gamepad's buttons (lib/skate/gamepad.ts sends these codes). */
const MANUAL_KEYS = new Set(["PadManual"]);
const NOSE_MANUAL_KEYS = new Set(["PadNoseManual"]);
/** A gamepad's push button: one kick per press. */
const PAD_KICK = "PadKick";
/** A tap on the ground still catches a rail or coping you reach this soon after. */
const TAP_CATCH_S = 0.45;
/** At a coping, a stall or a grind needs the right stick held this long: a quick touch is the start of a flick (an ollie out). */
const LIP_HOLD_S = 0.16;
/** On foot: a tap keeps you running this long (tap again and again to keep running). */
const RUN_TAP_S = 0.5;
/** On foot, held: run (Shift, or the pad's push button, RT). */
const RUN_KEYS = new Set(["ShiftLeft", "ShiftRight", PAD_KICK]);
/** Off the board to walk, or back on it. */
const FOOT_KEY = "KeyB";

/** Phone tilt (degrees) that counts as a full balance correction. */
const GYRO_FULL_TILT = 22;

// --- Left stick: steer / brake / exit ------------------------------------------------
const STEER_DEAD = 0.18;
/** Held forward past this at a transition's lip: ride out over it instead of airing back in. */
const EXIT_START = 0.5;
/** Back past this brakes: foot brake when slow, powerslide when fast. */
const BRAKE_START = 0.55;
/** Back and to a side at least this much (a diagonal): a powerslide turn. */
const SLIDE_BACK = 0.35;
const SLIDE_SIDE = 0.4;

// --- Right stick: manual zone, grabs -------------------------------------------------
/** A little up or down picks the board's end for grinds and stalls (tail / nose). */
const END_MIN = 0.16;
/** Swinging the right stick this far round (radians) as you lock on turns the board that way (FS / BS). */
const SWEEP_MIN = 0.6;
/** Only counted out from the middle (a wobble near the centre isn't a swing). */
const SWEEP_RADIUS = 0.4;
/** The drawn path's direction is taken every this much travel (stick radii). */
const PATH_STEP = 0.12;
/** The flick's reach for the smallest pop (where a direction starts to count, tricks.ts TOKEN_RADIUS)... */
const POP_REACH_MIN = 0.55;
/** ...and this short of the rim already gives the full one. */
const POP_REACH_SLACK = 0.07;
/** Left stick up (forward) this far while flicking the right one: a no comply (to a side) or a boneless (up). */
const NO_COMPLY_PUSH = 0.5;
/** Without a swing, the stick this far to one side turns it. */
const TURN_SIDE = 0.35;
/** Pushed all the way down (manual) or up (nose manual), mostly straight: a manual. */
const MANUAL_FULL = 0.85;
const MANUAL_SIDEWAYS = 0.45;
/** Held there this long on the ground before it locks in, so a quick pull-down-and-flick ollie doesn't trigger one. */
const MANUAL_DELAY_S = 0.15;
/** Holding one direction this long in the air is a grab (and its release is not a flick). */
const GRAB_HOLD_S = 0.18;

/** Which end of the board down loads (tail), up the other (nose). Flip to swap them. */
const MANUAL_ON_DOWN = true;

export type GyroState = "unsupported" | "off" | "on" | "denied";
export type Stance = "ollie" | "nollie";
/** Which end the right stick is loading while you lock into a grind. */
export type BoardEnd = "tail" | "nose" | "center";
export interface ManualIntent {
  nose: boolean;
  /** -1 (easing off) .. 1 (leaning hard into it). */
  lean: number;
}

/**
 * Everything the player can do, merged from the two touch sticks, the O/N
 * button, the keyboard, mouse flicks and the phone's gyroscope. The
 * simulation calls `tick` once per step (all gesture timing runs on
 * simulation time) and polls the intents; the UI writes raw input.
 */
class Controls {
  private clock = 0;
  private runTapAt = -Infinity;

  // Left stick
  private stick: Vec2 = { x: 0, y: 0 };
  private footToggles = 0;
  private kicks = 0;

  // Right stick
  private rightDown = false;
  private rightPressAt = 0;
  private rightPos: Vec2 = { x: 0, y: 0 };
  private rightToken: Token | null = null;
  private rightTokenSince = 0;
  private manualZoneSince: number | null = null;
  /** This right-stick press is holding a manual: letting go ends it, it isn't a flick. */
  private manualThisPress = false;
  private trickQueue: TrickId[] = [];
  private flick = new FlickRecognizer();
  /**
   * A tap on the gesture zone (lib: GestureZone): on the ground it pushes; in
   * the air it holds a grind or stall for you until you land (so a tap as you
   * come onto a rail or a coping catches it, and it lasts without holding on).
   * A tap while grinding lets go.
   */
  private latched = false;
  private tapAt = -1;
  /** The tap holding a grind was made in the air (one made on the ground doesn't lock you onto a coping). */
  private tapInAir = false;
  private mode: SkaterMode = "ride";

  // Keyboard
  private keys = new Set<string>();
  private grindKeyAt = -1;

  // Gyro
  private gamma: number | null = null;
  private gammaBase = 0;
  private gyroState: GyroState = "off";
  private listeners = new Set<() => void>();
  private orientationHandler = (event: DeviceOrientationEvent) => {
    if (event.gamma === null) return;
    this.gamma = event.gamma;
  };

  /** Advances gesture timing; called by the simulation at the start of each step. */
  tick(dt: number): void {
    this.clock += dt;
    const swung = this.flick.tick(dt);
    if (swung) this.stickTrick(swung, Math.hypot(this.rightPos.x, this.rightPos.y));
    const inZone = this.rightDown && this.inManualZone();
    if (!inZone) this.manualZoneSince = null;
    else if (this.manualZoneSince === null) this.manualZoneSince = this.clock;
  }

  // --- Left stick (touch) ----------------------------------------------------

  setStick(x: number, y: number): void {
    this.stick = { x, y };
  }

  /** The left stick pushed up (forward) past half way: with a shove-it flick a no comply, with an ollie a boneless. */
  leftPushedUp(): boolean {
    return -this.move().y >= NO_COMPLY_PUSH;
  }

  /** Stick plus keys, length <= 1. Up (negative y) is forward. */
  private move(): Vec2 {
    let x = this.stick.x;
    let y = this.stick.y;
    this.keys.forEach((code) => {
      const dir = MOVE_KEYS[code];
      if (!dir) return;
      x += dir.x;
      y += dir.y;
    });
    const length = Math.hypot(x, y);
    return length > 1 ? { x: x / length, y: y / length } : { x, y };
  }

  /** The left stick (or WASD / arrows) as it is, length at most 1; up (negative y) is forward. */
  moveVector(): Vec2 {
    return this.move();
  }

  /** -1 (left) .. 1 (right): turn on the ground, spin in the air. */
  steer(): number {
    const raw = this.move().x;
    if (Math.abs(raw) <= STEER_DEAD) return 0;
    return clamp((Math.sign(raw) * (Math.abs(raw) - STEER_DEAD)) / (1 - STEER_DEAD), -1, 1);
  }

  /**
   * A tap on the gesture zone: a push on the ground (and, for a moment, ready to
   * catch a rail or a coping you're rolling onto); in the air, a grind or stall
   * held for you until you land; grinding, it lets go.
   */
  tap(): void {
    if (this.mode === "grind") {
      this.latched = false;
      return;
    }
    this.runTapAt = this.clock;
    // (fallen: it gets you up)
    if (this.mode === "ride" || this.mode === "bail") this.kick();
    this.latched = true;
    this.tapAt = this.clock;
    this.tapInAir = this.mode === "air";
  }

  /** The simulation says what the skater is doing after each step (for the tap's grind). */
  setMode(mode: SkaterMode): void {
    const was = this.mode;
    this.mode = mode;
    if (!this.latched) return;
    // Off a rail or a coping, or down: it's over. On the ground, a tap's catch lasts a moment.
    if ((was === "grind" && mode !== "grind") || mode === "bail") this.latched = false;
    else if (mode === "ride" && (was === "air" || this.clock - this.tapAt > TAP_CATCH_S)) this.latched = false;
  }

  /** The kick button above the left stick (or W): one push per press. */
  kick(): void {
    this.kicks = Math.min(3, this.kicks + 1);
  }

  /** On foot: running (Shift or RT held, or tapping again and again on a phone). */
  running(): boolean {
    if (this.clock - this.runTapAt < RUN_TAP_S) return true;
    for (const k of RUN_KEYS) if (this.keys.has(k)) return true;
    return false;
  }

  takeKick(): boolean {
    if (this.kicks <= 0) return false;
    this.kicks -= 1;
    return true;
  }

  /** Left stick held forward (or W held): leave a quarter pipe / bowl over the lip instead of airing back in. */
  exitIntent(): boolean {
    if (this.keyManual()) return false;
    return -this.move().y >= EXIT_START;
  }

  /** Left stick back and to one side (down-left / down-right): -1 or 1, else 0. A powerslide turn that way at speed. */
  slideTurn(): number {
    if (this.keyManual()) return 0;
    const m = this.move();
    if (m.y < SLIDE_BACK || Math.abs(m.x) < SLIDE_SIDE) return 0;
    return Math.sign(m.x);
  }

    /** Left stick held back (or S). */
  braking(): boolean {
    if (this.keyManual()) return false;
    return this.move().y >= BRAKE_START;
  }

  takeFootToggle(): boolean {
    if (this.footToggles <= 0) return false;
    this.footToggles -= 1;
    return true;
  }

  /** The menu's button (or B): off the board to walk, or back on it. */
  toggleFoot(): void {
    this.footToggles += 1;
  }

  // --- Manual (right stick pushed all the way down / up and held, or Z / X) ---

  private inManualZone(): boolean {
    const { x, y } = this.rightPos;
    return Math.abs(x) <= MANUAL_SIDEWAYS && Math.abs(y) >= MANUAL_FULL;
  }

  /** Which way the right stick started the manual you're in ("D" or "U"): letting go there just ends it. */
  private manualDir: "D" | "U" | null = null;

  manual(): ManualIntent | null {
    const key = this.keyManual();
    if (key) return { nose: key === "nose", lean: this.keyLean() };
    if (this.manualZoneSince === null || this.clock - this.manualZoneSince < MANUAL_DELAY_S) return null;
    // Still pushed all the way: neutral. Ease the stick back from the edge to balance (see manualHold).
    const down = this.rightPos.y > 0;
    return { nose: MANUAL_ON_DOWN ? !down : down, lean: 0 };
  }

  /** Landing with the stick pushed all the way down (manual) or up (nose manual), or a manual key held: catch one. */
  manualOnLanding(): "tail" | "nose" | null {
    const key = this.keyManual();
    if (key) return key;
    if (!this.rightDown || !this.inManualZone()) return null;
    const down = this.rightPos.y > 0;
    return (MANUAL_ON_DOWN ? down : !down) ? "tail" : "nose";
  }

  /**
   * Holding a manual started on landing: still held (right stick down, or the
   * manual keys), and how you're leaning (-1 tail .. 1 nose side): the stick's
   * up/down, or the up/down keys.
   */
  manualHold(): { held: boolean; lean: number; nose: boolean } {
    const key = this.keyManual();
    if (key) return { held: true, lean: this.keyLean(), nose: key === "nose" };
    // (a tap's grind catch doesn't hold a manual)
    const held = this.rightDown || [...GRIND_KEYS].some((k) => this.keys.has(k));
    if (held && this.rightDown) this.manualThisPress = true;
    const lean = held ? clamp(-this.rightPos.y * 1.6, -1, 1) : 0;
    return { held, lean, nose: this.boardEnd() === "nose" };
  }

  /** A manual just started: the flick gesture starts over from here (so a flip out of it reads cleanly). */
  manualStarted(): void {
    if (this.rightDown) {
      this.flick.begin();
      this.manualThisPress = true;
      this.manualDir = this.rightPos.y < 0 ? "U" : "D";
    }
  }

  private keyManual(): "tail" | "nose" | null {
    if ([...MANUAL_KEYS].some((k) => this.keys.has(k))) return "tail";
    if ([...NOSE_MANUAL_KEYS].some((k) => this.keys.has(k))) return "nose";
    return null;
  }

  /** Leaning in a manual held by a key: up / down keys, or the left stick's up / down (a gamepad). */
  private keyLean(): number {
    let lean = -this.stick.y;
    if ([...UP_KEYS].some((k) => this.keys.has(k))) lean += 1;
    if ([...DOWN_KEYS].some((k) => this.keys.has(k))) lean -= 1;
    return clamp(lean, -1, 1);
  }

  /**
   * Stall picked by the right stick as you lock onto the coping (lockEnd and
   * lockTurn give the way you swung it; physics names it FS / BS from that):
   * pulled back (tail loaded) a Tail Stall, pushed up (nose) a Nose Stall, or
   * an Invert if it swings round too; to one side an Axle Stall; pressed and
   * held still a Rock and Roll (a Disaster coming down from the air).
   */
  stallName(): string {
    if (!this.rightDown) return "Axle Stall";
    const end = this.lockEnd();
    if (end === "tail") return "Tail Stall";
    if (end === "nose") return Math.abs(this.turned()) >= SWEEP_MIN ? "Invert" : "Nose Stall";
    return this.rightFirst === null ? "Rock and Roll" : "Axle Stall";
  }

  /**
   * The end the gesture loaded first as you lock on (pulled back = tail,
   * pushed up = nose, to the side or held still = neither): you load an end,
   * then turn the board. Keys and taps: the end held now.
   */
  lockEnd(): BoardEnd {
    if (!this.rightDown || this.rightFirst === null) return this.boardEnd();
    const t = this.rightFirst;
    const down = t === "D" || t === "DL" || t === "DR";
    const up = t === "U" || t === "UL" || t === "UR";
    if (down) return MANUAL_ON_DOWN ? "tail" : "nose";
    if (up) return MANUAL_ON_DOWN ? "nose" : "tail";
    return "center";
  }

  /**
   * Which way the gesture turns the board as you lock on, rider-relative:
   * true = backside (the nose swings to the toes), false = frontside (to the
   * heels), null = it doesn't turn it. A swing round the stick says it
   * (clockwise = backside); else where the loaded end is pushed: the nose (or
   * the board, nothing loaded) to the right is backside, the tail to the right
   * frontside (the nose goes the other way).
   */
  lockTurn(): boolean | null {
    if (!this.rightDown) return null;
    const turned = this.turned();
    if (Math.abs(turned) >= SWEEP_MIN) return turned > 0;
    const x = this.rightPos.x;
    if (Math.abs(x) < TURN_SIDE) return null;
    return this.lockEnd() === "tail" ? x < 0 : x > 0;
  }

  /** Which end the right stick is loading right now (picks 5-0 / tailslide vs nosegrind / noseslide). */
  boardEnd(): BoardEnd {
    const y = this.rightDown ? this.rightPos.y : 0;
    if (y > END_MIN) return MANUAL_ON_DOWN ? "tail" : "nose";
    if (y < -END_MIN) return MANUAL_ON_DOWN ? "nose" : "tail";
    return "center";
  }

  // --- Right stick / mouse flick ---------------------------------------------

  flickBegin(): void {
    this.flick.begin();
    this.manualThisPress = false;
    this.rightDown = true;
    this.rightPressAt = this.clock;
    this.rightPos = { x: 0, y: 0 };
    this.rightToken = null;
    this.rightTokenSince = this.clock;
    this.rightFirst = null;
    this.rightSweep = 0;
    this.rightAngle = null;
    this.pathAt = null;
    this.pathDir = null;
    this.pathTurn = 0;
    this.reach = 0;
  }

  /** How far out the right stick has gone this press (0..1), and whether the last trick came from it. */
  private reach = 0;
  private reachFromStick = false;

  /**
   * How hard the pop is, 0..1: how far the flick went (just past where a
   * direction counts = a small ollie, all the way out = the full one). The pop
   * keeps growing for a moment as the flick goes on (physics POP_GROW_S).
   */
  /** A trick from the right stick, popped with the stick this far out (the pop grows if it goes on: popPower). */
  private stickTrick(trick: TrickId, reach: number): void {
    this.reach = reach;
    this.reachFromStick = true;
    this.trickQueue.push(trick);
  }

  popPower(): number {
    if (!this.reachFromStick) return 1;
    return clamp((this.reach - POP_REACH_MIN) / (1 - POP_REACH_MIN - POP_REACH_SLACK), 0, 1);
  }

  private pathAt: { x: number; y: number } | null = null;
  private pathDir: number | null = null;
  private pathTurn = 0;

  /** How far this press has turned, clockwise +: round the stick, or the bend of the path drawn, whichever is more. */
  private turned(): number {
    return Math.abs(this.pathTurn) > Math.abs(this.rightSweep) ? this.pathTurn : this.rightSweep;
  }

  /** This press: the first direction it reached, and how far round it has swung (radians, clockwise +). */
  private rightFirst: Token | null = null;
  private rightSweep = 0;
  private rightAngle: number | null = null;

  /** Walking (set by the game): Space jumps then. */
  onFoot = false;

  /** A trick straight into the queue (the scripts' checks; the game takes tricks from gestures only). */
  queueTrick(trick: TrickId): void {
    this.reachFromStick = false;
    this.trickQueue.push(trick);
  }

  /** Goofy: the right stick is read mirrored (kickflip up-right, shove-it right…), like the rider. */
  goofy = false;

  /**
   * The right stick at (x, y) (each -1..1). Touch and mouse also pass where the finger really is
   * (rawX, rawY, in the same units but not held inside the circle): a curve drawn far out still turns.
   */
  flickMove(x: number, y: number, rawX = x, rawY = y): void {
    if (this.goofy) {
      x = -x;
      rawX = -rawX;
    }
    this.rightPos = { x, y };
    // (after a pop, the flick going on further out makes it higher: popPower)
    this.reach = Math.max(this.reach, Math.hypot(x, y));
    // The way the drawn path bends (clockwise +): a hook drawn with the mouse or a finger.
    if (this.pathAt === null) this.pathAt = { x: rawX, y: rawY };
    else if (Math.hypot(rawX - this.pathAt.x, rawY - this.pathAt.y) >= PATH_STEP) {
      const dir = Math.atan2(rawY - this.pathAt.y, rawX - this.pathAt.x);
      if (this.pathDir !== null) {
        let d = dir - this.pathDir;
        if (d > Math.PI) d -= 2 * Math.PI;
        else if (d < -Math.PI) d += 2 * Math.PI;
        // (a sharp reversal is a flick back, not a turn)
        if (Math.abs(d) < 2.4) this.pathTurn += d;
      }
      this.pathDir = dir;
      this.pathAt = { x: rawX, y: rawY };
    }
    // How far round the stick swings (screen y grows down, so clockwise is +), only out near the rim.
    if (Math.hypot(x, y) >= SWEEP_RADIUS) {
      const a = Math.atan2(y, x);
      if (this.rightAngle !== null) {
        let d = a - this.rightAngle;
        if (d > Math.PI) d -= 2 * Math.PI;
        else if (d < -Math.PI) d += 2 * Math.PI;
        this.rightSweep += d;
      }
      this.rightAngle = a;
    }
    const token = tokenFor(x, y);
    if (token && this.rightFirst === null) this.rightFirst = token;
    if (token !== this.rightToken) {
      this.rightToken = token;
      this.rightTokenSince = this.clock;
    }
    const trick = this.flick.move(x, y);
    if (trick) this.stickTrick(trick, Math.hypot(x, y));
  }

  flickEnd(): void {
    const heldGrab = this.rightToken !== null && this.clock - this.rightTokenSince >= GRAB_HOLD_S;
    const releasedToken = this.rightToken;
    const wasManual = this.manualThisPress || (this.manualZoneSince !== null && this.clock - this.manualZoneSince >= MANUAL_DELAY_S);
    const manualDir = this.manualDir;
    this.manualThisPress = false;
    this.manualDir = null;
    // A flick that pops as it's let go: as high as it got out.
    const reach = Math.max(Math.hypot(this.rightPos.x, this.rightPos.y), this.reach);
    this.rightDown = false;
    this.rightToken = null;
    this.rightPos = { x: 0, y: 0 };
    this.manualZoneSince = null;
    const trick = this.flick.end();
    // Out of a manual: letting go with the stick centred, pulled back, or still where the manual
    // started only ends it; flicking it somewhere else as you let go (up-left, say) pops a flip out of it.
    if (wasManual) {
      if (trick && releasedToken !== null && releasedToken !== "D" && releasedToken !== manualDir) this.stickTrick(trick, reach);
      return;
    }
    // Letting go of a held direction (a grab, or holding a grind) is not a flick.
    if (trick && !heldGrab) this.stickTrick(trick, reach);
  }

  /** The oldest queued trick request, if any. */
  takeTrick(): TrickId | null {
    return this.trickQueue.shift() ?? null;
  }

  clearTricks(): void {
    this.trickQueue.length = 0;
  }

  /** Right stick (or Shift) is being held down right now, or a tap is holding a grind for you. */
  grindHeld(): boolean {
    return this.rightDown || this.latched || [...GRIND_KEYS].some((k) => this.keys.has(k));
  }

  /**
   * Locking onto a coping (stall or grind at a quarter's or bowl's lip): only
   * held on purpose, like a grind or a manual. Grind key held, a tap made in
   * the air, or the right stick held still (or in one direction) a moment; a
   * touch that's starting a flick doesn't count, so you can ollie out at the lip.
   */
  lipLockHeld(): boolean {
    if ([...GRIND_KEYS].some((k) => this.keys.has(k))) return true;
    if (this.latched && this.tapInAir) return true;
    if (!this.rightDown || this.clock - this.rightPressAt < LIP_HOLD_S) return false;
    return this.rightToken === null || this.clock - this.rightTokenSince >= LIP_HOLD_S;
  }

  /** Pressed recently enough to catch an obstacle you're touching now (or a tap holding one for you). */
  grindPressedWithin(window: number): boolean {
    if (this.latched) return true;
    if (this.rightDown && this.clock - this.rightPressAt <= window) return true;
    return this.grindKeyAt >= 0 && this.grindHeld() && this.clock - this.grindKeyAt <= window;
  }

  /** Direction held long enough to be a grab, or F. */
  grab(): Token | null {
    if (this.rightDown && this.rightToken && this.clock - this.rightTokenSince >= GRAB_HOLD_S) return this.rightToken;
    if ([...GRAB_KEYS].some((k) => this.keys.has(k))) return "R";
    return null;
  }

  // --- Keyboard --------------------------------------------------------------

  keyDown(code: string): boolean {
    const isNew = !this.keys.has(code);
    if (code === PAD_KICK) {
      if (isNew) this.kick();
      this.keys.add(code);
      return true;
    }
    if (MOVE_KEYS[code] || GRAB_KEYS.has(code) || MANUAL_KEYS.has(code) || NOSE_MANUAL_KEYS.has(code)) {
      // W / up arrow: a kick per press (holding it also means "ride out" at a lip).
      if (isNew && UP_KEYS.has(code) && !this.keyManual()) this.kick();
      this.keys.add(code);
      return true;
    }
    if (GRIND_KEYS.has(code)) {
      if (isNew && !this.grindHeld()) this.grindKeyAt = this.clock;
      this.keys.add(code);
      return true;
    }
    if (code === FOOT_KEY) {
      if (isNew) this.footToggles += 1;
      this.keys.add(code);
      return true;
    }
    if (code === "ShiftLeft" || code === "ShiftRight") {
      // (on foot: run)
      this.keys.add(code);
      return true;
    }
    if (code === JUMP_KEY && this.onFoot) {
      this.reachFromStick = false;
      this.trickQueue.push("ollie");
      return true;
    }
    return false;
  }

  keyUp(code: string): void {
    this.keys.delete(code);
    if (GRIND_KEYS.has(code) && !this.grindHeld()) this.grindKeyAt = -1;
  }

  releaseAll(): void {
    this.keys.clear();
    this.grindKeyAt = -1;
    this.stick = { x: 0, y: 0 };
    this.rightDown = false;
    this.rightToken = null;
    this.rightPos = { x: 0, y: 0 };
    this.manualZoneSince = null;
    this.trickQueue.length = 0;
    this.kicks = 0;
    this.latched = false;
  }

  // --- Balance (gyroscope, falling back to the left stick / A-D) --------------

  /** Called when a grind starts, so whatever angle you hold the phone at is "level". */
  calibrateBalance(): void {
    this.gammaBase = this.gamma ?? 0;
  }

  /** -1 (lean left) .. 1 (lean right). */
  balanceInput(): number {
    let lean = this.steer();
    if (this.gyroState === "on" && this.gamma !== null) lean += (this.gamma - this.gammaBase) / GYRO_FULL_TILT;
    return clamp(lean, -1, 1);
  }

  get gyro(): GyroState {
    return this.gyroState;
  }

  /** Must run inside a tap handler: iOS only grants motion access from a user gesture. */
  async enableGyro(): Promise<GyroState> {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      this.setGyroState("unsupported");
      return this.gyroState;
    }
    const ctor = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<"granted" | "denied"> };
    try {
      if (typeof ctor.requestPermission === "function") {
        const answer = await ctor.requestPermission();
        if (answer !== "granted") {
          this.setGyroState("denied");
          return this.gyroState;
        }
      }
      window.addEventListener("deviceorientation", this.orientationHandler);
      this.setGyroState("on");
    } catch {
      this.setGyroState("denied");
    }
    return this.gyroState;
  }

  disableGyro(): void {
    if (typeof window !== "undefined") window.removeEventListener("deviceorientation", this.orientationHandler);
    this.gamma = null;
    this.setGyroState("off");
  }

  private setGyroState(state: GyroState): void {
    this.gyroState = state;
    this.listeners.forEach((listener) => listener());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getGyroState = (): GyroState => this.gyroState;
}

export const controls = new Controls();
