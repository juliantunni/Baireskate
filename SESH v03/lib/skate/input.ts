import { clamp, wrapAngle, type Vec2 } from "./math";
import type { SkaterMode } from "./physics";
import { FlickRecognizer, tokenFor, type Token, type TrickId } from "./tricks";

/** Keyboard shortcuts that fire a trick directly (the PC equivalent of the right stick). */
const TRICK_KEYS: Readonly<Record<string, TrickId>> = {
  Space: "ollie",
  KeyK: "ollie",
  KeyI: "nollie",
  KeyJ: "kickflip",
  KeyL: "heelflip",
  KeyU: "pop_shuvit",
  KeyO: "tre_flip",
  KeyH: "hardflip",
  KeyN: "fs_shuvit",
};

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
const GRIND_KEYS = new Set(["ShiftLeft", "ShiftRight", "PadGrind"]);
/** Held in the air: grab (Indy). */
const GRAB_KEYS = new Set(["KeyF", "PadGrab"]);
/** Manual / nose manual held: Z / X, or a gamepad's buttons (lib/skate/gamepad.ts sends these codes). */
const MANUAL_KEYS = new Set(["KeyZ", "PadManual"]);
const NOSE_MANUAL_KEYS = new Set(["KeyX", "PadNoseManual"]);
/** A gamepad's push button: one kick per press. */
const PAD_KICK = "PadKick";
/** A tap on the ground still catches a rail or coping you reach this soon after. */
const TAP_CATCH_S = 0.45;
/** At a coping, a stall or a grind needs the right stick held this long: a quick touch is the start of a flick (an ollie out). */
const LIP_HOLD_S = 0.16;
const STANCE_KEY = "KeyQ";
/** Off the board to walk, or back on it. */
const FOOT_KEY = "KeyB";
const SWITCH_KEY = "KeyC";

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
/** Circling the stick: this much sweep (radians) inside the window toggles switch. */
const CIRCLE_SWEEP = Math.PI * 1.75;
const CIRCLE_WINDOW_S = 1.1;
const CIRCLE_MIN_MAG = 0.6;

// --- Right stick: manual zone, grabs -------------------------------------------------
/** A little up or down picks the board's end for grinds and stalls (tail / nose). */
const END_MIN = 0.16;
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

  // Left stick
  private stick: Vec2 = { x: 0, y: 0 };
  private circleLast: number | null = null;
  private circleSweep: Array<{ t: number; d: number }> = [];
  private stanceToggles = 0;
  private footToggles = 0;
  private kicks = 0;
  private switchToggles = 0;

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
    this.trackCircle();
    const inZone = this.rightDown && this.inManualZone();
    if (!inZone) this.manualZoneSince = null;
    else if (this.manualZoneSince === null) this.manualZoneSince = this.clock;
  }

  // --- Left stick (touch) ----------------------------------------------------

  setStick(x: number, y: number): void {
    this.stick = { x, y };
  }

  /** Spinning the left stick around once flips you to switch. */
  private trackCircle(): void {
    const { x, y } = this.stick;
    if (Math.hypot(x, y) < CIRCLE_MIN_MAG) {
      this.circleLast = null;
      this.circleSweep.length = 0;
      return;
    }
    const angle = Math.atan2(y, x);
    if (this.circleLast !== null) this.circleSweep.push({ t: this.clock, d: wrapAngle(angle - this.circleLast) });
    this.circleLast = angle;
    while (this.circleSweep.length > 0 && this.clock - (this.circleSweep[0]?.t ?? 0) > CIRCLE_WINDOW_S) this.circleSweep.shift();
    const total = this.circleSweep.reduce((sum, s) => sum + s.d, 0);
    if (Math.abs(total) >= CIRCLE_SWEEP) {
      this.switchToggles += 1;
      this.circleSweep.length = 0;
    }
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
    if (this.mode === "ride") this.kick();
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

  takeStanceToggle(): boolean {
    if (this.stanceToggles <= 0) return false;
    this.stanceToggles -= 1;
    return true;
  }

  takeSwitchToggle(): boolean {
    if (this.switchToggles <= 0) return false;
    this.switchToggles -= 1;
    return true;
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

  /** The O/N button above the right stick. */
  toggleStance(): void {
    this.stanceToggles += 1;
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

  /** Stall picked by the right stick as you lock onto the coping. */
  stallName(): string {
    const token = this.rightDown ? this.rightToken : null;
    if (token === "L" || token === "UL" || token === "DL") return "Invert";
    if (token === "R" || token === "UR" || token === "DR") return "Rock and Roll";
    const end = this.boardEnd();
    return end === "tail" ? "Tail Stall" : end === "nose" ? "Nose Stall" : "Axle Stall";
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
  }

  flickMove(x: number, y: number): void {
    this.rightPos = { x, y };
    const token = tokenFor(x, y);
    if (token !== this.rightToken) {
      this.rightToken = token;
      this.rightTokenSince = this.clock;
    }
    const trick = this.flick.move(x, y);
    if (trick) this.trickQueue.push(trick);
  }

  flickEnd(): void {
    const heldGrab = this.rightToken !== null && this.clock - this.rightTokenSince >= GRAB_HOLD_S;
    const releasedToken = this.rightToken;
    const wasManual = this.manualThisPress || (this.manualZoneSince !== null && this.clock - this.manualZoneSince >= MANUAL_DELAY_S);
    const manualDir = this.manualDir;
    this.manualThisPress = false;
    this.manualDir = null;
    this.rightDown = false;
    this.rightToken = null;
    this.rightPos = { x: 0, y: 0 };
    this.manualZoneSince = null;
    const trick = this.flick.end();
    // Out of a manual: letting go with the stick centred, pulled back, or still where the manual
    // started only ends it; flicking it somewhere else as you let go (up-left, say) pops a flip out of it.
    if (wasManual) {
      if (trick && releasedToken !== null && releasedToken !== "D" && releasedToken !== manualDir) this.trickQueue.push(trick);
      return;
    }
    // Letting go of a held direction (a grab, or holding a grind) is not a flick.
    if (trick && !heldGrab) this.trickQueue.push(trick);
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
    if (code === STANCE_KEY || code === SWITCH_KEY) {
      if (isNew) {
        if (code === STANCE_KEY) this.stanceToggles += 1;
        else this.switchToggles += 1;
      }
      this.keys.add(code);
      return true;
    }
    const trick = TRICK_KEYS[code];
    if (trick) {
      this.trickQueue.push(trick);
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
    this.circleLast = null;
    this.circleSweep.length = 0;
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
