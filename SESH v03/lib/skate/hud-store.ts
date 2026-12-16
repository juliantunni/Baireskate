import { SESSION_SECONDS } from "./constants";
import type { Stance } from "./input";
import type { LineReport } from "./line";

/**
 * "graffiti": the game stands still while you paint the park. "watching": spectating, no skater of your own.
 * "photo": the game stands still and the camera is yours, to take a photo (photo.ts).
 */
export type Phase = "intro" | "playing" | "paused" | "over" | "graffiti" | "watching" | "photo";

export interface ComboView {
  names: readonly string[];
  base: number;
  multiplier: number;
}

export interface HudSnapshot {
  phase: Phase;
  timeLeft: number;
  score: number;
  combo: ComboView | null;
  /** Last banked line; `id` changes so the UI can replay its pop-in. */
  banked: { points: number; id: number; names: readonly string[]; base: number; multiplier: number; line?: LineReport } | null;
  /** The last fall: why, and the points of the combo it lost (0 if there was none). */
  bail: { text: string; id: number; lost?: number } | null;
  /** A short message over the park (e.g. why graffiti needs an account); `id` changes to show it again. */
  notice?: { text: string; id: number } | null;
  bestLine: number;
  /** The best combo of the session in detail: its tricks, base points, multiplier and total. */
  bestCombo: { names: readonly string[]; base: number; multiplier: number; points: number } | null;
  /** Clean landings that carried at least one trick, for the results screen. */
  landedTricks: number;
  /** On a rail/ledge right now: the HUD shows how to balance. */
  grinding: boolean;
  /** In a manual: the HUD shows how to balance it. */
  manualing: boolean;
  /** O/N button state and switch stance, shown on the button. */
  stance: Stance;
  /** Off the board, walking. */
  onFoot?: boolean;
  switchStance: boolean;
}

const INITIAL: HudSnapshot = {
  phase: "intro",
  timeLeft: SESSION_SECONDS,
  score: 0,
  combo: null,
  banked: null,
  bail: null,
  bestLine: 0,
  bestCombo: null,
  landedTricks: 0,
  grinding: false,
  manualing: false,
  stance: "ollie",
  switchStance: false,
};

/** Tiny external store between the Pixi loop and the React HUD (useSyncExternalStore). */
class HudStore {
  private snapshot: HudSnapshot = INITIAL;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): HudSnapshot => this.snapshot;

  getServerSnapshot = (): HudSnapshot => INITIAL;

  update(patch: Partial<HudSnapshot>): void {
    let changed = false;
    for (const key of Object.keys(patch) as (keyof HudSnapshot)[]) {
      if (this.snapshot[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  reset(phase: Phase): void {
    this.snapshot = { ...INITIAL, phase };
    this.listeners.forEach((listener) => listener());
  }
}

export const hud = new HudStore();
