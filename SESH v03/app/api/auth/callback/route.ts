import { mergeMetrics } from "@/lib/server/metrics";
import { DEVICE_COOKIE, STATE_COOKIE, authConfigured, clearDevice, clearState, cookieOf, googleIdentity, sessionCookie } from "@/lib/server/account";
import { parkStore } from "@/lib/server/park-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Back from Google: link the account to a player id and log in, then back to the game. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const back = (result: string, cookies: string[]) => {
    const headers = new Headers({ location: new URL(`/?login=${result}`, request.url).toString(), "cache-control": "no-store" });
    for (const c of [...cookies, clearState()]) headers.append("set-cookie", c);
    return new Response(null, { status: 302, headers });
  };
  if (!authConfigured()) return back("off", []);
  const state = cookieOf(request, STATE_COOKIE);
  const code = url.searchParams.get("code");
  if (!code || !state || url.searchParams.get("state") !== state) return back("error", []);
  try {
    const { sub, name } = await googleIdentity(request, code);
    const device = cookieOf(request, DEVICE_COOKIE) ?? "";
    const player = await parkStore.link(sub, device);
    // This device's visits so far count as the account's (one player, not two).
    await mergeMetrics(device, player).catch(() => undefined);
    // What this device earned as a guest ("sin guardar") is the account's now.
    const moved = await parkStore.claimPending(device, player).catch((error: unknown) => {
      console.error("[auth] pending", error);
      return 0;
    });
    // (the game counts the login in its metrics: a guest who signed in, and with how many coins)
    return back(moved > 0 ? `ok&moved=${moved}` : "ok", [sessionCookie({ sub, player, name }), clearDevice()]);
  } catch (error) {
    console.error("[auth]", error);
    return back("error", []);
  }
}
