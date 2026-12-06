import type { SkateEvent, SkaterMode } from "../skate/physics";

/** The skater right now, as quests see it (park coordinates: x, y on the plan, z up). */
export interface QuestSample {
  x: number;
  y: number;
  z: number;
  speed: number;
  heading: number;
  mode: SkaterMode;
  braking: boolean;
  manual: { nose: boolean; time: number } | null;
  grind: { style: string; time: number } | null;
  /** Seconds since the game started (for timed objectives). */
  time: number;
}

/** A combo that was banked (landed and rolled away clean). */
export interface BankedCombo {
  names: readonly string[];
  base: number;
  multiplier: number;
  points: number;
}

/** What happened, as the quest tracker is told: every physics step, every game event, every banked combo. */
export type QuestInput =
  | { kind: "step"; s: QuestSample; dt: number }
  | { kind: "event"; e: SkateEvent; s: QuestSample }
  | { kind: "bank"; combo: BankedCombo; s: QuestSample };

/** A spot in the park the HUD points out (a checkpoint, a landing zone): park x, y and a radius. */
export interface QuestMarker {
  x: number;
  y: number;
  r: number;
}

/**
 * One thing to do. `update` sees everything that happens while its quest is
 * active and returns the new progress (0..goal); `mem` is its scratch space for
 * the session (not saved: only the progress is). Objectives of a quest run side
 * by side, in any order.
 */
export interface ObjectiveDef {
  id: string;
  label: string;
  goal: number;
  /** How progress reads in the HUD ("2/3", "1,4 s"…); default "n/goal" (hidden when goal is 1). */
  format?: (progress: number) => string;
  markers?: readonly QuestMarker[];
  update(input: QuestInput, progress: number, mem: Record<string, unknown>): number;
}

export interface QuestDef {
  id: string;
  name: string;
  description: string;
  /** What the Profe says when he offers it, and when it's done. */
  offer: readonly string[];
  done: readonly string[];
  /** What the reward is, in words (the server pays it: rewards.ts). */
  rewardText: string;
  objectives: readonly ObjectiveDef[];
}

export type QuestStatus = "locked" | "available" | "active" | "completed";
