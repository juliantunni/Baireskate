import { seshIcs } from "@/lib/sesh-calendar";

export const dynamic = "force-dynamic";

/** The next meet-up as a calendar file: iPhones open it as "add to the calendar". */
export function GET(): Response {
  const body = seshIcs();
  if (!body) return new Response(null, { status: 404 });
  return new Response(body, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="sesh.ics"', "cache-control": "no-store" } });
}
