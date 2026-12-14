import { isAdmin } from "@/lib/server/admin";
import { cleanEvent, metricsSummary, recordEvent } from "@/lib/server/metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** One anonymous event from the game: `{ player, kind, data? }`. */
export async function POST(request: Request): Promise<Response> {
  let body: unknown = null;
  try {
    body = JSON.parse((await request.text()).slice(0, 2000));
  } catch {
    return new Response(null, { status: 400 });
  }
  // Robots and automated browsers aren't players (the game skips them too; this catches the rest).
  if (/bot|crawl|spider|headless|lighthouse|preview/i.test(request.headers.get("user-agent") ?? "")) {
    return new Response(null, { status: 204 });
  }
  const event = cleanEvent(body);
  if (!event) return new Response(null, { status: 400 });
  try {
    await recordEvent(event);
  } catch {
    // Metrics never get in the way of playing.
  }
  return new Response(null, { status: 204 });
}

/** The summary for the admin page (`?env=preview` to look at the preview's own numbers). */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request)) return Response.json({ error: "no" }, { status: 401 });
  const env = new URL(request.url).searchParams.get("env") ?? "production";
  if (!["production", "preview", "development"].includes(env)) return Response.json({ error: "env" }, { status: 400 });
  const summary = await metricsSummary(env);
  return Response.json({ summary }, { headers: { "cache-control": "no-store" } });
}
