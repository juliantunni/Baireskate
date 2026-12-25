/**
 * The board by the entrance with the park's fixed meet-ups (lib/weekly.ts): whether you're next to it and
 * whether you're reading it.
 */
export interface SeshBoardView {
  near: boolean;
  open: boolean;
}

/** Where it stands and which way it faces (the entrance, where everybody starts), and its height. */
export const SESH_BOARD = { x: 1190, y: 178, heading: 0.49, height: 14 } as const;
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
