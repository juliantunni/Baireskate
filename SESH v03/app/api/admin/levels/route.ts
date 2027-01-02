import { isAdmin } from "@/lib/server/admin";
import { LevelError, levels, makeLevel } from "@/lib/server/levels";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const no = () => Response.json({ error: "no autorizado" }, { status: 401 });
const failed = (error: unknown) => {
  if (error instanceof LevelError) return Response.json({ error: error.message }, { status: 400 });
  console.error("[admin] levels", error);
  return Response.json({ error: "No se pudo hablar con la base de datos. Probá de nuevo." }, { status: 500 });
};

/** Moderators only: the levels, newest first; `?id=<id>&file=park|glb`: one's file. */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return no();
  try {
    const q = new URL(request.url).searchParams;
    const id = q.get("id");
    if (id === null) return Response.json({ levels: await levels().list() }, { headers: { "cache-control": "no-store" } });
    const level = await levels().get(id);
    const glb = q.get("file") === "glb";
    if (!level || (glb && !level.glb)) return Response.json({ error: "Ese nivel no existe." }, { status: 404 });
    return new Response(glb ? new Uint8Array(Buffer.from(level.glb!, "base64")) : level.park, {
      headers: { "content-type": glb ? "model/gltf-binary" : "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  } catch (error) {
    return failed(error);
  }
}

/** Moderators only: a form with the exported `park` (.park.json) and its `glb`. */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return no();
  try {
    const form = await request.formData().catch(() => null);
    const park = form?.get("park");
    const glb = form?.get("glb");
    if (!(park instanceof Blob)) return Response.json({ error: "Falta el archivo .park.json." }, { status: 400 });
    const level = makeLevel(await park.text(), glb instanceof Blob ? new Uint8Array(await glb.arrayBuffer()) : null);
    await levels().put(level);
    return Response.json({ id: level.id });
  } catch (error) {
    return failed(error);
  }
}

/** Moderators only: `?id=<id>` is deleted. */
export async function DELETE(request: Request): Promise<Response> {
  if (!isAdmin(request)) return no();
  try {
    await levels().drop(new URL(request.url).searchParams.get("id") ?? "");
    return Response.json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
