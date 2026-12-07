import { isAdmin } from "@/lib/server/admin";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Moderators only: erase these graffiti (`{ ids }`), whoever painted them. */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  let ids: string[] = [];
  try {
    const body = (await request.json()) as { ids?: unknown };
    ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  try {
    const result = await parkStore.moderate(ids);
    console.log(`[admin] ${result.erased} graffiti erased`);
    return Response.json(result);
  } catch (error) {
    console.error("[admin]", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}
