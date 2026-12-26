import { ENTREPISOS, OBSTACLES } from "./skate/world";

/**
 * The cardboard sign with the park's next meet-up, tied to the railing where the entrepiso's stairs land, seen from the
 * entrance (lib/weekly.ts): whether you're next to it and
 * whether you're reading it.
 */
export interface SeshBoardView {
  near: boolean;
  open: boolean;
}

/** Where it hangs: the outer side of the block the stairs land on, over its edge (it moves with the block). */
function place() {
  const block = OBSTACLES.find((o) => o.id === "entrepiso-landing");
  const { x1, y0, y1, h } = block?.kind === "box" ? block : { x1: 1230, y0: 238, y1: 268, h: 12 };
  const handrail = ENTREPISOS[0]?.rails.find((r) => r.kind === "railing" && r.ax === x1 && r.bx === x1);
  const middle = h + 0.6;
  return {
    x: x1 + 0.95,
    y: (y0 + y1) / 2,
    heading: 0,
    width: 16,
    tall: 10,
    /** Its middle over the floor, and the handrail it's tied to over its middle. */
    middle,
    rail: h + (handrail?.h ?? 15.75) - middle,
    /** Where its bubble floats: over the railing, clear of the label of whoever sits beside the block. */
    height: middle + 13,
  };
}
export const SESH_BOARD = place();
/** Close enough to read it, and how far its "!" shows. */
export const SESH_BOARD_RANGE = 24;
export const SESH_BOARD_SEEN = 220;

let view: SeshBoardView = { near: false, open: false };
const listeners = new Set<() => void>();
const set = (next: SeshBoardView) => {
  if (next.near === view.near && next.open === view.open) return;
  view = next;
  listeners.forEach((l) => l());
};

export const seshBoard = {
  get: (): SeshBoardView => view,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setNear: (near: boolean) => set({ ...view, near }),
  open: () => set({ ...view, open: true }),
  close: () => set({ ...view, open: false }),
};
