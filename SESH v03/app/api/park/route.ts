import { parkStore } from "@/lib/server/park-db";
import { authorTag } from "@/lib/server/park-rules";
import type { ParkOp } from "@/lib/legacy/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const failure = (error: unknown, status: number) => {
  if (status >= 500) console.error("[park]", error);
  return Response.json({ error: status >= 500 ? "el parque no responde" : error instanceof Error ? error.message : "error" }, { status });
};

/**
 * `?since=<rev>&seq=<last wear mark>`: what changed since then (`{ rev }` alone when nothing did).
 * `?wear=1`: the floor's picture with the marks after it.
 * `?top=1`: this week's top 5.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  try {
    if (params.get("wear")) return Response.json(await parkStore.wearBase());
    if (params.get("top")) return Response.json(await parkStore.weekly(), { headers: { "cache-control": "no-store" } });
    const since = Math.max(0, Number(params.get("since")) || 0);
    const seq = Math.max(0, Number(params.get("seq")) || 0);
    return Response.json(await parkStore.sync(since, seq));
  } catch (error) {
    return failure(error, 500);
  }
}

/** One change: a stroke, an erase, new wear marks, a cleaning, a combo, a purchase… */
export async function POST(request: Request): Promise<Response> {
  let op: ParkOp;
  try {
    op = (await request.json()) as ParkOp;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  try {
    const result = await parkStore.apply(op);
    // Loading the profile also tells the game how others see it as an author.
    return Response.json(op.op === "profile" ? { ...result, tag: authorTag(op.player) } : result);
  } catch (error) {
    // Database trouble is the server's fault; anything else is a refused change.
    const db = error instanceof Error && ("code" in error || /connect|ECONN|timeout/i.test(error.message));
    return failure(error, db ? 500 : 400);
  }
}
