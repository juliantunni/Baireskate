/**
 * Where you are in the park (or where the spectator camera is), for the
 * coordinates readout in the HUD: to point at a spot (a visual glitch, say).
 * The engine updates it a few times a second.
 */
export interface Where {
  x: number;
  y: number;
  z: number;
}

let where: Where = { x: 0, y: 0, z: 0 };
const listeners = new Set<() => void>();

export const whereStore = {
  get: (): Where => where,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set(x: number, y: number, z: number): void {
    const next = { x: Math.round(x), y: Math.round(y), z: Math.round(z) };
    if (next.x === where.x && next.y === where.y && next.z === where.z) return;
    where = next;
    listeners.forEach((l) => l());
  },
};
