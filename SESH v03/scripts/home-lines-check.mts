import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LINES_MAX, LINES_PER_SPOT, LINE_STATE, cleanLine } from "../lib/home-lines";
import { fileLines, type LineStore } from "../lib/server/home-lines";
import { PLAYER_CATS, toWire } from "../lib/skate/prefs";
import { homeBots, riderOf } from "../lib/skate/home-bots";
import { MENU_SPOTS, inSpotView } from "../lib/skate/menu-view";

/** The home's recorded lines: what's accepted, the store, and the recorder. npx tsx scripts/home-lines-check.mts (HOMELINES_DB=<url>: on a local Postgres too) */
const state = (x: number) => Array.from({ length: LINE_STATE }, (_, i) => (i === 0 ? x : i === 17 ? 32 : 0));
const raw = (over = {}) => ({
  spot: "cradle",
  look: { char: "gato_bru", board: { deck: "#112233", grip: "#112233", wheels: "#112233" }, fit: "" },
  t: Array.from({ length: 40 }, (_, i) => i * 50),
  states: Array.from({ length: 40 }, (_, i) => state(i)),
  ...over,
});
assert.ok(cleanLine(raw()));
for (const bad of [null, {}, raw({ spot: "<b>" }), raw({ t: [0, 1] }), raw({ states: Array.from({ length: 40 }, () => [1, 2]) }), raw({ look: { char: "gato_bru", board: { deck: "red" } } }), raw({ t: Array.from({ length: 40 }, (_, i) => 4000 - i) })])
  assert.equal(cleanLine(bad), null);

async function store(lines: LineStore) {
  const line = cleanLine(raw())!;
  const first = (await lines.add(line))!;
  assert.equal(first.live, false, "a new one isn't on the real site");
  assert.equal(first.seconds, 2);
  assert.equal((await lines.of("cradle", true)).length, 0);
  assert.equal((await lines.of("cradle", false))[0]!.states.length, 40);
  await lines.setLive(first.id, true);
  assert.deepEqual((await lines.of("cradle", true)).map((l) => l.id), [first.id]);
  assert.equal((await lines.of("tubo", false)).length, 0);
  for (let i = 1; i < LINES_MAX; i++) assert.ok(await lines.add(line));
  assert.equal(await lines.add(line), null, "full");
  assert.equal((await lines.of("cradle", false)).length, LINES_PER_SPOT);
  await lines.remove(first.id);
  assert.equal((await lines.list()).length, LINES_MAX - 1);
  for (const l of await lines.list()) await lines.remove(l.id);
}
const dir = await mkdtemp(path.join(tmpdir(), "lines-"));
await store(fileLines(path.join(dir, "lines.json")));
await rm(dir, { recursive: true });
if (process.env.HOMELINES_DB) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { dbLines } = await import("../lib/server/home-lines");
  const schema = await import("../lib/db/schema");
  const pool = new Pool({ connectionString: process.env.HOMELINES_DB });
  await store(dbLines(drizzle(pool, { schema })));
  await pool.end();
  console.log("(on Postgres too)");
}

// The recorder: nothing in the countdown, a state every ~50 ms, a pause ends the take.
homeBots.record({ char: "gato_bru", board: { deck: "#112233", grip: "#112233", wheels: "#112233" } });
let now = performance.now();
homeBots.feed(now, () => state(0));
assert.equal(homeBots.recorder().kind, "countdown");
now += 3100;
for (let i = 0; i < 240; i++, now += 1000 / 60) homeBots.feed(now, () => state(i));
homeBots.feed(now + 5000, () => state(999));
const s = homeBots.recorder();
assert.equal(s.kind, "draft");
if (s.kind === "draft") {
  assert.ok(s.draft.t.length >= 70 && s.draft.t.length <= 82, String(s.draft.t.length));
  assert.ok(s.draft.states.every((p) => p[0] !== 999));
  const cut = homeBots.cut(s.draft, 1000, 2000);
  assert.equal(cut.t[0], 0);
  assert.ok(cut.t.at(-1)! <= 1000);
}
// Every rider comes back as the one it was recorded with.
for (const id of ["cucaracha", ...PLAYER_CATS.map((c) => c.id)] as const) {
  const line = cleanLine(raw({ look: { ...raw().look, char: toWire(id) } }))!;
  assert.equal(riderOf("x", line.look).char, id);
}
for (const spot of MENU_SPOTS) {
  assert.ok(inSpotView(spot, spot.to.x, spot.to.y, 0.5));
  assert.ok(!inSpotView(spot, 2 * spot.from.x - spot.to.x, 2 * spot.from.y - spot.to.y, 1.8), "behind the camera");
}
console.log("home lines checks passed");
