import { adminConfigured, adminCookie, adminToken, checkLogin, isAdmin } from "@/lib/server/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Are you logged in as a moderator (and is there a password set at all)? */
export async function GET(request: Request): Promise<Response> {
  return Response.json({ admin: isAdmin(request), configured: adminConfigured() }, { headers: { "cache-control": "no-store" } });
}

/** Log in: `{ password }`. */
export async function POST(request: Request): Promise<Response> {
  let password = "";
  try {
    password = String(((await request.json()) as { password?: unknown }).password ?? "").slice(0, 200);
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const result = await checkLogin(request, password);
  if (result === "off") return Response.json({ error: "El acceso de moderación no está configurado (falta ADMIN_PASSWORD)." }, { status: 503 });
  if (result === "locked") return Response.json({ error: "Demasiados intentos. Probá de nuevo en 10 minutos." }, { status: 429 });
  if (result === "wrong") return Response.json({ error: "Contraseña incorrecta." }, { status: 401 });
  return Response.json({ admin: true }, { headers: { "set-cookie": adminCookie(adminToken()), "cache-control": "no-store" } });
}

/** Log out. */
export async function DELETE(): Promise<Response> {
  return Response.json({ admin: false }, { headers: { "set-cookie": adminCookie(null) } });
}
