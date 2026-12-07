/**
 * Asks the live server (realtime/comp.mjs) who won a competition, to pay
 * prestige only to real winners. Its address is the one the game connects to
 * (NEXT_PUBLIC_SESH_SERVER_URL, wss://… → https://…); in development, the
 * local one.
 */
const COMP_ID = /^[\w-]{1,40}$/;

function liveServer(): string | null {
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

/** The prestige this player (by public tag) won in that competition, or null if they didn't win it. */
export async function verifyWin(comp: string, tag: string): Promise<number | null> {
  const base = liveServer();
  if (!base || !COMP_ID.test(comp)) return null;
  try {
    const res = await fetch(`${base}/comp/${comp}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const result = (await res.json()) as { winners?: unknown; points?: unknown };
    if (!Array.isArray(result.winners) || !result.winners.includes(tag)) return null;
    const points = Number(result.points);
    return Number.isFinite(points) && points > 0 ? points : null;
  } catch {
    return null;
  }
}
