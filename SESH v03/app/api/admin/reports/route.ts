import { isAdmin } from "@/lib/server/admin";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Moderators only: the reports waiting, newest first. */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  try {
    return Response.json({ reports: await parkStore.reports() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[admin] reports", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}

/** Moderators only: done with these reports (`{ ids }`). */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  let ids: number[] = [];
  try {
    const body = (await request.json()) as { ids?: unknown };
    ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n)).slice(0, 500) : [];
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  try {
    await parkStore.dismissReports(ids);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[admin] reports", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}
