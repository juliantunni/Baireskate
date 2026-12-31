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
  /** `line`: the grind line's id (world.ts), e.g. "barra-cuadrada"; `at`: how far along it you are. */
  grind: { style: string; time: number; line?: string; at?: number } | null;
  /** Seconds since the game started (for timed objectives). */
  time: number;
  /** Riding a shell: whether it's the tube (the full pipe), and the board's up vector's height (-1: upside down). */
  shell?: { tube: boolean; upZ: number } | null;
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
  | { kind: "bank"; combo: BankedCombo; s: QuestSample }
  /** Something done on screen: the menu round the skater opened, the camera changed, a graffiti painted… */
  | { kind: "action"; action: QuestAction };

/** What the HUD reports (tracker.action). */
export type QuestAction = "menu" | "camera" | "graffiti" | "paint" | "chat" | "shop" | "boardSave" | "boardDraw" | "comp" | "photo" | "photoShot" | "photoShare" | "clip" | "clipShare";

/** A part of the HUD to make pulse while it's what you have to touch next. */
export type QuestHighlight = "skater" | "camera" | "graffiti" | "shop" | "board" | "chat" | "comp" | "photo" | "clip";

/** A spot in the park the HUD points out (a checkpoint, a landing zone): park x, y and a radius. */
export interface QuestMarker {
  x: number;
  y: number;
  r: number;
}

/**
 * A move on one of the sticks, to draw: the path the thumb follows from the
 * centre (x right, y down, -1..1); `hold` keeps it there at the end.
 */
export interface StickMove {
  /** "izq": the left stick; "der": the gesture zone on the right. */
  stick: "izq" | "der";
  /** A tap there (the path is just where). */
  tap?: boolean;
  path: readonly (readonly [number, number])[];
  hold?: boolean;
  /** What it does ("Kickflip"…), under the drawing. */
  label?: string;
}

/** How to do something: what Christian says, the keys on a keyboard, and the stick moves drawn. */
export interface Tip {
  text: string;
  moves?: readonly StickMove[];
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
  /** Where in the park it's done: the HUD's arrow points there while it's the step to do (r unused). */
  where?: QuestMarker;
  /** What to touch on screen for it (it pulses while this is the step to do). */
  highlight?: QuestHighlight;
  /** Its progress can go back (a count that a fall starts over). */
  resets?: boolean;
  /** How to do it (Christian explains it, and the HUD draws it). */
  tip?: Tip;
  update(input: QuestInput, progress: number, mem: Record<string, unknown>): number;
}

/** Who gives it (lib/quests/npc.ts). */
export type NpcId = "christian" | "rata" | "mosca" | "paloma" | "diogenes";

export interface QuestDef {
  id: string;
  giver: NpcId;
  name: string;
  description: string;
  /** What Christian says when he offers it, and when it's done. */
  offer: readonly string[];
  done: readonly string[];
  /** What the reward is, in words (the server pays it: rewards.ts). */
  rewardText: string;
  /** The reward is handed over when you talk to them again (not the moment it's done). */
  payOnTalk?: boolean;
  /** One of Diógenes' challenges of the day (daily.ts): gone at midnight, not one of the park's missions. */
  daily?: boolean;
  objectives: readonly ObjectiveDef[];
}

export type QuestStatus = "locked" | "available" | "active" | "completed";
