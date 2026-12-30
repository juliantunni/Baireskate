import { isAdmin } from "@/lib/server/admin";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const failed = (error: unknown) => {
  console.error("[admin] sesh photos", error);
  return Response.json({ error: "el parque no responde" }, { status: 500 });
};

/** Moderators only: the SESHes' podium Polaroids, newest first; `?photo=<id>`: that one's picture. */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  try {
    const id = new URL(request.url).searchParams.get("photo");
    if (id === null) return Response.json({ photos: await parkStore.seshPhotos() }, { headers: { "cache-control": "no-store" } });
    const photo = await parkStore.seshPhoto(id);
    if (!photo) return Response.json({ error: "no existe" }, { status: 404 });
    return new Response(new Uint8Array(Buffer.from(photo.slice(photo.indexOf(",") + 1), "base64")), {
      headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400" },
    });
  } catch (error) {
    return failed(error);
  }
}

/** Moderators only: `{ id }` deletes that one. */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  try {
    const { id } = (await request.json()) as { id?: unknown };
    if (typeof id !== "string") return Response.json({ error: "pedido inválido" }, { status: 400 });
    await parkStore.dropSeshPhoto(id);
    return Response.json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
