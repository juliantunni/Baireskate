/**
 * Asks the live server (realtime/comp.mjs) who won a competition, to pay
 * prestige only to real winners. Its address is the one the game connects to
 * (NEXT_PUBLIC_SESH_SERVER_URL, wss://… → https://…); in development, the
 * local one.
 */
const COMP_ID = /^[\w-]{1,40}$/;

export function liveServer(): string | null {
  const configured = process.env.NEXT_PUBLIC_SESH_SERVER_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      url.protocol = url.protocol === "ws:" ? "http:" : "https:";
      return url.origin;
    } catch {
      return null;
    }
  }
  return process.env.NODE_ENV === "development" ? "http://127.0.0.1:2567" : null;
}

/** The prestige this player (by public tag) earned in that competition (and its mode), or null if none. */
export async function verifyWin(comp: string, tag: string): Promise<{ points: number; mode: string | null } | null> {
  const base = liveServer();
  if (!base || !COMP_ID.test(comp)) return null;
  try {
    const res = await fetch(`${base}/comp/${comp}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const result = (await res.json()) as { winners?: unknown; points?: unknown; awards?: unknown; mode?: unknown };
    const mode = typeof result.mode === "string" ? result.mode : null;
    // Each player's own prestige (mancha zombi pays by zombies left and humans turned)…
    if (result.awards && typeof result.awards === "object") {
      const points = Number((result.awards as Record<string, unknown>)[tag]);
      return Number.isFinite(points) && points > 0 ? { points, mode } : null;
    }
    // …or (an older live server) the same for every winner.
    if (!Array.isArray(result.winners) || !result.winners.includes(tag)) return null;
    const points = Number(result.points);
    return Number.isFinite(points) && points > 0 ? { points, mode } : null;
  } catch {
    return null;
  }
}
