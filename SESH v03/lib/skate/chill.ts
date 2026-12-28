/**
 * "Modo chill" (pause menu, Julián 25-dic): no combo nitro and a lower top speed (PHYS.chillSpeed), for more controlled lines. Off unless turned
 * on (kept on this device).
 */
const KEY = "sesh:chill";
let on = false;
if (typeof window !== "undefined") {
  try {
    on = window.localStorage.getItem(KEY) === "1";
  } catch {
    // Off.
  }
}
/** The mode picked in the pause (MODO NITRO / MODO CHILL, Julián 28-dic), for its notice once back in the park. */
let picked: "nitro" | "chill" | null = null;
const listeners = new Set<() => void>();

export const chill = {
  on: (): boolean => on,
  set(value: boolean): void {
    on = value;
    try {
      window.localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      // For this visit only.
    }
    listeners.forEach((l) => l());
  },
  /** From the pause's two buttons: the mode, and its notice on resuming. */
  pick(mode: "nitro" | "chill"): void {
    picked = mode;
    chill.set(mode === "chill");
  },
  picked: (): "nitro" | "chill" | null => picked,
  /** Its notice was shown. */
  told(): void {
    picked = null;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
