import { cleanName } from "@/lib/profanity.mjs";
import { isAdmin } from "@/lib/server/admin";
import { forgetForcedNames } from "@/lib/server/names";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A public tag (park-rules authorTag). */
const TAG = /^[0-9a-f]{16}$/;
/** Same limit as a player's own name (lib/skate/prefs NAME_MAX). */
const NAME_MAX = 16;

/** Moderators only: the names given to players in place of their own. */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  try {
    return Response.json({ renames: await parkStore.renames() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[admin] renames", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}

/**
 * Moderators only: `{ tag, name, was? }` gives that player a name everyone sees (the ranking, crews,
 * the park within a minute; they're told), `{ tag, off: true }` gives them their own back.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  let body: { tag?: unknown; name?: unknown; was?: unknown; off?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const tag = String(body.tag ?? "");
  if (!TAG.test(tag)) return Response.json({ error: "jugador inválido" }, { status: 400 });
  try {
    if (body.off === true) {
      await parkStore.rename(tag, null);
    } else {
      const name = String(body.name ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
      if (!name) return Response.json({ error: "Poné un nombre" }, { status: 400 });
      if (!cleanName(name)) return Response.json({ error: "Ese nombre tampoco va" }, { status: 400 });
      const was = typeof body.was === "string" ? body.was.slice(0, 40) : undefined;
      await parkStore.rename(tag, { tag, name, ...(was ? { was } : {}), at: Date.now() });
    }
    forgetForcedNames();
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[admin] renames", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}
