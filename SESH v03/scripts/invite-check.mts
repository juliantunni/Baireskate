import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ParkStore } from "../lib/server/park-db";
import { INVITE_COINS, INVITE_MAX, INVITE_TRICKS } from "../lib/invite";
import { authorTag } from "../lib/server/park-rules";

/**
 * Invitations (lib/invite.ts): who counts as new, both paid once and only after a few different tricks,
 * the most that pay, and the way back from Google. npx tsx scripts/invite-check.mts
 * (INVITE_DB=<url>: on a local, throwaway Postgres instead of files; never the real one).
 */
delete process.env.DATABASE_URL;
if (process.env.INVITE_DB) {
  assert.match(process.env.INVITE_DB, /localhost|127\.0\.0\.1|host=\//, "only a local database");
  process.env.DATABASE_URL = process.env.INVITE_DB;
}
Object.assign(process.env, { GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test", AUTH_SECRET: "0123456789abcdef0123" });
process.chdir(await mkdtemp(path.join(tmpdir(), "sesh-invite-")));
const { parkStore } = (await import("../lib/server/park-db")) as { parkStore: ParkStore };
const { GET } = await import("../app/api/auth/callback/route");

const run = Math.random().toString(36).slice(2, 8);
const id = (name: string) => `p_${run}_${name}`;
const coins = async (player: string) => (await parkStore.apply({ op: "profile", player })).profile!;
const TRICKS = ["Ollie", "Kickflip", "Heelflip", "BS 50-50 Grind", "BS Boardslide", "FS 50-50 Grind"];
const land = (player: string, trick: string) =>
  parkStore.apply({ op: "combo", player, points: 100, line: { pieces: [{ n: trick, p: 100 }], s: 1 }, name: "Tito", char: "gato", session: "s-test" } as never);

// Google answers whoever `sub` says.
let sub = "";
globalThis.fetch = (async () => {
  const claims = { sub, aud: "test", iss: "https://accounts.google.com", exp: Date.now() / 1000 + 600, given_name: "Tito" };
  return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x` });
}) as typeof fetch;
/** Back from Google in a browser with these cookies: where it goes, and the player it plays as. */
async function login(who: string, cookies: Record<string, string>) {
  sub = `google-${run}-${who}`;
  const cookie = Object.entries({ sesh_oauth: "st", ...cookies }).map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await GET(new Request("http://localhost/api/auth/callback?code=c&state=st", { headers: { cookie } }));
  const set = res.headers.getSetCookie();
  const session = set.find((c) => c.startsWith("sesh_auth="))!.split(";")[0]!.slice(10);
  const { player } = JSON.parse(Buffer.from(session.split(".")[0]!, "base64url").toString()) as { player: string };
  return { to: new URL(res.headers.get("location")!), player, session, known: set.some((c) => c.startsWith("sesh_known=1")) };
}

const host = id("host");
await parkStore.apply({ op: "profile", player: host });
const by = authorTag(host);

// Someone new, with the link: nothing until the tricks land, then both, once.
const fresh = await login("ana", { sesh_device: id("ana"), sesh_invite: by });
assert.equal(fresh.to.searchParams.get("invited"), "1");
assert.ok(fresh.known);
let paid = 0;
for (const [i, trick] of TRICKS.entries()) {
  const r = await land(fresh.player, trick);
  if (r.invite) paid += 1;
  assert.equal(r.invite ?? 0, i === INVITE_TRICKS - 1 ? INVITE_COINS : 0, trick);
  assert.equal((await coins(host)).coins, i >= INVITE_TRICKS - 1 ? INVITE_COINS : 0);
}
assert.equal(paid, 1);
assert.equal((await coins(host)).invited, 1);
// The same trick over and over doesn't count.
const lazy = await login("lazy", { sesh_device: id("lazy"), sesh_invite: by });
for (let i = 0; i < 8; i++) assert.equal((await land(lazy.player, "Ollie")).invite, undefined);
console.log("ok   se pagan los dos, una vez, después de los trucos distintos");

// Who doesn't count: an account from before, a browser that has had one, yourself, a made-up code.
const back = await login("ana", { sesh_invite: by });
assert.equal(back.to.searchParams.get("invited"), null);
assert.equal((await login("alt1", { sesh_device: id("alt1"), sesh_invite: by, sesh_known: "1" })).to.searchParams.get("invited"), null);
assert.equal((await login("alt2", { sesh_device: id("alt2"), sesh_invite: by, sesh_auth: fresh.session })).to.searchParams.get("invited"), null);
const self = id("self");
await parkStore.apply({ op: "profile", player: self });
assert.equal((await login("self", { sesh_device: self, sesh_invite: authorTag(self) })).to.searchParams.get("invited"), null);
assert.equal((await login("nobody", { sesh_device: id("nobody"), sesh_invite: "0123456789abcdef" })).to.searchParams.get("invited"), null);
assert.equal((await login("junk", { sesh_device: id("junk"), sesh_invite: "'; drop" })).to.searchParams.get("invited"), null);
assert.equal(await parkStore.invite(fresh.player, by), false, "once");
console.log("ok   no cuentan cuentas viejas, navegadores con cuenta, uno mismo ni códigos inventados");

// The most that pay whoever invites (the ones who come still get theirs), landing at the same time too.
const more = await Promise.all(
  Array.from({ length: INVITE_MAX + 1 }, async (_, i) => {
    const player = id(`m${i}`);
    await parkStore.apply({ op: "profile", player });
    assert.ok(await parkStore.invite(player, by));
    for (const t of TRICKS.slice(0, INVITE_TRICKS - 1)) await land(player, t);
    return player;
  }),
);
const last = await Promise.all(more.map((p) => land(p, TRICKS[INVITE_TRICKS - 1]!)));
assert.ok(last.every((r) => r.invite === INVITE_COINS));
const end = await coins(host);
assert.deepEqual([end.invited, end.coins], [INVITE_MAX, INVITE_MAX * INVITE_COINS]);
console.log("ok   el tope");
process.exit(0);
