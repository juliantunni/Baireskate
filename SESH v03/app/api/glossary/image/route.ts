import { IMAGE_ID } from "@/lib/glossary/clean";
import { isAdmin } from "@/lib/server/admin";
import { glossaryStore } from "@/lib/server/glossary";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const down = (error: unknown) => {
  console.error("[glossary]", error);
  return Response.json({ error: "El servidor no responde. Probá de nuevo." }, { status: 500 });
};
const MAX_BYTES = 1_500_000;

/** WebP or JPEG by its first bytes, or null. */
const typeOf = (b: Buffer): string | null => (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "image/jpeg" : null);

/** `?id=`: a dictionary picture (`&s=1`: the small one). Its id is never used again, so it's kept for good. */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const id = query.get("id") ?? "";
  if (!IMAGE_ID.test(id)) return new Response(null, { status: 404 });
  try {
    const image = await glossaryStore().image(id, query.has("s"));
    if (!image) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(image), { headers: { "content-type": typeOf(image) ?? "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, s-maxage=31536000, immutable" } });
  } catch (error) {
    return down(error);
  }
}

/** Moderators only: `{ image, small }` (base64) are kept; answers with their `id`. */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  let image: Buffer, small: Buffer;
  try {
    const body = (await request.json()) as { image?: unknown; small?: unknown };
    image = Buffer.from(String(body.image ?? ""), "base64");
    small = Buffer.from(String(body.small ?? ""), "base64");
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  if (!typeOf(image) || !typeOf(small) || image.length > MAX_BYTES || small.length > MAX_BYTES / 4) return Response.json({ error: "Esa imagen no sirve. Probá con otra." }, { status: 400 });
  try {
    return Response.json({ id: await glossaryStore().addImage(image, small) });
  } catch (error) {
    return down(error);
  }
}
