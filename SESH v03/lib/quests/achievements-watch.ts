import { PILETON_ALTO, PRO } from "../skate/maps/villa-luro";
import { GRIND_LINES } from "../skate/world";
import { downTheStairs, inPolygon } from "./quests";
import type { QuestInput } from "./types";

/**
 * What unlocks each park achievement (lib/achievements-rewards.ts), watched on what the engine tells the
 * quest tracker: every step, event and banked combo, all the time (not only during a quest). The ones the
 * game reports by hand (a graffiti, a clip, a win) come through `unlock` in achievements.ts.
 */

/**
 * The grind achievements: on a line whose id passes `on`, either seconds held (`secs`) or how much of the
 * line you covered in one go (`cover`, a share of its length: "de punta a punta"; the rails are short and
 * a grind slows down, so seconds there would be impossible or a matter of luck).
 */
export const GRINDS: readonly { id: string; on: (line: string) => boolean; secs?: number; cover?: number; stall?: boolean }[] = [
  { id: "cuadrada", on: (l) => l === "barra-cuadrada", cover: 0.75 },
  { id: "circular", on: (l) => l === "barra-circular", cover: 0.75 },
  { id: "hubba", on: (l) => /^hubba-pyramid-(left|right)-down-/.test(l), cover: 0.75 },
  { id: "gradas", on: (l) => l.startsWith("gradas-"), secs: 2.5 },
  { id: "volcan", on: (l) => l.startsWith("volcano"), secs: 0.4, stall: true },
];
const LENGTH = new Map(GRIND_LINES.map((l) => [l.id, l.length]));
/** A combo banked inside the bowl pro worth this much. */
export const PRO_COMBO = 2000;
/** Seconds in the air, leaving the piletón alto. */
export const ALTO_AIR = 1;
/** Falls in all ("Cien golpes"), and in a row without banking a combo ("Sísifo"). */
export const FALLS = 100;
/** Loops in the tube for "Lavarropas" (a fall starts them over), and a manual this long for "Equilibrista" (15 units a metre). */
export const TUBE_LOOPS = 3;
export const MANUAL_DIST = 20 * 15;
export const FALLS_IN_ROW = 10;
/** Late night in Buenos Aires: from 3 to 5 AM ("Trasnoche"). */
const AR_OFFSET_MS = 3 * 3_600_000;
export const lateNight = (now: number) => {
  const hour = new Date(now - AR_OFFSET_MS).getUTCHours();
  return hour >= 3 && hour < 5;
};

/** What's counted across visits (the tracker keeps it on the device). */
export interface AchievementCounts {
  falls: number;
  fallsInRow: number;
}

export class AchievementWatch {
  private stairs: Record<string, unknown> = {};
  /** When (and where) the jump in the air now started. */
  private air: { at: number; alto: boolean } | null = null;
  /** The grind now: its line and where on it it started. */
  private grind: { line: string; from: number } | null = null;
  /** Counted across visits: set it from what was saved; `changed` says when to save it again. */
  counts: AchievementCounts = { falls: 0, fallsInRow: 0 };
  changed = false;
  private lastClock = -Infinity;
  /** Tube loops so far (and whether you're upside down right now), and how far this manual has gone. */
  private loops = 0;
  private upside = false;
  private manualDist = 0;

  /** `now`: the wall clock (for "Trasnoche"). */
  constructor(private readonly now: () => number = Date.now) {}

  /** The achievements this input unlocks (maybe ones already had: the caller keeps track). */
  feed(input: QuestInput): string[] {
    const out: string[] = [];
    if (input.kind === "step") {
      const { s } = input;
      // (the clock, once in a while)
      if (s.time - this.lastClock > 20) {
        this.lastClock = s.time;
        if (lateNight(this.now())) out.push("trasnoche");
      }
      // Upside down at the top of the tube: one more loop (once the right way up again, the next can count).
      if (s.shell?.tube && s.shell.upZ < -0.6 && !this.upside) {
        this.upside = true;
        this.loops += 1;
        if (this.loops >= TUBE_LOOPS) out.push("tunel");
      } else if (!s.shell || s.shell.upZ > 0.3) this.upside = false;
      if (s.mode === "bail") this.loops = 0;
      this.manualDist = s.manual ? this.manualDist + s.speed * input.dt : 0;
      if (this.manualDist >= MANUAL_DIST) out.push("manual-20");
      const g = s.grind;
      if (!g?.line) this.grind = null;
      else {
        if (this.grind?.line !== g.line) this.grind = { line: g.line, from: g.at ?? 0 };
        const covered = Math.abs((g.at ?? 0) - this.grind.from) / (LENGTH.get(g.line) ?? Infinity);
        for (const a of GRINDS) {
          if (!a.on(g.line) || (a.stall && g.style !== "stall")) continue;
          if ((a.secs !== undefined && g.time >= a.secs) || (a.cover !== undefined && covered >= a.cover)) out.push(a.id);
        }
      }
      if (s.mode === "air") {
        this.air ??= { at: s.time, alto: inPolygon(PILETON_ALTO, s.x, s.y) };
      } else if (this.air) {
        if (s.mode !== "bail" && this.air.alto && s.time - this.air.at > ALTO_AIR) out.push("aire-alto");
        this.air = null;
      }
    } else if (input.kind === "event") {
      if (downTheStairs(input, this.stairs)) out.push("escalera");
      if (input.e.type === "bail") {
        this.air = null;
        this.counts = { falls: this.counts.falls + 1, fallsInRow: this.counts.fallsInRow + 1 };
        this.changed = true;
        if (this.counts.falls >= FALLS) out.push("golpes");
        if (this.counts.fallsInRow >= FALLS_IN_ROW) out.push("sisifo");
      }
    } else if (input.kind === "bank") {
      if (this.counts.fallsInRow) {
        this.counts = { ...this.counts, fallsInRow: 0 };
        this.changed = true;
      }
      if (input.combo.points >= PRO_COMBO && inPolygon(PRO, input.s.x, input.s.y)) out.push("pro-combo");
    } else if (input.kind === "action") {
      if (input.action === "paint") out.push("graffiti");
    }
    return out;
  }

  reset(): void {
    this.loops = 0;
    this.upside = false;
    this.manualDist = 0;
    this.stairs = {};
    this.air = null;
    this.grind = null;
  }
}

/** Days in a row talking to Diógenes ("Discípulo"). */
export const DIOGENES_DAYS = 30;

export interface Streak {
  /** Last day (BA, from dayNumber) you talked to him. */
  day: number;
  days: number;
}

/** You talked to him on `day`: same day counts once, the next day adds one, a skipped day starts over. */
export function nextStreak(prev: Streak, day: number): Streak {
  if (day === prev.day) return prev;
  return { day, days: day === prev.day + 1 ? prev.days + 1 : 1 };
}

/** The streak as it stands today (over if the last talk was before yesterday). */
export function streakNow(streak: Streak, today: number): number {
  return streak.day >= today - 1 ? streak.days : 0;
}
