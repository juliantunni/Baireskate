import { mergeWords, termSplitter, type GlossaryEntry, type GlossaryRow, type SplitTerms } from "./entries";

/**
 * The dictionary as it is now, in the browser: the game's words with the moderators' changes, asked for once
 * (the game's own till they arrive, or if they don't).
 */
export interface WordsView {
  list: readonly GlossaryEntry[];
  byId: ReadonlyMap<string, GlossaryEntry>;
  split: SplitTerms;
  /** Taken out by a moderator: only the editor shows them. */
  removed: readonly GlossaryEntry[];
}

const API = "/api/glossary";
export const imageUrl = (id: string, small = false) => `${API}/image?id=${id}${small ? "&s=1" : ""}`;

const viewOf = (rows: readonly GlossaryRow[]): WordsView => {
  const list = mergeWords(rows);
  return { list, byId: new Map(list.map((e) => [e.id, e])), split: termSplitter(list), removed: mergeWords(rows, true) };
};
let view = viewOf([]);
let asked = false;
const listeners = new Set<() => void>();
const set = (rows: readonly GlossaryRow[]) => {
  view = viewOf(rows);
  listeners.forEach((l) => l());
};

async function rowsFrom(res: Response): Promise<GlossaryRow[]> {
  const body = (await res.json().catch(() => ({}))) as { rows?: GlossaryRow[]; error?: string };
  if (!res.ok || !Array.isArray(body.rows)) throw new Error(res.status === 401 ? "Se venció tu sesión de admin. Entrá de nuevo en /admin (en otra pestaña) y volvé a guardar." : (body.error ?? "El servidor no responde. Probá de nuevo."));
  return body.rows;
}

const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const words = {
  get: (): WordsView => view,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  load(): void {
    if (asked) return;
    asked = true;
    void fetch(API)
      .then(rowsFrom)
      .then(set)
      .catch(() => undefined);
  },
  /** For the editor: as it is this minute, with what's under each drawing. */
  async loadToEdit(): Promise<void> {
    asked = true;
    set(await rowsFrom(await fetch(`${API}?edit=1`, { cache: "no-store" })));
  },
  async save(entry: GlossaryEntry): Promise<void> {
    set(await rowsFrom(await post(API, { op: "save", entry })));
  },
  async setRemoved(id: string, removed: boolean): Promise<void> {
    set(await rowsFrom(await post(API, { op: removed ? "remove" : "restore", id })));
  },
  /** Keeps a picture (and its small one); its id. */
  async upload(picture: HTMLCanvasElement): Promise<string> {
    const small = document.createElement("canvas");
    small.width = 320;
    small.height = Math.round((320 * picture.height) / picture.width);
    const ctx = small.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, 0, 0, small.width, small.height);
    const res = await post(`${API}/image`, { image: encode(picture), small: encode(small) });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok || !body.id) throw new Error(res.status === 401 ? "Se venció tu sesión de admin. Entrá de nuevo en /admin (en otra pestaña) y probá otra vez." : (body.error ?? "No se pudo subir la foto. Probá de nuevo."));
    return body.id;
  },
};

/** WebP, or JPEG where the browser can't write it (Safari). Base64, without the header. */
function encode(c: HTMLCanvasElement): string {
  const webp = c.toDataURL("image/webp", 0.86);
  const url = webp.startsWith("data:image/webp") ? webp : c.toDataURL("image/jpeg", 0.86);
  return url.slice(url.indexOf(",") + 1);
}
