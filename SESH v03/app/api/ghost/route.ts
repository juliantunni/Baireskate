import { GHOST_ID, cleanGhost } from "@/lib/ghost";
import { cleanName } from "@/lib/profanity.mjs";
import { accountOf, authConfigured } from "@/lib/server/account";
import { ghosts } from "@/lib/server/ghosts";
import { ID } from "@/lib/server/park-rules";
import { WORLD_H, WORLD_W } from "@/lib/skate/world";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const down = (error: unknown) => {
  console.error("[ghost]", error);
  return Response.json({ error: "El park no responde. Probá de nuevo." }, { status: 500 });
};
/** A take is well under this (JSON characters). */
const MAX_CHARS = 400_000;

/** `?id=`: a ghost, for whoever has its link. */
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!GHOST_ID.test(id)) return Response.json({ error: "Ese fantasma no existe." }, { status: 404 });
  try {
    const ghost = await ghosts().get(id);
    return ghost ? Response.json({ ghost }, { headers: { "cache-control": "no-store" } }) : Response.json({ error: "Ese fantasma ya no está." }, { status: 404 });
  } catch (error) {
    return down(error);
  }
}

/** `{ player, name, take }`: saves one, signed in with Google (its name is shown to others). */
export async function POST(request: Request): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_CHARS) return Response.json({ error: "grabación inválida" }, { status: 400 });
  type Body = { player?: unknown; name?: unknown; take?: unknown };
  let body: Body;
  try {
    body = (JSON.parse(text) ?? {}) as Body;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  const player = String(body.player ?? "");
  if (!ID.test(player)) return Response.json({ error: "pedido inválido" }, { status: 400 });
  if (authConfigured()) {
    const account = accountOf(request);
    if (!account) return Response.json({ error: "Entrá con Google para mandar tu fantasma." }, { status: 401 });
    if (account.player !== player) return Response.json({ error: "Esa no es tu cuenta." }, { status: 403 });
  }
  const take = cleanGhost(body.take, { w: WORLD_W, h: WORLD_H });
  if (!take) return Response.json({ error: "No se pudo guardar esa línea. Grabá otra." }, { status: 400 });
  const name = cleanName(String(body.name ?? "").replace(/\s+/g, " ").trim().slice(0, 16)) || "Skater";
  try {
    return Response.json({ id: await ghosts().add(player, { ...take, name }), points: take.points });
  } catch (error) {
    return down(error);
  }
}
