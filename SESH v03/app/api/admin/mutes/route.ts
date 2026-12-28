import { isAdmin } from "@/lib/server/admin";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A public tag (park-rules authorTag). */
const TAG = /^[0-9a-f]{16}$/;

/** Moderators only: who's kept out of the chat or the park now. */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  try {
    return Response.json({ mutes: await parkStore.mutes() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[admin] mutes", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}

/**
 * Moderators only: `{ tag, name?, ms, ban? }` mutes (ms null: for good; ban: out of the online park too), `{ tag, off: true }` lets them
 * back.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  let body: { tag?: unknown; name?: unknown; ms?: unknown; ban?: unknown; off?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const tag = String(body.tag ?? "");
  if (!TAG.test(tag)) return Response.json({ error: "jugador inválido" }, { status: 400 });
  try {
    if (body.off === true) {
      await parkStore.unmute(tag);
      return Response.json({ ok: true });
    }
    const ms = body.ms === null ? null : Number(body.ms);
    if (ms !== null && !(Number.isFinite(ms) && ms > 0)) return Response.json({ error: "tiempo inválido" }, { status: 400 });
    const now = Date.now();
    const name = typeof body.name === "string" ? body.name.slice(0, 40) : undefined;
    await parkStore.mute({ tag, name, at: now, until: ms === null ? null : now + ms, ban: body.ban === true || undefined });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[admin] mutes", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}
