import { hasMetricsToken, isAdmin } from "@/lib/server/admin";
import { parkStore } from "@/lib/server/park-db";
import { METRIC_KINDS, cleanEvent, metricsSummary, recentEvents, recordEvent, type MetricKind } from "@/lib/server/metrics";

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

/**
 * The summary for the admin page (`?env=preview` to look at the preview's own numbers), with the
 * reports waiting for the moderators. Also read-only with `Authorization: Bearer <METRICS_TOKEN>`.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isAdmin(request) && !hasMetricsToken(request)) return Response.json({ error: "no" }, { status: 401 });
  const env = new URL(request.url).searchParams.get("env") ?? "production";
  if (!["production", "preview", "development"].includes(env)) return Response.json({ error: "env" }, { status: 400 });
  // ?events=<kind>&days=N: that kind's raw events (the data each one carried), for a closer look.
  const kind = new URL(request.url).searchParams.get("events");
  if (kind) {
    if (!(METRIC_KINDS as readonly string[]).includes(kind)) return Response.json({ error: "kind" }, { status: 400 });
    const days = Math.min(14, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || 2));
    return Response.json({ events: await recentEvents(env, kind as MetricKind, days) }, { headers: { "cache-control": "no-store" } });
  }
  const [summary, waiting] = await Promise.all([metricsSummary(env), parkStore.reports().catch(() => null)]);
  const reports = waiting
    ? {
        pending: waiting.length,
        byKind: { chat: waiting.filter((r) => r.kind === "chat").length, graffiti: waiting.filter((r) => r.kind === "graffiti").length },
        latest: waiting.slice(0, 10).map((r) => ({ kind: r.kind, name: r.name ?? "", text: r.text ?? "", at: r.at })),
      }
    : null;
  return Response.json({ summary, reports }, { headers: { "cache-control": "no-store" } });
}
