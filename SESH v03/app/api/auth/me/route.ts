import { accountOf, authConfigured, sessionCookie } from "@/lib/server/account";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "cache-control": "no-store" };

/** Who's logged in: their name and the player id they play as (only to themselves). */
export async function GET(request: Request): Promise<Response> {
  const account = accountOf(request);
  return Response.json({ configured: authConfigured(), account: account ? { name: account.name, player: account.player } : null }, { headers: noStore });
}

/** Log out. */
export async function DELETE(): Promise<Response> {
  return Response.json({ account: null }, { headers: { ...noStore, "set-cookie": sessionCookie(null) } });
}
