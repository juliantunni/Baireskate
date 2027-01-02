/**
 * /admin's levels, headless: who can get at them, and what's let in. `npx tsx scripts/levels-check.mts`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
delete process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = "una-clave-larga";
const was = process.cwd();
const file = (name: string) => readFileSync(join(was, "scripts", "fixtures", name));
const park = file("demo-nandu.park.json");
const glb = file("demo-nandu.glb");
const tmp = mkdtempSync(join(tmpdir(), "levels-"));
process.chdir(tmp);
const { GET, POST, DELETE } = await import("../app/api/admin/levels/route.ts");
const { ADMIN_COOKIE, adminToken } = await import("../lib/server/admin.ts");
const { LEVEL_MAX_BYTES } = await import("../lib/server/levels.ts");

let failures = 0;
const check = async (label: string, fn: () => Promise<void>) => {
  try {
    await fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};
const cookie = `${ADMIN_COOKIE}=${adminToken()}`;
const ask = (query = "", init: RequestInit = {}, who: string | null = cookie) => new Request(`http://x/api/admin/levels${query}`, { ...init, headers: who ? { cookie: who } : {} });
const form = (p: BlobPart | null, g: BlobPart | null = null) => {
  const f = new FormData();
  if (p !== null) f.set("park", new Blob([p]), "a.park.json");
  if (g !== null) f.set("glb", new Blob([g]), "a.glb");
  return f;
};
const post = async (...files: Parameters<typeof form>) => {
  const res = await POST(ask("", { method: "POST", body: form(...files) }));
  return { status: res.status, ...((await res.json()) as { id?: string; error?: string }) };
};
const list = async () => ((await (await GET(ask())).json()) as { levels: { id: string; name: string; width: number }[] }).levels;

await check("nobody without the moderators' session gets in, to look, upload or delete", async () => {
  for (const who of [null, `${ADMIN_COOKIE}=99999999999.abc`]) {
    assert.equal((await GET(ask("", {}, who))).status, 401);
    assert.equal((await GET(ask("?id=demo-nandu&file=park", {}, who))).status, 401);
    assert.equal((await POST(ask("", { method: "POST", body: form(park, glb) }, who))).status, 401);
    assert.equal((await DELETE(ask("?id=demo-nandu", { method: "DELETE" }, who))).status, 401);
  }
  assert.deepEqual(await list(), []);
});
await check("what goes up comes back the same, and again takes its place", async () => {
  assert.equal((await post(park, glb)).id, "demo-nandu");
  assert.equal((await post(park, glb)).status, 200);
  const all = await list();
  assert.deepEqual(all.map((l) => [l.id, l.name, l.width]), [["demo-nandu", "Demo Ñandú", 50]]);
  assert.ok(Buffer.from(await (await GET(ask("?id=demo-nandu&file=park"))).arrayBuffer()).equals(park));
  assert.ok(Buffer.from(await (await GET(ask("?id=demo-nandu&file=glb"))).arrayBuffer()).equals(glb));
});
await check("what the game couldn't open is turned away, saying why", async () => {
  const with_ = (o: object) => JSON.stringify({ ...JSON.parse(park.toString()), ...o });
  for (const [p, g, why] of [
    [null, null, /Falta el archivo/], ["{", null, /dañado/], [park, null, /subí también/], [park, "no", /glb está dañado/], [with_({ areas: [] }), glb, /inicio/],
    [with_({ id: "../../x" }), glb, /nombre/], [park, new Uint8Array(LEVEL_MAX_BYTES), /Pesa/],
  ] as const) {
    const r = await post(p as BlobPart | null, g as BlobPart | null);
    assert.equal(r.status, 400, String(why));
    assert.match(r.error ?? "", why);
  }
  assert.equal((await GET(ask("?id=../../package&file=park"))).status, 404);
  assert.equal((await list()).length, 1);
});
await check("deleted, it's gone", async () => {
  assert.equal((await DELETE(ask("?id=demo-nandu", { method: "DELETE" }))).status, 200);
  assert.equal((await GET(ask("?id=demo-nandu&file=park"))).status, 404);
  assert.deepEqual(await list(), []);
});

process.chdir(was);
rmSync(tmp, { recursive: true, force: true });
if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
