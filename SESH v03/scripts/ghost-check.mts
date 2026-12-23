import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { GHOSTS_EACH, GHOST_ID, GHOST_S, cleanGhost, heardGhost, sayGhost } from "../lib/ghost";
import { LINE_STATE } from "../lib/home-lines";
import { fileGhosts, type GhostStore } from "../lib/server/ghosts";
import { quests } from "../lib/quests/tracker";
import { dailyQuest } from "../lib/quests/daily";
import { dailyQuestId, dailyPicks } from "../lib/quests/daily-picks";
import type { QuestInput, QuestSample } from "../lib/quests/types";
import { ghostRun } from "../lib/skate/ghost-run";
import { censor } from "../lib/profanity.mjs";
import { hud } from "../lib/skate/hud-store";
import { OVERTIME_S, TANDA_S, tanda } from "../lib/skate/tanda";

/** Ghosts, the tanda and the challenges that come up on their own. npx tsx scripts/ghost-check.mts (GHOSTS_DB=<url>: on a local Postgres too) */
const world = { w: 2000, h: 1000 };
const look = { char: "gato_bru", board: { deck: "#112233", grip: "#112233", wheels: "#112233" }, fit: "" };
const state = (x: number, y: number) => Array.from({ length: LINE_STATE }, (_, i) => (i === 0 ? x : i === 2 ? y : i === 17 ? 32 : 0));
const line = { pieces: [{ n: "Ollie", p: 100 }, { n: "Kickflip", p: 200 }], s: 1 };
const raw = (over = {}) => ({ look, start: { x: 100, y: 50, heading: 1 }, t: Array.from({ length: 100 }, (_, i) => i * 50), states: Array.from({ length: 100 }, () => state(100, 50)), combos: [{ at: 2000, line }], ...over });

// What's accepted, and the points counted from the combos.
const ghost = cleanGhost(raw(), world)!;
assert.equal(ghost.points, 600);
assert.deepEqual(ghost.marks, [{ at: 2000, points: 600 }]);
for (const bad of [
  null,
  {},
  raw({ combos: [] }),
  raw({ start: { x: 900, y: 50, heading: 1 } }),
  raw({ start: { x: -5, y: 50, heading: 1 } }),
  raw({ combos: [{ at: 9000, line }] }),
  raw({ combos: [{ at: 2000, line: { pieces: [{ n: "Kickflip", p: 99999 }], s: 1 } }] }),
  raw({ combos: Array.from({ length: 12 }, (_, i) => ({ at: 1000 + i, line })) }),
  raw({ t: Array.from({ length: 100 }, (_, i) => i * 290) }),
])
  assert.equal(cleanGhost(bad, world), null);

async function store(ghosts: GhostStore) {
  const first = await ghosts.add("p_uno", { ...ghost, name: "Tito" });
  assert.match(first, GHOST_ID);
  const back = (await ghosts.get(first))!;
  assert.deepEqual([back.id, back.name, back.points, "player" in back], [first, "Tito", 600, false]);
  assert.deepEqual(await ghosts.card(first), { name: "Tito", points: 600 });
  assert.equal(await ghosts.card("g_000000000000"), null);
  const other = await ghosts.add("p_dos", { ...ghost, name: "Otro" });
  for (let i = 0; i < GHOSTS_EACH; i++) await ghosts.add("p_uno", { ...ghost, name: "Tito" });
  assert.equal(await ghosts.get(first), null, "only their newest are kept");
  await ghosts.removeOf("p_uno");
  assert.ok(await ghosts.get(other), "nobody else's go");
  await ghosts.removeOf("p_dos");
  assert.equal(await ghosts.get(other), null);
}
const dir = await mkdtemp(path.join(tmpdir(), "ghosts-"));
await store(fileGhosts(path.join(dir, "g.json")));
await rm(dir, { recursive: true });
if (process.env.GHOSTS_DB) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { dbGhosts } = await import("../lib/server/ghosts");
  const pool = new Pool({ connectionString: process.env.GHOSTS_DB });
  await store(dbGhosts(drizzle(pool) as never));
  await pool.end();
  console.log("(on Postgres too)");
}

// Said in the park's chat (120 characters, insults masked): the words and the ghost come out whole.
const words = "Le gané a WWWWWWWWWWWWWWWW: 9.999.999 a 9.999.998 en 20 segundos. ¿Vos podés?";
const said = sayGhost(words, "g_0a55e5b00b1e");
assert.ok(said.length <= 120);
assert.deepEqual(heardGhost(censor(said)), { text: words, ghost: "g_0a55e5b00b1e" });
assert.deepEqual(heardGhost("hola g_12"), { text: "hola g_12" });

// Recording: held for the countdown, combos kept with their time, a combo at the end may be finished.
let bankId = 0;
const bank = (points: number) => hud.update({ combo: null, banked: { id: ++bankId, points, names: ["Ollie", "Kickflip"], base: 300, multiplier: 2, line } });
hud.reset("playing");
ghostRun.here = { x: 100, y: 50, heading: 1 };
ghostRun.record(look);
assert.deepEqual(ghostRun.held, { x: 100, y: 50, heading: 1 });
let now = performance.now();
const run = (ms: number) => {
  for (const to = now + ms; now < to; ) ghostRun.frame((now += 16), () => state(100, 50));
};
bank(9999); // (from before the go: it doesn't count)
run(3100);
assert.equal(ghostRun.held, null);
assert.equal(ghostRun.get().kind, "run");
run(5000);
bank(600);
run(GHOST_S * 1000 - 5600);
hud.update({ combo: { names: ["Ollie"], base: 100, multiplier: 1 } });
run(1500);
assert.equal(ghostRun.get().kind, "run", "finishing the combo");
bank(600);
run(100);
const done = ghostRun.get();
assert.ok(done.kind === "take");
assert.equal(done.points, 1200);
assert.equal(cleanGhost(done.take, world)?.points, 1200, "the server takes it");
// A pause ends it.
ghostRun.record(look);
now = performance.now();
run(3100);
now += 2000;
run(20);
assert.equal(ghostRun.get().kind, "idle");

// The tanda: two minutes of skating, the combo finished, then the results; free skating has no clock.
tanda.tick(1000);
assert.equal(tanda.on, false);
tanda.start();
const skate = (s: number) => {
  for (let i = 0; i < s * 10; i++) tanda.tick(0.1);
};
skate(10);
bank(600);
skate(TANDA_S - 11);
hud.update({ combo: { names: ["Ollie"], base: 100, multiplier: 1 } });
skate(3);
assert.equal(tanda.get().left, 0);
assert.equal(hud.getSnapshot().phase, "playing");
bank(500);
skate(0.2);
assert.equal(hud.getSnapshot().phase, "over");
assert.equal(tanda.get().result?.points, 1100);
tanda.start();
hud.update({ combo: { names: ["Ollie"], base: 100, multiplier: 1 } });
skate(TANDA_S + OVERTIME_S + 1);
assert.equal(hud.getSnapshot().phase, "over", "it doesn't wait for ever");
tanda.leave();
assert.equal(hud.getSnapshot().phase, "playing");

// "Caé 3 ollies seguidos": a fall starts the count over.
let day = 0;
while (dailyPicks(day)[0] !== "tres-ollies") day++;
const o = dailyQuest(dailyQuestId(day, "tres-ollies"))!.objectives[0]!;
const s = {} as QuestSample;
const mem = {};
let got = 0;
const ev = (type: string) => (got = o.update({ kind: "event", e: { type }, s } as unknown as QuestInput, got, mem));
for (const e of ["pop", "land", "pop", "land", "land"]) ev(e);
assert.equal(got, 2);
ev("pop");
assert.equal(ev("bail"), 0);
for (let i = 0; i < 3; i++) ["pop", "land"].forEach(ev);
assert.equal(got, 3);
assert.ok(o.resets);

console.log("ok   fantasmas, tanda y retos");
assert.ok(quests);
process.exit(0);
