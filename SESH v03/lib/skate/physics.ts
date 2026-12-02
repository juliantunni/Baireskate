import { PHYS } from "./constants";
import { prefs } from "./prefs";
import { controls, type BoardEnd, type Stance } from "./input";
import { TAU, angleDiff, clamp, lerp, projectOnSegment, wrapAngle } from "./math";
import { GRABS, POP_ONLY, TRICKS, inNollieStance, type TrickDef, type TrickId } from "./tricks";
import {
  GRIND_LINES,
  lineHeight,
  GRIND_LINE_BY_ID,
  OBSTACLES,
  SPAWN,
  SHELLS,
  bowlAt,
  heightAt,
  inPool,
  onVertWall,
  hoodPlane,
  lobeDistance,
  poolAt,
  isBlocked,
  isSlow,
  onTransition,
  slopeAt,
  type GrindLine,
} from "./world";

export type SkaterMode = "ride" | "air" | "grind" | "bail";

export interface ManualState {
  nose: boolean;
  balance: number;
  balanceVel: number;
  time: number;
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
  /** Board angle offset from the line while sliding (+/- 90 deg). */
  boardOffset: number;
}

/** Riding up a column off its transition: scored like a trick. */
const WALLRIDE: TrickDef = { id: "ollie", name: "Wallride", points: 300, roll: 0, yaw: 0, duration: 0, nose: false };

export type SkateEvent =
  | { type: "pop"; nose: boolean }
  | { type: "trick"; trick: TrickDef }
  | { type: "land"; hard: boolean; spin: { name: string; points: number } | null }
  | { type: "grindStart"; name: string; style: GrindStyle; kind: GrindLine["kind"] }
  | { type: "grindEnd" }
  | { type: "bail"; reason: string }
  | { type: "manualStart"; name: string }
  | { type: "manualEnd" }
  | { type: "grabStart"; name: string }
  | { type: "grabEnd" }
  | { type: "stance"; stance: Stance; switchStance: boolean }
  | { type: "kick" }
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
  /** Braking fast: the board is turned sideways. */
  powerslide: boolean;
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
    powerslide: false,
    manual: null,
    grab: null,
    kickLeft: 0,
    kickBoost: 0,
    lastKickAt: -10,
    vertLock: null,
    shell: null,
    frame: null,
    ticTac: 0,
    ticTacSide: 0,
    ticTacNose: false,
  };
}

export function horizontalSpeed(s: Skater): number {
  if (s.mode === "grind" && s.grind) return s.grind.speed;
  return Math.hypot(s.vx, s.vy);
}

/** A cradle carries you from this height up (below it the bowl's own floor does). */
const SHELL_FLOOR = -12;

/** Tic-tacs top out at a slow roll; each swing adds this much. */
const TIC_TAC_MAX_SPEED = 55;
const TIC_TAC_GAIN = 13;

export type StallKind = "axle" | "tail" | "nose" | "rock" | "invert";

/** Which stall you're holding, if any (from its name: the right stick picked it as you locked on). */
export function stallKind(s: Skater): StallKind | null {
  if (s.mode !== "grind" || !s.grind || s.grind.style !== "stall") return null;
  const n = s.grind.name;
  return n.includes("Invert") ? "invert" : n.includes("Rock") ? "rock" : n.includes("Tail") ? "tail" : n.includes("Nose") ? "nose" : "axle";
}

/** Board yaw/roll for the renderer, including the trick rotations in progress. */
export function boardPose(s: Skater): { yaw: number; roll: number; lift: number; pitch: number; along: number } {
  let yaw = s.heading;
  /** Board (and rider) moved along the heading: a tail stall sits forward of its tail. */
  let along = 0;
  let roll = 0;
  let lift = 0;
  let pitch = 0;
  if (s.mode === "grind" && s.grind) yaw += s.grind.boardOffset;
  if (s.mode === "ride" && s.powerslide) yaw += Math.PI / 2;
  if (s.mode === "ride" && s.manual) pitch = s.manual.nose ? -1 : 1;
  // Tic-tac: nose up, pivoting on the back wheels.
  else if (s.mode === "ride" && s.ticTacNose) pitch = 1.1;
  if (s.mode === "air" && s.grab) lift = 5;
  // Stalls: the board sits differently on the coping for each.
  const stall = stallKind(s);
  if (stall === "tail") {
    // Tail on the edge, the board tipped up nose-first over the ramp: its middle sits forward and up.
    pitch = 1.7;
    along = 4.3;
    lift = 2.5;
  }
  else if (stall === "nose") pitch = -1.7;
  else if (stall === "rock") {
    // Like a boardslide: the board across the edge, its middle on it, flat.
    pitch = 0;
    lift = 0.6;
  } else if (stall === "invert") {
    roll = Math.PI;
    lift = 12;
  }
  if (s.trick) {
    const p = clamp(s.trick.t / s.trick.def.duration, 0, 1);
    const eased = p < 1 ? 1 - (1 - p) * (1 - p) : 1;
    roll = s.trick.def.roll * TAU * eased;
    yaw += s.trick.def.yaw * TAU * eased;
    lift = Math.max(lift, Math.sin(Math.min(1, p) * Math.PI) * 4);
  }
  return { yaw, roll, lift, pitch, along };
}

/**
 * The grind or slide you lock into depends on how the board meets the edge:
 * along it is a grind, a little across is a feeble/smith/crooked, straight
 * across is a slide. The end the right stick is loading as you lock in (a
 * little down = tail, a little up = nose; nollie position defaults to the
 * nose) picks the variant, and the side the obstacle is on (toes or heels)
 * makes it frontside or backside.
 */
function grindName(kind: GrindLine["kind"], style: GrindStyle, end: BoardEnd, frontside: boolean, switchStance: boolean): string {
  const side = `${switchStance ? "Switch " : ""}${frontside ? "FS" : "BS"}`;
  if (style === "grind") {
    if (end === "nose") return `${side} Nosegrind`;
    if (end === "tail") return `${side} 5-0 Grind`;
    return `${side} 50-50 Grind`;
  }
  if (style === "crooked") {
    if (end === "nose") return `${side} Crooked Grind`;
    return kind === "rail" ? `${side} Feeble Grind` : `${side} Smith Grind`;
  }
  if (end === "nose") return `${side} Noseslide`;
  if (end === "tail") return `${side} Tailslide`;
  return kind === "coping" ? `${side} Lipslide` : `${side} Boardslide`;
}

/** Switch tricks are harder: named and paid as such. */
function inSwitch(def: TrickDef): TrickDef {
  return { ...def, name: `Switch ${def.name}`, points: Math.round(def.points * 1.25) };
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
const COPING_GRAVITY = 0.15;
/** Share of the vertical speed kept flying off a cradle's edge. */
const CRADLE_EXIT = 0.6;

export class SkaterSim {
  readonly s: Skater = createSkater();
  private events: SkateEvent[] = [];
  private time = 0;

  /** Events since the last call (pops, landings, grinds, bails). */
  drain(): SkateEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  reset(): void {
    Object.assign(this.s, createSkater());
    this.events = [];
  }

  /** Whether the player's input counts this step (land() needs it to catch a manual). */
  private acceptInput = false;

  step(dt: number, acceptInput: boolean): void {
    const s = this.s;
    this.acceptInput = acceptInput;
    this.time += dt;
    controls.tick(dt);
    const trick = acceptInput ? controls.takeTrick() : null;
    if (acceptInput) {
      const toggledStance = controls.takeStanceToggle();
      const toggledSwitch = controls.takeSwitchToggle();
      if (toggledStance) s.stance = s.stance === "ollie" ? "nollie" : "ollie";
      if (toggledSwitch) s.switchStance = !s.switchStance;
      if (toggledStance || toggledSwitch) this.events.push({ type: "stance", stance: s.stance, switchStance: s.switchStance });
    }
    if (!acceptInput) controls.clearTricks();
    s.regrindCooldown = Math.max(0, s.regrindCooldown - dt);

    if (s.shell && s.mode !== "bail") this.shellStep(dt, acceptInput, trick);
    else switch (s.mode) {
      case "ride":
        this.ride(dt, acceptInput, trick);
        break;
      case "air":
        this.air(dt, acceptInput, trick);
        break;
      case "grind":
        this.grindStep(dt, acceptInput, trick);
        break;
      case "bail":
        this.bailStep(dt);
        break;
    }
    if (s.trick) s.trick.t += dt;
    const crouchTarget =
      s.mode === "air" ? (s.grab ? 0.95 : 0.6) : s.mode === "grind" ? 0.35 : s.manual ? 0.15 : 0;
    s.crouch = lerp(s.crouch, crouchTarget, 1 - Math.exp(-dt * 14));
  }

  // --- Riding ---------------------------------------------------------------

  private ride(dt: number, acceptInput: boolean, trick: TrickId | null): void {
    const s = this.s;
    let speed = Math.hypot(s.vx, s.vy);
    s.pushing = false;

    // Manual: hold the right stick a little up or down on the ground, or catch one on landing
    // (pressing it as the wheels touch, see land). Nose manuals need the nollie position.
    const intent = acceptInput ? controls.manual() : null;
    const hold = acceptInput ? controls.manualHold() : null;
    if (!s.manual && intent) this.startManual();
    if (s.manual && !intent && !(hold && hold.held)) {
      s.manual = null;
      this.events.push({ type: "manualEnd" });
    }
    if (s.manual) {
      const m = s.manual;
      const lean = intent ? intent.lean : (hold?.lean ?? 0);
      m.time += dt;
      const instability = PHYS.manualDrift + m.time * PHYS.manualGrowth;
      m.balanceVel += (m.balance * instability * 2.2 + (Math.random() - 0.5) * instability * 1.6 + lean * PHYS.manualControl) * dt;
      m.balanceVel *= Math.exp(-dt * 2.4);
      m.balance += m.balanceVel * dt;
      if (Math.abs(m.balance) >= 1) {
        this.bail(m.nose ? "¡Se te fue el nose manual!" : "¡Se te fue el manual!");
        return;
      }
    }

    // Brake: left stick held back. Slow = foot brake, fast = powerslide.
    s.braking = acceptInput && !s.manual && controls.braking() && speed > 2;
    if (!s.braking) s.powerslide = false;
    else if (speed > PHYS.powerslideMinSpeed) s.powerslide = true;
    else if (speed < 30) s.powerslide = false;

    // Left stick: sideways turns the board (carving never adds speed), forward pushes.
    const steer = acceptInput ? controls.steer() : 0;
    // Tic-tacs: turning at a crawl lifts the nose and pivots on the back wheels; swinging
    // left-right-left like that scoots you forward, a little more each swing up to a slow roll.
    // ticTac: how long the swing window stays open after a turn (alternating inside it scoots you);
    // the nose is up only while you're actually turning (ticTacNose).
    s.ticTac = Math.max(0, s.ticTac - dt);
    s.ticTacNose = false;
    if (!s.manual && Math.abs(steer) > 0.35 && speed < TIC_TAC_MAX_SPEED) {
      s.ticTac = 0.3;
      s.ticTacNose = true;
      const side = Math.sign(steer);
      if (s.ticTacSide !== 0 && side !== s.ticTacSide) {
        const forward = s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading);
        const gain = Math.min(TIC_TAC_GAIN, Math.max(0, TIC_TAC_MAX_SPEED - Math.max(0, forward)));
        s.vx += Math.cos(s.heading) * gain;
        s.vy += Math.sin(s.heading) * gain;
        this.events.push({ type: "kick" });
      }
      s.ticTacSide = side;
    } else if (speed >= TIC_TAC_MAX_SPEED || s.ticTac === 0) {
      s.ticTacSide = 0;
    }
    if (steer !== 0) {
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
    }
    if (s.kickLeft > 0) {
      s.kickLeft -= dt;
      if (!s.manual && !s.braking) {
        const forward = s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading);
        const gain = Math.min((s.kickBoost / PHYS.kickSeconds) * dt, Math.max(0, PHYS.pushTopSpeed - Math.max(0, forward)));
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
    const brake = s.braking ? (s.powerslide ? PHYS.powerslideDecel : PHYS.footBrakeDecel) : 0;
    // Smooth transitions barely scrub speed, so a bowl keeps flowing like in THPS / Skate.
    const transition = onTransition(s.x, s.y);
    const roll = isSlow(s.x, s.y) ? PHYS.grassFriction : transition ? PHYS.rollFriction * 0.25 : PHYS.rollFriction;
    const friction = roll + (transition ? 0 : PHYS.drag * forward * forward) + brake;
    const decel = friction * dt;
    forward = Math.abs(forward) <= decel ? 0 : forward - Math.sign(forward) * decel;
    lateral *= Math.exp(-PHYS.grip * dt);
    // Rolling backwards down a ramp: the skater switches to riding the other way.
    if (forward < -12) {
      s.heading = wrapAngle(s.heading + Math.PI);
      forward = -forward;
      lateral = -lateral;
    }
    const nhx = Math.cos(s.heading);
    const nhy = Math.sin(s.heading);
    s.vx = nhx * forward - nhy * lateral;
    s.vy = nhy * forward + nhx * lateral;

    // Gravity along the surface; riding down a quarter pipe or bowl wall pumps extra speed.
    const slope = slopeAt(s.x, s.y);
    const k = 1 / (1 + slope.x * slope.x + slope.y * slope.y);
    const downhill = s.vx * slope.x + s.vy * slope.y < 0;
    const pump = downhill && transition ? PHYS.transitionPump : 1;
    s.vx -= PHYS.gravity * slope.x * k * dt * pump;
    s.vy -= PHYS.gravity * slope.y * k * dt * pump;

    speed = Math.hypot(s.vx, s.vy);
    if (speed > PHYS.maxSpeed) {
      s.vx *= PHYS.maxSpeed / speed;
      s.vy *= PHYS.maxSpeed / speed;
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
    const impact = this.moveXY(dt);
    if (impact > PHYS.bailImpact) {
      this.bail("¡Te comiste la pared!");
      return;
    }
    if (impact > 40) this.events.push({ type: "wallTap" });

    if (this.enterShell(prevX, prevY)) return;
    // Roll-on: pressing grind right as you reach a coping or an edge at your height locks onto it.
    if (acceptInput && controls.grindPressedWithin(PHYS.grindPressWindow) && this.tryRollOn()) return;
    const ground = heightAt(s.x, s.y);
    if (this.transitionLip(prevX, prevY, acceptInput)) return;
    const predicted = s.z + s.groundVz * dt;
    // Up against a wall the ground stops rising because you stopped, not because you passed a lip.
    if (impact > 0) s.groundVz = Math.min(s.groundVz, 0);
    // Down a vert wall the ground falls away steeply but it's one surface: follow it (rolling up it is handled at the lip).
    const vertWall = onVertWall(prevX, prevY) && onVertWall(s.x, s.y) && ground < s.z;
    if (!vertWall && (ground < s.z - PHYS.step || (s.groundVz > 35 && ground < predicted - 1.2))) {
      // Rolled off an edge or a kicker lip.
      this.enterAir(clamp(s.groundVz * 0.95 * PHYS.launchScale, 0, PHYS.maxLaunch));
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
      let prev = heightAt(prevX, prevY);
      const hop = Math.hypot(s.x - prevX, s.y - prevY) / n;
      for (let i = 1; i <= n && hop > 0.01; i++) {
        const h = heightAt(prevX + ((s.x - prevX) * i) / n, prevY + ((s.y - prevY) * i) / n);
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
    for (const line of GRIND_LINES) {
      if (line.kind !== "coping" || !line.rampDir || !line.out) continue;
      const up = line.out;
      const along = (x: number, y: number) => (x - line.ax) * up.x + (y - line.ay) * up.y;
      const before = along(prevX, prevY);
      const after = along(s.x, s.y);
      if (!(before < 0 && after >= 0)) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      if (proj.t <= 0 || proj.t >= 1) continue;
      const uphill = s.vx * up.x + s.vy * up.y;
      if (acceptInput && controls.exitIntent()) return false;
      // Back just inside the coping.
      s.x -= up.x * (after + 0.5);
      s.y -= up.y * (after + 0.5);
      if (uphill < 30 && !(acceptInput && controls.grindHeld())) return this.peakAtLip(up);
      return this.atLip(line, up, uphill, null, acceptInput);
    }
    const bowl = bowlAt(prevX, prevY);
    if (bowl) {
      const dx = s.x - bowl.cx;
      const dy = s.y - bowl.cy;
      const r = Math.hypot(dx, dy) || 1;
      if (r >= bowl.rim - 0.5) {
        const out = { x: dx / r, y: dy / r };
        const uphill = s.vx * out.x + s.vy * out.y;
        if (acceptInput && controls.exitIntent()) return false;
        s.x = bowl.cx + out.x * (bowl.rim - 1);
        s.y = bowl.cy + out.y * (bowl.rim - 1);
        if (uphill < 30 && !(acceptInput && controls.grindHeld())) return this.peakAtLip(out);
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
    if (pool && (vertLobe || !inPool(pool, s.x, s.y)) && heightAt(s.x, s.y) > -2) {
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
      if (acceptInput && controls.exitIntent()) return false;
      // Up a vert wall the ground's climb rate means nothing (it's near vertical): launch from the speed instead,
      // the way a transition as steep as the others' lips would.
      if (vertLobe) s.groundVz = Math.max(0, uphill) * VERT_LAUNCH_SLOPE;
      // Back just inside the rim (on a vert, only a hair: a unit in is already well down the sheer top).
      const back = best.vert ? 0.25 : 1;
      s.x = c.cx + out.x * (best.r - back);
      s.y = c.cy + out.y * (best.r - back);
      const stallIntent = acceptInput && controls.grindHeld();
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
      if (line && near < 6) return this.atLip(line, out, uphill, null, acceptInput);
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

  /** Barely made it to the coping: stop there and roll back in instead of creeping over the lip. */
  private peakAtLip(out: { x: number; y: number }): boolean {
    const s = this.s;
    const outward = s.vx * out.x + s.vy * out.y;
    if (outward > 0) {
      s.vx -= out.x * outward;
      s.vy -= out.y * outward;
    }
    s.z = heightAt(s.x, s.y);
    s.groundVz = 0;
    return true;
  }

  private atLip(line: GrindLine, out: { x: number; y: number }, uphill: number, lock: VertLock | null, acceptInput: boolean): boolean {
    const s = this.s;
    const along = s.vx * line.dx + s.vy * line.dy;
    if (line.wall) return this.wallRide(line, out, uphill);
    if (acceptInput && controls.grindHeld()) {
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

  /** Square onto the coping with the right stick held: a stall until you let go. */
  private lockStall(line: GrindLine, along: number, out: { x: number; y: number }): void {
    const s = this.s;
    // No stalling on a slope (a hubba, a sloped rail): it slides (tail/nose stall) or grinds (axle stall) down it instead.
    if (Math.abs(line.hb - line.h) / (line.length || 1) > 0.08) {
      const down = line.hb < line.h ? 1 : -1;
      const lineAngle = Math.atan2(line.dy, line.dx);
      const end = controls.boardEnd();
      s.heading = wrapAngle(end === "center" ? lineAngle + (down > 0 ? 0 : Math.PI) : lineAngle + Math.PI / 2);
      const start = PHYS.grindMinSpeed + 12;
      if (this.lockGrind(line, along, down * start, start)) return;
    }
    s.mode = "grind";
    s.x = line.ax + line.dx * along;
    s.y = line.ay + line.dy * along;
    s.z = lineHeight(line, along);
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    // Inverts need a coping (a quarter's, a bowl's): anywhere else it's an axle stall.
    let picked = controls.stallName();
    if (picked === "Invert" && line.kind !== "coping") picked = "Axle Stall";
    const lineAngle = Math.atan2(line.dy, line.dx);
    if (picked === "Axle Stall") {
      // Both trucks on the edge, like a 50-50: the board lies along it.
      s.heading = Math.abs(angleDiff(lineAngle, s.heading)) <= Math.PI / 2 ? lineAngle : lineAngle + Math.PI;
    } else if (picked === "Tail Stall") {
      // Tail hooked on the edge, the nose up over the ramp.
      s.heading = Math.atan2(-out.y, -out.x);
    } else {
      s.heading = Math.atan2(out.y, out.x);
    }
    s.trick = null;
    s.grab = null;
    const name = `${s.switchStance ? "Switch " : ""}${picked}`;
    s.grind = { line, s: along, dir: 1, speed: 0, style: "stall", name, balance: 0, balanceVel: 0, time: 0, boardOffset: 0 };
    this.events.push({ type: "grindStart", name, style: "stall", kind: line.kind });
  }

  /** Back down into the transition from a stall: facing down the wall with a little speed. */
  private dropIn(vz: number): void {
    const s = this.s;
    const out = s.grind?.line.out ?? { x: -Math.cos(s.heading), y: -Math.sin(s.heading) };
    const bowlId = s.grind?.line.bowlId;
    s.grind = null;
    this.events.push({ type: "grindEnd" });
    s.regrindCooldown = PHYS.regrindCooldown;
    s.x -= out.x * 2.5;
    s.y -= out.y * 2.5;
    s.heading = Math.atan2(-out.y, -out.x);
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
    s.z = heightAt(s.x, s.y);
    s.vx = -out.x * 50;
    s.vy = -out.y * 50;
    s.groundVz = 0;
  }

  private pop(id: TrickId): void {
    const s = this.s;
    const base = s.stance === "nollie" ? inNollieStance(TRICKS[id]) : TRICKS[id];
    const def = s.switchStance ? inSwitch(base) : base;
    // Popping while riding up a quarter pipe or bowl wall: go straight up it and come back down onto it.
    const slope = slopeAt(s.x, s.y);
    const steep = Math.hypot(slope.x, slope.y);
    const climbing = steep > 0.45 && onTransition(s.x, s.y) ? (s.vx * slope.x + s.vy * slope.y) / steep : 0;
    const groundVz = s.groundVz;
    this.enterAir(def.nose ? PHYS.nollieSpeed : PHYS.ollieSpeed);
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
    this.events.push({ type: "trick", trick: def });
    this.backToOllie();
  }

  /** Into a manual: a nose manual in nollie position, otherwise a manual. */
  private startManual(): void {
    const s = this.s;
    const nose = s.stance === "nollie";
    s.manual = { nose, balance: (Math.random() - 0.5) * 0.12, balanceVel: (Math.random() - 0.5) * 0.3, time: 0 };
    controls.manualStarted();
    this.events.push({ type: "manualStart", name: `${s.switchStance ? "Switch " : ""}${nose ? "Nose Manual" : "Manual"}` });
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

  private air(dt: number, acceptInput: boolean, trickId: TrickId | null): void {
    const s = this.s;
    s.airTime += dt;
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
      this.events.push({ type: "grabStart", name: s.grab.name });
    } else if (!grab && s.grab) {
      s.grab = null;
      this.events.push({ type: "grabEnd" });
    }
    if (s.grab) s.grab.time += dt;
    if (trickId && !s.grab && !POP_ONLY.has(trickId) && flipDone) {
      const def = s.switchStance ? inSwitch(TRICKS[trickId]) : TRICKS[trickId];
      s.trick = { def, t: 0 };
      this.events.push({ type: "trick", trick: def });
    }

    if (acceptInput) controls.takeKick();
    s.vz -= PHYS.airGravity * dt;
    const impact = this.moveXY(dt);
    if (impact > PHYS.bailImpact) {
      this.bail("¡Te comiste la pared!");
      return;
    }
    this.applyVertLock();
    s.z += s.vz * dt;
    if (this.enterShell(s.x - s.vx * dt, s.y - s.vy * dt)) return;

    if (s.vz <= 40 && acceptInput && controls.grindPressedWithin(PHYS.grindPressWindow) && (this.trySnapGrind() || this.trySnapStall())) return;

    const ground = heightAt(s.x, s.y);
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
    if (fall < -PHYS.bailFall) {
      this.bail("¡Caída muy alta!");
      return;
    }

    let spin: { name: string; points: number } | null = null;
    const travelSpeed = Math.hypot(s.vx, s.vy);
    if (s.vert) {
      // Transition air: you come back down the wall facing down it, keeping your sideways carve,
      // and the drop turns into speed down the transition.
      const slope = slopeAt(s.x, s.y);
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
      // Every transition air comes back around 180; spinning more makes it a 360, 540...
      const degrees = 180 + Math.abs((s.airSpin * 180) / Math.PI);
      const match = SPIN_POINTS.find(([min]) => degrees >= min) ?? [0, "180", 200];
      spin = match[1] === "180" ? { name: "Air", points: 220 } : { name: `${s.airSpin >= 0 ? "FS" : "BS"} ${match[1]}`, points: match[2] + 120 };
    } else if (travelSpeed > 30) {
      const travel = Math.atan2(s.vy, s.vx);
      const off = Math.abs(angleDiff(s.heading, travel));
      if (off > PHYS.bailLandAngle && off < Math.PI - PHYS.bailLandAngle) {
        this.bail("¡Aterrizaste cruzado!");
        return;
      }
      // Landing backwards (a 180) just rides away the other way.
      if (off >= Math.PI - PHYS.bailLandAngle) s.heading = travel;
    }
    if (!s.vert) {
      const degrees = Math.abs((s.airSpin * 180) / Math.PI);
      const match = SPIN_POINTS.find(([min]) => degrees >= min);
      if (match) spin = { name: `${s.airSpin > 0 ? "FS" : "BS"} ${match[1]}`, points: match[2] };
    }
    // Keep the speed you carried in, but on the board's line.
    if (!s.vert) {
      // Landing on a bank or into a transition, facing down it: the fall turns into speed (Skate 3 style).
      const slope = slopeAt(s.x, s.y);
      const steep = Math.hypot(slope.x, slope.y);
      if (steep > 0.12) {
        const downX = -slope.x / steep;
        const downY = -slope.y / steep;
        const facing = Math.cos(s.heading) * downX + Math.sin(s.heading) * downY;
        if (facing > 0.3) {
          const gain = Math.max(0, -fall) * 0.5 * Math.min(steep, 1) * facing;
          s.vx += downX * gain;
          s.vy += downY * gain;
        }
      }
    }
    const keep = Math.min(PHYS.maxSpeed, Math.hypot(s.vx, s.vy) * PHYS.landKeep);
    s.vx = Math.cos(s.heading) * keep;
    s.vy = Math.sin(s.heading) * keep;
    s.mode = "ride";
    s.trick = null;
    s.vert = false;
    s.vertLock = null;
    s.groundVz = 0;
    this.events.push({ type: "land", hard: fall < -170, spin });
    // Pressing the right stick (or a manual key) just as the wheels touch catches a manual, to keep the combo going.
    if (this.acceptInput && controls.manualPressedWithin(PHYS.grindPressWindow)) this.startManual();
  }

  // --- Grinds ---------------------------------------------------------------

  private trySnapGrind(): boolean {
    const s = this.s;
    const hs = Math.hypot(s.vx, s.vy);
    if (hs < 25) return false;
    for (const line of GRIND_LINES) {
      if (line.wall || (line.id === s.lastLineId && s.regrindCooldown > 0)) continue;
      const proj = projectOnSegment(s.x, s.y, line.ax, line.ay, line.bx, line.by);
      const lineZ = lineHeight(line, proj.t * line.length);
      if (s.z < lineZ - 3 || s.z > lineZ + 9) continue;
      // Ledges are a full block: landing on a thin one's top still catches its edge.
      if (proj.distance > (line.kind === "ledge" ? PHYS.grindSnap + 3 : PHYS.grindSnap)) continue;
      const along = proj.t * line.length;
      if (along < (line.prev ? 0 : 2) || line.length - along < (line.next ? 0 : 2)) continue;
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
    let best: GrindLine | null = null;
    let bestD = Infinity;
    let bestAlong = 0;
    for (const line of GRIND_LINES) {
      if (line.wall || (line.id === s.lastLineId && s.regrindCooldown > 0)) continue;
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
      const style: GrindStyle = boardAngle < PHYS.grindAngle ? "grind" : boardAngle > PHYS.slideAngle ? "slide" : "crooked";
      // Grinds need to roll along the edge; a board coming in crossed slides with whatever speed it carries.
      if (style !== "slide" && Math.abs(alongSpeed) < PHYS.grindMinSpeed + 6) return false;
      const dir: 1 | -1 = alongSpeed > 4 ? 1 : alongSpeed < -4 ? -1 : t < 0.5 ? 1 : -1;
      const travelAngle = dir === 1 ? lineAngle : lineAngle + Math.PI;
      const side = Math.sign(angleDiff(travelAngle, s.heading)) || 1;
      const boardOffset = style === "slide" ? (side * Math.PI) / 2 : style === "crooked" ? side * 0.55 : 0;
      // Frontside when the obstacle is on the toe side (regular stance: right of travel).
      const nx = -line.dy;
      const ny = line.dx;
      const offset = (s.x - line.ax) * nx + (s.y - line.ay) * ny;
      const lateralV = s.vx * nx + s.vy * ny;
      const towardSign = Math.abs(offset) > 1 ? -Math.sign(offset) : Math.sign(lateralV) || 1;
      const toeX = -Math.sin(s.heading);
      const toeY = Math.cos(s.heading);
      // Switch: the other foot leads, so toes and heels swap sides.
      // Goofy riders' toes point the other way (and switch flips it again).
      const frontside = (nx * toeX + ny * toeY) * towardSign * (s.switchStance !== prefs.goofy() ? -1 : 1) > 0;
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
      const loaded = controls.boardEnd();
      const end: BoardEnd = loaded === "center" && s.stance === "nollie" ? "nose" : loaded;
      const name = grindName(line.kind, style, end, frontside, s.switchStance);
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
      };
      controls.calibrateBalance();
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
        if (!POP_ONLY.has(trickId)) {
          const def = s.switchStance ? inSwitch(TRICKS[trickId]) : TRICKS[trickId];
          s.trick = { def, t: 0 };
          this.events.push({ type: "trick", trick: def });
        }
      } else if ((acceptInput && !controls.grindHeld()) || g.time > 4) {
        this.dropIn(0);
      }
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
    }
    g.s += g.dir * g.speed * dt;

    // Balance: an unstable pendulum that drifts harder the longer you hold it.
    const lean = acceptInput ? controls.balanceInput() : 0;
    const instability = PHYS.balanceDrift + g.time * PHYS.balanceGrowth;
    g.balanceVel += (g.balance * instability * 2.2 + (Math.random() - 0.5) * instability * 1.6 - lean * PHYS.balanceControl) * dt;
    g.balanceVel *= Math.exp(-dt * 2.4);
    g.balance += g.balanceVel * dt;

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
      if (!POP_ONLY.has(trickId)) {
        const def = s.switchStance ? inSwitch(TRICKS[trickId]) : TRICKS[trickId];
        s.trick = { def, t: 0 };
        this.events.push({ type: "trick", trick: def });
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

  private exitGrind(vz: number): void {
    const s = this.s;
    const g = s.grind;
    if (g) {
      s.lastLineId = g.line.id;
      s.heading = wrapAngle(s.heading);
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
    if (s.shell) {
      s.shell = null;
      s.frame = null;
      s.z = Math.max(s.z, heightAt(s.x, s.y));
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
    s.vx *= 0.5;
    s.vy *= 0.5;
    this.events.push({ type: "bail", reason });
  }

  private bailStep(dt: number): void {
    const s = this.s;
    s.bailTime -= dt;
    const decay = Math.exp(-dt * 3.2);
    s.vx *= decay;
    s.vy *= decay;
    this.moveXY(dt);
    const ground = heightAt(s.x, s.y);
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
      return { nx: qx / dist, ny: qy / dist, nz: qz / dist, dist, within: t >= 0 && t <= L, cx, cy, cz: sh.cz };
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
    const pl = sh.tilt ? hoodPlane(sh, rim) : null;
    const hood = pl ? (z <= 0 ? facing >= Math.cos(sh.spread) : qx * pl.nx + qy * pl.ny + qz * pl.nz < pl.k) : facing >= Math.cos(sh.spread) && elevation <= sh.top;
    const within = z >= SHELL_FLOOR && hood;
    return { nx: qx / dist, ny: qy / dist, nz: qz / dist, dist, within, cx: sh.cx, cy: sh.cy, cz: sh.cz };
  }

  /** Rolling (or flying) into a shell: from here on it carries you, upside down if you're fast enough. */
  private enterShell(_prevX: number, _prevY: number): boolean {
    const s = this.s;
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
    s.vz = vz;
    s.groundVz = 0;
    s.vertLock = null;
    s.vert = false;
    if (s.manual) {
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
      const steer = acceptInput ? controls.steer() : 0;
      if (steer !== 0 && speed > 1) {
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
      if (acceptInput && controls.takeKick()) {
        const quick = this.time - s.lastKickAt < PHYS.kickCadence;
        s.lastKickAt = this.time;
        const gain = Math.min(quick ? PHYS.kickGainFast : PHYS.kickGain, Math.max(0, PHYS.pushTopSpeed - speed));
        const k = speed > 1 ? gain / speed : 0;
        s.vx += s.vx * k;
        s.vy += s.vy * k;
        s.vz += s.vz * k;
        this.events.push({ type: "kick" });
      }
      // Smooth concrete: barely any friction, like a bowl's transition.
      const drop = PHYS.rollFriction * 0.25 * dt;
      const keep = speed > drop ? (speed - drop) / speed : 0;
      s.vx *= keep;
      s.vy *= keep;
      s.vz *= keep;
      if (trickId) {
        // Pop off the wall, straight out from it.
        const base = s.stance === "nollie" ? inNollieStance(TRICKS[trickId]) : TRICKS[trickId];
        const def = s.switchStance ? inSwitch(base) : base;
        const pop = (def.nose ? PHYS.nollieSpeed : PHYS.ollieSpeed) * 0.75;
        s.vx += ux * pop;
        s.vy += uy * pop;
        s.vz += uz * pop;
        shell.contact = false;
        s.mode = "air";
        s.airTime = 0;
        s.airSpin = 0;
        s.trick = { def, t: 0 };
        this.events.push({ type: "pop", nose: def.nose });
        this.events.push({ type: "trick", trick: def });
        this.backToOllie();
      }
    } else {
      s.airTime += dt;
      const steer = acceptInput ? controls.steer() : 0;
      if (steer !== 0) {
        const turn = steer * PHYS.spinRate * dt;
        s.heading = wrapAngle(s.heading + turn);
        s.airSpin += turn;
      }
      const flipDone = !s.trick || s.trick.t >= s.trick.def.duration;
      if (trickId && !POP_ONLY.has(trickId) && flipDone) {
        const def = s.switchStance ? inSwitch(TRICKS[trickId]) : TRICKS[trickId];
        s.trick = { def, t: 0 };
        this.events.push({ type: "trick", trick: def });
      }
      if (acceptInput) controls.takeKick();
    }
    s.vz -= PHYS.shellGravity * dt;
    const top = PHYS.maxSpeed * 1.1;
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
      const spin = Math.abs((s.airSpin * 180) / Math.PI) >= 150 ? { name: `${s.airSpin > 0 ? "FS" : "BS"} 180`, points: 200 } : null;
      this.events.push({ type: "land", hard: hit > 170, spin });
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

  // --- Collision ------------------------------------------------------------

  /** Moves on the floor plane; blocked axes bounce softly. Returns the impact speed. */
  private moveXY(dt: number): number {
    const s = this.s;
    const nx = s.x + s.vx * dt;
    const ny = s.y + s.vy * dt;
    if (!isBlocked(s.x, s.y, nx, ny, s.z)) {
      s.x = nx;
      s.y = ny;
      return 0;
    }
    if (!isBlocked(s.x, s.y, nx, s.y, s.z)) {
      s.x = nx;
      const impact = Math.abs(s.vy);
      s.vy *= -0.25;
      return impact;
    }
    if (!isBlocked(s.x, s.y, s.x, ny, s.z)) {
      s.y = ny;
      const impact = Math.abs(s.vx);
      s.vx *= -0.25;
      return impact;
    }
    const impact = Math.hypot(s.vx, s.vy);
    s.vx *= -0.25;
    s.vy *= -0.25;
    return impact;
  }
}
