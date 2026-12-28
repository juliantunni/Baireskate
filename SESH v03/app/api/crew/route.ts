import { parkStore } from "@/lib/server/park-db";
import { withShownNames } from "@/lib/server/names";
import { ID } from "@/lib/server/park-rules";
import { accountOf, authConfigured } from "@/lib/server/account";
import type { CrewOp } from "@/lib/crew/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const OPS = new Set<CrewOp["op"]>(["get", "create", "invite", "uninvite", "accept", "decline", "leave", "kick", "rename", "title"]);

/** Crews (lib/server/crew-rules.ts): always as yourself, signed in with Google. */
export async function POST(request: Request): Promise<Response> {
  let op: CrewOp;
  try {
    op = (await request.json()) as CrewOp;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!op || !OPS.has(op.op) || !ID.test(String(op.player ?? ""))) return Response.json({ error: "pedido inválido" }, { status: 400 });
  if (authConfigured()) {
    const account = accountOf(request);
    if (!account) return Response.json({ error: "Entrá con Google para tener crew" }, { status: 400 });
    if (account.player !== op.player) return Response.json({ error: "esa no es tu cuenta" }, { status: 400 });
  }
  try {
    return Response.json(await withShownNames(await parkStore.crew(op)), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const db = error instanceof Error && ("code" in error || /connect|ECONN|timeout/i.test(error.message));
    if (db) console.error("[crew]", error);
    return Response.json({ error: db ? "el parque no responde" : error instanceof Error ? error.message : "error" }, { status: db ? 500 : 400 });
  }
}
