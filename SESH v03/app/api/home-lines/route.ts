import { cleanLine } from "@/lib/home-lines";
import { isAdmin } from "@/lib/server/admin";
import { homeLines } from "@/lib/server/home-lines";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const live = () => process.env.VERCEL_ENV === "production";
/** The recorder is an internal tool: never on the real site; on a preview, only for moderators (/admin). */
const mayEdit = (request: Request) => !live() && (process.env.NODE_ENV === "development" || isAdmin(request));
const refused = () => (live() ? Response.json({ error: "no existe" }, { status: 404 }) : Response.json({ error: "no autorizado" }, { status: 401 }));
const down = (error: unknown) => {
  console.error("[home-lines]", error);
  return Response.json({ error: "el servidor no responde" }, { status: 500 });
};

/** `?spot=`: the lines the home repeats there. Without it, the recorder's list. */
export async function GET(request: Request): Promise<Response> {
  const spot = new URL(request.url).searchParams.get("spot");
  try {
    if (spot) {
      const cache = live() ? "public, s-maxage=600, stale-while-revalidate=3600" : "no-store";
      return Response.json({ lines: await homeLines().of(spot.slice(0, 24), live()) }, { headers: { "cache-control": cache } });
    }
    if (!mayEdit(request)) return refused();
    return Response.json({ lines: await homeLines().list() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return down(error);
  }
}

/** Saves a recording. */
export async function POST(request: Request): Promise<Response> {
  if (!mayEdit(request)) return refused();
  const line = cleanLine(await request.json().catch(() => null));
  if (!line) return Response.json({ error: "grabación inválida" }, { status: 400 });
  try {
    const saved = await homeLines().add(line);
    return saved ? Response.json({ line: saved }) : Response.json({ error: "No entran más líneas: borrá alguna." }, { status: 409 });
  } catch (error) {
    return down(error);
  }
}

/** `{ id, live }`: on the real site or not. */
export async function PATCH(request: Request): Promise<Response> {
  if (!mayEdit(request)) return refused();
  const body = (await request.json().catch(() => null)) as { id?: unknown; live?: unknown } | null;
  if (typeof body?.id !== "string" || typeof body.live !== "boolean") return Response.json({ error: "pedido inválido" }, { status: 400 });
  try {
    await homeLines().setLive(body.id, body.live);
    return Response.json({ ok: true });
  } catch (error) {
    return down(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  if (!mayEdit(request)) return refused();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "pedido inválido" }, { status: 400 });
  try {
    await homeLines().remove(id);
    return Response.json({ ok: true });
  } catch (error) {
    return down(error);
  }
}
