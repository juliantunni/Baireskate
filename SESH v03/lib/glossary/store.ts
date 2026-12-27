/**
 * The skater's dictionary (entries.ts): the word being looked up, whether the whole list is open, and the
 * place somebody asked to be taken to (the HUD's arrow points there till they arrive).
 */
export interface GlossaryPlace {
  x: number;
  y: number;
  name: string;
}
export interface GlossaryView {
  word: string | null;
  list: boolean;
  going: GlossaryPlace | null;
}

let view: GlossaryView = { word: null, list: false, going: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<GlossaryView>) => {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
};

export const glossary = {
  get: (): GlossaryView => view,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  look: (word: string | null) => set({ word }),
  openList: () => set({ list: true }),
  closeList: () => set({ list: false, word: null }),
  go: (going: GlossaryPlace | null) => set({ going }),
  target: (): GlossaryPlace | null => view.going,
  /** Where your skater is (the engine keeps it): the editor's "acá". */
  here: { x: 0, y: 0 },
};
