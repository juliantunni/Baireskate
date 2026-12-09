import { headers } from "next/headers";

/**
 * The time where the player is, from the internet rather than their device:
 * the country and time zone come from their connection (Vercel's IP lookup),
 * the time from this server's clock. Drives the park's light (lib/skate/clock.ts).
 */
const FALLBACK_ZONE = "America/Argentina/Buenos_Aires";

export async function GET() {
  const h = await headers();
  const asked = h.get("x-vercel-ip-timezone") ?? "";
  let zone = FALLBACK_ZONE;
  try {
    if (asked) {
      new Intl.DateTimeFormat("en-US", { timeZone: asked });
      zone = asked;
    }
  } catch {
    // An unknown zone: Buenos Aires.
  }
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 12);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return Response.json({ zone, country: h.get("x-vercel-ip-country") ?? null, hour, minute }, { headers: { "cache-control": "no-store" } });
}
