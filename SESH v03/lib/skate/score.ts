import { hud } from "./hud-store";
import type { SkateEvent, SkaterMode } from "./physics";

/**
 * After landing, a new trick (or a manual, grind or stall) within this window
 * keeps the combo going; roll away clean past it and the combo is banked.
 */
const LINE_GRACE_S = 0.6;
const GRIND_ENTRY_POINTS = { grind: 150, crooked: 180, slide: 200, stall: 220 } as const;
const GRIND_POINTS_PER_S = 240;
const MANUAL_ENTRY_POINTS = 120;
const MANUAL_POINTS_PER_S = 200;
const GRAB_ENTRY_POINTS = 150;
const GRAB_POINTS_PER_S = 260;
/** Each time a trick repeats in the same line it's worth this much less (points and its share of the multiplier). */
const REPEAT_FACTOR = 0.9;

interface Entry {
  name: string;
  points: number;
  /** REPEAT_FACTOR to the power of how many times this trick was already in the line. */
  weight: number;
}

interface Holding {
  entry: Entry;
  perSecond: number;
}

/**
 * Combos, THPS style: every trick, grind, stall, manual, grab and spin you
 * chain adds its points; the total is multiplied by how many pieces it had.
 * Repeating a trick in the same line pays 10% less each time (and counts 10%
 * less toward the multiplier), so mashing the same grind doesn't blow it up.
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

  reset(): void {
    this.entries = [];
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
        this.add(this.entry(event.trick.name, event.trick.points));
        break;
      case "grindStart": {
        const entry = this.entry(event.name, GRIND_ENTRY_POINTS[event.style]);
        this.holding = { entry, perSecond: GRIND_POINTS_PER_S * entry.weight };
        this.add(entry);
        break;
      }
      case "manualStart": {
        const entry = this.entry(event.name, MANUAL_ENTRY_POINTS);
        this.holding = { entry, perSecond: MANUAL_POINTS_PER_S * entry.weight };
        this.add(entry);
        break;
      }
      case "grabStart": {
        const entry = this.entry(event.name, GRAB_ENTRY_POINTS);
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
        if (event.spin) this.add(this.entry(event.spin.name, event.spin.points));
        this.landed += this.entries.length > 0 ? 1 : 0;
        this.graceLeft = LINE_GRACE_S;
        break;
      case "bail":
        this.entries = [];
        this.holding = null;
        this.grab = null;
        this.graceLeft = 0;
        this.bailId += 1;
        hud.update({ combo: null, bail: { text: event.reason, id: this.bailId } });
        break;
      default:
        break;
    }
  }

  /** Grinds, manuals and grabs pay per second; riding clean on the ground runs out the grace and banks the line. */
  tick(dt: number, mode: SkaterMode): void {
    const held = [this.holding, this.grab].filter((h): h is Holding => h !== null);
    held.forEach((h) => (h.entry.points += h.perSecond * dt));
    if (held.length > 0) this.publish();
    if (mode === "ride" && !this.holding && this.entries.length > 0 && this.graceLeft > 0) {
      this.graceLeft -= dt;
      if (this.graceLeft <= 0) this.bank();
    }
  }

  /** Session over: whatever is still in the air counts if you were rolling clean. */
  finish(mode: SkaterMode): void {
    if (mode === "ride" && this.entries.length > 0) {
      this.holding = null;
      this.bank();
    }
  }

  /** A new piece of the line, worth less for each time it's already in it. */
  private entry(name: string, points: number): Entry {
    const repeats = this.entries.filter((e) => e.name === name).length;
    const weight = REPEAT_FACTOR ** repeats;
    return { name, points: points * weight, weight };
  }

  private add(entry: Entry): void {
    this.entries.push(entry);
    this.graceLeft = 0;
    this.publish();
  }

  private totals(): { base: number; multiplier: number } {
    const base = Math.round(this.entries.reduce((sum, e) => sum + e.points, 0));
    const pieces = this.entries.reduce((sum, e) => sum + e.weight, 0);
    return { base, multiplier: Math.max(1, Math.round(pieces * 10) / 10) };
  }

  private publish(): void {
    const { base, multiplier } = this.totals();
    hud.update({ combo: { names: this.entries.map((e) => e.name), base, multiplier } });
  }

  private bank(): void {
    const { base, multiplier } = this.totals();
    const points = Math.round(base * multiplier);
    this.score += points;
    const best = points > this.bestLine ? { names: this.entries.map((e) => e.name), base, multiplier, points } : null;
    this.bestLine = Math.max(this.bestLine, points);
    this.bankId += 1;
    this.entries = [];
    this.holding = null;
    this.grab = null;
    hud.update({
      score: this.score,
      combo: null,
      banked: { points, id: this.bankId },
      bestLine: this.bestLine,
      ...(best ? { bestCombo: best } : {}),
      landedTricks: this.landed,
    });
  }
}
