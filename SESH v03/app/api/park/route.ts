import { parkStore } from "@/lib/server/park-db";
import type { ParkOp } from "@/lib/legacy/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The park's graffiti and wear. `?since=<rev>` answers `{ rev }` alone when nothing changed. */
export async function GET(request: Request): Promise<Response> {
  const since = Number(new URL(request.url).searchParams.get("since") ?? "0");
  const snap = await parkStore.snapshot();
  if (since && since === snap.rev) return Response.json({ rev: snap.rev });
  return Response.json(snap);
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
    return Response.json(await parkStore.apply(op));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "error" }, { status: 400 });
  }
}
