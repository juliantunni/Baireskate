import { mergeMetrics } from "@/lib/server/metrics";
import { DEVICE_COOKIE, KNOWN_COOKIE, STATE_COOKIE, accountOf, authConfigured, clearDevice, clearInvite, clearState, cookieOf, googleIdentity, knownCookie, sessionCookie } from "@/lib/server/account";
import { INVITE_COOKIE } from "@/lib/invite";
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
    const { player, fresh } = await parkStore.link(sub, device);
    // This device's visits so far count as the account's (one player, not two).
    await mergeMetrics(device, player).catch(() => undefined);
    // What this device earned as a guest ("sin guardar") is the account's now.
    const moved = await parkStore.claimPending(device, player).catch((error: unknown) => {
      console.error("[auth] pending", error);
      return 0;
    });
    // Someone new, sent by a friend: both get coins once they've skated a little (lib/invite.ts).
    const by = cookieOf(request, INVITE_COOKIE) ?? "";
    const newHere = fresh && !cookieOf(request, KNOWN_COOKIE) && !accountOf(request);
    const invited = by && newHere
      ? await parkStore.invite(player, by).catch((error: unknown) => {
          console.error("[auth] invite", error);
          return false;
        })
      : false;
    // (the game counts the login in its metrics: a guest who signed in, and with how many coins)
    return back(`ok${moved > 0 ? `&moved=${moved}` : ""}${invited ? "&invited=1" : ""}`, [sessionCookie({ sub, player, name }), knownCookie(), clearDevice(), clearInvite()]);
  } catch (error) {
    console.error("[auth]", error);
    return back("error", []);
  }
}
