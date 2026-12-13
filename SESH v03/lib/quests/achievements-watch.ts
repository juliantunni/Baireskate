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

export class AchievementWatch {
  private stairs: Record<string, unknown> = {};
  /** When (and where) the jump in the air now started. */
  private air: { at: number; alto: boolean } | null = null;
  /** The grind now: its line and where on it it started. */
  private grind: { line: string; from: number } | null = null;

  /** The achievements this input unlocks (maybe ones already had: the caller keeps track). */
  feed(input: QuestInput): string[] {
    const out: string[] = [];
    if (input.kind === "step") {
      const { s } = input;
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
      if (input.e.type === "bail") this.air = null;
    } else if (input.kind === "bank") {
      if (input.combo.points >= PRO_COMBO && inPolygon(PRO, input.s.x, input.s.y)) out.push("pro-combo");
    } else if (input.kind === "action") {
      if (input.action === "paint") out.push("graffiti");
    }
    return out;
  }

  reset(): void {
    this.stairs = {};
    this.air = null;
    this.grind = null;
  }
}
