import { hostToken, hostTokenOk, isAdmin } from "@/lib/server/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Moderators: a host's token for the SESH (lib/server/admin.ts hostToken). */
export async function POST(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  return Response.json({ token: hostToken() }, { headers: { "cache-control": "no-store" } });
}

/** The live server: is this host's token good? */
export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return Response.json({ ok: hostTokenOk(token), name: "Host" }, { headers: { "cache-control": "no-store" } });
}
