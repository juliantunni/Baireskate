import { inputDevice } from "./input-device";

/**
 * The phone's buzz with what the board does (Android; iPhones don't let a page do it): only while you play
 * with your fingers, and only yours. On unless turned off in the pause (kept on this device).
 */
export type Buzz = "pop" | "land" | "clean" | "hard" | "grind" | "bail" | "combo" | "bigCombo";

/** Milliseconds on, off, on… Short: a motor takes some 10 ms to be felt at all. */
const PATTERNS: Record<Buzz, number[]> = {
  pop: [12],
  land: [18],
  // (two quick ones: "clack-clack", all four wheels at once)
  clean: [16, 35, 24],
  hard: [45],
  grind: [28],
  bail: [70, 40, 40],
  combo: [20, 45, 30],
  bigCombo: [25, 40, 25, 40, 60],
};
/** The ones a smaller one coming right after doesn't cut short (each buzz replaces the last). */
const RANK: Record<Buzz, number> = { pop: 1, land: 1, grind: 1, clean: 2, hard: 2, combo: 3, bigCombo: 4, bail: 5 };

const KEY = "sesh:haptics-off";
let off = false;
if (typeof window !== "undefined") {
  try {
    off = window.localStorage.getItem(KEY) === "1";
  } catch {
    // On.
  }
}
const listeners = new Set<() => void>();
let busy = { until: 0, rank: 0 };

export const haptics = {
  /** A phone or tablet whose browser can buzz (computers say they can, and do nothing). */
  supported(): boolean {
    return typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && window.matchMedia("(pointer: coarse)").matches;
  },
  on: (): boolean => !off,
  set(on: boolean): void {
    off = !on;
    try {
      window.localStorage.setItem(KEY, off ? "1" : "0");
    } catch {
      // For this visit only.
    }
    if (on) haptics.play("clean");
    else if (haptics.supported()) navigator.vibrate(0);
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  play(what: Buzz): void {
    if (off || !haptics.supported() || inputDevice.get() !== "touch") return;
    const now = performance.now();
    if (now < busy.until && RANK[what] < busy.rank) return;
    const pattern = PATTERNS[what];
    busy = { until: now + pattern.reduce((a, b) => a + b, 0), rank: RANK[what] };
    navigator.vibrate(pattern);
  },
};
