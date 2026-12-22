import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { FIRST_PODIUM, applyProfileOp, monthOf, weeksOfMonth } from "../lib/server/park-rules";
import type { Podiums, PodiumBoards } from "../lib/legacy/types";

/**
 * The Polaroid of the month's podium: who's in it, that it stays as it was taken and that a deleted
 * account leaves it. On files as on your computer; with PODIUM_DB=<an empty Postgres> the same on
 * the online store (never point it at the game's database).
 * npx tsx scripts/podium-check.mts
 */
let failures = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}\n       ${(error as Error).message.split("\n").join("\n       ")}`);
  }
}

const clock = Date.now;
const began = clock();
const setDate = (at: number) => void (Date.now = () => clock() - began + at);
// December first, the first month with a podium; then January, when it comes out.
setDate(Date.UTC(2026, 11, 15, 12));
const NOVEMBER = "2026-11-16";
const { prev, month } = monthOf(Date.UTC(2027, 0, 15, 12));
const weeks = weeksOfMonth(prev);
const ids = ["p_podiumcheck0001", "p_podiumcheck0002", "p_podiumcheck0003", "p_podiumcheck0004"];
const names = ["Uno", "Dos", "Tres", "Cuatro"];
const profiles = Object.fromEntries(
  ids.map((player, i) => {
    const p = applyProfileOp(undefined, { op: "profile", player }).profile;
    const board = { ...p.boards[0]!, deck: `#00000${i}`, top: "data:image/png;base64,TOP", bottom: "data:image/png;base64,BOTTOM" };
    return [player, { ...p, boards: [board], activeBoard: board.id, outfit: { gorra: "fit:gorra-negra" } }];
  }),
);
const entry = (i: number) => ({ name: names[i]!, char: "gato_negro", best: 1000 - i * 100, at: i });

let store: { podiums(): Promise<Podiums>; podiumBoards(month: string): Promise<PodiumBoards>; deleteAccount(player: string): Promise<void> };
let undress: () => Promise<void>;
const url = process.env.PODIUM_DB;
delete process.env.DATABASE_URL;
if (url) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool);
  const { NeonParkStore } = await import("../lib/server/park-neon");
  store = new NeonParkStore(db as never);
  // (the one-off resets first: they clear the ranking)
  await store.podiums();
  await pool.query("delete from park_resets where id like 'month-award:%'");
  for (const [i, id] of ids.entries()) {
    await pool.query("insert into park_profiles (id, data) values ($1, $2)", [id, profiles[id]]);
    const e = entry(i);
    for (const week of [NOVEMBER, weeks[0]]) await pool.query("insert into park_weekly (week, player, name, char, best) values ($1, $2, $3, $4, $5)", [week, id, e.name, e.char, e.best]);
  }
  store = new NeonParkStore(db as never);
  undress = async () => void (await pool.query("update park_profiles set data = data - 'outfit'"));
} else {
  const dir = await mkdtemp(path.join(tmpdir(), "sesh-podium-"));
  await mkdir(path.join(dir, ".data", "park"), { recursive: true });
  await writeFile(
    path.join(dir, ".data", "park", "park.json"),
    JSON.stringify({
      rev: 5,
      strokes: [],
      wear: { upto: 0, marks: [], epoch: 1, nextSeq: 1 },
      profiles,
      weekly: { week: "", entries: {} },
      weeks: Object.fromEntries([NOVEMBER, weeks[0]!].map((week) => [week, Object.fromEntries(ids.map((id, i) => [id, entry(i)]))])),
      shifted: 999,
    }),
  );
  process.chdir(dir);
  const { parkStore } = await import("../lib/server/park-db");
  store = parkStore;
  undress = async () => void (await parkStore.apply({ op: "outfit", player: ids[0]!, outfit: {} } as never));
}

console.log(`Polaroid del podio (${url ? "base de datos" : "archivos"})`);
await check("antes del primer mes con podio no sale nada", async () => {
  assert.equal(monthOf(Date.UTC(2027, 0, 1, 2, 59)).month, FIRST_PODIUM);
  assert.equal(monthOf(Date.UTC(2027, 0, 1, 3, 0)).prev, FIRST_PODIUM);
  assert.deepEqual((await store.podiums()).podiums, []);
  setDate(Date.UTC(2027, 0, 15, 12));
});
await check("al cerrar el mes salen los tres primeros, en su escalón y vestidos", async () => {
  const { podiums, next } = await store.podiums();
  assert.equal(next.month, month);
  assert.equal(podiums.length, 1);
  assert.equal(podiums[0]!.month, prev);
  assert.deepEqual(podiums[0]!.top.map((e) => [e.place, e.name]), [[1, "Uno"], [2, "Dos"], [3, "Tres"]]);
  assert.deepEqual(podiums[0]!.top[0]!.outfit, { gorra: "fit:gorra-negra" });
});
await check("no sale ningún id de jugador", async () => {
  assert.ok(!JSON.stringify([await store.podiums(), await store.podiumBoards(prev)]).includes("p_podiumcheck"));
});
await check("van con la tabla de cada uno, sin el dibujo de la lija (no se ve)", async () => {
  const boards = await store.podiumBoards(prev);
  assert.deepEqual(Object.keys(boards).sort(), ["1", "2", "3"]);
  assert.equal(boards["2"]!.deck, "#000001");
  assert.equal(boards["2"]!.top, null);
  assert.ok(boards["2"]!.bottom);
});
await check("la foto queda como salió aunque después se cambien de ropa", async () => {
  await undress();
  assert.deepEqual((await store.podiums()).podiums[0]!.top[0]!.outfit, { gorra: "fit:gorra-negra" });
});
await check("quien borra su cuenta sale de la foto; el resto conserva su escalón", async () => {
  await store.deleteAccount(ids[0]!);
  const [p] = (await store.podiums()).podiums;
  assert.deepEqual(p!.top.map((e) => [e.place, e.name]), [[2, "Dos"], [3, "Tres"]]);
  assert.deepEqual(Object.keys(await store.podiumBoards(prev)).sort(), ["2", "3"]);
});

if (failures) {
  console.log(`\n${failures} fallas`);
  process.exit(1);
}
console.log("\nTodo bien");
process.exit(0);
