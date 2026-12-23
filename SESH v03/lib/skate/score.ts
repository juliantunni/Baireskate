import { hud } from "./hud-store";
import { HOLD_RATE, REPEAT_FACTOR, SLOW_FACTOR, holdKind, trickFamily, type LineReport } from "./line";
import type { SkateEvent, SkaterMode } from "./physics";

/**
 * After landing, a new trick (or a manual, grind or stall) within this window
 * keeps the combo going; roll away clean past it and the combo is banked.
 */
export const LINE_GRACE_S = 0.4;
const GRIND_ENTRY_POINTS = { grind: 150, crooked: 180, slide: 200, stall: 100 } as const;
const GRIND_POINTS_PER_S = HOLD_RATE.grind;
/** Stalls sit still on the edge: they pay less while held than a grind that's moving. */
const STALL_POINTS_PER_S = HOLD_RATE.stall;
const MANUAL_ENTRY_POINTS = 120;
const MANUAL_POINTS_PER_S = HOLD_RATE.manual;
const GRAB_ENTRY_POINTS = 150;
const GRAB_POINTS_PER_S = HOLD_RATE.grab;
export { REPEAT_FACTOR, trickFamily };

interface Entry {
  name: string;
  points: number;
  /** The share of its points it pays: REPEAT_FACTOR to the power of how many times it was already in the line. */
  weight: number;
  /** What it adds to the multiplier: 1 for the first of its family (trickFamily) in the line, else 0. */
  counts: number;
  /** Its points before the repeat halving, and the seconds it was held: what the server counts it from (line.ts). */
  entry: number;
  held: number;
  /** Done on the flat almost standing still: half the points, nothing to the multiplier. */
  slow: boolean;
}

interface Holding {
  entry: Entry;
  perSecond: number;
}

/**
 * Combos, THPS style: every trick, grind, stall, manual, grab and spin you
 * chain adds its points; the total is multiplied by how many different tricks
 * it had. Repeating the very same trick in a line pays half as much each time
 * (100%, 50%, 25%…) and adds nothing to the multiplier; a variant of one already
 * in it (Fakie/Switch/Nollie, see trickFamily) pays in full but adds nothing to
 * the multiplier either, so swapping stances can't pump it up.
 * A trick on the flat almost standing still (`slow`) pays half and adds nothing to the multiplier.
 * It's banked when you stop doing tricks and roll away clean; a bail throws
 * the whole combo away. The best one is kept in detail for the results.
 */
export class ComboTracker {
  private entries: Entry[] = [];
  /** Grind, manual or grab in progress: its entry keeps earning points while held. */
  private holding: Holding | null = null;
  private grab: Holding | null = null;
  private graceLeft = 0;
  private score = 0;
  private bankId = 0;
  private bailId = 0;
  private bestLine = 0;
  private landed = 0;
  /** Seconds since the line's first piece (the server checks the holds fit in it). */
  private lineTime = 0;

  reset(): void {
    this.entries = [];
    this.lastTrick = -1;
    this.holding = null;
    this.grab = null;
    this.graceLeft = 0;
    this.score = 0;
    this.bestLine = 0;
    this.landed = 0;
    hud.update({ score: 0, combo: null, banked: null, bail: null, bestLine: 0, bestCombo: null, landedTricks: 0 });
  }

  handle(event: SkateEvent): void {
    switch (event.type) {
      case "trick":
        // A combination (two shuvits making a 360 Shove-it) takes the place of the jump's last trick.
        if (event.replaces) this.dropLastTrick();
        this.add(this.entry(event.trick.name, event.trick.points, event.slow));
        this.lastTrick = this.entries.length - 1;
        break;
      case "grindStart": {
        this.lastTrick = -1;
        const entry = this.entry(event.name, GRIND_ENTRY_POINTS[event.style]);
        this.holding = { entry, perSecond: (event.style === "stall" ? STALL_POINTS_PER_S : GRIND_POINTS_PER_S) * entry.weight };
        this.add(entry);
        break;
      }
      case "manualStart": {
        const entry = this.entry(event.name, MANUAL_ENTRY_POINTS, event.slow);
        this.holding = { entry, perSecond: MANUAL_POINTS_PER_S * entry.weight };
        this.add(entry);
        break;
      }
      case "grabStart": {
        const entry = this.entry(event.name, GRAB_ENTRY_POINTS, event.slow);
        this.grab = { entry, perSecond: GRAB_POINTS_PER_S * entry.weight };
        this.add(entry);
        break;
      }
      case "grindEnd":
        // Off a grind or stall: chain the next trick soon or the combo is banked once you roll away.
        this.holding = null;
        this.graceLeft = LINE_GRACE_S;
        break;
      case "manualEnd":
        // Rolling away from a manual on four wheels: the line can still be linked.
        this.holding = null;
        this.graceLeft = LINE_GRACE_S;
        break;
      case "grabEnd":
        this.grab = null;
        break;
      case "land":
        if (event.spin) {
          // Spun with the jump's one flick: they're one trick ("FS 180 Kickflip").
          if (event.spin.replaces) this.dropLastTrick();
          this.add(this.entry(event.spin.name, event.spin.points, event.slow));
        }
        this.lastTrick = -1;
        this.landed += this.entries.length > 0 ? 1 : 0;
        this.graceLeft = LINE_GRACE_S;
        break;
      case "bail": {
        // What the fall cost (shown in red).
        const { base, multiplier } = this.totals();
        const lost = this.entries.length ? Math.round(base * multiplier) : 0;
        this.entries = [];
    this.lastTrick = -1;
        this.holding = null;
        this.grab = null;
        this.graceLeft = 0;
        this.bailId += 1;
        hud.update({ combo: null, bail: { text: event.reason, id: this.bailId, lost } });
        break;
      }
      default:
        break;
    }
  }

  /** Grinds, manuals and grabs pay per second; riding clean on the ground runs out the grace and banks the line. */
  tick(dt: number, mode: SkaterMode): void {
    const held = [this.holding, this.grab].filter((h): h is Holding => h !== null);
    held.forEach((h) => {
      h.entry.points += h.perSecond * dt;
      h.entry.held += dt;
    });
    if (this.entries.length > 0) this.lineTime += dt;
    if (held.length > 0) this.publish();
    if (mode === "ride" && !this.holding && this.entries.length > 0 && this.graceLeft > 0) {
      this.graceLeft -= dt;
      if (this.graceLeft <= 0) this.bank();
    }
  }

  /** A fresh start (a duel's bell): whatever line is in progress is dropped, not banked. */
  discard(): void {
    this.entries = [];
    this.lastTrick = -1;
    this.holding = null;
    this.grab = null;
    this.graceLeft = 0;
    hud.update({ combo: null });
  }

  /** Session over: whatever is still in the air counts if you were rolling clean. */
  finish(mode: SkaterMode): void {
    if (mode === "ride" && this.entries.length > 0) {
      this.holding = null;
      this.bank();
    }
  }

  /** Where the last flick of this jump is in the line (-1: none). */
  private lastTrick = -1;

  private dropLastTrick(): void {
    if (this.lastTrick >= 0 && this.lastTrick < this.entries.length) this.entries.splice(this.lastTrick, 1);
    this.lastTrick = -1;
  }

  /** A new piece of the line: half as much for each time it's already in it; only new tricks raise the multiplier. */
  private entry(name: string, points: number, slow = false): Entry {
    const repeats = this.entries.filter((e) => e.name === name).length;
    const weight = REPEAT_FACTOR ** repeats * (slow ? SLOW_FACTOR : 1);
    const family = trickFamily(name);
    const counts = slow || this.entries.some((e) => !e.slow && trickFamily(e.name) === family) ? 0 : 1;
    return { name, points: points * weight, weight, counts, entry: points, held: 0, slow };
  }

  private add(entry: Entry): void {
    if (this.entries.length === 0) this.lineTime = 0;
    this.entries.push(entry);
    this.graceLeft = 0;
    this.publish();
  }

  /** Manuals in the line so far (each makes the next one shakier: physics.ts comboManuals). */
  get manuals(): number {
    return this.entries.filter((e) => holdKind(e.name) === "manual").length;
  }

  private totals(): { base: number; multiplier: number } {
    const base = Math.round(this.entries.reduce((sum, e) => sum + e.points, 0));
    const pieces = this.entries.reduce((sum, e) => sum + e.counts, 0);
    return { base, multiplier: Math.max(1, pieces) };
  }

  private publish(): void {
    const { base, multiplier } = this.totals();
    hud.update({ combo: { names: this.entries.map((e) => e.name), base, multiplier } });
  }

  private bank(): void {
    const { base, multiplier } = this.totals();
    const points = Math.round(base * multiplier);
    this.score += points;
    const names = this.entries.map((e) => e.name);
    const line: LineReport = {
      pieces: this.entries.map((e) => ({ n: e.name, p: e.entry, ...(e.held > 0 ? { h: Math.round(e.held * 1000) / 1000 } : {}), ...(e.slow ? { q: 1 as const } : {}) })),
      s: Math.round(this.lineTime * 1000) / 1000,
    };
    const best = points > this.bestLine ? { names, base, multiplier, points } : null;
    this.bestLine = Math.max(this.bestLine, points);
    this.bankId += 1;
    this.entries = [];
    this.lastTrick = -1;
    this.holding = null;
    this.grab = null;
    hud.update({
      score: this.score,
      combo: null,
      banked: { points, id: this.bankId, names, base, multiplier, line },
      bestLine: this.bestLine,
      ...(best ? { bestCombo: best } : {}),
      landedTricks: this.landed,
    });
  }
}
