import { liveServer } from "@/lib/server/comp-verify";

/** How many are skating right now (the live server's count), for the start screen. */
export async function GET() {
  const base = liveServer();
  if (!base) return Response.json({ players: null });
  try {
    const res = await fetch(`${base}/health`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const body = (await res.json()) as { players?: unknown };
    const players = typeof body.players === "number" && Number.isFinite(body.players) ? body.players : null;
    return Response.json({ players }, { headers: { "cache-control": "public, s-maxage=10, stale-while-revalidate=20" } });
  } catch {
    return Response.json({ players: null });
  }
}
