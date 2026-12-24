import { accountOf, authConfigured, knownCookie, sessionCookie } from "@/lib/server/account";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "cache-control": "no-store" };

/** Who's logged in: their name and the player id they play as (only to themselves). */
export async function GET(request: Request): Promise<Response> {
  const account = accountOf(request);
  return Response.json({ configured: authConfigured(), account: account ? { name: account.name, player: account.player } : null }, { headers: noStore });
}

/** Log out. */
export async function DELETE(request: Request): Promise<Response> {
  const headers = new Headers(noStore);
  headers.append("set-cookie", sessionCookie(null));
  // (signed in since before the mark existed)
  if (accountOf(request)) headers.append("set-cookie", knownCookie());
  return Response.json({ account: null }, { headers });
}
