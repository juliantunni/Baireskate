/**
 * Crews, headless: `npx tsx scripts/crew-check.ts`. Who can make one and be invited (by tricks learned),
 * inviting, accepting, the key changing when someone goes, the boss passing on, and the limits.
 */
import assert from "node:assert/strict";
import { TRICK_CATALOG } from "../lib/progress/catalog";
import { applyCrewOp, canFound, crewName, tricksIn, type CrewTx, type StoredCrew } from "../lib/server/crew-rules";
import { authorTag } from "../lib/server/park-rules";
import { CREW_MAX, type CrewOp } from "../lib/crew/types";

let failures = 0;
const check = async (label: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};

const ids = TRICK_CATALOG.map((t) => t.id);
const profiles: Record<string, { learned: string[] }> = {};
const crews: Record<string, StoredCrew> = {};
const player = (id: string, tricks: number) => (profiles[id] = { learned: ids.slice(0, tricks) });
const tx: CrewTx = {
  crewOf: async (p) => structuredClone(Object.values(crews).find((c) => c.members[p]) ?? null),
  crew: async (id) => structuredClone(crews[id] ?? null),
  invitesOf: async (tag) => structuredClone(Object.values(crews).filter((c) => c.invites[tag])),
  tricksOf: async (p) => (profiles[p] ? tricksIn(profiles[p]) : null),
  tricksOfTag: async (tag) => {
    const p = Object.entries(profiles).find(([id]) => authorTag(id) === tag)?.[1];
    return p ? tricksIn(p) : null;
  },
  tagInCrew: async (tag) => Object.values(crews).some((c) => Object.values(c.members).some((m) => m.tag === tag)),
  save: async (c) => void (crews[c.id] = structuredClone(c)),
  remove: async (id) => void delete crews[id],
};
const run = (op: CrewOp) => applyCrewOp(tx, op);
const refused = async (op: CrewOp, re: RegExp) => assert.rejects(() => run(op), re);

player("pro-player", 49);
player("ama-player", 17);
player("ama-player-2", 20);
player("beginner-1", 3);
player("almost-1", 14);
player("no-tricks", 0);

await check("15 tricks make a crew", () => {
  assert.equal(ids.length, 65);
  assert.ok(canFound(15) && !canFound(14));
});
await check("names: 3 to 20 letters, no insults", () => {
  assert.equal(crewName("  Los   Pibes "), "Los Pibes");
  assert.throws(() => crewName("ab"));
  assert.throws(() => crewName("x".repeat(21)));
  assert.throws(() => crewName("<script>"));
});
await check("it takes 15 tricks to make one", async () => {
  await refused({ op: "create", player: "almost-1", name: "Nope", me: "A" }, /15 trucos/);
  const r = await run({ op: "create", player: "pro-player", name: "Villa Luro Crew", me: "Juli" });
  assert.equal(r.crew?.name, "Villa Luro Crew");
  assert.equal(r.crew?.boss, true);
  assert.equal(r.crew?.members.length, 1);
  assert.ok((r.crew?.key.length ?? 0) >= 20);
  await refused({ op: "create", player: "pro-player", name: "Otra", me: "Juli" }, /Ya estás/);
});
let crewId = "";
let key = "";
await check("invites: signed in, whatever their tricks, not in another crew", async () => {
  await refused({ op: "invite", player: "pro-player", tag: authorTag("nobody-here"), name: "N" }, /Google/);
  await refused({ op: "invite", player: "ama-player", tag: authorTag("ama-player-2"), name: "N" }, /Solo quien/);
  const r = await run({ op: "invite", player: "pro-player", tag: authorTag("ama-player"), name: "Ama" });
  assert.deepEqual(r.crew?.invited, [{ tag: authorTag("ama-player"), name: "Ama" }]);
  crewId = r.crew!.id;
  key = r.crew!.key;
});
await check("the invited see it, accept, and get the key", async () => {
  const seen = await run({ op: "get", player: "ama-player" });
  assert.equal(seen.crew, null);
  assert.deepEqual(seen.invites, [{ id: crewId, name: "Villa Luro Crew", by: "Juli", byTag: authorTag("pro-player") }]);
  const r = await run({ op: "accept", player: "ama-player", crew: crewId, me: "Ama" });
  assert.equal(r.crew?.key, key);
  assert.equal(r.crew?.boss, false);
  assert.deepEqual(r.crew?.members.map((m) => m.name), ["Juli", "Ama"]);
  assert.equal(r.crew?.invited.length, 0);
  await refused({ op: "accept", player: "ama-player-2", crew: crewId, me: "X" }, /ya no está/);
});
await check("a new name of yours reaches the crew (only your own)", async () => {
  const r = await run({ op: "rename", player: "ama-player", me: "Ama Nueva" });
  assert.deepEqual(r.crew?.members.map((m) => m.name), ["Juli", "Ama Nueva"]);
  assert.equal(r.crew?.key, key);
  assert.equal((await run({ op: "rename", player: "ama-player-2", me: "Nadie" })).crew, null);
});
await check("the crew's name: changed only by who made it, checked like a new one", async () => {
  await refused({ op: "title", player: "ama-player", name: "La Mía" }, /Solo quien/);
  await assert.rejects(() => run({ op: "title", player: "pro-player", name: "ab" }));
  const r = await run({ op: "title", player: "pro-player", name: "  Los  del Tonel " });
  assert.equal(r.crew?.name, "Los del Tonel");
  assert.equal(r.crew?.key, key);
  assert.equal((await run({ op: "get", player: "ama-player" })).crew?.name, "Los del Tonel");
});
await check("someone taken out: the key changes", async () => {
  const r = await run({ op: "kick", player: "pro-player", tag: authorTag("ama-player") });
  assert.equal(r.crew?.members.length, 1);
  assert.notEqual(r.crew?.key, key);
  assert.equal((await run({ op: "get", player: "ama-player" })).crew, null);
});
await check("the boss leaves: it passes to who's been in longest; the last one out, it's gone", async () => {
  await run({ op: "invite", player: "pro-player", tag: authorTag("ama-player-2"), name: "Dos" });
  await run({ op: "accept", player: "ama-player-2", crew: crewId, me: "Dos" });
  await run({ op: "leave", player: "pro-player" });
  const r = await run({ op: "get", player: "ama-player-2" });
  assert.equal(r.crew?.boss, true);
  assert.deepEqual(r.crew?.members.map((m) => m.name), ["Dos"]);
  await run({ op: "leave", player: "ama-player-2" });
  assert.equal(Object.keys(crews).length, 0);
});
await check("someone with no tricks can be invited, and joins", async () => {
  await refused({ op: "create", player: "beginner-1", name: "Los Nuevos", me: "B" }, /15 trucos/);
  player("beginner-1", 15);
  const made = await run({ op: "create", player: "beginner-1", name: "Los Nuevos", me: "B" });
  await run({ op: "invite", player: "beginner-1", tag: authorTag("no-tricks"), name: "Cero" });
  const joined = await run({ op: "accept", player: "no-tricks", crew: made.crew!.id, me: "Cero" });
  assert.equal(joined.crew?.members.length, 2);
});
await check(`a crew is ${CREW_MAX} at most (members and invitations)`, async () => {
  const r = await run({ op: "create", player: "pro-player", name: "Grande", me: "Juli" });
  for (let i = 0; i < CREW_MAX - 1; i++) {
    player(`member-${i}`, 20);
    await run({ op: "invite", player: "pro-player", tag: authorTag(`member-${i}`), name: `M${i}` });
  }
  player("member-x", 20);
  await refused({ op: "invite", player: "pro-player", tag: authorTag("member-x"), name: "X" }, /como mucho/);
  assert.ok(r.crew);
});

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall crew checks passed");
