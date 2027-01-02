import { checkOn, review } from "@/lib/server/graffiti-check";
import { flatten, pieceImage } from "@/lib/server/graffiti-image";
import { heart, penis, swastika } from "@/lib/server/graffiti-samples";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** (the last answer, for a while: anyone can open this page) */
let last: { at: number; body: unknown } | null = null;

/**
 * Previews only (an internal tool): is the automatic graffiti check on, and what does Claude make of three
 * made-up pieces (a swastika and a penis should be "bad", a heart "ok")?
 */
export async function GET(): Promise<Response> {
  if (process.env.VERCEL_ENV === "production") return new Response("no", { status: 404 });
  if (!checkOn()) return Response.json({ on: false });
  if (last && Date.now() - last.at < 10 * 60 * 1000) return Response.json(last.body);
  const results: Record<string, unknown> = {};
  for (const [name, strokes, want] of [["esvástica", swastika("p_muestra"), "bad"], ["pene", penis("p_muestra"), "bad"], ["corazón", heart("p_muestra"), "ok"]] as const) {
    try {
      const png = pieceImage(flatten(strokes, strokes[0]!)!)!;
      const r = await review(png);
      results[name] = { ...r, want, right: r.verdict === want };
    } catch (error) {
      results[name] = { error: error instanceof Error ? error.message.slice(0, 200) : "error" };
    }
  }
  last = { at: Date.now(), body: { on: true, results } };
  return Response.json(last.body);
}
