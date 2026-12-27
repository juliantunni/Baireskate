import { DICTIONARY } from "../skate/photo";
import { session } from "../skate/session";
import { newWordId } from "./clean";
import { GLOSSARY_IDS, type GlossaryEntry, type GlossaryPhoto } from "./entries";
import { drawMarks, type Mark } from "./marks";
import { imageUrl, words } from "./words";

/**
 * The dictionary's editor (moderators, from the pause): the word being written and the picture being drawn
 * on, kept here so they're still there after going to the park for a photo. Nothing changes for the
 * players till it's saved.
 */
export interface Draft {
  entry: GlossaryEntry;
  isNew: boolean;
  dirty: boolean;
}
/** A picture to draw on: `at` which of the word's photos it is (null: a new one), `base` its clean picture if it's kept already. */
export interface Drawing {
  image: HTMLCanvasElement;
  marks: Mark[];
  at: number | null;
  base: string | null;
}
export interface EditorView {
  open: boolean;
  draft: Draft | null;
  drawing: Drawing | null;
  /** Out riding, on the way to a photo for the word (glossary-shoot.tsx). */
  shooting: boolean;
}

let view: EditorView = { open: false, draft: null, drawing: null, shooting: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<EditorView>) => {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
};
const change = (patch: Partial<GlossaryEntry>) => {
  if (view.draft) set({ draft: { ...view.draft, dirty: true, entry: { ...view.draft.entry, ...patch } } });
};

/** An image filling the dictionary's size (what doesn't fit, cut equally off both sides). */
function fitted(image: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = DICTIONARY.w;
  c.height = DICTIONARY.h;
  const k = Math.max(c.width / w, c.height / h);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  // (a picture with see-through parts: on the drawings' sky)
  ctx.fillStyle = "#eaf3f5";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(image, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k);
  return c;
}

async function loaded(src: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return fitted(img, img.naturalWidth, img.naturalHeight);
}

export const glossaryEditor = {
  get: (): EditorView => view,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  open: () => set({ open: true }),
  close: () => set({ open: false, draft: null, drawing: null }),
  /** A word to change, or a new one. */
  edit: (entry: GlossaryEntry | null) => set({ drawing: null, draft: { isNew: !entry, dirty: false, entry: entry ?? { id: "", name: "", kind: "park", said: [], text: "" } } }),
  back: () => set({ draft: null, drawing: null }),
  change,
  /**
   * To the park for a photo of this word: you ride (the trick, the place), and photo mode from there is for it.
   * The picture comes back to be drawn on; pausing comes back without one.
   */
  shoot(): void {
    set({ shooting: true });
    session.photosFor({
      word: view.draft?.entry.name || "palabra nueva",
      shot: (image) => {
        set({ drawing: { image, marks: [], at: null, base: null } });
        session.closePhoto(true);
      },
    });
    session.resume();
  },
  /** Back in the editor, with or without the photo. */
  stopShooting(): void {
    if (!view.shooting) return;
    session.photosFor(null);
    set({ shooting: false });
  },
  /** A picture made somewhere else. */
  async bring(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      set({ drawing: { image: await loaded(url), marks: [], at: null, base: null } });
    } catch {
      throw new Error("No se pudo abrir esa imagen. Probá con un PNG o un JPG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  /** Draws on one it has already (its marks still loose). */
  async redraw(at: number): Promise<void> {
    const p = view.draft?.entry.photos?.[at];
    if (!p) return;
    const base = p.base ?? p.id;
    try {
      set({ drawing: { image: await loaded(imageUrl(base)), marks: p.marks ?? [], at, base } });
    } catch {
      throw new Error("No se pudo abrir la foto. Probá de nuevo.");
    }
  },
  dropDrawing: () => set({ drawing: null }),
  /** The picture with its drawing, kept, and into the word. */
  async finishDrawing(marks: Mark[]): Promise<void> {
    const { drawing, draft } = view;
    if (!drawing || !draft) return;
    const base = drawing.base ?? (await words.upload(drawing.image));
    let photo: GlossaryPhoto = { id: base };
    if (marks.length) {
      const c = fitted(drawing.image, drawing.image.width, drawing.image.height);
      drawMarks(c.getContext("2d")!, marks, c.width);
      photo = { id: await words.upload(c), base, marks };
    }
    const photos = [...(view.draft?.entry.photos ?? [])];
    if (drawing.at === null) photos.push(photo);
    else photos[drawing.at] = photo;
    change({ photos });
    set({ drawing: null });
  },
  async save(): Promise<void> {
    const { draft } = view;
    if (!draft) return;
    const { list, removed } = words.get();
    const id = draft.isNew ? newWordId(draft.entry.name, new Set([...GLOSSARY_IDS, ...list.map((e) => e.id), ...removed.map((e) => e.id)])) : draft.entry.id;
    await words.save({ ...draft.entry, id });
    set({ draft: null, drawing: null });
  },
};
