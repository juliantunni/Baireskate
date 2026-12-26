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
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
