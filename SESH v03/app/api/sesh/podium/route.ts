import { liveServer } from "@/lib/server/comp-verify";
import { withShownNames } from "@/lib/server/names";
import { parkStore, type SeshPhoto } from "@/lib/server/park-db";
import { ID, authorTag } from "@/lib/server/park-rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SESH_ID = /^[\w-]{1,40}$/;
const JPEG = "data:image/jpeg;base64,";
/** Characters of its data URL (some 700 KB of picture; they come at about 200). */
const MAX_PHOTO = 1_000_000;

const no = (error: string, status = 400) => Response.json({ error }, { status });

/**
 * A SESH's podium Polaroid, taken in the game of one of its three (lib/multiplayer/sesh-podium.ts): kept for /admin. The live server
 * says who was on it and who may send it (realtime/sesh.mjs); only the first one stays.
 */
export async function POST(request: Request): Promise<Response> {
  let body: { id?: unknown; player?: unknown; photo?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return no("JSON inválido");
  }
  const { id, player, photo } = body;
  if (typeof id !== "string" || !SESH_ID.test(id) || typeof player !== "string" || !ID.test(player)) return no("pedido inválido");
  if (typeof photo !== "string" || !photo.startsWith(JPEG) || photo.length > MAX_PHOTO || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.slice(JPEG.length))) return no("foto inválida");
  const bytes = Buffer.from(photo.slice(JPEG.length, JPEG.length + 8), "base64");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return no("foto inválida");
  const base = liveServer();
  if (!base) return no("sin server", 404);
  let podium: { at?: unknown; top?: unknown; takers?: unknown };
  try {
    const res = await fetch(`${base}/sesh/${id}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return no("esa sesh no existe", 404);
    podium = (await res.json()) as typeof podium;
  } catch {
    return no("el server no responde", 502);
  }
  if (!Array.isArray(podium.takers) || !podium.takers.includes(authorTag(player)) || !Array.isArray(podium.top)) return no("esa foto no es tuya", 403);
  const top = (podium.top as SeshPhoto["top"]).map((r) => ({ place: Number(r.place), tag: String(r.tag), name: String(r.name), best: Number(r.best) }));
  try {
    await parkStore.addSeshPhoto(await withShownNames({ id, at: Number(podium.at) || Date.now(), top, photo }));
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[sesh] podium", error);
    return no("el parque no responde", 500);
  }
}
