import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * For the live server (realtime/server.mjs, asked every minute): the public tags kept out of the chat now, and those out of the park
 * (`ban`), with when it was done (its IP fallback for guests lasts a day from then). Only opaque tags: no names, no reasons.
 */
export async function GET(): Promise<Response> {
  try {
    const mutes = (await parkStore.mutes()).map((m) => ({ tag: m.tag, at: m.at, until: m.until, ban: m.ban === true }));
    // Names moderators gave players (/admin): the live server shows them in place of their own.
    const names = (await parkStore.renames()).map((r) => ({ tag: r.tag, name: r.name }));
    return Response.json({ mutes, names }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[mutes]", error);
    return Response.json({ error: "el parque no responde" }, { status: 500 });
  }
}
