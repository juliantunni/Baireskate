/**
 * Where you are in the park, for the moderators' coordinates readout and teleporter (components/sesh/where-admin.tsx, Julián 30-dic):
 * to point at a spot, and to go straight to one. The engine updates it a few times a second and takes the trips asked for.
 */
export interface Where {
  x: number;
  y: number;
  z: number;
}

let where: Where = { x: 0, y: 0, z: 0 };
let trip: { x: number; y: number; z?: number; heading?: number } | null = null;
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
  /** Go there (z left out: on the ground; heading left out: as you were); the engine takes it on its next frame. */
  go(x: number, y: number, z?: number, heading?: number): void {
    trip = { x, y, ...(z === undefined ? {} : { z }), ...(heading === undefined ? {} : { heading }) };
  },
  /** The trip asked for, once. */
  takeTrip(): { x: number; y: number; z?: number; heading?: number } | null {
    const t = trip;
    trip = null;
    return t;
  },
};
