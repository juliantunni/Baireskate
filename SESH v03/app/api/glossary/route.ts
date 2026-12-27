import { GLOSSARY_IDS, type GlossaryRow } from "@/lib/glossary/entries";
import { WORD_ID, cleanEntry } from "@/lib/glossary/clean";
import { isAdmin } from "@/lib/server/admin";
import { glossaryStore } from "@/lib/server/glossary";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const down = (error: unknown) => {
  console.error("[glossary]", error);
  return Response.json({ error: "El servidor no responde. Probá de nuevo." }, { status: 500 });
};
const unauthorized = () => Response.json({ error: "no autorizado" }, { status: 401 });
/** A word with all its drawings is well under this (JSON characters). */
const MAX_CHARS = 1_500_000;

/** For everyone: without the words taken out, nor what's under each drawing. */
const plain = (rows: GlossaryRow[]): GlossaryRow[] =>
  rows.flatMap((r) => {
    if (r.removed) return GLOSSARY_IDS.has(r.id) ? [{ id: r.id, data: null, removed: true }] : [];
    return [{ ...r, data: r.data && { ...r.data, ...(r.data.photos ? { photos: r.data.photos.map((p) => ({ id: p.id })) } : {}) } }];
  });

/** The moderators' changes to the dictionary; `?edit=1` (moderators): all there is, to edit it. */
export async function GET(request: Request): Promise<Response> {
  const edit = new URL(request.url).searchParams.has("edit");
  if (edit && !isAdmin(request)) return unauthorized();
  try {
    const rows = await glossaryStore().rows();
    return edit
      ? Response.json({ rows }, { headers: { "cache-control": "no-store" } })
      : Response.json({ rows: plain(rows) }, { headers: { "cache-control": "public, max-age=0, s-maxage=30, stale-while-revalidate=300" } });
  } catch (error) {
    return down(error);
  }
}

/** Moderators only: `{ op: "save", entry }`, or `{ op: "remove" | "restore", id }`. Answers with how it's left. */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return unauthorized();
  const text = await request.text();
  if (text.length > MAX_CHARS) return Response.json({ error: "Son demasiados dibujos. Borrá alguno y guardá de nuevo." }, { status: 400 });
  let body: { op?: unknown; entry?: unknown; id?: unknown };
  try {
    body = (JSON.parse(text) ?? {}) as typeof body;
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  try {
    const store = glossaryStore();
    if (body.op === "save") {
      const entry = cleanEntry(body.entry);
      if (!entry) return Response.json({ error: "Faltan la palabra o la explicación." }, { status: 400 });
      await store.save(entry);
    } else if (body.op === "remove" || body.op === "restore") {
      const id = String(body.id ?? "");
      if (!WORD_ID.test(id)) return Response.json({ error: "pedido inválido" }, { status: 400 });
      await store.setRemoved(id, body.op === "remove");
    } else return Response.json({ error: "pedido inválido" }, { status: 400 });
    return Response.json({ rows: await store.rows() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return down(error);
  }
}
