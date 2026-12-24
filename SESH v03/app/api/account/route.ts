import { DELETE_CONFIRM } from "@/lib/legal";
import { accountOf, knownCookie, sessionCookie } from "@/lib/server/account";
import { anonymizeMetrics } from "@/lib/server/metrics";
import { ghosts } from "@/lib/server/ghosts";
import { parkStore } from "@/lib/server/park-db";
import { ID } from "@/lib/server/park-rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * "Borrar mi cuenta" (the pause menu): DELETE with `{ confirm: "BORRAR", player }`.
 *
 * Logged in: the account's player (never another one) loses its profile,
 * coins, purchases, achievements, rankings, graffiti and the link to Google,
 * and the session ends. As a guest (or without the login set up): this
 * device's id, which is the only key to it. Either way the play metrics stay
 * counted under an id that leads back to nobody. The game then wipes what this
 * browser kept (sesh-*).
 */
export async function DELETE(request: Request): Promise<Response> {
  let body: { confirm?: unknown; player?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (body.confirm !== DELETE_CONFIRM) return Response.json({ error: "falta confirmar" }, { status: 400 });
  const account = accountOf(request);
  const device = String(body.player ?? "");
  const players = new Set<string>();
  if (account) players.add(account.player);
  // Not logged in: this device's own id (with the login on, a guest's profile holds only what waits for an account).
  else if (ID.test(device)) players.add(device);
  if (players.size === 0) return Response.json({ error: "jugador inválido" }, { status: 400 });
  try {
    for (const player of players) {
      // (out of their crew first: it passes to someone else, or goes if they were alone)
      await parkStore.crew({ op: "leave", player }).catch(() => undefined);
      await parkStore.deleteAccount(player);
      await ghosts().removeOf(player);
      await anonymizeMetrics(player);
    }
  } catch (error) {
    console.error("[account] delete", error);
    return Response.json({ error: "No se pudo borrar. Probá de nuevo en un rato." }, { status: 500 });
  }
  const headers = new Headers({ "cache-control": "no-store" });
  headers.append("set-cookie", sessionCookie(null));
  if (account) headers.append("set-cookie", knownCookie());
  return Response.json({ deleted: true }, { headers });
}
