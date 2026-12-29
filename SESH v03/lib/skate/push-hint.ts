/** "Tocá para avanzar" is on the trick zone: a trick's drawing, which goes in the same place, waits its turn. */
let on = false;
const listeners = new Set<() => void>();

export const pushHint = {
  get: (): boolean => on,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set(next: boolean): void {
    if (next === on) return;
    on = next;
    listeners.forEach((l) => l());
  },
};
