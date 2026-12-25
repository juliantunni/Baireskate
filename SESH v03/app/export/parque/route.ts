import type { GraffitiStroke, ParkSync, WearBase } from "@/lib/legacy/types";

/**
 * The park as it is right now in production (its graffiti and the floor's marks), for the export to
 * Blender (/export): the browser can't ask another site for it. Only reads what the game itself gets.
 * Not in production, like the rest of /export.
 */
export const dynamic = "force-dynamic";
const PARK = "https://seshplay.com/api/park";
/** A big park arrives in parts: at most this many. */
const MAX_PARTS = 60;

export async function GET(): Promise<Response> {
  if (process.env.VERCEL_ENV === "production") return new Response(null, { status: 404 });
  const ask = async <T,>(query: string): Promise<T> => {
    const res = await fetch(`${PARK}?${query}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`el parque respondió ${res.status}`);
    return (await res.json()) as T;
  };
  try {
    const wear = await ask<WearBase>("wear=1");
    const seq = Math.max(wear.marks.at(-1)?.seq ?? 0, wear.upto);
    const strokes = new Map<string, GraffitiStroke>();
    let rev = 0;
    for (let part = 0; ; part++) {
      if (part >= MAX_PARTS) throw new Error("el parque no termina de llegar");
      const sync = await ask<ParkSync | { rev: number }>(`since=${rev}&seq=${rev ? seq : 0}`);
      rev = sync.rev;
      if (!("strokes" in sync)) break;
      for (const k of sync.strokes) strokes.set(k.id, k);
      if (Array.isArray(sync.erased)) for (const id of sync.erased) strokes.delete(id);
      if (!sync.more) break;
    }
    return Response.json({ strokes: [...strokes.values()], wear });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 502 });
  }
}
