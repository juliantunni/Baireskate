import { authConfigured, googleRedirect } from "@/lib/server/account";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** "Entrar con Google": off to Google's account picker (lib/server/account.ts). */
export async function GET(request: Request): Promise<Response> {
  if (!authConfigured()) return Response.redirect(new URL("/?login=off", request.url), 302);
  const { url, cookie } = googleRedirect(request);
  return new Response(null, { status: 302, headers: { location: url, "set-cookie": cookie, "cache-control": "no-store" } });
}
