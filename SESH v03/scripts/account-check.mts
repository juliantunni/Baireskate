import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyProfileOp, authorTag, rankedAs, weekOf } from "../lib/server/park-rules";
import { censor, cleanName } from "../lib/profanity.mjs";

/**
 * "Borrar mi cuenta" (the park on files, as on your computer: Neon follows the
 * same steps) and the insult filter on the game's server.
 * npx tsx scripts/account-check.mts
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

const ME = "p_accountcheck0001";
const OTHER = "p_accountcheck0002";
const stroke = (id: string, author: string) => ({ id, author, tool: "spray", color: "#ff3366", width: 2, pts: [0, 0, 0, 0, 1, 0], breaks: [], at: 1 });
const profile = (player: string) => ({ ...applyProfileOp(undefined, { op: "profile", player }).profile, coins: 500 });
const { week } = weekOf();

// The park on files lives in .data/park under the working folder: a fresh one for the check.
const dir = await mkdtemp(path.join(tmpdir(), "sesh-account-"));
await mkdir(path.join(dir, ".data", "park"), { recursive: true });
await writeFile(
  path.join(dir, ".data", "park", "park.json"),
  JSON.stringify({
    rev: 5,
    strokes: [stroke("s-mine-1", ME), stroke("s-mine-2", ME), stroke("s-other", OTHER)],
    wear: { upto: 0, marks: [], epoch: 1, nextSeq: 1 },
    profiles: { [ME]: profile(ME), [OTHER]: profile(OTHER) },
    weekly: { week, entries: { [ME]: { name: "Yo", char: "rata", best: 900, at: 1 }, [OTHER]: { name: "Otro", char: "gato", best: 800, at: 1 } } },
    weeks: { "2026-11-30": { [ME]: { name: "Yo", char: "rata", best: 700, at: 1 } } },
    accounts: { "google-me": { player: ME, at: 1 }, "google-other": { player: OTHER, at: 1 } },
    crews: {
      "c-both": { id: "c-both", name: "Los Pibes", boss: ME, key: "k".repeat(24), members: { [ME]: { tag: authorTag(ME), name: "Yo", at: 1 }, [OTHER]: { tag: authorTag(OTHER), name: "Otro", at: 2 } }, invites: {}, at: 1 },
      "c-other": { id: "c-other", name: "Las Ratas", boss: OTHER, key: "j".repeat(24), members: { [OTHER]: { tag: authorTag(OTHER), name: "Otro", at: 1 } }, invites: { [authorTag(ME)]: { name: "Yo", at: 3 } }, at: 1 },
    },
    shifted: 999,
  }),
);
process.chdir(dir);
delete process.env.DATABASE_URL;
const { parkStore } = await import("../lib/server/park-db");

console.log("Borrar mi cuenta");
await parkStore.deleteAccount(ME);
// The store saves a moment later.
await new Promise((r) => setTimeout(r, 1500));
const saved = JSON.parse(await readFile(path.join(dir, ".data", "park", "park.json"), "utf8"));

await check("se borra el perfil (monedas, compras, logros); el del otro queda", () => {
  assert.equal(saved.profiles[ME], undefined);
  assert.equal(saved.profiles[OTHER].coins, 500);
});
await check("sale de todos los rankings", () => {
  assert.equal(saved.weekly.entries[ME], undefined);
  assert.ok(saved.weekly.entries[OTHER]);
  assert.equal(saved.weeks["2026-11-30"][ME], undefined);
});
await check("se borran sus graffitis, los del otro quedan", () => {
  assert.deepEqual(
    saved.strokes.map((s: { id: string }) => s.id),
    ["s-other"],
  );
  assert.ok(saved.rev > 5, "el parque cambia de revisión (los juegos abiertos los sacan)");
});
await check("se desvincula de Google", () => {
  assert.equal(saved.accounts["google-me"], undefined);
  assert.ok(saved.accounts["google-other"]);
});
await check("sale de su crew (queda la del otro, con el otro de jefe) y de las invitaciones", () => {
  assert.equal(saved.crews["c-both"].members[ME], undefined);
  assert.equal(saved.crews["c-both"].boss, OTHER);
  assert.notEqual(saved.crews["c-both"].key, "k".repeat(24), "la llave cambia: deja de recibir el chat");
  assert.equal(saved.crews["c-other"].invites[authorTag(ME)], undefined);
});
await check("un id inválido no borra nada", async () => {
  await assert.rejects(parkStore.deleteAccount("x"));
});

console.log("Filtro de insultos (server del juego)");
await check("un nombre con insulto rankea como Skater", () => {
  assert.equal(rankedAs({ name: "ElPajero", char: "rata" }).name, "Skater");
  assert.equal(rankedAs({ name: "Juli", char: "rata" }).name, "Juli");
});
await check("el mismo filtro que el server en vivo", () => {
  assert.equal(censor("dale puto vení"), "dale **** vení");
  assert.equal(cleanName("Christian"), "Christian");
});
await check("\"El coje abuelas\" no pasa (nombre ni crew)", () => {
  assert.equal(rankedAs({ name: "El coje abuelas", char: "rata" }).name, "Skater");
  assert.equal(cleanName("ElCojeAbuelas"), "");
});

console.log("Nombres que pone un moderador");
const { withShownNames, forgetForcedNames } = await import("../lib/server/names");
const T1 = authorTag(OTHER);
await check("el ranking y las crews muestran el nombre del moderador", async () => {
  await parkStore.rename(T1, { tag: T1, name: "Patinador", was: "Otro", at: 1 });
  forgetForcedNames();
  const shown = await withShownNames({ top: [{ tag: T1, name: "Otro", best: 5 }], crew: { id: "c", name: "Los Pibes", key: "k", members: [{ tag: T1, name: "Otro", boss: true }] } });
  assert.equal(shown.top[0].name, "Patinador");
  assert.equal(shown.crew.members[0].name, "Patinador");
  assert.equal(shown.crew.name, "Los Pibes");
});
await check("un nombre viejo con insulto se muestra como Skater, una crew como Crew", async () => {
  const shown = await withShownNames({ top: [{ tag: "0123456789abcdef", name: "cojeabuelas" }], invites: [{ id: "c", name: "Los Garchadores", by: "Juli", byTag: "fedcba9876543210" }] });
  assert.equal(shown.top[0].name, "Skater");
  assert.equal(shown.invites[0].name, "Crew");
  assert.equal(shown.invites[0].by, "Juli");
});
await check("devolverle el suyo", async () => {
  await parkStore.rename(T1, null);
  forgetForcedNames();
  const shown = await withShownNames({ top: [{ tag: T1, name: "Otro" }] });
  assert.equal(shown.top[0].name, "Otro");
});

if (failures) {
  console.log(`\n${failures} fallas`);
  process.exit(1);
}
console.log("\nTodo bien");
process.exit(0);
